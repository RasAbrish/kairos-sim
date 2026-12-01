import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach } from 'vitest';
import { JsonFileStore } from '../../src/index.ts';

const dirs: string[] = [];

afterEach(async () => {
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
});

/** A real JsonFileStore in a fresh temp directory (removed after each test). */
export async function tempJsonStore(): Promise<JsonFileStore> {
  const dir = await mkdtemp(join(tmpdir(), 'kairos-store-'));
  dirs.push(dir);
  return new JsonFileStore(join(dir, 'state.json'));
}
