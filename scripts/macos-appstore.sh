#!/usr/bin/env bash
#
# Build Ennous for the Mac App Store: a sandboxed, App Store–signed .app
# wrapped in a signed installer package, ready to upload.
#
#   ENNOUS_TEAM_ID=ABCDE12345 \
#   ENNOUS_APP_SIGN_IDENTITY="Apple Distribution: Your Name (ABCDE12345)" \
#   ENNOUS_INSTALLER_SIGN_IDENTITY="3rd Party Mac Developer Installer: Your Name (ABCDE12345)" \
#   ENNOUS_PROVISION_PROFILE=~/Downloads/Ennous_Mac_App_Store.provisionprofile \
#   npm run build:macos:appstore
#
# Optional:
#   ENNOUS_BUILD_NUMBER=42   CFBundleVersion for this upload. App Store
#                          Connect refuses a build number it has seen
#                          for the same version; defaults to the version.
#   ENNOUS_APPSTORE_TARGET   Rust target. Default universal-apple-darwin
#                          (Apple silicon + Intel); aarch64-apple-darwin
#                          for Apple silicon only.
#   ENNOUS_ICLOUD=1          Fail unless the build has iCloud. Without it the
#                          profile decides: iCloud is in when the profile
#                          grants the container, and left out otherwise.
#   ENNOUS_ICLOUD=0          Leave iCloud out whatever the profile grants.
#
# What it does (README-TECHNICAL.md, "Mac App Store build"):
#   1. Refuses an Xcode or macOS SDK older than 26: App Store Connect
#      has required them for uploads since 28 April 2026.
#   2. Fills in appstore/Entitlements.plist (sandbox, picked files,
#      bookmarks, outbound network) with the team and bundle id, adds
#      iCloud when the profile has it (scripts/macos-icloud.sh), and
#      writes a Tauri config overlay that signs with it and embeds the
#      provisioning profile.
#   3. Runs `tauri build` with src-tauri/tauri.appstore.conf.json (the
#      privacy manifest and the container migration manifest) and that
#      overlay.
#   4. Checks the result: signature, sandbox entitlement, profile,
#      manifests, Info.plist keys and the SDK the binary was linked with.
#   5. Wraps it in a .pkg signed with the installer identity.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

fail() { echo "✗ $*" >&2; exit 1; }

: "${ENNOUS_TEAM_ID:?Set ENNOUS_TEAM_ID to your Apple Developer team ID}"
: "${ENNOUS_APP_SIGN_IDENTITY:?Set ENNOUS_APP_SIGN_IDENTITY to your Apple Distribution (or 3rd Party Mac Developer Application) identity}"
: "${ENNOUS_INSTALLER_SIGN_IDENTITY:?Set ENNOUS_INSTALLER_SIGN_IDENTITY to your Mac Installer Distribution (3rd Party Mac Developer Installer) identity}"
: "${ENNOUS_PROVISION_PROFILE:?Set ENNOUS_PROVISION_PROFILE to the Mac App Store provisioning profile for this bundle id}"
[[ -f "$ENNOUS_PROVISION_PROFILE" ]] || fail "No provisioning profile at $ENNOUS_PROVISION_PROFILE"
[[ "$(uname -s)" == "Darwin" ]] || fail "Mac App Store builds need a Mac."

TARGET="${ENNOUS_APPSTORE_TARGET:-universal-apple-darwin}"
BUNDLE_ID="$(node -p "require('./src-tauri/tauri.conf.json').identifier")"
VERSION="$(node -p "require('./src-tauri/tauri.conf.json').version")"
PRODUCT="$(node -p "require('./src-tauri/tauri.conf.json').productName")"
BUILD_NUMBER="${ENNOUS_BUILD_NUMBER:-$VERSION}"
MIN_XCODE=26

# 1. Toolchain. The Rust linker links against whatever SDK xcrun picks,
#    so check that one, not just the Xcode version.
XCODE_VERSION="$(xcodebuild -version 2>/dev/null | awk '/^Xcode/ {print $2}')"
SDK_VERSION="$(xcrun --sdk macosx --show-sdk-version 2>/dev/null || true)"
[[ -n "$XCODE_VERSION" ]] || fail "xcodebuild not found: install Xcode $MIN_XCODE or later and run xcode-select."
(( ${XCODE_VERSION%%.*} >= MIN_XCODE )) || fail "Xcode $XCODE_VERSION is too old: App Store uploads need Xcode $MIN_XCODE or later."
[[ -n "$SDK_VERSION" ]] || fail "xcrun can't find the macOS SDK."
(( ${SDK_VERSION%%.*} >= MIN_XCODE )) || fail "The macOS SDK is $SDK_VERSION: App Store uploads need the $MIN_XCODE SDK or later (check xcode-select -p)."
echo "▸ Xcode $XCODE_VERSION, macOS SDK $SDK_VERSION"

if [[ "$TARGET" == "universal-apple-darwin" ]]; then
  NEED=(aarch64-apple-darwin x86_64-apple-darwin)
else
  NEED=("$TARGET")
fi
node scripts/gen-credits.mjs --check >/dev/null \
  || fail "Settings → Credits is out of date with the lockfiles: run npm run credits and commit the result."

INSTALLED="$(rustup target list --installed)"
for t in "${NEED[@]}"; do
  grep -qx "$t" <<<"$INSTALLED" || fail "Rust target $t isn't installed: rustup target add ${NEED[*]}"
done

# 2. Entitlements and the signing overlay, both per team, so generated
#    rather than committed.
OUT="$ROOT/src-tauri/target/appstore"
mkdir -p "$OUT"
ENTITLEMENTS="$OUT/Entitlements.plist"
sed -e "s/__TEAM_ID__/$ENNOUS_TEAM_ID/g" -e "s/__BUNDLE_ID__/$BUNDLE_ID/g" \
  src-tauri/appstore/Entitlements.plist > "$ENTITLEMENTS"
plutil -lint "$ENTITLEMENTS" >/dev/null || fail "The generated entitlements don't parse: $ENTITLEMENTS"

PROFILE="$(cd "$(dirname "$ENNOUS_PROVISION_PROFILE")" && pwd)/$(basename "$ENNOUS_PROVISION_PROFILE")"
security cms -D -i "$PROFILE" > "$OUT/profile.plist" 2>/dev/null || fail "Can't read the provisioning profile $PROFILE."
PROFILE_APP_ID="$(/usr/libexec/PlistBuddy -c 'Print :Entitlements:com.apple.application-identifier' "$OUT/profile.plist" 2>/dev/null || true)"
if [[ -n "$PROFILE_APP_ID" && "$PROFILE_APP_ID" != "$ENNOUS_TEAM_ID.$BUNDLE_ID" ]]; then
  fail "The provisioning profile is for $PROFILE_APP_ID, not $ENNOUS_TEAM_ID.$BUNDLE_ID."
fi

source scripts/macos-icloud.sh
HAS_ICLOUD=""
if [[ "${ENNOUS_ICLOUD:-}" != 0 ]] && icloud_granted "$OUT/profile.plist"; then
  HAS_ICLOUD=1
  icloud_entitle "$OUT/profile.plist" "$ENTITLEMENTS"
  echo "▸ With iCloud ($ICLOUD_CONTAINER)"
elif [[ "${ENNOUS_ICLOUD:-}" == 1 ]]; then
  fail "The profile doesn't grant $ICLOUD_CONTAINER: turn on iCloud Documents with it for the App ID, then make the profile again."
else
  echo "▸ Without iCloud: the app won't mention it (README-TECHNICAL.md, \"iCloud builds\")"
fi

OVERLAY="$OUT/tauri.appstore.signing.json"
node -e '
  const [identity, entitlements, profile, buildNumber, out, infoPlist] = process.argv.slice(1);
  const conf = { bundle: { macOS: {
    signingIdentity: identity,
    entitlements,
    bundleVersion: buildNumber,
    files: { "embedded.provisionprofile": profile },
    ...(infoPlist && { infoPlist }),
  } } };
  require("fs").writeFileSync(out, JSON.stringify(conf, null, 2));
' "$ENNOUS_APP_SIGN_IDENTITY" "$ENTITLEMENTS" "$PROFILE" "$BUILD_NUMBER" "$OVERLAY" "${HAS_ICLOUD:+$ICLOUD_INFO_PLIST}"

# 3. Build. App Store builds aren't notarized (Apple signs them on
#    upload), so keep Tauri's notarization credentials out of this run.
echo "▸ Building $PRODUCT $VERSION ($BUILD_NUMBER) for $TARGET…"
env -u APPLE_ID -u APPLE_PASSWORD -u APPLE_API_KEY -u APPLE_API_KEY_PATH -u APPLE_API_ISSUER \
  npm run tauri -- build --bundles app --target "$TARGET" \
    --config src-tauri/tauri.appstore.conf.json --config "$OVERLAY"

APP="src-tauri/target/$TARGET/release/bundle/macos/$PRODUCT.app"
[[ -d "$APP" ]] || fail "$APP wasn't produced."

# 4. Check what an App Store Connect upload checks, before uploading.
echo "▸ Checking the bundle…"
codesign --verify --deep --strict "$APP" || fail "The signature doesn't verify."
codesign -d --entitlements - "$APP" 2>/dev/null | grep -q "com.apple.security.app-sandbox" \
  || fail "The app isn't signed with the sandbox entitlement."
[[ -f "$APP/Contents/embedded.provisionprofile" ]] || fail "No embedded.provisionprofile in the bundle."
for f in PrivacyInfo.xcprivacy container-migration.plist; do
  [[ -f "$APP/Contents/Resources/$f" ]] || fail "Contents/Resources/$f is missing."
done
PLIST="$APP/Contents/Info.plist"
[[ "$(/usr/libexec/PlistBuddy -c 'Print :LSApplicationCategoryType' "$PLIST" 2>/dev/null)" == public.app-category.* ]] \
  || fail "Info.plist has no LSApplicationCategoryType (bundle.category in tauri.conf.json)."
[[ "$(/usr/libexec/PlistBuddy -c 'Print :ITSAppUsesNonExemptEncryption' "$PLIST" 2>/dev/null)" == "false" ]] \
  || fail "Info.plist lacks ITSAppUsesNonExemptEncryption = NO (src-tauri/Info.plist)."
BIN="$APP/Contents/MacOS/$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$PLIST")"
# Each architecture's load commands name the SDK it was linked with
# (LC_BUILD_VERSION, or LC_VERSION_MIN_MACOSX for a pre-10.14 floor).
LINKED="$(xcrun otool -arch all -l "$BIN" | awk '/LC_BUILD_VERSION|LC_VERSION_MIN_MACOSX/ {f = 1} f && $1 == "sdk" {print $2; f = 0}')"
[[ -n "$LINKED" ]] || fail "Couldn't read which SDK $BIN was linked with."
while read -r linked; do
  (( ${linked%%.*} >= MIN_XCODE )) || fail "The binary was linked against the $linked SDK; App Store Connect wants $MIN_XCODE or later."
done <<<"$LINKED"
[[ -z "$HAS_ICLOUD" ]] || icloud_check "$APP"
echo "  signature, sandbox, profile, manifests, Info.plist and SDK all check out"

# 5. The installer package App Store Connect takes.
PKG="$OUT/$PRODUCT-$VERSION-$BUILD_NUMBER.pkg"
echo "▸ Building the installer package…"
xcrun productbuild --sign "$ENNOUS_INSTALLER_SIGN_IDENTITY" --component "$APP" /Applications "$PKG"
echo "✓ $PKG"
echo
echo "Upload it with the Transporter app, or:"
echo "  xcrun altool --upload-app --type macos --file \"$PKG\" --apiKey <key id> --apiIssuer <issuer id>"
