import { useState } from 'react';
import { Share, View } from 'react-native';
import { api, webUrl } from './api';
import { colors, Text } from './theme';
import { TextButton } from './ui';

/** Gives a link that family or friends can open without an account. */
export function ShareTrip(trip: { bookingId?: string; tripId?: string }) {
  const [error, setError] = useState('');

  async function share() {
    setError('');
    try {
      const url = webUrl + (await api.safety.share(trip));
      await Share.share({ message: `Follow my Gbèmí trip: ${url}` });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not share');
    }
  }

  return (
    <View>
      <TextButton title="Share this trip" onPress={share} />
      {error ? <Text style={{ color: colors.danger }}>{error}</Text> : null}
    </View>
  );
}
