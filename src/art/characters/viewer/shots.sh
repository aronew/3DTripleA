#!/bin/sh
# Usage: sh src/art/characters/viewer/shots.sh <name> "<query>" [w h]   -> captures/tmp/b_<name>.png
cd "$(dirname "$0")/../../../.." && timeout 180 node tools/capture.mjs --url "http://localhost:${PORT:-5173}/tools/viewers/b_turntable.html?still=1&$2" --out "captures/tmp/b_$1.png" --w "${3:-960}" --h "${4:-540}" --wait 800 2>&1 | grep -E "pageerror|error: |Error:" | grep -v "GPU stall" | head -5
