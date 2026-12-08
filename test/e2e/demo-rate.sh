#!/usr/bin/env bash
set -euo pipefail

recipe="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)/script/ci/record_demo.sh"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
mkdir -p "$work/script/ci"
cp "$recipe" "$work/script/ci/"
cat > "$work/script/ci/e2e.sh" <<'CAPTURE'
ffmpeg -v error -f lavfi -i "testsrc2=size=160x120:rate=$SOURCE_FPS" -t 10 \
  -c:v ffv1 "$VIEWER_CAPTURE_DIR/demo.nut"
ln -s demo.nut "$VIEWER_CAPTURE_DIR/demo.webm"
CAPTURE
cd "$work"
export MJ_REAL_ORIGIN=http://127.0.0.1:1 MJ_DEMO_PID=$$
SOURCE_FPS=60 bash script/ci/record_demo.sh
rate="$(ffprobe -v error -select_streams v:0 -show_entries stream=avg_frame_rate \
  -of csv=p=0 .demo-artifacts/demo.mp4)"
[[ "$rate" == 60/1 ]] || { echo "Expected 60/1, got $rate" >&2; exit 1; }
[[ "$(awk '!/^#/ {count++} END {print count}' .demo-artifacts/source.framemd5)" == 600 ]]
if SOURCE_FPS=25 bash script/ci/record_demo.sh > slow.log 2>&1; then
  echo 'Accepted a 25 fps capture' >&2
  exit 1
fi
grep 'Expected a real-time 60 fps source' slow.log
[[ ! -e .demo-artifacts/demo.mp4 ]]
echo 'Verified 60 fps export and rejection of 25 fps capture'
