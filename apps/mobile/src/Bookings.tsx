import { nigeriaTime, type BookingView } from '@gbemi/validation';
import * as Location from 'expo-location';
import { useCallback, useEffect, useState } from 'react';
import { Alert, View } from 'react-native';
import { api } from './api';
import { colors, Text } from './theme';
import { Card, Field, Screen, Submit, TextButton } from './ui';
import { useBack } from './useBack';

const naira = (n: number) => `₦${n.toLocaleString('en')}`;
const title = {
  HELD: 'Seat held, not yet paid',
  CONFIRMED: 'Confirmed',
  CANCELLED: 'Cancelled',
  EXPIRED: 'Hold ran out',
  BOARDED: 'On board',
  NO_SHOW: 'Marked as did not show',
};

/** The phone's location, or nothing if it is refused or slow. */
async function whereAmI() {
  try {
    const { granted } = await Location.requestForegroundPermissionsAsync();
    if (!granted) return {};
    const found = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
      new Promise<null>((done) => setTimeout(() => done(null), 8000)),
    ]);
    return found ? { latitude: found.coords.latitude, longitude: found.coords.longitude } : {};
  } catch {
    return {};
  }
}

function Complaint({ id, onSent }: { id: string; onSent: () => Promise<void> }) {
  const [note, setNote] = useState('');
  return (
    <View style={{ marginTop: 8 }}>
      <Field label="Were you there? Tell us what happened" value={note} onChangeText={setNote} autoCapitalize="sentences" multiline />
      <Submit
        title="Report a problem"
        action={async () => {
          await api.bookings.dispute(id, note);
          await onSent();
        }}
      />
    </View>
  );
}

export function Bookings({ onBack }: { onBack: () => void }) {
  const [bookings, setBookings] = useState<BookingView[]>();
  const [error, setError] = useState('');
  useBack(onBack);

  const load = useCallback(async () => {
    setError('');
    try {
      setBookings(await api.bookings.list());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load bookings');
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const cancel = (b: BookingView) => {
    const money =
      b.status === 'HELD' ? undefined : b.refundIfCancelledNow ? `Your ${naira(b.fee)} fee will be refunded.` : `Your ${naira(b.fee)} fee will NOT be refunded.`;
    Alert.alert('Cancel this booking?', money, [
      { text: 'Keep it', style: 'cancel' },
      {
        text: 'Cancel booking',
        style: 'destructive',
        onPress: () => api.bookings.cancel(b.id).then(load, (e: Error) => setError(e.message)),
      },
    ]);
  };

  return (
    <Screen title="My bookings">
      {error ? <Text style={{ color: colors.danger }}>{error}</Text> : null}
      {!bookings && !error ? <Text>Loading…</Text> : null}
      {bookings?.length === 0 ? <Text>No bookings yet.</Text> : null}
      {bookings?.map((b) => (
        <Card key={b.id}>
          <Text style={{ fontWeight: '700', fontSize: 16 }}>{title[b.status]}{b.tripCancelled ? ' (driver cancelled the trip)' : ''}</Text>
          <Text>{b.from} → {b.to}, {nigeriaTime(b.boardsAt)}, {b.seats} seat(s)</Text>
          <Text>Fare {naira(b.fare)}: booking fee {naira(b.fee)}, pay the driver {naira(b.balance)}</Text>
          {b.pin ? <Text style={{ fontSize: 22, fontWeight: '700' }}>Boarding PIN: {b.pin}</Text> : null}
          {b.pin ? <Text>Give the PIN to the driver only after you pay the balance.</Text> : null}
          {b.driver ? <Text>{b.driver.name}, {b.driver.phone} · {b.driver.vehicle}, {b.driver.plate}</Text> : null}
          {b.refundDue ? <Text>Fee to be refunded: {naira(b.fee)} (test payment, no real money)</Text> : null}
          {b.status === 'HELD' ? (
            <View style={{ gap: 6 }}>
              <Text>Pay before {nigeriaTime(b.holdExpiresAt)} or the seat is released.</Text>
              <Submit
                title={`Pretend to pay ${naira(b.fee)} (test)`}
                action={async () => {
                  await api.bookings.pay(b.id);
                  await load();
                }}
              />
            </View>
          ) : null}
          {b.status === 'CONFIRMED' && b.driverArrived ? <Text style={{ color: colors.sun, fontWeight: '700' }}>Your driver has arrived.</Text> : null}
          {b.checkedIn && b.status === 'CONFIRMED' ? <Text>You told the driver you are here.</Text> : null}
          {b.canCheckIn ? (
            <Submit
              title="I'm here"
              action={async () => {
                await api.bookings.checkIn(b.id, await whereAmI());
                await load();
              }}
            />
          ) : null}
          {b.disputed ? <Text>Your complaint has been sent to the Gbèmí team.</Text> : null}
          {b.canDispute ? <Complaint id={b.id} onSent={load} /> : null}
          {b.canCancel ? <TextButton title="Cancel booking" onPress={() => cancel(b)} /> : null}
        </Card>
      ))}
      <TextButton title="Refresh" onPress={load} />
      <TextButton title="Back to home" onPress={onBack} />
    </Screen>
  );
}
