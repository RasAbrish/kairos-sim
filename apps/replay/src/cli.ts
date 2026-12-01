import { mkdir, readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { type AdapterScript, AdapterScriptSchema, type Scenario, ScenarioSchema } from '@kairos/contracts';
import { JsonFileStore } from '@kairos/engine';
import { auditLine, copyToPanel, writeExports } from './export.ts';
import { InvariantViolation, runScenario } from './runner.ts';

const USAGE =
  'usage: pnpm replay <scenario.json> [--out out/<name>] [--to-panel] [--save-state] [--restart-at <eventId>] [--quiet]';
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

/** Exit 1: the fixture or adapter script is missing or does not match its zod schema. */
export class FixtureError extends Error {}

async function readJson(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch (err) {
    throw new FixtureError(`${path}: ${(err as Error).message}`);
  }
}

function issues(path: string, error: { issues: ReadonlyArray<{ path: PropertyKey[]; message: string }> }): string {
  const lines = error.issues.slice(0, 10).map((i) => `  ${i.path.map(String).join('.') || '(root)'}: ${i.message}`);
  return `${path} is not a valid fixture:\n${lines.join('\n')}`;
}

/** Load + validate the scenario and the adapter script it references (relative to the scenario file). */
export async function loadFixture(scenarioPath: string): Promise<{ scenario: Scenario; script: AdapterScript }> {
  const parsed = ScenarioSchema.safeParse(await readJson(scenarioPath));
  if (!parsed.success) throw new FixtureError(issues(scenarioPath, parsed.error));
  const scriptPath = join(dirname(scenarioPath), parsed.data.adapterScript);
  const script = AdapterScriptSchema.safeParse(await readJson(scriptPath));
  if (!script.success) throw new FixtureError(issues(scriptPath, script.error));
  return { scenario: parsed.data, script: script.data };
}

export async function main(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      out: { type: 'string' },
      'to-panel': { type: 'boolean', default: false },
      'save-state': { type: 'boolean', default: false },
      'restart-at': { type: 'string' },
      quiet: { type: 'boolean', default: false },
    },
  });
  const scenarioPath = positionals[0];
  if (scenarioPath === undefined) {
    console.error(USAGE);
    return 1;
  }
  try {
    const { scenario, script } = await loadFixture(scenarioPath);
    const outDir = values.out ?? join('out', scenario.name);
    const restartAt = values['restart-at'];
    const persist = values['save-state'] || restartAt !== undefined;
    if (persist) await mkdir(outDir, { recursive: true }); // the JsonFileStore saves from the first event on
    const result = await runScenario(scenario, script, {
      ...(persist ? { store: new JsonFileStore(join(outDir, 'state.json')) } : {}),
      ...(restartAt !== undefined ? { restartAt } : {}),
    });
    if (!values.quiet) {
      const base = Math.floor((scenario.events[0]?.receivedAtMs ?? 0) / 60_000) * 60_000;
      for (const a of result.audit) console.log(auditLine(a, base));
    }
    const files = await writeExports(outDir, result);
    if (values['to-panel'])
      files.push(await copyToPanel(join(outDir, 'snapshot.json'), join(REPO_ROOT, 'apps/panel/public')));
    const s = result.snapshot;
    console.log(
      `\nreplay ok: ${scenario.events.length} fixture events, ${result.trace.length} handled, ${result.commands.length} commands, ` +
        `mode ${s.mode}, filled buys ${s.quota.filledBuysToday}/${s.quota.max}\nwrote ${files.join(', ')}`,
    );
    return 0;
  } catch (err) {
    if (err instanceof InvariantViolation) {
      console.error(`INVARIANT VIOLATION ${err.message}`);
      return 2;
    }
    console.error((err as Error).message);
    return 1;
  }
}

const invoked = process.argv[1];
if (invoked !== undefined && import.meta.url === pathToFileURL(resolve(invoked)).href) {
  process.exitCode = await main(process.argv.slice(2));
}
