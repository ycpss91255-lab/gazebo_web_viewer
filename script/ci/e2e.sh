#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."

suffix="$$-$RANDOM"
runtime_image="${VIEWER_RUNTIME_IMAGE:-gazebo-web-viewer:e2e}"
producer_image="${VIEWER_PRODUCER_IMAGE:-gazebo-web-viewer:harmonic-test}"
ws_port="${E2E_WS_PORT:-$((30000 + RANDOM % 10000))}"
serve_port="${E2E_SERVE_PORT:-$((40000 + RANDOM % 10000))}"
runtime="viewer-runtime-$suffix"
producer="viewer-producer-$suffix"

if [[ -z "${VIEWER_RUNTIME_IMAGE:-}" ]]; then
  docker build --target runtime -t "$runtime_image" .
fi
if [[ -z "${VIEWER_PRODUCER_IMAGE:-}" ]]; then
  docker build -f test/e2e/producer.Dockerfile -t "$producer_image" test/e2e
fi

cleanup() {
  if (( $? != 0 )); then
    docker logs --tail 50 "$runtime" >&2 || true
    docker logs --tail 50 "$producer" >&2 || true
  fi
  docker rm -f "$runtime" "$producer" >/dev/null 2>&1 || true
}
trap cleanup EXIT

docker run -d --init --network host --name "$producer" \
  -e "GZ_PARTITION=viewer-$suffix" -e "GZ_WS_PORT=$ws_port" \
  --mount "type=bind,source=$PWD/test/e2e/producer.sh,target=/producer.sh,readonly" \
  --entrypoint bash "$producer_image" /producer.sh
docker run -d --init --network host --name "$runtime" \
  -e "SERVE_PORT=$serve_port" -e "GZ_WS_PORT=$ws_port" "$runtime_image"

capture_mount=()
if [[ -n "${VIEWER_CAPTURE_DIR:-}" ]]; then
  capture_mount+=(--mount "type=bind,source=$VIEWER_CAPTURE_DIR,target=/capture")
fi
docker run --rm --init --network host --ipc host "${capture_mount[@]}" \
  --mount "type=bind,source=$PWD,target=/input,readonly" \
  mcr.microsoft.com/playwright:v1.52.0-noble bash -euc '
    mkdir /work
    cp /input/package{,-lock}.json /input/test/e2e/scene.mjs /work/
    cd /work
    npm ci --workspaces=false --no-audit --no-fund
    if [[ -d /capture ]]; then set -- "$@" /capture; fi
    node scene.mjs "$@"
  ' bash "$serve_port" "$ws_port"
