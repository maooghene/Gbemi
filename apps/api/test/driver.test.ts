import { createDb } from '@gbemi/database';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { loadEnvFile, readConfig } from '../src/config';
import type { FileStore } from '../src/lib/files';

loadEnvFile();
const url = process.env.TEST_DATABASE_URL;
const safe = !!url && new URL(url).pathname.includes('test');

describe.skipIf(!safe)('driver verification', () => {
  const db = createDb(url ?? '');
  const config = readConfig({ NODE_ENV: 'test', DATABASE_URL: url, JWT_SECRET: 'j'.repeat(40), OTP_SECRET: 'o'.repeat(40) });
  const stored = new Map<string, Buffer>();
  let n = 0;
  const files: FileStore = {
    save: async (data) => (stored.set(`f${++n}`, data), `f${n}`),
    read: async (key) => stored.get(key)!,
    remove: async (key) => void stored.delete(key),
  };
  const app = createApp(db, config, { send: async () => {} }, files);
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]).toString('base64');
  const details = { nin: '12345678901', plate: 'abc-123 xy', vehicleMake: 'Toyota', vehicleModel: 'Sienna', colour: 'Blue', seats: 6 };
  const upload = { mimeType: 'image/png', base64: png, expiresOn: '2099-01-01' };

  async function person(email: string, phone: string, role?: 'PLATFORM_ADMIN' | 'VERIFICATION_OFFICER') {
    const res = await request(app).post('/v1/auth/register').send({ fullName: 'Test Person', email, phone, password: 'a-long-password' });
    const id: string = res.body.user.id;
    await db.user.update({ where: { id }, data: { emailVerifiedAt: new Date(), phoneVerifiedAt: new Date() } });
    if (role) await db.roleAssignment.create({ data: { userId: id, role } });
    const auth = { authorization: `Bearer ${res.body.accessToken}` };
    return {
      id,
      get: (path: string) => request(app).get(`/v1${path}`).set(auth),
      put: (path: string, body: object) => request(app).put(`/v1${path}`).set(auth).send(body),
      post: (path: string, body: object = {}) => request(app).post(`/v1${path}`).set(auth).send(body),
    };
  }
  const driver = () => person('d@example.com', '08031111111');
  const officer = () => person('o@example.com', '08032222222', 'VERIFICATION_OFFICER');
  async function apply(d: Awaited<ReturnType<typeof driver>>) {
    await d.put('/driver', details).expect(200);
    for (const type of ['LICENCE', 'VEHICLE_LICENCE', 'INSURANCE']) await d.put(`/driver/documents/${type}`, upload).expect(200);
    await d.post('/driver/submit').expect(200);
  }
  const roles = async (userId: string) => (await db.roleAssignment.findMany({ where: { userId } })).map((r) => r.role);

  beforeEach(async () => {
    stored.clear();
    await db.user.deleteMany();
  });
  afterAll(() => db.$disconnect());

  it('takes an application from details to approval, then reopens it on change', async () => {
    const d = await driver();
    const o = await officer();
    await apply(d);
    const list = await o.get('/reviews').expect(200);
    expect(list.body.applications[0]).toMatchObject({ plate: 'ABC123XY', status: 'PENDING', identitySimulated: true });
    expect((await o.get(`/reviews/${d.id}/documents/LICENCE`)).body.base64).toBe(png);
    await d.put('/driver', details).expect(409);
    await o.post(`/reviews/${d.id}`, { decision: 'APPROVE' }).expect(204);
    expect(await roles(d.id)).toContain('DRIVER');
    await o.post(`/reviews/${d.id}`, { decision: 'REJECT', note: 'late' }).expect(409);

    const changed = await d.put('/driver/documents/LICENCE', upload).expect(200);
    expect(changed.body.application.status).toBe('DRAFT');
    expect(await roles(d.id)).not.toContain('DRIVER');
    expect(stored.size).toBe(3);
  });

  it('never stores the NIN', async () => {
    const d = await driver();
    await apply(d);
    const rows = JSON.stringify([await db.driverProfile.findMany(), await db.auditLog.findMany()]);
    expect(rows).not.toContain('12345678901');
  });

  it('keeps applications and documents from other users', async () => {
    const d = await driver();
    await apply(d);
    const other = await person('x@example.com', '08033333333');
    await other.get('/reviews').expect(403);
    await other.get(`/reviews/${d.id}/documents/LICENCE`).expect(403);
    await other.post(`/reviews/${d.id}`, { decision: 'APPROVE' }).expect(403);
    expect((await other.get('/driver')).body.application).toBeNull();
    await other.put('/driver', details).expect(409); // same plate
  });

  it('refuses incomplete, expired or fake uploads, and a rejection without a reason', async () => {
    const d = await driver();
    const o = await officer();
    await d.put('/driver', details).expect(200);
    await d.post('/driver/submit').expect(400);
    await d.put('/driver/documents/LICENCE', { ...upload, expiresOn: '2020-01-01' }).expect(400);
    await d.put('/driver/documents/LICENCE', { ...upload, base64: Buffer.from('not a picture').toString('base64') }).expect(400);
    await o.post(`/reviews/${d.id}`, { decision: 'REJECT' }).expect(400);
    expect(stored.size).toBe(0);
  });

  it('accepts a picture larger than the normal request limit', async () => {
    const d = await driver();
    await d.put('/driver', details).expect(200);
    const big = Buffer.alloc(1_000_000);
    big.set([0x89, 0x50, 0x4e, 0x47]);
    await d.put('/driver/documents/LICENCE', { ...upload, base64: big.toString('base64') }).expect(200);
  });
});
