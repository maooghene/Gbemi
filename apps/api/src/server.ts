import { createDb } from '@gbemi/database';
import { createApp } from './app';
import { loadEnvFile, readConfig } from './config';
import { consoleSender } from './lib/sender';

loadEnvFile();
const config = readConfig();

// There is no real email/SMS provider yet, and codes must never be printed in production.
if (config.NODE_ENV === 'production') {
  throw new Error('Add a real email and SMS sender before running in production');
}

createApp(createDb(config.DATABASE_URL), config, consoleSender).listen(config.PORT, () => {
  console.log(`API running on http://localhost:${config.PORT}`);
});
