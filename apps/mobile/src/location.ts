import * as Location from 'expo-location';

/** The phone's location, or nothing if it is refused or slow. */
export async function whereAmI(): Promise<{ latitude?: number; longitude?: number }> {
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
