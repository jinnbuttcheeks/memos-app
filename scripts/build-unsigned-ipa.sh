#!/usr/bin/env bash
# Build an unsigned Release IPA for Sideloadly (or any re-signer) and a free Apple ID.
# Requires a Mac with Xcode. This script never signs, and it does not add entitlements.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"

if ! command -v xcodebuild >/dev/null 2>&1; then
  echo "xcodebuild was not found. An unsigned IPA can only be built on a Mac with Xcode." >&2
  echo "On GitHub, the macos-latest workflow in .github/workflows/unsigned-ipa.yml runs this script." >&2
  exit 1
fi

if [[ ! -d node_modules/@capacitor/ios ]]; then
  npm ci
fi

npm run build
npx cap sync ios

derived="$root/ios/DerivedData"
rm -rf "$derived"

xcodebuild \
  -workspace "$root/ios/App/App.xcworkspace" \
  -scheme App \
  -configuration Release \
  -destination "generic/platform=iOS" \
  -sdk iphoneos \
  -derivedDataPath "$derived" \
  CODE_SIGNING_ALLOWED=NO \
  CODE_SIGNING_REQUIRED=NO \
  CODE_SIGN_IDENTITY="" \
  DEVELOPMENT_TEAM="" \
  PROVISIONING_PROFILE_SPECIFIER="" \
  build

app="$derived/Build/Products/Release-iphoneos/App.app"
if [[ ! -d "$app" ]]; then
  echo "Release app was not produced at $app" >&2
  exit 1
fi

# Free Apple IDs cannot sign these. Fail the build if one was added later.
if [[ -n "$(find "$app" -name '*.entitlements' -print)" ]]; then
  echo "The app bundle contains an entitlements file. Remove it before packaging an unsigned IPA." >&2
  exit 1
fi
plutil -extract CFBundleIdentifier raw "$app/Info.plist" | grep -qx "com.jinjjk.memos"

stage="$(mktemp -d)"
mkdir -p "$stage/Payload"
cp -R "$app" "$stage/Payload/App.app"
rm -f "$root/Memos-unsigned.ipa"
(cd "$stage" && zip -qry "$root/Memos-unsigned.ipa" Payload)
rm -rf "$stage"

echo "Wrote $root/Memos-unsigned.ipa"
echo "Sideloadly can sign this with a free Apple ID. The bundle id is com.jinjjk.memos."
echo "The project has no push entitlement. iOS uses background fetch and local notifications."
echo "It also has no App Groups, iCloud, or associated-domains capabilities."
