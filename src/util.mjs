import net from 'node:net';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const IS_WIN = process.platform === 'win32';
export const IS_MAC = process.platform === 'darwin';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function randomToken(bytes = 24) {
  return crypto.randomBytes(bytes).toString('base64url');
}

/** Ask the OS for a free loopback TCP port. */
export function freePort(preferred) {
  const tryPort = (port) =>
    new Promise((resolve, reject) => {
      const srv = net.createServer();
      srv.unref();
      srv.once('error', reject);
      srv.listen(port, '127.0.0.1', () => {
        const { port: p } = srv.address();
        srv.close(() => resolve(p));
      });
    });
  return preferred ? tryPort(preferred).catch(() => tryPort(0)) : tryPort(0);
}

/** Never let a secret reach a log line. */
export function redact(text, secrets = []) {
  let out = String(text ?? '');
  for (const s of secrets) {
    if (s && s.length >= 6) out = out.split(s).join('***');
  }
  return out.replace(/\b(sk|gsk|xai|pplx|AIza|nvapi|csk)[-_A-Za-z0-9]{12,}/g, '$1-***');
}

/** Quote one argument for cmd.exe / sh when a shell is unavoidable (.cmd shims on Windows). */
function shellQuote(arg) {
  const s = String(arg);
  if (IS_WIN) return /[\s"&|<>^%]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  return /^[\w@%+=:,./-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`;
}

/**
 * Run a command, streaming each output line to onLine. Resolves { code, out }.
 * Arguments are fixed by Megalomanic (never user text), so the Windows shell path is safe.
 */
export function run(cmd, args = [], { cwd, env, onLine, shell, timeoutMs } = {}) {
  return new Promise((resolve) => {
    const useShell = shell ?? (IS_WIN && /\.(cmd|bat)$|^(npm|npx)$/i.test(cmd));
    const child = useShell
      ? spawn([cmd, ...args].map(shellQuote).join(' '), { cwd, env: { ...process.env, ...env }, shell: true, windowsHide: true })
      : spawn(cmd, args, { cwd, env: { ...process.env, ...env }, windowsHide: true });
    let out = '';
    let buf = '';
    const feed = (d) => {
      const text = d.toString();
      out += text;
      if (out.length > 200_000) out = out.slice(-100_000);
      buf += text;
      let i;
      while ((i = buf.search(/\r?\n/)) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + (buf[i] === '\r' ? 2 : 1));
        if (line.trim() && onLine) onLine(line);
      }
    };
    child.stdout?.on('data', feed);
    child.stderr?.on('data', feed);
    let timer;
    if (timeoutMs) timer = setTimeout(() => child.kill(), timeoutMs);
    child.on('error', (e) => {
      clearTimeout(timer);
      resolve({ code: -1, out: out + String(e.message) });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (buf.trim() && onLine) onLine(buf);
      resolve({ code: code ?? -1, out });
    });
  });
}

/** Find an executable on PATH (plus optional extra dirs). Returns full path or null. */
export function which(name, extraDirs = []) {
  const exts = IS_WIN ? (process.env.PATHEXT || '.EXE;.CMD;.BAT').split(';') : [''];
  const dirs = [...extraDirs, ...(process.env.PATH || '').split(path.delimiter)].filter(Boolean);
  for (const dir of dirs) {
    for (const ext of exts) {
      const full = path.join(dir, name + ext.toLowerCase());
      try {
        if (fs.statSync(full).isFile()) return full;
      } catch {}
      if (ext) {
        const upper = path.join(dir, name + ext);
        try {
          if (fs.statSync(upper).isFile()) return upper;
        } catch {}
      }
    }
  }
  return null;
}

/** fetch with a timeout; returns the Response. */
export async function timedFetch(url, opts = {}, ms = 8000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    return await fetch(url, { ...opts, signal: ctl.signal });
  } finally {
    clearTimeout(t);
  }
}

export function formatBytes(n) {
  if (!Number.isFinite(n)) return '?';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) {
    n /= 1024;
    i++;
  }
  return `${n.toFixed(n >= 10 || i === 0 ? 0 : 1)} ${u[i]}`;
}

export function writeFileAtomic(file, data, mode) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, data, mode ? { mode } : undefined);
  fs.renameSync(tmp, file);
}
