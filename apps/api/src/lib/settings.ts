import type { Db } from '@gbemi/database';
import { DEFAULT_FARE_BAND_PERCENT, type Settings } from '@gbemi/validation';

export async function readSettings(db: Pick<Db, 'setting'>): Promise<Settings> {
  const band = await db.setting.findUnique({ where: { key: 'fareBandPercent' } });
  return { fareBandPercent: band?.value ?? DEFAULT_FARE_BAND_PERCENT };
}
