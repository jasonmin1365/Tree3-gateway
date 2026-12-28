#!/usr/bin/env bash
set -Eeuo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
docker run --rm --network none --read-only --cap-drop ALL \
  --security-opt no-new-privileges --memory 768m \
  --tmpfs /tmp:mode=1777,noexec,nosuid,size=96m --tmpfs /data \
  --dns=127.0.0.1 \
  -e TREE3_ISOLATED_TEST=yes -v "$PWD/test:/app/tree3/test:ro" \
  tree3-network:1.0.0 node test/container.mjs
