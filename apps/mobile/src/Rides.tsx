import { nigeriaTime, nigeriaTomorrow, type Place, type Ride } from '@gbemi/validation';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { api } from './api';
import { colors, Text } from './theme';
import { Card, Field, Screen, Submit, TextButton } from './ui';
import { useBack } from './useBack';

export function Rides({ onBack, onHeld }: { onBack: () => void; onHeld: () => void }) {
  const [places, setPlaces] = useState<Place[]>();
  const [from, setFrom] = useState<Place>();
  const [to, setTo] = useState<Place>();
  const [date, setDate] = useState(nigeriaTomorrow());
  const [seats, setSeats] = useState('1');
  const [rides, setRides] = useState<Ride[]>();
  const [picking, setPicking] = useState<'from' | 'to'>();
  const [error, setError] = useState('');

  const load = useCallback(() => {
    setError('');
    api.rides.places().then(setPlaces, (e: Error) => setError(e.message));
  }, []);
  useEffect(load, [load]);
  const back = useCallback(() => (picking ? setPicking(undefined) : onBack()), [picking, onBack]);
  useBack(back);

  if (picking) {
    return (
      <Screen key="pick" title={picking === 'from' ? 'Starting from' : 'Going to'}>
        {places?.map((p) => (
          <TextButton
            key={p.id}
            title={p.name}
            onPress={() => {
              (picking === 'from' ? setFrom : setTo)(p);
              setRides(undefined);
              setPicking(undefined);
            }}
          />
        ))}
        {places?.length === 0 ? <Text>No places yet. An admin needs to add a route.</Text> : null}
        <TextButton title="Back" onPress={back} />
      </Screen>
    );
  }

  const count = Number(seats);
  return (
    <Screen key="search" title="Find a ride">
      {error ? (
        <View>
          <Text style={{ color: colors.danger }}>{error}</Text>
          <TextButton title="Try again" onPress={load} />
        </View>
      ) : null}
      <TextButton title={`From: ${from?.name ?? 'choose'}`} onPress={() => setPicking('from')} />
      <TextButton title={`To: ${to?.name ?? 'choose'}`} onPress={() => setPicking('to')} />
      <View style={{ marginTop: 20 }}>
        <Field label="Date (YYYY-MM-DD)" value={date} onChangeText={(v) => { setDate(v); setRides(undefined); }} keyboardType="numbers-and-punctuation" maxLength={10} />
        <Field label="Seats" value={seats} onChangeText={setSeats} keyboardType="number-pad" maxLength={1} />
        <Submit
          title="Search"
          action={async () => {
            if (!from || !to) throw new Error('Choose where you are starting and going');
            setRides(await api.rides.search({ from: from.id, to: to.id, date }));
          }}
        />
      </View>
      <View style={{ height: 16 }} />
      {rides?.length === 0 ? <Text style={{ marginTop: 16 }}>No rides found for that day.</Text> : null}
      {rides?.map((r) => (
        <Card key={r.tripId}>
          <Text style={{ fontSize: 18, fontWeight: '700' }}>₦{r.price.toLocaleString('en')} a seat</Text>
          <Text>{r.from} to {r.to}, {nigeriaTime(r.boardsAt)}</Text>
          <Text>{r.driverName} · {r.vehicle} · {r.seatsLeft} seats left</Text>
          <Submit
            title={`Hold ${seats || 0} seat(s)`}
            action={async () => {
              if (count > r.seatsLeft) throw new Error('Not enough seats left');
              await api.bookings.hold({ tripId: r.tripId, fromPosition: r.fromPosition, toPosition: r.toPosition, seats: count });
              onHeld();
            }}
          />
        </Card>
      ))}
      <TextButton title="Back to home" onPress={onBack} />
    </Screen>
  );
}
