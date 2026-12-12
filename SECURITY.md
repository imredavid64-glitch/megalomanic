# Security policy

## Reporting a vulnerability

Please report security problems privately through GitHub's
[private vulnerability reporting](https://github.com/imredavid64-glitch/bridgekit/security/advisories/new)
or by email to imredavid64@gmail.com. Do not open a public issue for a vulnerability.

Include the Bridgekit version, your OS and steps to reproduce. You can expect an
acknowledgement within a few days.

## Scope

Bridgekit's setup server and the gateway it starts listen on `127.0.0.1` only. Issues such as bypassing the
per-run token or the Host/Origin checks, leaking API keys into logs or files, or unsafe handling of downloaded
installers are in scope. Vulnerabilities in third-party software Bridgekit installs (Claude Code, OmniRoute,
Ollama) should be reported to those projects.

## Supported versions

Only the latest release receives fixes.
