#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 ItsWempo
# SPDX-License-Identifier: AGPL-3.0-or-later
#
# A Mac app to try the phone's and the tablet's screens, not the desktop app:
# bash clients/desktop/mac-app.sh [folder]
# Needs a Mac with Rust and Xcode's command line tools. It makes "Phone and Tablet
# Test.app" and a zip of it, for the kind of Mac it runs on. There's no Apple
# certificate behind it, so a Mac that downloads it asks before the first start
# (docs/native-clients.md, "Packaging").
set -euo pipefail

if [[ "$(uname)" != Darwin ]]; then
  echo "mac-app.sh: a Mac app can only be built on a Mac." >&2
  exit 1
fi

name="Phone and Tablet Test"
desktop="$(cd "$(dirname "$0")" && pwd)"
out="${1:-$desktop/../target/mac}"
mkdir -p "$out"
out="$(cd "$out" && pwd)"
app="$out/$name.app"
scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT

export MACOSX_DEPLOYMENT_TARGET=12.0
cd "$desktop/.."
cargo build --release --locked -p wempos-forum-desktop --features phone-test
version="$(cargo pkgid -p wempos-forum-desktop | sed 's/.*[#@]//')"
built="${CARGO_TARGET_DIR:-target}/release/wempos-forum-desktop"

rm -rf "$app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources" "$scratch/forum.iconset"
cp "$built" "$app/Contents/MacOS/phone-and-tablet-test"
strip -x "$app/Contents/MacOS/phone-and-tablet-test"

# The website's own icon, in the sizes a Mac asks for.
for size in 16 32 128 256; do
  sips -z "$size" "$size" ../public/icons/icon-512.png --out "$scratch/forum.iconset/icon_${size}x${size}.png" >/dev/null
  sips -z "$((size * 2))" "$((size * 2))" ../public/icons/icon-512.png --out "$scratch/forum.iconset/icon_${size}x${size}@2x.png" >/dev/null
done
cp ../public/icons/icon-512.png "$scratch/forum.iconset/icon_512x512.png"
iconutil -c icns -o "$app/Contents/Resources/forum.icns" "$scratch/forum.iconset"

# The app has to come with its licence.
cp ../LICENSE.txt "$app/Contents/Resources/LICENSE.txt"

cat > "$app/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>$name</string>
  <key>CFBundleDisplayName</key><string>$name</string>
  <key>CFBundleIdentifier</key><string>com.wempos-forum.phone-test</string>
  <key>CFBundleExecutable</key><string>phone-and-tablet-test</string>
  <key>CFBundleIconFile</key><string>forum</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$version</string>
  <key>CFBundleVersion</key><string>$version</string>
  <key>LSMinimumSystemVersion</key><string>$MACOSX_DEPLOYMENT_TARGET</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.social-networking</string>
  <key>NSHighResolutionCapable</key><true/>
</dict>
</plist>
PLIST
plutil -lint "$app/Contents/Info.plist"

# "-" is a signature without a certificate. Without any, a Mac calls the app damaged.
codesign --force --sign - "$app"
codesign --verify --strict --verbose=2 "$app"

zip="$out/phone-and-tablet-test-mac-$(uname -m).zip"
rm -f "$zip"
ditto -c -k --keepParent "$app" "$zip"
echo "made $app"
echo "made $zip"
