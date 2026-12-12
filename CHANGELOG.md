# Changelog

## 1.0.0

- Guided six-step setup wizard: Claude Code, OmniRoute gateway, Ollama + local Qwen model, provider keys, live connection tests.
- Local model catalog from Qwen3 1.7B to `qwen4:35b-a3b` (~37 GB, 48 GB+ RAM), with a derived `bridgekit-<tag>` model that has a context window large enough for Claude Code.
- Desktop apps (Electron) for Windows (installer + portable), macOS (dmg) and Linux (AppImage, deb) bundling Node 24 and npm.
- Auto-update via GitHub Releases for installed builds.
- Local-only server with per-run token, Host/Origin checks and CSP; no telemetry.
