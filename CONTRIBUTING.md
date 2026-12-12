# Contributing

```
npm ci
npm test                         # unit + local-server tests, no network
bash scripts/smoke-test.sh status   # starts the real server, checks security + catalog
npm start                        # run the wizard from a checkout
```

Desktop builds: `npm run build:electron:win|mac|linux` (downloads and checksum-verifies the bundled Node runtime, stages the app, runs electron-builder). Output goes to `dist/`.

Guidelines: Megalomanic has zero runtime dependencies; keep it that way. Never log or persist the session token or API keys. `smoke-test.sh` modes other than `status` install software, so run them on a throwaway VM.
