import { createDb } from '@gbemi/database';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { loadEnvFile, readConfig } from '../src/config';

loadEnvFile();
const url = process.env.TEST_DATABASE_URL;
// These tests delete every user, so they refuse to run against anything that is not a test database.
const safe = !!url && new URL(url).pathname.includes('test');

describe.skipIf(!safe)('auth', () => {
  const db = createDb(url ?? '');
  const codes = new Map<string, string>();
  const config = readConfig({ NODE_ENV: 'test', DATABASE_URL: url, JWT_SECRET: 'j'.repeat(40), OTP_SECRET: 'o'.repeat(40) });
  const app = createApp(db, config, { send: async (channel, _to, code) => void codes.set(channel, code) });
  const person = { fullName: 'Ada Obi', email: 'Ada@Example.com', phone: '0803 123 4567', password: 'a-long-password' };
  const signUp = (client = 'mobile') => request(app).post('/v1/auth/register').set('x-client', client).send(person);
  const bearer = (t: string) => ({ authorization: `Bearer ${t}` });
  const wrong = () => (codes.get('email') === '000000' ? '111111' : '000000');

  beforeEach(async () => {
    codes.clear();
    await db.user.deleteMany();
  });
  afterAll(() => db.$disconnect());

  it('signs up, verifies email and phone', async () => {
    const { body, status } = await signUp();
    expect(status).toBe(201);
    expect(body.user).toMatchObject({ email: 'ada@example.com', phone: '+2348031234567', roles: ['PASSENGER'], emailVerified: false });
    for (const channel of ['email', 'phone']) {
      const res = await request(app).post('/v1/auth/verify').set(bearer(body.accessToken)).send({ channel, code: codes.get(channel) });
      expect(res.status).toBe(200);
    }
    const me = await request(app).get('/v1/auth/me').set(bearer(body.accessToken));
    expect(me.body.user).toMatchObject({ emailVerified: true, phoneVerified: true });
  });

  it('rejects a second account with the same phone in another format', async () => {
    await signUp();
    const res = await request(app).post('/v1/auth/register').send({ ...person, email: 'b@example.com', phone: '+2348031234567' });
    expect(res.status).toBe(409);
  });

  it('locks a code after five wrong tries', async () => {
    const { body } = await signUp();
    const attempt = (code: string) => request(app).post('/v1/auth/verify').set(bearer(body.accessToken)).send({ channel: 'email', code });
    for (let i = 0; i < 5; i++) expect((await attempt(wrong())).status).toBe(400);
    expect((await attempt(codes.get('email')!)).status).toBe(429);
  });

  it('makes you wait before another code', async () => {
    const { body } = await signUp();
    const res = await request(app).post('/v1/auth/resend').set(bearer(body.accessToken)).send({ channel: 'email' });
    expect(res.status).toBe(429);
  });

  it('gives the same answer for a wrong password and an unknown email', async () => {
    await signUp();
    const a = await request(app).post('/v1/auth/login').send({ email: person.email, password: 'nope' });
    const b = await request(app).post('/v1/auth/login').send({ email: 'x@example.com', password: 'nope' });
    expect([a.status, a.body]).toEqual([b.status, b.body]);
    expect(a.status).toBe(401);
  });

  it('signs out every copy when a refresh token is reused', async () => {
    const { body } = await signUp();
    const refresh = (refreshToken: string) => request(app).post('/v1/auth/refresh').set('x-client', 'mobile').send({ refreshToken });
    const next = await refresh(body.refreshToken);
    expect(next.status).toBe(200);
    expect((await refresh(body.refreshToken)).status).toBe(401);
    expect((await refresh(next.body.refreshToken)).status).toBe(401);
    expect((await request(app).get('/v1/auth/me').set(bearer(next.body.accessToken))).status).toBe(401);
  });

  it('keeps the website refresh token in a protected cookie', async () => {
    const res = await signUp('web');
    expect(res.body.refreshToken).toBeUndefined();
    const cookie = res.headers['set-cookie']![0]!;
    expect(cookie).toContain('HttpOnly');
    const noHeader = await request(app).post('/v1/auth/refresh').set('cookie', cookie);
    expect(noHeader.status).toBe(401);
    const ok = await request(app).post('/v1/auth/refresh').set('cookie', cookie).set('x-client', 'web');
    expect(ok.status).toBe(200);
  });
});
