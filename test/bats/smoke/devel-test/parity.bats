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
