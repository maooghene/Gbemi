import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

/** `neon env pull` writes to .env.local, or to .env if that exists. The first file to set a value wins. */
export function loadEnvFile() {
  for (const name of ['.env.local', '.env']) {
    const file = fileURLToPath(new URL(`../../../${name}`, import.meta.url));
    if (existsSync(file)) process.loadEnvFile(file);
  }
}

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(32, 'must be at least 32 characters'),
  OTP_SECRET: z.string().min(32, 'must be at least 32 characters'),
  PORT: z.coerce.number().default(4000),
  /** From Google Cloud. Without it the Google button stays hidden. */
  GOOGLE_CLIENT_ID: z.string().optional(),
  WEB_ORIGINS: z.string().default('http://localhost:5173'),
});

export type Config = z.infer<typeof schema>;

export function readConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const result = schema.safeParse(env);
  if (!result.success) {
    const problems = result.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Check your .env file:\n${problems}`);
  }
  return result.data;
}
