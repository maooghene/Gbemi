import { defineConfig } from 'vitest/config';

// The database tests share one database, so run the files one at a time.
export default defineConfig({ test: { fileParallelism: false } });
