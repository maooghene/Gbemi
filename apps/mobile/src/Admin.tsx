import { nigeriaTime, ruleFields, type AdminRoute, type Dispute, type IncidentView, type Settings } from '@gbemi/validation';
import { useCallback, useEffect, useState } from 'react';
import { Alert, BackHandler, Linking, Switch, View } from 'react-native';
import { api } from './api';
import { colors, Text } from './theme';
import { Card, Field, Screen, Submit, TextButton } from './ui';

const lines = (text: string) => text.split('\n').map((l) => l.trim()).filter(Boolean);
const pairKey = (from: string, to: string) => `${from}:${to}`;

function RouteForm({ route, onSaved }: { route?: AdminRoute; onSaved: (route: AdminRoute) => void }) {
  const [name, setName] = useState(route?.name ?? '');
  const [stops, setStops] = useState(route?.stops.map((s) => s.name).join('\n') ?? '');
  const [active, setActive] = useState(route?.active ?? true);
  const [saved, setSaved] = useState(false);

  return (
    <View>
      <Field label="Route name" value={name} onChangeText={setName} placeholder="Lagos to Ibadan" autoCapitalize="words" />
      <Field
        label="Stops, one per line, in travel order"
        value={stops}
        onChangeText={setStops}
        multiline
        numberOfLines={5}
        textAlignVertical="top"
        autoCapitalize="words"
      />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 16 }}>
        <Switch value={active} onValueChange={setActive} accessibilityLabel="Active" />
        <Text>Active (drivers can publish trips on it)</Text>
      </View>
      <Submit
        title={route ? 'Save route' : 'Add route'}
        action={async () => {
          setSaved(false);
          const input = { name, stops: lines(stops), active };
          const result = route ? await api.admin.updateRoute(route.id, input) : await api.admin.createRoute(input);
          setSaved(true);
          onSaved(result.route);
        }}
      />
      {saved ? <Text style={{ marginTop: 8 }}>Route saved.</Text> : null}
    </View>
  );
}

function Fares({ route, onSaved }: { route: AdminRoute; onSaved: (route: AdminRoute) => void }) {
  const pairs = route.stops.flatMap((from, i) => route.stops.slice(i + 1).map((to) => ({ from, to })));
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(route.fares.map((f) => [pairKey(f.fromLocationId, f.toLocationId), String(f.amount)])),
  );
  const [saved, setSaved] = useState(false);

  return (
    <View>
      {pairs.map(({ from, to }) => {
        const key = pairKey(from.locationId, to.locationId);
        return (
          <Field
            key={key}
            label={`${from.name} to ${to.name} (₦)`}
            value={values[key] ?? ''}
            onChangeText={(text) => {
              setSaved(false);
              setValues((v) => ({ ...v, [key]: text.replace(/\D/g, '') }));
            }}
            keyboardType="number-pad"
          />
        );
      })}
      <Submit
        title="Save fares"
        action={async () => {
          const fares = pairs.flatMap(({ from, to }) => {
            const value = values[pairKey(from.locationId, to.locationId)];
            return value ? [{ fromLocationId: from.locationId, toLocationId: to.locationId, amount: Number(value) }] : [];
          });
          onSaved((await api.admin.setFares(route.id, { fares })).route);
          setSaved(true);
        }}
      />
      {saved ? <Text style={{ marginTop: 8 }}>Fares saved.</Text> : null}
    </View>
  );
}

const heading = { fontSize: 18, fontWeight: '600', marginTop: 24, marginBottom: 12 } as const;

function Alerts() {
  const [incidents, setIncidents] = useState<IncidentView[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const load = useCallback(() => {
    api.admin.incidents().then(
      (list) => {
        setIncidents(list);
        setError('');
      },
      (e: Error) => setError(e.message),
    );
  }, []);
  // New alerts appear while this screen stays open.
  useEffect(() => {
    load();
    const timer = setInterval(load, 20_000);
    return () => clearInterval(timer);
  }, [load]);
  const map = (at: { latitude: number; longitude: number }) => `https://www.google.com/maps?q=${at.latitude},${at.longitude}`;
  if (!incidents.length && !error) return null;
  return (
    <View style={{ marginTop: 24 }}>
      <Text style={heading}>Alerts and reports ({incidents.length})</Text>
      {error ? <Text style={{ color: colors.danger }}>{error}</Text> : null}
      {incidents.map((i) => (
        <Card key={i.id}>
          <Text style={{ fontWeight: '700', color: i.kind === 'PANIC' ? colors.danger : colors.cream }}>
            {i.kind === 'PANIC' ? 'EMERGENCY' : 'Report'}: {i.name}
          </Text>
          <Text>{nigeriaTime(i.createdAt)}</Text>
          {i.safeAt ? <Text>They said they are safe at {nigeriaTime(i.safeAt)}</Text> : null}
          {i.note ? <Text>“{i.note}”</Text> : null}
          {i.journey ? <Text>{i.journey}. Driver: {i.driver}. {i.vehicle}</Text> : null}
          <TextButton title={`Call ${i.phone}`} onPress={() => void Linking.openURL(`tel:${i.phone}`)} />
          {i.contacts.map((c) => (
            <TextButton key={c.id} title={`Call contact ${c.name}`} onPress={() => void Linking.openURL(`tel:${c.phone}`)} />
          ))}
          {i.location ? (
            <TextButton title={`Last location (${nigeriaTime(i.location.at)})`} onPress={() => void Linking.openURL(map(i.location!))} />
          ) : null}
          <Field label="What was done?" value={notes[i.id] ?? ''} onChangeText={(v) => setNotes((n) => ({ ...n, [i.id]: v }))} multiline />
          <Submit
            title="Close"
            action={async () => {
              await api.admin.resolveIncident(i.id, notes[i.id] ?? '');
              load();
            }}
          />
        </Card>
      ))}
    </View>
  );
}

function Disputes() {
  const [disputes, setDisputes] = useState<Dispute[]>([]);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    api.admin.disputes().then(setDisputes, (e: Error) => setError(e.message));
  }, []);
  useEffect(load, [load]);
  const settle = (d: Dispute, refund: boolean) =>
    Alert.alert(refund ? `Refund ₦${d.fee} to ${d.passenger}?` : 'Close with no refund?', undefined, [
      { text: 'Back', style: 'cancel' },
      { text: 'Confirm', onPress: () => api.admin.resolveDispute(d.bookingId, refund).then(load, (e: Error) => setError(e.message)) },
    ]);
  const time = (iso: string | null) => (iso ? nigeriaTime(iso) : 'never');
  if (!disputes.length && !error) return null;
  return (
    <View style={{ marginTop: 24 }}>
      <Text style={heading}>Passenger complaints ({disputes.length})</Text>
      {error ? <Text style={{ color: colors.danger }}>{error}</Text> : null}
      {disputes.map((d) => (
        <Card key={d.bookingId}>
          <Text style={{ fontWeight: '700' }}>{d.passenger}, {d.passengerPhone}</Text>
          <Text>Driver: {d.driver}, {d.driverPhone}</Text>
          <Text>{d.journey}, due {nigeriaTime(d.boardsAt)}</Text>
          <Text>Driver arrived: {time(d.driverArrivedAt)}</Text>
          <Text>Passenger checked in: {time(d.checkedInAt)}</Text>
          <Text>Marked absent: {time(d.markedAbsentAt)}</Text>
          {d.checkInPlace ? (
            <TextButton title="Where they checked in" onPress={() => Linking.openURL(`https://www.google.com/maps?q=${encodeURIComponent(d.checkInPlace!)}`)} />
          ) : null}
          <Text>“{d.note}”</Text>
          <TextButton title="Refund the fee" onPress={() => settle(d, true)} />
          <TextButton title="No refund" onPress={() => settle(d, false)} />
        </Card>
      ))}
    </View>
  );
}

function Rules() {
  const [values, setValues] = useState<Record<string, string>>();
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    api.admin.settings().then((s) => setValues(Object.fromEntries(ruleFields.map((f) => [f.key, String(s[f.key])]))), () => {});
  }, []);
  if (!values) return null;
  return (
    <View style={{ marginTop: 32 }}>
      <Text style={heading}>Fare and booking rules</Text>
      {ruleFields.map((f) => (
        <Field
          key={f.key}
          label={f.label}
          value={values[f.key]}
          onChangeText={(v) => { setSaved(false); setValues({ ...values, [f.key]: v }); }}
          keyboardType="number-pad"
        />
      ))}
      <Submit
        title="Save rules"
        action={async () => {
          if (ruleFields.some((f) => !values[f.key])) throw new Error('Fill in every rule');
          await api.admin.saveSettings(Object.fromEntries(ruleFields.map((f) => [f.key, Number(values[f.key])])) as Settings);
          setSaved(true);
        }}
      />
      {saved ? <Text>Saved. It applies to new trips and bookings only.</Text> : null}
    </View>
  );
}

export function Admin({ onBack }: { onBack: () => void }) {
  const [routes, setRoutes] = useState<AdminRoute[]>();
  /** A route id, 'new', or null for the list */
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      setRoutes(await api.admin.routes());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load routes');
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  // The Android back button goes to the list first, then home.
  const back = useCallback(() => {
    if (open) setOpen(null);
    else onBack();
    return true;
  }, [open, onBack]);
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', back);
    return () => subscription.remove();
  }, [back]);

  const replace = (route: AdminRoute) => setRoutes((all = []) => [...all.filter((r) => r.id !== route.id), route].sort((a, b) => a.name.localeCompare(b.name)));
  const route = routes?.find((r) => r.id === open);

  if (open === 'new') {
    return (
      <Screen key="new" title="Add a route">
        <RouteForm onSaved={(created) => { replace(created); setOpen(created.id); }} />
        <TextButton title="Back to routes" onPress={back} />
      </Screen>
    );
  }
  if (route) {
    return (
      <Screen key={route.id} title={route.name}>
        <RouteForm route={route} onSaved={replace} />
        <Text style={heading}>Suggested fares</Text>
        <Fares key={route.stops.map((s) => s.locationId).join()} route={route} onSaved={replace} />
        <TextButton title="Back to routes" onPress={back} />
      </Screen>
    );
  }
  return (
    <Screen key="list" title="Routes and fares">
      <Text>A route runs one way. Add the return journey as a separate route.</Text>
      {error ? (
        <View>
          <Text style={{ color: colors.danger, marginTop: 12 }}>{error}</Text>
          <TextButton title="Try again" onPress={load} />
        </View>
      ) : null}
      {!routes && !error ? <Text style={{ marginTop: 16 }}>Loading…</Text> : null}
      {routes?.length === 0 ? <Text style={{ marginTop: 16 }}>No routes yet.</Text> : null}
      {routes?.map((r) => (
        <TextButton key={r.id} title={`${r.name} (${r.stops.length} stops${r.active ? '' : ', inactive'})`} onPress={() => setOpen(r.id)} />
      ))}
      <TextButton title="+ Add a route" onPress={() => setOpen('new')} />
      <Alerts />
      <Disputes />
      <Rules />
      <TextButton title="Back to home" onPress={onBack} />
    </Screen>
  );
}
