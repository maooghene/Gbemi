import { randomInt } from 'node:crypto';
import type { Db, Prisma } from '@gbemi/database';
import { checkInSchema, disputeSchema, holdSchema, rideSearchSchema, type BookingView, type PublicUser, type Ride } from '@gbemi/validation';
import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import type { createGuards } from '../lib/auth';
import { HttpError } from '../lib/errors';
import { freeSeats, releaseExpired, takeSeats } from '../lib/seats';
import { readSettings } from '../lib/settings';
import { absentFrom } from '../lib/waiting';

const HOUR = 3_600_000;
const include = {
  trip: {
    include: {
      stops: { include: { location: true }, orderBy: { position: 'asc' } },
      driver: { include: { driver: true } },
      fleet: true,
    },
  },
} satisfies Prisma.BookingInclude;
type Full = Prisma.BookingGetPayload<{ include: typeof include }>;

const boardingTime = (b: Full) => b.trip.stops[b.fromPosition]!.expectedAt!;
const firstName = (fullName: string) => fullName.split(' ')[0]!;

/** Whether cancelling now returns the booking fee. */
export function refundable(
  b: { paidAt: Date; freeCancelHours: number; graceMinutes: number; graceCutoffHours: number },
  boardsAt: Date,
  now = new Date(),
) {
  const left = boardsAt.getTime() - now.getTime();
  if (left >= b.freeCancelHours * HOUR) return true;
  const bookedLate = boardsAt.getTime() - b.paidAt.getTime() < b.freeCancelHours * HOUR;
  const inGrace = now.getTime() - b.paidAt.getTime() <= b.graceMinutes * 60_000;
  return bookedLate && inGrace && left >= b.graceCutoffHours * HOUR;
}

/** Check-in opens two hours before the driver is due. */
const EARLY = 2 * HOUR;
const canCheckIn = (b: Full, now = Date.now()) =>
  b.status === 'CONFIRMED' && !b.checkedInAt && b.trip.status === 'SCHEDULED' && now >= boardingTime(b).getTime() - EARLY;

/** Marked absent, or the wait is over and nobody boarded them. */
const canDispute = (b: Full, now = Date.now()) =>
  !b.disputedAt &&
  b.trip.status !== 'CANCELLED' &&
  (b.status === 'NO_SHOW' || (b.status === 'CONFIRMED' && now >= boardingTime(b).getTime() + b.waitMinutes * 60_000));

function toView(b: Full): BookingView {
  const boardsAt = boardingTime(b);
  const paid = b.status === 'CONFIRMED';
  const open = (paid || b.status === 'HELD') && boardsAt > new Date();
  const showDriver = paid || b.status === 'BOARDED' || b.status === 'NO_SHOW';
  const profile = b.trip.driver.driver;
  const fleet = b.trip.fleet;
  return {
    id: b.id,
    status: b.status,
    from: b.trip.stops[b.fromPosition]!.location.name,
    to: b.trip.stops[b.toPosition]!.location.name,
    boardsAt: boardsAt.toISOString(),
    seats: b.seats,
    fare: b.fareKobo / 100,
    fee: b.feeKobo / 100,
    balance: (b.fareKobo - b.feeKobo) / 100,
    holdExpiresAt: b.holdExpiresAt.toISOString(),
    pin: paid ? b.pin : null,
    canCheckIn: canCheckIn(b),
    checkedIn: b.checkedInAt !== null,
    driverArrived: b.trip.stops[b.fromPosition]!.arrivedAt !== null,
    canDispute: canDispute(b),
    disputed: b.disputedAt !== null,
    // Trips published before vehicles were copied onto them fall back to the driver's own.
    driver: showDriver
      ? {
          name: b.trip.driver.fullName,
          phone: b.trip.driver.phone,
          vehicle: b.trip.vehicle ?? `${profile?.colour} ${profile?.vehicleMake} ${profile?.vehicleModel}`,
          plate: b.trip.plate ?? profile?.plate ?? '',
        }
      : null,
    payTo:
      (paid || b.status === 'BOARDED') && fleet?.payTo === 'FLEET'
        ? { fleet: fleet.name, bankName: fleet.bankName!, accountName: fleet.accountName!, accountNumber: fleet.accountNumber! }
        : null,
    canCancel: open,
    refundIfCancelledNow: paid && open && refundable({ ...b, paidAt: b.paidAt! }, boardsAt),
    refundDue: b.refundDue,
    tripCancelled: b.trip.status === 'CANCELLED',
  };
}

function verified(_req: Request, res: Response, next: NextFunction) {
  const user = res.locals.user as PublicUser;
  if (!user.emailVerified || !user.phoneVerified) throw new HttpError(403, 'Verify your email and phone first');
  next();
}

export function rideRouter(db: Db, { requireAuth }: ReturnType<typeof createGuards>) {
  const router = Router();
  router.use(requireAuth, verified);

  router.get('/places', async (_req, res) => {
    const places = await db.location.findMany({
      where: { stops: { some: { route: { active: true } } } },
      orderBy: { name: 'asc' },
    });
    res.json({ places: places.map(({ id, name }) => ({ id, name })) });
  });

  router.get('/', async (req, res) => {
    const { from, to, date } = rideSearchSchema.parse(req.query);
    // The day as it runs in Nigeria (UTC+1).
    const start = new Date(`${date}T00:00:00+01:00`);
    const boarding = { gt: new Date(Math.max(Date.now(), start.getTime())), lt: new Date(start.getTime() + 24 * HOUR) };
    const where = {
      status: 'SCHEDULED',
      driverId: { not: res.locals.user.id },
      driver: { driver: { status: 'APPROVED' } },
      AND: [{ stops: { some: { locationId: from, expectedAt: boarding } } }, { stops: { some: { locationId: to } } }],
    } satisfies Prisma.TripWhereInput;
    await releaseExpired(db, (await db.trip.findMany({ where, select: { id: true } })).map((t) => t.id));
    const trips = await db.trip.findMany({
      where,
      include: { stops: { include: { location: true } }, legs: true, fares: true, driver: { include: { driver: true } } },
      take: 200,
    });

    const rides: Ride[] = [];
    for (const trip of trips) {
      const a = trip.stops.find((s) => s.locationId === from)!;
      const b = trip.stops.find((s) => s.locationId === to)!;
      const fare = trip.fares.find((f) => f.fromPosition === a.position && f.toPosition === b.position);
      if (!fare) continue;
      const busiest = Math.max(...trip.legs.filter((l) => l.position >= a.position && l.position < b.position).map((l) => l.seatsTaken));
      if (busiest >= trip.seats) continue;
      const profile = trip.driver.driver!;
      rides.push({
        tripId: trip.id,
        fromPosition: a.position,
        toPosition: b.position,
        from: a.location.name,
        to: b.location.name,
        boardsAt: a.expectedAt!.toISOString(),
        price: fare.amountKobo / 100,
        seatsLeft: trip.seats - busiest,
        driverName: firstName(trip.driver.fullName),
        vehicle: trip.vehicle ?? `${profile.colour} ${profile.vehicleMake} ${profile.vehicleModel}`,
      });
    }
    rides.sort((x, y) => x.price - y.price || x.boardsAt.localeCompare(y.boardsAt));
    res.json({ rides });
  });

  return router;
}

export function bookingRouter(db: Db, { requireAuth }: ReturnType<typeof createGuards>) {
  const router = Router();
  router.use(requireAuth, verified);
  const bookingId = z.uuid('Unknown booking');

  async function mine(id: string, passengerId: string) {
    const booking = await db.booking.findFirst({ where: { id, passengerId }, include });
    if (!booking) throw new HttpError(404, 'Unknown booking');
    await releaseExpired(db, [booking.tripId]);
    return db.booking.findUniqueOrThrow({ where: { id }, include });
  }
  const send = async (res: Response, id: string, status = 200) =>
    res.status(status).json({ booking: toView(await mine(id, res.locals.user.id)) });

  router.get('/', async (_req, res) => {
    const where = { passengerId: res.locals.user.id };
    await releaseExpired(db, (await db.booking.findMany({ where, select: { tripId: true } })).map((b) => b.tripId));
    const bookings = await db.booking.findMany({ where, include, orderBy: { createdAt: 'desc' }, take: 50 });
    res.json({ bookings: bookings.map(toView) });
  });

  /** Holds seats while the passenger pays. */
  router.post('/', async (req, res) => {
    const input = holdSchema.parse(req.body);
    const passengerId: string = res.locals.user.id;
    await releaseExpired(db, [input.tripId]);
    const rules = await readSettings(db);

    const id = await db.$transaction(async (tx) => {
      // One request at a time per passenger, so a double tap cannot hold twice.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${passengerId}))`;
      const trip = await tx.trip.findFirst({
        where: { id: input.tripId, status: 'SCHEDULED', driver: { driver: { status: 'APPROVED' } } },
        include: { stops: true, fares: true },
      });
      const boardsAt = trip?.stops.find((s) => s.position === input.fromPosition)?.expectedAt;
      const fare = trip?.fares.find((f) => f.fromPosition === input.fromPosition && f.toPosition === input.toPosition);
      if (!trip || !fare || !boardsAt || boardsAt <= new Date()) throw new HttpError(409, 'That ride is no longer available');
      if (trip.driverId === passengerId) throw new HttpError(400, 'You cannot book your own trip');
      const already = await tx.booking.findFirst({
        where: { tripId: trip.id, passengerId, status: { in: ['HELD', 'CONFIRMED', 'BOARDED'] } },
      });
      if (already) throw new HttpError(409, 'You already have a booking on this trip. See My bookings');
      if (!(await takeSeats(tx, input, trip.seats))) throw new HttpError(409, 'Not enough seats left');

      const fareKobo = fare.amountKobo * input.seats;
      const booking = await tx.booking.create({
        data: {
          ...input,
          passengerId,
          fareKobo,
          feeKobo: Math.round((fareKobo * rules.bookingFeePercent) / 100),
          pin: String(randomInt(10_000)).padStart(4, '0'),
          freeCancelHours: rules.freeCancelHours,
          graceMinutes: rules.graceMinutes,
          graceCutoffHours: rules.graceCutoffHours,
          waitMinutes: rules.waitMinutes,
          holdExpiresAt: new Date(Date.now() + rules.holdMinutes * 60_000),
        },
      });
      return booking.id;
    });
    await send(res, id, 201);
  });

  /** Stand-in for Paystack. No money moves. Remove when real payment is added. */
  router.post('/:id/pay', async (req, res) => {
    const id = bookingId.parse(req.params.id);
    const booking = await mine(id, res.locals.user.id);
    const moved = await db.booking.updateMany({
      where: { id, status: 'HELD', holdExpiresAt: { gt: new Date() } },
      data: { status: 'CONFIRMED', paidAt: new Date(), paymentProvider: 'simulated' },
    });
    if (moved.count === 0 && booking.status !== 'CONFIRMED') {
      throw new HttpError(409, 'That hold has ended. Search again');
    }
    await send(res, id);
  });

  router.post('/:id/cancel', async (req, res) => {
    const id = bookingId.parse(req.params.id);
    const booking = await mine(id, res.locals.user.id);
    const boardsAt = boardingTime(booking);
    if (boardsAt <= new Date()) throw new HttpError(409, 'The boarding time has passed');
    await db.$transaction(async (tx) => {
      const refundDue = booking.status === 'CONFIRMED' && refundable({ ...booking, paidAt: booking.paidAt! }, boardsAt);
      const moved = await tx.booking.updateMany({
        where: { id, status: booking.status === 'CONFIRMED' ? 'CONFIRMED' : 'HELD' },
        data: { status: 'CANCELLED', cancelledAt: new Date(), refundDue },
      });
      if (moved.count === 0) throw new HttpError(409, 'That booking cannot be cancelled. Refresh and check it');
      await freeSeats(tx, booking);
    });
    await send(res, id);
  });

  /** "I'm here". Location is optional: a passenger who refuses it can still check in. */
  router.post('/:id/checkin', async (req, res) => {
    const id = bookingId.parse(req.params.id);
    const { latitude, longitude } = checkInSchema.parse(req.body);
    const booking = await mine(id, res.locals.user.id);
    if (!booking.checkedInAt) {
      if (!canCheckIn(booking)) throw new HttpError(409, 'Check-in opens 2 hours before your pick-up time');
      await db.booking.updateMany({
        where: { id, status: 'CONFIRMED', checkedInAt: null },
        data: { checkedInAt: new Date(), checkInLat: latitude, checkInLng: longitude },
      });
    }
    await send(res, id);
  });

  router.post('/:id/dispute', async (req, res) => {
    const id = bookingId.parse(req.params.id);
    const { note } = disputeSchema.parse(req.body);
    const booking = await mine(id, res.locals.user.id);
    if (!canDispute(booking)) throw new HttpError(409, 'There is nothing to dispute on this booking yet');
    await db.booking.updateMany({ where: { id, disputedAt: null }, data: { disputedAt: new Date(), disputeNote: note } });
    await send(res, id);
  });

  return router;
}
