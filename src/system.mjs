import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { which, run, IS_WIN, IS_MAC, timedFetch } from './util.mjs';
import { paths } from './paths.mjs';
import { recommendModel, contextFor } from './models.mjs';

export const OLLAMA_URL = process.env.OLLAMA_HOST?.startsWith('http')
  ? process.env.OLLAMA_HOST
  : 'http://127.0.0.1:11434';

export const MIN_NODE = [22, 22, 2];

export function nodeOk(version = process.versions.node) {
  const [a, b, c] = version.split('.').map(Number);
  const [x, y, z] = MIN_NODE;
  if (a !== x) return a > x;
  if (b !== y) return b > y;
  return c >= z;
}

function ollamaExtraDirs() {
  if (IS_WIN) {
    return [path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Ollama')];
  }
  if (IS_MAC) return ['/usr/local/bin', '/opt/homebrew/bin', '/Applications/Ollama.app/Contents/Resources'];
  return ['/usr/local/bin', '/usr/bin'];
}

export function findOllama() {
  return which('ollama', ollamaExtraDirs());
}

/** Claude Code: a copy on PATH wins; otherwise the one Megalomanic installs privately. */
export function findClaude() {
  const bin = path.join(paths().tools, 'node_modules', '.bin');
  return which('claude', [bin, path.join(os.homedir(), '.local', 'bin')]);
}

export function findOmniroute() {
  const entry = path.join(paths().tools, 'node_modules', 'omniroute', 'bin', 'omniroute.mjs');
  return fs.existsSync(entry) ? entry : null;
}

export async function ollamaRunning() {
  try {
    const r = await timedFetch(`${OLLAMA_URL}/api/tags`, {}, 2500);
    return r.ok;
  } catch {
    return false;
  }
}

async function freeDiskGB(dir) {
  try {
    let probe = dir;
    while (!fs.existsSync(probe) && path.dirname(probe) !== probe) probe = path.dirname(probe);
    const s = await fs.promises.statfs(probe);
    return (s.bavail * s.bsize) / 1024 ** 3;
  } catch {
    return null;
  }
}

export async function detectSystem() {
  const totalRamGB = os.totalmem() / 1024 ** 3;
  const disk = await freeDiskGB(os.homedir());
  const ollamaPath = findOllama();
  const claudePath = findClaude();
  const hasNpm = !!which('npm');
  return {
    platform: process.platform,
    arch: process.arch,
    node: process.versions.node,
    nodeOk: nodeOk(),
    nodeRequired: MIN_NODE.join('.'),
    npm: hasNpm,
    ramGB: Math.round(totalRamGB * 10) / 10,
    freeDiskGB: disk == null ? null : Math.round(disk * 10) / 10,
    ollama: { installed: !!ollamaPath, path: ollamaPath, running: await ollamaRunning() },
    claude: { installed: !!claudePath, path: claudePath },
    omniroute: { installed: !!findOmniroute() },
    recommendedModel: recommendModel(totalRamGB, disk ?? Infinity),
    contextTokens: contextFor(totalRamGB),
  };
}

let versionCache = { path: null, value: null, pending: null };

/** Non-blocking: returns the cached version (or null) and warms the cache in the background. */
export function claudeVersion() {
  const p = findClaude();
  if (!p) return null;
  if (versionCache.path === p) return versionCache.value;
  if (!versionCache.pending) {
    versionCache.pending = run(p, ['--version'], { timeoutMs: 60000 })
      .then((r) => {
        versionCache = { path: p, value: r.code === 0 ? r.out.trim().split(/\r?\n/)[0] : null, pending: null };
      })
      .catch(() => {
        versionCache.pending = null;
      });
  }
  return null;
}

/** Blocking variant for the CLI: waits for the (slow on first run) version probe. */
export async function claudeVersionWait() {
  claudeVersion();
  await versionCache.pending;
  return versionCache.value;
}
