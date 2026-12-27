#!/bin/bash
# Runs VoiceTest on the emulator that is on: android.sh <folder with apk/test.apk and cobra/>
set -euo pipefail
adb push "$1/cobra" /data/local/tmp/ > /dev/null
adb shell chmod -R a+rX /data/local/tmp/cobra
adb install -g "$1/apk/test.apk"
mkdir -p "$1/out"
adb shell am instrument -w app.cobratts.voice.test/androidx.test.runner.AndroidJUnitRunner | tee "$1/out/test.log"
adb pull /sdcard/Android/data/app.cobratts.voice.test/files/out "$1/out" || true
adb logcat -d -t 4000 > "$1/out/logcat.txt"
grep -q '^OK (' "$1/out/test.log"
