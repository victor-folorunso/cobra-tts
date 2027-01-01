#!/bin/sh
# Signs the Google Play file that GitHub built ("Android check", artifact cobra-aab) with the
# upload key on this PC, so that no key goes near GitHub.
# The password is read from the KEEP-SAFE note into the environment for this run only.
#
# Usage: sh scripts/sign-play.sh <run id>   (Git Bash, from mobile/)
set -e
RUN="${1:?the number of the Android check run}"
KEYS=C:/Users/victo/keystores
NOTE="$KEYS/cobratts-upload-KEEP-SAFE.txt"
[ -f "$NOTE" ] || { echo "Missing $NOTE"; exit 1; }
export COBRA_UPLOAD_PASSWORD
COBRA_UPLOAD_PASSWORD="$(sed -n 's/^password (store and key): //p' "$NOTE" | tr -d '\r')"
[ -n "$COBRA_UPLOAD_PASSWORD" ] || { echo "No password in $NOTE"; exit 1; }
OUT="dist/play-$RUN"
mkdir -p "$OUT"
[ -f "$OUT/app-release.aab" ] || gh run download "$RUN" -R victor-folorunso/cobra-tts -n cobra-aab -D "$OUT"
# Expo signs with a test key; Google Play takes only one signature
python -I - "$OUT/app-release.aab" "$OUT/cobra.aab" <<'PY'
import re, sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as old, zipfile.ZipFile(sys.argv[2], "w", zipfile.ZIP_DEFLATED) as new:
    for item in old.infolist():
        if not re.fullmatch(r"META-INF/(?:MANIFEST\.MF|[^/]+\.(?:SF|RSA|DSA|EC))", item.filename):
            new.writestr(item, old.read(item))
PY
jarsigner -keystore "$KEYS/cobratts-upload.keystore" -storepass:env COBRA_UPLOAD_PASSWORD -keypass:env COBRA_UPLOAD_PASSWORD \
  -sigalg SHA256withRSA -digestalg SHA-256 "$OUT/cobra.aab" cobratts-upload > /dev/null
SIGNERS="$(keytool -printcert -jarfile "$OUT/cobra.aab")"
echo "$SIGNERS" | grep -q "CN=wonderperk" && ! echo "$SIGNERS" | grep -q "Android Debug" || { echo "ERROR: not signed with the upload key"; exit 1; }
echo "Signed: $OUT/cobra.aab"
