#!/usr/bin/env node
/**
 * Stage a minimal, clean app directory for electron-builder (build/app).
 *
 * Why: the repo root is an ESM package with dev tooling; the packaged desktop app needs only
 * the Electron main process, Megalomanic's own source (zero runtime deps), and electron-updater.
 * Staging keeps installers small and avoids bundling the build toolchain's node_modules.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'build', 'app');
const rootPkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const updaterRange = rootPkg.devDependencies['electron-updater'];

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

const copy = (rel) => {
  const from = path.join(root, rel);
  if (!fs.existsSync(from)) return;
  fs.cpSync(from, path.join(out, rel), { recursive: true });
};
for (const d of ['bin', 'src', 'ui']) copy(d);
for (const f of ['LICENSE', 'README.md', 'PRIVACY.md', 'THIRD_PARTY_NOTICES.md']) copy(f);
fs.mkdirSync(path.join(out, 'electron'), { recursive: true });
for (const f of ['main.cjs', 'preload.cjs']) fs.copyFileSync(path.join(root, 'electron', f), path.join(out, 'electron', f));
fs.cpSync(path.join(root, 'electron', 'assets'), path.join(out, 'electron', 'assets'), {
  recursive: true,
  filter: (src) => !/icon-(1024|512).png$/.test(src),
});

// No "type": main is CommonJS; Megalomanic's own files are .mjs so they stay ESM regardless.
fs.writeFileSync(
  path.join(out, 'package.json'),
  JSON.stringify(
    {
      name: 'megalomanic-desktop',
      productName: 'Megalomanic',
      version: rootPkg.version,
      description: rootPkg.description,
      author: rootPkg.author,
      license: rootPkg.license,
      main: 'electron/main.cjs',
      dependencies: { 'electron-updater': updaterRange },
    },
    null,
    2,
  ),
);

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const r = spawnSync(npm, ['install', '--omit=dev', '--no-audit', '--no-fund', '--package-lock=false'], {
  cwd: out,
  stdio: 'inherit',
  shell: process.platform === 'win32',
});
if (r.status !== 0) {
  console.error('npm install failed while staging the app');
  process.exit(1);
}
console.log(`Staged desktop app -> ${path.relative(root, out)}`);
