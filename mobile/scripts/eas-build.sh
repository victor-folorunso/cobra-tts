#!/bin/sh
# Starts an Expo (EAS) cloud build with our own signing files.
# iOS: the shared Apple Distribution certificate + Cobra's App Store profile,
# both kept OUTSIDE the repo, in ~/keystores or $COBRA_SIGNING_DIR.
# credentials.json (paths + password) exists only during the upload, then is
# deleted; it is gitignored and never committed.
# Usage: sh scripts/eas-build.sh [ios] [production]
set -e
cd "$(dirname "$0")/.."
PLATFORM="${1:-ios}"
PROFILE="${2:-production}"
KEYS="${COBRA_SIGNING_DIR:-$HOME/keystores}"
command -v cygpath >/dev/null && KEYS="$(cygpath -m "$KEYS")"
trap 'rm -f credentials.json' EXIT
PW="$(tr -d '\r\n' < "$KEYS/contactsync-ios-dist.p12.password.txt")"
[ -n "$PW" ] || { echo "No .p12 password"; exit 1; }
cat > credentials.json <<JSON
{"ios":{"provisioningProfilePath":"$KEYS/cobratts-appstore.mobileprovision","distributionCertificate":{"path":"$KEYS/contactsync-ios-dist.p12","password":"$PW"}}}
JSON
npx -y eas-cli@latest build -p "$PLATFORM" --profile "$PROFILE" --non-interactive --no-wait
