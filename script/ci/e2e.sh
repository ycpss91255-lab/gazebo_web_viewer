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

source script/ci/docker-labels.sh gazebo_web_viewer-r1
build=(docker build)
if [[ -n "${VIEWER_E2E_BUILDER:-}" ]]; then
  build=(docker buildx build --builder "$VIEWER_E2E_BUILDER" --load)
fi
image_prefix="${VIEWER_E2E_IMAGE_PREFIX:-gazebo-web-viewer}"
suffix="$$-$RANDOM"
runtime_image="${VIEWER_RUNTIME_IMAGE:-$image_prefix:e2e-$suffix}"
producer_image="${VIEWER_PRODUCER_IMAGE:-$image_prefix:harmonic-test-$suffix}"
ws_port="${E2E_WS_PORT:-$(node script/ci/free_port.mjs)}"
serve_port="${E2E_SERVE_PORT:-$(node script/ci/free_port.mjs)}"
runtime="viewer-runtime-$suffix"
producer="viewer-producer-$suffix"

capture_dir="${VIEWER_CAPTURE_DIR:-}"
browser_image=mcr.microsoft.com/playwright:v1.52.0-noble
capture_image=''
world_dir="$(mktemp -d)"
cleanup() {
  local status=$?
  if (( status != 0 )); then
    docker logs --tail 50 "$runtime" >&2 || true
    docker logs --tail 50 "$producer" >&2 || true
  fi
  docker rm -f "$runtime" "$producer" >/dev/null 2>&1 || true
  rm -rf -- "$world_dir"
  if [[ -z "${VIEWER_RUNTIME_IMAGE:-}" ]]; then docker image rm "$runtime_image" >/dev/null 2>&1 || true; fi
  if [[ -z "${VIEWER_PRODUCER_IMAGE:-}" ]]; then docker image rm "$producer_image" >/dev/null 2>&1 || true; fi
  if [[ -n "$capture_image" ]]; then docker image rm "$capture_image" >/dev/null 2>&1 || true; fi
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s test/e2e -p test_floor.py
world="$world_dir/pendulum.sdf"
python3 test/e2e/render_world.py > "$world"

if [[ -z "${VIEWER_RUNTIME_IMAGE:-}" ]]; then
  "${build[@]}" "${docker_labels[@]}" --target runtime -t "$runtime_image" .
fi

producer_args=(--init --network host --name "$producer" "${docker_labels[@]}"
  -e "GZ_PARTITION=viewer-$suffix" -e "ROS_DOMAIN_ID=$((1 + RANDOM % 101))" -e ROS_AUTOMATIC_DISCOVERY_RANGE=LOCALHOST -e "GZ_WS_PORT=$ws_port")
browser_args=()
if [[ -n "$capture_dir" ]]; then
  capture_image="$image_prefix:capture-$suffix"
  "${build[@]}" "${docker_labels[@]}" \
    --build-arg "BROWSER_IMAGE=$browser_image" -f test/e2e/capture.Dockerfile -t "$capture_image" test/e2e
  browser_image="$capture_image"
  if [[ -z "${VIEWER_PRODUCER_IMAGE:-}" ]]; then
    sim_source="$(realpath "${GAZEBO_SRC:-../gazebo}")"
    "${build[@]}" "${docker_labels[@]}" --build-arg TEST_TOOLS_IMAGE=test-tools:v0.43.0-rc9 \
      --target stream -t "$producer_image" "$sim_source"
  fi
  docker run -d "${producer_args[@]}" -e GZ_WORLD=/pendulum.sdf -e GZ_WS_PUBLICATION_HZ=240 \
    --mount "type=bind,source=$world,target=/pendulum.sdf,readonly" \
    "$producer_image" gz-up stream
  browser_args+=(--mount "type=bind,source=$capture_dir,target=/capture")
  if [[ -n "${VIEWER_E2E_RENDER_DEVICE:-}" ]]; then
    browser_args+=(--device "$VIEWER_E2E_RENDER_DEVICE" -e VIEWER_E2E_RENDER_DEVICE)
  fi

else
  if [[ -z "${VIEWER_PRODUCER_IMAGE:-}" ]]; then
    "${build[@]}" "${docker_labels[@]}" -f test/e2e/producer.Dockerfile -t "$producer_image" test/e2e
  fi
  docker run -d "${producer_args[@]}" \
    --mount "type=bind,source=$PWD/test/e2e/producer.sh,target=/producer.sh,readonly" \
    --mount "type=bind,source=$world,target=/pendulum.sdf,readonly" \
    --entrypoint bash "$producer_image" /producer.sh
fi

docker run -d --init --network host --name "$runtime" "${docker_labels[@]}" \
  -e "SERVE_PORT=$serve_port" -e "GZ_WS_PORT=$ws_port" "$runtime_image"

if [[ "${VIEWER_E2E_WSL_GPU:-}" == 1 ]]; then
  browser_args+=(-v /usr/lib/wsl:/usr/lib/wsl:ro -e LD_LIBRARY_PATH=/usr/lib/wsl/lib -e GALLIUM_DRIVER=d3d12)
fi

docker run --rm --init --network host --ipc host "${docker_labels[@]}" "${browser_args[@]}" \
  --mount "type=bind,source=$PWD,target=/input,readonly" \
  "$browser_image" bash -euc '
    mkdir /work
    cp /input/package{,-lock}.json /input/test/e2e/{scene,capture-demo}.mjs /work/
    cd /work
    npm ci --workspaces=false --no-audit --no-fund
    if [[ -d /capture ]]; then
      exec xvfb-run -a -s "-screen 0 640x360x24" node scene.mjs "$@" /capture
    fi
    node scene.mjs "$@"
  ' bash "$serve_port" "$ws_port" "$live_picture"
