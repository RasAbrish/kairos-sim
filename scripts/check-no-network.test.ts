import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { scan, stripComments } from './check-no-network.mjs';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const tmpRoots: string[] = [];

function fakeRepo(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'kairos-nonet-'));
  tmpRoots.push(root);
  for (const [rel, body] of Object.entries(files)) {
    const path = join(root, rel);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, body);
  }
  return root;
}

afterEach(() => {
  for (const root of tmpRoots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('check:no-network guard', () => {
  it('the real repo is clean', () => {
    expect(scan(repoRoot)).toEqual([]);
  });

  it('flags network imports, network globals and non-determinism in engine src', () => {
    const root = fakeRepo({
      'packages/engine/src/core/bad.ts': [
        "import http from 'node:http';",
        "import { get } from 'https';",
        "const ws = require('ws');",
        "await import('axios');",
        "fetch('https://example.invalid');",
        'const t = Date.now();',
        'const d = new Date();',
        'const r = Math.random();',
        'setTimeout(() => {}, 10);',
      ].join('\n'),
      'apps/replay/src/cli.ts': "import net from 'net';",
      '.env': 'SECRET=1',
    });
    const rules = scan(root).map((f) => `${f.file}:${f.line}:${f.rule}`);
    expect(rules).toEqual(
      expect.arrayContaining([
        'packages/engine/src/core/bad.ts:1:net-import',
        'packages/engine/src/core/bad.ts:2:net-import',
        'packages/engine/src/core/bad.ts:3:net-require',
        'packages/engine/src/core/bad.ts:4:net-dynamic-import',
        'packages/engine/src/core/bad.ts:5:fetch',
        'packages/engine/src/core/bad.ts:6:date-now',
        'packages/engine/src/core/bad.ts:7:new-date-no-arg',
        'packages/engine/src/core/bad.ts:8:math-random',
        'packages/engine/src/core/bad.ts:9:timer',
        'apps/replay/src/cli.ts:1:net-import',
        '.env:0:env-file',
      ]),
    );
  });

  it('ignores comments, deterministic Date use, lookalike modules, and determinism outside engine src', () => {
    const root = fakeRepo({
      'packages/engine/src/core/ok.ts': [
        '// never call fetch() or Date.now() here',
        '/* import http from "node:http" */',
        "import { readFile } from 'node:fs/promises';",
        "import { httpish } from './httpish.ts';",
        'const day = new Date(1767268800000).toISOString();',
      ].join('\n'),
      'packages/engine/test/clock.test.ts': 'const t = Date.now();',
      'apps/panel/src/api.ts': "fetch('/snapshot.json');",
    });
    expect(scan(root)).toEqual([]);
  });

  it('stripComments keeps strings and line count', () => {
    const src = "const a = '// not a comment'; // real\n/* x\ny */ const b = 1;";
    const out = stripComments(src);
    expect(out).toContain("'// not a comment'");
    expect(out).not.toContain('real');
    expect(out.split('\n')).toHaveLength(3);
  });
});
