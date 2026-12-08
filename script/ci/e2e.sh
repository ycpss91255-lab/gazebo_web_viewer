#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."

case "${1:-}" in
  '') live_picture=false ;;
  --require-live-picture) live_picture=true ;;
  *)
    printf 'Unsupported browser e2e option: %s\n' "$1" >&2
    exit 2
    ;;
esac

suffix="$$-$RANDOM"
runtime_image="${VIEWER_RUNTIME_IMAGE:-gazebo-web-viewer:e2e-$suffix}"
producer_image="${VIEWER_PRODUCER_IMAGE:-gazebo-web-viewer:harmonic-test-$suffix}"
ws_port="${E2E_WS_PORT:-$(node script/ci/free_port.mjs)}"
serve_port="${E2E_SERVE_PORT:-$(node script/ci/free_port.mjs)}"
runtime="viewer-runtime-$suffix"
producer="viewer-producer-$suffix"

capture_dir="${VIEWER_CAPTURE_DIR:-}"
pause_worker=''
world_dir="$(mktemp -d)"
cleanup() {
  local status=$?
  if [[ -n "$pause_worker" ]]; then
    kill "$pause_worker" 2>/dev/null || true
    wait "$pause_worker" 2>/dev/null || true
    docker unpause "$producer" >/dev/null 2>&1 || true
  fi
  if (( status != 0 )); then
    docker logs --tail 50 "$runtime" >&2 || true
    docker logs --tail 50 "$producer" >&2 || true
  fi
  docker rm -f "$runtime" "$producer" >/dev/null 2>&1 || true
  rm -rf -- "$world_dir"
  if [[ -z "${VIEWER_RUNTIME_IMAGE:-}" ]]; then docker image rm "$runtime_image" >/dev/null 2>&1 || true; fi
  if [[ -z "${VIEWER_PRODUCER_IMAGE:-}" ]]; then docker image rm "$producer_image" >/dev/null 2>&1 || true; fi
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s test/e2e -p test_floor.py
world="$world_dir/pendulum.sdf"
python3 test/e2e/render_world.py > "$world"

if [[ -z "${VIEWER_RUNTIME_IMAGE:-}" ]]; then
  docker build --label "owner=${VIEWER_E2E_OWNER:-gazebo_web_viewer-r1}" --target runtime -t "$runtime_image" .
fi

producer_args=(--init --network host --name "$producer" --label "owner=${VIEWER_E2E_OWNER:-gazebo_web_viewer-r1}"
  -e "GZ_PARTITION=viewer-$suffix" -e "ROS_DOMAIN_ID=$((1 + RANDOM % 101))" -e "GZ_WS_PORT=$ws_port")
capture_mount=()
if [[ -n "$capture_dir" ]]; then
  if [[ -z "${VIEWER_PRODUCER_IMAGE:-}" ]]; then
    sim_source="$(realpath "${GAZEBO_SRC:-../gazebo}")"
    docker build --label "owner=${VIEWER_E2E_OWNER:-gazebo_web_viewer-r1}" --build-arg TEST_TOOLS_IMAGE=test-tools:v0.43.0-rc9 \
      --target stream -t "$producer_image" "$sim_source"
  fi
  docker run -d "${producer_args[@]}" -e GZ_WORLD=/pendulum.sdf \
    --mount "type=bind,source=$world,target=/pendulum.sdf,readonly" \
    "$producer_image" gz-up stream
  capture_mount+=(--mount "type=bind,source=$capture_dir,target=/capture")

  wait_for_marker() {
    local marker="$1" attempts="$2"
    for ((attempt=0; attempt<attempts; attempt++)); do
      [[ -f "$capture_dir/$marker" ]] && return
      sleep .25
    done
    echo "Timed out waiting for browser recording marker: $marker" >&2
    return 1
  }

  (
    wait_for_marker ready 300
    docker pause "$producer"
    wait_for_marker stalled 48
    docker unpause "$producer"
  ) &
  pause_worker=$!
else
  if [[ -z "${VIEWER_PRODUCER_IMAGE:-}" ]]; then
    docker build --label "owner=${VIEWER_E2E_OWNER:-gazebo_web_viewer-r1}" -f test/e2e/producer.Dockerfile -t "$producer_image" test/e2e
  fi
  docker run -d "${producer_args[@]}" \
    --mount "type=bind,source=$PWD/test/e2e/producer.sh,target=/producer.sh,readonly" \
    --mount "type=bind,source=$world,target=/pendulum.sdf,readonly" \
    --entrypoint bash "$producer_image" /producer.sh
fi

docker run -d --init --network host --name "$runtime" --label "owner=${VIEWER_E2E_OWNER:-gazebo_web_viewer-r1}" \
  -e "SERVE_PORT=$serve_port" -e "GZ_WS_PORT=$ws_port" "$runtime_image"

docker run --rm --init --network host --ipc host --label "owner=${VIEWER_E2E_OWNER:-gazebo_web_viewer-r1}" "${capture_mount[@]}" \
  --mount "type=bind,source=$PWD,target=/input,readonly" \
  mcr.microsoft.com/playwright:v1.52.0-noble bash -euc '
    mkdir /work
    cp /input/package{,-lock}.json /input/test/e2e/scene.mjs /work/
    cd /work
    npm ci --workspaces=false --no-audit --no-fund
    if [[ -d /capture ]]; then set -- "$@" /capture; fi
    node scene.mjs "$@"
  ' bash "$serve_port" "$ws_port" "$live_picture"

if [[ -n "$pause_worker" ]]; then
  wait "$pause_worker"
  pause_worker=''
fi
