#!/usr/bin/env bash
set -euo pipefail

expect_invalid() {
  local output status=0
  output="$(env "$1=$2" bash /entrypoint.sh 2>&1)" || status=$?
  [[ "$status" == 1 && "$output" == *"invalid $1"* ]] || {
    echo "Expected rejection of $1, got status $status: $output" >&2
    exit 1
  }
}

expect_invalid GZ_WS_HOST host/path
expect_invalid GZ_WS_PORT 65536
export GZ_WS_HOST= GZ_WS_PORT=
printf -v GZ_WS_AUTH_KEY "%0256d" 0
expect_invalid GZ_WS_AUTH_KEY "${GZ_WS_AUTH_KEY}x"
export GZ_WS_AUTH_KEY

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
assert.equal(response.headers.get('cache-control'), 'no-store');
const index = await response.text();
const deep = await fetch(origin + '/a/b/c', { redirect: 'manual' });
assert.equal(deep.status, 200);
assert.equal(deep.headers.get('cache-control'), 'no-store');
assert.equal(await deep.text(), index);
const bundlePath = index.match(/src="(\/assets\/[^"]+\.js)"/)?.[1];
assert.ok(bundlePath, 'index did not reference a JS bundle');
const bundle = await fetch(origin + bundlePath);
assert.ok(bundle.ok);
assert.equal(bundle.headers.get('cache-control'), 'no-store');
const js = await bundle.text();
assert.match(js, /host:"127\.0\.0\.1",port:"9002"/);
assert.ok(js.includes(process.env.GZ_WS_AUTH_KEY));
assert.doesNotMatch(js, /__GZ_VIEWER_/);
console.log('Runtime served the index and the rendered JS bundle');
JS

bash "$scripts/serve_parentage.sh" "$$"
