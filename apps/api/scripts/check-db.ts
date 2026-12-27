// Proves both Neon connections work. Leaves no data behind. Usage: npm run db:check
import { createDb } from '@gbemi/database';
import { loadEnvFile } from '../src/config';

loadEnvFile();
const targets = { pooled: process.env.DATABASE_URL, direct: process.env.DATABASE_URL_UNPOOLED };

for (const [name, url] of Object.entries(targets)) {
  if (!url) {
    console.error(`${name}: connection string is missing`);
    process.exitCode = 1;
    continue;
  }
  const db = createDb(url);
  try {
    const row = await db.auditLog.create({ data: { actor: 'cli', action: 'db.check' } });
    const found = await db.auditLog.findUnique({ where: { id: row.id } });
    await db.auditLog.delete({ where: { id: row.id } });
    // The app reads database times as UTC, so the database must be set to it.
    const [zone] = await db.$queryRaw<{ TimeZone: string }[]>`SHOW timezone`;
    if (!['UTC', 'GMT', 'Etc/UTC'].includes(zone!.TimeZone)) {
      throw new Error(`database time zone is ${zone!.TimeZone}; set it to UTC or times will be wrong`);
    }
    console.log(`${name}: ${found ? 'write, read, delete and UTC time OK' : 'row not found'} (${new URL(url).hostname})`);
  } catch (error) {
    console.error(`${name}: failed`, error instanceof Error ? error.message : error);
    process.exitCode = 1;
  } finally {
    await db.$disconnect();
  }
}
