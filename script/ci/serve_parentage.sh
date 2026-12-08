#!/usr/bin/env bash
set -euo pipefail

parent="${1:-1}"
for child in $(cat "/proc/$parent/task/$parent/children"); do
  mapfile -d '' -t args < "/proc/$child/cmdline"
  if [[ "${args[0]##*/}" == node && "${args[1]:-}" == /app/node_modules/serve/build/main.js ]]; then
    echo "Node serve is a direct child of PID $parent"
    exit 0
  fi
done
echo "PID $parent has no direct Node serve child" >&2
exit 1
