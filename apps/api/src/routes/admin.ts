import { Prisma, type Db } from '@gbemi/database';
import { faresSchema, routeSchema, settingsSchema, type AdminRoute, type PublicUser } from '@gbemi/validation';
import { Router } from 'express';
import { z } from 'zod';
import type { createGuards } from '../lib/auth';
import { HttpError } from '../lib/errors';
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

  router.get('/settings', async (_req, res) => {
    res.json({ settings: await readSettings(db) });
  });

  router.put('/settings', async (req, res) => {
    const input = settingsSchema.parse(req.body);
    await db.$transaction(async (tx) => {
      await tx.setting.upsert({
        where: { key: 'fareBandPercent' },
        create: { key: 'fareBandPercent', value: input.fareBandPercent },
        update: { value: input.fareBandPercent },
      });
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
