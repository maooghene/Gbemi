import { randomBytes } from 'node:crypto';
import type { Db } from '@gbemi/database';
import {
  contactSchema,
  normalizePhone,
  reportSchema,
  shareSchema,
  whereSchema,
  type PanicAlert,
  type PublicUser,
  type SharedView,
} from '@gbemi/validation';
import { Router } from 'express';
import { z } from 'zod';
import type { createGuards } from '../lib/auth';
import { HttpError } from '../lib/errors';
import { journeyOf, placeOf } from '../lib/incidents';
import type { CodeSender } from '../lib/sender';

const HOUR = 3_600_000;
const MAX_CONTACTS = 3;
const newToken = () => randomBytes(24).toString('base64url');

/** What the person is travelling on around now, if anything. */
async function currentTravel(db: Db, userId: string) {
  const around = { gte: new Date(Date.now() - 12 * HOUR), lte: new Date(Date.now() + 2 * HOUR) };
  const booking = await db.booking.findFirst({
    where: { passengerId: userId, status: { in: ['CONFIRMED', 'BOARDED'] }, trip: { status: 'SCHEDULED', departsAt: around } },
    orderBy: { createdAt: 'desc' },
  });
  if (booking) return { bookingId: booking.id, tripId: booking.tripId };
  const trip = await db.trip.findFirst({ where: { driverId: userId, status: 'SCHEDULED', departsAt: around } });
  return { bookingId: null, tripId: trip?.id ?? null };
}

export function safetyRouter(db: Db, { requireAuth }: ReturnType<typeof createGuards>, sender: CodeSender, webUrl: string) {
  const router = Router();
  // Deliberately not limited to verified accounts: help must never wait for a code.
  router.use(requireAuth);
  const uuid = z.uuid('Not found');

  const listContacts = async (userId: string) =>
    (await db.emergencyContact.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } })).map(
      ({ id, name, phone }) => ({ id, name, phone }),
    );

  router.get('/contacts', async (_req, res) => {
    res.json({ contacts: await listContacts(res.locals.user.id) });
  });

  router.post('/contacts', async (req, res) => {
    const input = contactSchema.parse(req.body);
    const phone = normalizePhone(input.phone);
    if (!phone) throw new HttpError(400, 'Enter a valid Nigerian phone number');
    const userId: string = res.locals.user.id;
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${userId}))`;
      const existing = await tx.emergencyContact.findMany({ where: { userId } });
      if (existing.some((c) => c.phone === phone)) throw new HttpError(409, 'That number is already on your list');
      if (existing.length >= MAX_CONTACTS) throw new HttpError(409, `You can have ${MAX_CONTACTS} contacts`);
      await tx.emergencyContact.create({ data: { userId, name: input.name, phone } });
    });
    res.status(201).json({ contacts: await listContacts(userId) });
  });

  router.delete('/contacts/:id', async (req, res) => {
    const userId: string = res.locals.user.id;
    await db.emergencyContact.deleteMany({ where: { id: uuid.parse(req.params.id), userId } });
    res.json({ contacts: await listContacts(userId) });
  });

  /** Makes a link to one of your own trips for family or friends. */
  router.post('/share', async (req, res) => {
    const { bookingId, tripId } = shareSchema.parse(req.body);
    const userId: string = res.locals.user.id;
    const own = bookingId
      ? await db.booking.findFirst({
          where: { id: bookingId, passengerId: userId, status: { in: ['CONFIRMED', 'BOARDED'] } },
          include: { trip: true },
        })
      : null;
    const trip = own?.trip ?? (tripId ? await db.trip.findFirst({ where: { id: tripId, driverId: userId } }) : null);
    if (!trip) throw new HttpError(404, 'There is no trip to share');
    const token = newToken();
    await db.shareLink.create({
      data: {
        token,
        userId,
        bookingId,
        tripId: trip.id,
        expiresAt: new Date(Math.max(Date.now(), trip.departsAt.getTime()) + 48 * HOUR),
      },
    });
    res.status(201).json({ path: `/track/${token}` });
  });

  async function toAlert(incidentId: string, userId: string, smsSent: boolean): Promise<PanicAlert> {
    const incident = await db.incident.findUniqueOrThrow({ where: { id: incidentId } });
    const link = await db.shareLink.findFirstOrThrow({ where: { incidentId } });
    return {
      id: incident.id,
      path: `/track/${link.token}`,
      contacts: await db.emergencyContact.count({ where: { userId } }),
      smsSent,
      createdAt: incident.createdAt.toISOString(),
    };
  }
  const openPanic = (userId: string) =>
    db.incident.findFirst({
      where: {
        userId,
        kind: 'PANIC',
        safeAt: null,
        resolvedAt: null,
        createdAt: { gte: new Date(Date.now() - 12 * HOUR) },
      },
      orderBy: { createdAt: 'desc' },
    });

  router.get('/current', async (_req, res) => {
    const userId: string = res.locals.user.id;
    const open = await openPanic(userId);
    res.json({ alert: open ? await toAlert(open.id, userId, sender.live === true) : null });
  });

  router.post('/panic', async (req, res) => {
    // A missing location must never stop an alert.
    const where = whereSchema.safeParse(req.body);
    const at = where.success ? { ...where.data, locatedAt: new Date() } : {};
    const user = res.locals.user as PublicUser;
    const existing = await openPanic(user.id);
    if (existing) {
      await db.incident.update({ where: { id: existing.id }, data: at });
      res.json({ alert: await toAlert(existing.id, user.id, sender.live === true) });
      return;
    }

    const travel = await currentTravel(db, user.id);
    const token = newToken();
    const incident = await db.$transaction(async (tx) => {
      const created = await tx.incident.create({ data: { userId: user.id, kind: 'PANIC', ...travel, ...at } });
      await tx.shareLink.create({
        data: { token, userId: user.id, incidentId: created.id, ...travel, expiresAt: new Date(Date.now() + 48 * HOUR) },
      });
      return created;
    });

    const contacts = await listContacts(user.id);
    const message = `${user.fullName} pressed the Gbemi emergency button. See where they are: ${webUrl}/track/${token} . Call them, or call 112.`;
    // Alerts are always recorded. Texts are capped so the button cannot be used to spam a number.
    const recent = await db.incident.count({
      where: { userId: user.id, kind: 'PANIC', createdAt: { gte: new Date(Date.now() - 24 * HOUR) } },
    });
    const sent =
      recent <= 5 ? await Promise.allSettled(contacts.map((c) => sender.text?.(c.phone, message))) : [];
    const smsSent = sender.live === true && sent.length > 0 && sent.every((s) => s.status === 'fulfilled');
    res.status(201).json({ alert: await toAlert(incident.id, user.id, smsSent) });
  });

  router.post('/incidents/:id/location', async (req, res) => {
    const where = whereSchema.parse(req.body);
    const moved = await db.incident.updateMany({
      where: { id: uuid.parse(req.params.id), userId: res.locals.user.id, safeAt: null, resolvedAt: null },
      data: { ...where, locatedAt: new Date() },
    });
    if (!moved.count) throw new HttpError(409, 'That alert is closed');
    res.status(204).end();
  });

  /** Stops location updates. The team still sees the alert until they close it. */
  router.post('/incidents/:id/safe', async (req, res) => {
    await db.incident.updateMany({
      where: { id: uuid.parse(req.params.id), userId: res.locals.user.id, safeAt: null },
      data: { safeAt: new Date() },
    });
    res.status(204).end();
  });

  router.post('/reports', async (req, res) => {
    const input = reportSchema.parse(req.body);
    const userId: string = res.locals.user.id;
    let ref: { bookingId: string | null; tripId: string | null };
    if (input.bookingId) {
      const b = await db.booking.findFirst({ where: { id: input.bookingId, passengerId: userId } });
      if (!b) throw new HttpError(404, 'Unknown booking');
      ref = { bookingId: b.id, tripId: b.tripId };
    } else if (input.tripId) {
      const t = await db.trip.findFirst({ where: { id: input.tripId, driverId: userId } });
      if (!t) throw new HttpError(404, 'Unknown trip');
      ref = { bookingId: null, tripId: t.id };
    } else {
      ref = await currentTravel(db, userId);
    }
    const today = await db.incident.count({
      where: { userId, kind: 'REPORT', createdAt: { gte: new Date(Date.now() - 24 * HOUR) } },
    });
    if (today >= 10) throw new HttpError(429, 'You have sent many reports today. Call 112 if you are in danger');
    await db.incident.create({ data: { userId, kind: 'REPORT', note: input.note, ...ref } });
    res.status(201).json({ ok: true });
  });

  return router;
}

/** Public: whoever holds the link sees this, and nothing else. */
export function sharedRouter(db: Db) {
  const router = Router();
  router.get('/:token', async (req, res) => {
    const link = await db.shareLink.findFirst({
      where: { token: String(req.params.token), expiresAt: { gt: new Date() } },
      include: { user: true },
    });
    if (!link) throw new HttpError(404, 'This link has expired or does not exist');
    const incident = link.incidentId ? await db.incident.findUnique({ where: { id: link.incidentId } }) : null;
    const trip = await journeyOf(db, link);
    const closed = !!incident && (incident.safeAt !== null || incident.resolvedAt !== null);
    const view: SharedView = {
      name: link.user.fullName.split(' ')[0]!,
      state: incident ? (closed ? 'safe' : 'alert') : 'trip',
      journey: trip?.journey ?? null,
      boardsAt: trip?.boardsAt.toISOString() ?? null,
      tripStatus: trip?.status ?? null,
      driver: trip?.driver ?? null,
      vehicle: trip?.vehicle ?? null,
      plate: trip?.plate ?? null,
      location: incident && !closed ? placeOf(incident) : null,
    };
    res.set('cache-control', 'no-store').json({ view });
  });
  return router;
}
