#!/usr/bin/env bash
# Start the Addis Go API in the background and wait until it answers.
set -euo pipefail

cd "$(dirname "$0")/.."
PORT="${PORT:-3000}"
LOG="${LOG:-/tmp/addis-go-api.log}"

# Stop anything already holding the port, whatever started it.
if command -v lsof > /dev/null 2>&1; then
  lsof -ti "tcp:${PORT}" 2>/dev/null | xargs -r kill 2>/dev/null || true
fi
if command -v fuser > /dev/null 2>&1; then
  fuser -k "${PORT}/tcp" > /dev/null 2>&1 || true
fi
if [ -f /tmp/addis-go-api.pid ]; then
  kill "$(cat /tmp/addis-go-api.pid)" 2>/dev/null || true
fi
# Give the socket time to release.
for _ in $(seq 1 20); do
  if ! lsof -ti "tcp:${PORT}" > /dev/null 2>&1; then break; fi
  sleep 0.5
done

setsid nohup npx tsx src/index.ts > "$LOG" 2>&1 < /dev/null &
echo $! > /tmp/addis-go-api.pid

for _ in $(seq 1 60); do
  if curl -sf "http://localhost:${PORT}/api/health" > /dev/null 2>&1; then
    echo "API ready on :${PORT} (pid $(cat /tmp/addis-go-api.pid), log ${LOG})"
    exit 0
  fi
  sleep 0.5
done

echo "API failed to start. Log:" >&2
tail -30 "$LOG" >&2
exit 1
