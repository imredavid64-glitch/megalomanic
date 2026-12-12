import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { run, which, IS_WIN, IS_MAC, formatBytes } from './util.mjs';
import { paths, ensureDirs } from './paths.mjs';
import { findOllama, findClaude, findOmniroute } from './system.mjs';

export const OMNIROUTE_SPEC = 'omniroute@~3.8.0'; // the line this release was developed against
export const CLAUDE_SPEC = '@anthropic-ai/claude-code';
const OLLAMA_WIN_URL = 'https://ollama.com/download/OllamaSetup.exe';
export const OLLAMA_DOWNLOAD_PAGE = 'https://ollama.com/download';

async function download(url, dest, log) {
  const r = await fetch(url, { redirect: 'follow' });
  if (!r.ok || !r.body) throw new Error(`Download failed (${r.status}) for ${url}`);
  const total = Number(r.headers.get('content-length')) || 0;
  let got = 0;
  let lastPct = -10;
  const src = Readable.fromWeb(r.body);
  src.on('data', (c) => {
    got += c.length;
    if (total) {
      const pct = Math.floor((got / total) * 100);
      if (pct >= lastPct + 10) {
        lastPct = pct;
        log(`Downloading… ${pct}% (${formatBytes(got)} / ${formatBytes(total)})`);
      }
    }
  });
  await pipeline(src, fs.createWriteStream(dest));
}

/**
 * Install Ollama. Returns { ok, manual?, url?, message }.
 * Windows: official silent installer. macOS: Homebrew if present. Linux: official script
 * (may need sudo). Anything we can't do unattended degrades to "open this page, then press Re-check".
 */
export async function installOllama(log) {
  if (findOllama()) return { ok: true, message: 'Ollama is already installed.' };

  if (IS_WIN) {
    const dest = path.join(os.tmpdir(), 'OllamaSetup.exe');
    log('Downloading the official Ollama installer…');
    await download(OLLAMA_WIN_URL, dest, log);
    log('Running the installer (this takes a minute; a progress window may appear)…');
    const r = await run(dest, ['/SILENT', '/NORESTART'], { onLine: log, timeoutMs: 15 * 60 * 1000 });
    fs.rmSync(dest, { force: true });
    if (r.code !== 0) {
      return { ok: false, manual: true, url: OLLAMA_DOWNLOAD_PAGE, message: `The silent install did not complete (code ${r.code}). Install Ollama from the download page, then press Re-check.` };
    }
  } else if (IS_MAC) {
    if (which('brew')) {
      log('Installing Ollama with Homebrew…');
      const r = await run('brew', ['install', 'ollama'], { onLine: log, timeoutMs: 20 * 60 * 1000 });
      if (r.code !== 0) {
        return { ok: false, manual: true, url: OLLAMA_DOWNLOAD_PAGE, message: 'Homebrew could not install Ollama. Use the download page, then press Re-check.' };
      }
    } else {
      return { ok: false, manual: true, url: OLLAMA_DOWNLOAD_PAGE, message: 'Please install the Ollama app from the download page, open it once, then press Re-check.' };
    }
  } else {
    log('Running the official Ollama install script…');
    const r = await run('sh', ['-c', 'curl -fsSL https://ollama.com/install.sh | sh'], { onLine: log, timeoutMs: 20 * 60 * 1000 });
    if (r.code !== 0) {
      return { ok: false, manual: true, url: OLLAMA_DOWNLOAD_PAGE, message: 'The install script needs administrator rights. Run it in a terminal (see the download page), then press Re-check.' };
    }
  }

  return findOllama()
    ? { ok: true, message: 'Ollama installed.' }
    : { ok: false, manual: true, url: OLLAMA_DOWNLOAD_PAGE, message: 'Installer finished but Ollama was not found. Open a new terminal or install manually, then press Re-check.' };
}

async function npmInstall(spec, log) {
  if (!which('npm')) throw new Error('npm was not found. Install Node.js from nodejs.org (it includes npm).');
  const p = ensureDirs();
  const r = await run('npm', ['install', '--prefix', p.tools, spec, '--no-audit', '--no-fund', '--loglevel=http'], {
    onLine: (l) => log(l.length > 160 ? l.slice(0, 160) + '…' : l),
    timeoutMs: 60 * 60 * 1000,
  });
  if (r.code !== 0) throw new Error(`npm install ${spec} failed (exit ${r.code}). See the log above.`);
}

export async function installClaude(log) {
  if (findClaude()) return { ok: true, message: 'Claude Code is already installed.' };
  log('Installing Claude Code (private copy managed by Megalomanic)…');
  await npmInstall(CLAUDE_SPEC, log);
  return findClaude()
    ? { ok: true, message: 'Claude Code installed.' }
    : { ok: false, message: 'Claude Code installed but its launcher was not found.' };
}

export async function installOmniroute(log) {
  if (findOmniroute()) return { ok: true, message: 'OmniRoute is already installed.' };
  log('Installing OmniRoute (multi-provider gateway)…');
  await npmInstall(OMNIROUTE_SPEC, log);
  return findOmniroute()
    ? { ok: true, message: 'OmniRoute installed.' }
    : { ok: false, message: 'OmniRoute installed but its entry point was not found.' };
}

export { paths };
