import fs from 'node:fs';
import { paths, ensureDirs } from './paths.mjs';
import { randomToken, writeFileAtomic } from './util.mjs';

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

/** Non-secret progress, shown in the UI. */
export function loadState() {
  return readJson(paths().state, { steps: {}, localModel: null, comboName: 'megalomanic', port: null });
}

export function saveState(state) {
  ensureDirs();
  writeFileAtomic(paths().state, JSON.stringify(state, null, 2));
}

export function updateState(patch) {
  const s = loadState();
  const next = { ...s, ...patch, steps: { ...s.steps, ...(patch.steps || {}) } };
  saveState(next);
  return next;
}

/**
 * Gateway secrets: stable random values OmniRoute needs across restarts
 * (its own JWT/encryption secrets, the dashboard password, and the client key
 * Claude Code uses). Created locally, never transmitted, file mode 0600.
 * Provider API keys pasted by the user are NOT stored here.
 */
export function loadSecrets({ create = false } = {}) {
  const existing = readJson(paths().secrets, null);
  if (existing) return existing;
  if (!create) return null;
  const secrets = {
    password: randomToken(18),
    jwtSecret: randomToken(32),
    apiKeySecret: randomToken(32),
    clientKey: null,
  };
  ensureDirs();
  writeFileAtomic(paths().secrets, JSON.stringify(secrets, null, 2), 0o600);
  return secrets;
}

export function saveSecrets(secrets) {
  ensureDirs();
  writeFileAtomic(paths().secrets, JSON.stringify(secrets, null, 2), 0o600);
}
