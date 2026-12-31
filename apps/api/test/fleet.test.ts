import { createDb } from '@gbemi/database';
import { nigeriaTomorrow } from '@gbemi/validation';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { loadEnvFile, readConfig } from '../src/config';

loadEnvFile();
const url = process.env.TEST_DATABASE_URL;
const safe = !!url && new URL(url).pathname.includes('test');

describe.skipIf(!safe)('fleets', () => {
  const db = createDb(url ?? '');
  const config = readConfig({ NODE_ENV: 'test', DATABASE_URL: url, JWT_SECRET: 'j'.repeat(40), OTP_SECRET: 'o'.repeat(40) });
  const store = new Map<string, Buffer>();
  const app = createApp(db, config, { send: async () => {} }, {
    save: async (data) => {
      const key = crypto.randomUUID();
      store.set(key, data);
      return key;
    },
    read: async (key) => store.get(key)!,
    remove: async (key) => void store.delete(key),
  });
  const wipe = async () => {
    await db.trip.deleteMany();
    await db.route.deleteMany();
    await db.location.deleteMany();
    await db.setting.deleteMany();
    await db.fleet.deleteMany();
    await db.user.deleteMany();
  };
  beforeEach(wipe);
  afterAll(async () => {
    await wipe();
    await db.$disconnect();
  });

  let n = 0;
  async function person(admin = false) {
    n += 1;
    const email = `f${n}@example.com`;
    const res = await request(app)
      .post('/v1/auth/register')
      .send({ fullName: `Person ${n}`, email, phone: `0805000${String(n).padStart(4, '0')}`, password: 'a-long-password' });
    const id: string = res.body.user.id;
    await db.user.update({ where: { id }, data: { emailVerifiedAt: new Date(), phoneVerifiedAt: new Date() } });
    if (admin) await db.roleAssignment.create({ data: { userId: id, role: 'PLATFORM_ADMIN' } });
    const auth = { authorization: `Bearer ${res.body.accessToken}` };
    return {
      id,
      email,
      get: (path: string) => request(app).get(`/v1${path}`).set(auth),
      post: (path: string, body: object = {}) => request(app).post(`/v1${path}`).set(auth).send(body),
      put: (path: string, body: object) => request(app).put(`/v1${path}`).set(auth).send(body),
      delete: (path: string) => request(app).delete(`/v1${path}`).set(auth),
    };
  }
  const picture = { mimeType: 'image/png', base64: Buffer.from([0x89, 0x50, 0x4e, 0x47, 1]).toString('base64'), expiresOn: '2099-01-01' };

  it('takes a fleet driver from invitation to a paid booking paid into the fleet account', async () => {
    const owner = await person();
    const driver = await person();
    const admin = await person(true);
    const stranger = await person();
    await owner.post('/fleet', { name: 'Ojo Transport' }).expect(201);
    await owner.post('/fleet/members', { contact: driver.email, kind: 'DRIVER' }).expect(201);
    await owner.post('/fleet/members', { contact: 'nobody@example.com', kind: 'DRIVER' }).expect(201);

    const invited = await driver.get('/fleet').expect(200);
    const invite: string = invited.body.invitations[0].id;
    await stranger.post(`/fleet/invitations/${invite}`, { accept: true }).expect(404);
    await driver.post(`/fleet/invitations/${invite}`, { accept: true }).expect(200);
    await driver.put('/fleet/payment', { payTo: 'DRIVER' }).expect(403);
    await owner.put('/fleet/payment', { payTo: 'FLEET', bankName: 'Test Bank', accountName: 'Ojo', accountNumber: '123' }).expect(400);
    await owner.put('/fleet/payment', { payTo: 'FLEET', bankName: 'Test Bank', accountName: 'Ojo', accountNumber: '0000000000' }).expect(200);

    // The driver shows only their own identity and licence.
    await driver.put('/driver', { nin: '12345678901' }).expect(200);
    await driver.put('/driver/documents/LICENCE', picture).expect(200);
    await driver.post('/driver/submit').expect(200);
    await admin.post(`/reviews/${driver.id}`, { decision: 'APPROVE' }).expect(204);
    await stranger.put('/driver', { nin: '12345678901' }).expect(400);

    const added = await owner
      .post('/fleet/vehicles', { plate: 'FLT123', vehicleMake: 'Toyota', vehicleModel: 'Hiace', colour: 'White', seats: 14 })
      .expect(201);
    const car: string = added.body.fleet.vehicles[0].id;
    await owner.put(`/fleet/vehicles/${car}/driver`, { userId: driver.id }).expect(200);
    await driver.get('/trips/options').expect(403); // vehicle not approved yet
    await owner.put(`/fleet/vehicles/${car}/documents/VEHICLE_LICENCE`, picture).expect(200);
    await owner.put(`/fleet/vehicles/${car}/documents/INSURANCE`, picture).expect(200);
    await driver.get('/reviews/vehicles').expect(403);
    const waiting = await admin.get('/reviews/vehicles').expect(200);
    expect(waiting.body.vehicles[0]).toMatchObject({ plate: 'FLT123', fleetName: 'Ojo Transport' });
    await admin.post(`/reviews/vehicles/${car}`, { decision: 'APPROVE' }).expect(204);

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
        routeId: route.id, date: nigeriaTomorrow(), time: '12:00', seats: 10, minutesToStops: [],
        fares: [{ fromPosition: 0, toPosition: 1, amount: 10000 }],
      })
      .expect(201);
    expect(published.body.trip.balanceToFleet).toBe(true);

    const held = await stranger.post('/bookings', { tripId: published.body.trip.id, fromPosition: 0, toPosition: 1, seats: 2 }).expect(201);
    expect(held.body.booking.payTo).toBeNull();
    const paid = await stranger.post(`/bookings/${held.body.booking.id}/pay`).expect(200);
    expect(paid.body.booking.payTo).toMatchObject({ fleet: 'Ojo Transport', accountNumber: '0000000000' });
    expect(paid.body.booking.driver).toMatchObject({ plate: 'FLT123' });

    const trips = await owner.get('/fleet/trips').expect(200);
    expect(trips.body.trips[0]).toMatchObject({ plate: 'FLT123', expected: 18000, boarded: 0 });
    await driver.get('/fleet/trips').expect(403);

    // Nobody can be moved off a vehicle while passengers are expecting it.
    await owner.put(`/fleet/vehicles/${car}/driver`, { userId: null }).expect(409);
    await driver.post('/fleet/leave').expect(409);
    await driver.post(`/trips/${published.body.trip.id}/cancel`).expect(204);
    await driver.post('/fleet/leave').expect(200);
    await driver.get('/trips/options').expect(403);
  });
});
