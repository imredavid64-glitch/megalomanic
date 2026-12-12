#!/usr/bin/env node
/**
 * Download the official Node.js runtime that ships inside the desktop installers, so users
 * never have to install Node/npm themselves. Verifies the SHA-256 from nodejs.org's SHASUMS256.txt.
 *
 *   node scripts/fetch-node.mjs                 # current platform/arch
 *   node scripts/fetch-node.mjs mac-arm64 mac-x64 win-x64 linux-x64
 *
 * Output: build/node/<target>/  (node.exe + npm on Windows; bin/node + lib/node_modules/npm elsewhere)
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const NODE_VERSION = '24.19.0'; // must satisfy MIN_NODE in src/system.mjs

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outRoot = path.join(root, 'build', 'node');
const cacheDir = path.join(root, 'build', '.node-cache');

const TARGETS = {
  'win-x64': { slug: 'win-x64', ext: 'zip' },
  'mac-arm64': { slug: 'darwin-arm64', ext: 'tar.gz' },
  'mac-x64': { slug: 'darwin-x64', ext: 'tar.gz' },
  'linux-x64': { slug: 'linux-x64', ext: 'tar.gz' },
};

function hostTarget() {
  const os = { win32: 'win', darwin: 'mac', linux: 'linux' }[process.platform];
  return `${os}-${process.arch}`;
}

async function download(url) {
  const r = await fetch(url, { redirect: 'follow' });
  if (!r.ok) throw new Error(`GET ${url} -> ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

async function fetchTarget(name) {
  const t = TARGETS[name];
  if (!t) throw new Error(`Unknown target "${name}". Use one of: ${Object.keys(TARGETS).join(', ')}`);
  const dest = path.join(outRoot, name);
  const marker = path.join(dest, '.node-version');
  if (fs.existsSync(marker) && fs.readFileSync(marker, 'utf8').trim() === NODE_VERSION) {
    console.log(`[${name}] Node ${NODE_VERSION} already present`);
    return;
  }

  const base = `https://nodejs.org/dist/v${NODE_VERSION}`;
  const file = `node-v${NODE_VERSION}-${t.slug}.${t.ext}`;
  fs.mkdirSync(cacheDir, { recursive: true });
  const archive = path.join(cacheDir, file);

  console.log(`[${name}] downloading ${file}`);
  const sums = (await download(`${base}/SHASUMS256.txt`)).toString('utf8');
  const line = sums.split('\n').find((l) => l.trim().endsWith(`  ${file}`));
  if (!line) throw new Error(`No checksum listed for ${file}`);
  const expected = line.trim().split(/\s+/)[0];

  let buf = fs.existsSync(archive) ? fs.readFileSync(archive) : null;
  if (!buf || crypto.createHash('sha256').update(buf).digest('hex') !== expected) {
    buf = await download(`${base}/${file}`);
    fs.writeFileSync(archive, buf);
  }
  const actual = crypto.createHash('sha256').update(buf).digest('hex');
  if (actual !== expected) throw new Error(`Checksum mismatch for ${file}: expected ${expected}, got ${actual}`);

  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });
  // bsdtar (Windows 10+, macOS) and GNU tar (Linux) both read these; --strip-components drops the versioned top folder.
  const args = t.ext === 'zip' ? ['-xf', archive, '-C', dest, '--strip-components=1'] : ['-xzf', archive, '-C', dest, '--strip-components=1'];
  // Use Windows' bundled bsdtar by absolute path: a GNU tar earlier on PATH (Git Bash) misreads 'C:' as a remote host.
  const tarBin = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
  const r = spawnSync(tarBin, args, { stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`tar failed extracting ${file}`);

  // Trim what an installer never needs.
  for (const junk of ['include', 'share', 'CHANGELOG.md', 'README.md']) fs.rmSync(path.join(dest, junk), { recursive: true, force: true });
  fs.writeFileSync(marker, NODE_VERSION);
  console.log(`[${name}] ready -> ${path.relative(root, dest)}`);
}

const wanted = process.argv.slice(2);
for (const name of wanted.length ? wanted : [hostTarget()]) await fetchTarget(name);
