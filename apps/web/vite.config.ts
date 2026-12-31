import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // In development the website and API share one address, so the sign-in cookie just works.
  server: { port: 5173, headers: { 'Referrer-Policy': 'no-referrer-when-downgrade' }, proxy: { '/v1': 'http://localhost:4000' } },
});
