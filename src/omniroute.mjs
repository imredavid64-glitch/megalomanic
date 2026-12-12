import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { paths, ensureDirs } from './paths.mjs';
import { loadSecrets, saveSecrets, loadState, updateState } from './state.mjs';
import { findOmniroute } from './system.mjs';
import { freePort, sleep, timedFetch, redact } from './util.mjs';

export const base = (port) => `http://127.0.0.1:${port}`;

async function ping(port) {
  try {
    const r = await timedFetch(`${base(port)}/api/health/ping`, {}, 2000);
    return r.ok;
  } catch {
    return false;
  }
}

function pidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function readPid() {
  try {
    return Number(fs.readFileSync(paths().pid, 'utf8')) || null;
  } catch {
    return null;
  }
}

let child = null; // set only when this process started the gateway

/**
 * Start (or reuse) Megalomanic's private OmniRoute. Always loopback-only, always
 * requires an API key, always uses its own data dir + a port that is free right now,
 * so it can never collide with or read another OmniRoute install.
 * Returns { port, started }.
 */
export async function startGateway(log = () => {}) {
  const entry = findOmniroute();
  if (!entry) throw new Error('OmniRoute is not installed yet.');
  const p = ensureDirs();
  const secrets = loadSecrets({ create: true });
  const st = loadState();

  // Reuse our own already-running gateway.
  if (st.port && readPid() && pidAlive(readPid()) && (await ping(st.port))) {
    return { port: st.port, started: false };
  }

  const port = await freePort(st.port || 20228);
  updateState({ port });
  log(`Starting the gateway on 127.0.0.1:${port}…`);

  const logFile = path.join(p.logs, 'omniroute.log');
  const out = fs.openSync(logFile, 'a');
  child = spawn(process.execPath, [entry, 'serve', '--no-open', '--no-tray', '--port', String(port)], {
    cwd: p.tools,
    env: {
      ...process.env,
      DATA_DIR: p.omnirouteData,
      // Don't read the user's own ~/.omniroute/.env (or a repo .env): stay fully isolated.
      OMNIROUTE_CLI_SKIP_DEFAULT_DATA_ENV: '1',
      OMNIROUTE_CLI_SKIP_REPO_ENV: '1',
      PORT: String(port),
      OMNIROUTE_SERVER_HOST: '127.0.0.1',
      REQUIRE_API_KEY: 'true',
      INITIAL_PASSWORD: secrets.password,
      JWT_SECRET: secrets.jwtSecret,
      API_KEY_SECRET: secrets.apiKeySecret,
    },
    stdio: ['ignore', out, out],
    windowsHide: true,
  });
  fs.writeFileSync(p.pid, String(child.pid));
  let exited = null;
  child.on('exit', (code) => {
    exited = code;
  });

  // First start is slow (≈1 min on a laptop); allow up to 4 minutes.
  for (let i = 0; i < 480; i++) {
    if (exited !== null) {
      throw new Error(`The gateway exited during startup (code ${exited}). See ${logFile}`);
    }
    if (await ping(port)) return { port, started: true };
    await sleep(500);
  }
  stopGateway();
  throw new Error(`The gateway did not become ready in time. See ${logFile}`);
}

export function stopGateway() {
  const pid = child?.pid || readPid();
  if (pid && pidAlive(pid)) {
    try {
      process.platform === 'win32'
        ? spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
        : process.kill(pid, 'SIGTERM');
    } catch {}
  }
  child = null;
  try {
    fs.rmSync(paths().pid, { force: true });
  } catch {}
}

export function gatewayStartedByUs() {
  return !!child;
}

/** Minimal management-API client (cookie session). */
export class Gateway {
  constructor(port, secrets) {
    this.port = port;
    this.secrets = secrets;
    this.cookie = '';
  }

  async #fetch(method, route, body, headers = {}) {
    const r = await timedFetch(
      `${base(this.port)}${route}`,
      {
        method,
        headers: {
          ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
          ...(this.cookie ? { cookie: this.cookie } : {}),
          ...headers,
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      },
      60000
    );
    const text = await r.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {}
    return { r, status: r.status, ok: r.ok, json, text };
  }

  async login() {
    const res = await this.#fetch('POST', '/api/auth/login', { password: this.secrets.password });
    if (!res.ok) throw new Error(`Gateway login failed (${res.status}). ${redact(res.text.slice(0, 200), [this.secrets.password])}`);
    const raw = res.r.headers.getSetCookie?.() ?? [res.r.headers.get('set-cookie')].filter(Boolean);
    this.cookie = raw.map((c) => c.split(';')[0]).join('; ');
    if (!this.cookie) throw new Error('Gateway login gave no session cookie.');
  }

  async call(method, route, body) {
    const res = await this.#fetch(method, route, body);
    return res;
  }

  async #findConnection(provider, name) {
    const list = await this.listProviders();
    return (list?.connections || []).find((c) => c.provider === provider && c.name === name) || null;
  }

  /**
   * Create (or update, so re-running setup is safe) a provider connection, check the key
   * with the gateway's own validator, and activate it. New connections start inactive.
   * Returns { id, warning? }. A key the provider rejects throws (and a brand-new connection is removed).
   */
  async addProvider({ provider, apiKey, name, extra = {}, skipTest = false }) {
    const existing = await this.#findConnection(provider, name);
    const res = existing
      ? await this.#fetch('PUT', `/api/providers/${encodeURIComponent(existing.id)}`, { apiKey, ...extra })
      : await this.#fetch('POST', '/api/providers', { provider, apiKey, name, ...extra });
    if (!res.ok) throw new Error(`${provider}: ${redact(errText(res), [apiKey])}`);
    const id = res.json?.connection?.id || existing?.id;
    if (!id) throw new Error(`${provider}: the gateway did not return a connection id.`);

    const t = skipTest ? null : await this.#fetch('POST', `/api/providers/${encodeURIComponent(id)}/test`);
    const d = t?.json || {};
    const rejected = d.valid === false && (d.diagnosis?.type === 'upstream_auth_error' || /invalid api key|unauthor/i.test(String(d.error || '')));
    if (rejected) {
      if (!existing) await this.#fetch('DELETE', `/api/providers/${encodeURIComponent(id)}`);
      throw new Error('The provider rejected this key (invalid API key). Check that you copied the whole key.');
    }
    const act = await this.#fetch('PUT', `/api/providers/${encodeURIComponent(id)}`, { isActive: true });
    if (!act.ok) throw new Error(`${provider}: could not activate the connection (${errText(act)})`);
    const warning = d.valid === false ? `Could not fully verify the key (${redact(String(d.error || 'unknown'), [apiKey]).slice(0, 120)}); it was saved anyway.` : undefined;
    return { id, warning };
  }

  /** Connect the local Ollama server. No key is needed; the gateway wants a placeholder. */
  async addLocalOllama(baseUrl = 'http://127.0.0.1:11434') {
    return this.addProvider({
      provider: 'ollama-local',
      apiKey: 'ollama',
      name: 'megalomanic-ollama',
      extra: { providerSpecificData: { baseUrl } },
      skipTest: true,
    });
  }

  async listProviders() {
    const res = await this.#fetch('GET', '/api/providers');
    if (!res.ok) throw new Error(`Could not list providers (${res.status})`);
    return res.json;
  }

  async createClientKey(name) {
    const res = await this.#fetch('POST', '/api/keys', { name });
    if (!res.ok) throw new Error(`Could not create the client key: ${errText(res)}`);
    const key = findSecretString(res.json);
    if (!key) throw new Error('The gateway did not return a client key.');
    return key;
  }

  async upsertCombo({ name, models, strategy = 'priority' }) {
    let res = await this.#fetch('POST', '/api/combos', { name, models, strategy });
    if (res.ok) return res.json;
    // Already exists → find it and replace its model list.
    const list = await this.#fetch('GET', '/api/combos');
    const arr = Array.isArray(list.json) ? list.json : list.json?.combos || list.json?.data || [];
    const existing = arr.find((c) => c.name === name);
    if (existing?.id) {
      res = await this.#fetch('PUT', `/api/combos/${encodeURIComponent(existing.id)}`, { name, models, strategy });
      if (res.ok) return res.json;
    }
    throw new Error(`Could not save the model combo: ${errText(res)}`);
  }

  /** Models the gateway will actually route, via its OpenAI-compatible list. */
  async listRoutableModels(clientKey) {
    const res = await this.#fetch('GET', '/v1/models', undefined, { authorization: `Bearer ${clientKey}` });
    if (!res.ok) throw new Error(`Could not list models (${res.status})`);
    return (res.json?.data || []).map((m) => m.id).filter(Boolean);
  }

  /** One real Anthropic-format request, exactly what Claude Code will send. */
  async testMessage(clientKey, model) {
    const res = await this.#fetch(
      'POST',
      '/v1/messages',
      { model, max_tokens: 512, messages: [{ role: 'user', content: 'Reply with the single word: ready' }] },
      { authorization: `Bearer ${clientKey}`, 'x-api-key': clientKey, 'anthropic-version': '2023-06-01' }
    );
    if (!res.ok) throw new Error(errText(res));
    const text = (res.json?.content || []).map((b) => b.text || '').join('').trim();
    return text || '(empty reply)';
  }
}

function errText(res) {
  const j = res.json;
  const msg = j?.error?.message || j?.error || j?.message || res.text || `HTTP ${res.status}`;
  return typeof msg === 'string' ? msg.slice(0, 300) : JSON.stringify(msg).slice(0, 300);
}

/** Response shape of /api/keys isn't contractually fixed; find the secret-looking string. */
export function findSecretString(obj, depth = 0) {
  if (obj == null || depth > 4) return null;
  if (typeof obj === 'string') return /^sk-[A-Za-z0-9_\-.]{8,}$/.test(obj) ? obj : null;
  if (typeof obj === 'object') {
    for (const k of ['key', 'apiKey', 'api_key', 'token']) {
      if (typeof obj[k] === 'string' && obj[k].length >= 8 && !obj[k].includes('*')) return obj[k];
    }
    for (const v of Object.values(obj)) {
      const f = findSecretString(v, depth + 1);
      if (f) return f;
    }
  }
  return null;
}

export async function connect(port) {
  const secrets = loadSecrets({ create: true });
  const gw = new Gateway(port, secrets);
  await gw.login();
  return { gw, secrets, saveSecrets };
}
