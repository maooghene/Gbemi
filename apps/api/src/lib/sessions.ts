import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Db } from '@gbemi/database';
import { jwtVerify, SignJWT } from 'jose';
import { HttpError } from './errors';

export const REFRESH_DAYS = 30;
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export function createSessionService(db: Db, jwtSecret: string) {
  const key = new TextEncoder().encode(jwtSecret);

  async function start(userId: string, userAgent: string | undefined, familyId: string = randomUUID()) {
    const refreshToken = randomBytes(32).toString('base64url');
    const session = await db.session.create({
      data: {
        userId,
        familyId,
        userAgent: userAgent?.slice(0, 200) ?? null,
        tokenHash: hashToken(refreshToken),
        expiresAt: new Date(Date.now() + REFRESH_DAYS * 86_400_000),
      },
    });
    const accessToken = await new SignJWT({ fam: session.familyId })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(userId)
      .setIssuedAt()
      .setExpirationTime('15m')
      .sign(key);
    return { accessToken, refreshToken };
  }

  const revokeFamily = (familyId: string) =>
    db.session.updateMany({ where: { familyId, revokedAt: null }, data: { revokedAt: new Date() } });

  return {
    start,

    /** Each refresh token works once. Seeing one twice means it was copied, so the whole family is signed out. */
    async rotate(refreshToken: string, userAgent: string | undefined) {
      const session = await db.session.findUnique({ where: { tokenHash: hashToken(refreshToken) } });
      if (!session || session.expiresAt < new Date()) throw new HttpError(401, 'Sign in again');
      const claimed = await db.session.updateMany({
        where: { id: session.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      if (claimed.count === 0) {
        await revokeFamily(session.familyId);
        throw new HttpError(401, 'Sign in again');
      }
      return { userId: session.userId, ...(await start(session.userId, userAgent, session.familyId)) };
    },

    async end(refreshToken: string) {
      const session = await db.session.findUnique({ where: { tokenHash: hashToken(refreshToken) } });
      if (session) await revokeFamily(session.familyId);
    },

    /** Returns the user id, or throws. Signing out takes effect immediately. */
    async authenticate(accessToken: string) {
      try {
        const { payload } = await jwtVerify(accessToken, key, { algorithms: ['HS256'] });
        const live = await db.session.findFirst({
          where: { familyId: String(payload.fam), revokedAt: null, expiresAt: { gt: new Date() } },
          select: { id: true },
        });
        if (live && payload.sub) return { userId: payload.sub, familyId: String(payload.fam) };
      } catch {
        // fall through to the same error for every kind of bad token
      }
      throw new HttpError(401, 'Sign in again');
    },

    revokeFamily,
  };
}

export type Sessions = ReturnType<typeof createSessionService>;
