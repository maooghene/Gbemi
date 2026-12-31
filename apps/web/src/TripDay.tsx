import { nigeriaTime, type Passenger, type TripSummary } from '@gbemi/validation';
import { useState } from 'react';
import { api } from './api';

/** Everything a driver does on the day: arrive, board, mark absent, end. */
export function TripDay({ trip, onChanged }: { trip: TripSummary; onChanged: () => Promise<void> }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [pins, setPins] = useState<Record<string, string>>({});
  const live = trip.status === 'SCHEDULED';
  const near = (iso: string) => Date.now() >= Date.parse(iso) - 2 * 3_600_000;

  async function run(task: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    try {
      await task();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong');
    }
    await onChanged();
    setBusy(false);
  }
  const absent = (p: Passenger) => {
    const warning = p.checkedIn ? ' They have checked in, so look for them first.' : '';
    if (confirm(`Mark ${p.name} as absent?${warning}`)) void run(() => api.trips.absent(trip.id, p.bookingId));
  };

  return (
    <div className="mt-3">
      {live &&
        trip.stops.map((s, i) =>
          s.expectedAt && near(s.expectedAt) && !s.arrivedAt ? (
            <button key={s.name} className="btn-quiet mr-2 mb-2" disabled={busy} onClick={() => run(() => api.trips.arrive(trip.id, i))}>
              I have reached {s.name}
            </button>
          ) : null,
        )}
      {trip.passengers.map((p) => (
        <div key={p.bookingId} className="mt-2 rounded-xl border border-line p-3">
          <p className="font-semibold">{p.name}, {p.phone}</p>
          <p>{p.seats} × {p.from} → {p.to}</p>
          {p.status === 'BOARDED' && <p className="text-sun">On board ✓</p>}
          {p.status === 'NO_SHOW' && <p className="text-danger">Did not show</p>}
          {p.status === 'CONFIRMED' && (
            <>
              <p>{trip.balanceToFleet ? 'Confirm the fleet received ' : 'Collect '}₦{p.balance.toLocaleString('en')}{p.checkedIn ? ' · They say they are here' : ''}</p>
              {live && p.absentFrom && (
                <>
                  <form
                    className="mt-2 flex gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void run(() => api.trips.board(trip.id, p.bookingId, pins[p.bookingId] ?? ''));
                    }}
                  >
                    <input className="input !mt-0 !w-32" aria-label={`PIN for ${p.name}`} placeholder="PIN" inputMode="numeric" maxLength={4} required value={pins[p.bookingId] ?? ''} onChange={(e) => setPins({ ...pins, [p.bookingId]: e.target.value })} />
                    <button className="btn" disabled={busy}>Board</button>
                  </form>
                  {Date.now() >= Date.parse(p.absentFrom) ? (
                    <button className="mt-2 text-danger underline" disabled={busy} onClick={() => absent(p)}>Passenger absent</button>
                  ) : (
                    <p className="mt-2 text-muted">Wait until {nigeriaTime(p.absentFrom)}</p>
                  )}
                </>
              )}
            </>
          )}
        </div>
      ))}
      {error && <p role="alert" className="mt-2 text-danger">{error}</p>}
      {live && trip.stops[0]!.arrivedAt && Date.now() >= Date.parse(trip.departsAt) && (
        <button className="btn mt-3" disabled={busy} onClick={() => run(() => api.trips.complete(trip.id))}>End trip</button>
      )}
    </div>
  );
}
