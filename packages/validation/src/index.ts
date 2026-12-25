import { z } from 'zod';

/** Turns 0803..., 803..., 234803... or +234803... into +234803.... Returns null if not a Nigerian mobile. */
export function normalizePhone(input: string): string | null {
  const digits = input.replace(/[\s\-()]/g, '');
  const match = /^(?:\+?234|0)?([789][01]\d{8})$/.exec(digits);
  return match ? `+234${match[1]}` : null;
}

const email = z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address'));

const phone = z.string().transform((value, ctx) => {
  const normalized = normalizePhone(value);
  if (!normalized) {
    ctx.addIssue({ code: 'custom', message: 'Enter a valid Nigerian phone number' });
    return z.NEVER;
  }
  return normalized;
});

export const registerSchema = z.object({
  fullName: z.string().trim().min(2, 'Enter your full name').max(100),
  email,
  phone,
  password: z.string().min(10, 'Use at least 10 characters').max(128),
});

export const loginSchema = z.object({
  email,
  password: z.string().min(1, 'Enter your password').max(128),
});

export const channelSchema = z.enum(['email', 'phone']);
export const resendSchema = z.object({ channel: channelSchema });
export const verifySchema = z.object({
  channel: channelSchema,
  code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code'),
});

export const roleSchema = z.enum([
  'PASSENGER',
  'DRIVER',
  'FLEET_OWNER',
  'FLEET_MANAGER',
  'VERIFICATION_OFFICER',
  'SUPPORT_AGENT',
  'FINANCE_ADMIN',
  'PLATFORM_ADMIN',
]);

export type RegisterInput = z.input<typeof registerSchema>;
export type LoginInput = z.input<typeof loginSchema>;
export type Channel = z.infer<typeof channelSchema>;
export type Role = z.infer<typeof roleSchema>;

export interface PublicUser {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  emailVerified: boolean;
  phoneVerified: boolean;
  roles: Role[];
}

export interface AuthResponse {
  user: PublicUser;
  accessToken: string;
  /** Sent to the mobile app only. The website keeps it in an httpOnly cookie. */
  refreshToken?: string;
}
