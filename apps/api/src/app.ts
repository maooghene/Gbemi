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

export function createApp(db: Db, config: Config, sender: CodeSender) {
  const app = express();
  if (config.NODE_ENV === 'production') app.set('trust proxy', 1);
  app.use(helmet());
  app.use(cors({ origin: config.WEB_ORIGINS.split(',').map((o) => o.trim()), credentials: true }));
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  app.get('/health', async (_req, res) => {
    await db.$queryRaw`SELECT 1`;
    res.json({ ok: true, database: 'connected' });
  });
  app.use('/v1/auth', authRouter(db, config, sender));
  app.use('/v1/admin', adminRouter(db, createGuards(db, createSessionService(db, config.JWT_SECRET))));

  app.use((_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  const onError: ErrorRequestHandler = (error, _req, res, _next) => {
    if (error instanceof ZodError) {
      res.status(400).json({ error: error.issues[0]?.message ?? 'Check your details' });
    } else if (error instanceof HttpError) {
      res.status(error.status).json({ error: error.message });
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
