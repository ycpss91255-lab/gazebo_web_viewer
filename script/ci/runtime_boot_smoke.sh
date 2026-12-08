#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."

# Parse the numbered setup.toml environment as TOML, before invoking Docker.
environment() {
  python3 - "$@" <<'PY'
import json
import sys
import tomllib

with open(sys.argv[1], 'rb') as source:
    settings = tomllib.load(source)
entries = dict(pair.split('=', 1) for key, pair in settings.get('environment', {}).items()
               if key.startswith('env_'))
required = {'GZ_WS_HOST', 'GZ_WS_PORT', 'SERVE_PORT'}
if missing := required - entries.keys():
    sys.exit('missing ' + ', '.join(sorted(missing)))
if len(sys.argv) == 2:
    for key, value in entries.items():
        print(f'{key}={value}')
else:
    print('[project]')
    print(f'name = {json.dumps(sys.argv[2])}')
    print('[environment]')
    overrides = dict(GZ_WS_HOST='runtime-smoke.example', GZ_WS_PORT=sys.argv[3], SERVE_PORT=sys.argv[4])
    for key, pair in settings['environment'].items():
        if key.startswith('env_'):
            name, value = pair.split('=', 1)
            print(f'{key} = {json.dumps(name + "=" + overrides.get(name, value))}')
PY
}

if [[ "${1:-}" == --print-expected-env ]]; then
  environment "${2:-setup.toml}"
  exit
fi

# A fresh checkout-shaped directory keeps generated compose, credentials and local overrides isolated.
root="$PWD"
scratch="$(mktemp -d)"
project="gz-viewer-runtime-$$-$RANDOM"
image="$project/gazebo_web_viewer:runtime"
cid=''
runtime_container() {
  docker ps -aq --filter "label=com.docker.compose.project=$project" \
    --filter label=com.docker.compose.service=runtime
}
cleanup() {
  local result=$?
  if [[ -z "$cid" ]]; then cid="$(runtime_container)" || true; fi
  if [[ "$result" != 0 && -n "$cid" ]]; then docker logs "$cid" >&2 || true; fi
  if [[ -n "$cid" ]] && ! docker rm -f "$cid" >/dev/null; then result=1; fi
  docker image rm "$image" >/dev/null 2>&1 || true
  rm -rf -- "$scratch"
  exit "$result"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
tar --exclude=.git --exclude=node_modules --exclude=dist/assets --exclude=apps/scene-only/dist \
  --exclude=examples/embedded-site-demo/dist --exclude=.demo-artifacts --exclude=log \
  --exclude='./.env*' --exclude=./compose.yaml --exclude=./setup.local.toml \
  --exclude=./config/host.yaml -cf - . | tar -xf - -C "$scratch"
cd "$scratch"
serve_port="$(node script/ci/free_port.mjs)"
ws_port="$(node script/ci/free_port.mjs)"
environment setup.toml "$project" "$ws_port" "$serve_port" > setup.local.toml
expected="$(environment setup.local.toml)"
export DOCKER_HUB_USER="$project" WS_PATH="$scratch"

./script/setup.sh apply
./script/build.sh -t runtime
./script/run.sh -t runtime -d
cid="$(runtime_container)"
[[ -n "$cid" ]]
for ((attempt = 0; attempt < 40; attempt++)); do
  [[ "$(docker inspect -f '{{.State.Status}} {{.RestartCount}}' "$cid")" == 'running 0' ]]
  if curl --max-time 2 -fsS "http://127.0.0.1:$serve_port/" > index.http; then break; fi
  sleep .25
done
docker exec "$cid" cat /app/dist/index.html | cmp index.http
while IFS='=' read -r name value; do
  [[ "$(docker exec "$cid" printenv "$name")" == "$value" ]] || {
    echo "Runtime environment differs for $name" >&2
    exit 1
  }
done <<< "$expected"
docker exec -i --user root "$cid" bash -s < "$root/script/ci/serve_parentage.sh"
[[ "$(docker inspect -f '{{.State.Status}} {{.RestartCount}}' "$cid")" == 'running 0' ]]
timeout 10s docker stop -t 8 "$cid" >/dev/null
[[ "$(docker inspect -f '{{.State.Status}} {{.State.ExitCode}}' "$cid")" =~ ^exited\ (0|143)$ ]]
echo "Runtime served its index, preserved every environment value, and stopped on SIGTERM"
