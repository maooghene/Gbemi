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

export const googleSchema = z.object({
  idToken: z.string().min(20).max(4096),
  /** Asked for only when the account is new */
  phone: phone.optional(),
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

const vehicleShape = {
  plate: z
    .string()
    .transform((v) => v.replace(/[\s-]/g, '').toUpperCase())
    .pipe(z.string().regex(/^[A-Z0-9]{5,10}$/, 'Enter a valid plate number')),
  vehicleMake: shortText('make'),
  vehicleModel: shortText('model'),
  colour: shortText('colour'),
  seats: z.number().int().min(1, 'At least 1 passenger seat').max(30, 'At most 30 passenger seats'),
};
export const vehicleSchema = z.object(vehicleShape);
const blank = (v: unknown) => (v === '' || v === 0 ? undefined : v);
export const driverDetailsSchema = z
  .object({
    /** Needed until the identity check has passed. It is checked, then thrown away. */
    nin: z.union([z.literal(''), z.string().regex(/^\d{11}$/, 'A NIN has 11 digits')]).optional(),
    // A fleet driver without their own vehicle leaves all of these empty.
    plate: z.preprocess(blank, vehicleShape.plate.optional()),
    vehicleMake: z.preprocess(blank, vehicleShape.vehicleMake.optional()),
    vehicleModel: z.preprocess(blank, vehicleShape.vehicleModel.optional()),
    colour: z.preprocess(blank, vehicleShape.colour.optional()),
    seats: z.preprocess(blank, vehicleShape.seats.optional()),
  })
  .refine(
    (d) => new Set([d.plate, d.vehicleMake, d.vehicleModel, d.colour, d.seats].map((x) => x === undefined)).size === 1,
    'Fill in all the vehicle details, or leave them all empty',
  );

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
  plate: string | null;
  vehicleMake: string | null;
  vehicleModel: string | null;
  colour: string | null;
  seats: number | null;
  /** Set when this person belongs to a fleet */
  fleetName: string | null;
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

const whole = (min: number, max: number) =>
  z.number().int('Use whole numbers').min(min, `Use ${min} or more`).max(max, `Use ${max} or less`);

/** Every rule an admin can change, with the limits that stop a typing mistake doing harm. */
export const ruleFields = [
  { key: 'fareBandPercent', label: 'How far drivers may move from a suggested fare (%)', start: 50, min: 0, max: 90 },
  { key: 'bookingFeePercent', label: 'Booking fee (% of the fare)', start: 10, min: 1, max: 30 },
  { key: 'waitMinutes', label: 'Minutes a driver waits for a passenger', start: 15, min: 1, max: 60 },
  { key: 'holdMinutes', label: 'Minutes to pay for a held seat', start: 10, min: 2, max: 60 },
  { key: 'freeCancelHours', label: 'Free cancellation until this many hours before boarding', start: 24, min: 0, max: 168 },
  { key: 'graceMinutes', label: 'Late booking: minutes to cancel for a refund', start: 30, min: 0, max: 120 },
  { key: 'graceCutoffHours', label: 'Late booking: no refund within this many hours of boarding', start: 2, min: 0, max: 24 },
] as const;
export type RuleKey = (typeof ruleFields)[number]['key'];
export type Settings = Record<RuleKey, number>;
export const settingsSchema = z.object(
  Object.fromEntries(ruleFields.map((f) => [f.key, whole(f.min, f.max)])) as Record<RuleKey, z.ZodNumber>,
);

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
  /** True when passengers pay the balance into the fleet's account */
  balanceToFleet: boolean;
  status: 'SCHEDULED' | 'CANCELLED' | 'COMPLETED';
  departsAt: string;
  seats: number;
  stops: { name: string; expectedAt: string | null; arrivedAt: string | null }[];
  fares: { fromPosition: number; toPosition: number; amount: number }[];
  /** People who have paid the booking fee */
  passengers: Passenger[];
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

export const rideSearchSchema = z.object({
  from: z.uuid('Choose where you are starting'),
  to: z.uuid('Choose where you are going'),
  date: z.iso.date('Enter the date as YYYY-MM-DD'),
});
export type RideSearch = z.infer<typeof rideSearchSchema>;

export const holdSchema = z.object({
  tripId: z.uuid(),
  fromPosition: z.number().int().min(0),
  toPosition: z.number().int().min(1),
  seats: z.number().int().min(1, 'Book at least 1 seat').max(6, 'Book at most 6 seats'),
});
export type HoldInput = z.infer<typeof holdSchema>;

export interface Place {
  id: string;
  name: string;
}

export interface Ride {
  tripId: string;
  fromPosition: number;
  toPosition: number;
  from: string;
  to: string;
  boardsAt: string;
  /** Per seat, in naira */
  price: number;
  seatsLeft: number;
  driverName: string;
  vehicle: string;
}

export interface BookingView {
  id: string;
  status: BookingStatus;
  canCheckIn: boolean;
  checkedIn: boolean;
  driverArrived: boolean;
  canDispute: boolean;
  disputed: boolean;
  from: string;
  to: string;
  boardsAt: string;
  seats: number;
  fare: number;
  fee: number;
  balance: number;
  holdExpiresAt: string;
  /** Only once the fee is paid */
  pin: string | null;
  /** Set when the balance goes to a fleet's account instead of the driver */
  payTo: { fleet: string; bankName: string; accountName: string; accountNumber: string } | null;
  driver: { name: string; phone: string; vehicle: string; plate: string } | null;
  canCancel: boolean;
  refundIfCancelledNow: boolean;
  refundDue: boolean;
  tripCancelled: boolean;
}

export interface Passenger {
  bookingId: string;
  status: 'CONFIRMED' | 'BOARDED' | 'NO_SHOW';
  fromPosition: number;
  checkedIn: boolean;
  /** When "did not show" unlocks. Empty until the driver marks arrival. */
  absentFrom: string | null;
  name: string;
  phone: string;
  seats: number;
  from: string;
  to: string;
  /** Still to be collected, in naira */
  balance: number;
}

export type BookingStatus = 'HELD' | 'CONFIRMED' | 'CANCELLED' | 'EXPIRED' | 'BOARDED' | 'NO_SHOW';

export const checkInSchema = z.object({
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
});
export type CheckInInput = z.infer<typeof checkInSchema>;
export const boardSchema = z.object({ pin: z.string().regex(/^\d{4}$/, 'The PIN has 4 digits') });
export const disputeSchema = z.object({ note: z.string().trim().min(5, 'Say what happened').max(500) });
export const resolveSchema = z.object({ refund: z.boolean() });

export interface Dispute {
  bookingId: string;
  passenger: string;
  passengerPhone: string;
  driver: string;
  driverPhone: string;
  journey: string;
  boardsAt: string;
  driverArrivedAt: string | null;
  checkedInAt: string | null;
  /** "latitude, longitude" where the passenger checked in, if shared */
  checkInPlace: string | null;
  markedAbsentAt: string | null;
  note: string;
  fee: number;
}

export const contactSchema = z.object({
  name: z.string().trim().min(2, 'Enter their name').max(60),
  phone: z.string().trim().min(7, 'Enter their phone number').max(20),
});
export const whereSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});
export const shareSchema = z
  .object({ bookingId: z.uuid().optional(), tripId: z.uuid().optional() })
  .refine((s) => !!s.bookingId !== !!s.tripId, 'Choose one trip to share');
export const reportSchema = z.object({
  note: z.string().trim().min(10, 'Tell us what happened, in at least 10 characters').max(1000),
  bookingId: z.uuid().optional(),
  tripId: z.uuid().optional(),
});
export const resolveIncidentSchema = z.object({ resolution: z.string().trim().min(3, 'Say what was done').max(500) });

export interface Contact {
  id: string;
  name: string;
  phone: string;
}

export interface PanicAlert {
  id: string;
  /** Path of the page contacts can open, starting with /track/ */
  path: string;
  contacts: number;
  /** False while no SMS provider is connected: nobody has been texted */
  smsSent: boolean;
  createdAt: string;
}

export interface SharedView {
  name: string;
  state: 'trip' | 'alert' | 'safe';
  journey: string | null;
  boardsAt: string | null;
  tripStatus: string | null;
  driver: string | null;
  vehicle: string | null;
  plate: string | null;
  location: { latitude: number; longitude: number; at: string } | null;
}

export interface IncidentView {
  id: string;
  kind: 'PANIC' | 'REPORT';
  name: string;
  phone: string;
  createdAt: string;
  note: string | null;
  journey: string | null;
  driver: string | null;
  vehicle: string | null;
  safeAt: string | null;
  location: { latitude: number; longitude: number; at: string } | null;
  contacts: Contact[];
}

export const fleetNameSchema = z.object({ name: z.string().trim().min(3, 'Enter the fleet name').max(60) });
export const fleetPaymentSchema = z
  .object({
    payTo: z.enum(['DRIVER', 'FLEET']),
    bankName: z.string().trim().max(60).default(''),
    accountName: z.string().trim().max(80).default(''),
    accountNumber: z.string().trim().default(''),
  })
  .refine((p) => p.payTo === 'DRIVER' || (p.bankName.length > 1 && p.accountName.length > 1), 'Enter the bank and account name')
  .refine((p) => p.payTo === 'DRIVER' || /^\d{10}$/.test(p.accountNumber), 'An account number has 10 digits');
export const inviteSchema = z.object({
  contact: z.string().trim().min(5, 'Enter their email or phone number').max(100),
  kind: z.enum(['MANAGER', 'DRIVER']),
});
export const assignSchema = z.object({ userId: z.uuid().nullable() });
export const vehicleDocumentTypes = ['VEHICLE_LICENCE', 'INSURANCE'] as const;
export const vehicleDocumentTypeSchema = z.enum(vehicleDocumentTypes, 'Unknown document');
export type VehicleDocumentType = (typeof vehicleDocumentTypes)[number];
export type VehicleInput = z.input<typeof vehicleSchema>;
export type FleetPaymentInput = z.input<typeof fleetPaymentSchema>;
export type FleetKind = 'OWNER' | 'MANAGER' | 'DRIVER';

export interface FleetVehicleView {
  id: string;
  plate: string;
  vehicleMake: string;
  vehicleModel: string;
  colour: string;
  seats: number;
  status: DriverStatus;
  reviewNote: string | null;
  driverId: string | null;
  driverName: string | null;
  documents: { type: VehicleDocumentType; expiresOn: string; expired: boolean }[];
}
export interface FleetMemberView {
  id: string;
  /** Empty until they accept */
  userId: string | null;
  name: string | null;
  contact: string;
  kind: FleetKind;
  approvedDriver: boolean;
}
export interface FleetView {
  id: string;
  name: string;
  myKind: FleetKind;
  payment: { payTo: 'DRIVER' | 'FLEET'; bankName: string; accountName: string; accountNumber: string };
  /** A driver sees only their own vehicle; members are for owners and managers */
  vehicles: FleetVehicleView[];
  members: FleetMemberView[];
}
export interface FleetInvitation {
  id: string;
  fleetName: string;
  kind: FleetKind;
}
export interface FleetTrip {
  id: string;
  driverName: string;
  plate: string;
  journey: string;
  departsAt: string;
  status: 'SCHEDULED' | 'CANCELLED' | 'COMPLETED';
  seats: number;
  /** Balances of everyone who paid the fee, and of those already boarded */
  expected: number;
  boarded: number;
  passengers: { name: string; seats: number; status: BookingStatus; balance: number }[];
}
export interface VehicleReviewItem extends FleetVehicleView {
  fleetName: string;
}
