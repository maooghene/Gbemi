import type { Db } from '@gbemi/database';

const journeyInclude = {
  stops: { include: { location: true }, orderBy: { position: 'asc' as const } },
  driver: { include: { driver: true } },
};

/** The trip a booking or a driver's trip id points to, in words. */
export async function journeyOf(db: Db, ref: { bookingId?: string | null; tripId?: string | null }) {
  const booking = ref.bookingId ? await db.booking.findUnique({ where: { id: ref.bookingId } }) : null;
  const tripId = booking?.tripId ?? ref.tripId;
  const trip = tripId ? await db.trip.findUnique({ where: { id: tripId }, include: journeyInclude }) : null;
  if (!trip) return null;
  const from = trip.stops[booking?.fromPosition ?? 0]!;
  const to = trip.stops[booking?.toPosition ?? trip.stops.length - 1]!;
  const car = trip.driver.driver;
  return {
    journey: `${from.location.name} to ${to.location.name}`,
    boardsAt: from.expectedAt ?? trip.departsAt,
    status: booking && booking.status !== 'CONFIRMED' && booking.status !== 'BOARDED' ? booking.status : trip.status,
    driver: trip.driver.fullName,
    driverPhone: trip.driver.phone,
    vehicle: trip.vehicle ?? (car?.plate ? `${car.colour} ${car.vehicleMake} ${car.vehicleModel}` : null),
    plate: trip.plate ?? car?.plate ?? null,
  };
}

export const placeOf = (i: { latitude: number | null; longitude: number | null; locatedAt: Date | null }) =>
  i.latitude !== null && i.longitude !== null && i.locatedAt
    ? { latitude: i.latitude, longitude: i.longitude, at: i.locatedAt.toISOString() }
    : null;
