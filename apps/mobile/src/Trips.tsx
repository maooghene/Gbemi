import { fareLimits, nigeriaTime, nigeriaTomorrow, type TripOptions, type TripSummary } from '@gbemi/validation';
import { useCallback, useEffect, useState } from 'react';
import { Alert, View } from 'react-native';
import { api } from './api';
import { colors, Text } from './theme';
import { TripDay } from './TripDay';
import { ShareTrip } from './ShareTrip';
import { Card, Field, Screen, Submit, TextButton } from './ui';
import { useBack } from './useBack';

type Route = TripOptions['routes'][number];
const key = (f: { fromPosition: number; toPosition: number }) => `${f.fromPosition}-${f.toPosition}`;

function Publish({ route, options, onPublished }: { route: Route; options: TripOptions; onPublished: () => void }) {
  const [date, setDate] = useState(nigeriaTomorrow());
  const [time, setTime] = useState('07:00');
  const [seats, setSeats] = useState(String(options.vehicleSeats));
  const [minutes, setMinutes] = useState(() => route.stops.slice(1, -1).map(() => ''));
  const [fares, setFares] = useState<Record<string, string>>(() =>
    Object.fromEntries(route.fares.map((f) => [key(f), String(f.suggested)])),
  );

  return (
    <View>
      <Field label="Date (YYYY-MM-DD)" value={date} onChangeText={setDate} keyboardType="numbers-and-punctuation" maxLength={10} />
      <Field label="Departure time (24-hour, HH:MM)" value={time} onChangeText={setTime} keyboardType="numbers-and-punctuation" maxLength={5} />
      <Field label={`Seats to sell (up to ${options.vehicleSeats})`} value={seats} onChangeText={setSeats} keyboardType="number-pad" />
      {route.stops.slice(1, -1).map((stop, i) => (
        <Field
          key={stop}
          label={`Minutes from start to reach ${stop}`}
          value={minutes[i]}
          onChangeText={(v) => setMinutes((all) => all.map((m, j) => (j === i ? v : m)))}
          keyboardType="number-pad"
        />
      ))}
      <Text style={{ marginBottom: 12 }}>Your fares in naira. You can go {options.fareBandPercent}% below or above the suggestion.</Text>
      {route.fares.map((f) => {
        const { min, max } = fareLimits(f.suggested, options.fareBandPercent);
        return (
          <Field
            key={key(f)}
            label={`${route.stops[f.fromPosition]} to ${route.stops[f.toPosition]} (${min} to ${max})`}
            value={fares[key(f)]}
            onChangeText={(v) => setFares((all) => ({ ...all, [key(f)]: v }))}
            keyboardType="number-pad"
          />
        );
      })}
      <Submit
        title="Publish trip"
        action={async () => {
          await api.trips.publish({
            routeId: route.id,
            date,
            time,
            seats: Number(seats),
            minutesToStops: minutes.map(Number),
            fares: route.fares.map((f) => ({ fromPosition: f.fromPosition, toPosition: f.toPosition, amount: Number(fares[key(f)]) })),
          });
          onPublished();
        }}
      />
    </View>
  );
}

export function Trips({ onBack }: { onBack: () => void }) {
  const [options, setOptions] = useState<TripOptions>();
  const [trips, setTrips] = useState<TripSummary[]>();
  /** null is the list, '' is choosing a route, otherwise a route id */
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const [o, t] = await Promise.all([api.trips.options(), api.trips.list()]);
      setOptions(o);
      setTrips(t);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load trips');
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const back = useCallback(() => (open === null ? onBack() : setOpen(open ? '' : null)), [open, onBack]);
  useBack(back);

  const cancel = (id: string) =>
    Alert.alert('Cancel this trip?', undefined, [
      { text: 'Keep it', style: 'cancel' },
      {
        text: 'Cancel trip',
        style: 'destructive',
        onPress: () => api.trips.cancel(id).then(load, (e: Error) => setError(e.message)),
      },
    ]);

  const route = options?.routes.find((r) => r.id === open);
  if (options && route) {
    return (
      <Screen key={route.id} title={route.name}>
        <Publish route={route} options={options} onPublished={() => { setOpen(null); void load(); }} />
        <TextButton title="Back" onPress={back} />
      </Screen>
    );
  }
  if (options && open === '') {
    return (
      <Screen key="choose" title="Choose a route">
        {options.routes.length === 0 ? <Text>No route has a suggested fare yet. An admin needs to add one.</Text> : null}
        {options.routes.map((r) => (
          <TextButton key={r.id} title={r.name} onPress={() => setOpen(r.id)} />
        ))}
        <TextButton title="Back" onPress={back} />
      </Screen>
    );
  }
  return (
    <Screen key="list" title="My trips">
      {error ? <Text style={{ color: colors.danger }}>{error}. Only approved drivers can publish trips.</Text> : null}
      {!trips && !error ? <Text>Loading…</Text> : null}
      {trips?.length === 0 ? <Text>No upcoming trips.</Text> : null}
      {trips?.map((t) => (
        <Card key={t.id}>
          <Text style={{ fontWeight: '700', fontSize: 16 }}>{t.routeName}</Text>
          <Text>{nigeriaTime(t.departsAt)} · {t.seats} seats{t.status === 'SCHEDULED' ? '' : ` · ${t.status}`}</Text>
          <Text>{t.stops.map((s) => s.name).join(' to ')}</Text>
          {t.fares.map((f) => (
            <Text key={key(f)}>{t.stops[f.fromPosition]!.name} to {t.stops[f.toPosition]!.name}: ₦{f.amount}</Text>
          ))}
          <TripDay trip={t} onChanged={load} />
          {t.status === 'SCHEDULED' ? <ShareTrip tripId={t.id} /> : null}
          {t.status === 'SCHEDULED' && Date.parse(t.departsAt) > Date.now() ? (
            <TextButton title="Cancel trip" onPress={() => cancel(t.id)} />
          ) : null}
        </Card>
      ))}
      <TextButton title="Refresh" onPress={load} />
      {options ? <TextButton title="+ Publish a trip" onPress={() => setOpen('')} /> : null}
      <TextButton title="Back to home" onPress={onBack} />
    </Screen>
  );
}
