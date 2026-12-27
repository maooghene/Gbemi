import { nigeriaTime, ruleFields, type AdminRoute, type Dispute, type IncidentView, type Settings } from '@gbemi/validation';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { Field, Form } from '../ui';

const lines = (text: string) => text.split('\n').map((l) => l.trim()).filter(Boolean);

function RouteFields({ route }: { route?: AdminRoute }) {
  return (
    <>
      <Field label="Route name" name="name" defaultValue={route?.name} placeholder="Lagos to Ibadan" />
      <label className="mb-4 block text-sm font-medium">
        Stops, one per line, in travel order
        <textarea
          name="stops"
          required
          rows={5}
          defaultValue={route?.stops.map((s) => s.name).join('\n')}
          className="input"
        />
      </label>
      <label className="mb-4 flex items-center gap-2 text-sm">
        <input type="checkbox" name="active" defaultChecked={route?.active ?? true} />
        Active (drivers can publish trips on it)
      </label>
    </>
  );
}

function Fares({ route, onSaved }: { route: AdminRoute; onSaved: () => Promise<void> }) {
  const [saved, setSaved] = useState(false);
  const pairs = route.stops.flatMap((from, i) => route.stops.slice(i + 1).map((to) => ({ from, to })));
  const current = (from: string, to: string) =>
    route.fares.find((f) => f.fromLocationId === from && f.toLocationId === to)?.amount;

  return (
    <Form
      submit="Save fares"
      action={async (data) => {
        setSaved(false);
        const fares = pairs.flatMap(({ from, to }) => {
          const value = data[`${from.locationId}:${to.locationId}`];
          return value ? [{ fromLocationId: from.locationId, toLocationId: to.locationId, amount: Number(value) }] : [];
        });
        await api.admin.setFares(route.id, { fares });
        await onSaved();
        setSaved(true);
      }}
    >
      {pairs.map(({ from, to }) => (
        <Field
          key={`${from.locationId}:${to.locationId}`}
          label={`${from.name} → ${to.name} (₦)`}
          name={`${from.locationId}:${to.locationId}`}
          type="number"
          min={100}
          step={1}
          required={false}
          defaultValue={current(from.locationId, to.locationId)}
        />
      ))}
      {saved && <p role="status" className="mb-3 text-sm text-sun">Fares saved.</p>}
    </Form>
  );
}

function Alerts() {
  const [incidents, setIncidents] = useState<IncidentView[]>([]);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    api.admin.incidents().then(
      (list) => {
        setIncidents(list);
        setError('');
      },
      (e: Error) => setError(e.message),
    );
  }, []);
  // New alerts appear while this page stays open.
  useEffect(() => {
    load();
    const timer = setInterval(load, 20_000);
    return () => clearInterval(timer);
  }, [load]);
  const close = (i: IncidentView) => {
    const resolution = prompt('What was done?');
    if (resolution) api.admin.resolveIncident(i.id, resolution).then(load, (e: Error) => setError(e.message));
  };
  if (!incidents.length && !error) return null;
  return (
    <section className="mb-6 text-sm">
      <h2 className="text-base font-semibold">Alerts and reports ({incidents.length})</h2>
      {error && <p role="alert" className="text-danger">{error}</p>}
      {incidents.map((i) => (
        <article key={i.id} className={`mt-3 rounded-xl border bg-panel p-4 ${i.kind === 'PANIC' ? 'border-2 border-danger' : 'border-line'}`}>
          <p className="font-bold">{i.kind === 'PANIC' ? 'EMERGENCY' : 'Report'}: {i.name}, {i.phone}</p>
          <p>{nigeriaTime(i.createdAt)}{i.safeAt ? ` · They said they are safe at ${nigeriaTime(i.safeAt)}` : ''}</p>
          {i.note && <p className="my-1">“{i.note}”</p>}
          {i.journey && <p>{i.journey}. Driver: {i.driver}. {i.vehicle}</p>}
          {i.location && (
            <a className="text-sun underline" target="_blank" rel="noreferrer" href={`https://www.google.com/maps?q=${i.location.latitude},${i.location.longitude}`}>
              Last location ({nigeriaTime(i.location.at)})
            </a>
          )}
          {i.contacts.map((c) => (
            <p key={c.id}>Contact: {c.name}, {c.phone}</p>
          ))}
          <button className="btn-quiet mt-2" onClick={() => close(i)}>Close with a note</button>
        </article>
      ))}
    </section>
  );
}

function Disputes() {
  const [disputes, setDisputes] = useState<Dispute[]>([]);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    api.admin.disputes().then(setDisputes, (e: Error) => setError(e.message));
  }, []);
  useEffect(load, [load]);
  const settle = (d: Dispute, refund: boolean) => {
    if (confirm(refund ? `Refund ₦${d.fee} to ${d.passenger}?` : 'Close with no refund?')) {
      api.admin.resolveDispute(d.bookingId, refund).then(load, (e: Error) => setError(e.message));
    }
  };
  const time = (iso: string | null) => (iso ? nigeriaTime(iso) : 'never');
  if (!disputes.length && !error) return null;
  return (
    <section className="mb-6 rounded-xl border border-sun bg-panel p-4 text-sm">
      <h2 className="text-base font-semibold">Passenger complaints ({disputes.length})</h2>
      {error && <p role="alert" className="text-danger">{error}</p>}
      {disputes.map((d) => (
        <article key={d.bookingId} className="mt-3 border-t border-line pt-3">
          <p className="font-semibold">{d.passenger}, {d.passengerPhone}</p>
          <p>Driver: {d.driver}, {d.driverPhone}</p>
          <p>{d.journey}, due {nigeriaTime(d.boardsAt)}</p>
          <p>Driver arrived: {time(d.driverArrivedAt)} · Passenger checked in: {time(d.checkedInAt)} · Marked absent: {time(d.markedAbsentAt)}</p>
          {d.checkInPlace && (
            <a className="text-sun underline" href={`https://www.google.com/maps?q=${encodeURIComponent(d.checkInPlace)}`} target="_blank" rel="noreferrer">Where they checked in</a>
          )}
          <p className="my-2">“{d.note}”</p>
          <button className="btn mr-2" onClick={() => settle(d, true)}>Refund the fee</button>
          <button className="btn-quiet" onClick={() => settle(d, false)}>No refund</button>
        </article>
      ))}
    </section>
  );
}

function Rules() {
  const [rules, setRules] = useState<Settings>();
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    api.admin.settings().then(setRules, () => {});
  }, []);
  if (!rules) return null;
  return (
    <details className="mb-6 rounded-2xl border border-line bg-panel p-4">
      <summary className="cursor-pointer font-semibold">Fare and booking rules</summary>
      <div className="mt-4">
        <Form
          submit="Save rules"
          action={async (d) => {
            setSaved(false);
            await api.admin.saveSettings(Object.fromEntries(ruleFields.map((f) => [f.key, Number(d[f.key])])) as Settings);
            setSaved(true);
          }}
        >
          {ruleFields.map((f) => (
            <Field key={f.key} label={f.label} name={f.key} type="number" min={f.min} max={f.max} defaultValue={rules[f.key]} />
          ))}
        </Form>
        {saved && <p role="status" className="mt-2 text-sm">Saved. It applies to new trips and bookings only.</p>}
      </div>
    </details>
  );
}

export function Admin() {
  const [routes, setRoutes] = useState<AdminRoute[]>();
  const [error, setError] = useState('');
  const [created, setCreated] = useState(0);

  const load = useCallback(async () => {
    try {
      setRoutes(await api.admin.routes());
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load routes');
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  return (
    <main className="mx-auto max-w-xl px-4 py-8">
      <Link className="text-sm text-sun underline" to="/">← Home</Link>
      <h1 className="my-4 font-display text-3xl font-medium">Routes and fares</h1>
      <p className="mb-6 text-sm">A route runs one way. Add the return journey as a separate route.</p>
      {error && <p role="alert" className="mb-4 text-sm text-danger">{error}</p>}

      <Alerts />
      <Disputes />
      <Rules />

      {routes?.map((route) => (
        <details key={route.id} className="mb-3 rounded-2xl border border-line bg-panel p-4">
          <summary className="cursor-pointer font-semibold">
            {route.name}
            <span className="ml-2 text-sm font-normal text-muted">
              {route.stops.length} stops{route.active ? '' : ', inactive'}
            </span>
          </summary>
          <h2 className="mt-4 mb-2 font-semibold">Stops</h2>
          <Form
            submit="Save route"
            action={async (d) => {
              await api.admin.updateRoute(route.id, { name: d.name!, stops: lines(d.stops!), active: d.active === 'on' });
              await load();
            }}
          >
            <RouteFields route={route} />
          </Form>
          <h2 className="mt-6 mb-2 font-semibold">Suggested fares</h2>
          <Fares key={route.stops.map((s) => s.locationId).join()} route={route} onSaved={load} />
        </details>
      ))}
      {routes?.length === 0 && <p className="mb-4 text-sm">No routes yet.</p>}

      <h2 className="mt-8 mb-3 text-lg font-semibold">Add a route</h2>
      <Form
        key={created}
        submit="Add route"
        action={async (d) => {
          await api.admin.createRoute({ name: d.name!, stops: lines(d.stops!), active: d.active === 'on' });
          await load();
          setCreated((n) => n + 1);
        }}
      >
        <RouteFields />
      </Form>
    </main>
  );
}
