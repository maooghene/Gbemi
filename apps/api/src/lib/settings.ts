import type { Db } from '@gbemi/database';
import { ruleFields, type Settings } from '@gbemi/validation';

export async function readSettings(db: Pick<Db, 'setting'>): Promise<Settings> {
  const rows = await db.setting.findMany();
  return Object.fromEntries(
    ruleFields.map((f) => [f.key, rows.find((r) => r.key === f.key)?.value ?? f.start]),
  ) as Settings;
}
