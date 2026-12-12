import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { paths, ensureDirs } from './paths.mjs';
import { loadState, loadSecrets } from './state.mjs';
import { findClaude } from './system.mjs';
import { startGateway, stopGateway, base } from './omniroute.mjs';
import { ensureOllamaRunning } from './ollama.mjs';
import { IS_WIN, IS_MAC, which } from './util.mjs';

const ENTRY = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'megalomanic.mjs');

/**
 * Environment that points Claude Code at the gateway. Applied to the child process only,
 * so the user's normal Claude Code configuration is never modified.
 */
export function buildClaudeEnv({ port, clientKey, model }) {
  return {
    ANTHROPIC_BASE_URL: base(port),
    ANTHROPIC_AUTH_TOKEN: clientKey,
    ANTHROPIC_API_KEY: '',
    ANTHROPIC_MODEL: model,
    ANTHROPIC_DEFAULT_OPUS_MODEL: model,
    ANTHROPIC_DEFAULT_SONNET_MODEL: model,
    ANTHROPIC_DEFAULT_HAIKU_MODEL: model,
    ANTHROPIC_SMALL_FAST_MODEL: model,
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
  };
}

/** `megalomanic launch`: start what's needed, run Claude Code in the foreground, clean up. */
export async function launchClaude(args = []) {
  const st = loadState();
  const secrets = loadSecrets();
  if (!secrets?.clientKey || !st.steps?.configured) {
    console.error('Megalomanic is not set up yet. Run `megalomanic` and finish the guided setup first.');
    return 1;
  }
  const claude = findClaude();
  if (!claude) {
    console.error('Claude Code was not found. Run `megalomanic` to repair the setup.');
    return 1;
  }

  if (st.localModel) {
    try {
      await ensureOllamaRunning((m) => console.log(m));
    } catch (e) {
      console.error(`Note: ${e.message} Local model requests will fall back to your cloud providers.`);
    }
  }

  console.log('Starting your model gateway…');
  const gw = await startGateway((m) => console.log(m));
  const env = { ...process.env, ...buildClaudeEnv({ port: gw.port, clientKey: secrets.clientKey, model: st.comboName }) };

  const shell = IS_WIN && /\.(cmd|bat)$/i.test(claude);
  const child = spawn(claude, args, { stdio: 'inherit', env, shell, windowsHide: false });
  const cleanup = () => {
    if (gw.started) stopGateway();
  };
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => {}); // let Claude Code handle Ctrl+C
  return new Promise((resolve) => {
    child.on('error', (e) => {
      console.error(e.message);
      cleanup();
      resolve(1);
    });
    child.on('exit', (code) => {
      cleanup();
      resolve(code ?? 0);
    });
  });
}

/** Write double-clickable launchers; returns the main one. */
export function writeLauncherScripts() {
  const p = ensureDirs();
  const node = process.execPath;
  if (IS_WIN) {
    const f = path.join(p.bin, 'Claude Code (Megalomanic).cmd');
    fs.writeFileSync(f, `@echo off\r\ntitle Claude Code (Megalomanic)\r\n"${node}" "${ENTRY}" launch %*\r\nif errorlevel 1 pause\r\n`);
    return f;
  }
  const ext = IS_MAC ? 'command' : 'sh';
  const f = path.join(p.bin, `claude-code-megalomanic.${ext}`);
  fs.writeFileSync(f, `#!/bin/sh\nexec "${node}" "${ENTRY}" launch "$@"\n`, { mode: 0o755 });
  fs.chmodSync(f, 0o755);
  return f;
}

export function addDesktopShortcut() {
  const script = writeLauncherScripts();
  const desktop = path.join(os.homedir(), 'Desktop');
  if (!fs.existsSync(desktop)) return null;
  const dest = path.join(desktop, path.basename(script));
  fs.copyFileSync(script, dest);
  if (!IS_WIN) fs.chmodSync(dest, 0o755);
  return dest;
}

/** Open a new terminal window running the launcher. Best effort per platform. */
export function openClaudeInTerminal() {
  const script = writeLauncherScripts();
  const opts = { detached: true, stdio: 'ignore' };
  if (IS_WIN) {
    spawn('cmd.exe', ['/c', `start "" "${script}"`], { ...opts, windowsVerbatimArguments: true, cwd: os.homedir() }).unref();
    return true;
  }
  if (IS_MAC) {
    spawn('open', ['-a', 'Terminal', script], opts).unref();
    return true;
  }
  const candidates = [
    ['x-terminal-emulator', ['-e', script]],
    ['gnome-terminal', ['--', script]],
    ['konsole', ['-e', script]],
    ['xterm', ['-e', script]],
  ];
  for (const [bin, a] of candidates) {
    if (which(bin)) {
      spawn(bin, a, { ...opts, cwd: os.homedir() }).unref();
      return true;
    }
  }
  return false;
}

export { paths };
