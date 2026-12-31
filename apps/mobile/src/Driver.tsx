import { documentLabels, documentTypes, MAX_DOCUMENT_BYTES, type DocumentType, type DriverApplication } from '@gbemi/validation';
import * as ImagePicker from 'expo-image-picker';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { api } from './api';
import { colors, Text } from './theme';
import { Field, Screen, Submit, TextButton } from './ui';
import { useBack } from './useBack';

const statusText = {
  DRAFT: 'Not sent yet. Save your details, add all three documents, then send.',
  PENDING: 'Waiting for review. You will see the result here.',
  CHANGES_REQUESTED: 'Changes needed.',
  APPROVED: 'Approved. Editing anything sends you back for review.',
  REJECTED: 'Not approved.',
};
type OnSaved = (app: DriverApplication | null) => void;

function Details({ app, fleet, onSaved }: { app: DriverApplication | null; fleet: string | null; onSaved: OnSaved }) {
  const [form, setForm] = useState({
    nin: '',
    plate: app?.plate ?? '',
    vehicleMake: app?.vehicleMake ?? '',
    vehicleModel: app?.vehicleModel ?? '',
    colour: app?.colour ?? '',
    seats: app?.seats ? String(app.seats) : '',
  });
  const set = (key: keyof typeof form) => (value: string) => setForm((f) => ({ ...f, [key]: value }));

  return (
    <View>
      <Text style={{ marginBottom: 12 }}>The identity check is simulated for now. Do not enter a real NIN.</Text>
      <Field label={app?.identityChecked ? 'NIN (already checked, leave empty)' : 'NIN (11 digits)'} value={form.nin} onChangeText={set('nin')} keyboardType="number-pad" maxLength={11} />
      {fleet ? <Text style={{ marginBottom: 12, color: colors.sun }}>You are in {fleet}. Leave the vehicle boxes empty if you only drive its vehicles.</Text> : null}
      <Field label="Plate number" value={form.plate} onChangeText={set('plate')} autoCapitalize="characters" />
      <Field label="Vehicle make" value={form.vehicleMake} onChangeText={set('vehicleMake')} autoCapitalize="words" />
      <Field label="Vehicle model" value={form.vehicleModel} onChangeText={set('vehicleModel')} autoCapitalize="words" />
      <Field label="Colour" value={form.colour} onChangeText={set('colour')} />
      <Field label="Passenger seats" value={form.seats} onChangeText={set('seats')} keyboardType="number-pad" />
      <Submit title="Save details" action={async () => onSaved(await api.driver.save({ ...form, seats: Number(form.seats) }))} />
    </View>
  );
}

function Upload({ type, app, onSaved }: { type: DocumentType; app: DriverApplication; onSaved: OnSaved }) {
  const [expiresOn, setExpiresOn] = useState('');
  const doc = app.documents.find((d) => d.type === type);

  return (
    <View style={{ marginTop: 24 }}>
      <Text style={{ fontWeight: '600', fontSize: 16 }}>{documentLabels[type]}</Text>
      <Text style={{ marginBottom: 8 }}>{doc ? `Uploaded, ${doc.expired ? 'expired on' : 'valid until'} ${doc.expiresOn}` : 'Not uploaded'}</Text>
      {app.status !== 'PENDING' && (
        <View>
          <Field label="Expiry date (YYYY-MM-DD)" value={expiresOn} onChangeText={setExpiresOn} keyboardType="numbers-and-punctuation" maxLength={10} />
          <Submit
            title={doc ? 'Choose a new picture' : 'Choose picture'}
            action={async () => {
              if (!/^\d{4}-\d{2}-\d{2}$/.test(expiresOn)) throw new Error('Enter the expiry date first, like 2027-05-31');
              const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], base64: true, quality: 0.7 });
              const asset = picked.assets?.[0];
              if (picked.canceled || !asset?.base64) return;
              if (asset.base64.length * 0.75 > MAX_DOCUMENT_BYTES) throw new Error('That picture is larger than 5 MB');
              // The picker re-encodes to JPEG when quality is below 1, except for PNG files.
              const mimeType = asset.base64.startsWith('iVBOR') ? 'image/png' : 'image/jpeg';
              onSaved(await api.driver.upload(type, { mimeType, base64: asset.base64, expiresOn }));
              setExpiresOn('');
            }}
          />
        </View>
      )}
    </View>
  );
}

export function Driver({ onBack }: { onBack: () => void }) {
  const [app, setApp] = useState<DriverApplication | null>();
  const [error, setError] = useState('');
  const [fleet, setFleet] = useState<string | null>(null);
  useBack(onBack);
  const load = useCallback(() => {
    setError('');
    api.driver.fleetName().then(setFleet, () => {});
    api.driver.get().then(setApp, (e: Error) => setError(e.message));
  }, []);
  useEffect(load, [load]);

  return (
    <Screen title="Drive with Gbèmí">
      {error ? (
        <View>
          <Text style={{ color: colors.danger }}>{error}</Text>
          <TextButton title="Try again" onPress={load} />
        </View>
      ) : null}
      {app === undefined ? (
        <Text>Loading…</Text>
      ) : (
        <View>
          {app ? <Text style={{ marginBottom: 16, fontWeight: '600' }}>{statusText[app.status]} {app.reviewNote}</Text> : null}
          {app?.status !== 'PENDING' && <Details app={app} fleet={fleet} onSaved={setApp} />}
          {app && documentTypes.filter((type) => !fleet || app.plate || type === 'LICENCE').map((type) => <Upload key={type} type={type} app={app} onSaved={setApp} />)}
          {app?.status === 'DRAFT' && (
            <View style={{ marginTop: 24 }}>
              <Submit title="Send for review" action={async () => setApp(await api.driver.submit())} />
            </View>
          )}
        </View>
      )}
      <TextButton title="Check again" onPress={load} />
      <TextButton title="Back to home" onPress={onBack} />
    </Screen>
  );
}
