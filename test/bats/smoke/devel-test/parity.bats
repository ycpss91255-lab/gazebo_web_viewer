#!/usr/bin/env bats

setup() {
  repo="$(cd "$BATS_TEST_DIRNAME/../../../.." && pwd)"
  cd "$repo"
}

@test "runtime boot rejects a missing environment entry before invoking Docker" {
  run bash script/ci/runtime_boot_smoke.sh --print-expected-env setup.toml
  [ "$status" -eq 0 ]
  [[ "$output" == *'GZ_WS_PORT=9002'* ]]
  sed '/^env_2 = /d' setup.toml > "$BATS_TEST_TMPDIR/setup.toml"
  run bash script/ci/runtime_boot_smoke.sh --print-expected-env "$BATS_TEST_TMPDIR/setup.toml"
  [ "$status" -eq 1 ]
  [[ "$output" == *'missing GZ_WS_PORT'* ]]
}

@test "release gates protect publishing and require both browser tiers" {
  run node --test test/ci/workflow.test.mjs
  [ "$status" -eq 0 ]
}

@test "manual republish requires the exact tag commit and an existing release" {
  git init -q "$BATS_TEST_TMPDIR/repo"
  script="$repo/script/ci/check_republish.sh"
  cd "$BATS_TEST_TMPDIR/repo"
  git -c user.name=Fixture -c user.email=fixture@example.invalid commit -qm release --allow-empty
  git tag v0.1.0
  commit="$(git rev-parse HEAD)"
  cat > gh <<'SH'
#!/bin/sh
[ "$*" = 'release view v0.1.0' ] && [ "${PUBLISHED:-}" = yes ]
SH
  chmod +x gh
  export PATH="$PWD:$PATH"
  run bash "$script" v0.1.0 "$commit"
  [ "$status" -eq 1 ]
  [[ "$output" == *'Release v0.1.0 is required'* ]]
  run env PUBLISHED=yes bash "$script" v0.1.0 "$commit"
  [ "$status" -eq 0 ]
  git -c user.name=Fixture -c user.email=fixture@example.invalid commit -qm later --allow-empty
  run env PUBLISHED=yes bash "$script" v0.1.0 "$(git rev-parse HEAD)"
  [ "$status" -eq 1 ]
  [[ "$output" == *'does not point to'* ]]
}

@test "embedded example has a Docker target and documentation in four languages" {
  grep -Eq '^FROM .* AS example$' Dockerfile
  for suffix in '' .zh-TW .zh-CN .ja; do
    test -s "examples/embedded-site-demo/README$suffix.md"
  done
}

@test "delivery checks run in the image stages" {
  grep -Eq '^FROM runtime AS e2e-test$' Dockerfile
  grep -Eq '^FROM .* AS kcov-builder$' Dockerfile
  grep -Fq 'script/ci/shell_coverage.sh' Dockerfile
  grep -Fq 'test/bats/smoke/shared' script/ci/shell_coverage.sh
  grep -Fq 'serve_parentage.sh' script/ci/runtime_boot_smoke.sh
  grep -Fq 'runtime_tools.sh' Dockerfile
}

@test "coverage registers shell scripts even when their commands never run" {
  grep -Fq -- '--bash-parse-files-in-dirs=/src/script,/src/script/ci' script/ci/shell_coverage.sh
}

@test "template preparation requires all three config sentinels" {
  mkdir -p "$BATS_TEST_TMPDIR/dist/assets"
  bundle="$BATS_TEST_TMPDIR/dist/assets/viewer.js"
  templates="$BATS_TEST_TMPDIR/templates"
  printf '%s\n' '__GZ_VIEWER_HOST__' '__GZ_VIEWER_PORT__' > "$bundle"
  run bash script/ci/prepare-dist.sh "$BATS_TEST_TMPDIR/dist" "$templates"
  [ "$status" -eq 1 ]
  [ ! -e "$templates/viewer.js.tmpl" ]
  printf '%s\n' '__GZ_VIEWER_AUTH_KEY__' >> "$bundle"
  run bash script/ci/prepare-dist.sh "$BATS_TEST_TMPDIR/dist" "$templates"
  [ "$status" -eq 0 ]
  cmp "$bundle" "$templates/viewer.js.tmpl"
}

@test "deployment smoke removes its container when the run wrapper fails after creating it" {
  fixture="$BATS_TEST_TMPDIR/checkout"
  mkdir -p "$fixture/script/ci" "$BATS_TEST_TMPDIR/bin"
  cp setup.toml "$fixture/"
  cp script/ci/{runtime_boot_smoke.sh,free_port.mjs} "$fixture/script/ci/"
  for wrapper in setup build; do
    printf '#!/bin/sh\nexit 0\n' > "$fixture/script/$wrapper.sh"
  done
  cat > "$fixture/script/run.sh" <<'SH'
#!/bin/sh
touch "$SMOKE_TEST_STARTED"
exit 23
SH
  cat > "$BATS_TEST_TMPDIR/bin/docker" <<'SH'
#!/bin/sh
case "$1" in
  ps)
    if [ -f "$SMOKE_TEST_STARTED" ]; then echo failed-runtime; fi
    ;;
  rm)
    [ "$*" = 'rm -f failed-runtime' ] || exit 1
    touch "$SMOKE_TEST_REMOVED"
    ;;
esac
SH
  chmod +x "$fixture/script/"*.sh "$BATS_TEST_TMPDIR/bin/docker"
  export PATH="$BATS_TEST_TMPDIR/bin:$PATH"
  export SMOKE_TEST_STARTED="$BATS_TEST_TMPDIR/started"
  export SMOKE_TEST_REMOVED="$BATS_TEST_TMPDIR/removed"
  run bash "$fixture/script/ci/runtime_boot_smoke.sh"
  [ "$status" -eq 23 ]
  [ -f "$SMOKE_TEST_REMOVED" ]
}

@test "CI shell coverage gate rejects a report mutated below 27 percent" {
  mkdir -p "$BATS_TEST_TMPDIR/bin"
  report="$BATS_TEST_TMPDIR/coverage"
  sed "s|/tmp/viewer-coverage|$report|g" script/ci/shell_coverage.sh > "$BATS_TEST_TMPDIR/coverage.sh"
  cat > "$BATS_TEST_TMPDIR/bin/kcov" <<'SH'
#!/bin/sh
set -eu
mkdir -p "$3/bats"
python3 - "$3/bats/cobertura.xml" <<'PY'
import os
import sys
import xml.etree.ElementTree as ET

report = ET.Element("coverage")
for filename, total, covered in [
    ("script/entrypoint.sh", 1, 1),
    ("script/ci/example.sh", 1000, int(os.environ["COVERED_CI_LINES"])),
]:
    source = ET.SubElement(report, "class", filename=filename)
    lines = ET.SubElement(source, "lines")
    for index in range(total):
        ET.SubElement(lines, "line", number=str(index + 1), hits=str(int(index < covered)))
ET.ElementTree(report).write(sys.argv[1])
PY
SH
  chmod +x "$BATS_TEST_TMPDIR/bin/kcov"
  export PATH="$BATS_TEST_TMPDIR/bin:$PATH"
  run env COVERED_CI_LINES=271 bash "$BATS_TEST_TMPDIR/coverage.sh"
  [ "$status" -eq 0 ]
  [[ "$output" == *'ci/: 27.1%'* ]]
  run env COVERED_CI_LINES=269 bash "$BATS_TEST_TMPDIR/coverage.sh"
  [[ "$output" == *'ci/: 26.9%'* ]]
  [ "$status" -eq 1 ] || { printf 'Mutated report unexpectedly passed:\n%s\n' "$output"; return 1; }
  [[ "$output" == *'(minimum 27%)'* ]]
}

@test "browser e2e passes the live picture flag and rejects unknown options" {
  export DOCKER_CALLS="$BATS_TEST_TMPDIR/docker-calls"
  cat > "$BATS_TEST_TMPDIR/docker" <<'DOCKER'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "$DOCKER_CALLS"
DOCKER
  chmod +x "$BATS_TEST_TMPDIR/docker"
  export PATH="$BATS_TEST_TMPDIR:$PATH"
  export VIEWER_RUNTIME_IMAGE=fixture-runtime VIEWER_PRODUCER_IMAGE=fixture-producer
  export E2E_WS_PORT=1234 E2E_SERVE_PORT=5678

  run bash script/ci/e2e.sh --require-live-picture
  [ "$status" -eq 0 ]
  grep -F 'bash 5678 1234 true' "$DOCKER_CALLS"
  grep -F 'pendulum.sdf,target=/pendulum.sdf,readonly' "$DOCKER_CALLS"

  : > "$DOCKER_CALLS"
  run bash script/ci/e2e.sh --unrecognized
  [ "$status" -eq 2 ]
  [[ "$output" == *--unrecognized* ]]
  [ ! -s "$DOCKER_CALLS" ]
}
