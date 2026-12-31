import { Prisma, type Db } from '@gbemi/database';
import {
  documentTypeSchema,
  documentUploadSchema,
  documentTypes,
  driverDetailsSchema,
  reviewSchema,
  vehicleDocumentTypeSchema,
  type DriverApplication,
  type PublicUser,
} from '@gbemi/validation';
import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import type { createGuards } from '../lib/auth';
import { day, readPicture, today } from '../lib/documents';
import { HttpError } from '../lib/errors';
import type { FileStore } from '../lib/files';
import { toVehicle, vehicleInclude } from '../lib/fleet';
import type { IdentityCheck } from '../lib/identity';

type Guards = ReturnType<typeof createGuards>;
const include = { documents: true } satisfies Prisma.DriverProfileInclude;
type Profile = Prisma.DriverProfileGetPayload<{ include: typeof include }>;

function toApplication(p: Profile, fleetName: string | null = null): DriverApplication {
  return {
    userId: p.userId,
    status: p.status,
    identityChecked: p.ninCheckedAt !== null,
    identitySimulated: p.ninProvider === 'simulated',
    plate: p.plate,
    vehicleMake: p.vehicleMake,
    vehicleModel: p.vehicleModel,
    colour: p.colour,
    seats: p.seats,
    reviewNote: p.reviewNote,
    fleetName,
    documents: p.documents.map((d) => ({ type: d.type, expiresOn: day(d.expiresOn), expired: day(d.expiresOn) < today() })),
  };
}

function verified(_req: Request, res: Response, next: NextFunction) {
  const user = res.locals.user as PublicUser;
  if (!user.emailVerified || !user.phoneVerified) throw new HttpError(403, 'Verify your email and phone first');
  next();
}

/** Any change to an application sends it back for review and pauses driving. */
async function reopen(tx: Prisma.TransactionClient, userId: string) {
  const changed = await tx.driverProfile.updateMany({
    where: { userId, status: { not: 'PENDING' } },
    data: { status: 'DRAFT' },
  });
  if (changed.count === 0) throw new HttpError(409, 'Your application is being reviewed. Wait for the result');
  await tx.roleAssignment.deleteMany({ where: { userId, role: 'DRIVER' } });
}

export function driverRouter(db: Db, { requireAuth }: Guards, files: FileStore, identity: IdentityCheck) {
  const router = Router();
  router.use(requireAuth, verified);

  const find = (userId: string) => db.driverProfile.findUnique({ where: { userId }, include });
  const myFleet = async (userId: string) =>
    (await db.fleetMember.findUnique({ where: { userId }, include: { fleet: true } }))?.fleet.name ?? null;
  const reply = async (res: Response) => {
    const profile = await find(res.locals.user.id);
    const fleetName = await myFleet(res.locals.user.id);
    res.json({ application: profile ? toApplication(profile, fleetName) : null, fleetName });
  };

  router.get('/', async (_req, res) => reply(res));

  router.put('/', async (req, res) => {
    const { nin, ...vehicle } = driverDetailsSchema.parse(req.body);
    const user = res.locals.user as PublicUser;
    const existing = await find(user.id);
    if (!vehicle.plate && !(await myFleet(user.id))) throw new HttpError(400, 'Enter your vehicle details');
    if (existing?.status === 'PENDING') throw new HttpError(409, 'Your application is being reviewed. Wait for the result');

    let checked: { ninCheckedAt: Date; ninProvider: string } | undefined;
    if (nin) {
      if (!(await identity.check(nin, user.fullName))) throw new HttpError(400, 'We could not confirm that NIN');
      checked = { ninCheckedAt: new Date(), ninProvider: identity.provider };
    } else if (!existing?.ninCheckedAt) {
      throw new HttpError(400, 'Enter your NIN');
    }

    // Fields left out must be cleared, not kept from before.
    const empty = { plate: null, vehicleMake: null, vehicleModel: null, colour: null, seats: null };
    await db
      .$transaction(async (tx) => {
        if (existing) {
          await reopen(tx, user.id);
          await tx.driverProfile.update({ where: { userId: user.id }, data: { ...empty, ...vehicle, ...checked } });
        } else {
          await tx.driverProfile.create({ data: { userId: user.id, ...vehicle, ...checked } });
        }
      })
      .catch((error) => {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          throw new HttpError(409, 'That plate number is already registered');
        }
        throw error;
      });
    await reply(res);
  });

  router.put('/documents/:type', async (req, res) => {
    const type = documentTypeSchema.parse(req.params.type);
    const input = documentUploadSchema.parse(req.body);
    const data = readPicture(input);

    const userId: string = res.locals.user.id;
    const profile = await find(userId);
    if (!profile) throw new HttpError(400, 'Save your vehicle details first');
    const old = profile.documents.find((d) => d.type === type);
    const fileKey = await files.save(data);
    const values = { fileKey, mimeType: input.mimeType, expiresOn: new Date(input.expiresOn), uploadedAt: new Date() };
    try {
      await db.$transaction(async (tx) => {
        await reopen(tx, userId);
        await tx.driverDocument.upsert({
          where: { userId_type: { userId, type } },
          create: { userId, type, ...values },
          update: values,
        });
      });
    } catch (error) {
      await files.remove(fileKey);
      throw error;
    }
    if (old) await files.remove(old.fileKey);
    await reply(res);
  });

  router.post('/submit', async (_req, res) => {
    const userId: string = res.locals.user.id;
    const profile = await find(userId);
    if (!profile?.ninCheckedAt) throw new HttpError(400, 'Save your details first');
    const ok = (type: string) => profile.documents.some((d) => d.type === type && day(d.expiresOn) >= today());
    // Without a vehicle of their own, only the licence is theirs to show.
    const needed = profile.plate ? documentTypes : (['LICENCE'] as const);
    if (!needed.every(ok)) {
      throw new HttpError(400, profile.plate ? 'Upload all three documents, none of them expired' : "Upload your driver's licence, not expired");
    }
    const moved = await db.driverProfile.updateMany({
      where: { userId, status: 'DRAFT' },
      data: { status: 'PENDING', submittedAt: new Date(), reviewNote: null },
    });
    if (moved.count === 0) throw new HttpError(409, 'Change something before sending it again');
    await reply(res);
  });

  return router;
}

export function reviewRouter(db: Db, { requireAuth, requireRole }: Guards, files: FileStore) {
  const router = Router();
  router.use(requireAuth, requireRole('PLATFORM_ADMIN', 'VERIFICATION_OFFICER'));
  const userIdSchema = z.uuid('Unknown driver');

  router.get('/vehicles', async (_req, res) => {
    const vehicles = await db.fleetVehicle.findMany({
      where: { status: 'PENDING' },
      include: { ...vehicleInclude, fleet: true },
      orderBy: { createdAt: 'asc' },
      take: 50,
    });
    res.json({ vehicles: vehicles.map((v) => ({ ...toVehicle(v), fleetName: v.fleet.name })) });
  });

  router.get('/vehicles/:id/documents/:type', async (req, res) => {
    const vehicleId = z.uuid('Unknown vehicle').parse(req.params.id);
    const type = vehicleDocumentTypeSchema.parse(req.params.type);
    const doc = await db.fleetVehicleDocument.findUnique({ where: { vehicleId_type: { vehicleId, type } } });
    if (!doc) throw new HttpError(404, 'No such document');
    const data = await files.read(doc.fileKey);
    await db.auditLog.create({ data: { actor: res.locals.user.id, action: 'document.view', targetId: vehicleId, detail: { type } } });
    res.set('cache-control', 'no-store').json({ mimeType: doc.mimeType, base64: data.toString('base64') });
  });

  router.post('/vehicles/:id', async (req, res) => {
    const id = z.uuid('Unknown vehicle').parse(req.params.id);
    const { decision, note } = reviewSchema.parse(req.body);
    const reviewer = res.locals.user as PublicUser;
    const status = { APPROVE: 'APPROVED', REQUEST_CHANGES: 'CHANGES_REQUESTED', REJECT: 'REJECTED' } as const;
    await db.$transaction(async (tx) => {
      const vehicle = await tx.fleetVehicle.findUnique({ where: { id } });
      const own = vehicle && (await tx.fleetMember.findFirst({ where: { userId: reviewer.id, fleetId: vehicle.fleetId } }));
      if (own && !reviewer.roles.includes('PLATFORM_ADMIN')) {
        throw new HttpError(403, "Someone else must review your own fleet's vehicle");
      }
      const moved = await tx.fleetVehicle.updateMany({
        where: { id, status: 'PENDING' },
        data: { status: status[decision], reviewNote: note || null },
      });
      if (moved.count === 0) throw new HttpError(409, 'This vehicle is no longer waiting for review');
      if (decision === 'APPROVE' && (await tx.fleetVehicleDocument.count({ where: { vehicleId: id, expiresOn: { lt: new Date(today()) } } }))) {
        throw new HttpError(400, 'A document has expired. Ask the fleet for a new one');
      }
      await tx.auditLog.create({ data: { actor: reviewer.id, action: 'vehicle.review', targetId: id, detail: { decision, note } } });
    });
    res.status(204).end();
  });

  router.get('/', async (_req, res) => {
    const profiles = await db.driverProfile.findMany({
      where: { status: 'PENDING' },
      include: { ...include, user: true },
      orderBy: { submittedAt: 'asc' },
      take: 50,
    });
    res.json({
      applications: profiles.map((p) => ({
        ...toApplication(p),
        fullName: p.user.fullName,
        email: p.user.email,
        phone: p.user.phone,
      })),
    });
  });

  router.get('/:userId/documents/:type', async (req, res) => {
    const userId = userIdSchema.parse(req.params.userId);
    const type = documentTypeSchema.parse(req.params.type);
    const doc = await db.driverDocument.findUnique({ where: { userId_type: { userId, type } } });
    if (!doc) throw new HttpError(404, 'No such document');
    const data = await files.read(doc.fileKey);
    await db.auditLog.create({ data: { actor: res.locals.user.id, action: 'document.view', targetId: userId, detail: { type } } });
    res.set('cache-control', 'no-store').json({ mimeType: doc.mimeType, base64: data.toString('base64') });
  });

  router.post('/:userId', async (req, res) => {
    const userId = userIdSchema.parse(req.params.userId);
    const { decision, note } = reviewSchema.parse(req.body);
    const reviewer = res.locals.user as PublicUser;
    if (reviewer.id === userId && !reviewer.roles.includes('PLATFORM_ADMIN')) {
      throw new HttpError(403, 'Someone else must review your own application');
    }
    const status = { APPROVE: 'APPROVED', REQUEST_CHANGES: 'CHANGES_REQUESTED', REJECT: 'REJECTED' } as const;
    await db.$transaction(async (tx) => {
      const moved = await tx.driverProfile.updateMany({
        where: { userId, status: 'PENDING' },
        data: { status: status[decision], reviewNote: note || null, reviewedById: reviewer.id, reviewedAt: new Date() },
      });
      if (moved.count === 0) throw new HttpError(409, 'This application is no longer waiting for review');
      if (decision === 'APPROVE') {
        const expired = await tx.driverDocument.count({ where: { userId, expiresOn: { lt: new Date(today()) } } });
        if (expired) throw new HttpError(400, 'A document has expired. Ask the driver for a new one');
        await tx.roleAssignment.upsert({
          where: { userId_role_scopeId: { userId, role: 'DRIVER', scopeId: '' } },
          create: { userId, role: 'DRIVER' },
          update: {},
        });
      }
      await tx.auditLog.create({ data: { actor: reviewer.id, action: 'driver.review', targetId: userId, detail: { decision, note } } });
    });
    res.status(204).end();
  });

  return router;
}
