#!/usr/bin/env bash
# Fetches IRremoteESP8266 (LGPL-2.1) at a pinned commit into the component folder.
# Used by CI and for local builds. Safe to re-run.
set -euo pipefail
cd "$(dirname "$0")/.."

IRREMOTE_TAG="v2.9.0"
IRREMOTE_SHA="8833210f93073b8f732130cf935e18693f93641b"
DEST="components/irremoteesp8266/IRremoteESP8266"

if [ -d "$DEST/.git" ] && [ "$(git -C "$DEST" rev-parse HEAD)" = "$IRREMOTE_SHA" ]; then
  echo "IRremoteESP8266 $IRREMOTE_TAG already present"
  exit 0
fi
rm -rf "$DEST"
git clone --quiet --depth 1 --branch "$IRREMOTE_TAG" \
  https://github.com/crankyoldgit/IRremoteESP8266.git "$DEST"
ACTUAL="$(git -C "$DEST" rev-parse HEAD)"
if [ "$ACTUAL" != "$IRREMOTE_SHA" ]; then
  echo "Unexpected commit $ACTUAL for $IRREMOTE_TAG (expected $IRREMOTE_SHA)" >&2
  exit 1
fi
echo "IRremoteESP8266 $IRREMOTE_TAG ($IRREMOTE_SHA) ready"
