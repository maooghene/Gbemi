import {
  documentLabels,
  nigeriaTime,
  vehicleDocumentTypes,
  type FleetTrip,
  type FleetVehicleView,
  type FleetView,
  type FleetInvitation,
  type VehicleDocumentType,
} from '@gbemi/validation';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { Field, Form } from '../ui';

type State = { fleet: FleetView | null; invitations: FleetInvitation[] };
type Act = (task: () => Promise<State>) => void;

const toBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(new Error('Could not read that file'));
    reader.readAsDataURL(file);
  });

const vehicleStatus = {
  DRAFT: 'Add both documents',
  PENDING: 'Waiting for approval',
  CHANGES_REQUESTED: 'Changes needed',
  APPROVED: 'Approved',
  REJECTED: 'Not approved',
};

function Upload({ car, type, onSaved }: { car: FleetVehicleView; type: VehicleDocumentType; onSaved: (s: State) => void }) {
  const [file, setFile] = useState<File>();
  const doc = car.documents.find((d) => d.type === type);
  return (
    <details className="mt-2">
      <summary className="cursor-pointer">
        {documentLabels[type]}: {doc ? `${doc.expired ? 'expired' : 'valid until'} ${doc.expiresOn}` : 'not uploaded'}
      </summary>
      <Form
        submit="Upload"
        action={async (d) => {
          if (!file) throw new Error('Choose a picture');
          onSaved(await api.fleet.upload(car.id, type, { mimeType: file.type as 'image/png', base64: await toBase64(file), expiresOn: d.expiresOn! }));
        }}
      >
        <Field label="Picture (JPG or PNG)" type="file" accept="image/jpeg,image/png" onChange={(e) => setFile(e.target.files?.[0])} />
        <Field label="Expiry date" name="expiresOn" type="date" />
      </Form>
    </details>
  );
}

function Running({ fleet, set, act }: { fleet: FleetView; set: (s: State) => void; act: Act }) {
  const [trips, setTrips] = useState<FleetTrip[]>([]);
  const [payTo, setPayTo] = useState(fleet.payment.payTo);
  useEffect(() => {
    api.fleet.trips().then(setTrips, () => {});
  }, [fleet]);
  const box = 'mb-3 rounded-2xl border border-line bg-panel p-4 text-sm';
  const title = 'mt-8 mb-3 text-lg font-bold';
  return (
    <>
      <h2 className={title}>Where passengers pay the balance</h2>
      <Form
        submit="Save"
        action={async (d) =>
          set(await api.fleet.setPayment({ payTo, bankName: d.bankName, accountName: d.accountName, accountNumber: d.accountNumber }))
        }
      >
        <label className="mb-3 block text-sm font-medium">
          Pay to
          <select className="input" value={payTo} onChange={(e) => setPayTo(e.target.value as 'DRIVER' | 'FLEET')}>
            <option value="DRIVER">The driver</option>
            <option value="FLEET">The fleet’s account</option>
          </select>
        </label>
        {payTo === 'FLEET' && (
          <>
            <Field label="Bank" name="bankName" defaultValue={fleet.payment.bankName} />
            <Field label="Account name" name="accountName" defaultValue={fleet.payment.accountName} />
            <Field label="Account number" name="accountNumber" inputMode="numeric" maxLength={10} defaultValue={fleet.payment.accountNumber} />
          </>
        )}
      </Form>

      <h2 className={title}>Vehicles</h2>
      {fleet.vehicles.map((car) => (
        <article key={car.id} className={box}>
          <p className="font-bold">{car.plate}: {car.colour} {car.vehicleMake} {car.vehicleModel}, {car.seats} seats</p>
          <p className="text-sun">{vehicleStatus[car.status]}. {car.reviewNote}</p>
          {vehicleDocumentTypes.map((type) => (
            <Upload key={type} car={car} type={type} onSaved={set} />
          ))}
          <label className="mt-3 block font-medium">
            Driver
            <select className="input" value={car.driverId ?? ''} onChange={(e) => act(() => api.fleet.assign(car.id, e.target.value || null))}>
              <option value="">No driver</option>
              {fleet.members.filter((m) => m.userId).map((m) => (
                <option key={m.id} value={m.userId!}>{m.name}{m.approvedDriver ? '' : ' (not yet approved to drive)'}</option>
              ))}
            </select>
          </label>
        </article>
      ))}
      <details className={box}>
        <summary className="cursor-pointer font-bold">Add a vehicle</summary>
        <Form
          key={fleet.vehicles.length}
          submit="Add vehicle"
          action={async (d) =>
            set(await api.fleet.addVehicle({ plate: d.plate!, vehicleMake: d.vehicleMake!, vehicleModel: d.vehicleModel!, colour: d.colour!, seats: Number(d.seats) }))
          }
        >
          <Field label="Plate number" name="plate" />
          <Field label="Vehicle make" name="vehicleMake" />
          <Field label="Vehicle model" name="vehicleModel" />
          <Field label="Colour" name="colour" />
          <Field label="Passenger seats" name="seats" type="number" min={1} max={30} />
        </Form>
      </details>

      <h2 className={title}>People</h2>
      {fleet.members.map((m) => (
        <p key={m.id} className="mb-2 flex justify-between gap-3 text-sm">
          <span>{m.name ?? `Invited: ${m.contact}`} · {m.kind.toLowerCase()}{m.userId && m.approvedDriver ? ' · approved driver' : ''}</span>
          {m.kind !== 'OWNER' && (
            <button className="text-danger underline" onClick={() => confirm('Remove this person?') && act(() => api.fleet.remove(m.id))}>Remove</button>
          )}
        </p>
      ))}
      <Form
        key={fleet.members.length}
        submit="Invite"
        action={async (d) => set(await api.fleet.invite(d.contact!, d.kind as 'DRIVER'))}
      >
        <Field label="Their email or phone" name="contact" />
        <label className="mb-3 block text-sm font-medium">
          Role
          <select className="input" name="kind">
            <option value="DRIVER">Driver</option>
            {fleet.myKind === 'OWNER' && <option value="MANAGER">Manager</option>}
          </select>
        </label>
      </Form>

      <h2 className={title}>Trips</h2>
      {trips.length === 0 && <p className="text-sm">No trips yet.</p>}
      {trips.map((t) => (
        <article key={t.id} className={box}>
          <p className="font-bold">{t.journey} · {nigeriaTime(t.departsAt)}</p>
          <p>{t.driverName} · {t.plate} · {t.status.toLowerCase()}</p>
          <p className="text-sun">Balances expected ₦{t.expected.toLocaleString('en')} · from boarded passengers ₦{t.boarded.toLocaleString('en')}</p>
          {t.passengers.map((p, i) => (
            <p key={i}>{p.name}, {p.seats} seat(s), ₦{p.balance.toLocaleString('en')}, {p.status.toLowerCase().replace('_', ' ')}</p>
          ))}
        </article>
      ))}
    </>
  );
}

export function Fleet() {
  const [state, setState] = useState<State>();
  const [error, setError] = useState('');
  const act: Act = useCallback((task) => {
    setError('');
    task().then(setState, (e: Error) => setError(e.message));
  }, []);
  useEffect(() => act(api.fleet.get), [act]);
  const fleet = state?.fleet;

  return (
    <main className="mx-auto max-w-xl px-4 py-8">
      <Link className="text-sm text-sun underline" to="/">← Home</Link>
      <h1 className="my-4 font-display text-3xl font-medium">{fleet?.name ?? 'Fleet'}</h1>
      {error && <p role="alert" className="mb-4 text-sm text-danger">{error}</p>}
      {!state && !error && <p>Loading…</p>}
      {state && !fleet && (
        <>
          {state.invitations.map((i) => (
            <div key={i.id} className="mb-4 rounded-2xl border border-sun p-4">
              <p className="mb-3">{i.fleetName} invited you as a {i.kind.toLowerCase()}.</p>
              <button className="btn mr-2" onClick={() => act(() => api.fleet.answer(i.id, true))}>Accept</button>
              <button className="btn-quiet" onClick={() => act(() => api.fleet.answer(i.id, false))}>Decline</button>
            </div>
          ))}
          <p className="mb-3 text-sm">Run several vehicles? Register your fleet.</p>
          <Form submit="Register fleet" action={async (d) => setState(await api.fleet.create(d.name!))}>
            <Field label="Fleet name" name="name" />
          </Form>
        </>
      )}
      {fleet && fleet.myKind !== 'DRIVER' && <Running fleet={fleet} set={setState} act={act} />}
      {fleet && fleet.myKind === 'DRIVER' && (
        <>
          <p className="mb-3">
            {fleet.vehicles[0]
              ? `Your vehicle: ${fleet.vehicles[0].plate}, ${fleet.vehicles[0].colour} ${fleet.vehicles[0].vehicleMake}. ${vehicleStatus[fleet.vehicles[0].status]}.`
              : 'No vehicle is assigned to you yet.'}
          </p>
          <p className="mb-4 text-sm">To drive, add your licence under <Link className="text-sun underline" to="/drive">Drive with Gbèmí</Link>.</p>
          <button className="btn-quiet" onClick={() => confirm('Leave this fleet?') && act(api.fleet.leave)}>Leave fleet</button>
        </>
      )}
    </main>
  );
}
