import { createDb } from '@gbemi/database';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { loadEnvFile, readConfig } from '../src/config';
import { localFileStore } from '../src/lib/files';
import type { GoogleIdentity } from '../src/lib/google';

loadEnvFile();
const url = process.env.TEST_DATABASE_URL;
const safe = !!url && new URL(url).pathname.includes('test');

describe.skipIf(!safe)('google sign-in', () => {
  const db = createDb(url ?? '');
  const config = readConfig({ NODE_ENV: 'test', DATABASE_URL: url, JWT_SECRET: 'j'.repeat(40), OTP_SECRET: 'o'.repeat(40) });
  const people: Record<string, GoogleIdentity> = {};
  const app = createApp(db, config, { send: async () => {} }, localFileStore(), {
    clientId: 'test-client',
    verify: async (token) => people[token] ?? Promise.reject(new Error('bad token')),
  });
  const token = (name: string, email: string, authoritative = true) => {
    const t = `token-for-${name}-xxxxxxxxxxxxxxx`;
    people[t] = { id: `g-${name}`, email, name, emailVerified: true, authoritative };
    return t;
  };
  const google = (idToken: string, phone?: string) => request(app).post('/v1/auth/google').send({ idToken, phone });
  const register = (email: string, phone: string) =>
    request(app).post('/v1/auth/register').send({ fullName: 'Old Account', email, phone, password: 'a-long-password' });

  beforeEach(async () => {
    await db.user.deleteMany();
  });
  afterAll(() => db.$disconnect());

  it('asks a new person for a phone number, then signs them in again without it', async () => {
    const t = token('ada', 'ada@gmail.com');
    const first = await google(t).expect(200);
    expect(first.body).toMatchObject({ needsPhone: true, email: 'ada@gmail.com' });
    const made = await google(t, '08031112222').expect(201);
    expect(made.body.user).toMatchObject({ emailVerified: true, phoneVerified: false });
    const again = await google(t).expect(200);
    expect(again.body.user.id).toBe(made.body.user.id);
    await request(app).post('/v1/auth/login').send({ email: 'ada@gmail.com', password: 'a-long-password' }).expect(401);
    await google('not-a-real-token-xxxxxxxxxx').expect(401);
  });

  it('links a verified account, and never keeps one nobody proved', async () => {
    const mine = await register('bola@gmail.com', '08030000001').expect(201);
    await db.user.update({ where: { id: mine.body.user.id }, data: { emailVerifiedAt: new Date() } });
    const linked = await google(token('bola', 'bola@gmail.com')).expect(200);
    expect(linked.body.user.id).toBe(mine.body.user.id);

    // Someone typed another person's address and never verified it.
    const squatter = await register('chi@gmail.com', '08030000002').expect(201);
    const t = token('chi', 'chi@gmail.com');
    await google(t).expect(200);
    const real = await google(t, '08030000003').expect(201);
    expect(real.body.user.id).not.toBe(squatter.body.user.id);
    await request(app).post('/v1/auth/login').send({ email: 'chi@gmail.com', password: 'a-long-password' }).expect(401);

    // Google does not run this mailbox, so it may not take over an account.
    await register('dee@example.com', '08030000004').expect(201);
    await google(token('dee', 'dee@example.com', false)).expect(409);
  });
});
