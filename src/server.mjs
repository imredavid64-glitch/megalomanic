import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { detectSystem, claudeVersion } from './system.mjs';
import { loadState, updateState, loadSecrets } from './state.mjs';
import { LOCAL_MODELS, derivedName, isValidTag, contextFor } from './models.mjs';
import { publicCatalog, sanitizeProviderInput } from './providers.mjs';
import { installOllama, installClaude, installOmniroute } from './install.mjs';
import { ensureOllamaRunning, pullModel, createDerived, smokeChat, hasModel } from './ollama.mjs';
import { configureGateway, testGateway, closeGatewayIfOurs } from './configure.mjs';
import { startGateway, connect } from './omniroute.mjs';
import { addDesktopShortcut, openClaudeInTerminal } from './launcher.mjs';
import { randomToken, IS_WIN, IS_MAC } from './util.mjs';
import os from 'node:os';

const UI_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'ui');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};
const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

function readJson(req, limit = 256 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(Object.assign(new Error('Request too large'), { status: 413 }));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(Object.assign(new Error('Invalid JSON'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function json(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

/** Open a URL in the user's default browser. */
export function openBrowser(url) {
  try {
    if (IS_WIN) spawn('cmd.exe', ['/c', 'start', '""', url.replace(/&/g, '^&')], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    else if (IS_MAC) spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    else spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
    return true;
  } catch {
    return false;
  }
}

/**
 * Start the local wizard server. Binds to loopback only. Every /api request must carry the
 * per-run token and a loopback Host/Origin, so other websites and other machines can't drive it.
 */
export async function startServer({ port = 0, onShutdown } = {}) {
  const token = randomToken(24);
  let busy = null; // name of the running step, if any
  let actualPort = 0;

  const hostOk = (req) => {
    const h = (req.headers.host || '').toLowerCase();
    return h === `127.0.0.1:${actualPort}` || h === `localhost:${actualPort}`;
  };
  const originOk = (req) => {
    const o = req.headers.origin;
    if (!o) return true; // same-origin GET/fetch from our page may omit it; token still required
    return o === `http://127.0.0.1:${actualPort}` || o === `http://localhost:${actualPort}`;
  };

  function stream(res, fn, name) {
    if (busy) return json(res, 409, { error: `Another step is still running (${busy}). Please wait for it to finish.` });
    busy = name;
    res.writeHead(200, { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
    let open = true;
    res.on('close', () => (open = false));
    const send = (o) => open && res.write(JSON.stringify(o) + '\n');
    const log = (m) => send({ type: 'log', message: String(m) });
    const progress = (p) => send({ type: 'progress', ...p });
    Promise.resolve()
      .then(() => fn({ log, progress }))
      .then((result) => send({ type: 'done', ...(result || {}) }))
      .catch((e) => send({ type: 'error', message: e?.message || String(e) }))
      .finally(() => {
        busy = null;
        if (open) res.end();
      });
  }

  async function statusPayload() {
    const sys = await detectSystem();
    const st = loadState();
    return {
      system: sys,
      state: { steps: st.steps, localModel: st.localModel, providers: st.providers || [] },
      catalog: publicCatalog(),
      localModels: LOCAL_MODELS,
      claudeVersion: sys.claude.installed ? claudeVersion() : null,
      busy,
    };
  }

  async function route(req, res, url) {
    const p = url.pathname;
    if (req.method === 'GET' && p === '/api/status') return json(res, 200, await statusPayload());

    if (req.method !== 'POST') return json(res, 404, { error: 'Not found' });
    if (!/^application\/json/i.test(req.headers['content-type'] || '')) {
      return json(res, 415, { error: 'Expected application/json' });
    }
    const body = await readJson(req);

    if (p === '/api/step/install') {
      const what = body.what;
      const fns = { ollama: installOllama, claude: installClaude, omniroute: installOmniroute };
      if (!fns[what]) return json(res, 400, { error: 'Unknown component' });
      return stream(res, async ({ log }) => {
        const r = await fns[what](log);
        if (!r.ok && !r.manual) throw new Error(r.message);
        if (r.ok) updateState({ steps: { ...loadState().steps, [`install_${what}`]: true } });
        return r;
      }, `install ${what}`);
    }

    if (p === '/api/step/model') {
      const tag = body.tag;
      if (!isValidTag(tag) || !LOCAL_MODELS.some((m) => m.tag === tag)) return json(res, 400, { error: 'Unknown model' });
      return stream(res, async ({ log, progress }) => {
        await ensureOllamaRunning(log);
        log(`Downloading ${tag}. This can take a while; you can leave this window open.`);
        let last = '';
        await pullModel(tag, (ev) => {
          progress(ev);
          if (ev.status && ev.status !== last && ev.percent == null) log(ev.status);
          last = ev.status;
        });
        const ram = os.totalmem() / 1024 ** 3;
        const derived = derivedName(tag);
        log(`Preparing ${derived} with a larger context window for Claude Code…`);
        await createDerived(derived, tag, contextFor(ram));
        log('Checking that the model answers…');
        const reply = await smokeChat(derived);
        updateState({ localModel: derived, steps: { ...loadState().steps, model: true } });
        return { model: derived, reply };
      }, 'model');
    }

    if (p === '/api/step/configure') {
      let providers;
      try {
        providers = sanitizeProviderInput(body.providers || []);
      } catch (e) {
        return json(res, 400, { error: e.message });
      }
      const st = loadState();
      const useLocal = !!st.localModel && body.useLocal !== false;
      if (!providers.length && !useLocal) {
        return json(res, 400, { error: 'Add at least one provider key, or install a local model first.' });
      }
      return stream(res, async ({ log }) => {
        const r = await configureGateway({ providers, localModel: useLocal ? st.localModel : null, log });
        return r;
      }, 'configure');
    }

    if (p === '/api/step/test') {
      return stream(res, async ({ log }) => testGateway(log), 'test');
    }

    if (p === '/api/launch') {
      const ok = openClaudeInTerminal();
      return json(res, ok ? 200 : 500, ok ? { ok: true } : { error: 'Could not open a terminal. Use the launcher on your Desktop, or run: megalomanic launch' });
    }
    if (p === '/api/shortcut') {
      const dest = addDesktopShortcut();
      return json(res, 200, { ok: !!dest, path: dest });
    }
    if (p === '/api/shutdown') {
      json(res, 200, { ok: true });
      setTimeout(() => shutdown(), 150);
      return;
    }

    if (p === '/api/health/providers') {
      return stream(res, async ({ log }) => {
        const secrets = loadSecrets();
        if (!secrets?.clientKey) {
          return { providers: [] };
        }
        const { port } = await startGateway(log);
        const { gw } = await connect(port);
        const list = await gw.listProviders();
        const connections = (list?.connections || []).filter((c) => c.isActive);
        const results = [];
        for (const c of connections) {
          log(`Testing ${c.provider} (${c.name})…`);
          const start = Date.now();
          try {
            const t = await gw.call('POST', `/api/providers/${encodeURIComponent(c.id)}/test`);
            const d = t.json || {};
            results.push({
              id: c.id,
              provider: c.provider,
              name: c.name,
              status: d.valid === true ? 'ok' : d.valid === false ? 'error' : 'unknown',
              latencyMs: Date.now() - start,
              lastTested: new Date().toISOString(),
              message: d.error || (d.valid === true ? 'OK' : 'Could not verify'),
            });
          } catch (e) {
            results.push({
              id: c.id,
              provider: c.provider,
              name: c.name,
              status: 'error',
              latencyMs: Date.now() - start,
              lastTested: new Date().toISOString(),
              message: e.message?.slice(0, 200),
            });
          }
        }
        return { providers: results };
      }, 'health');
    }

    return json(res, 404, { error: 'Not found' });
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      if (!hostOk(req)) return json(res, 403, { error: 'Bad host' });

      if (url.pathname.startsWith('/api/')) {
        if (!originOk(req)) return json(res, 403, { error: 'Bad origin' });
        if (req.headers['x-megalomanic-token'] !== token) return json(res, 401, { error: 'Missing or wrong session token. Reopen Megalomanic.' });
        return await route(req, res, url);
      }

      if (req.method !== 'GET') return json(res, 405, { error: 'Method not allowed' });
      const rel = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
      const file = path.resolve(UI_DIR, rel);
      if (!file.startsWith(UI_DIR + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
        return json(res, 404, { error: 'Not found' });
      }
      res.writeHead(200, {
        'content-type': MIME[path.extname(file)] || 'application/octet-stream',
        'cache-control': 'no-store',
        'content-security-policy': CSP,
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'no-referrer',
        'x-frame-options': 'DENY',
      });
      fs.createReadStream(file).pipe(res);
    } catch (e) {
      if (!res.headersSent) json(res, e.status || 500, { error: e.message || 'Server error' });
      else res.end();
    }
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  actualPort = server.address().port;

  function shutdown() {
    closeGatewayIfOurs();
    server.close();
    server.closeAllConnections?.();
    onShutdown?.();
  }

  return { server, port: actualPort, token, url: `http://127.0.0.1:${actualPort}/?t=${token}`, shutdown };
}
