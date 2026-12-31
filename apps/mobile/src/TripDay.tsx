import { nigeriaTime, type Passenger, type TripSummary } from '@gbemi/validation';
import { useState } from 'react';
import { Alert, View } from 'react-native';
import { api } from './api';
import { colors, Text } from './theme';
import { Field, Submit, TextButton } from './ui';

type Props = { trip: TripSummary; onChanged: () => Promise<void> };

function Rider({ trip, p, onChanged }: Props & { p: Passenger }) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');

  const absent = () =>
    Alert.alert(`Mark ${p.name} as absent?`, p.checkedIn ? 'They have checked in, so look for them first.' : undefined, [
      { text: 'Wait', style: 'cancel' },
      {
        text: 'Mark absent',
        style: 'destructive',
        onPress: () => api.trips.absent(trip.id, p.bookingId).then(onChanged, (e: Error) => setError(e.message)),
      },
    ]);

  return (
    <View style={{ marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderColor: colors.line, gap: 4 }}>
      <Text style={{ fontWeight: '700' }}>{p.name}, {p.phone}</Text>
      <Text>{p.seats} seat(s), {p.from} to {p.to}</Text>
      {p.status === 'BOARDED' ? <Text style={{ color: colors.sun }}>On board ✓</Text> : null}
      {p.status === 'NO_SHOW' ? <Text style={{ color: colors.danger }}>Did not show</Text> : null}
      {p.status === 'CONFIRMED' ? (
        <View>
          <Text>{trip.balanceToFleet ? 'Confirm the fleet received ' : 'Collect '}₦{p.balance.toLocaleString('en')}{p.checkedIn ? ' · They say they are here' : ''}</Text>
          {trip.status === 'SCHEDULED' && p.absentFrom ? (
            <View style={{ marginTop: 8 }}>
              <Field label={`PIN from ${p.name}`} value={pin} onChangeText={setPin} keyboardType="number-pad" maxLength={4} />
              <Submit
                title="Board passenger"
                action={async () => {
                  await api.trips.board(trip.id, p.bookingId, pin);
                  await onChanged();
                }}
              />
              {Date.now() >= Date.parse(p.absentFrom) ? (
                <TextButton title="Passenger absent" onPress={absent} />
              ) : (
                <Text style={{ color: colors.muted, marginTop: 8 }}>Wait until {nigeriaTime(p.absentFrom)}</Text>
              )}
            </View>
          ) : null}
        </View>
      ) : null}
      {error ? <Text style={{ color: colors.danger }}>{error}</Text> : null}
    </View>
  );
}

/** Everything a driver does on the day: arrive, board, mark absent, end. */
export function TripDay({ trip, onChanged }: Props) {
  const live = trip.status === 'SCHEDULED';
  const near = (iso: string) => Date.now() >= Date.parse(iso) - 2 * 3_600_000;

  return (
    <View style={{ gap: 8 }}>
      {live
        ? trip.stops.map((s, i) =>
            s.expectedAt && near(s.expectedAt) && !s.arrivedAt ? (
              <Submit
                key={s.name}
                title={`I have reached ${s.name}`}
                action={async () => {
                  await api.trips.arrive(trip.id, i);
                  await onChanged();
                }}
              />
            ) : null,
          )
        : null}
      {trip.passengers.map((p) => (
        <Rider key={p.bookingId} trip={trip} p={p} onChanged={onChanged} />
      ))}
      {live && trip.stops[0]!.arrivedAt && Date.now() >= Date.parse(trip.departsAt) ? (
        <Submit
          title="End trip"
          action={async () => {
            await api.trips.complete(trip.id);
            await onChanged();
          }}
        />
      ) : null}
    </View>
  );
}
