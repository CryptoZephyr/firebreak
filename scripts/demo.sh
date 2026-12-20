#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

if [[ ! -f target/wasm32v1-none/out/firebreak_coordinator.wasm ]] || [[ ! -f target/wasm32v1-none/v2/firebreak_pod.wasm ]]; then
  bash scripts/build.sh
fi

if [[ ! -d scripts/node_modules ]]; then
  (cd scripts && npm install --no-audit --no-fund)
fi

node scripts/demo.mjs
bash scripts/secret-scan.sh
