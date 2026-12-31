import { documentLabels, documentTypes, type DocumentType, type ReviewItem, type VehicleDocumentType, type VehicleReviewItem } from '@gbemi/validation';
import { useCallback, useEffect, useState } from 'react';
import { Image, View } from 'react-native';
import { api } from './api';
import { colors, Text } from './theme';
import { Card, Field, Screen, Submit, TextButton } from './ui';
import { useBack } from './useBack';

function Application({ item, onDone }: { item: ReviewItem; onDone: () => void }) {
  const [pictures, setPictures] = useState<Partial<Record<DocumentType, string>>>({});
  const [note, setNote] = useState('');
  const decide = (decision: 'APPROVE' | 'REQUEST_CHANGES' | 'REJECT') => async () => {
    await api.reviews.decide(item.userId, { decision, note });
    onDone();
  };

  return (
    <View style={{ gap: 8 }}>
      <Text>{item.phone} · {item.email}</Text>
      <Text>{item.plate ? `${item.colour} ${item.vehicleMake} ${item.vehicleModel}, ${item.plate}, ${item.seats} seats` : `Drives for ${item.fleetName ?? 'a fleet'}; no vehicle of their own`}</Text>
      <Text>Identity check: {item.identitySimulated ? 'SIMULATED, not real' : 'passed'}</Text>
      {documentTypes.filter((type) => item.documents.some((d) => d.type === type)).map((type) => (
        <View key={type}>
          <Submit
            title={`View ${documentLabels[type]}`}
            action={async () => {
              const file = await api.reviews.document(item.userId, type);
              setPictures((p) => ({ ...p, [type]: `data:${file.mimeType};base64,${file.base64}` }));
            }}
          />
          <Text>Expires {item.documents.find((d) => d.type === type)?.expiresOn}</Text>
          {pictures[type] ? <Image source={{ uri: pictures[type] }} style={{ width: '100%', height: 260 }} resizeMode="contain" /> : null}
        </View>
      ))}
      <Text>Check that it is a commercial vehicle and the details match the papers.</Text>
      <Field label="Note to driver (needed unless approving)" value={note} onChangeText={setNote} autoCapitalize="sentences" multiline />
      <Submit title="Approve" action={decide('APPROVE')} />
      <Submit title="Ask for changes" action={decide('REQUEST_CHANGES')} />
      <Submit title="Reject" action={decide('REJECT')} />
    </View>
  );
}

function Vehicle({ item, onDone }: { item: VehicleReviewItem; onDone: () => void }) {
  const [pictures, setPictures] = useState<Partial<Record<VehicleDocumentType, string>>>({});
  const [note, setNote] = useState('');
  const decide = (decision: 'APPROVE' | 'REQUEST_CHANGES' | 'REJECT') => async () => {
    await api.reviews.decideVehicle(item.id, { decision, note });
    onDone();
  };
  return (
    <Card>
      <Text style={{ fontWeight: '700' }}>Fleet vehicle: {item.plate}</Text>
      <Text>{item.fleetName} · {item.colour} {item.vehicleMake} {item.vehicleModel}, {item.seats} seats</Text>
      {item.documents.map((d) => (
        <View key={d.type}>
          <Submit
            title={`View ${documentLabels[d.type]}`}
            action={async () => {
              const f = await api.reviews.vehicleDocument(item.id, d.type);
              setPictures((p) => ({ ...p, [d.type]: `data:${f.mimeType};base64,${f.base64}` }));
            }}
          />
          <Text>Expires {d.expiresOn}</Text>
          {pictures[d.type] ? <Image source={{ uri: pictures[d.type] }} style={{ width: '100%', height: 260 }} resizeMode="contain" /> : null}
        </View>
      ))}
      <Field label="Note to fleet (needed unless approving)" value={note} onChangeText={setNote} autoCapitalize="sentences" multiline />
      <Submit title="Approve" action={decide('APPROVE')} />
      <Submit title="Ask for changes" action={decide('REQUEST_CHANGES')} />
      <Submit title="Reject" action={decide('REJECT')} />
    </Card>
  );
}

export function Reviews({ onBack }: { onBack: () => void }) {
  const [items, setItems] = useState<ReviewItem[]>();
  const [vehicles, setVehicles] = useState<VehicleReviewItem[]>([]);
  const [open, setOpen] = useState<ReviewItem>();
  const [error, setError] = useState('');
  const load = useCallback(() => {
    setOpen(undefined);
    setError('');
    api.reviews.vehicles().then(setVehicles, (e: Error) => setError(e.message));
    api.reviews.list().then(setItems, (e: Error) => setError(e.message));
  }, []);
  useEffect(load, [load]);
  const back = useCallback(() => (open ? setOpen(undefined) : onBack()), [open, onBack]);
  useBack(back);

  return (
    <Screen key={open?.userId ?? 'list'} title={open?.fullName ?? 'Driver reviews'}>
      {error ? <Text style={{ color: colors.danger }}>{error}</Text> : null}
      {open ? (
        <Application item={open} onDone={load} />
      ) : (
        <View>
          {items?.length === 0 && vehicles.length === 0 ? <Text>Nothing is waiting for review.</Text> : null}
          {items?.map((item) => (
            <TextButton key={item.userId} title={`${item.fullName} (${item.plate})`} onPress={() => setOpen(item)} />
          ))}
          {vehicles.map((v) => (
            <Vehicle key={v.id} item={v} onDone={load} />
          ))}
          <TextButton title="Refresh" onPress={load} />
        </View>
      )}
      <TextButton title={open ? 'Back to list' : 'Back to home'} onPress={back} />
    </Screen>
  );
}
