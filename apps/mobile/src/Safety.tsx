import type { Contact, PanicAlert } from '@gbemi/validation';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Linking, Pressable, Share, View } from 'react-native';
import { api, webUrl } from './api';
import { whereAmI } from './location';
import { colors, Text } from './theme';
import { Card, Field, Screen, Submit, TextButton } from './ui';
import { useBack } from './useBack';

export function Safety({ onBack }: { onBack: () => void }) {
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [alert, setAlert] = useState<PanicAlert | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [note, setNote] = useState('');
  const [reported, setReported] = useState(false);
  useBack(onBack);
  const fail = useCallback((e: unknown) => setError(e instanceof Error ? e.message : 'Something went wrong'), []);

  useEffect(() => {
    api.safety.contacts().then(setContacts, fail);
    api.safety.current().then(setAlert, fail);
  }, [fail]);

  // Keep the shared page up to date while this screen is open.
  useEffect(() => {
    if (!alert) return;
    const timer = setInterval(async () => {
      const at = await whereAmI();
      if (at.latitude !== undefined) await api.safety.locate(alert.id, at).catch(() => {});
    }, 30_000);
    return () => clearInterval(timer);
  }, [alert]);

  async function send() {
    setBusy(true);
    setError('');
    try {
      // Send at once, then add the location when the phone finds it.
      const sent = await api.safety.panic({});
      setAlert(sent);
      const at = await whereAmI();
      if (at.latitude !== undefined) await api.safety.locate(sent.id, at);
    } catch (e) {
      fail(e);
    }
    setBusy(false);
  }
  const panic = () =>
    Alert.alert('Send an emergency alert?', undefined, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Send alert', style: 'destructive', onPress: () => void send() },
    ]);

  return (
    <Screen title="Safety">
      <TextButton title="Call 112" onPress={() => void Linking.openURL('tel:112')} />
      <Pressable
        accessibilityRole="button"
        disabled={busy}
        onPress={panic}
        style={{ marginTop: 12, backgroundColor: colors.danger, borderRadius: 24, paddingVertical: 32, alignItems: 'center', opacity: busy ? 0.6 : 1 }}
      >
        <Text style={{ color: colors.night, fontSize: 24, lineHeight: 30, fontWeight: '700' }}>SOS: send alert</Text>
      </Pressable>
      <Text style={{ color: colors.muted, marginTop: 8 }}>This alerts people. It cannot send help by itself. In danger, call 112.</Text>
      {error ? <Text style={{ color: colors.danger, marginTop: 12 }}>{error}. Call 112.</Text> : null}

      {alert ? (
        <View style={{ marginTop: 16, borderWidth: 2, borderColor: colors.danger, borderRadius: 18, padding: 16, gap: 8 }}>
          <Text style={{ fontWeight: '700' }}>Your alert is recorded for the Gbèmí team.</Text>
          {alert.smsSent ? (
            <Text>Your contacts have been sent a text.</Text>
          ) : (
            <Text style={{ color: colors.danger, fontWeight: '700' }}>
              {alert.contacts ? 'No text has been sent to your contacts. Call them yourself.' : 'You have no emergency contacts, so no one else was told.'}
            </Text>
          )}
          <TextButton title="Send my location link" onPress={() => void Share.share({ message: `I need help. ${webUrl}${alert.path}` })} />
          <Text>Keep this screen open so your location stays up to date.</Text>
          <Submit
            title="I am safe now"
            action={async () => {
              await api.safety.safe(alert.id);
              setAlert(null);
            }}
          />
        </View>
      ) : null}

      <Text style={{ fontWeight: '700', fontSize: 18, marginTop: 28, marginBottom: 8 }}>Emergency contacts</Text>
      {contacts.map((c) => (
        <Card key={c.id}>
          <Text>{c.name}, {c.phone}</Text>
          <TextButton title="Call" onPress={() => void Linking.openURL(`tel:${c.phone}`)} />
          <TextButton title="Remove" onPress={() => void api.safety.removeContact(c.id).then(setContacts, fail)} />
        </Card>
      ))}
      {contacts.length < 3 ? (
        <View>
          <Field label="Name" value={name} onChangeText={setName} autoCapitalize="words" />
          <Field label="Phone" value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
          <Submit
            title="Add contact"
            action={async () => {
              setContacts(await api.safety.addContact({ name, phone }));
              setName('');
              setPhone('');
            }}
          />
        </View>
      ) : null}

      <Text style={{ fontWeight: '700', fontSize: 18, marginTop: 28, marginBottom: 8 }}>Report a problem</Text>
      <Field label="For things that can wait" value={note} onChangeText={(v) => { setReported(false); setNote(v); }} autoCapitalize="sentences" multiline />
      <Submit
        title="Send report"
        action={async () => {
          await api.safety.report(note);
          setNote('');
          setReported(true);
        }}
      />
      {reported ? <Text>Report sent to the Gbèmí team.</Text> : null}
      <TextButton title="Back to home" onPress={onBack} />
    </Screen>
  );
}
