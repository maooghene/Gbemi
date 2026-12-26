import { nigeriaTime, type BookingView } from '@gbemi/validation';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';

const naira = (n: number) => `₦${n.toLocaleString('en')}`;
const title = { HELD: 'Seat held, not yet paid', CONFIRMED: 'Confirmed', CANCELLED: 'Cancelled', EXPIRED: 'Hold ran out' };

export function Bookings() {
  const [bookings, setBookings] = useState<BookingView[]>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setBookings(await api.bookings.list());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load bookings');
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function run(task: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    try {
      await task();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong');
    }
    await load();
    setBusy(false);
  }

  const cancel = (b: BookingView) => {
    const money =
      b.status === 'HELD' ? '' : b.refundIfCancelledNow ? ` Your ${naira(b.fee)} fee will be refunded.` : ` Your ${naira(b.fee)} fee will NOT be refunded.`;
    if (confirm(`Cancel this booking?${money}`)) void run(() => api.bookings.cancel(b.id));
  };

  return (
    <main className="mx-auto max-w-xl px-4 py-8">
      <Link className="text-sm text-emerald-700 underline" to="/">← Home</Link>
      <h1 className="my-4 text-2xl font-bold">My bookings</h1>
      {error && <p role="alert" className="mb-4 text-sm text-red-700">{error}</p>}
      {bookings?.length === 0 && <p>No bookings yet.</p>}
      {bookings?.map((b) => (
        <article key={b.id} className="mb-4 rounded-lg border border-stone-300 bg-white p-4 text-sm">
          <h2 className="text-base font-semibold">{title[b.status]}{b.tripCancelled ? ' (driver cancelled the trip)' : ''}</h2>
          <p>{b.from} → {b.to}, {nigeriaTime(b.boardsAt)}, {b.seats} {b.seats === 1 ? 'seat' : 'seats'}</p>
          <p>Fare {naira(b.fare)}: booking fee {naira(b.fee)}, pay the driver {naira(b.balance)}</p>
          {b.pin && <p className="my-2 text-lg font-bold">Boarding PIN: {b.pin}</p>}
          {b.pin && <p>Give the PIN to the driver only after you pay the balance.</p>}
          {b.driver && <p>{b.driver.name}, {b.driver.phone} · {b.driver.vehicle}, {b.driver.plate}</p>}
          {b.refundDue && <p>Fee to be refunded: {naira(b.fee)} (test payment, no real money)</p>}
          {b.status === 'HELD' && (
            <>
              <p className="mt-2">Pay before {nigeriaTime(b.holdExpiresAt)} or the seat is released.</p>
              <button className="mt-2 mr-4 rounded-lg bg-emerald-700 px-4 py-2 font-semibold text-white disabled:opacity-60" disabled={busy} onClick={() => run(() => api.bookings.pay(b.id))}>
                Pretend to pay {naira(b.fee)} (test)
              </button>
            </>
          )}
          {b.canCancel && (
            <button className="mt-2 text-red-700 underline" disabled={busy} onClick={() => cancel(b)}>Cancel booking</button>
          )}
        </article>
      ))}
    </main>
  );
}
