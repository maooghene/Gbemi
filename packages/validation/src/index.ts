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

const stopName = z.string().trim().min(2, 'Each stop needs a name').max(60);

export const routeSchema = z.object({
  name: z.string().trim().min(3, 'Give the route a name').max(80),
  stops: z
    .array(stopName)
    .min(2, 'A route needs at least two stops')
    .max(12, 'A route can have at most 12 stops')
    .refine((s) => new Set(s.map((n) => n.toLowerCase())).size === s.length, 'A stop appears twice'),
  active: z.boolean().default(true),
});

export const faresSchema = z.object({
  fares: z
    .array(
      z.object({
        fromLocationId: z.uuid(),
        toLocationId: z.uuid(),
        /** Whole naira, as typed by the admin */
        amount: z.number().int('Use whole naira').min(100, 'A fare must be at least 100 naira').max(1_000_000),
      }),
    )
    .max(66),
});

export type RouteInput = z.input<typeof routeSchema>;
export type FaresInput = z.infer<typeof faresSchema>;

export interface AdminRoute {
  id: string;
  name: string;
  active: boolean;
  /** In travel order */
  stops: { locationId: string; name: string }[];
  fares: FaresInput['fares'];
}

export const documentTypes = ['LICENCE', 'VEHICLE_LICENCE', 'INSURANCE'] as const;
export const documentLabels: Record<DocumentType, string> = {
  LICENCE: "Driver's licence",
  VEHICLE_LICENCE: 'Vehicle licence',
  INSURANCE: 'Insurance certificate',
};
export const documentTypeSchema = z.enum(documentTypes);

const shortText = (label: string) => z.string().trim().min(2, `Enter the vehicle ${label}`).max(40);

export const driverDetailsSchema = z.object({
  /** Needed until the identity check has passed. It is checked, then thrown away. */
  nin: z.union([z.literal(''), z.string().regex(/^\d{11}$/, 'A NIN has 11 digits')]).optional(),
  plate: z
    .string()
    .transform((v) => v.replace(/[\s-]/g, '').toUpperCase())
    .pipe(z.string().regex(/^[A-Z0-9]{5,10}$/, 'Enter a valid plate number')),
  vehicleMake: shortText('make'),
  vehicleModel: shortText('model'),
  colour: shortText('colour'),
  seats: z.number().int().min(1, 'At least 1 passenger seat').max(30, 'At most 30 passenger seats'),
});

export const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024;

export const documentUploadSchema = z.object({
  mimeType: z.enum(['image/jpeg', 'image/png'], 'Upload a JPG or PNG picture'),
  base64: z.base64().min(1, 'Choose a picture'),
  expiresOn: z.iso.date('Enter the expiry date as YYYY-MM-DD'),
});

export const reviewSchema = z
  .object({ decision: z.enum(['APPROVE', 'REQUEST_CHANGES', 'REJECT']), note: z.string().trim().max(500).default('') })
  .refine((r) => r.decision === 'APPROVE' || r.note.length > 0, 'Say why, so the driver can act on it');

export type DocumentType = (typeof documentTypes)[number];
export type DriverDetailsInput = z.input<typeof driverDetailsSchema>;
export type DocumentUploadInput = z.input<typeof documentUploadSchema>;
export type ReviewInput = z.input<typeof reviewSchema>;
export type DriverStatus = 'DRAFT' | 'PENDING' | 'CHANGES_REQUESTED' | 'APPROVED' | 'REJECTED';

export interface DriverApplication {
  userId: string;
  status: DriverStatus;
  identityChecked: boolean;
  /** True while the identity check is a stand-in, not a real provider */
  identitySimulated: boolean;
  plate: string;
  vehicleMake: string;
  vehicleModel: string;
  colour: string;
  seats: number;
  reviewNote: string | null;
  documents: { type: DocumentType; expiresOn: string; expired: boolean }[];
}

export interface ReviewItem extends DriverApplication {
  fullName: string;
  email: string;
  phone: string;
}

export interface DocumentFile {
  mimeType: string;
  base64: string;
}

export const DEFAULT_FARE_BAND_PERCENT = 50;
export const settingsSchema = z.object({
  fareBandPercent: z.number().int().min(0, 'Use 0 or more').max(90, 'Use 90 or less'),
});
export type Settings = z.infer<typeof settingsSchema>;

/** The lowest and highest fare a driver may charge, in whole naira. */
export function fareLimits(suggested: number, bandPercent: number) {
  return {
    min: Math.ceil((suggested * (100 - bandPercent)) / 100),
    max: Math.floor((suggested * (100 + bandPercent)) / 100),
  };
}

export const tripSchema = z.object({
  routeId: z.uuid('Choose a route'),
  date: z.iso.date('Enter the date as YYYY-MM-DD'),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Enter the time as HH:MM, like 07:30'),
  seats: z.number().int().min(1, 'Offer at least 1 seat').max(30),
  /** Minutes from departure to each middle stop, in travel order */
  minutesToStops: z.array(z.number().int().min(1, 'Enter the minutes to each stop').max(1440)),
  fares: z
    .array(
      z.object({
        fromPosition: z.number().int().min(0),
        toPosition: z.number().int().min(1),
        amount: z.number().int('Fares are whole naira').min(1, 'Enter every fare'),
      }),
    )
    .min(1),
});
export type TripInput = z.infer<typeof tripSchema>;

export interface TripOptions {
  vehicleSeats: number;
  fareBandPercent: number;
  routes: {
    id: string;
    name: string;
    stops: string[];
    fares: { fromPosition: number; toPosition: number; suggested: number }[];
  }[];
}

export interface TripSummary {
  id: string;
  routeName: string;
  status: 'SCHEDULED' | 'CANCELLED';
  departsAt: string;
  seats: number;
  stops: { name: string; expectedAt: string | null }[];
  fares: { fromPosition: number; toPosition: number; amount: number }[];
}

/** A time as people in Nigeria read it, for example "Sun 27 Dec, 07:30". */
export function nigeriaTime(iso: string) {
  const d = new Date(Date.parse(iso) + 3_600_000);
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getUTCDay()];
  const month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()];
  return `${day} ${d.getUTCDate()} ${month}, ${d.toISOString().slice(11, 16)}`;
}

/** Tomorrow's date in Nigeria, as YYYY-MM-DD. */
export const nigeriaTomorrow = () => new Date(Date.now() + 25 * 3_600_000).toISOString().slice(0, 10);
