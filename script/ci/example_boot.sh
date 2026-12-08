#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."

suffix="$$-$RANDOM"
image="gazebo-web-viewer:example-$suffix"
container="gazebo-viewer-example-$suffix"
example_port="$(node script/ci/free_port.mjs)"
ws_port="$(node script/ci/free_port.mjs)"

cleanup() {
  if (( $? != 0 )); then docker logs "$container" >&2 || true; fi
  docker rm -f "$container" >/dev/null 2>&1 || true
  docker image rm "$image" >/dev/null 2>&1 || true
}
trap cleanup EXIT

docker build --target example -t "$image" .
docker run -d --init --name "$container" --label owner=gazebo_web_viewer-example-ci \
  --publish "127.0.0.1::$example_port" \
  -e "EXAMPLE_PORT=$example_port" -e SERVE_PORT=ignored-by-example \
  -e "GZ_WS_HOST=127.0.0.1" -e "GZ_WS_PORT=$ws_port" "$image"
published="$(docker port "$container" "$example_port/tcp")"
serve_port="${published##*:}"

curl --fail --silent --show-error --retry 15 --retry-all-errors --retry-delay 1 \
  --max-time 5 "http://127.0.0.1:$serve_port/" | grep 'id="scene-panel"'

docker run --rm --init --network host --ipc host --label owner=gazebo_web_viewer-example-ci \
  --mount "type=bind,source=$PWD,target=/input,readonly" \
  mcr.microsoft.com/playwright:v1.52.0-noble bash -euc '
    mkdir /work
    cp /input/package{,-lock}.json /input/test/e2e/mock.mjs /work/
    cd /work
    npm ci --workspaces=false --no-audit --no-fund
    node mock.mjs "$@" example
  ' bash "$serve_port" "$ws_port"
