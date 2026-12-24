#!/bin/bash
# Runs PagesCheck on an iPhone simulator: run.sh <folder with PageBookView.swift and ReadingMarks.swift> <name>
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
src=$1; name=$2
out=$(mktemp -d); app="$out/PagesCheck.app"; mkdir -p "$app"
sdk=$(xcrun --sdk iphonesimulator --show-sdk-path)
cc=(xcrun swiftc -sdk "$sdk" -target "$(uname -m)-apple-ios18.0-simulator" -swift-version 5 -g)
"${cc[@]}" -emit-library -static -emit-module -module-name ExpoModulesCore -parse-as-library \
  -emit-module-path "$out/ExpoModulesCore.swiftmodule" -o "$out/libExpoModulesCore.a" "$here/ExpoStub.swift"
"${cc[@]}" -parse-as-library -I "$out" -L "$out" -lExpoModulesCore -o "$app/PagesCheck" \
  "$src/PageBookView.swift" "$src/ReadingMarks.swift" "$here/PagesCheck.swift" \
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
( xcrun simctl launch --console-pty booted check.pages 2>&1 | tee "$out/log" ) &
for _ in $(seq 90); do
  sleep 1
  if grep -q SCREENSHOT "$out/log" && [ ! -f "$out/shot" ]; then
    touch "$out/shot"; xcrun simctl io booted screenshot "$here/../../../build/$name.png" || true
  fi
  if grep -q SCREENSHOT2 "$out/log" && [ ! -f "$out/shot2" ]; then
    touch "$out/shot2"; xcrun simctl io booted screenshot "$here/../../../build/$name-widget.png" || true
  fi
  grep -qE "PAGES|CRASH|terminating" "$out/log" && break
done
sleep 2
xcrun simctl terminate booted check.pages 2>/dev/null || true
grep -q "PAGES OK" "$out/log" && echo "RESULT $name: fine" || { echo "RESULT $name: BROKEN"; exit 1; }
