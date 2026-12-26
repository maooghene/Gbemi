import { documentLabels, documentTypes, type DocumentType, type ReviewItem } from '@gbemi/validation';
import { useCallback, useEffect, useState } from 'react';
import { Image, View } from 'react-native';
import { api } from './api';
import { colors, Text } from './theme';
import { Field, Screen, Submit, TextButton } from './ui';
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
      <Text>{item.colour} {item.vehicleMake} {item.vehicleModel}, {item.plate}, {item.seats} seats</Text>
      <Text>Identity check: {item.identitySimulated ? 'SIMULATED, not real' : 'passed'}</Text>
      {documentTypes.map((type) => (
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

export function Reviews({ onBack }: { onBack: () => void }) {
  const [items, setItems] = useState<ReviewItem[]>();
  const [open, setOpen] = useState<ReviewItem>();
  const [error, setError] = useState('');
  const load = useCallback(() => {
    setOpen(undefined);
    setError('');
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
          {items?.length === 0 ? <Text>Nothing is waiting for review.</Text> : null}
          {items?.map((item) => (
            <TextButton key={item.userId} title={`${item.fullName} (${item.plate})`} onPress={() => setOpen(item)} />
          ))}
          <TextButton title="Refresh" onPress={load} />
        </View>
      )}
      <TextButton title={open ? 'Back to list' : 'Back to home'} onPress={back} />
    </Screen>
  );
}
