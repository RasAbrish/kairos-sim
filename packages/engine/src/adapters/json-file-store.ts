import { open, readFile, rename } from 'node:fs/promises';
import { dirname } from 'node:path';
import { type EngineState, EngineStateSchema, type StateStore } from '@kairos/contracts';

/**
 * Durable JSON StateStore (R-REC-01).
 *  save: write `<path>.tmp` → fsync → rename over `<path>` (atomic on POSIX) → fsync the directory.
 *        A crash at any point leaves either the old or the new complete file, never a torn one.
 *  load: missing file ⇒ null; otherwise JSON-parse + zod-validate (incl. schemaVersion === 1).
 *        A corrupt or invalid file THROWS: the engine fails closed instead of starting from a guess.
 */
export class JsonFileStore implements StateStore {
  constructor(readonly path: string) {}

  async save(state: EngineState): Promise<void> {
    const tmp = `${this.path}.tmp`;
    const file = await open(tmp, 'w');
    try {
      await file.writeFile(`${JSON.stringify(state, null, 2)}\n`, 'utf8');
      await file.sync();
    } finally {
      await file.close();
    }
    await rename(tmp, this.path);
    await syncDirectory(dirname(this.path));
  }

  async load(): Promise<EngineState | null> {
    let text: string;
    try {
      text = await readFile(this.path, 'utf8');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw err;
    }
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch (err) {
      throw new Error(`${this.path}: not valid JSON (${(err as Error).message})`);
    }
    const parsed = EngineStateSchema.safeParse(json);
    if (!parsed.success) {
      const first = parsed.error.issues.slice(0, 3).map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`);
      throw new Error(`${this.path}: invalid engine state: ${first.join('; ')}`);
    }
    return parsed.data;
  }
}

/** Make the rename itself durable. Some platforms cannot open a directory; the rename is still atomic there. */
async function syncDirectory(dir: string): Promise<void> {
  let handle: Awaited<ReturnType<typeof open>> | undefined;
  try {
    handle = await open(dir, 'r');
    await handle.sync();
  } catch {
    // best effort (e.g. Windows): atomicity of rename does not depend on this
  } finally {
    await handle?.close();
  }
}
