import type { AuthResponse, Channel, LoginInput, PublicUser, RegisterInput } from '@gbemi/validation';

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
      response = await fetch(`${baseUrl}/v1/auth${path}`, {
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
        return await accept(await send<AuthResponse>('POST', '/refresh', { refreshToken }));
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

  return {
    restore: refresh,
    register: async (input: RegisterInput) => accept(await send<AuthResponse>('POST', '/register', input)),
    login: async (input: LoginInput) => accept(await send<AuthResponse>('POST', '/login', input)),
    verify: async (channel: Channel, code: string) =>
      (await authed<{ user: PublicUser }>('POST', '/verify', { channel, code })).user,
    resend: (channel: Channel) => authed<void>('POST', '/resend', { channel }),
    async logout() {
      await send<void>('POST', '/logout', { refreshToken: await tokenStore?.get() });
      accessToken = null;
      await tokenStore?.set(null);
    },
  };
}
