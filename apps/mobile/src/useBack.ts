import { useEffect } from 'react';
import { BackHandler } from 'react-native';

/** Makes the Android back button leave the screen instead of closing the app. */
export function useBack(onBack: () => void) {
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack();
      return true;
    });
    return () => subscription.remove();
  }, [onBack]);
}
