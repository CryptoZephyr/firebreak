#!/usr/bin/env bash
set -euo pipefail

# Scan tracked files (or staged files if --staged is passed) for Stellar secret keys
# and common secret patterns. Exits non-zero if any hit is found.

PATTERN='(^|[^A-Z2-7])S[A-Z2-7]{55}([^A-Z2-7]|$)'

if [[ "${1:-}" == "--staged" ]]; then
  TARGETS=$(git diff --cached --name-only --diff-filter=ACM)
else
  TARGETS=$(git ls-files)
fi

if [[ -z "$TARGETS" ]]; then
  echo "secret-scan: no files to scan"
  exit 0
fi

FOUND=0
while IFS= read -r file; do
  [[ -f "$file" ]] || continue
  # Ignore this scanner itself
  [[ "$file" == "scripts/secret-scan.sh" ]] && continue
  if grep -En "$PATTERN" "$file" >/dev/null 2>&1; then
    echo "secret-scan: POSSIBLE STELLAR SECRET KEY in $file"
    FOUND=1
  fi
done <<< "$TARGETS"

if [[ "$FOUND" -ne 0 ]]; then
  echo "secret-scan: FAILED"
  exit 1
fi

echo "secret-scan: OK"
