# Changelog

## Unreleased

- Website and README now lead with unlimited usage (local model with no cap or per-token cost, automatic fallback across providers).
- New npm-free install: `install.ps1` (Windows) and `install.sh` (macOS/Linux) served from the website fetch the latest GitHub release.
- The release workflow no longer has an npm publish job.

## 1.0.1

- Project renamed from Bridgekit to Megalomanic (npm package, app name, CLI command, `~/.megalomanic` data folder, `MEGALOMANIC_*` environment variables, repository and website).
- Run from the terminal with `npx github:imredavid64-glitch/megalomanic` (the npm package name will follow once published).

## 1.0.0

- Guided six-step setup wizard: Claude Code, OmniRoute gateway, Ollama + local Qwen model, provider keys, live connection tests.
- Local model catalog from Qwen3 1.7B to `qwen4:35b-a3b` (~37 GB, 48 GB+ RAM), with a derived `megalomanic-<tag>` model that has a context window large enough for Claude Code.
- Desktop apps (Electron) for Windows (installer + portable), macOS (dmg) and Linux (AppImage, deb) bundling Node 24 and npm.
- Auto-update via GitHub Releases for installed builds.
- Local-only server with per-run token, Host/Origin checks and CSP; no telemetry.
