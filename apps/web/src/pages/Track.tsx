import { nigeriaTime, type SharedView } from '@gbemi/validation';
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../api';
import { Logo } from '../Logo';

/** The page family and friends open. No account needed. */
export function Track() {
  const { token = '' } = useParams();
  const [view, setView] = useState<SharedView>();
  const [error, setError] = useState('');

  useEffect(() => {
    const load = () =>
      api.safety.shared(token).then(
        (v) => {
          setView(v);
          setError('');
        },
        (e: Error) => setError(e.message),
      );
    void load();
    const timer = setInterval(load, 20_000);
    return () => clearInterval(timer);
  }, [token]);

  return (
    <main className="mx-auto max-w-md px-5 py-8">
      <Logo />
      {error && <p role="alert" className="mt-6 text-danger">{error}</p>}
      {view && (
        <section className={`mt-6 rounded-3xl border bg-panel p-6 ${view.state === 'alert' ? 'border-2 border-danger' : 'border-line'}`}>
          <h1 className="font-display text-3xl font-medium">
            {view.state === 'alert' ? `${view.name} sent an emergency alert` : view.state === 'safe' ? `${view.name}: alert closed` : `${view.name}’s trip`}
          </h1>
          {view.state === 'alert' && (
            <>
              <p className="my-3">Call them now. If you cannot reach them, call 112.</p>
              <a className="btn w-full" href="tel:112">Call 112</a>
            </>
          )}
          {view.location && (
            <p className="mt-4">
              <a className="text-sun underline" target="_blank" rel="noreferrer" href={`https://www.google.com/maps?q=${view.location.latitude},${view.location.longitude}`}>
                Open last known location
              </a>{' '}
              ({nigeriaTime(view.location.at)})
            </p>
          )}
          {view.state === 'alert' && !view.location && <p className="mt-4">No location has been shared yet.</p>}
          {view.journey && (
            <div className="mt-4 space-y-1">
              <p>{view.journey}</p>
              {view.boardsAt && <p>Pick-up {nigeriaTime(view.boardsAt)}</p>}
              <p>Driver: {view.driver}</p>
              <p>{view.vehicle}, {view.plate}</p>
              <p className="text-muted">Status: {view.tripStatus?.toLowerCase()}</p>
            </div>
          )}
        </section>
      )}
    </main>
  );
}
