#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SOURCE="${1:-}"
if [[ -z "$SOURCE" ]]; then
  echo "usage: scripts/build-icons.sh <source-icon.png>"
  exit 1
fi

mkdir -p "$ROOT/build/icon.iconset"
swift "$ROOT/scripts/make-icon.swift" "$SOURCE" "$ROOT/build/icon.png"
cp "$SOURCE" "$ROOT/build/icon-source.png"

sips -z 16 16 "$ROOT/build/icon.png" --out "$ROOT/build/icon.iconset/icon_16x16.png" >/dev/null
sips -z 32 32 "$ROOT/build/icon.png" --out "$ROOT/build/icon.iconset/icon_16x16@2x.png" >/dev/null
sips -z 32 32 "$ROOT/build/icon.png" --out "$ROOT/build/icon.iconset/icon_32x32.png" >/dev/null
sips -z 64 64 "$ROOT/build/icon.png" --out "$ROOT/build/icon.iconset/icon_32x32@2x.png" >/dev/null
sips -z 128 128 "$ROOT/build/icon.png" --out "$ROOT/build/icon.iconset/icon_128x128.png" >/dev/null
sips -z 256 256 "$ROOT/build/icon.png" --out "$ROOT/build/icon.iconset/icon_128x128@2x.png" >/dev/null
sips -z 256 256 "$ROOT/build/icon.png" --out "$ROOT/build/icon.iconset/icon_256x256.png" >/dev/null
sips -z 512 512 "$ROOT/build/icon.png" --out "$ROOT/build/icon.iconset/icon_256x256@2x.png" >/dev/null
sips -z 512 512 "$ROOT/build/icon.png" --out "$ROOT/build/icon.iconset/icon_512x512.png" >/dev/null
cp "$ROOT/build/icon.png" "$ROOT/build/icon.iconset/icon_512x512@2x.png"
iconutil -c icns "$ROOT/build/icon.iconset" -o "$ROOT/build/icon.icns"

"$ROOT/node_modules/.bin/png-to-ico" "$ROOT/build/icon.png" > "$ROOT/build/icon.ico"

echo "icons written to $ROOT/build"
echo "  icon.png / icon.icns / icon.ico"
