#!/usr/bin/env bats

@test "README headings and runtime variables match across languages" {
  cd "$BATS_TEST_DIRNAME/../../../.."
  run node --test test/ci/readme.test.mjs
  [ "$status" -eq 0 ]
}
