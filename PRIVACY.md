# Privacy

Megalomanic runs entirely on your computer. There is no Megalomanic server, no account, no analytics and no telemetry.

## What Megalomanic does with your API keys

- You paste a key into the setup page (served from `127.0.0.1`, reachable only from your computer).
- Megalomanic forwards it straight to the OmniRoute gateway it runs locally, also on `127.0.0.1`.
- **OmniRoute stores the key** in its own data folder, `~/.megalomanic/omniroute-data`. That is a separate folder from any OmniRoute you may already use.
- Megalomanic itself does not write provider keys to disk and does not log them. The page clears the key fields after saving.
- Delete `~/.megalomanic` to remove everything, including stored keys.

## What Megalomanic stores

| File | Contents |
|---|---|
| `~/.megalomanic/state.json` | Which steps are done, chosen local model, names of connected providers (no keys) |
| `~/.megalomanic/secrets.json` | Random passwords for the local gateway and the access key Claude Code uses to talk to it (file permissions restricted to your user where the OS supports it) |
| `~/.megalomanic/omniroute-data/` | OmniRoute's database, including your provider keys |
| `~/.megalomanic/tools/` | Claude Code and OmniRoute, installed privately |

## Network traffic

- Package downloads from the npm registry (Claude Code, OmniRoute), the Ollama installer and model downloads from Ollama's servers.
- Requests you make through Claude Code go to the providers whose keys you added (and to your local Ollama), via the local gateway. Those providers' own privacy terms apply to that traffic.
- Claude Code is launched with `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1`. OmniRoute and Claude Code are third-party software with their own policies.

## Local security

The setup server and gateway listen on `127.0.0.1` only. The setup API requires a random per-run token, a loopback `Host` header and no foreign `Origin`, which blocks other websites from driving it. The gateway requires an access key on every request.
