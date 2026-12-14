#!/usr/bin/env bash
# Local build: fetches IRremoteESP8266, builds the web UI, then the firmware.
# Needs: git, Node.js >= 22 + npm, and an ESP-IDF v5.5 environment (". $IDF_PATH/export.sh").
# Extra arguments are passed to idf.py (e.g. tools/build.sh -p /dev/ttyUSB0 flash monitor).
set -euo pipefail
cd "$(dirname "$0")/.."

bash tools/fetch_deps.sh

(
  cd web
  npm install --no-audit --no-fund
  npm run build
)
test -s main/web/index.html.gz || { echo "web build did not produce main/web/index.html.gz" >&2; exit 1; }

if ! command -v idf.py >/dev/null 2>&1; then
  echo "idf.py not found: run '. \$IDF_PATH/export.sh' first" >&2
  exit 1
fi
idf.py build "$@"
