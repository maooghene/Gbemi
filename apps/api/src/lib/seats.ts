import type { Db, Prisma } from '@gbemi/database';

type Held = { tripId: string; fromPosition: number; toPosition: number; seats: number };
const legsOf = (b: Held) => ({ tripId: b.tripId, position: { gte: b.fromPosition, lt: b.toPosition } });

/** Takes seats on every stretch of the journey, or returns false. Run inside a transaction and roll back on false. */
export async function takeSeats(tx: Prisma.TransactionClient, booking: Held, tripSeats: number) {
  const changed = await tx.tripLeg.updateMany({
    where: { ...legsOf(booking), seatsTaken: { lte: tripSeats - booking.seats } },
    data: { seatsTaken: { increment: booking.seats } },
  });
  return changed.count === booking.toPosition - booking.fromPosition;
}

export async function freeSeats(tx: Prisma.TransactionClient, booking: Held) {
  await tx.tripLeg.updateMany({ where: legsOf(booking), data: { seatsTaken: { decrement: booking.seats } } });
}

/** Gives back seats from holds nobody paid for. Safe to run twice at once. */
export async function releaseExpired(db: Db, tripIds: string[]) {
  const stale = await db.booking.findMany({
    where: { tripId: { in: tripIds }, status: 'HELD', holdExpiresAt: { lte: new Date() } },
  });
  for (const booking of stale) {
    await db.$transaction(async (tx) => {
      const moved = await tx.booking.updateMany({ where: { id: booking.id, status: 'HELD' }, data: { status: 'EXPIRED' } });
      if (moved.count) await freeSeats(tx, booking);
    });
  }
}
