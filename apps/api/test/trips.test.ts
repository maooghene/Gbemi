import { createDb } from '@gbemi/database';
import { nigeriaTomorrow } from '@gbemi/validation';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { loadEnvFile, readConfig } from '../src/config';

loadEnvFile();
const url = process.env.TEST_DATABASE_URL;
const safe = !!url && new URL(url).pathname.includes('test');

describe.skipIf(!safe)('trips', () => {
  const db = createDb(url ?? '');
  const config = readConfig({ NODE_ENV: 'test', DATABASE_URL: url, JWT_SECRET: 'j'.repeat(40), OTP_SECRET: 'o'.repeat(40) });
  const app = createApp(db, config, { send: async () => {} });

  beforeEach(async () => {
    await db.trip.deleteMany();
    await db.route.deleteMany();
    await db.location.deleteMany();
    await db.setting.deleteMany();
    await db.user.deleteMany();
  });
  afterAll(async () => {
    await db.trip.deleteMany();
    await db.$disconnect();
  });

  async function setup({ approved = true } = {}) {
    const res = await request(app)
      .post('/v1/auth/register')
      .send({ fullName: 'Test Driver', email: 't@example.com', phone: '08031111111', password: 'a-long-password' });
    const userId: string = res.body.user.id;
    await db.user.update({ where: { id: userId }, data: { emailVerifiedAt: new Date(), phoneVerifiedAt: new Date() } });
    if (approved) {
      await db.roleAssignment.create({ data: { userId, role: 'DRIVER' } });
      await db.driverProfile.create({
        data: {
          userId, status: 'APPROVED', plate: 'TEST123', vehicleMake: 'Toyota', vehicleModel: 'Sienna', colour: 'Blue', seats: 6,
          documents: {
            create: (['LICENCE', 'VEHICLE_LICENCE', 'INSURANCE'] as const).map((type) => ({
              type, fileKey: 'x', mimeType: 'image/png', expiresOn: new Date('2099-01-01'),
            })),
          },
        },
      });
    }
    const stops = [];
    for (const name of ['Lagos', 'Sagamu', 'Ibadan']) stops.push(await db.location.create({ data: { name } }));
    const [a, b, c] = stops.map((s) => s.id) as [string, string, string];
    const route = await db.route.create({
      data: {
        name: 'Lagos to Ibadan',
        stops: { create: stops.map((s, position) => ({ locationId: s.id, position })) },
        fares: {
          create: [
            { fromLocationId: a, toLocationId: c, amountKobo: 1_000_000 },
            { fromLocationId: a, toLocationId: b, amountKobo: 400_000 },
          ],
        },
      },
    });
    const auth = { authorization: `Bearer ${res.body.accessToken}` };
    const trip = {
      routeId: route.id, date: nigeriaTomorrow(), time: '07:30', seats: 4, minutesToStops: [60],
      fares: [{ fromPosition: 0, toPosition: 2, amount: 15000 }, { fromPosition: 0, toPosition: 1, amount: 2000 }],
    };
    return {
      userId,
      trip,
      publish: (change: object = {}) => request(app).post('/v1/trips').set(auth).send({ ...trip, ...change }),
      get: (path: string) => request(app).get(`/v1/trips${path}`).set(auth),
      cancel: (id: string) => request(app).post(`/v1/trips/${id}/cancel`).set(auth),
    };
  }

  it('publishes a trip with stops, legs and fares, then cancels it', async () => {
    const t = await setup();
    const res = await t.publish().expect(201);
    expect(res.body.trip.departsAt).toBe(`${t.trip.date}T06:30:00.000Z`);
    expect(res.body.trip.stops.map((s: { expectedAt: string | null }) => s.expectedAt)).toEqual([
      `${t.trip.date}T06:30:00.000Z`,
      `${t.trip.date}T07:30:00.000Z`,
      null,
    ]);
    expect(await db.tripLeg.count()).toBe(2);
    await t.publish().expect(409);
    await t.cancel(res.body.trip.id).expect(204);
    await t.cancel(res.body.trip.id).expect(409);
  });

  it('keeps fares inside the limit an admin sets', async () => {
    const t = await setup();
    const fare = (amount: number) => ({ fares: [{ fromPosition: 0, toPosition: 2, amount }, t.trip.fares[1]] });
    await t.publish(fare(15001)).expect(400);
    await t.publish(fare(4999)).expect(400);
    await db.setting.create({ data: { key: 'fareBandPercent', value: 10 } });
    await t.publish(fare(15000)).expect(400);
    await t.publish({ fares: [{ fromPosition: 0, toPosition: 2, amount: 11000 }, { fromPosition: 0, toPosition: 1, amount: 3600 }] }).expect(201);
  });

  it('refuses the past, too many seats, missing stop times and missing fares', async () => {
    const t = await setup();
    await t.publish({ date: '2020-01-01' }).expect(400);
    await t.publish({ seats: 7 }).expect(400);
    await t.publish({ minutesToStops: [] }).expect(400);
    await t.publish({ fares: [t.trip.fares[0]] }).expect(400);
  });

  it('is only for approved drivers', async () => {
    const t = await setup({ approved: false });
    await t.publish().expect(403);
    await db.roleAssignment.create({ data: { userId: t.userId, role: 'DRIVER' } });
    await t.publish().expect(403);
  });
});
