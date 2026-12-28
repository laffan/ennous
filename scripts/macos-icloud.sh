# iCloud for the macOS builds. Sourced, not run: macos-appstore.sh and
# macos-build-icloud.sh use it (README-TECHNICAL.md, "iCloud builds").
#
# A build has iCloud when its provisioning profile grants Ennous's
# container, and only then: signed for iCloud without that, macOS refuses
# to start the app. Everything else about it follows from the same check,
# so an app that can't use iCloud never mentions it.
#
# Needs ROOT (the working directory too) and BUNDLE_ID, and `fail`.

ICLOUD_CONTAINER="iCloud.$BUNDLE_ID"
ICLOUD_INFO_PLIST="$ROOT/src-tauri/icloud/Info.plist"
PLISTBUDDY="${PLISTBUDDY:-/usr/libexec/PlistBuddy}"

# The values of one key of a profile's entitlements, one a line.
_profile_values() {
  "$PLISTBUDDY" -c "Print :Entitlements:$2" "$1" 2>/dev/null | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' || true
}

# icloud_granted <decoded profile>: does it grant the container?
icloud_granted() {
  _profile_values "$1" com.apple.developer.ubiquity-container-identifiers | grep -qxF "$ICLOUD_CONTAINER"
}

# icloud_entitle <decoded profile> <entitlements>: add the iCloud
# entitlements to the file the app is signed with.
icloud_entitle() {
  "$PLISTBUDDY" -c "Merge src-tauri/icloud/Entitlements.plist" "$2" >/dev/null || fail "Couldn't add the iCloud entitlements to $2."
  local key=com.apple.developer.icloud-container-environment granted environment=""
  granted="$(_profile_values "$1" "$key")"
  if grep -qxF Production <<<"$granted"; then environment=Production
  elif grep -qxF Development <<<"$granted"; then environment=Development; fi
  if [[ -n "$environment" ]]; then
    "$PLISTBUDDY" -c "Add :$key string $environment" "$2" || fail "Couldn't set $key in $2."
  fi
}

# icloud_check <app>: the marker and the entitlement are both there. One
# without the other is an app that offers iCloud and can't open it, or one
# that has it and never says so.
icloud_check() {
  "$PLISTBUDDY" -c "Print :NSUbiquitousContainers:$ICLOUD_CONTAINER" "$1/Contents/Info.plist" >/dev/null 2>&1 \
    || fail "Info.plist doesn't name $ICLOUD_CONTAINER (src-tauri/icloud/Info.plist)."
  codesign -d --entitlements - "$1" 2>/dev/null | grep -q "com.apple.developer.ubiquity-container-identifiers" \
    || fail "The app isn't signed with the iCloud entitlements."
}
