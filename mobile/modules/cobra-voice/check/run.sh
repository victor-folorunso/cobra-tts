#!/bin/bash
# Builds and runs main.swift on a Mac with Apple silicon: run.sh <work folder>
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); ios="$here/../ios"
mkdir -p "$1"; work=$(cd "$1" && pwd)
node "$here/cases.mjs" "$work"
release=https://github.com/gradium-ai/xn-ptts/releases/download/v0.10.1
(curl -fsSL --retry 5 --create-dirs --parallel -K "$work/kokoro.curl") &
(curl -fsSL --retry 5 -o "$work/p.zip" $release/phonon-31m-en-coreml.zip && unzip -q "$work/p.zip" -d "$work/unzipped") && mv "$work"/unzipped/phonon-* "$work/phonon" &
(curl -fsSL --retry 5 -o "$work/c.zip" $release/PhononCore.xcframework.zip && unzip -q "$work/c.zip" -d "$work")
echo "dbea482f72283338c04f590b6586aadd170ae0373e848b286b7379ae2a116c15  $work/c.zip" | shasum -a 256 -c
core="$work/PhononCore.xcframework/macos-arm64"
find "$ios/Kokoro" "$ios/Phonon" -name '*.swift' -print0 | xargs -0 xcrun swiftc -O -swift-version 5 -target arm64-apple-macos15.0 \
  -I "$core/Headers" -L "$core" -lptts_ffi -lc++ -framework CoreML -framework CoreVideo -framework Accelerate -framework NaturalLanguage \
  -framework Metal -framework PDFKit -framework IOSurface -framework AVFoundation -framework Security -framework SystemConfiguration -o "$work/check" \
  "$ios/KokoroEngine.swift" "$ios/PhononEngine.swift" "$ios/VoiceFiles.swift" "$ios/PdfLines.swift" "$here/main.swift"
wait
"$work/check" "$work" "$here/pdfs" | tee "$work/out.log"
grep -q '^DONE' "$work/out.log"; ! grep -q '^BROKEN' "$work/out.log"
