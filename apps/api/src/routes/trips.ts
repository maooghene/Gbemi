import type { Db, Prisma } from '@gbemi/database';
import { documentTypes, fareLimits, tripSchema, type TripOptions, type TripSummary } from '@gbemi/validation';
import { Router } from 'express';
import { z } from 'zod';
import type { createGuards } from '../lib/auth';
import { HttpError } from '../lib/errors';
import { readSettings } from '../lib/settings';

const include = {
  route: true,
  stops: { include: { location: true }, orderBy: { position: 'asc' } },
  fares: { orderBy: [{ fromPosition: 'asc' }, { toPosition: 'desc' }] },
  bookings: { where: { status: 'CONFIRMED' }, include: { passenger: true }, orderBy: { fromPosition: 'asc' } },
} satisfies Prisma.TripInclude;

const toSummary = (t: Prisma.TripGetPayload<{ include: typeof include }>): TripSummary => ({
  id: t.id,
  routeName: t.route.name,
  status: t.status,
  departsAt: t.departsAt.toISOString(),
  seats: t.seats,
  stops: t.stops.map((s) => ({ name: s.location.name, expectedAt: s.expectedAt?.toISOString() ?? null })),
  fares: t.fares.map((f) => ({ fromPosition: f.fromPosition, toPosition: f.toPosition, amount: f.amountKobo / 100 })),
  passengers: t.bookings.map((b) => ({
    name: b.passenger.fullName,
    phone: b.passenger.phone,
    seats: b.seats,
    from: t.stops[b.fromPosition]!.location.name,
    to: t.stops[b.toPosition]!.location.name,
    balance: (b.fareKobo - b.feeKobo) / 100,
  })),
});

const routeInclude = {
  stops: { include: { location: true }, orderBy: { position: 'asc' } },
  fares: true,
} satisfies Prisma.RouteInclude;

/** A route's suggested fares, by stop position instead of location. */
function suggestedByPosition(route: Prisma.RouteGetPayload<{ include: typeof routeInclude }>) {
  const order = route.stops.map((s) => s.locationId);
  return route.fares.map((f) => ({
    fromPosition: order.indexOf(f.fromLocationId),
    toPosition: order.indexOf(f.toLocationId),
    suggested: f.amountKobo / 100,
  }));
}

/** A route can take trips once the whole journey has a suggested fare. */
const hasFullFare = (route: { stops: unknown[] }, fares: { fromPosition: number; toPosition: number }[]) =>
  fares.some((f) => f.fromPosition === 0 && f.toPosition === route.stops.length - 1);

export function tripRouter(db: Db, { requireAuth, requireRole }: ReturnType<typeof createGuards>) {
  const router = Router();
  router.use(requireAuth, requireRole('DRIVER'));

  /** The role is removed when an application changes, but check the record too. */
  async function approvedProfile(userId: string) {
    const profile = await db.driverProfile.findUnique({ where: { userId }, include: { documents: true } });
    if (profile?.status !== 'APPROVED') throw new HttpError(403, 'Your driver application is not approved');
    return profile;
  }

  router.get('/options', async (_req, res) => {
    const profile = await approvedProfile(res.locals.user.id);
    const [{ fareBandPercent }, routes] = await Promise.all([
      readSettings(db),
      db.route.findMany({ where: { active: true }, include: routeInclude, orderBy: { name: 'asc' } }),
    ]);
    const options: TripOptions = {
      vehicleSeats: profile.seats,
      fareBandPercent,
      routes: routes
        .map((r) => ({ id: r.id, name: r.name, stops: r.stops.map((s) => s.location.name), fares: suggestedByPosition(r), route: r }))
        .filter((r) => hasFullFare(r.route, r.fares))
        .map(({ route: _route, ...r }) => r),
    };
    res.json({ options });
  });

  /** Upcoming trips, and those that left in the last day. */
  router.get('/', async (_req, res) => {
    const trips = await db.trip.findMany({
      where: { driverId: res.locals.user.id, departsAt: { gte: new Date(Date.now() - 86_400_000) } },
      include,
      orderBy: { departsAt: 'asc' },
      take: 100,
    });
    res.json({ trips: trips.map(toSummary) });
  });

  router.post('/', async (req, res) => {
    const input = tripSchema.parse(req.body);
    const driverId: string = res.locals.user.id;
    const profile = await approvedProfile(driverId);

    // Nigeria is UTC+1 all year.
    const departsAt = new Date(`${input.date}T${input.time}:00+01:00`);
    if (departsAt.getTime() <= Date.now()) throw new HttpError(400, 'Choose a time in the future');
    if (departsAt.getTime() > Date.now() + 60 * 86_400_000) throw new HttpError(400, 'Publish no more than 60 days ahead');
    const validOn = (type: string) =>
      profile.documents.some((d) => d.type === type && d.expiresOn.toISOString().slice(0, 10) >= input.date);
    if (!documentTypes.every(validOn)) throw new HttpError(400, 'One of your documents expires before that date');
    if (input.seats > profile.seats) throw new HttpError(400, `Your vehicle has ${profile.seats} passenger seats`);

    const route = await db.route.findFirst({ where: { id: input.routeId, active: true }, include: routeInclude });
    if (!route) throw new HttpError(404, 'That route is not available');
    const suggested = suggestedByPosition(route);
    if (!hasFullFare(route, suggested)) throw new HttpError(400, 'That route has no suggested fare yet');

    const last = route.stops.length - 1;
    const minutes = input.minutesToStops;
    if (minutes.length !== last - 1 || minutes.some((m, i) => i > 0 && m <= minutes[i - 1]!)) {
      throw new HttpError(400, 'Give the minutes to each stop, each later than the one before');
    }

    const { fareBandPercent } = await readSettings(db);
    const key = (f: { fromPosition: number; toPosition: number }) => `${f.fromPosition}-${f.toPosition}`;
    const chosen = new Map(input.fares.map((f) => [key(f), f.amount]));
    if (chosen.size !== input.fares.length || chosen.size !== suggested.length) {
      throw new HttpError(400, 'The fares have changed. Reload and try again');
    }
    for (const s of suggested) {
      const amount = chosen.get(key(s));
      const { min, max } = fareLimits(s.suggested, fareBandPercent);
      if (amount === undefined || amount < min || amount > max) {
        const journey = `${route.stops[s.fromPosition]!.location.name} to ${route.stops[s.toPosition]!.location.name}`;
        throw new HttpError(400, `${journey}: charge between ₦${min.toLocaleString('en')} and ₦${max.toLocaleString('en')}`);
      }
    }

    const trip = await db.$transaction(async (tx) => {
      // Stops a double tap from publishing the same trip twice.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${driverId}))`;
      if (await tx.trip.findFirst({ where: { driverId, departsAt, status: 'SCHEDULED' } })) {
        throw new HttpError(409, 'You already have a trip at that time');
      }
      return tx.trip.create({
        data: {
          driverId,
          routeId: route.id,
          departsAt,
          seats: input.seats,
          stops: {
            create: route.stops.map((s, position) => ({
              position,
              locationId: s.locationId,
              expectedAt:
                position === last ? null : new Date(departsAt.getTime() + (position ? minutes[position - 1]! : 0) * 60_000),
            })),
          },
          legs: { create: route.stops.slice(1).map((_, position) => ({ position })) },
          fares: {
            create: input.fares.map((f) => ({ fromPosition: f.fromPosition, toPosition: f.toPosition, amountKobo: f.amount * 100 })),
          },
        },
        include,
      });
    });
    res.status(201).json({ trip: toSummary(trip) });
  });

  router.post('/:id/cancel', async (req, res) => {
    const id = z.uuid('Unknown trip').parse(req.params.id);
    await db.$transaction(async (tx) => {
      const moved = await tx.trip.updateMany({
        where: { id, driverId: res.locals.user.id, status: 'SCHEDULED', departsAt: { gt: new Date() } },
        data: { status: 'CANCELLED' },
      });
      if (moved.count === 0) throw new HttpError(409, 'That trip cannot be cancelled');
      // When the driver cancels, everyone who paid gets the fee back.
      const cancelledAt = new Date();
      await tx.booking.updateMany({
        where: { tripId: id, status: 'CONFIRMED' },
        data: { status: 'CANCELLED', cancelledAt, refundDue: true },
      });
      await tx.booking.updateMany({ where: { tripId: id, status: 'HELD' }, data: { status: 'CANCELLED', cancelledAt } });
      await tx.tripLeg.updateMany({ where: { tripId: id }, data: { seatsTaken: 0 } });
    });
    res.status(204).end();
  });

  return router;
}
