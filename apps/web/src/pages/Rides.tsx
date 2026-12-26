import { nigeriaTime, nigeriaTomorrow, type Place, type Ride } from '@gbemi/validation';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { Field, Form } from '../ui';

const select = 'input';

export function Rides() {
  const [places, setPlaces] = useState<Place[]>([]);
  const [rides, setRides] = useState<Ride[]>();
  const [seats, setSeats] = useState(1);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  useEffect(() => {
    api.rides.places().then(setPlaces, (e: Error) => setError(e.message));
  }, []);

  async function book(ride: Ride) {
    setBusy(true);
    setError('');
    try {
      await api.bookings.hold({ tripId: ride.tripId, fromPosition: ride.fromPosition, toPosition: ride.toPosition, seats });
      navigate('/bookings');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not hold the seat');
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-xl px-4 py-8">
      <Link className="text-sm text-sun underline" to="/">← Home</Link>
      <h1 className="my-4 font-display text-3xl font-medium">Find a ride</h1>
      <Form
        submit="Search"
        action={async (d) => {
          setError('');
          setSeats(Number(d.seats));
          setRides(await api.rides.search({ from: d.from!, to: d.to!, date: d.date! }));
        }}
      >
        {(['from', 'to'] as const).map((name) => (
          <label key={name} className="mb-4 block text-sm font-medium">
            {name === 'from' ? 'From' : 'To'}
            <select className={select} name={name} required defaultValue="">
              <option value="" disabled>Choose a place</option>
              {places.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </label>
        ))}
        <Field label="Date" name="date" type="date" defaultValue={nigeriaTomorrow()} />
        <Field label="Seats" name="seats" type="number" min={1} max={6} defaultValue={1} />
      </Form>
      {error && <p role="alert" className="mt-4 text-sm text-danger">{error}</p>}
      {rides?.length === 0 && <p className="mt-6">No rides found for that day.</p>}
      {rides?.map((r) => (
        <article key={r.tripId} className="mt-4 rounded-2xl border border-line bg-panel p-4 text-sm">
          <p className="text-lg font-bold">₦{r.price.toLocaleString('en')} a seat</p>
          <p>{r.from} → {r.to}, {nigeriaTime(r.boardsAt)}</p>
          <p>{r.driverName} · {r.vehicle} · {r.seatsLeft} seats left</p>
          <button className="mt-3 rounded-2xl bg-sun px-4 py-2 font-semibold text-night disabled:opacity-60" disabled={busy || seats > r.seatsLeft} onClick={() => book(r)}>
            Hold {seats} {seats === 1 ? 'seat' : 'seats'}
          </button>
        </article>
      ))}
    </main>
  );
}
