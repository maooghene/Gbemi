import { Prisma, type Db } from '@gbemi/database';
import {
  assignSchema,
  documentUploadSchema,
  fleetNameSchema,
  fleetPaymentSchema,
  inviteSchema,
  normalizePhone,
  vehicleDocumentTypes,
  vehicleDocumentTypeSchema,
  vehicleSchema,
  type FleetInvitation,
  type FleetTrip,
  type FleetView,
  type PublicUser,
} from '@gbemi/validation';
import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import type { createGuards } from '../lib/auth';
import { readPicture } from '../lib/documents';
import { HttpError } from '../lib/errors';
import type { FileStore } from '../lib/files';
import { toVehicle, vehicleInclude } from '../lib/fleet';

function verified(_req: Request, res: Response, next: NextFunction) {
  const user = res.locals.user as PublicUser;
  if (!user.emailVerified || !user.phoneVerified) throw new HttpError(403, 'Verify your email and phone first');
  next();
}

const taken = (message: string) => (error: unknown) => {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new HttpError(409, message);
  throw error;
};

export function fleetRouter(db: Db, { requireAuth }: ReturnType<typeof createGuards>, files: FileStore) {
  const router = Router();
  router.use(requireAuth, verified);
  const uuid = z.uuid('Not found');
  const me = (res: Response) => res.locals.user as PublicUser;

  async function membership(userId: string) {
    const member = await db.fleetMember.findUnique({ where: { userId }, include: { fleet: true } });
    if (!member) throw new HttpError(404, 'You are not in a fleet');
    return member;
  }
  /** Only owners and managers run a fleet. */
  async function running(userId: string) {
    const member = await membership(userId);
    if (member.kind === 'DRIVER') throw new HttpError(403, 'Ask your fleet owner or manager');
    return member;
  }
  async function myVehicle(id: unknown, fleetId: string) {
    const vehicle = await db.fleetVehicle.findFirst({ where: { id: uuid.parse(id), fleetId }, include: vehicleInclude });
    if (!vehicle) throw new HttpError(404, 'Unknown vehicle');
    return vehicle;
  }
  const hasUpcomingTrips = async (driverId: string, fleetId: string) =>
    (await db.trip.count({
      where: { driverId, fleetId, status: 'SCHEDULED', departsAt: { gt: new Date(Date.now() - 86_400_000) } },
    })) > 0;

  async function view(userId: string): Promise<{ fleet: FleetView | null; invitations: FleetInvitation[] }> {
    const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
    const member = await db.fleetMember.findUnique({ where: { userId }, include: { fleet: true } });
    if (!member) {
      const invites = await db.fleetMember.findMany({
        where: { userId: null, contact: { in: [user.email, user.phone] } },
        include: { fleet: true },
      });
      return { fleet: null, invitations: invites.map((i) => ({ id: i.id, fleetName: i.fleet.name, kind: i.kind })) };
    }
    const { fleet } = member;
    const runs = member.kind !== 'DRIVER';
    const [vehicles, members] = await Promise.all([
      db.fleetVehicle.findMany({
        where: { fleetId: fleet.id, ...(runs ? {} : { driverId: userId }) },
        include: vehicleInclude,
        orderBy: { createdAt: 'asc' },
      }),
      runs
        ? db.fleetMember.findMany({
            where: { fleetId: fleet.id },
            include: { user: { include: { driver: true } } },
            orderBy: { createdAt: 'asc' },
          })
        : [],
    ]);
    return {
      invitations: [],
      fleet: {
        id: fleet.id,
        name: fleet.name,
        myKind: member.kind,
        payment: {
          payTo: fleet.payTo,
          bankName: fleet.bankName ?? '',
          accountName: fleet.accountName ?? '',
          accountNumber: fleet.accountNumber ?? '',
        },
        vehicles: vehicles.map(toVehicle),
        members: members.map((m) => ({
          id: m.id,
          userId: m.userId,
          name: m.user?.fullName ?? null,
          contact: m.contact,
          kind: m.kind,
          approvedDriver: m.user?.driver?.status === 'APPROVED',
        })),
      },
    };
  }
  const reply = async (res: Response, status = 200) => res.status(status).json(await view(me(res).id));

  router.get('/', async (_req, res) => reply(res));

  router.post('/', async (req, res) => {
    const { name } = fleetNameSchema.parse(req.body);
    const user = me(res);
    await db.fleet
      .create({ data: { name, members: { create: { userId: user.id, contact: user.email, kind: 'OWNER' } } } })
      .catch(taken('That name is taken, or you are already in a fleet'));
    await reply(res, 201);
  });

  router.put('/payment', async (req, res) => {
    const input = fleetPaymentSchema.parse(req.body);
    const { fleetId } = await running(me(res).id);
    await db.$transaction([
      db.fleet.update({
        where: { id: fleetId },
        data: input.payTo === 'FLEET' ? input : { payTo: 'DRIVER' },
      }),
      // Every change is recorded, without keeping the full number in the log.
      db.auditLog.create({
        data: {
          actor: me(res).id,
          action: 'fleet.payment',
          targetId: fleetId,
          detail: { payTo: input.payTo, accountEnds: input.accountNumber.slice(-4) },
        },
      }),
    ]);
    await reply(res);
  });

  router.post('/members', async (req, res) => {
    const input = inviteSchema.parse(req.body);
    const mine = await running(me(res).id);
    if (input.kind === 'MANAGER' && mine.kind !== 'OWNER') throw new HttpError(403, 'Only the owner can invite managers');
    const contact = input.contact.includes('@') ? input.contact.toLowerCase() : normalizePhone(input.contact);
    if (!contact) throw new HttpError(400, 'Enter a valid email or Nigerian phone number');
    if ((await db.fleetMember.count({ where: { fleetId: mine.fleetId } })) >= 200) {
      throw new HttpError(409, 'That is the most people a fleet can have');
    }
    // Saved whether or not an account exists, so this cannot be used to find out who has one.
    await db.fleetMember
      .create({ data: { fleetId: mine.fleetId, contact, kind: input.kind } })
      .catch(taken('You have already added that person'));
    await reply(res, 201);
  });

  router.post('/invitations/:id', async (req, res) => {
    const { accept } = z.object({ accept: z.boolean() }).parse(req.body);
    const user = me(res);
    const where = { id: uuid.parse(req.params.id), userId: null, contact: { in: [user.email, user.phone] } };
    if (accept) {
      const moved = await db.fleetMember
        .updateMany({ where, data: { userId: user.id } })
        .catch(taken('Leave your current fleet first'));
      if (!moved.count) throw new HttpError(404, 'That invitation is gone');
    } else {
      await db.fleetMember.deleteMany({ where });
    }
    await reply(res);
  });

  /** Removes someone, cancels an invitation, or lets you leave. */
  router.delete('/members/:id', async (req, res) => {
    const userId = me(res).id;
    const mine = await membership(userId);
    const target = await db.fleetMember.findFirst({ where: { id: uuid.parse(req.params.id), fleetId: mine.fleetId } });
    if (!target) throw new HttpError(404, 'Not found');
    if (target.kind === 'OWNER') throw new HttpError(409, 'The owner cannot be removed');
    const leaving = target.id === mine.id;
    const allowed = leaving || mine.kind === 'OWNER' || (mine.kind === 'MANAGER' && target.kind === 'DRIVER');
    if (!allowed) throw new HttpError(403, 'You cannot remove that person');
    if (target.userId) {
      if (await hasUpcomingTrips(target.userId, mine.fleetId)) {
        throw new HttpError(409, 'Cancel or complete their upcoming trips first');
      }
      await db.fleetVehicle.updateMany({ where: { fleetId: mine.fleetId, driverId: target.userId }, data: { driverId: null } });
    }
    await db.fleetMember.delete({ where: { id: target.id } });
    await reply(res);
  });

  /** For a driver to leave without seeing the member list. */
  router.post('/leave', async (_req, res) => {
    const userId = me(res).id;
    const mine = await membership(userId);
    if (mine.kind === 'OWNER') throw new HttpError(409, 'The owner cannot leave');
    if (await hasUpcomingTrips(userId, mine.fleetId)) throw new HttpError(409, 'Cancel or complete your upcoming trips first');
    await db.fleetVehicle.updateMany({ where: { driverId: userId }, data: { driverId: null } });
    await db.fleetMember.delete({ where: { id: mine.id } });
    await reply(res);
  });

  router.post('/vehicles', async (req, res) => {
    const input = vehicleSchema.parse(req.body);
    const { fleetId } = await running(me(res).id);
    await db.fleetVehicle.create({ data: { ...input, fleetId } }).catch(taken('That plate number is already registered'));
    await reply(res, 201);
  });

  router.put('/vehicles/:id/documents/:type', async (req, res) => {
    const type = vehicleDocumentTypeSchema.parse(req.params.type);
    const input = documentUploadSchema.parse(req.body);
    const data = readPicture(input);
    const { fleetId } = await running(me(res).id);
    const vehicle = await myVehicle(req.params.id, fleetId);
    const old = vehicle.documents.find((d) => d.type === type);
    const fileKey = await files.save(data);
    const values = { fileKey, mimeType: input.mimeType, expiresOn: new Date(input.expiresOn), uploadedAt: new Date() };
    try {
      await db.$transaction(async (tx) => {
        await tx.fleetVehicleDocument.upsert({
          where: { vehicleId_type: { vehicleId: vehicle.id, type } },
          create: { vehicleId: vehicle.id, type, ...values },
          update: values,
        });
        // New papers go to review once both are in.
        const count = await tx.fleetVehicleDocument.count({ where: { vehicleId: vehicle.id } });
        await tx.fleetVehicle.update({
          where: { id: vehicle.id },
          data: { status: count === vehicleDocumentTypes.length ? 'PENDING' : 'DRAFT', reviewNote: null },
        });
      });
    } catch (error) {
      await files.remove(fileKey);
      throw error;
    }
    if (old) await files.remove(old.fileKey);
    await reply(res);
  });

  router.put('/vehicles/:id/driver', async (req, res) => {
    const { userId } = assignSchema.parse(req.body);
    const { fleetId } = await running(me(res).id);
    const vehicle = await myVehicle(req.params.id, fleetId);
    if (vehicle.driverId === userId) return void (await reply(res));
    if (vehicle.driverId && (await hasUpcomingTrips(vehicle.driverId, fleetId))) {
      throw new HttpError(409, 'Its driver has upcoming trips. Cancel or complete them first');
    }
    if (userId) {
      if (!(await db.fleetMember.findFirst({ where: { userId, fleetId } }))) throw new HttpError(404, 'They are not in your fleet');
      if (await hasUpcomingTrips(userId, fleetId)) throw new HttpError(409, 'That driver has upcoming trips in another vehicle');
    }
    const before = vehicle.driverId;
    await db.$transaction(async (tx) => {
      if (userId) await tx.fleetVehicle.updateMany({ where: { driverId: userId }, data: { driverId: null } });
      await tx.fleetVehicle.update({ where: { id: vehicle.id }, data: { driverId: userId } });
      await tx.auditLog.create({
        data: { actor: me(res).id, action: 'fleet.assign', targetId: vehicle.id, detail: { from: before, to: userId } },
      });
    });
    await reply(res);
  });

  router.get('/trips', async (_req, res) => {
    const { fleetId } = await running(me(res).id);
    const rows = await db.trip.findMany({
      where: { fleetId, departsAt: { gte: new Date(Date.now() - 7 * 86_400_000) } },
      include: {
        driver: true,
        stops: { include: { location: true }, orderBy: { position: 'asc' } },
        bookings: { where: { status: { in: ['CONFIRMED', 'BOARDED', 'NO_SHOW'] } }, include: { passenger: true } },
      },
      orderBy: { departsAt: 'desc' },
      take: 100,
    });
    const balance = (b: { fareKobo: number; feeKobo: number }) => (b.fareKobo - b.feeKobo) / 100;
    const total = (list: { fareKobo: number; feeKobo: number }[]) => list.reduce((sum, b) => sum + balance(b), 0);
    const trips: FleetTrip[] = rows.map((t) => ({
      id: t.id,
      driverName: t.driver.fullName,
      plate: t.plate ?? '',
      journey: `${t.stops[0]!.location.name} to ${t.stops.at(-1)!.location.name}`,
      departsAt: t.departsAt.toISOString(),
      status: t.status,
      seats: t.seats,
      // People who did not show up owe nothing.
      expected: total(t.bookings.filter((b) => b.status !== 'NO_SHOW')),
      boarded: total(t.bookings.filter((b) => b.status === 'BOARDED')),
      passengers: t.bookings.map((b) => ({ name: b.passenger.fullName, seats: b.seats, status: b.status, balance: balance(b) })),
    }));
    res.json({ trips });
  });

  return router;
}
