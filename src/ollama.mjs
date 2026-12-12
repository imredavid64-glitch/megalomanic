import { spawn } from 'node:child_process';
import { OLLAMA_URL, ollamaRunning, findOllama } from './system.mjs';
import { sleep, timedFetch, formatBytes } from './util.mjs';

async function api(pathname, body, ms = 30000) {
  const r = await timedFetch(
    `${OLLAMA_URL}${pathname}`,
    body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) },
    ms
  );
  return r;
}

/** Start `ollama serve` in the background if nothing is listening. */
export async function ensureOllamaRunning(log = () => {}) {
  if (await ollamaRunning()) return true;
  const exe = findOllama();
  if (!exe) throw new Error('Ollama is not installed yet.');
  log('Starting Ollama…');
  const child = spawn(exe, ['serve'], { detached: true, stdio: 'ignore', windowsHide: true });
  child.unref();
  for (let i = 0; i < 40; i++) {
    await sleep(500);
    if (await ollamaRunning()) return true;
  }
  throw new Error('Ollama did not start. Try opening the Ollama app once, then press Retry.');
}

export async function listModels() {
  const r = await api('/api/tags', undefined, 8000);
  if (!r.ok) throw new Error(`Ollama returned ${r.status}`);
  const j = await r.json();
  return (j.models || []).map((m) => ({ name: m.name, size: m.size }));
}

export async function hasModel(name) {
  const want = name.includes(':') ? name : `${name}:latest`;
  return (await listModels()).some((m) => m.name === want || m.name === name);
}

/** Stream NDJSON from a POST endpoint. */
async function* ndjson(pathname, body) {
  const r = await timedFetch(
    `${OLLAMA_URL}${pathname}`,
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) },
    // no overall timeout: a 37 GB pull legitimately takes a long time
    24 * 3600 * 1000
  );
  if (!r.ok) {
    const t = await r.text().catch(() => '');
    throw new Error(`Ollama ${pathname} failed (${r.status}) ${t.slice(0, 200)}`);
  }
  const dec = new TextDecoder();
  let buf = '';
  for await (const chunk of r.body) {
    buf += dec.decode(chunk, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (line) {
        const obj = JSON.parse(line);
        if (obj.error) throw new Error(obj.error);
        yield obj;
      }
    }
  }
  if (buf.trim()) {
    const obj = JSON.parse(buf);
    if (obj.error) throw new Error(obj.error);
    yield obj;
  }
}

/** Download a model; onProgress({status, percent, detail}). Resumes automatically if partly downloaded. */
export async function pullModel(name, onProgress = () => {}) {
  for await (const ev of ndjson('/api/pull', { model: name, stream: true })) {
    if (ev.total && ev.completed != null) {
      onProgress({
        status: ev.status,
        percent: Math.min(100, (ev.completed / ev.total) * 100),
        detail: `${formatBytes(ev.completed)} / ${formatBytes(ev.total)}`,
      });
    } else {
      onProgress({ status: ev.status, percent: null, detail: '' });
    }
  }
}

/**
 * Create `<derived>` = `<base>` + larger context window.
 * Newer Ollama accepts {from, parameters}; older ones need a `modelfile` string.
 */
export async function createDerived(derived, base, numCtx) {
  const attempt = async (body) => {
    let last;
    for await (const ev of ndjson('/api/create', body)) last = ev;
    return last;
  };
  try {
    await attempt({ model: derived, from: base, parameters: { num_ctx: numCtx }, stream: true });
  } catch (e) {
    await attempt({ model: derived, modelfile: `FROM ${base}\nPARAMETER num_ctx ${numCtx}\n`, stream: true }).catch(
      (e2) => {
        throw new Error(`Could not create the ${numCtx}-token variant: ${e2.message || e.message}`);
      }
    );
  }
}

/** Tiny round-trip so the user sees the local model actually answers. */
export async function smokeChat(model) {
  const r = await api(
    '/api/chat',
    { model, stream: false, messages: [{ role: 'user', content: 'Reply with the single word: ready' }], options: { num_predict: 512 } },
    10 * 60 * 1000
  );
  if (!r.ok) throw new Error(`Chat test failed (${r.status})`);
  const j = await r.json();
  return (j.message?.content || '').trim();
}
