import type { AdminRoute, AuthResponse, Channel, FaresInput, LoginInput, PublicUser, RegisterInput, RouteInput, DocumentFile, DocumentType, DocumentUploadInput, DriverApplication, DriverDetailsInput, ReviewInput, ReviewItem, Settings, TripInput, TripOptions, TripSummary, BookingView, CheckInInput, FleetInvitation, FleetPaymentInput, FleetTrip, FleetView, VehicleDocumentType, VehicleInput, VehicleReviewItem, Contact, IncidentView, PanicAlert, SharedView, Dispute, HoldInput, Place, Ride, RideSearch } from '@gbemi/validation';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Where the mobile app keeps its refresh token. The website uses a cookie and passes nothing. */
export interface TokenStore {
  get(): Promise<string | null>;
  set(token: string | null): Promise<void>;
}

interface Options {
  baseUrl: string;
  client: 'web' | 'mobile';
  tokenStore?: TokenStore;
  /** Lets the website stop two tabs from refreshing at the same moment. */
  lock?: <T>(task: () => Promise<T>) => Promise<T>;
}

export function createApiClient({ baseUrl, client, tokenStore, lock = (task) => task() }: Options) {
  let accessToken: string | null = null;
  let refreshing: Promise<PublicUser | null> | null = null;

  async function send<T>(method: string, path: string, body?: unknown): Promise<T> {
    let response: Response;
    try {
      response = await fetch(`${baseUrl}/v1${path}`, {
        method,
        credentials: 'include',
        headers: {
          'content-type': 'application/json',
          'x-client': client,
          ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new ApiError(0, 'Cannot reach Gbèmí. Check your connection');
    }
    if (response.status === 204) return undefined as T;
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new ApiError(response.status, data.error ?? 'Something went wrong');
    return data as T;
  }

  async function accept(result: AuthResponse) {
    accessToken = result.accessToken;
    if (result.refreshToken) await tokenStore?.set(result.refreshToken);
    return result.user;
  }

  /** Restores the session. Returns null if the user has to sign in. */
  function refresh() {
    refreshing ??= lock(async () => {
      const refreshToken = await tokenStore?.get();
      if (client === 'mobile' && !refreshToken) return null;
      try {
        return await accept(await send<AuthResponse>('POST', '/auth/refresh', { refreshToken }));
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          accessToken = null;
          await tokenStore?.set(null);
          return null;
        }
        throw error;
      }
    }).finally(() => {
      refreshing = null;
    });
    return refreshing;
  }

  /** Retries once with a new access token if the old one has expired. */
  async function authed<T>(method: string, path: string, body?: unknown) {
    try {
      return await send<T>(method, path, body);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401 && (await refresh())) return send<T>(method, path, body);
      throw error;
    }
  }

  type Fleets = { fleet: FleetView | null; invitations: FleetInvitation[] };
type NeedsPhone = { needsPhone: true; email: string; fullName: string };
type Mine = { application: DriverApplication | null };
  return {
    driver: {
      get: async () => (await authed<Mine>('GET', '/driver')).application,
      fleetName: async () => (await authed<Mine & { fleetName: string | null }>('GET', '/driver')).fleetName,
      save: async (input: DriverDetailsInput) => (await authed<Mine>('PUT', '/driver', input)).application,
      upload: async (type: DocumentType, input: DocumentUploadInput) =>
        (await authed<Mine>('PUT', `/driver/documents/${type}`, input)).application,
      submit: async () => (await authed<Mine>('POST', '/driver/submit')).application,
    },
    safety: {
      contacts: async () => (await authed<{ contacts: Contact[] }>('GET', '/safety/contacts')).contacts,
      addContact: async (input: { name: string; phone: string }) =>
        (await authed<{ contacts: Contact[] }>('POST', '/safety/contacts', input)).contacts,
      removeContact: async (id: string) =>
        (await authed<{ contacts: Contact[] }>('DELETE', `/safety/contacts/${id}`)).contacts,
      share: async (input: { bookingId?: string; tripId?: string }) =>
        (await authed<{ path: string }>('POST', '/safety/share', input)).path,
      current: async () => (await authed<{ alert: PanicAlert | null }>('GET', '/safety/current')).alert,
      panic: async (at: CheckInInput) => (await authed<{ alert: PanicAlert }>('POST', '/safety/panic', at)).alert,
      locate: (id: string, at: CheckInInput) => authed<void>('POST', `/safety/incidents/${id}/location`, at),
      safe: (id: string) => authed<void>('POST', `/safety/incidents/${id}/safe`),
      report: (note: string) => authed<unknown>('POST', '/safety/reports', { note }),
      shared: async (token: string) =>
        (await send<{ view: SharedView }>('GET', `/share/${encodeURIComponent(token)}`)).view,
    },
    rides: {
      places: async () => (await authed<{ places: Place[] }>('GET', '/rides/places')).places,
      search: async (q: RideSearch) =>
        (await authed<{ rides: Ride[] }>('GET', `/rides?${new URLSearchParams(q).toString()}`)).rides,
    },
    bookings: {
      list: async () => (await authed<{ bookings: BookingView[] }>('GET', '/bookings')).bookings,
      hold: async (input: HoldInput) => (await authed<{ booking: BookingView }>('POST', '/bookings', input)).booking,
      pay: async (id: string) => (await authed<{ booking: BookingView }>('POST', `/bookings/${id}/pay`)).booking,
      cancel: async (id: string) => (await authed<{ booking: BookingView }>('POST', `/bookings/${id}/cancel`)).booking,
      checkIn: async (id: string, at: CheckInInput) =>
        (await authed<{ booking: BookingView }>('POST', `/bookings/${id}/checkin`, at)).booking,
      dispute: async (id: string, note: string) =>
        (await authed<{ booking: BookingView }>('POST', `/bookings/${id}/dispute`, { note })).booking,
    },
    trips: {
      options: async () => (await authed<{ options: TripOptions }>('GET', '/trips/options')).options,
      list: async () => (await authed<{ trips: TripSummary[] }>('GET', '/trips')).trips,
      publish: async (input: TripInput) => (await authed<{ trip: TripSummary }>('POST', '/trips', input)).trip,
      cancel: (id: string) => authed<void>('POST', `/trips/${id}/cancel`),
      arrive: (id: string, position: number) => authed<unknown>('POST', `/trips/${id}/stops/${position}/arrive`),
      board: (id: string, bookingId: string, pin: string) =>
        authed<unknown>('POST', `/trips/${id}/passengers/${bookingId}/board`, { pin }),
      absent: (id: string, bookingId: string) => authed<unknown>('POST', `/trips/${id}/passengers/${bookingId}/absent`),
      complete: (id: string) => authed<unknown>('POST', `/trips/${id}/complete`),
    },
    fleet: {
      get: () => authed<Fleets>('GET', '/fleet'),
      create: (name: string) => authed<Fleets>('POST', '/fleet', { name }),
      setPayment: (input: FleetPaymentInput) => authed<Fleets>('PUT', '/fleet/payment', input),
      invite: (contact: string, kind: 'MANAGER' | 'DRIVER') => authed<Fleets>('POST', '/fleet/members', { contact, kind }),
      answer: (id: string, accept: boolean) => authed<Fleets>('POST', `/fleet/invitations/${id}`, { accept }),
      remove: (id: string) => authed<Fleets>('DELETE', `/fleet/members/${id}`),
      leave: () => authed<Fleets>('POST', '/fleet/leave'),
      addVehicle: (input: VehicleInput) => authed<Fleets>('POST', '/fleet/vehicles', input),
      upload: (id: string, type: VehicleDocumentType, input: DocumentUploadInput) =>
        authed<Fleets>('PUT', `/fleet/vehicles/${id}/documents/${type}`, input),
      assign: (id: string, userId: string | null) => authed<Fleets>('PUT', `/fleet/vehicles/${id}/driver`, { userId }),
      trips: async () => (await authed<{ trips: FleetTrip[] }>('GET', '/fleet/trips')).trips,
    },
    reviews: {
      vehicles: async () => (await authed<{ vehicles: VehicleReviewItem[] }>('GET', '/reviews/vehicles')).vehicles,
      vehicleDocument: (id: string, type: VehicleDocumentType) =>
        authed<DocumentFile>('GET', `/reviews/vehicles/${id}/documents/${type}`),
      decideVehicle: (id: string, input: ReviewInput) => authed<void>('POST', `/reviews/vehicles/${id}`, input),
      list: async () => (await authed<{ applications: ReviewItem[] }>('GET', '/reviews')).applications,
      document: (userId: string, type: DocumentType) => authed<DocumentFile>('GET', `/reviews/${userId}/documents/${type}`),
      decide: (userId: string, input: ReviewInput) => authed<void>('POST', `/reviews/${userId}`, input),
    },
    admin: {
      incidents: async () => (await authed<{ incidents: IncidentView[] }>('GET', '/admin/incidents')).incidents,
      resolveIncident: (id: string, resolution: string) =>
        authed<void>('POST', `/admin/incidents/${id}/resolve`, { resolution }),
      disputes: async () => (await authed<{ disputes: Dispute[] }>('GET', '/admin/disputes')).disputes,
      resolveDispute: (id: string, refund: boolean) => authed<void>('POST', `/admin/disputes/${id}`, { refund }),
      settings: async () => (await authed<{ settings: Settings }>('GET', '/admin/settings')).settings,
      saveSettings: async (input: Settings) => (await authed<{ settings: Settings }>('PUT', '/admin/settings', input)).settings,
      routes: async () => (await authed<{ routes: AdminRoute[] }>('GET', '/admin/routes')).routes,
      createRoute: (input: RouteInput) => authed<{ route: AdminRoute }>('POST', '/admin/routes', input),
      updateRoute: (id: string, input: RouteInput) => authed<{ route: AdminRoute }>('PUT', `/admin/routes/${id}`, input),
      setFares: (id: string, input: FaresInput) => authed<{ route: AdminRoute }>('PUT', `/admin/routes/${id}/fares`, input),
    },
    restore: refresh,
    register: async (input: RegisterInput) => accept(await send<AuthResponse>('POST', '/auth/register', input)),
    login: async (input: LoginInput) => accept(await send<AuthResponse>('POST', '/auth/login', input)),
    googleClientId: async () => (await send<{ googleClientId: string | null }>('GET', '/auth/config')).googleClientId,
    /** A new person is asked for a phone number before the account is made. */
    google: async (idToken: string, phone?: string) => {
      const result = await send<AuthResponse | NeedsPhone>('POST', '/auth/google', { idToken, phone });
      return 'needsPhone' in result ? result : { needsPhone: false as const, user: await accept(result) };
    },
    verify: async (channel: Channel, code: string) =>
      (await authed<{ user: PublicUser }>('POST', '/auth/verify', { channel, code })).user,
    resend: (channel: Channel) => authed<void>('POST', '/auth/resend', { channel }),
    async logout() {
      await send<void>('POST', '/auth/logout', { refreshToken: await tokenStore?.get() });
      accessToken = null;
      await tokenStore?.set(null);
    },
  };
}
