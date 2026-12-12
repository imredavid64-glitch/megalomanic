// Megalomanic wizard. Vanilla JS, no innerHTML with dynamic data (everything goes through h()).
const params = new URLSearchParams(location.search);
let TOKEN = params.get('t') || '';
if (TOKEN) history.replaceState(null, '', location.pathname); // keep the token out of history/URL

const STEPS = ['Welcome', 'Install', 'Local model', 'Providers', 'Test connections', 'Finish'];
const view = document.getElementById('view');
const banner = document.getElementById('banner');
let status = null;
let step = 0;
let working = false;

function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

function say(msg, isErr = false) {
  banner.hidden = !msg;
  banner.textContent = msg || '';
  banner.className = 'banner' + (isErr ? ' err' : '');
}

async function api(path, body) {
  const r = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'x-megalomanic-token': TOKEN, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Request failed (${r.status})`);
  return j;
}

/** POST to a streaming step; calls on(ev) for each NDJSON event; resolves with the `done` event. */
async function stream(path, body, on) {
  const r = await fetch(path, {
    method: 'POST',
    headers: { 'x-megalomanic-token': TOKEN, 'content-type': 'application/json' },
    body: JSON.stringify(body || {}),
  });
  if (!r.ok) {
    const j = await r.json().catch(() => ({}));
    throw new Error(j.error || `Request failed (${r.status})`);
  }
  const reader = r.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  let result = null;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      const ev = JSON.parse(line);
      if (ev.type === 'error') throw new Error(ev.message);
      if (ev.type === 'done') result = ev;
      on?.(ev);
    }
  }
  if (!result) throw new Error('The step ended unexpectedly. Please try again.');
  return result;
}

function progressUi() {
  const fill = h('i');
  const bar = h('div', { class: 'bar indeterminate' }, fill);
  const label = h('div', { class: 'muted' }, 'Starting…');
  const log = h('pre', { class: 'log', hidden: true });
  const box = h('div', {}, bar, label, h('details', {}, h('summary', {}, 'Show details'), log));
  return {
    box,
    on(ev) {
      if (ev.type === 'progress') {
        if (ev.percent != null) {
          bar.classList.remove('indeterminate');
          fill.style.width = `${ev.percent.toFixed(1)}%`;
          label.textContent = `${ev.status || 'Working'} — ${ev.percent.toFixed(0)}% ${ev.detail ? '(' + ev.detail + ')' : ''}`;
        } else if (ev.status) label.textContent = ev.status;
      } else if (ev.type === 'log') {
        log.hidden = false;
        log.append(ev.message + '\n');
        log.scrollTop = log.scrollHeight;
        if (bar.classList.contains('indeterminate')) label.textContent = ev.message.slice(0, 140);
      }
    },
  };
}

function renderStepper() {
  const ol = document.getElementById('stepper');
  ol.replaceChildren(
    ...STEPS.map((name, i) =>
      h('li', { class: i < step ? 'done' : i === step ? 'current' : '' }, h('span', { class: 'dot' }, i < step ? '✓' : String(i + 1)), h('span', { class: 't' }, name))
    )
  );
}

function nav({ back = true, next, nextLabel = 'Continue', nextDisabled = false, extra } = {}) {
  return h(
    'div',
    { class: 'actions' },
    back && step > 0 ? h('button', { onclick: () => go(step - 1), disabled: working }, 'Back') : null,
    next ? h('button', { class: 'primary', onclick: next, disabled: working || nextDisabled }, nextLabel) : null,
    extra
  );
}

function go(n) {
  step = n;
  say('');
  render();
}

async function refresh() {
  status = await api('/api/status');
}

const yes = (ok) => h('span', { class: 'tag ' + (ok ? 'ok' : 'bad') }, ok ? 'Ready' : 'Missing');

/* ---------- Step 0: Welcome ---------- */
function viewWelcome() {
  const s = status.system;
  const row = (label, sub, ok) => h('div', { class: 'card row' }, h('div', { class: 'grow' }, h('h2', {}, label), h('div', { class: 'muted' }, sub)), ok);
  return h(
    'div',
    {},
    h('h1', {}, 'Let’s set up your AI coding assistant'),
    h('p', { class: 'lead' }, 'About five minutes. We’ll install Claude Code, a private model gateway, and (optionally) a free local Qwen model — then you paste any API keys you have.'),
    row('Your computer', `${s.ramGB} GB memory · ${s.freeDiskGB ?? '?'} GB free disk · ${s.platform}`, h('span', { class: 'tag ok' }, 'Checked')),
    row('Claude Code', s.claude.installed ? status.claudeVersion || 'Installed' : 'Will be installed', yes(s.claude.installed)),
    row('Model gateway (OmniRoute)', s.omniroute.installed ? 'Installed' : 'Will be installed', yes(s.omniroute.installed)),
    row('Ollama (local models)', s.ollama.installed ? (s.ollama.running ? 'Installed and running' : 'Installed') : 'Optional — installed in the “Local model” step', s.ollama.installed ? yes(true) : h('span', { class: 'tag warn' }, 'Optional')),
    !s.npm ? h('div', { class: 'banner err' }, 'npm was not found. Install Node.js from nodejs.org (it includes npm), then reopen Megalomanic.') : null,
    s.freeDiskGB != null && s.freeDiskGB < 5 ? h('div', { class: 'banner' }, 'You have very little free disk space. Downloads may fail.') : null,
    nav({ back: false, next: () => go(1), nextLabel: 'Get started', nextDisabled: !s.npm })
  );
}

/* ---------- Step 1: Install ---------- */
function viewInstall() {
  const s = status.system;
  const items = [
    ['claude', 'Claude Code', s.claude.installed],
    ['omniroute', 'Model gateway (OmniRoute)', s.omniroute.installed],
  ];
  const out = h('div', {});
  const allDone = items.every((i) => i[2]);
  const btn = h('button', {
    class: 'primary',
    disabled: allDone,
    onclick: async () => {
      working = true;
      btn.disabled = true;
      say('');
      try {
        for (const [what, label, done] of items) {
          if (done) continue;
          const ui = progressUi();
          const card = h('div', { class: 'card' }, h('h2', {}, `Installing ${label}…`), ui.box);
          out.append(card);
          await stream('/api/step/install', { what }, ui.on);
          card.querySelector('h2').textContent = `${label} installed ✓`;
        }
        await refresh();
        working = false;
        render();
      } catch (e) {
        working = false;
        btn.disabled = false;
        say(e.message, true);
      }
    },
  }, allDone ? 'All installed' : 'Install now');
  return h(
    'div',
    {},
    h('h1', {}, 'Install the essentials'),
    h('p', { class: 'lead' }, 'These are installed into Megalomanic’s own folder. Nothing else on your computer is changed.'),
    ...items.map(([, label, ok]) => h('div', { class: 'card row' }, h('h2', {}, label), yes(ok))),
    h('div', { class: 'actions' }, btn),
    out,
    nav({ next: () => go(2), nextDisabled: !allDone })
  );
}

/* ---------- Step 2: Local model ---------- */
let chosenModel = null;
function viewModel() {
  const s = status.system;
  if (chosenModel == null) chosenModel = status.state.localModel ? 'keep' : s.recommendedModel;
  const have = status.state.localModel;
  const out = h('div', {});
  const list = h('div', { class: 'models' });
  const opt = (value, title, sub, tag) =>
    h('label', {}, h('input', { type: 'radio', name: 'model', value, checked: chosenModel === value, onchange: () => (chosenModel = value) }), h('div', {}, h('div', {}, h('strong', {}, title), ' ', tag || ''), h('div', { class: 'muted' }, sub)));
  if (have) list.append(opt('keep', `Keep current: ${have}`, 'Already downloaded and ready.', h('span', { class: 'tag ok' }, 'Installed')));
  for (const m of status.localModels) {
    const tooBig = m.minRamGB > s.ramGB;
    const rec = m.tag === s.recommendedModel;
    list.append(opt(m.tag, `${m.label} · ${m.sizeGB} GB download`, m.note + (tooBig ? ` Needs about ${m.minRamGB} GB RAM; you have ${s.ramGB} GB.` : ''), rec ? h('span', { class: 'tag ok' }, 'Recommended for you') : tooBig ? h('span', { class: 'tag warn' }, 'May be too big') : null));
  }
  list.append(opt('skip', 'Skip — use cloud providers only', 'You can come back and add a local model later.'));
  const btn = h('button', {
    class: 'primary',
    onclick: async () => {
      if (chosenModel === 'skip' || chosenModel === 'keep') return go(3);
      working = true;
      btn.disabled = true;
      say('');
      const ui = progressUi();
      out.replaceChildren(h('div', { class: 'card' }, h('h2', {}, 'Setting up your local model…'), ui.box));
      try {
        if (!status.system.ollama.installed) {
          const r = await stream('/api/step/install', { what: 'ollama' }, ui.on);
          if (!r.ok) {
            const msg = h('div', { class: 'banner' }, r.message + ' ', r.url ? h('a', { href: r.url, target: '_blank', rel: 'noreferrer noopener' }, r.url) : '');
            out.replaceChildren(msg);
            working = false;
            btn.disabled = false;
            btn.textContent = 'Re-check';
            await refresh();
            return;
          }
        }
        const r = await stream('/api/step/model', { tag: chosenModel }, ui.on);
        out.append(h('div', { class: 'card' }, h('strong', {}, 'Local model is ready ✓'), h('div', { class: 'muted' }, `It answered: “${(r.reply || '').slice(0, 80)}”`)));
        await refresh();
        working = false;
        chosenModel = 'keep';
        setTimeout(() => go(3), 900);
      } catch (e) {
        working = false;
        btn.disabled = false;
        say(e.message, true);
      }
    },
  }, 'Continue');
  return h(
    'div',
    {},
    h('h1', {}, 'Pick a local model'),
    h('p', { class: 'lead' }, 'A model that runs on your computer: free, private, works offline. Smaller ones are noticeably less capable than cloud models like Claude — keys in the next step let you use both.'),
    list,
    out,
    h('div', { class: 'actions' }, h('button', { onclick: () => go(1), disabled: working }, 'Back'), btn)
  );
}

/* ---------- Step 3: Providers ---------- */
function viewProviders() {
  const inputs = new Map();
  const out = h('div', {});
  const grid = h('div', { class: 'grid' });
  const connected = new Set(status.state.providers);
  for (const p of status.catalog) {
    const input = h('input', { type: 'password', placeholder: connected.has(p.id) ? '•••• already connected (paste to replace)' : p.hint || 'Paste API key', autocomplete: 'off', spellcheck: false });
    inputs.set(p.id, input);
    grid.append(
      h('div', { class: 'card prov' },
        h('div', { class: 'head' }, h('strong', {}, p.name), p.free ? h('span', { class: 'tag' }, 'free tier may exist') : connected.has(p.id) ? h('span', { class: 'tag ok' }, 'Connected') : null),
        input,
        h('a', { href: p.keyUrl, target: '_blank', rel: 'noreferrer noopener' }, 'Get a key ↗'))
    );
  }
  const hasLocal = !!status.state.localModel;
  const btn = h('button', {
    class: 'primary',
    onclick: async () => {
      const providers = [...inputs].map(([id, el]) => ({ id, apiKey: el.value.trim() })).filter((p) => p.apiKey);
      if (!providers.length && !hasLocal && !connected.size) return say('Paste at least one API key, or go back and set up a local model.', true);
      working = true;
      btn.disabled = true;
      say('');
      const ui = progressUi();
      out.replaceChildren(h('div', { class: 'card' }, h('h2', {}, 'Connecting…'), ui.box));
      try {
        await stream('/api/step/configure', { providers }, ui.on);
        for (const el of inputs.values()) el.value = ''; // don't keep keys in the page
        await refresh();
        working = false;
        go(4);
      } catch (e) {
        working = false;
        btn.disabled = false;
        say(e.message, true);
      }
    },
  }, 'Save & connect');
  return h(
    'div',
    {},
    h('h1', {}, 'Add your provider keys'),
    h('p', { class: 'lead' }, 'Paste keys for any providers you use. Leave the rest blank. Keys are stored only by your private gateway on this computer.'),
    grid,
    out,
    h('details', { class: 'muted' }, h('summary', {}, 'Where are my keys stored?'),
      h('p', {}, 'Megalomanic forwards each key straight to the gateway (OmniRoute) running on 127.0.0.1, which keeps it in its own data folder inside ~/.megalomanic. Megalomanic itself never saves or logs your keys, and nothing is sent anywhere except to the provider you pasted the key for.')),
    h('div', { class: 'actions' }, h('button', { onclick: () => go(2), disabled: working }, 'Back'), btn)
  );
}

/* ---------- Step 4: Test connections ---------- */
function viewHealth() {
  const box = h('div', { class: 'card center' });
  const paint = () => {
    if (healthState === 'running') {
      box.replaceChildren(
        h('div', { class: 'big' }, '⏳'),
        h('h2', {}, 'Testing your provider connections…'),
        h('div', { class: 'muted' }, 'Running a quick validation against each provider.')
      );
    } else if (healthState?.error) {
      box.replaceChildren(
        h('div', { class: 'big' }, '⚠️'),
        h('h2', {}, 'Could not test the connections'),
        h('div', { class: 'muted' }, healthState.error),
        h('div', { class: 'actions', style: 'justify-content:center' },
          h('button', { onclick: runHealth }, 'Try again'),
          h('button', { onclick: () => go(5) }, 'Skip')
        )
      );
    } else if (healthState?.results) {
      const items = healthState.results.map((r) =>
        h('div', { class: 'card row' },
          h('div', { class: 'grow' },
            h('strong', {}, r.provider),
            h('span', { class: 'muted' }, ` — ${r.name}`),
            h('div', { class: 'muted' }, r.message)
          ),
          h('span', { class: 'tag ' + (r.status === 'ok' ? 'ok' : r.status === 'error' ? 'bad' : 'warn') },
            r.status === 'ok' ? '✅ OK' : r.status === 'error' ? '❌ Failed' : '❓ Unknown')
        )
      );
      box.replaceChildren(
        h('h2', {}, healthState.allOk ? 'All providers responded ✅' : 'Some providers need attention'),
        h('div', { class: 'muted' }, `Tested ${healthState.results.length} connection(s)`),
        ...items,
        h('div', { class: 'actions', style: 'justify-content:center' },
          h('button', { onclick: runHealth }, 'Re-test all'),
          h('button', { onclick: () => go(5) }, 'Continue')
        )
      );
    }
  };
  async function runHealth() {
    healthState = 'running';
    paint();
    try {
      const r = await stream('/api/health/providers', {});
      const results = r.providers || [];
      healthState = { results, allOk: results.every((x) => x.status === 'ok') };
    } catch (e) {
      healthState = { results: [], allOk: false, error: e.message };
    }
    paint();
    render(true);
  }
  if (healthState == null) setTimeout(runHealth, 0);
  else paint();
  return h('div', {}, h('h1', {}, 'Test your provider connections'), h('p', { class: 'lead' }, 'Megalomanic will send a quick test request to each provider you configured. This verifies the keys work end-to-end.'), box);
}

/* ---------- Step 5: Finish ---------- */
let testState = null; // null | 'running' | {ok, text}
function viewFinish() {
  const box = h('div', { class: 'card center' });
  const paint = () => {
    if (testState === 'running') box.replaceChildren(h('div', { class: 'big' }, '⏳'), h('h2', {}, 'Testing your setup…'), h('div', { class: 'muted' }, 'Sending a real request through the gateway, the same way Claude Code will.'));
    else if (testState?.ok) box.replaceChildren(h('div', { class: 'big' }, '✅'), h('h2', {}, 'Everything works'), h('div', { class: 'muted' }, `Test reply from ${testState.model}: “${testState.text.slice(0, 80)}”`));
    else if (testState) box.replaceChildren(h('div', { class: 'big' }, '⚠️'), h('h2', {}, 'The test did not pass'), h('div', { class: 'muted' }, testState.text), h('div', { class: 'actions', style: 'justify-content:center' }, h('button', { onclick: runTest }, 'Try again'), h('button', { onclick: () => go(3) }, 'Edit providers')));
  };
  async function runTest() {
    testState = 'running';
    paint();
    try {
      const r = await stream('/api/step/test', {});
      testState = { ok: true, text: r.reply || '(no text)', model: r.model };
    } catch (e) {
      testState = { ok: false, text: e.message };
    }
    paint();
    render(true);
  }
  if (testState == null) setTimeout(runTest, 0);
  else paint();
  const ok = testState?.ok;
  const view = h(
    'div',
    {},
    h('h1', {}, ok ? 'You’re all set 🎉' : 'Almost there'),
    h('p', { class: 'lead' }, 'Claude Code is wired to your gateway. Your normal Claude Code settings were not touched — use the Megalomanic launcher below.'),
    box,
    h('div', { class: 'actions' },
      h('button', { class: 'primary', disabled: !ok, onclick: async () => { try { await api('/api/launch', {}); say('Opened a terminal window with Claude Code.'); } catch (e) { say(e.message, true); } } }, 'Open Claude Code'),
      h('button', { disabled: !ok, onclick: async () => { try { const r = await api('/api/shortcut', {}); say(r.ok ? `Shortcut added: ${r.path}` : 'No Desktop folder found. Use “megalomanic launch” in a terminal.'); } catch (e) { say(e.message, true); } } }, 'Add Desktop shortcut'),
      h('button', { onclick: () => go(3) }, 'Add or change keys'),
      h('button', { onclick: async () => { try { await api('/api/shutdown', {}); } catch {} document.body.replaceChildren(h('main', { class: 'main' }, h('h1', {}, 'Megalomanic closed'), h('p', { class: 'lead' }, 'You can close this tab. Next time, use the Desktop shortcut or run “megalomanic launch”.'))); } }, 'Close setup')
    ),
    h('p', { class: 'muted' }, 'Later, run “megalomanic launch” in any terminal, or “megalomanic” again to change providers.')
  );
  return view;
}

function render(keepScroll) {
  renderStepper();
  const views = [viewWelcome, viewInstall, viewModel, viewProviders, viewHealth, viewFinish];
  view.replaceChildren(views[step]());
  if (!keepScroll) window.scrollTo(0, 0);
}

(async () => {
  try {
    await refresh();
    if (status.state.steps?.configured && status.system.claude.installed) step = 4;
    render();
  } catch (e) {
    say(e.message, true);
    view.replaceChildren(h('h1', {}, 'Can’t reach Megalomanic'), h('p', { class: 'lead' }, 'Close this tab and run “megalomanic” again to get a fresh link.'));
  }
})();
