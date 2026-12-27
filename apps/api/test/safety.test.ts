import { createDb } from '@gbemi/database';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { loadEnvFile, readConfig } from '../src/config';

loadEnvFile();
const url = process.env.TEST_DATABASE_URL;
const safe = !!url && new URL(url).pathname.includes('test');

describe.skipIf(!safe)('safety', () => {
  const db = createDb(url ?? '');
  const config = readConfig({ NODE_ENV: 'test', DATABASE_URL: url, JWT_SECRET: 'j'.repeat(40), OTP_SECRET: 'o'.repeat(40) });
  const texts: { to: string; message: string }[] = [];
  const app = createApp(db, config, {
    send: async () => {},
    text: async (to, message) => void texts.push({ to, message }),
  });
  beforeEach(async () => {
    texts.length = 0;
    await db.user.deleteMany();
  });
  afterAll(() => db.$disconnect());

  let n = 0;
  async function person(role?: 'PLATFORM_ADMIN') {
    n += 1;
    const res = await request(app)
      .post('/v1/auth/register')
      .send({ fullName: `Ada ${n}`, email: `s${n}@example.com`, phone: `0807000${String(n).padStart(4, '0')}`, password: 'a-long-password' });
    const id: string = res.body.user.id;
    if (role) {
      await db.user.update({ where: { id }, data: { emailVerifiedAt: new Date(), phoneVerifiedAt: new Date() } });
      await db.roleAssignment.create({ data: { userId: id, role } });
    }
    const auth = { authorization: `Bearer ${res.body.accessToken}` };
    return {
      id,
      get: (path: string) => request(app).get(`/v1${path}`).set(auth),
      post: (path: string, body: object = {}) => request(app).post(`/v1${path}`).set(auth).send(body),
    };
  }
  const contact = (i: number) => ({ name: `Friend ${i}`, phone: `0809000000${i}` });

  it('keeps at most three contacts, each once', async () => {
    const u = await person();
    for (const i of [1, 2, 3]) await u.post('/safety/contacts', contact(i)).expect(201);
    await u.post('/safety/contacts', contact(1)).expect(409);
    await u.post('/safety/contacts', contact(4)).expect(409);
    await u.post('/safety/contacts', { name: 'Bad', phone: '12345678' }).expect(400);
  });

  it('alerts contacts and the team once, and never claims a text it did not send', async () => {
    const u = await person(); // not verified: help must not wait for a code
    const admin = await person('PLATFORM_ADMIN');
    await u.post('/safety/contacts', contact(1)).expect(201);
    const first = await u.post('/safety/panic').expect(201);
    expect(first.body.alert).toMatchObject({ contacts: 1, smsSent: false });
    expect(texts).toHaveLength(1);
    expect(texts[0]!.message).toContain(first.body.alert.path);
    await u.post('/safety/panic', { latitude: 6.5, longitude: 3.4 }).expect(200);
    expect(texts).toHaveLength(1);

    const token = first.body.alert.path.split('/').pop();
    const seen = await request(app).get(`/v1/share/${token}`).expect(200);
    expect(seen.body.view).toMatchObject({ name: 'Ada', state: 'alert', location: { latitude: 6.5 } });

    await u.get('/admin/incidents').expect(403);
    const list = await admin.get('/admin/incidents').expect(200);
    expect(list.body.incidents[0]).toMatchObject({ kind: 'PANIC', contacts: [{ name: 'Friend 1' }] });

    await u.post(`/safety/incidents/${first.body.alert.id}/safe`).expect(204);
    const after = await request(app).get(`/v1/share/${token}`).expect(200);
    expect(after.body.view).toMatchObject({ state: 'safe', location: null });
    await u.post(`/safety/incidents/${first.body.alert.id}/location`, { latitude: 1, longitude: 1 }).expect(409);
    await admin.post(`/admin/incidents/${first.body.alert.id}/resolve`, { resolution: 'Called them, all well' }).expect(204);
  });

  it('records reports, protects other people’s alerts and expires links', async () => {
    const u = await person();
    const other = await person();
    await u.post('/safety/reports', { note: 'short' }).expect(400);
    await u.post('/safety/reports', { note: 'The driver was on the phone' }).expect(201);
    const sent = await u.post('/safety/panic').expect(201);
    await other.post(`/safety/incidents/${sent.body.alert.id}/location`, { latitude: 1, longitude: 1 }).expect(409);
    await other.post('/safety/share', { tripId: crypto.randomUUID() }).expect(404);
    await db.shareLink.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    await request(app).get(`/v1/share/${sent.body.alert.path.split('/').pop()}`).expect(404);
  });
});
