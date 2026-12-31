import { Prisma, type Db } from '@gbemi/database';
import { googleSchema, loginSchema, registerSchema, resendSchema, verifySchema, type Channel, type PublicUser } from '@gbemi/validation';
import argon2 from 'argon2';
import { Router, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import type { Config } from '../config';
import { createGuards, loadUser } from '../lib/auth';
import { HttpError } from '../lib/errors';
import type { GoogleSignIn } from '../lib/google';
import { createOtpService } from '../lib/otp';
import type { CodeSender } from '../lib/sender';
import { createSessionService, REFRESH_DAYS } from '../lib/sessions';

const COOKIE = 'gbemi_refresh';

export function authRouter(db: Db, config: Config, sender: CodeSender, google: GoogleSignIn | null) {
  const router = Router();
  const sessions = createSessionService(db, config.JWT_SECRET);
  const otp = createOtpService(db, config.OTP_SECRET, sender);
  const { requireAuth } = createGuards(db, sessions);
  // Used so that a wrong email takes as long as a wrong password.
  const dummyHash = argon2.hash('not-a-real-password');

  // In memory, so per server instance. Move to Redis before running several instances.
  const limit = rateLimit({
    windowMs: 15 * 60_000,
    limit: 30,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => config.NODE_ENV === 'test',
    message: { error: 'Too many attempts. Try again in a few minutes' },
  });

  const cookieOptions = {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: config.NODE_ENV === 'production',
    path: '/v1/auth',
  };
  const isMobile = (req: Request) => req.get('x-client') === 'mobile';

  /** The website gets the refresh token as a cookie that scripts cannot read; the app gets it in the body. */
  function reply(req: Request, res: Response, user: PublicUser, tokens: { accessToken: string; refreshToken: string }, status = 200) {
    if (isMobile(req)) {
      res.status(status).json({ user, accessToken: tokens.accessToken, refreshToken: tokens.refreshToken });
      return;
    }
    res.cookie(COOKIE, tokens.refreshToken, { ...cookieOptions, maxAge: REFRESH_DAYS * 86_400_000 });
    res.status(status).json({ user, accessToken: tokens.accessToken });
  }

  function readRefreshToken(req: Request): string | undefined {
    // Cookie requests must carry X-Client, which other websites cannot add without passing CORS.
    if (isMobile(req)) return typeof req.body?.refreshToken === 'string' ? req.body.refreshToken : undefined;
    return req.get('x-client') === 'web' ? req.cookies?.[COOKIE] : undefined;
  }

  async function sendCode(user: PublicUser, channel: Channel) {
    await otp.issue(user.id, channel, channel === 'email' ? user.email : user.phone);
  }

  router.post('/register', limit, async (req, res) => {
    const input = registerSchema.parse(req.body);
    const passwordHash = await argon2.hash(input.password);
    let id: string;
    try {
      const created = await db.user.create({
        data: {
          fullName: input.fullName,
          email: input.email,
          phone: input.phone,
          passwordHash,
          roles: { create: { role: 'PASSENGER' } },
        },
      });
      id = created.id;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new HttpError(409, 'That email or phone number already has an account');
      }
      throw error;
    }
    const user = await loadUser(db, id);
    // A sending failure must not lose the account; the user can ask for the code again.
    for (const channel of ['email', 'phone'] as const) {
      await sendCode(user, channel).catch((error) => console.error(`Could not send ${channel} code`, error));
    }
    reply(req, res, user, await sessions.start(id, req.get('user-agent')), 201);
  });

  router.post('/login', limit, async (req, res) => {
    const input = loginSchema.parse(req.body);
    const found = await db.user.findUnique({ where: { email: input.email } });
    const ok = await argon2.verify(found?.passwordHash ?? (await dummyHash), input.password);
    if (!found || !ok) throw new HttpError(401, 'Wrong email or password');
    reply(req, res, await loadUser(db, found.id), await sessions.start(found.id, req.get('user-agent')));
  });

  /** Which sign-in choices the apps should show. */
  router.get('/config', (_req, res) => {
    res.json({ googleClientId: google?.clientId ?? null });
  });

  router.post('/google', limit, async (req, res) => {
    const { idToken, phone } = googleSchema.parse(req.body);
    if (!google) throw new HttpError(404, 'Google sign-in is not set up');
    const who = await google.verify(idToken).catch(() => {
      throw new HttpError(401, 'Google could not confirm who you are. Try again');
    });
    if (!who.emailVerified) throw new HttpError(401, 'Verify your email with Google first');
    const signIn = async (id: string, status = 200) =>
      reply(req, res, await loadUser(db, id), await sessions.start(id, req.get('user-agent')), status);

    const linked = await db.user.findUnique({ where: { googleId: who.id } });
    if (linked) return void (await signIn(linked.id));

    const sameEmail = await db.user.findUnique({ where: { email: who.email } });
    if (sameEmail && (!who.authoritative || (sameEmail.emailVerifiedAt && sameEmail.googleId))) {
      throw new HttpError(409, 'Sign in with your password for this email');
    }
    // A verified account with this mailbox is the same person.
    if (sameEmail?.emailVerifiedAt) {
      await db.user.update({ where: { id: sameEmail.id }, data: { googleId: who.id } });
      return void (await signIn(sameEmail.id));
    }

    if (!phone) return void res.json({ needsPhone: true, email: who.email, fullName: who.name });
    const created = await db
      .$transaction(async (tx) => {
        // Nobody proved this address was theirs, so someone else may have typed it. Start clean.
        if (sameEmail) await tx.user.delete({ where: { id: sameEmail.id } });
        return tx.user.create({
          data: {
            fullName: who.name,
            email: who.email,
            phone,
            googleId: who.id,
            emailVerifiedAt: who.authoritative ? new Date() : null,
            roles: { create: { role: 'PASSENGER' } },
          },
        });
      })
      .catch((error) => {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          throw new HttpError(409, 'That phone number already has an account');
        }
        throw error;
      });
    const user = await loadUser(db, created.id);
    for (const channel of who.authoritative ? (['phone'] as const) : (['email', 'phone'] as const)) {
      await sendCode(user, channel).catch((error) => console.error(`Could not send ${channel} code`, error));
    }
    await signIn(created.id, 201);
  });

  router.post('/refresh', async (req, res) => {
    const token = readRefreshToken(req);
    if (!token) throw new HttpError(401, 'Sign in again');
    const { userId, ...tokens } = await sessions.rotate(token, req.get('user-agent'));
    reply(req, res, await loadUser(db, userId), tokens);
  });

  router.post('/logout', async (req, res) => {
    const token = readRefreshToken(req);
    if (token) await sessions.end(token);
    res.clearCookie(COOKIE, cookieOptions);
    res.status(204).end();
  });

  router.post('/resend', limit, requireAuth, async (req, res) => {
    const { channel } = resendSchema.parse(req.body);
    await sendCode(res.locals.user, channel);
    res.status(204).end();
  });

  router.post('/verify', limit, requireAuth, async (req, res) => {
    const { channel, code } = verifySchema.parse(req.body);
    const { id } = res.locals.user as PublicUser;
    await otp.verify(id, channel, code);
    res.json({ user: await loadUser(db, id) });
  });

  router.get('/me', requireAuth, (_req, res) => {
    res.json({ user: res.locals.user });
  });

  return router;
}
