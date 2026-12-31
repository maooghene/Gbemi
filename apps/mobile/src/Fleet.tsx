import {
  documentLabels,
  MAX_DOCUMENT_BYTES,
  nigeriaTime,
  vehicleDocumentTypes,
  type FleetInvitation,
  type FleetTrip,
  type FleetVehicleView,
  type FleetView,
  type VehicleDocumentType,
} from '@gbemi/validation';
import * as ImagePicker from 'expo-image-picker';
import { useCallback, useEffect, useState } from 'react';
import { Alert, View } from 'react-native';
import { api } from './api';
import { colors, Text } from './theme';
import { Card, Field, Screen, Submit, TextButton } from './ui';
import { useBack } from './useBack';

type State = { fleet: FleetView | null; invitations: FleetInvitation[] };
type Set = (s: State) => void;

const vehicleStatus = {
  DRAFT: 'Add both documents',
  PENDING: 'Waiting for approval',
  CHANGES_REQUESTED: 'Changes needed',
  APPROVED: 'Approved',
  REJECTED: 'Not approved',
};
const heading = { fontWeight: '700', fontSize: 18, marginTop: 28, marginBottom: 8 } as const;
const confirm = (question: string, yes: () => void) =>
  Alert.alert(question, undefined, [
    { text: 'No', style: 'cancel' },
    { text: 'Yes', onPress: yes },
  ]);

function Upload({ car, type, set }: { car: FleetVehicleView; type: VehicleDocumentType; set: Set }) {
  const [expiresOn, setExpiresOn] = useState('');
  const [open, setOpen] = useState(false);
  const doc = car.documents.find((d) => d.type === type);
  return (
    <View>
      <TextButton
        title={`${documentLabels[type]}: ${doc ? `${doc.expired ? 'expired' : 'valid until'} ${doc.expiresOn}` : 'add'}`}
        onPress={() => setOpen(!open)}
      />
      {open ? (
        <View style={{ marginTop: 8 }}>
          <Field label="Expiry date (YYYY-MM-DD)" value={expiresOn} onChangeText={setExpiresOn} keyboardType="numbers-and-punctuation" maxLength={10} />
          <Submit
            title="Choose picture"
            action={async () => {
              if (!/^\d{4}-\d{2}-\d{2}$/.test(expiresOn)) throw new Error('Enter the expiry date first, like 2027-05-31');
              const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], base64: true, quality: 0.7 });
              const asset = picked.assets?.[0];
              if (picked.canceled || !asset?.base64) return;
              if (asset.base64.length * 0.75 > MAX_DOCUMENT_BYTES) throw new Error('That picture is larger than 5 MB');
              const mimeType = asset.base64.startsWith('iVBOR') ? 'image/png' : 'image/jpeg';
              set(await api.fleet.upload(car.id, type, { mimeType, base64: asset.base64, expiresOn }));
              setOpen(false);
            }}
          />
        </View>
      ) : null}
    </View>
  );
}

function Running({ fleet, set, act }: { fleet: FleetView; set: Set; act: (task: () => Promise<State>) => void }) {
  const [trips, setTrips] = useState<FleetTrip[]>([]);
  const [pay, setPay] = useState(fleet.payment);
  const [car, setCar] = useState({ plate: '', vehicleMake: '', vehicleModel: '', colour: '', seats: '' });
  const [adding, setAdding] = useState(false);
  const [choosing, setChoosing] = useState<string>();
  const [contact, setContact] = useState('');
  useEffect(() => {
    api.fleet.trips().then(setTrips, () => {});
  }, [fleet]);
  const invite = (kind: 'DRIVER' | 'MANAGER') => async () => {
    set(await api.fleet.invite(contact, kind));
    setContact('');
  };

  return (
    <View>
      <Text style={heading}>Where passengers pay the balance</Text>
      <Text style={{ marginBottom: 4 }}>Now choosing: {pay.payTo === 'FLEET' ? 'the fleet’s account' : 'the driver'}</Text>
      <TextButton
        title={pay.payTo === 'FLEET' ? 'Switch to: pay the driver' : 'Switch to: pay the fleet’s account'}
        onPress={() => setPay({ ...pay, payTo: pay.payTo === 'FLEET' ? 'DRIVER' : 'FLEET' })}
      />
      {pay.payTo === 'FLEET' ? (
        <View style={{ marginTop: 12 }}>
          <Field label="Bank" value={pay.bankName} onChangeText={(bankName) => setPay({ ...pay, bankName })} autoCapitalize="words" />
          <Field label="Account name" value={pay.accountName} onChangeText={(accountName) => setPay({ ...pay, accountName })} autoCapitalize="words" />
          <Field label="Account number" value={pay.accountNumber} onChangeText={(accountNumber) => setPay({ ...pay, accountNumber })} keyboardType="number-pad" maxLength={10} />
        </View>
      ) : null}
      <View style={{ marginTop: 12 }}>
        <Submit title="Save" action={async () => set(await api.fleet.setPayment(pay))} />
      </View>

      <Text style={heading}>Vehicles</Text>
      {fleet.vehicles.map((v) => (
        <Card key={v.id}>
          <Text style={{ fontWeight: '700' }}>{v.plate}: {v.colour} {v.vehicleMake} {v.vehicleModel}, {v.seats} seats</Text>
          <Text style={{ color: colors.sun }}>{vehicleStatus[v.status]}. {v.reviewNote}</Text>
          {vehicleDocumentTypes.map((type) => (
            <Upload key={type} car={v} type={type} set={set} />
          ))}
          <TextButton title={`Driver: ${v.driverName ?? 'none'} (change)`} onPress={() => setChoosing(choosing === v.id ? undefined : v.id)} />
          {choosing === v.id ? (
            <View>
              {fleet.members.filter((m) => m.userId).map((m) => (
                <TextButton
                  key={m.id}
                  title={`${m.name}${m.approvedDriver ? '' : ' (not yet approved)'}`}
                  onPress={() => { setChoosing(undefined); act(() => api.fleet.assign(v.id, m.userId)); }}
                />
              ))}
              <TextButton title="No driver" onPress={() => { setChoosing(undefined); act(() => api.fleet.assign(v.id, null)); }} />
            </View>
          ) : null}
        </Card>
      ))}
      <TextButton title={adding ? 'Close' : 'Add a vehicle'} onPress={() => setAdding(!adding)} />
      {adding ? (
        <View style={{ marginTop: 12 }}>
          <Field label="Plate number" value={car.plate} onChangeText={(plate) => setCar({ ...car, plate })} autoCapitalize="characters" />
          <Field label="Vehicle make" value={car.vehicleMake} onChangeText={(vehicleMake) => setCar({ ...car, vehicleMake })} autoCapitalize="words" />
          <Field label="Vehicle model" value={car.vehicleModel} onChangeText={(vehicleModel) => setCar({ ...car, vehicleModel })} autoCapitalize="words" />
          <Field label="Colour" value={car.colour} onChangeText={(colour) => setCar({ ...car, colour })} />
          <Field label="Passenger seats" value={car.seats} onChangeText={(seats) => setCar({ ...car, seats })} keyboardType="number-pad" />
          <Submit
            title="Add vehicle"
            action={async () => {
              set(await api.fleet.addVehicle({ ...car, seats: Number(car.seats) }));
              setCar({ plate: '', vehicleMake: '', vehicleModel: '', colour: '', seats: '' });
              setAdding(false);
            }}
          />
        </View>
      ) : null}

      <Text style={heading}>People</Text>
      {fleet.members.map((m) => (
        <Card key={m.id}>
          <Text>{m.name ?? `Invited: ${m.contact}`} · {m.kind.toLowerCase()}{m.userId && m.approvedDriver ? ' · approved driver' : ''}</Text>
          {m.kind !== 'OWNER' ? <TextButton title="Remove" onPress={() => confirm('Remove this person?', () => act(() => api.fleet.remove(m.id)))} /> : null}
        </Card>
      ))}
      <Field label="Their email or phone" value={contact} onChangeText={setContact} />
      <Submit title="Invite as driver" action={invite('DRIVER')} />
      {fleet.myKind === 'OWNER' ? (
        <View style={{ marginTop: 12 }}>
          <Submit title="Invite as manager" action={invite('MANAGER')} />
        </View>
      ) : null}

      <Text style={heading}>Trips</Text>
      {trips.length === 0 ? <Text>No trips yet.</Text> : null}
      {trips.map((t) => (
        <Card key={t.id}>
          <Text style={{ fontWeight: '700' }}>{t.journey} · {nigeriaTime(t.departsAt)}</Text>
          <Text>{t.driverName} · {t.plate} · {t.status.toLowerCase()}</Text>
          <Text style={{ color: colors.sun }}>Balances expected ₦{t.expected.toLocaleString('en')} · from boarded ₦{t.boarded.toLocaleString('en')}</Text>
          {t.passengers.map((p, i) => (
            <Text key={i}>{p.name}, {p.seats} seat(s), ₦{p.balance.toLocaleString('en')}, {p.status.toLowerCase().replace('_', ' ')}</Text>
          ))}
        </Card>
      ))}
    </View>
  );
}

export function Fleet({ onBack }: { onBack: () => void }) {
  const [state, setState] = useState<State>();
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  useBack(onBack);
  const act = useCallback((task: () => Promise<State>) => {
    setError('');
    task().then(setState, (e: Error) => setError(e.message));
  }, []);
  useEffect(() => act(api.fleet.get), [act]);
  const fleet = state?.fleet;
  const car = fleet?.vehicles[0];

  return (
    <Screen title={fleet?.name ?? 'Fleet'}>
      {error ? <Text style={{ color: colors.danger, marginBottom: 12 }}>{error}</Text> : null}
      {!state && !error ? <Text>Loading…</Text> : null}
      {state && !fleet ? (
        <View>
          {state.invitations.map((i) => (
            <Card key={i.id}>
              <Text>{i.fleetName} invited you as a {i.kind.toLowerCase()}.</Text>
              <TextButton title="Accept" onPress={() => act(() => api.fleet.answer(i.id, true))} />
              <TextButton title="Decline" onPress={() => act(() => api.fleet.answer(i.id, false))} />
            </Card>
          ))}
          <Text style={{ marginBottom: 12 }}>Run several vehicles? Register your fleet.</Text>
          <Field label="Fleet name" value={name} onChangeText={setName} autoCapitalize="words" />
          <Submit title="Register fleet" action={async () => setState(await api.fleet.create(name))} />
        </View>
      ) : null}
      {fleet && fleet.myKind !== 'DRIVER' ? <Running fleet={fleet} set={setState} act={act} /> : null}
      {fleet && fleet.myKind === 'DRIVER' ? (
        <View>
          <Text style={{ marginBottom: 8 }}>
            {car ? `Your vehicle: ${car.plate}, ${car.colour} ${car.vehicleMake}. ${vehicleStatus[car.status]}.` : 'No vehicle is assigned to you yet.'}
          </Text>
          <Text>To drive, add your licence under “Drive with Gbèmí”.</Text>
          <TextButton title="Leave fleet" onPress={() => confirm('Leave this fleet?', () => act(api.fleet.leave))} />
        </View>
      ) : null}
      <TextButton title="Refresh" onPress={() => act(api.fleet.get)} />
      <TextButton title="Back to home" onPress={onBack} />
    </Screen>
  );
}
