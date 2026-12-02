#!/usr/bin/env bash
# Zip src/ into a Chrome Web Store upload (manifest.json at zip root) with
# pre-flight sealing checks.
set -euo pipefail
cd "$(dirname "$0")/.."

python3 -c '
import json, pathlib, sys
m = json.loads(pathlib.Path("src/manifest.json").read_text())
assert m.get("manifest_version") == 3, "manifest_version must be 3"
assert "<all_urls>" not in m.get("host_permissions", []), "host_permissions must not include <all_urls>"
assert "storage-service.js" not in m["content_scripts"][0]["js"], "storage-service.js must not be in content_scripts"
print("Manifest OK: v" + m["version"])
'

# Block remote CDN URLs, debug flags, and legacy icon junk from ever shipping.
if grep -rn "cdn\.jsdelivr\.net" src/ >/dev/null 2>&1; then
  echo "FAIL: cdn.jsdelivr.net found in src/ (CWS remote hosted code risk)" >&2
  exit 1
fi
if grep -rnE "DEBUG\s*=\s*true" src/ >/dev/null 2>&1; then
  echo "FAIL: DEBUG=true found in src/" >&2
  exit 1
fi
if [[ -d src/icons/icon_black || -d src/icons/icon_white ]]; then
  echo "FAIL: legacy icon_black/icon_white directories still present in src/icons/" >&2
  exit 1
fi

VERSION=$(python3 -c "import json;print(json.load(open('src/manifest.json'))['version'])")
OUT="dist/talktype-extension-${VERSION}.zip"
mkdir -p dist
rm -f "$OUT"
( cd src && zip -qr "../$OUT" . -x '*.DS_Store' -x '__MACOSX/*' -x '*.map' )
echo "→ $OUT ($(du -h "$OUT" | cut -f1))"
unzip -l "$OUT" | tail -1
