import type { PublicUser } from '@gbemi/validation';
import { isRunningInExpoGo } from 'expo';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { api } from './api';
import { colors, Text } from './theme';
import { Field, Submit } from './ui';

// Google's sign-in is native code that Expo Go does not contain, so it is only loaded in our own build.
const library = () => require('react-native-nitro-google-signin') as typeof import('react-native-nitro-google-signin');

export function GoogleButton({ onUser }: { onUser: (user: PublicUser) => void }) {
  const [clientId, setClientId] = useState<string | null>(null);
  const [newcomer, setNewcomer] = useState<{ token: string; name: string }>();
  const [phone, setPhone] = useState('');

  useEffect(() => {
    if (isRunningInExpoGo()) return;
    api.googleClientId().then(setClientId, () => {});
  }, []);
  if (!clientId) return null;

  async function signIn() {
    const { GoogleOneTapSignIn, isSuccessResponse } = library();
    GoogleOneTapSignIn.configure({ webClientId: clientId! });
    await GoogleOneTapSignIn.checkPlayServices();
    const response = await GoogleOneTapSignIn.presentExplicitSignIn();
    if (!isSuccessResponse(response)) return; // closed without choosing
    const token = response.data.idToken;
    if (!token) throw new Error('Google did not confirm who you are. Try again');
    const result = await api.google(token);
    if (result.needsPhone) setNewcomer({ token, name: result.fullName });
    else onUser(result.user);
  }

  return (
    <View style={{ marginTop: 12 }}>
      <Submit title="Continue with Google" action={signIn} />
      {newcomer ? (
        <View style={{ marginTop: 16, borderWidth: 1, borderColor: colors.sun, borderRadius: 18, padding: 16 }}>
          <Text style={{ marginBottom: 12 }}>Welcome, {newcomer.name}. Add your phone number to finish.</Text>
          <Field label="Phone" value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
          <Submit
            title="Finish sign-up"
            action={async () => {
              const result = await api.google(newcomer.token, phone);
              if (!result.needsPhone) onUser(result.user);
            }}
          />
        </View>
      ) : null}
    </View>
  );
}
