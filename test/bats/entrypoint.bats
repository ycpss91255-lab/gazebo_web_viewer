#!/usr/bin/env bats

setup() {
  export VIEWER_APP_DIR="$BATS_TEST_TMPDIR"
  export VIEWER_HOST_CONFIG="$BATS_TEST_TMPDIR/host.yaml"
  repo="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"
  mkdir -p "$VIEWER_APP_DIR/templates" "$VIEWER_APP_DIR/dist/assets"
  ln -s "$repo/script" "$VIEWER_APP_DIR/script"
  ln -s "$repo/node_modules" "$VIEWER_APP_DIR/node_modules"
  printf '%s\n' '["__GZ_VIEWER_HOST__","__GZ_VIEWER_PORT__","__GZ_VIEWER_AUTH_KEY__"]' \
    > "$VIEWER_APP_DIR/templates/viewer.js.tmpl"
  bundle="$VIEWER_APP_DIR/dist/assets/viewer.js"
  unset GZ_WS_HOST GZ_WS_PORT GZ_WS_AUTH_KEY SERVE_PORT VIEWER_EXAMPLE EXAMPLE_PORT
}

@test "rejects leading-zero WebSocket and serve ports" {
  run env GZ_WS_PORT=09002 bash "$repo/script/entrypoint.sh"
  [ "$status" -eq 1 ]
  [[ "$output" == *GZ_WS_PORT* ]]
  run env SERVE_PORT=tcp://localhost:05173 bash "$repo/script/entrypoint.sh"
  [ "$status" -eq 1 ]
  [[ "$output" == *SERVE_PORT* ]]
}

@test "rejects unsafe hosts and keys, and unsupported serve endpoints" {
  run env GZ_WS_HOST='host/path' bash "$repo/script/entrypoint.sh"
  [ "$status" -eq 1 ]
  [[ "$output" == *GZ_WS_HOST* ]]
  run env GZ_WS_AUTH_KEY='key,extra' bash "$repo/script/entrypoint.sh"
  [ "$status" -eq 1 ]
  [[ "$output" == *GZ_WS_AUTH_KEY* ]]
  run env SERVE_PORT=unix:/tmp/viewer.sock bash "$repo/script/entrypoint.sh"
  [ "$status" -eq 1 ]
  [[ "$output" == *SERVE_PORT* ]]
}

@test "renders from the original template on every boot" {
  run env GZ_WS_HOST=first.example GZ_WS_PORT=65535 GZ_WS_AUTH_KEY='abc._~-' \
    SERVE_PORT=tcp://localhost:5173 bash "$repo/script/entrypoint.sh"
  [ "$status" -eq 0 ]
  [ "$(cat "$bundle")" = '["first.example","65535","abc._~-"]' ]
  run bash "$repo/script/entrypoint.sh"
  [ "$status" -eq 0 ]
  [ "$(cat "$bundle")" = '["127.0.0.1","9002",""]' ]
  run bash "$repo/script/entrypoint.sh"
  [ "$status" -eq 0 ]
  [ "$(cat "$bundle")" = '["127.0.0.1","9002",""]' ]
}

@test "uses only network.public_ip and rejects a flat public_ip" {
  printf 'other:\n  public_ip: wrong.example\nnetwork:\n  public_ip: "gz.example" # browser\n' \
    > "$VIEWER_HOST_CONFIG"
  run env GZ_WS_HOST=env.example bash "$repo/script/entrypoint.sh"
  [ "$status" -eq 0 ]
  [ "$(cat "$bundle")" = '["gz.example","9002",""]' ]
  printf 'public_ip: flat.example\n' > "$VIEWER_HOST_CONFIG"
  run bash "$repo/script/entrypoint.sh"
  [ "$status" -eq 1 ]
  [[ "$output" == *network* ]]
}

@test "Vite removes the development query override branch from the production bundle" {
  templates="${VIEWER_BUILT_TEMPLATES:-$repo/apps/scene-only/dist/assets}"
  bundles=("$templates/"*.js.tmpl)
  if [[ ! -f "${bundles[0]}" ]]; then
    bundles=("$templates/"*.js)
  fi
  [ -f "${bundles[0]}" ]
  grep -q '__GZ_VIEWER_HOST__' "${bundles[@]}"
  run grep -E 'location\.search|\.get\("authKey"\)' "${bundles[@]}"
  [ "$status" -eq 1 ]
}

@test "production viewer bundle excludes the capture pose delay" {
  templates="${VIEWER_BUILT_TEMPLATES:-$repo/apps/scene-only/dist/assets}"
  bundles=("$templates/"*.js.tmpl)
  if [[ ! -f "${bundles[0]}" ]]; then
    bundles=("$templates/"*.js)
  fi
  [ -f "${bundles[0]}" ]
  run grep -Flo 'poseDelayMs' "${bundles[@]}"
  [ "$status" -eq 1 ]
}

@test "names each unsupported serve endpoint scheme" {
  for scheme in unix pipe; do
    run env SERVE_PORT="$scheme:/tmp/viewer" bash "$repo/script/entrypoint.sh"
    [ "$status" -eq 1 ]
    [[ "$output" == *"$scheme"* ]]
  done
}

@test "only the example uses EXAMPLE_PORT" {
  export SERVE_PORT=5175 EXAMPLE_PORT=8081
  run bash -c 'source "$1"; echo "$SERVE_PORT"' _ "$repo/script/entrypoint.sh"
  [ "$output" = 5175 ]
  export VIEWER_EXAMPLE=1
  run bash -c 'source "$1"; echo "$SERVE_PORT"' _ "$repo/script/entrypoint.sh"
  [ "$output" = 8081 ]
  unset EXAMPLE_PORT
  run bash -c 'source "$1"; echo "$SERVE_PORT"' _ "$repo/script/entrypoint.sh"
  [ "$output" = 8080 ]
}

@test "empty WebSocket settings render the defaults" {
  run env GZ_WS_HOST= GZ_WS_PORT= bash "$repo/script/entrypoint.sh"
  [ "$status" -eq 0 ]
  [ "$(cat "$bundle")" = '["127.0.0.1","9002",""]' ]
}

@test "auth keys accept 256 characters and reject 257" {
  printf -v key '%0256d' 0
  run env GZ_WS_AUTH_KEY="$key" bash "$repo/script/entrypoint.sh"
  [ "$status" -eq 0 ]
  run env GZ_WS_AUTH_KEY="${key}x" bash "$repo/script/entrypoint.sh"
  [ "$status" -eq 1 ]
  [[ "$output" == *GZ_WS_AUTH_KEY* ]]
}

@test "deep paths serve the index with no-store" {
  cd "$repo"
  echo viewer > "$VIEWER_APP_DIR/dist/index.html"
  node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import handler from 'serve-handler';
import config from './config/serve.json' with { type: 'json' };

config.public = process.env.VIEWER_APP_DIR + '/dist';
const server = createServer((req, res) => handler(req, res, config));
server.listen(0, '127.0.0.1', async () => {
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/a/b/c`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(await response.text(), 'viewer\n');
  } finally {
    server.close();
  }
});
JS
}
