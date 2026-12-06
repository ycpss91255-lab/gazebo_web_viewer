#!/usr/bin/env bash
set -eo pipefail

source /opt/ros/jazzy/setup.bash
world="$(find /opt/ros/jazzy -path '*/worlds/shapes.sdf' -print -quit)"
test -n "$world"
gz sim -s -r "$world" &
sim=$!
trap 'kill "$sim" 2>/dev/null || true' EXIT
for ((attempt = 0; attempt < 60; attempt++)); do
  kill -0 "$sim"
  if gz service -l | grep '^/world/.*/scene/info$' >/dev/null; then
    break
  fi
  sleep 0.5
done
if (( attempt == 60 )); then
  echo 'Gazebo scene service unavailable' >&2
  exit 1
fi
cat > /tmp/viewer.gzlaunch <<XML
<gz version="1.0">
  <plugin name="gz::launch::WebsocketServer" filename="gz-launch-websocket-server">
    <port>${GZ_WS_PORT}</port>
  </plugin>
</gz>
XML
gz launch /tmp/viewer.gzlaunch
