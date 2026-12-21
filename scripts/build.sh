#!/usr/bin/env bash
set -euo pipefail

STELLAR_BIN="${STELLAR_BIN:-stellar}"
if ! command -v "$STELLAR_BIN" >/dev/null 2>&1; then
  if [[ -x "$HOME/.local/bin/stellar" ]]; then
    STELLAR_BIN="$HOME/.local/bin/stellar"
  else
    echo "stellar CLI (>=30.0.0) not found on PATH" >&2
    exit 1
  fi
fi

mkdir -p target/wasm32v1-none/v1 target/wasm32v1-none/v2 target/wasm32v1-none/out

echo "Building Firebreak contracts with $STELLAR_BIN..."
POD_VERSION=1 "$STELLAR_BIN" contract build --package firebreak-pod --out-dir target/wasm32v1-none/v1
POD_VERSION=2 "$STELLAR_BIN" contract build --package firebreak-pod --out-dir target/wasm32v1-none/v2
"$STELLAR_BIN" contract build --package firebreak-coordinator --out-dir target/wasm32v1-none/out
"$STELLAR_BIN" contract build --package pooled-vault --out-dir target/wasm32v1-none/out
"$STELLAR_BIN" contract build --package firebreak-oz-rwa --out-dir target/wasm32v1-none/out
"$STELLAR_BIN" contract build --package firebreak-oz-verifier --out-dir target/wasm32v1-none/out

echo "Built optimized Wasm artifacts:"
ls -lh target/wasm32v1-none/v1/*.wasm target/wasm32v1-none/v2/*.wasm target/wasm32v1-none/out/*.wasm
