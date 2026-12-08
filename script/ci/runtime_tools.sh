#!/usr/bin/env bash
set -euo pipefail

if sudo -n true 2>/dev/null; then
  echo 'Runtime has passwordless sudo' >&2
  exit 1
fi
for tool in git npm npx corepack sudo; do
  if command -v "$tool" >/dev/null; then
    echo "Unexpected runtime tool: $tool" >&2
    exit 1
  fi
done
