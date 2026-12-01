#!/usr/bin/env node
/**
 * Static guard for two CLAUDE.md hard rules:
 *  1. NO network at runtime in `packages/` or `apps/replay` (imports of network modules / network globals).
 *  2. NO non-determinism in engine source (`Date.now()`, argument-less `new Date()`, `Math.random()`, timers).
 * Also fails if any `.env*` file exists in the repo.
 *
 * Comments are stripped before matching (string literals are kept, because import specifiers live in strings).
 * Usage: node scripts/check-no-network.mjs   → exit 0 clean, exit 1 with one line per finding.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SOURCE_EXT = /\.(?:[cm]?[jt]s|tsx|jsx)$/;
const SKIP_DIRS = new Set(['node_modules', 'dist', 'coverage', '.vite', '.git']);

const NET_MODULES = ['http', 'https', 'http2', 'net', 'tls', 'dgram', 'ws', 'axios', 'undici', 'node-fetch', 'got'];
const netModuleAlt = NET_MODULES.map((m) => m.replace('-', '\\-')).join('|');
const NET_SPECIFIER = `['"](?:node:)?(?:${netModuleAlt})(?:/[^'"]*)?['"]`;

/** @type {Array<{ id: string, scope: 'network' | 'determinism', re: RegExp }>} */
export const RULES = [
  { id: 'net-import', scope: 'network', re: new RegExp(`\\bfrom\\s*${NET_SPECIFIER}`) },
  { id: 'net-import-bare', scope: 'network', re: new RegExp(`\\bimport\\s*${NET_SPECIFIER}`) },
  { id: 'net-dynamic-import', scope: 'network', re: new RegExp(`\\bimport\\s*\\(\\s*${NET_SPECIFIER}`) },
  { id: 'net-require', scope: 'network', re: new RegExp(`\\brequire\\s*\\(\\s*${NET_SPECIFIER}`) },
  { id: 'fetch', scope: 'network', re: /\bfetch\s*\(/ },
  { id: 'xhr', scope: 'network', re: /\bXMLHttpRequest\b/ },
  { id: 'websocket', scope: 'network', re: /\bWebSocket\b/ },
  { id: 'event-source', scope: 'network', re: /\bEventSource\b/ },
  { id: 'date-now', scope: 'determinism', re: /\bDate\.now\s*\(/ },
  { id: 'new-date-no-arg', scope: 'determinism', re: /\bnew\s+Date\s*\(\s*\)/ },
  { id: 'math-random', scope: 'determinism', re: /\bMath\.random\s*\(/ },
  { id: 'timer', scope: 'determinism', re: /\b(?:setTimeout|setInterval|setImmediate)\s*\(/ },
  { id: 'perf-now', scope: 'determinism', re: /\bperformance\.now\s*\(/ },
  { id: 'random-uuid', scope: 'determinism', re: /\brandomUUID\s*\(/ },
];

/**
 * Replace comments with spaces (newlines kept so line numbers stay correct). Strings are preserved.
 * Approximation: regex literals containing quote characters or `//` may confuse it; none exist in this repo.
 * @param {string} src
 * @returns {string}
 */
export function stripComments(src) {
  let out = '';
  let i = 0;
  /** @type {string | null} */
  let quote = null;
  while (i < src.length) {
    const c = src[i];
    const n = src[i + 1];
    if (quote) {
      out += c;
      if (c === '\\') {
        out += n ?? '';
        i += 2;
        continue;
      }
      if (c === quote) quote = null;
      i += 1;
    } else if (c === '/' && n === '/') {
      while (i < src.length && src[i] !== '\n') {
        out += ' ';
        i += 1;
      }
    } else if (c === '/' && n === '*') {
      const end = src.indexOf('*/', i + 2);
      const stop = end === -1 ? src.length : end + 2;
      out += src.slice(i, stop).replace(/[^\n]/g, ' ');
      i = stop;
    } else {
      if (c === "'" || c === '"' || c === '`') quote = c;
      out += c;
      i += 1;
    }
  }
  return out;
}

/**
 * @param {string} dir
 * @param {(path: string) => void} visit
 */
function walk(dir, visit) {
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return;
  }
  for (const name of entries) {
    if (SKIP_DIRS.has(name)) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, visit);
    else visit(path);
  }
}

/** @param {string} relPath  posix-style path relative to repo root */
const isEngineSource = (relPath) => relPath.startsWith('packages/engine/src/');

/**
 * Scan a repo root. Returns findings; empty array means clean.
 * @param {string} root
 * @returns {Array<{ file: string, line: number, rule: string, text: string }>}
 */
export function scan(root) {
  /** @type {Array<{ file: string, line: number, rule: string, text: string }>} */
  const findings = [];
  for (const sub of ['packages', join('apps', 'replay')]) {
    walk(join(root, sub), (path) => {
      if (!SOURCE_EXT.test(path)) return;
      const rel = relative(root, path).split(sep).join('/');
      const lines = stripComments(readFileSync(path, 'utf8')).split('\n');
      lines.forEach((text, idx) => {
        for (const rule of RULES) {
          if (rule.scope === 'determinism' && !isEngineSource(rel)) continue;
          if (rule.re.test(text)) findings.push({ file: rel, line: idx + 1, rule: rule.id, text: text.trim() });
        }
      });
    });
  }
  walk(root, (path) => {
    const name = path.split(sep).pop() ?? '';
    if (name === '.env' || name.startsWith('.env.')) {
      findings.push({ file: relative(root, path), line: 0, rule: 'env-file', text: 'secrets file present' });
    }
  });
  return findings;
}

function main() {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const findings = scan(root);
  if (findings.length === 0) {
    console.log(
      'check:no-network OK: no network modules/globals in packages/ or apps/replay, no non-determinism in engine src, no .env files',
    );
    return;
  }
  for (const f of findings) console.error(`${f.file}:${f.line}  [${f.rule}]  ${f.text}`);
  console.error(`check:no-network FAILED with ${findings.length} finding(s)`);
  process.exitCode = 1;
}

const invokedPath = process.argv[1];
if (invokedPath && import.meta.url === pathToFileURL(invokedPath).href) main();
