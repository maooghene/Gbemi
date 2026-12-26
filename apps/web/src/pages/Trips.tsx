import { fareLimits, nigeriaTime, nigeriaTomorrow, type TripOptions, type TripSummary } from '@gbemi/validation';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { Field, Form } from '../ui';

function Publish({ options, onPublished }: { options: TripOptions; onPublished: () => Promise<void> }) {
  const [routeId, setRouteId] = useState(options.routes[0]!.id);
  const route = options.routes.find((r) => r.id === routeId)!;
  const name = (i: number) => route.stops[i];

  return (
    <>
      <label className="mb-4 block text-sm font-medium">
        Route
        <select className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-base" value={routeId} onChange={(e) => setRouteId(e.target.value)}>
          {options.routes.map((r) => (
            <option key={r.id} value={r.id}>{r.name}</option>
          ))}
        </select>
      </label>
      <Form
        key={routeId}
        submit="Publish trip"
        action={async (d) => {
          await api.trips.publish({
            routeId,
            date: d.date!,
            time: d.time!,
            seats: Number(d.seats),
            minutesToStops: route.stops.slice(1, -1).map((_, i) => Number(d[`minutes${i}`])),
            fares: route.fares.map((f) => ({
              fromPosition: f.fromPosition,
              toPosition: f.toPosition,
              amount: Number(d[`fare${f.fromPosition}-${f.toPosition}`]),
            })),
          });
          await onPublished();
        }}
      >
        <Field label="Date" name="date" type="date" defaultValue={nigeriaTomorrow()} />
        <Field label="Departure time" name="time" type="time" defaultValue="07:00" />
        <Field label="Seats to sell" name="seats" type="number" min={1} max={options.vehicleSeats} defaultValue={options.vehicleSeats} />
        {route.stops.slice(1, -1).map((stop, i) => (
          <Field key={stop} label={`Minutes from start to reach ${stop}`} name={`minutes${i}`} type="number" min={1} max={1440} />
        ))}
        <h3 className="mb-1 font-semibold">Your fares (₦)</h3>
        <p className="mb-3 text-sm">Filled with the suggested fares. You can go {options.fareBandPercent}% lower or higher.</p>
        {route.fares.map((f) => {
          const { min, max } = fareLimits(f.suggested, options.fareBandPercent);
          return (
            <Field
              key={`${f.fromPosition}-${f.toPosition}`}
              label={`${name(f.fromPosition)} → ${name(f.toPosition)}`}
              name={`fare${f.fromPosition}-${f.toPosition}`}
              type="number"
              min={min}
              max={max}
              defaultValue={f.suggested}
            />
          );
        })}
      </Form>
    </>
  );
}

export function Trips() {
  const [options, setOptions] = useState<TripOptions>();
  const [trips, setTrips] = useState<TripSummary[]>();
  const [error, setError] = useState('');
  const [published, setPublished] = useState(0);

  const load = useCallback(async () => {
    try {
      const [o, t] = await Promise.all([api.trips.options(), api.trips.list()]);
      setOptions(o);
      setTrips(t);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load trips');
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const cancel = async (id: string) => {
    if (!confirm('Cancel this trip?')) return;
    try {
      await api.trips.cancel(id);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not cancel');
    }
  };

  return (
    <main className="mx-auto max-w-xl px-4 py-8">
      <Link className="text-sm text-emerald-700 underline" to="/">← Home</Link>
      <h1 className="my-4 text-2xl font-bold">My trips</h1>
      {error && <p role="alert" className="mb-4 text-sm text-red-700">{error}. Only approved drivers can publish trips.</p>}
      {trips?.length === 0 && <p className="mb-4 text-sm">No upcoming trips.</p>}
      {trips?.map((t) => (
        <article key={t.id} className="mb-3 rounded-lg border border-stone-300 bg-white p-4 text-sm">
          <h2 className="text-base font-semibold">{t.routeName}</h2>
          <p>{nigeriaTime(t.departsAt)} · {t.seats} seats{t.status === 'CANCELLED' ? ' · CANCELLED' : ''}</p>
          <p className="text-stone-500">{t.stops.map((s) => s.name).join(' → ')}</p>
          {t.fares.map((f) => (
            <p key={`${f.fromPosition}-${f.toPosition}`}>{t.stops[f.fromPosition]!.name} → {t.stops[f.toPosition]!.name}: ₦{f.amount.toLocaleString('en')}</p>
          ))}
          {t.passengers.length > 0 && (
            <div className="mt-2">
              <p className="font-semibold">Passengers</p>
              {t.passengers.map((p) => (
                <p key={p.phone}>{p.name}, {p.phone}: {p.seats} × {p.from} → {p.to}, collect ₦{p.balance.toLocaleString('en')}</p>
              ))}
            </div>
          )}
          {t.status === 'SCHEDULED' && Date.parse(t.departsAt) > Date.now() && (
            <button className="mt-2 text-red-700 underline" onClick={() => cancel(t.id)}>Cancel trip</button>
          )}
        </article>
      ))}
      {options && (
        <>
          <h2 className="mt-8 mb-3 text-lg font-semibold">Publish a trip</h2>
          {options.routes.length === 0 ? (
            <p className="text-sm">No route has a suggested fare yet. An admin needs to add one.</p>
          ) : (
            <Publish key={published} options={options} onPublished={async () => { await load(); setPublished((n) => n + 1); }} />
          )}
        </>
      )}
    </main>
  );
}
