#!/usr/bin/env bash
#
# Build Ennous for macOS with iCloud, for use outside the App Store: to
# try it on your own Mac, or as the direct download.
#
#   ENNOUS_SIGN_IDENTITY="Developer ID Application: Your Name (ABCDE12345)" \
#   ENNOUS_PROVISION_PROFILE=~/Downloads/Ennous_Developer_ID.provisionprofile \
#   npm run build:macos:icloud
#
# The profile and the identity have to belong together: a Developer ID
# profile with a Developer ID Application certificate, or a Mac App
# Development profile (with this Mac in it) with an Apple Development one.
# Its App ID needs iCloud Documents with the container
# iCloud.io.natelaffan.ennouswriter (README-TECHNICAL.md, "iCloud builds").
#
# The ordinary `npm run build:macos` is unchanged, and has no iCloud in it
# anywhere. Arguments go on to `tauri build`.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

fail() { echo "✗ $*" >&2; exit 1; }

: "${ENNOUS_SIGN_IDENTITY:?Set ENNOUS_SIGN_IDENTITY to the codesigning identity to sign with}"
: "${ENNOUS_PROVISION_PROFILE:?Set ENNOUS_PROVISION_PROFILE to a provisioning profile that goes with it}"
[[ -f "$ENNOUS_PROVISION_PROFILE" ]] || fail "No provisioning profile at $ENNOUS_PROVISION_PROFILE"
[[ "$(uname -s)" == "Darwin" ]] || fail "macOS builds need a Mac."

BUNDLE_ID="$(node -p "require('./src-tauri/tauri.conf.json').identifier")"
source scripts/macos-icloud.sh

OUT="$ROOT/src-tauri/target/icloud"
mkdir -p "$OUT"
PROFILE="$(cd "$(dirname "$ENNOUS_PROVISION_PROFILE")" && pwd)/$(basename "$ENNOUS_PROVISION_PROFILE")"
security cms -D -i "$PROFILE" > "$OUT/profile.plist" 2>/dev/null || fail "Can't read the provisioning profile $PROFILE."
icloud_granted "$OUT/profile.plist" \
  || fail "The profile doesn't grant $ICLOUD_CONTAINER. Turn on iCloud Documents with that container for the App ID, then make the profile again."
TEAM_ID="$("$PLISTBUDDY" -c 'Print :TeamIdentifier:0' "$OUT/profile.plist" 2>/dev/null)" || fail "The profile names no team."

ENTITLEMENTS="$OUT/Entitlements.plist"
rm -f "$ENTITLEMENTS"
"$PLISTBUDDY" -c "Add :com.apple.application-identifier string $TEAM_ID.$BUNDLE_ID" \
  -c "Add :com.apple.developer.team-identifier string $TEAM_ID" "$ENTITLEMENTS" >/dev/null
icloud_entitle "$OUT/profile.plist" "$ENTITLEMENTS"
plutil -lint "$ENTITLEMENTS" >/dev/null || fail "The generated entitlements don't parse: $ENTITLEMENTS"

OVERLAY="$OUT/tauri.icloud.json"
node -e '
  const [signingIdentity, entitlements, infoPlist, profile, out] = process.argv.slice(1);
  const macOS = { signingIdentity, entitlements, infoPlist, files: { "embedded.provisionprofile": profile } };
  require("fs").writeFileSync(out, JSON.stringify({ bundle: { macOS } }, null, 2));
' "$ENNOUS_SIGN_IDENTITY" "$ENTITLEMENTS" "$ICLOUD_INFO_PLIST" "$PROFILE" "$OVERLAY"

echo "▸ Building with iCloud ($ICLOUD_CONTAINER)…"
STARTED="$OUT/started"
touch "$STARTED"
npm run tauri -- build "$@" --config "$OVERLAY"

APP="$(find src-tauri/target -path '*/release/bundle/macos/*.app' -prune -newer "$STARTED" -print | head -n 1)"
[[ -n "$APP" ]] || fail "No app was built."
icloud_check "$APP"
echo "✓ $APP has iCloud. Open it once before giving it to anyone: macOS only checks the profile against the signature then."
