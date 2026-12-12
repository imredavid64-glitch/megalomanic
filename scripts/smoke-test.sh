#!/usr/bin/env bash
# Megalomanic smoke test: drives the real wizard API over HTTP, the same way the UI does.
#
#   ./scripts/smoke-test.sh status        # server + security checks only (fast, no installs; used in CI)
#   ./scripts/smoke-test.sh cloud-only    # + installs claude/omniroute, configures the gateway, tests it
#   ./scripts/smoke-test.sh qwen3-4b      # + installs Ollama, pulls the model (also qwen3-8b | qwen3-14b | qwen4-35b)
#
# Run the non-"status" modes on a clean VM: they install software. State goes to $MEGALOMANIC_HOME.
set -euo pipefail

MODE="${1:-status}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
export MEGALOMANIC_HOME="${MEGALOMANIC_HOME:-$(mktemp -d)}"
LOG="$MEGALOMANIC_HOME/smoke-server.log"
mkdir -p "$MEGALOMANIC_HOME"

log() { echo "[smoke] $*"; }
die() { log "FAIL: $*"; [[ -f "$LOG" ]] && tail -n 20 "$LOG"; exit 1; }

node "$ROOT/bin/megalomanic.mjs" --no-open >"$LOG" 2>&1 &
SERVER_PID=$!
trap 'kill $SERVER_PID 2>/dev/null || true' EXIT

URL=""
for _ in $(seq 1 40); do
  URL="$(grep -o 'http://127.0.0.1:[0-9]*/?t=[A-Za-z0-9_-]*' "$LOG" | head -1 || true)"
  [[ -n "$URL" ]] && break
  sleep 0.5
done
[[ -n "$URL" ]] || die "server did not print its URL"
BASE="${URL%%\?*}"; BASE="${BASE%/}"
TOKEN="${URL##*t=}"
log "server up at $BASE"

get()  { curl -sS -H "x-megalomanic-token: $TOKEN" "$BASE$1"; }
post() { curl -sS -X POST -H "x-megalomanic-token: $TOKEN" -H 'content-type: application/json' -d "${2:-{\}}" "$BASE$1"; }
# Streaming steps answer with NDJSON; the last line must be {"type":"done"...}.
step() {
  local out last
  out="$(post "$1" "$2")" || die "$1 request failed"
  last="$(printf '%s\n' "$out" | tail -n 1)"
  [[ "$last" == *'"type":"done"'* ]] || die "$1 did not finish cleanly: $last"
  log "$1 ok"
}

code() { curl -s -o /dev/null -w '%{http_code}' "$@"; }

# --- security checks ---
[[ "$(code "$BASE/api/status")" == 401 ]] || die "/api/status must reject a missing token"
[[ "$(code -H "x-megalomanic-token: $TOKEN" -H 'Origin: http://evil.example' "$BASE/api/status")" == 403 ]] || die "foreign Origin must be rejected"
[[ "$(code -H 'Host: evil.example' "$BASE/")" == 403 ]] || die "foreign Host must be rejected"
[[ "$(code -X POST -H "x-megalomanic-token: $TOKEN" -d '{}' "$BASE/api/step/test")" == 415 ]] || die "non-JSON POST must be rejected"
[[ "$(code "$BASE/")" == 200 ]] || die "UI must be served"
log "security checks ok"

# --- status ---
STATUS="$(get /api/status)"
[[ "$STATUS" == *'"catalog"'* && "$STATUS" == *'"localModels"'* ]] || die "unexpected /api/status payload"
[[ "$STATUS" == *'qwen4:35b-a3b'* ]] || die "qwen4:35b-a3b missing from the local model catalog"
log "status ok"

[[ "$MODE" == status ]] && { log "PASSED ($MODE)"; exit 0; }

# --- installs ---
step /api/step/install '{"what":"claude"}'
step /api/step/install '{"what":"omniroute"}'

case "$MODE" in
  cloud-only) ;;
  qwen3-4b|qwen3-8b|qwen3-14b|qwen4-35b)
    declare -A TAGS=([qwen3-4b]=qwen3:4b [qwen3-8b]=qwen3:8b [qwen3-14b]=qwen3:14b [qwen4-35b]=qwen4:35b-a3b)
    step /api/step/install '{"what":"ollama"}'
    step /api/step/model "{\"tag\":\"${TAGS[$MODE]}\"}"
    ;;
  *) die "unknown mode: $MODE" ;;
esac

# Cloud-only has no local model and no keys, so there is nothing to configure; only the install is checked.
if [[ "$MODE" != cloud-only ]]; then
  step /api/step/configure '{"providers":[],"useLocal":true}'
  step /api/step/test '{}'
fi

log "PASSED ($MODE)"
