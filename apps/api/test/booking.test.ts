import { createDb } from '@gbemi/database';
import { nigeriaTomorrow } from '@gbemi/validation';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { loadEnvFile, readConfig } from '../src/config';
import { refundable } from '../src/routes/rides';

loadEnvFile();
const url = process.env.TEST_DATABASE_URL;
const safe = !!url && new URL(url).pathname.includes('test');

describe('refund rule', () => {
  const at = (h: number) => new Date(Date.UTC(2027, 0, 10) + h * 3_600_000);
  const rules = { freeCancelHours: 24, graceMinutes: 30, graceCutoffHours: 2 };
  const boards = at(100);
  const check = (paid: number, now: number) => refundable({ ...rules, paidAt: at(paid) }, boards, at(now));

  it('refunds a day ahead, or within the grace time for a late booking', () => {
    expect(check(10, 76)).toBe(true); // exactly 24 hours before
    expect(check(10, 76.1)).toBe(false);
    expect(check(90, 90.5)).toBe(true); // late booking, 30 minutes later
    expect(check(90, 90.6)).toBe(false);
    expect(check(98, 98.2)).toBe(false); // less than 2 hours left
    expect(check(75.9, 76.2)).toBe(false); // booked in time, so no grace
  });
});

describe.skipIf(!safe)('booking', () => {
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
  async function person() {
    n += 1;
    const res = await request(app)
      .post('/v1/auth/register')
      .send({ fullName: `Person ${n}`, email: `p${n}@example.com`, phone: `0803000${String(n).padStart(4, '0')}`, password: 'a-long-password' });
    const id: string = res.body.user.id;
    await db.user.update({ where: { id }, data: { emailVerifiedAt: new Date(), phoneVerifiedAt: new Date() } });
    const auth = { authorization: `Bearer ${res.body.accessToken}` };
    return {
      id,
      get: (path: string) => request(app).get(`/v1${path}`).set(auth),
      post: (path: string, body: object = {}) => request(app).post(`/v1${path}`).set(auth).send(body),
    };
  }

  /** Lagos, Sagamu, Ibadan with 3 seats. */
  async function setup() {
    const driver = await person();
    await db.roleAssignment.create({ data: { userId: driver.id, role: 'DRIVER' } });
    await db.driverProfile.create({
      data: {
        userId: driver.id, status: 'APPROVED', plate: 'TEST123', vehicleMake: 'Toyota', vehicleModel: 'Sienna', colour: 'Blue', seats: 6,
        documents: {
          create: (['LICENCE', 'VEHICLE_LICENCE', 'INSURANCE'] as const).map((type) => ({
            type, fileKey: 'x', mimeType: 'image/png', expiresOn: new Date('2099-01-01'),
          })),
        },
      },
    });
    const places = [];
    for (const name of ['Lagos', 'Sagamu', 'Ibadan']) places.push(await db.location.create({ data: { name } }));
    const [a, b, c] = places.map((p) => p.id) as [string, string, string];
    const fares = [[a, c, 1_000_000], [a, b, 400_000], [b, c, 700_000]] as const;
    const route = await db.route.create({
      data: {
        name: 'Lagos to Ibadan',
        stops: { create: places.map((p, position) => ({ locationId: p.id, position })) },
        fares: { create: fares.map(([fromLocationId, toLocationId, amountKobo]) => ({ fromLocationId, toLocationId, amountKobo })) },
      },
    });
    const published = await driver.post('/trips', {
      routeId: route.id, date: nigeriaTomorrow(), time: '23:00', seats: 3, minutesToStops: [30],
      fares: [
        { fromPosition: 0, toPosition: 2, amount: 10000 },
        { fromPosition: 0, toPosition: 1, amount: 4000 },
        { fromPosition: 1, toPosition: 2, amount: 7000 },
      ],
    }).expect(201);
    const tripId: string = published.body.trip.id;
    const hold = (fromPosition: number, toPosition: number, seats = 1) => ({ tripId, fromPosition, toPosition, seats });
    const left = async (who: Awaited<ReturnType<typeof person>>, from = a, to = c) => {
      // The stop after departure may fall on the next day.
      const res = await who.get(`/rides?from=${from}&to=${to}&date=${nigeriaTomorrow()}`).expect(200);
      return res.body.rides[0]?.seatsLeft ?? 0;
    };
    return { driver, tripId, a, b, c, hold, left };
  }

  it('holds, pays and reveals the PIN and driver only after paying', async () => {
    const t = await setup();
    const rider = await person();
    const held = await rider.post('/bookings', t.hold(0, 2, 2)).expect(201);
    expect(held.body.booking).toMatchObject({ fare: 20000, fee: 2000, balance: 18000, pin: null, driver: null });
    await rider.post('/bookings', t.hold(0, 2)).expect(409);
    const paid = await rider.post(`/bookings/${held.body.booking.id}/pay`).expect(200);
    expect(paid.body.booking.pin).toMatch(/^\d{4}$/);
    expect(paid.body.booking.driver.plate).toBe('TEST123');
    const mine = await t.driver.get('/trips').expect(200);
    expect(mine.body.trips[0].passengers[0]).toMatchObject({ seats: 2, balance: 18000 });
    expect(JSON.stringify(mine.body)).not.toContain(`"pin"`);
  });

  it('reuses a seat on the next stretch and never oversells', async () => {
    const t = await setup();
    const riders = [];
    for (let i = 0; i < 5; i++) riders.push(await person());
    await riders[0]!.post('/bookings', t.hold(0, 1, 2)).expect(201);
    await riders[1]!.post('/bookings', t.hold(1, 2, 2)).expect(201);
    expect(await t.left(riders[4]!)).toBe(1);
    const race = await Promise.all([riders[2]!.post('/bookings', t.hold(0, 2)), riders[3]!.post('/bookings', t.hold(0, 2))]);
    expect(race.map((r) => r.status).sort()).toEqual([201, 409]);
    expect((await db.tripLeg.findMany()).map((l) => l.seatsTaken)).toEqual([3, 3]);
  });

  it('releases an unpaid seat once, and refuses late payment', async () => {
    const t = await setup();
    const rider = await person();
    const held = await rider.post('/bookings', t.hold(0, 2, 3)).expect(201);
    await db.booking.updateMany({ data: { holdExpiresAt: new Date(Date.now() - 1000) } });
    await rider.post(`/bookings/${held.body.booking.id}/pay`).expect(409);
    await rider.get('/bookings').expect(200);
    expect((await db.tripLeg.findMany()).map((l) => l.seatsTaken)).toEqual([0, 0]);
  });

  it('keeps the rules a booking was made under, and frees the seat on cancel', async () => {
    const t = await setup();
    const rider = await person();
    await db.setting.create({ data: { key: 'freeCancelHours', value: 0 } });
    const held = await rider.post('/bookings', t.hold(0, 2)).expect(201);
    await db.setting.update({ where: { key: 'freeCancelHours' }, data: { value: 168 } });
    await rider.post(`/bookings/${held.body.booking.id}/pay`).expect(200);
    const cancelled = await rider.post(`/bookings/${held.body.booking.id}/cancel`).expect(200);
    expect(cancelled.body.booking).toMatchObject({ status: 'CANCELLED', refundDue: true });
    await rider.post(`/bookings/${held.body.booking.id}/cancel`).expect(409);
    expect((await db.tripLeg.findMany()).map((l) => l.seatsTaken)).toEqual([0, 0]);
  });

  it('refunds everyone when the driver cancels, and hides bookings from others', async () => {
    const t = await setup();
    const rider = await person();
    const other = await person();
    const held = await rider.post('/bookings', t.hold(0, 2)).expect(201);
    await rider.post(`/bookings/${held.body.booking.id}/pay`).expect(200);
    await other.post(`/bookings/${held.body.booking.id}/cancel`).expect(404);
    await t.driver.post('/bookings', t.hold(0, 2)).expect(400);
    await t.driver.post(`/trips/${t.tripId}/cancel`).expect(204);
    const mine = await rider.get('/bookings').expect(200);
    expect(mine.body.bookings[0]).toMatchObject({ status: 'CANCELLED', refundDue: true, tripCancelled: true });
  });
});
