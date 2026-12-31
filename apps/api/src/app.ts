import type { Db } from '@gbemi/database';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type ErrorRequestHandler } from 'express';
import helmet from 'helmet';
import { ZodError } from 'zod';
import type { Config } from './config';
import { HttpError } from './lib/errors';
import type { CodeSender } from './lib/sender';
import { createGuards } from './lib/auth';
import { createSessionService } from './lib/sessions';
import { adminRouter } from './routes/admin';
import { authRouter } from './routes/auth';
import { driverRouter, reviewRouter } from './routes/driver';
import { tripRouter } from './routes/trips';
import { bookingRouter, rideRouter } from './routes/rides';
import { fleetRouter } from './routes/fleet';
import { safetyRouter, sharedRouter } from './routes/safety';
import { googleSignIn, type GoogleSignIn } from './lib/google';
import { localFileStore, type FileStore } from './lib/files';
import { simulatedIdentityCheck } from './lib/identity';

export function createApp(db: Db, config: Config, sender: CodeSender, files: FileStore = localFileStore(), google: GoogleSignIn | null = googleSignIn(config.GOOGLE_CLIENT_ID)) {
  const app = express();
  if (config.NODE_ENV === 'production') app.set('trust proxy', 1);
  app.use(helmet());
  app.use(cors({ origin: config.WEB_ORIGINS.split(',').map((o) => o.trim()), credentials: true }));
  // Document pictures arrive as base64, so that one path accepts a larger body.
  app.use('/v1/driver/documents', express.json({ limit: '8mb' }));
  app.use(/^\/v1\/fleet\/vehicles\/[^/]+\/documents/, express.json({ limit: '8mb' }));
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  app.get('/health', async (_req, res) => {
    await db.$queryRaw`SELECT 1`;
    res.json({ ok: true, database: 'connected' });
  });
  app.use('/v1/auth', authRouter(db, config, sender, google));
  const guards = createGuards(db, createSessionService(db, config.JWT_SECRET));
  app.use('/v1/fleet', fleetRouter(db, guards, files));
  app.use('/v1/driver', driverRouter(db, guards, files, simulatedIdentityCheck));
  app.use('/v1/rides', rideRouter(db, guards));
  app.use('/v1/bookings', bookingRouter(db, guards));
  app.use('/v1/trips', tripRouter(db, guards));
  app.use('/v1/reviews', reviewRouter(db, guards, files));
  const webUrl = config.WEB_ORIGINS.split(',')[0]!.trim();
  app.use('/v1/safety', safetyRouter(db, guards, sender, webUrl));
  app.use('/v1/share', sharedRouter(db));
  app.use('/v1/admin', adminRouter(db, guards));

  app.use((_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  const onError: ErrorRequestHandler = (error, _req, res, _next) => {
    if (error instanceof ZodError) {
      res.status(400).json({ error: error.issues[0]?.message ?? 'Check your details' });
    } else if (error instanceof HttpError) {
      res.status(error.status).json({ error: error.message });
    } else if (error?.type === 'entity.too.large') {
      res.status(413).json({ error: 'That picture is too large' });
    } else if (error?.type === 'entity.parse.failed') {
      res.status(400).json({ error: 'Invalid request' });
    } else {
      console.error(error);
      res.status(500).json({ error: 'Something went wrong. Try again' });
    }
  };
  app.use(onError);
  return app;
}
