import { createDb } from '@gbemi/database';
import { nigeriaTomorrow } from '@gbemi/validation';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { loadEnvFile, readConfig } from '../src/config';

loadEnvFile();
const url = process.env.TEST_DATABASE_URL;
const safe = !!url && new URL(url).pathname.includes('test');

describe.skipIf(!safe)('travel day', () => {
  const db = createDb(url ?? '');
  const config = readConfig({ NODE_ENV: 'test', DATABASE_URL: url, JWT_SECRET: 'j'.repeat(40), OTP_SECRET: 'o'.repeat(40) });
  const app = createApp(db, config, { send: async () => {} });
  const wipe = async () => {
    await db.trip.deleteMany();
    await db.route.deleteMany();
    await db.location.deleteMany();
    await db.setting.deleteMany();
    await db.user.deleteMany();
  };
  beforeEach(wipe);
  afterAll(async () => {
    await wipe();
    await db.$disconnect();
  });

  let n = 0;
  async function person(role?: 'PLATFORM_ADMIN' | 'DRIVER') {
    n += 1;
    const res = await request(app)
      .post('/v1/auth/register')
      .send({ fullName: `Person ${n}`, email: `v${n}@example.com`, phone: `0806000${String(n).padStart(4, '0')}`, password: 'a-long-password' });
    const id: string = res.body.user.id;
    await db.user.update({ where: { id }, data: { emailVerifiedAt: new Date(), phoneVerifiedAt: new Date() } });
    if (role) await db.roleAssignment.create({ data: { userId: id, role } });
    const auth = { authorization: `Bearer ${res.body.accessToken}` };
    return {
      id,
      get: (path: string) => request(app).get(`/v1${path}`).set(auth),
      post: (path: string, body: object = {}) => request(app).post(`/v1${path}`).set(auth).send(body),
    };
  }

  /** A published trip with one paid passenger. */
  async function setup() {
    const driver = await person('DRIVER');
    await db.driverProfile.create({
      data: {
        userId: driver.id, status: 'APPROVED', plate: 'TRIP123', vehicleMake: 'Toyota', vehicleModel: 'Sienna', colour: 'Blue', seats: 6,
        documents: {
          create: (['LICENCE', 'VEHICLE_LICENCE', 'INSURANCE'] as const).map((type) => ({
            type, fileKey: 'x', mimeType: 'image/png', expiresOn: new Date('2099-01-01'),
          })),
        },
      },
    });
    const places = [];
    for (const name of ['Lagos', 'Ibadan']) places.push(await db.location.create({ data: { name } }));
    const route = await db.route.create({
      data: {
        name: 'Lagos to Ibadan',
        stops: { create: places.map((p, position) => ({ locationId: p.id, position })) },
        fares: { create: [{ fromLocationId: places[0]!.id, toLocationId: places[1]!.id, amountKobo: 1_000_000 }] },
      },
    });
    const published = await driver
      .post('/trips', {
        routeId: route.id, date: nigeriaTomorrow(), time: '10:00', seats: 3, minutesToStops: [],
        fares: [{ fromPosition: 0, toPosition: 1, amount: 10000 }],
      })
      .expect(201);
    const tripId: string = published.body.trip.id;
    const rider = await person();
    const held = await rider.post('/bookings', { tripId, fromPosition: 0, toPosition: 1, seats: 1 }).expect(201);
    const id: string = held.body.booking.id;
    const paid = await rider.post(`/bookings/${id}/pay`).expect(200);
    const pin: string = paid.body.booking.pin;
    const wrong = pin === '0000' ? '1111' : '0000';
    /** Moves the pick-up time, standing in for the clock. */
    const dueIn = async (minutes: number) => {
      const at = new Date(Date.now() + minutes * 60_000);
      await db.trip.update({ where: { id: tripId }, data: { departsAt: at } });
      await db.tripStop.updateMany({ where: { tripId, position: 0 }, data: { expectedAt: at } });
    };
    const act = (path: string, body?: object) => driver.post(`/trips/${tripId}${path}`, body);
    return { driver, rider, tripId, id, pin, wrong, dueIn, act };
  }

  it('boards with the right PIN, then ends the trip', async () => {
    const t = await setup();
    await t.rider.post(`/bookings/${t.id}/checkin`).expect(409);
    await t.act('/stops/0/arrive').expect(409);
    await t.dueIn(30);
    await t.act(`/passengers/${t.id}/board`, { pin: t.pin }).expect(409); // not arrived yet
    await t.act('/stops/0/arrive').expect(200);
    await t.rider.post(`/bookings/${t.id}/checkin`, { latitude: 6.5, longitude: 3.4 }).expect(200);
    await t.act(`/passengers/${t.id}/board`, { pin: t.wrong }).expect(400);
    await t.act('/complete').expect(409);
    const boarded = await t.act(`/passengers/${t.id}/board`, { pin: t.pin }).expect(200);
    expect(boarded.body.trip.passengers[0].status).toBe('BOARDED');
    await t.rider.post(`/bookings/${t.id}/cancel`).expect(409);
    await t.act('/cancel').expect(409);
    await t.dueIn(-1);
    const done = await t.act('/complete').expect(200);
    expect(done.body.trip.status).toBe('COMPLETED');
  });

  it('locks the PIN after five tries', async () => {
    const t = await setup();
    await t.dueIn(10);
    await t.act('/stops/0/arrive').expect(200);
    for (let i = 0; i < 5; i++) await t.act(`/passengers/${t.id}/board`, { pin: t.wrong }).expect(400);
    await t.act(`/passengers/${t.id}/board`, { pin: t.pin }).expect(429);
  });

  it('allows "absent" only after the wait, and lets the passenger dispute it', async () => {
    const t = await setup();
    const admin = await person('PLATFORM_ADMIN');
    await t.dueIn(-10);
    await t.act('/stops/0/arrive').expect(200);
    // Arrived late, so the 15 minutes run from the arrival, not from the due time.
    await t.act(`/passengers/${t.id}/absent`).expect(409);
    await t.rider.post(`/bookings/${t.id}/dispute`, { note: 'Too early to say' }).expect(409);
    const ago = new Date(Date.now() - 16 * 60_000);
    await t.dueIn(-16);
    await db.tripStop.updateMany({ where: { position: 0 }, data: { arrivedAt: ago } });
    await t.act(`/passengers/${t.id}/absent`).expect(200);
    expect((await db.tripLeg.findFirstOrThrow()).seatsTaken).toBe(0);
    await t.rider.post(`/bookings/${t.id}/dispute`, { note: 'I was at the park all along' }).expect(200);
    await t.rider.get('/admin/disputes').expect(403);
    const list = await admin.get('/admin/disputes').expect(200);
    expect(list.body.disputes).toHaveLength(1);
    await admin.post(`/admin/disputes/${t.id}`, { refund: true }).expect(204);
    await admin.post(`/admin/disputes/${t.id}`, { refund: false }).expect(409);
    expect((await db.booking.findUniqueOrThrow({ where: { id: t.id } })).refundDue).toBe(true);
  });

  it('keeps one driver out of another driver’s trip', async () => {
    const t = await setup();
    const other = await person('DRIVER');
    await t.dueIn(10);
    await other.post(`/trips/${t.tripId}/stops/0/arrive`).expect(404);
    await other.post(`/trips/${t.tripId}/passengers/${t.id}/board`, { pin: t.pin }).expect(404);
    await other.post(`/bookings/${t.id}/checkin`).expect(404);
  });
});
