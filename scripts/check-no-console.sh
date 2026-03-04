#!/usr/bin/env bash
set -euo pipefail
RESULT=$(grep -rn "console\." consumer/ api/src/ rule-engine/src/ opcua-server/src/ opcua-gateway/src/ --include="*.js" | grep -v node_modules || true)
if [ -n "$RESULT" ]; then
  echo "FAIL: console.* calls found:"
  echo "$RESULT"
  exit 1
fi
echo "PASS: No console.* calls found in service source files"
