import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface FileStore {
  save(data: Buffer): Promise<string>;
  read(key: string): Promise<Buffer>;
  remove(key: string): Promise<void>;
}

/** Development only: files on this computer. Replace with private R2 storage before launch. */
export function localFileStore(dir = fileURLToPath(new URL('../../uploads', import.meta.url))): FileStore {
  return {
    async save(data) {
      await mkdir(dir, { recursive: true });
      const key = randomUUID();
      await writeFile(join(dir, key), data);
      return key;
    },
    read: (key) => readFile(join(dir, key)),
    remove: (key) => rm(join(dir, key), { force: true }),
  };
}
