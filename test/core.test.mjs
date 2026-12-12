import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';

process.env.MEGALOMANIC_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-test-'));

const { recommendModel, derivedName, isValidTag, contextFor } = await import('../src/models.mjs');
const { sanitizeProviderInput, suggestModels, publicCatalog } = await import('../src/providers.mjs');
const { redact } = await import('../src/util.mjs');
const { nodeOk } = await import('../src/system.mjs');
const { findSecretString } = await import('../src/omniroute.mjs');
const { buildClaudeEnv } = await import('../src/launcher.mjs');
const { loadSecrets, loadState, updateState } = await import('../src/state.mjs');
const { startServer } = await import('../src/server.mjs');

test('recommendModel scales with RAM and disk', () => {
  assert.equal(recommendModel(4, 100), 'qwen3:1.7b');
  assert.equal(recommendModel(8, 100), 'qwen3:4b');
  assert.equal(recommendModel(16, 100), 'qwen3:8b');
  assert.equal(recommendModel(32, 100), 'qwen3:14b');
  assert.equal(recommendModel(64, 100), 'qwen4:35b-a3b');
  assert.equal(recommendModel(64, 20), 'qwen3:14b', 'not enough disk for the 37 GB model');
  assert.equal(recommendModel(2, 1), 'qwen3:1.7b', 'never returns nothing');
});

test('context size and derived names', () => {
  assert.equal(contextFor(8), 16384);
  assert.equal(contextFor(16), 32768);
  assert.equal(derivedName('qwen3:8b'), 'megalomanic-qwen3-8b');
  assert.equal(derivedName('qwen4:35b-a3b'), 'megalomanic-qwen4-35b-a3b');
});

test('isValidTag rejects junk', () => {
  assert.ok(isValidTag('qwen3:8b'));
  assert.ok(!isValidTag('qwen3:8b; rm -rf /'));
  assert.ok(!isValidTag('../x'));
  assert.ok(!isValidTag(''));
  assert.ok(!isValidTag(5));
});

test('sanitizeProviderInput validates and drops blanks/duplicates', () => {
  const out = sanitizeProviderInput([
    { id: 'openai', apiKey: '  sk-abcdefghijk ' },
    { id: 'groq', apiKey: '' },
    { id: 'openai', apiKey: 'sk-second-duplicate' },
  ]);
  assert.deepEqual(out, [{ id: 'openai', apiKey: 'sk-abcdefghijk' }]);
  assert.throws(() => sanitizeProviderInput([{ id: 'evil', apiKey: 'sk-abcdefghijk' }]), /Unknown provider/);
  assert.throws(() => sanitizeProviderInput([{ id: 'openai', apiKey: 'has space inside' }]), /doesn't look right/);
  assert.throws(() => sanitizeProviderInput([{ id: 'openai', apiKey: 'short' }]), /doesn't look right/);
  assert.throws(() => sanitizeProviderInput('nope'));
});

test('public catalog never carries regexes or secrets', () => {
  for (const p of publicCatalog()) {
    assert.equal(p.prefer, undefined);
    assert.ok(p.keyUrl.startsWith('https://'));
  }
  assert.doesNotThrow(() => JSON.stringify(publicCatalog()));
});

test('suggestModels picks by preference then falls back', () => {
  const all = ['anthropic/claude-haiku-9', 'anthropic/claude-sonnet-9', 'groq/some-model', 'openai/x'];
  assert.deepEqual(suggestModels(all, ['anthropic', 'groq', 'gemini']), ['anthropic/claude-sonnet-9', 'groq/some-model']);
});

test('redact removes secrets', () => {
  assert.equal(redact('key=sk-secret-123 ok', ['sk-secret-123']), 'key=*** ok');
});

test('nodeOk enforces the minimum', () => {
  assert.ok(nodeOk('22.22.2'));
  assert.ok(nodeOk('24.0.0'));
  assert.ok(!nodeOk('22.22.1'));
  assert.ok(!nodeOk('20.11.0'));
});

test('findSecretString finds the new key and ignores masked values', () => {
  assert.equal(findSecretString({ key: 'sk-abcdef123456', id: 'x' }), 'sk-abcdef123456');
  assert.equal(findSecretString({ data: { apiKey: 'sk-zzzzzzzz1234' } }), 'sk-zzzzzzzz1234');
  assert.equal(findSecretString({ key: 'sk-abc****1234' }), null);
});

test('buildClaudeEnv points Claude Code at the gateway and blanks the real key', () => {
  const e = buildClaudeEnv({ port: 20228, clientKey: 'sk-client', model: 'megalomanic' });
  assert.equal(e.ANTHROPIC_BASE_URL, 'http://127.0.0.1:20228');
  assert.equal(e.ANTHROPIC_AUTH_TOKEN, 'sk-client');
  assert.equal(e.ANTHROPIC_API_KEY, '');
  assert.equal(e.ANTHROPIC_MODEL, 'megalomanic');
});

test('state and secrets persist; secrets are generated once', () => {
  const a = loadSecrets({ create: true });
  const b = loadSecrets({ create: true });
  assert.equal(a.password, b.password);
  assert.ok(a.password.length >= 24);
  updateState({ localModel: 'x' });
  assert.equal(loadState().localModel, 'x');
  if (process.platform !== 'win32') {
    const mode = fs.statSync(path.join(process.env.MEGALOMANIC_HOME, 'secrets.json')).mode & 0o777;
    assert.equal(mode, 0o600);
  }
});

test('server: static UI is open, API needs token + sane Host/Origin, POST needs JSON', async () => {
  const { server, port, token, shutdown } = await startServer();
  const base = `http://127.0.0.1:${port}`;
  try {
    const home = await fetch(base + '/');
    assert.equal(home.status, 200);
    assert.match(home.headers.get('content-security-policy'), /default-src 'none'/);

    assert.equal((await fetch(base + '/api/status')).status, 401);
    assert.equal((await fetch(base + '/api/status', { headers: { 'x-megalomanic-token': 'wrong' } })).status, 401);

    const ok = await fetch(base + '/api/status', { headers: { 'x-megalomanic-token': token } });
    assert.equal(ok.status, 200);
    const j = await ok.json();
    assert.ok(j.catalog.length > 10 && j.system.ramGB > 0);

    const evilOrigin = await fetch(base + '/api/status', { headers: { 'x-megalomanic-token': token, origin: 'https://evil.example' } });
    assert.equal(evilOrigin.status, 403);

    // DNS-rebinding style Host header
    const http = await import('node:http');
    const status = await new Promise((resolve) => {
      const req = http.request({ host: '127.0.0.1', port, path: '/api/status', headers: { host: 'evil.example', 'x-megalomanic-token': token } }, (r) => {
        r.resume();
        resolve(r.statusCode);
      });
      req.end();
    });
    assert.equal(status, 403);

    const notJson = await fetch(base + '/api/step/test', { method: 'POST', headers: { 'x-megalomanic-token': token, 'content-type': 'text/plain' }, body: '{}' });
    assert.equal(notJson.status, 415);

    const badProv = await fetch(base + '/api/step/configure', {
      method: 'POST',
      headers: { 'x-megalomanic-token': token, 'content-type': 'application/json' },
      body: JSON.stringify({ providers: [{ id: 'nope', apiKey: 'sk-abcdefghij' }] }),
    });
    assert.equal(badProv.status, 400);

    const badModel = await fetch(base + '/api/step/model', {
      method: 'POST',
      headers: { 'x-megalomanic-token': token, 'content-type': 'application/json' },
      body: JSON.stringify({ tag: 'evil:model' }),
    });
    assert.equal(badModel.status, 400);

    // path traversal
    const trav = await fetch(base + '/..%2f..%2fpackage.json');
    assert.notEqual(trav.status, 200);
  } finally {
    server.close();
    server.closeAllConnections?.();
  }
});

test('server: health route streams NDJSON and reports no providers before setup', async () => {
  const { server, port, token } = await startServer();
  try {
    assert.ok(!loadSecrets()?.clientKey, 'precondition: setup has not been completed in the test home');
    const headers = { 'x-megalomanic-token': token, 'content-type': 'application/json' };
    // The UI used to GET this route, which 404s; it must be a streamed POST.
    const get = await fetch(`http://127.0.0.1:${port}/api/health/providers`, { headers: { 'x-megalomanic-token': token } });
    assert.equal(get.status, 404);

    const r = await fetch(`http://127.0.0.1:${port}/api/health/providers`, { method: 'POST', headers, body: '{}' });
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), /ndjson/);
    const events = (await r.text()).trim().split('\n').map((l) => JSON.parse(l));
    const done = events.find((e) => e.type === 'done');
    assert.ok(done, 'stream ends with a done event');
    assert.deepEqual(done.providers, []);
  } finally {
    server.close();
    server.closeAllConnections?.();
  }
});
