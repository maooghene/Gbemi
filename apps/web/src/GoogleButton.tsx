import type { PublicUser } from '@gbemi/validation';
import { useEffect, useRef, useState } from 'react';
import { api } from './api';
import { Field, Form } from './ui';

interface GoogleId {
  initialize(options: { client_id: string; callback: (response: { credential: string }) => void }): void;
  renderButton(parent: HTMLElement, options: Record<string, string | number>): void;
}
declare global {
  interface Window {
    google?: { accounts: { id: GoogleId } };
  }
}

function loadScript() {
  if (window.google) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Could not reach Google'));
    document.head.append(script);
  });
}

/** Shows nothing until a Google client ID is set on the server. */
export function GoogleButton({ onUser }: { onUser: (user: PublicUser) => void }) {
  const slot = useRef<HTMLDivElement>(null);
  const [error, setError] = useState('');
  const [shown, setShown] = useState(false);
  const [newcomer, setNewcomer] = useState<{ token: string; name: string }>();

  useEffect(() => {
    let current = true;
    const signIn = async (token: string) => {
      setError('');
      try {
        const result = await api.google(token);
        if (result.needsPhone) setNewcomer({ token, name: result.fullName });
        else onUser(result.user);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Could not sign in');
      }
    };
    (async () => {
      const clientId = await api.googleClientId();
      if (!clientId) return;
      await loadScript();
      if (!current || !slot.current) return;
      setShown(true);
      window.google!.accounts.id.initialize({ client_id: clientId, callback: ({ credential }) => void signIn(credential) });
      window.google!.accounts.id.renderButton(slot.current, { theme: 'outline', size: 'large', shape: 'pill', text: 'continue_with', width: 320 });
    })().catch(() => setError('Google sign-in is not available right now'));
    return () => {
      current = false;
    };
  }, [onUser]);

  return (
    <div className={shown ? 'mb-5' : 'hidden'}>
      <div ref={slot} className="flex justify-center" />
      {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
      {newcomer && (
        <div className="mt-4 rounded-2xl border border-sun p-4">
          <p className="mb-3 text-sm">Welcome, {newcomer.name}. Add your phone number to finish.</p>
          <Form
            submit="Finish sign-up"
            action={async (d) => {
              const result = await api.google(newcomer.token, d.phone);
              if (!result.needsPhone) onUser(result.user);
            }}
          >
            <Field label="Phone" name="phone" type="tel" autoComplete="tel" placeholder="0803 123 4567" />
          </Form>
        </div>
      )}
      <p className="mt-5 flex items-center gap-3 text-sm text-muted before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line">
        or use email
      </p>
    </div>
  );
}
