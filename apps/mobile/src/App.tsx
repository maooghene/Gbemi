import type { Channel, PublicUser } from '@gbemi/validation';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import { Text } from 'react-native';
import { Admin } from './Admin';
import { api } from './api';
import { Driver } from './Driver';
import { Bookings } from './Bookings';
import { Rides } from './Rides';
import { Trips } from './Trips';
import { Reviews } from './Reviews';
import { Field, Screen, Submit, TextButton } from './ui';

type OnUser = (user: PublicUser | null) => void;

function SignIn({ onUser }: { onUser: OnUser }) {
  const [creating, setCreating] = useState(false);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');

  return (
    <Screen title={creating ? 'Create your account' : 'Sign in'}>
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
  const [page, setPage] = useState<'home' | 'admin' | 'drive' | 'trips' | 'reviews' | 'rides' | 'bookings'>('home');
  const goHome = useCallback(() => setPage('home'), []);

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
  else if (page === 'reviews') screen = <Reviews onBack={goHome} />;
  else {
    screen = (
      <Screen title={`Welcome, ${user.fullName}`}>
        <Text>Your email and phone are verified.</Text>
        <TextButton title="Find a ride" onPress={() => setPage('rides')} />
        <TextButton title="My bookings" onPress={() => setPage('bookings')} />
        <TextButton title="Drive with Gbèmí" onPress={() => setPage('drive')} />
        <TextButton title="My trips (drivers)" onPress={() => setPage('trips')} />
        {(user.roles.includes('PLATFORM_ADMIN') || user.roles.includes('VERIFICATION_OFFICER')) && (
          <TextButton title="Review drivers" onPress={() => setPage('reviews')} />
        )}
        {user.roles.includes('PLATFORM_ADMIN') && <TextButton title="Manage routes and fares" onPress={() => setPage('admin')} />}
        <Submit title="Sign out" action={async () => { await api.logout(); setPage('home'); setUser(null); }} />
      </Screen>
    );
  }

  return (
    <>
      <StatusBar style="dark" />
      {screen}
    </>
  );
}
