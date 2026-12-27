import { createApiClient } from '@gbemi/api-client';
import * as SecureStore from 'expo-secure-store';

const KEY = 'gbemi_refresh';

export const api = createApiClient({
  // 10.0.2.2 is how the Android emulator reaches your computer.
  baseUrl: process.env.EXPO_PUBLIC_API_URL ?? 'http://10.0.2.2:4000',
  client: 'mobile',
  tokenStore: {
    get: () => SecureStore.getItemAsync(KEY),
    set: (token) => (token ? SecureStore.setItemAsync(KEY, token) : SecureStore.deleteItemAsync(KEY)),
  },
});

/** Where the website is, for links people open in a browser. */
export const webUrl =
  process.env.EXPO_PUBLIC_WEB_URL ?? (process.env.EXPO_PUBLIC_API_URL ?? 'http://10.0.2.2:4000').replace(/:4000$/, ':5173');
