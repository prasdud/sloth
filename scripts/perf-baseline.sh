#!/usr/bin/env bash
#
# Records the Phase 0 performance baselines into docs/perf.md.
# Build the release binary first:
#   (cd src-tauri && cargo build --release)
#
# Usage: pnpm perf:baseline
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BIN="$ROOT/src-tauri/target/release/sloth-note"

if [[ ! -x "$BIN" ]]; then
  echo "missing release binary at $BIN" >&2
  echo "run: (cd src-tauri && cargo build --release)" >&2
  exit 1
fi

WORKDIR="$(mktemp -d)"
LIBRARY="$WORKDIR/library"
LOG="$WORKDIR/app.log"

SLOTH_LIBRARY_DIR="$LIBRARY" "$BIN" >"$LOG" 2>&1 &
PID=$!

for _ in $(seq 1 200); do
  if grep -q 'sloth:ready-ms=' "$LOG" 2>/dev/null; then
    break
  fi
  sleep 0.1
done

READY_MS="$(sed -n 's/.*sloth:ready-ms=\([0-9][0-9]*\).*/\1/p' "$LOG" | head -n 1)"

# Let the webview settle before sampling memory.
sleep 4
RSS_KB="$(ps -o rss= -p "$PID" 2>/dev/null | tr -d ' ' || echo 0)"
kill "$PID" 2>/dev/null || true
wait "$PID" 2>/dev/null || true

echo "cold_start_ms=${READY_MS:-unavailable}"
echo "idle_rss_mb=$(( ${RSS_KB:-0} / 1024 ))"
echo "library=$LIBRARY"
echo "log=$LOG"
