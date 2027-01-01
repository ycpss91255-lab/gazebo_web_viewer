#!/usr/bin/env bash
set -euo pipefail

scripts="$(dirname "${BASH_SOURCE[0]}")"
export SMOKE_PORT="$(node "$scripts/free_port.mjs")"
export SERVE_PORT="tcp://127.0.0.1:$SMOKE_PORT"
export EXAMPLE_PORT=invalid
/usr/local/lib/base/entrypoint.sh sh -c \
  'exec node /app/node_modules/serve/build/main.js --config /app/serve.json --no-port-switching --listen "$SERVE_PORT" /app/dist' &
server=$!
trap 'kill "$server" 2>/dev/null || true; wait "$server" 2>/dev/null || true' EXIT

node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import { setTimeout } from 'node:timers/promises';

const origin = `http://127.0.0.1:${process.env.SMOKE_PORT}`;
let response;
for (let attempt = 0; attempt < 30 && !response; attempt++) {
  response = await fetch(origin).catch(() => undefined);
  if (!response) await setTimeout(250);
}
assert.ok(response?.ok, 'runtime did not serve the index');
const bundlePath = (await response.text()).match(/src="(\/assets\/[^"]+\.js)"/)?.[1];
assert.ok(bundlePath, 'index did not reference a JS bundle');
const bundle = await fetch(origin + bundlePath);
assert.ok(bundle.ok);
assert.equal(bundle.headers.get('cache-control'), 'no-store');
const js = await bundle.text();
assert.match(js, /127\.0\.0\.1/);
assert.doesNotMatch(js, /__GZ_VIEWER_/);
console.log('Runtime served the index and the rendered JS bundle');
JS

bash "$scripts/serve_parentage.sh" "$$"
