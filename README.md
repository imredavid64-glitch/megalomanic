# Megalomanic

[Website](https://megalomanic.vercel.app/) · [Releases](https://github.com/imredavid64-glitch/megalomanic/releases/latest) · [Changelog](CHANGELOG.md) · [Security](SECURITY.md)

**Claude Code with no meter running.** Megalomanic is a guided, point-and-click setup that wires Claude Code to a **local Qwen model (Ollama)** and an **OmniRoute gateway** that fails over across up to 18 cloud providers. You paste your own API keys into a friendly local web page; Megalomanic does the rest.

## Unlimited usage

- **Unlimited local usage.** The local model runs on your own hardware: no usage cap, no per-token cost, no rate limits, works offline.
- **Never stuck on a limit.** When a cloud provider rate-limits you or runs out of quota, the gateway automatically moves to the next of your providers, and finally to the local model.
- **Free and open source.** MIT licensed. No subscription, no account with us, no trial, no telemetry.
- **Honest fine print.** Cloud providers you add keep their own limits and pricing; Megalomanic routes around them, it does not remove them. The local model's only ceiling is your computer's speed, and small local models are less capable than frontier cloud models.

## Install

No npm registry or npm account is needed for any of these.

**One-line install** – fetches the latest build from GitHub Releases and starts it (read the scripts first: [install.ps1](docs/install.ps1), [install.sh](docs/install.sh)):

```
# Windows (PowerShell)
irm https://megalomanic.vercel.app/install.ps1 | iex

# macOS / Linux
curl -fsSL https://megalomanic.vercel.app/install.sh | sh
```

**Desktop app (no Node.js needed)** – download from the [latest release](../../releases/latest):

| OS | File |
|---|---|
| Windows 10/11 | `Megalomanic-Setup-<version>.exe` (installer, auto-updates) or `Megalomanic-<version>-portable.exe` (no install; slow first start while it unpacks) |
| macOS (Apple Silicon / Intel) | `Megalomanic-<version>-arm64.dmg` / `-x64.dmg` |
| Linux | `Megalomanic-<version>-x86_64.AppImage` or `.deb` |

The desktop app bundles its own Node.js and npm, so it needs nothing pre-installed.

> **Unsigned builds.** Release builds are only code-signed when the maintainers have configured signing certificates. If yours is unsigned, Windows SmartScreen shows "Windows protected your PC" (click *More info → Run anyway*) and macOS Gatekeeper requires *right-click → Open* the first time.

**Run straight from GitHub (Node.js 22.22.2+):**

```
npx github:imredavid64-glitch/megalomanic
```

## The guided setup

Six steps:

1. **Welcome** – checks your computer (memory, disk, what's already installed).
2. **Install** – installs Claude Code and OmniRoute into Megalomanic's own folder.
3. **Local model** – recommends a Qwen model for your hardware (including the large `qwen4:35b-a3b`), installs Ollama if needed, downloads the model and tests it. Optional.
4. **Providers** – paste keys for any of 18 providers (OpenAI, Anthropic, Gemini, Groq, xAI, Mistral, OpenRouter, DeepSeek, …). Each has a "Get a key" link.
5. **Test connections** – checks every key and local model with a live status badge.
6. **Finish** – sends a real test message through the gateway, then offers **Open Claude Code** and a **Desktop shortcut**.

Afterwards, `megalomanic launch` (or the shortcut / tray menu) starts Claude Code through the gateway. Claude Code sees a single model called `megalomanic` which tries your cloud providers in order and falls back to the local model.

## Requirements

- Windows, macOS or Linux. Node.js is only needed for the `npx` route.
- Disk/RAM depends on the local model you choose (see below). Cloud-only setups need very little.
- The first OmniRoute install is large (~850 packages) and can take several minutes.

## Local models

Megalomanic recommends one based on your RAM and free disk. Sizes are approximate downloads.

| Model | Download | Suggested RAM |
|---|---|---|
| qwen3:1.7b | 1.4 GB | 4 GB+ |
| qwen3:4b | 2.5 GB | 8 GB+ |
| qwen3:8b | 5.2 GB | 16 GB+ |
| qwen3:14b | 9.3 GB | 24 GB+ |
| qwen4:35b-a3b | ~37 GB | 48 GB+ |

Small local models are far less capable than Claude or other frontier cloud models, especially for agentic coding. Adding at least one cloud key is recommended; the local model is the free/private fallback. Megalomanic creates a derived model (`megalomanic-<tag>`) with a larger context window, because Claude Code needs more than Ollama's 4,096-token default.

## Commands

| Command | What it does |
|---|---|
| `megalomanic` | Open the guided setup (re-run any time to add or change keys) |
| `megalomanic launch [args]` | Start Claude Code through your gateway |
| `megalomanic stop` | Stop the background gateway |
| `megalomanic doctor` | Print a health report |
| `megalomanic --no-open` | Don't open a browser; print the link instead |

`MEGALOMANIC_HOME` changes where files are kept (default `~/.megalomanic`).

## Safe by design

- **Your existing setup is untouched.** Claude Code is pointed at the gateway with environment variables for that one launch only. Your global Claude Code settings and any OmniRoute you already run (default port 20128) are not modified; Megalomanic uses its own data folder and its own port (default 20228).
- Everything listens on `127.0.0.1`. The setup page is protected by a random per-run token and Host/Origin checks, and the gateway always requires an access key.
- No telemetry, no Megalomanic servers. See [PRIVACY.md](PRIVACY.md) – note that **OmniRoute stores your pasted keys** in `~/.megalomanic/omniroute-data`.

## Troubleshooting

- **"Node.js too old"** – install the current LTS from nodejs.org.
- **Ollama didn't install automatically** – the wizard shows a download link; install it, then press *Re-check*.
- **Install step is slow** – OmniRoute is a large package; the first install can take several minutes.
- **Port in use** – Megalomanic picks a free port automatically.
- Logs: `~/.megalomanic/logs/`. Reset everything by deleting `~/.megalomanic`.

## Development

```
npm test        # unit + local-server tests (no network needed)
npm start       # run the wizard from a checkout
```

## License

MIT – see [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Not affiliated with Anthropic, Ollama, OmniRoute, Alibaba/Qwen or any provider listed.
