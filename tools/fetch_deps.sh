#!/usr/bin/env bash
# Fetches IRremoteESP8266 (LGPL-2.1) at a pinned commit into the component folder.
# Used by CI and for local builds. Safe to re-run.
set -euo pipefail
cd "$(dirname "$0")/.."

IRREMOTE_TAG="v2.9.0"   # informational: the commit below is what is fetched
IRREMOTE_SHA="8833210f93073b8f732130cf935e18693f93641b"
IRREMOTE_URL="https://github.com/crankyoldgit/IRremoteESP8266.git"
DEST="components/irremoteesp8266/IRremoteESP8266"

if [ -d "$DEST/.git" ] && [ "$(git -C "$DEST" rev-parse HEAD 2>/dev/null)" = "$IRREMOTE_SHA" ]; then
  echo "IRremoteESP8266 $IRREMOTE_TAG already present"
  exit 0
fi

echo "Fetching IRremoteESP8266 $IRREMOTE_TAG ($IRREMOTE_SHA) into $DEST"
rm -rf "$DEST"
mkdir -p "$DEST"
git -C "$DEST" init -q
git -C "$DEST" remote add origin "$IRREMOTE_URL"
# Fetch exactly the pinned commit (no dependency on tags), retrying on network errors.
for attempt in 1 2 3; do
  if git -C "$DEST" fetch --depth 1 origin "$IRREMOTE_SHA"; then
    break
  fi
  if [ "$attempt" = 3 ]; then
    echo "ERROR: could not fetch $IRREMOTE_SHA from $IRREMOTE_URL" >&2
    exit 1
  fi
  echo "Fetch failed, retrying ($attempt/3)..." >&2
  sleep 5
done
git -C "$DEST" -c advice.detachedHead=false checkout -q FETCH_HEAD

ACTUAL="$(git -C "$DEST" rev-parse HEAD)"
if [ "$ACTUAL" != "$IRREMOTE_SHA" ]; then
  echo "ERROR: got commit $ACTUAL, expected $IRREMOTE_SHA" >&2
  exit 1
fi
if [ ! -f "$DEST/src/IRac.cpp" ]; then
  echo "ERROR: $DEST/src/IRac.cpp missing after checkout" >&2
  ls -la "$DEST" >&2
  exit 1
fi
echo "IRremoteESP8266 $IRREMOTE_TAG ready ($(ls "$DEST"/src/*.cpp | wc -l) source files)"
