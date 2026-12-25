import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import type { Db } from '@gbemi/database';
import type { Channel } from '@gbemi/validation';
import type { CodeSender } from './sender';
import { HttpError } from './errors';

const TTL_MS = 10 * 60_000;
const COOLDOWN_MS = 60_000;
const MAX_ATTEMPTS = 5;
const MAX_PER_DAY = 10;

const toDbChannel = (c: Channel) => (c === 'email' ? 'EMAIL' : 'PHONE');

export function createOtpService(db: Db, secret: string, sender: CodeSender) {
  const hash = (userId: string, channel: Channel, code: string) =>
    createHmac('sha256', secret).update(`${userId}:${channel}:${code}`).digest('hex');

  return {
    async issue(userId: string, channel: Channel, to: string) {
      const where = { userId, channel: toDbChannel(channel) } as const;
      const recent = await db.otpCode.findMany({
        where: { ...where, createdAt: { gt: new Date(Date.now() - 86_400_000) } },
        orderBy: { createdAt: 'desc' },
      });
      if (recent[0] && Date.now() - recent[0].createdAt.getTime() < COOLDOWN_MS) {
        throw new HttpError(429, 'Wait a minute before asking for another code');
      }
      if (recent.length >= MAX_PER_DAY) throw new HttpError(429, 'Too many codes today. Try again tomorrow');

      const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
      // Only the newest code works.
      await db.$transaction([
        db.otpCode.updateMany({ where: { ...where, consumedAt: null }, data: { consumedAt: new Date() } }),
        db.otpCode.create({
          data: { ...where, codeHash: hash(userId, channel, code), expiresAt: new Date(Date.now() + TTL_MS) },
        }),
      ]);
      await sender.send(channel, to, code);
    },

    async verify(userId: string, channel: Channel, code: string) {
      const otp = await db.otpCode.findFirst({
        where: { userId, channel: toDbChannel(channel), consumedAt: null, expiresAt: { gt: new Date() } },
        orderBy: { createdAt: 'desc' },
      });
      if (!otp) throw new HttpError(400, 'That code has expired. Ask for a new one');

      // Count the attempt first, in one statement, so parallel guesses cannot exceed the limit.
      const counted = await db.otpCode.updateMany({
        where: { id: otp.id, attempts: { lt: MAX_ATTEMPTS }, consumedAt: null },
        data: { attempts: { increment: 1 } },
      });
      if (counted.count === 0) throw new HttpError(429, 'Too many wrong tries. Ask for a new code');

      if (!timingSafeEqual(Buffer.from(otp.codeHash), Buffer.from(hash(userId, channel, code)))) {
        throw new HttpError(400, 'Wrong code');
      }
      const now = new Date();
      await db.$transaction([
        db.otpCode.update({ where: { id: otp.id }, data: { consumedAt: now } }),
        db.user.update({
          where: { id: userId },
          data: channel === 'email' ? { emailVerifiedAt: now } : { phoneVerifiedAt: now },
        }),
      ]);
    },
  };
}
