import type { Db } from '@gbemi/database';
import type { PublicUser, Role } from '@gbemi/validation';
import type { NextFunction, Request, Response } from 'express';
import { HttpError } from './errors';
import type { Sessions } from './sessions';

export async function loadUser(db: Db, id: string): Promise<PublicUser> {
  const user = await db.user.findUnique({ where: { id }, include: { roles: true } });
  if (!user) throw new HttpError(401, 'Sign in again');
  return {
    id: user.id,
    fullName: user.fullName,
    email: user.email,
    phone: user.phone,
    emailVerified: user.emailVerifiedAt !== null,
    phoneVerified: user.phoneVerifiedAt !== null,
    roles: [...new Set(user.roles.map((r) => r.role))],
  };
}

export function createGuards(db: Db, sessions: Sessions) {
  async function requireAuth(req: Request, res: Response, next: NextFunction) {
    const header = req.get('authorization');
    if (!header?.startsWith('Bearer ')) throw new HttpError(401, 'Sign in again');
    const { userId } = await sessions.authenticate(header.slice(7));
    res.locals.user = await loadUser(db, userId);
    next();
  }

  /** Use after requireAuth. Both email and phone must be verified. */
  function requireRole(...roles: Role[]) {
    return (_req: Request, res: Response, next: NextFunction) => {
      const user = res.locals.user as PublicUser;
      if (!user.emailVerified || !user.phoneVerified) throw new HttpError(403, 'Verify your email and phone first');
      if (!roles.some((r) => user.roles.includes(r))) throw new HttpError(403, 'You do not have access to this');
      next();
    };
  }

  return { requireAuth, requireRole };
}
