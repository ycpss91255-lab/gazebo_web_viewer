#!/usr/bin/env bash
set -euo pipefail

tag="${1:?Expected a release tag}"
commit="${2:?Expected the workflow commit}"
GITHUB_REF_NAME="$tag" bash "$(dirname "${BASH_SOURCE[0]}")/release_version.sh" >/dev/null
if [[ "$(git rev-parse --verify "refs/tags/$tag^{commit}")" != "$commit" ]]; then
  echo "Tag $tag does not point to $commit" >&2
  exit 1
fi
if ! gh release view "$tag" >/dev/null; then
  echo "Release $tag is required for republishing" >&2
  exit 1
fi
