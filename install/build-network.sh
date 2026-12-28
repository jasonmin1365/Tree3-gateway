#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."

# Keep the Docker build context in sync with the reviewed network sources.
export LC_ALL=C
manifest=$(mktemp)
trap 'rm -f -- "$manifest"' EXIT
awk '$2 ~ /^network\// {print}' SHA256SUMS > "$manifest"
[[ -s $manifest ]] || { echo '网络面板校验清单为空。' >&2; exit 1; }
sha256sum -c "$manifest"
diff -u <(awk '{print $2}' "$manifest" | sort) \
  <(printf '%s\n' network/{.dockerignore,Dockerfile,mihomo.sh,package.json,package-lock.json,lib/*.mjs,public/*} | sort)
docker build --pull -t tree3-network:1.0.0 network
