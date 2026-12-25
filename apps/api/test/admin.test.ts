import { createDb } from '@gbemi/database';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { loadEnvFile, readConfig } from '../src/config';

loadEnvFile();
const url = process.env.TEST_DATABASE_URL;
const safe = !!url && new URL(url).pathname.includes('test');

describe.skipIf(!safe)('admin routes', () => {
  const db = createDb(url ?? '');
  const config = readConfig({ NODE_ENV: 'test', DATABASE_URL: url, JWT_SECRET: 'j'.repeat(40), OTP_SECRET: 'o'.repeat(40) });
  const app = createApp(db, config, { send: async () => {} });
  let token = '';
  let userId = '';
  const call = (method: 'get' | 'post' | 'put', path: string) =>
    request(app)[method](`/v1/admin${path}`).set('authorization', `Bearer ${token}`);
  const route = { name: 'Lagos to Ibadan', stops: ['Lagos', 'Sagamu', 'Ibadan'] };

  beforeEach(async () => {
    await db.route.deleteMany();
    await db.location.deleteMany();
    await db.user.deleteMany();
    const res = await request(app)
      .post('/v1/auth/register')
      .send({ fullName: 'Ad Min', email: 'admin@example.com', phone: '08031234567', password: 'a-long-password' });
    token = res.body.accessToken;
    userId = res.body.user.id;
    await db.user.update({ where: { id: userId }, data: { emailVerifiedAt: new Date(), phoneVerifiedAt: new Date() } });
  });
  afterAll(() => db.$disconnect());
  const makeAdmin = () => db.roleAssignment.create({ data: { userId, role: 'PLATFORM_ADMIN' } });

  it('is closed to ordinary users and to visitors', async () => {
    expect((await call('get', '/routes')).status).toBe(403);
    expect((await call('post', '/routes').send(route)).status).toBe(403);
    expect((await request(app).get('/v1/admin/routes')).status).toBe(401);
  });

  it('creates a route, prices it and drops fares for removed stops', async () => {
    await makeAdmin();
    const created = await call('post', '/routes').send(route);
    expect(created.status).toBe(201);
    const [a, b, c] = created.body.route.stops.map((s: { locationId: string }) => s.locationId);
    const fares = [
      { fromLocationId: a, toLocationId: b, amount: 4000 },
      { fromLocationId: a, toLocationId: c, amount: 10000 },
    ];
    const priced = await call('put', `/routes/${created.body.route.id}/fares`).send({ fares });
    expect(priced.body.route.fares).toHaveLength(2);
    expect((await db.suggestedFare.findFirst({ where: { toLocationId: c } }))?.amountKobo).toBe(1_000_000);

    const shorter = await call('put', `/routes/${created.body.route.id}`).send({ ...route, stops: ['lagos', 'Ibadan'] });
    expect(shorter.body.route.fares).toEqual([{ fromLocationId: a, toLocationId: c, amount: 10000 }]);
    expect(await db.auditLog.count({ where: { actor: userId } })).toBe(3);
  });

  it('refuses backwards fares, repeated stops and duplicate names', async () => {
    await makeAdmin();
    const { body } = await call('post', '/routes').send(route);
    const [a, b] = body.route.stops.map((s: { locationId: string }) => s.locationId);
    const backwards = { fares: [{ fromLocationId: b, toLocationId: a, amount: 4000 }] };
    expect((await call('put', `/routes/${body.route.id}/fares`).send(backwards)).status).toBe(400);
    expect((await call('post', '/routes').send({ name: 'Loop', stops: ['Lagos', 'lagos'] })).status).toBe(400);
    expect((await call('post', '/routes').send(route)).status).toBe(409);
  });
});
