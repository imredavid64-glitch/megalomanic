import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

/** Everything Megalomanic owns lives under one directory, separate from any other tool's config. */
export function homeDir() {
  return process.env.MEGALOMANIC_HOME || path.join(os.homedir(), '.megalomanic');
}

export function paths() {
  const root = homeDir();
  return {
    root,
    state: path.join(root, 'state.json'),
    secrets: path.join(root, 'secrets.json'),
    tools: path.join(root, 'tools'), // private npm prefix (OmniRoute, Claude Code if we install it)
    omnirouteData: path.join(root, 'omniroute-data'), // OmniRoute DATA_DIR, isolated from ~/.omniroute
    logs: path.join(root, 'logs'),
    bin: path.join(root, 'bin'),
    pid: path.join(root, 'omniroute.pid'),
  };
}

export function ensureDirs() {
  const p = paths();
  for (const d of [p.root, p.tools, p.omnirouteData, p.logs, p.bin]) {
    fs.mkdirSync(d, { recursive: true });
  }
  return p;
}
