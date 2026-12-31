import type { Db, Prisma } from '@gbemi/database';
import type { FleetVehicleView, VehicleDocumentType } from '@gbemi/validation';
import { day, today } from './documents';
import { HttpError } from './errors';

export const vehicleInclude = { documents: true, driver: true } satisfies Prisma.FleetVehicleInclude;

export const toVehicle = (v: Prisma.FleetVehicleGetPayload<{ include: typeof vehicleInclude }>): FleetVehicleView => ({
  id: v.id,
  plate: v.plate,
  vehicleMake: v.vehicleMake,
  vehicleModel: v.vehicleModel,
  colour: v.colour,
  seats: v.seats,
  status: v.status,
  reviewNote: v.reviewNote,
  driverId: v.driverId,
  driverName: v.driver?.fullName ?? null,
  documents: v.documents.map((d) => ({
    type: d.type as VehicleDocumentType,
    expiresOn: day(d.expiresOn),
    expired: day(d.expiresOn) < today(),
  })),
});

/** The vehicle this driver would use now: their fleet's if one is assigned, otherwise their own. */
export async function drivingVehicle(db: Db, userId: string) {
  const profile = await db.driverProfile.findUnique({ where: { userId }, include: { documents: true } });
  if (profile?.status !== 'APPROVED') throw new HttpError(403, 'Your driver application is not approved');
  const licence = profile.documents.filter((d) => d.type === 'LICENCE');
  const assigned = await db.fleetVehicle.findUnique({ where: { driverId: userId }, include: { documents: true } });
  if (assigned) {
    if (assigned.status !== 'APPROVED') throw new HttpError(403, 'Your fleet vehicle is waiting for approval');
    return { ...assigned, fleetId: assigned.fleetId as string | null, papers: [...licence, ...assigned.documents] };
  }
  const { plate, vehicleMake, vehicleModel, colour, seats } = profile;
  if (!plate || !vehicleMake || !vehicleModel || !colour || !seats) {
    throw new HttpError(403, 'You have no vehicle. Add your own, or ask your fleet to assign one');
  }
  return { plate, vehicleMake, vehicleModel, colour, seats, fleetId: null as string | null, papers: profile.documents };
}
