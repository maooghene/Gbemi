import { Prisma, type Db } from '@gbemi/database';
import { faresSchema, resolveIncidentSchema, resolveSchema, routeSchema, settingsSchema, type AdminRoute, type Dispute, type IncidentView, type PublicUser } from '@gbemi/validation';
import { Router } from 'express';
import { z } from 'zod';
import type { createGuards } from '../lib/auth';
import { HttpError } from '../lib/errors';
import { journeyOf, placeOf } from '../lib/incidents';
import { readSettings } from '../lib/settings';

const idSchema = z.uuid('Unknown route');
const include = {
  stops: { include: { location: true }, orderBy: { position: 'asc' } },
  fares: true,
} satisfies Prisma.RouteInclude;

const toAdminRoute = (route: Prisma.RouteGetPayload<{ include: typeof include }>): AdminRoute => ({
  id: route.id,
  name: route.name,
  active: route.active,
  stops: route.stops.map((s) => ({ locationId: s.locationId, name: s.location.name })),
  fares: route.fares.map((f) => ({ fromLocationId: f.fromLocationId, toLocationId: f.toLocationId, amount: f.amountKobo / 100 })),
});

/** Reuses a stop that already exists under the same name, ignoring capitals. */
async function locationIds(tx: Prisma.TransactionClient, names: string[]) {
  const ids: string[] = [];
  for (const name of names) {
    const found =
      (await tx.location.findFirst({ where: { name: { equals: name, mode: 'insensitive' } } })) ??
      (await tx.location.create({ data: { name } }));
    ids.push(found.id);
  }
  return ids;
}

function nameTaken(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
    throw new HttpError(409, 'A route with that name already exists');
  }
  throw error;
}

export function adminRouter(db: Db, { requireAuth, requireRole }: ReturnType<typeof createGuards>) {
  const router = Router();
  router.use(requireAuth, requireRole('PLATFORM_ADMIN'));

  const load = async (id: string) => toAdminRoute(await db.route.findUniqueOrThrow({ where: { id }, include }));
  const audit = (tx: Prisma.TransactionClient, user: PublicUser, action: string, targetId: string, detail: object) =>
    tx.auditLog.create({ data: { actor: user.id, action, targetId, detail } });

  /** Open panic alerts first, then reports, oldest first. */
  router.get('/incidents', async (_req, res) => {
    const rows = await db.incident.findMany({
      where: { resolvedAt: null },
      include: { user: { include: { contacts: true } } },
      orderBy: [{ kind: 'asc' }, { createdAt: 'asc' }],
      take: 50,
    });
    const incidents: IncidentView[] = await Promise.all(
      rows.map(async (i) => {
        const trip = await journeyOf(db, i);
        return {
          id: i.id,
          kind: i.kind,
          name: i.user.fullName,
          phone: i.user.phone,
          createdAt: i.createdAt.toISOString(),
          note: i.note,
          journey: trip?.journey ?? null,
          driver: trip ? `${trip.driver}, ${trip.driverPhone}` : null,
          vehicle: trip?.vehicle ? `${trip.vehicle}, ${trip.plate}` : null,
          safeAt: i.safeAt?.toISOString() ?? null,
          location: placeOf(i),
          contacts: i.user.contacts.map(({ id, name, phone }) => ({ id, name, phone })),
        };
      }),
    );
    res.json({ incidents });
  });

  router.post('/incidents/:id/resolve', async (req, res) => {
    const id = z.uuid('Unknown alert').parse(req.params.id);
    const { resolution } = resolveIncidentSchema.parse(req.body);
    await db.$transaction(async (tx) => {
      const moved = await tx.incident.updateMany({
        where: { id, resolvedAt: null },
        data: { resolvedAt: new Date(), resolvedById: res.locals.user.id, resolution },
      });
      if (!moved.count) throw new HttpError(409, 'That alert is already closed');
      await audit(tx, res.locals.user, 'incident.resolve', id, { resolution });
    });
    res.status(204).end();
  });

  router.get('/disputes', async (_req, res) => {
    const rows = await db.booking.findMany({
      where: { disputedAt: { not: null }, resolvedAt: null },
      include: {
        passenger: true,
        trip: { include: { driver: true, stops: { include: { location: true }, orderBy: { position: 'asc' } } } },
      },
      orderBy: { disputedAt: 'asc' },
      take: 50,
    });
    const iso = (d: Date | null) => d?.toISOString() ?? null;
    const disputes: Dispute[] = rows.map((b) => {
      const from = b.trip.stops[b.fromPosition]!;
      return {
        bookingId: b.id,
        passenger: b.passenger.fullName,
        passengerPhone: b.passenger.phone,
        driver: b.trip.driver.fullName,
        driverPhone: b.trip.driver.phone,
        journey: `${from.location.name} to ${b.trip.stops[b.toPosition]!.location.name}`,
        boardsAt: from.expectedAt!.toISOString(),
        driverArrivedAt: iso(from.arrivedAt),
        checkedInAt: iso(b.checkedInAt),
        checkInPlace: b.checkInLat !== null && b.checkInLng !== null ? `${b.checkInLat}, ${b.checkInLng}` : null,
        markedAbsentAt: iso(b.absentAt),
        note: b.disputeNote ?? '',
        fee: b.feeKobo / 100,
      };
    });
    res.json({ disputes });
  });

  router.post('/disputes/:id', async (req, res) => {
    const id = z.uuid('Unknown dispute').parse(req.params.id);
    const { refund } = resolveSchema.parse(req.body);
    await db.$transaction(async (tx) => {
      const moved = await tx.booking.updateMany({
        where: { id, disputedAt: { not: null }, resolvedAt: null },
        data: { resolvedAt: new Date(), refundDue: refund },
      });
      if (!moved.count) throw new HttpError(409, 'That dispute is already settled');
      await audit(tx, res.locals.user, 'dispute.resolve', id, { refund });
    });
    res.status(204).end();
  });

  router.get('/settings', async (_req, res) => {
    res.json({ settings: await readSettings(db) });
  });

  router.put('/settings', async (req, res) => {
    const input = settingsSchema.parse(req.body);
    await db.$transaction(async (tx) => {
      for (const [key, value] of Object.entries(input)) {
        await tx.setting.upsert({ where: { key }, create: { key, value }, update: { value } });
      }
      await audit(tx, res.locals.user, 'settings.update', 'settings', input);
    });
    res.json({ settings: await readSettings(db) });
  });

  router.get('/routes', async (_req, res) => {
    const routes = await db.route.findMany({ include, orderBy: { name: 'asc' } });
    res.json({ routes: routes.map(toAdminRoute) });
  });

  router.post('/routes', async (req, res) => {
    const input = routeSchema.parse(req.body);
    const id = await db
      .$transaction(async (tx) => {
        const stops = await locationIds(tx, input.stops);
        const route = await tx.route.create({
          data: {
            name: input.name,
            active: input.active,
            stops: { create: stops.map((locationId, position) => ({ locationId, position })) },
          },
        });
        await audit(tx, res.locals.user, 'route.create', route.id, input);
        return route.id;
      })
      .catch(nameTaken);
    res.status(201).json({ route: await load(id) });
  });

  router.put('/routes/:id', async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const input = routeSchema.parse(req.body);
    await db
      .$transaction(async (tx) => {
        if (!(await tx.route.findUnique({ where: { id } }))) throw new HttpError(404, 'Unknown route');
        const stops = await locationIds(tx, input.stops);
        await tx.routeStop.deleteMany({ where: { routeId: id } });
        await tx.route.update({
          where: { id },
          data: {
            name: input.name,
            active: input.active,
            stops: { create: stops.map((locationId, position) => ({ locationId, position })) },
          },
        });
        // Drop fares for journeys that no longer exist, such as a removed or reordered stop.
        const fares = await tx.suggestedFare.findMany({ where: { routeId: id } });
        for (const f of fares) {
          const from = stops.indexOf(f.fromLocationId);
          const to = stops.indexOf(f.toLocationId);
          if (from === -1 || to <= from) {
            await tx.suggestedFare.delete({
              where: {
                routeId_fromLocationId_toLocationId: { routeId: id, fromLocationId: f.fromLocationId, toLocationId: f.toLocationId },
              },
            });
          }
        }
        await audit(tx, res.locals.user, 'route.update', id, input);
      })
      .catch(nameTaken);
    res.json({ route: await load(id) });
  });

  /** Replaces all suggested fares on a route. */
  router.put('/routes/:id/fares', async (req, res) => {
    const id = idSchema.parse(req.params.id);
    const { fares } = faresSchema.parse(req.body);
    await db.$transaction(async (tx) => {
      const stops = await tx.routeStop.findMany({ where: { routeId: id }, orderBy: { position: 'asc' } });
      if (stops.length === 0) throw new HttpError(404, 'Unknown route');
      const order = stops.map((s) => s.locationId);
      const seen = new Set<string>();
      for (const f of fares) {
        const from = order.indexOf(f.fromLocationId);
        const to = order.indexOf(f.toLocationId);
        const key = `${from}-${to}`;
        if (from === -1 || to <= from || seen.has(key)) throw new HttpError(400, 'Those fares do not match the stops');
        seen.add(key);
      }
      await tx.suggestedFare.deleteMany({ where: { routeId: id } });
      await tx.suggestedFare.createMany({
        data: fares.map((f) => ({
          routeId: id,
          fromLocationId: f.fromLocationId,
          toLocationId: f.toLocationId,
          amountKobo: f.amount * 100,
        })),
      });
      await audit(tx, res.locals.user, 'route.fares', id, { fares });
    });
    res.json({ route: await load(id) });
  });

  return router;
}
