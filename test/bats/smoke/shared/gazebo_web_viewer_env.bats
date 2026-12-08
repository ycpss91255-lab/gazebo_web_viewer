#!/usr/bin/env bats

@test "entrypoint.sh is installed and executable" {
  [ -x /entrypoint.sh ]
}

@test "bash and node are available on PATH" {
  command -v bash
  command -v node
}
