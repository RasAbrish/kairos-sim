import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { AuditEntry, Ms } from '@kairos/contracts';
import type { ReplayResult } from './runner.ts';

const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

/**
 * Write the export bundle (04-contracts §4.6). Every file is a pure function of the replay, so two runs of
 * the same fixture produce byte-identical files (no wall time, no absolute paths).
 */
export async function writeExports(dir: string, result: ReplayResult): Promise<string[]> {
  await mkdir(dir, { recursive: true });
  const files: Array<[string, string]> = [
    ['snapshot.json', json(result.snapshot)],
    [
      'trace.jsonl',
      result.trace
        .map((r) => JSON.stringify(r))
        .join('\n')
        .concat('\n'),
    ],
    ['commands.json', json(result.commands)],
    ['state.json', json(result.state)],
  ];
  for (const [name, body] of files) await writeFile(join(dir, name), body, 'utf8');
  return files.map(([name]) => join(dir, name));
}

/** --to-panel: the read-only panel only ever reads this static file. */
export async function copyToPanel(snapshotPath: string, panelPublicDir: string): Promise<string> {
  await mkdir(panelPublicDir, { recursive: true });
  const target = join(panelPublicDir, 'snapshot.json');
  await copyFile(snapshotPath, target);
  return target;
}

const pad2 = (n: number): string => String(n).padStart(2, '0');

/** `+MM:SS.mmm` relative to `baseMs`. */
export function offsetText(ms: Ms, baseMs: Ms): string {
  const d = Math.max(0, ms - baseMs);
  return `+${pad2(Math.floor(d / 60_000))}:${pad2(Math.floor((d % 60_000) / 1000))}.${String(d % 1000).padStart(3, '0')}`;
}

/** One console line per audit entry, e.g. `+00:05.000  KXA  SIGNAL   CROSSING  prevCents=79 nowCents=80`. */
export function auditLine(a: AuditEntry, baseMs: Ms): string {
  const detail = Object.entries(a.detail)
    .map(([k, v]) => `${k}=${v}`)
    .join(' ');
  return [offsetText(a.atMs, baseMs), (a.ticker ?? '-').padEnd(8), a.kind.padEnd(14), a.code.padEnd(26), detail]
    .join('  ')
    .trimEnd();
}
