import { useState } from 'react';
import { api } from './api';

/** Gives a link that family or friends can open without an account. */
export function ShareTrip(trip: { bookingId?: string; tripId?: string }) {
  const [link, setLink] = useState('');
  const [error, setError] = useState('');

  async function share() {
    setError('');
    try {
      const url = window.location.origin + (await api.safety.share(trip));
      setLink(url);
      // Sharing or copying can be refused; the link stays on screen either way.
      await (navigator.share ? navigator.share({ title: 'My Gbèmí trip', url }) : navigator.clipboard?.writeText(url))?.catch(() => {});
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not make a link');
    }
  }

  return (
    <div className="mt-2">
      <button className="btn-quiet" onClick={share}>Share this trip</button>
      {link && <p className="mt-2 break-all">Send this link: <a className="text-sun underline" href={link}>{link}</a></p>}
      {error && <p role="alert" className="text-danger">{error}</p>}
    </div>
  );
}
