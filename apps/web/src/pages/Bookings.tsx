import { nigeriaTime, type BookingView } from '@gbemi/validation';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { whereAmI } from '../location';
import { ShareTrip } from '../ShareTrip';

const naira = (n: number) => `₦${n.toLocaleString('en')}`;
const title = {
  HELD: 'Seat held, not yet paid',
  CONFIRMED: 'Confirmed',
  CANCELLED: 'Cancelled',
  EXPIRED: 'Hold ran out',
  BOARDED: 'On board',
  NO_SHOW: 'Marked as did not show',
};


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
      <Link className="text-sm text-sun underline" to="/">← Home</Link>
      <h1 className="my-4 font-display text-3xl font-medium">My bookings</h1>
      {error && <p role="alert" className="mb-4 text-sm text-danger">{error}</p>}
      {bookings?.length === 0 && <p>No bookings yet.</p>}
      {bookings?.map((b) => (
        <article key={b.id} className="mb-4 rounded-2xl border border-line bg-panel p-4 text-sm">
          <h2 className="text-base font-semibold">{title[b.status]}{b.tripCancelled ? ' (driver cancelled the trip)' : ''}</h2>
          <p>{b.from} → {b.to}, {nigeriaTime(b.boardsAt)}, {b.seats} {b.seats === 1 ? 'seat' : 'seats'}</p>
          <p>Fare {naira(b.fare)}: booking fee {naira(b.fee)}, pay the driver {naira(b.balance)}</p>
          {b.pin && <p className="my-2 text-lg font-bold">Boarding PIN: {b.pin}</p>}
          {b.pin && <p>Give the PIN to the driver only after you pay the balance.</p>}
          {b.payTo && (
            <p className="text-sun">
              Pay the balance to {b.payTo.fleet}: {b.payTo.accountName}, {b.payTo.bankName}, {b.payTo.accountNumber}. Show the driver before boarding.
            </p>
          )}
          {b.driver && <p>{b.driver.name}, {b.driver.phone} · {b.driver.vehicle}, {b.driver.plate}</p>}
          {b.refundDue && <p>Fee to be refunded: {naira(b.fee)} (test payment, no real money)</p>}
          {b.status === 'HELD' && (
            <>
              <p className="mt-2">Pay before {nigeriaTime(b.holdExpiresAt)} or the seat is released.</p>
              <button className="mt-2 mr-4 rounded-2xl bg-sun px-4 py-2 font-semibold text-night disabled:opacity-60" disabled={busy} onClick={() => run(() => api.bookings.pay(b.id))}>
                Pretend to pay {naira(b.fee)} (test)
              </button>
            </>
          )}
          {b.status === 'CONFIRMED' && b.driverArrived && <p className="mt-2 font-bold text-sun">Your driver has arrived.</p>}
          {b.checkedIn && b.status === 'CONFIRMED' && <p>You told the driver you are here.</p>}
          {b.canCheckIn && (
            <button className="btn mt-2 mr-4" disabled={busy} onClick={() => run(async () => api.bookings.checkIn(b.id, await whereAmI()))}>I'm here</button>
          )}
          {b.disputed && <p className="mt-2">Your complaint has been sent to the Gbèmí team.</p>}
          {b.canDispute && (
            <button
              className="mt-2 mr-4 text-danger underline"
              disabled={busy}
              onClick={() => {
                const note = prompt('What happened?');
                if (note) void run(() => api.bookings.dispute(b.id, note));
              }}
            >
              I was there. Report a problem
            </button>
          )}
          {(b.status === 'CONFIRMED' || b.status === 'BOARDED') && <ShareTrip bookingId={b.id} />}
          {b.canCancel && (
            <button className="mt-2 text-danger underline" disabled={busy} onClick={() => cancel(b)}>Cancel booking</button>
          )}
        </article>
      ))}
    </main>
  );
}
