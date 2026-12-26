import { ruleFields, type AdminRoute, type Settings } from '@gbemi/validation';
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
          className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-base"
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
      {saved && <p role="status" className="mb-3 text-sm text-emerald-700">Fares saved.</p>}
    </Form>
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
    <details className="mb-6 rounded-lg border border-stone-300 bg-white p-4">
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
      <Link className="text-sm text-emerald-700 underline" to="/">← Home</Link>
      <h1 className="my-4 text-2xl font-bold">Routes and fares</h1>
      <p className="mb-6 text-sm">A route runs one way. Add the return journey as a separate route.</p>
      {error && <p role="alert" className="mb-4 text-sm text-red-700">{error}</p>}

      <Rules />

      {routes?.map((route) => (
        <details key={route.id} className="mb-3 rounded-lg border border-stone-300 bg-white p-4">
          <summary className="cursor-pointer font-semibold">
            {route.name}
            <span className="ml-2 text-sm font-normal text-stone-500">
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
