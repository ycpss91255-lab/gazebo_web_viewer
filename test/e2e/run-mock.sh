#!/usr/bin/env bash
set -euo pipefail
cd /test/e2e

run_case() (
  mode="$1"
  export VIEWER_APP_DIR="$2"
  export SERVE_PORT="$(node free_port.mjs)"
  export GZ_WS_PORT="$(node free_port.mjs)"
  export GZ_WS_AUTH_KEY=''
  if [[ "$mode" == auth ]]; then export GZ_WS_AUTH_KEY=wrong-key; fi
  /usr/local/lib/base/entrypoint.sh node /app/node_modules/serve/build/main.js \
    --config /app/serve.json --no-port-switching --listen "tcp://127.0.0.1:$SERVE_PORT" "$VIEWER_APP_DIR/dist" &
  server="$!"
  trap 'kill "$server" 2>/dev/null || true; wait "$server" 2>/dev/null || true' EXIT
  node --input-type=module <<'JS'
import { setTimeout } from 'node:timers/promises';
for (let attempt = 0; attempt < 40; attempt++) {
  const response = await fetch(`http://127.0.0.1:${process.env.SERVE_PORT}/`).catch(() => undefined);
  if (response?.ok) process.exit(0);
  await setTimeout(250);
}
throw new Error('Test viewer did not start');
JS
  node mock.mjs "$SERVE_PORT" "$GZ_WS_PORT" "$mode"
)

run_case scene /app
run_case disconnect /app
run_case exhausted /app
run_case refused /app
run_case timeout /app
run_case auth /app
run_case example /embedded
