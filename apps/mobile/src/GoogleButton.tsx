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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (isRunningInExpoGo()) return;
    api.googleClientId().then(setClientId, () => {});
  }, []);
  if (!clientId) return null;

  const { GoogleSignInButton } = library();

  async function press() {
    setBusy(true);
    setError('');
    try {
      await signIn();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not sign in with Google');
    } finally {
      setBusy(false);
    }
  }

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
    <View style={{ marginBottom: 20 }}>
      {/* Google's own button, so its icon and wording are the official ones. */}
      <GoogleSignInButton
        signInBehavior="none"
        onPress={press}
        loading={busy}
        disabled={busy}
        size="wide"
        colorScheme="light"
        accessibilityLabel="Sign in with Google"
        style={{ alignSelf: 'center' }}
      />
      {error ? <Text style={{ color: colors.danger, marginTop: 8 }}>{error}</Text> : null}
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
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 20 }}>
        <View style={{ flex: 1, height: 1, backgroundColor: colors.line }} />
        <Text style={{ color: colors.muted }}>or use email</Text>
        <View style={{ flex: 1, height: 1, backgroundColor: colors.line }} />
      </View>
    </View>
  );
}
