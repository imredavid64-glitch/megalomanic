#!/usr/bin/env node
import { nodeOk, MIN_NODE } from '../src/system.mjs';

const args = process.argv.slice(2);
const cmd = args[0] && !args[0].startsWith('-') ? args[0] : 'setup';

const HELP = `Megalomanic — guided setup for Claude Code + local Qwen + many cloud providers

Usage:
  megalomanic              open the guided setup in your browser
  megalomanic launch       start Claude Code through your gateway (extra args go to Claude Code)
  megalomanic stop         stop the background gateway
  megalomanic doctor       print a quick health report
  megalomanic --no-open    start the setup but don't open a browser (prints the link)
  megalomanic --help       this text

Environment:
  MEGALOMANIC_HOME         where Megalomanic keeps its files (default ~/.megalomanic)
`;

if (args.includes('--help') || args.includes('-h') || cmd === 'help') {
  console.log(HELP);
  process.exit(0);
}

if (!nodeOk()) {
  console.error(`Megalomanic needs Node.js ${MIN_NODE.join('.')} or newer (you have ${process.versions.node}).`);
  console.error('Get the current LTS from https://nodejs.org and run this again.');
  process.exit(1);
}

if (cmd === 'launch') {
  const { launchClaude } = await import('../src/launcher.mjs');
  process.exit(await launchClaude(args.slice(1)));
}

if (cmd === 'stop') {
  const { stopGateway } = await import('../src/omniroute.mjs');
  stopGateway();
  console.log('Gateway stopped.');
  process.exit(0);
}

if (cmd === 'doctor') {
  const { detectSystem, claudeVersionWait } = await import('../src/system.mjs');
  const { loadState } = await import('../src/state.mjs');
  const sys = await detectSystem();
  const st = loadState();
  const mark = (ok) => (ok ? 'ok     ' : 'MISSING');
  console.log(`Node ${sys.node} ${mark(sys.nodeOk)}   RAM ${sys.ramGB} GB   free disk ${sys.freeDiskGB ?? '?'} GB`);
  console.log(`Ollama       ${mark(sys.ollama.installed)} ${sys.ollama.running ? '(running)' : '(not running)'}`);
  console.log(`Claude Code  ${mark(sys.claude.installed)} ${sys.claude.installed ? (await claudeVersionWait()) || '' : ''}`);
  console.log(`OmniRoute    ${mark(sys.omniroute.installed)}`);
  console.log(`Local model  ${st.localModel || 'none'}`);
  console.log(`Providers    ${(st.providers || []).join(', ') || 'none'}`);
  console.log(`Configured   ${st.steps?.configured ? 'yes' : 'no'}`);
  process.exit(0);
}

if (cmd !== 'setup') {
  console.error(`Unknown command: ${cmd}\n`);
  console.error(HELP);
  process.exit(2);
}

const { startServer, openBrowser } = await import('../src/server.mjs');
const portFlag = args.find((a) => a.startsWith('--port='));
const { url, shutdown } = await startServer({
  port: portFlag ? Number(portFlag.split('=')[1]) : 0,
  onShutdown: () => setTimeout(() => process.exit(0), 200),
});

console.log('\n  Megalomanic setup is running.\n');
console.log(`  If your browser doesn't open, paste this link into it:\n  ${url}\n`);
console.log('  Keep this window open while you set up. Press Ctrl+C to quit.\n');
if (!args.includes('--no-open')) openBrowser(url);

for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => shutdown());
