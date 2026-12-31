import type { Channel, PublicUser } from '@gbemi/validation';
import { Fraunces_600SemiBold } from '@expo-google-fonts/fraunces/600SemiBold';
import { useFonts } from 'expo-font';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { Admin } from './Admin';
import { api } from './api';
import { colors, display, Text } from './theme';
import { Driver } from './Driver';
import { Bookings } from './Bookings';
import { Rides } from './Rides';
import { Fleet } from './Fleet';
import { GoogleButton } from './GoogleButton';
import { Safety } from './Safety';
import { Trips } from './Trips';
import { Reviews } from './Reviews';
import { Card, Field, Screen, Submit, TextButton, Tile } from './ui';
import { RoadMap } from './RoadMap';

type OnUser = (user: PublicUser | null) => void;

function SignIn({ onUser }: { onUser: OnUser }) {
  const [started, setStarted] = useState(false);
  const [creating, setCreating] = useState(false);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');

  if (!started) {
    return (
      <Screen title="Your seat is waiting on the road ahead.">
        <RoadMap />
        <Text style={{ color: colors.muted, marginTop: 12, marginBottom: 24 }}>
          Gbèmí matches travellers with drivers going the same way, between cities.
        </Text>
        <Submit title="Get started" action={async () => { setCreating(true); setStarted(true); }} />
        <TextButton title="I have an account" onPress={() => setStarted(true)} />
      </Screen>
    );
  }

  return (
    <Screen title={creating ? 'Create your account' : 'Sign in'}>
      <GoogleButton onUser={onUser} />
      {creating && <Field label="Full name" value={fullName} onChangeText={setFullName} autoCapitalize="words" />}
      <Field label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" />
      {creating && <Field label="Phone" value={phone} onChangeText={setPhone} keyboardType="phone-pad" />}
      <Field label={creating ? 'Password (10 characters or more)' : 'Password'} value={password} onChangeText={setPassword} secureTextEntry />
      <Submit
        title={creating ? 'Create account' : 'Sign in'}
        action={async () =>
          onUser(creating ? await api.register({ fullName, email, phone, password }) : await api.login({ email, password }))
        }
      />
      <TextButton title={creating ? 'Have an account? Sign in' : 'New here? Create an account'} onPress={() => setCreating(!creating)} />
    </Screen>
  );
}

function Verify({ user, onUser }: { user: PublicUser; onUser: OnUser }) {
  const channel: Channel = user.emailVerified ? 'phone' : 'email';
  const [code, setCode] = useState('');
  const [note, setNote] = useState('');

  async function resend() {
    try {
      await api.resend(channel);
      setNote('A new code is on its way.');
    } catch (e) {
      setNote(e instanceof Error ? e.message : 'Could not send a code');
    }
  }

  return (
    <Screen title={`Verify your ${channel}`}>
      <Field label={`Code for ${channel === 'email' ? user.email : user.phone}`} value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={6} />
      <Submit title="Verify" action={async () => { onUser(await api.verify(channel, code)); setCode(''); setNote(''); }} />
      <TextButton title="Send a new code" onPress={resend} />
      {note ? <Text>{note}</Text> : null}
    </Screen>
  );
}

export default function App() {
  const [user, setUser] = useState<PublicUser | null | undefined>(undefined);
  const [error, setError] = useState('');
  const [page, setPage] = useState<'home' | 'admin' | 'drive' | 'trips' | 'reviews' | 'rides' | 'bookings' | 'safety' | 'fleet'>('home');
  const goHome = useCallback(() => setPage('home'), []);
  // If the font cannot load, the system font is used.
  const [fontsReady, fontError] = useFonts({ [display]: Fraunces_600SemiBold });

  const restore = useCallback(() => {
    setError('');
    api.restore().then(setUser, (e: Error) => setError(e.message));
  }, []);
  useEffect(restore, [restore]);

  let screen;
  if (error) {
    screen = (
      <Screen title="Something went wrong">
        <Text>{error}</Text>
        <TextButton title="Try again" onPress={restore} />
      </Screen>
    );
  } else if (user === undefined) screen = <Screen title="Loading…" />;
  else if (!user) screen = <SignIn onUser={setUser} />;
  else if (!user.emailVerified || !user.phoneVerified) screen = <Verify user={user} onUser={setUser} />;
  else if (page === 'admin') screen = <Admin onBack={goHome} />;
  else if (page === 'drive') screen = <Driver onBack={goHome} />;
  else if (page === 'trips') screen = <Trips onBack={goHome} />;
  else if (page === 'rides') screen = <Rides onBack={goHome} onHeld={() => setPage('bookings')} />;
  else if (page === 'bookings') screen = <Bookings onBack={goHome} />;
  else if (page === 'fleet') screen = <Fleet onBack={goHome} />;
  else if (page === 'safety') screen = <Safety onBack={goHome} />;
  else if (page === 'reviews') screen = <Reviews onBack={goHome} />;
  else {
    const isAdmin = user.roles.includes('PLATFORM_ADMIN');
    screen = (
      <Screen title="Where are you going?">
        <Card>
          <Text style={{ color: colors.muted }}>Welcome, {user.fullName.split(' ')[0]}</Text>
          <RoadMap />
          <Submit title="Find a ride" action={async () => setPage('rides')} />
        </Card>
        <Tile title="Safety and SOS" text="Emergency button, contacts and reports" onPress={() => setPage('safety')} />
        <Tile title="My bookings" text="Your seats and boarding PINs" onPress={() => setPage('bookings')} />
        <Tile title="Drive with Gbèmí" text="Your vehicle and documents" onPress={() => setPage('drive')} />
        <Tile title="My trips (drivers)" text="Publish trips and see passengers" onPress={() => setPage('trips')} />
        <Tile title="Fleet" text="Run several vehicles, or join a fleet" onPress={() => setPage('fleet')} />
        {(isAdmin || user.roles.includes('VERIFICATION_OFFICER')) && (
          <Tile title="Review drivers" text="Applications waiting for you" onPress={() => setPage('reviews')} />
        )}
        {isAdmin && <Tile title="Manage routes and fares" text="Routes, prices and booking rules" onPress={() => setPage('admin')} />}
        <TextButton title="Sign out" onPress={() => api.logout().then(() => { setPage('home'); setUser(null); }, (e: Error) => setError(e.message))} />
      </Screen>
    );
  }

  if (!fontsReady && !fontError) return null;

  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      {screen}
    </SafeAreaProvider>
  );
}
