import { createApiClient } from '@gbemi/api-client';

export const api = createApiClient({
  baseUrl: import.meta.env.VITE_API_URL ?? '',
  client: 'web',
  lock: (task) => (navigator.locks ? (navigator.locks.request('gbemi-refresh', task) as ReturnType<typeof task>) : task()),
});
