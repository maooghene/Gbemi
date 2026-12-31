import { createRemoteJWKSet, jwtVerify } from 'jose';

export interface GoogleIdentity {
  id: string;
  email: string;
  name: string;
  emailVerified: boolean;
  /** True when Google itself runs the mailbox (Gmail or a company Workspace address) */
  authoritative: boolean;
}

export interface GoogleSignIn {
  clientId: string;
  /** Throws if the token was not issued by Google for this app. */
  verify(idToken: string): Promise<GoogleIdentity>;
}

export function googleSignIn(clientId: string | undefined): GoogleSignIn | null {
  if (!clientId) return null;
  const keys = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
  return {
    clientId,
    async verify(idToken) {
      const { payload } = await jwtVerify(idToken, keys, {
        issuer: ['https://accounts.google.com', 'accounts.google.com'],
        audience: clientId,
      });
      const email = String(payload.email ?? '').toLowerCase();
      if (!payload.sub || !email) throw new Error('Incomplete Google account');
      const emailVerified = payload.email_verified === true;
      return {
        id: payload.sub,
        email,
        name: String(payload.name ?? email.split('@')[0]).slice(0, 80),
        emailVerified,
        authoritative: emailVerified && (email.endsWith('@gmail.com') || !!payload.hd),
      };
    },
  };
}
