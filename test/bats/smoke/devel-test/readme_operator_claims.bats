#!/usr/bin/env bats

@test "README headings and runtime variables match across languages" {
  cd "$BATS_TEST_DIRNAME/../../../.."
  run node --test test/ci/readme.test.mjs
  [ "$status" -eq 0 ]
}

@test "README check rejects undocumented entrypoint expansions" {
  cd "$BATS_TEST_DIRNAME/../../../.."
  fixture="$BATS_TEST_TMPDIR/checkout"
  mkdir -p "$fixture"/{doc/test,script,test/ci}
  cp README.md Dockerfile "$fixture/"
  cp doc/README.*.md "$fixture/doc/"
  cp doc/test/TEST.md "$fixture/doc/test/"
  cp script/entrypoint.sh "$fixture/script/"
  cp test/ci/readme.test.mjs "$fixture/test/ci/"

  run node --test "$fixture/test/ci/readme.test.mjs"
  [ "$status" -eq 0 ] || { printf "%s\n" "$output"; return 1; }

  for expansion in '${PARITY_TEST_UNDOCUMENTED:-}' '${PARITY_TEST_UNDOCUMENTED}' \
    '${PARITY_TEST_UNDOCUMENTED:=fallback}' '${#PARITY_TEST_UNDOCUMENTED}' \
    '${!PARITY_TEST_UNDOCUMENTED}' '${Parity_Test_2:+value}'; do
    cp script/entrypoint.sh "$fixture/script/"
    printf '\n: "%s"\n' "$expansion" >> "$fixture/script/entrypoint.sh"
    run node --test "$fixture/test/ci/readme.test.mjs"
    [ "$status" -eq 1 ] || { printf 'Undetected README mutation: %s\n%s\n' "$expansion" "$output"; return 1; }
    [[ "$output" == *'README.md: '* ]]
    [[ "$output" == *PARITY_TEST_UNDOCUMENTED* || "$output" == *Parity_Test_2* ]]
  done
}
