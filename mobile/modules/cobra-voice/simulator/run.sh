#!/bin/bash
# Runs PagesCheck on an iPhone simulator: run.sh <folder with the page views> <name>
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
src=$1; name=$2
out=$(mktemp -d); app="$out/PagesCheck.app"; mkdir -p "$app"
sdk=$(xcrun --sdk iphonesimulator --show-sdk-path)
cc=(xcrun swiftc -sdk "$sdk" -target "$(uname -m)-apple-ios18.0-simulator" -swift-version 5 -g)
"${cc[@]}" -emit-library -static -emit-module -module-name ExpoModulesCore -parse-as-library \
  -emit-module-path "$out/ExpoModulesCore.swiftmodule" -o "$out/libExpoModulesCore.a" "$here/ExpoStub.swift"
"${cc[@]}" -parse-as-library -I "$out" -L "$out" -lExpoModulesCore -o "$app/PagesCheck" \
  "$src/PageBookView.swift" "$src/PdfBookView.swift" "$src/ReadingMarks.swift" "$here/PagesCheck.swift" \
  "$here/../../../widget/PlayIntent.swift" "$here/../../../widget/ContinueReading.swift"
cat > "$app/Info.plist" <<P
<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>check.pages</string><key>CFBundleExecutable</key><string>PagesCheck</string>
<key>CFBundleName</key><string>PagesCheck</string><key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleVersion</key><string>1</string><key>CFBundleShortVersionString</key><string>1</string>
<key>UILaunchScreen</key><dict/>
<key>UIApplicationSceneManifest</key><dict><key>UIApplicationSupportsMultipleScenes</key><false/></dict>
</dict></plist>
P
codesign -s - "$app"
xcrun simctl install booted "$app"
mkdir -p "$here/../../../build"
broken=0
for kind in text pdf; do
  log="$out/$kind.log"; shot="$here/../../../build/$name-$kind"
  ( xcrun simctl launch --console-pty booted check.pages $kind 2>&1 | tee "$log" ) &
  for _ in $(seq 150); do
    sleep 1
    if grep -q SCREENSHOT "$log" && [ ! -f "$out/$kind.1" ]; then
      touch "$out/$kind.1"; xcrun simctl io booted screenshot "$shot.png" || true
    fi
    if grep -q SCREENSHOT2 "$log" && [ ! -f "$out/$kind.2" ]; then
      touch "$out/$kind.2"; xcrun simctl io booted screenshot "$shot-widget.png" || true
    fi
    if grep -q SCREENSHOT3 "$log" && [ ! -f "$out/$kind.3" ]; then
      touch "$out/$kind.3"; xcrun simctl io booted screenshot "$shot-after.png" || true
    fi
    grep -qE "PAGES|CRASH|terminating" "$log" && break
  done
  sleep 2
  xcrun simctl terminate booted check.pages 2>/dev/null || true
  if grep -q "PAGES OK" "$log"; then echo "RESULT $name $kind: fine"; else
    echo "RESULT $name $kind: BROKEN"; broken=1
    sleep 5
    for f in $(ls -t ~/Library/Logs/DiagnosticReports/PagesCheck* 2>/dev/null | head -1); do echo "REPORT $f"; head -c 9000 "$f"; done
  fi
done
exit $broken
