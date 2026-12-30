#!/usr/bin/env bash
# Compiles the release-candidate iOS project on a Mac WITHOUT signing, installing or uploading anything.
# It checks the native settings first, then builds the Swift sign-in bridge and every Capacitor plugin.
#
#   cd ~/AfiyeatTrial/<rc folder> && bash scripts/release/verify-native.sh
#
# Output: "NATIVE COMPILE: OK" (or the first error). A log is saved to build/verify-native.log.
# Nothing here changes the project, your keychain, App Store Connect or TestFlight.
set -euo pipefail

PBX=ios/App/App.xcodeproj/project.pbxproj
ENT=ios/App/App/App.entitlements
PLIST=ios/App/App/Info.plist
say() { printf '\n==> %s\n' "$*"; }
ok() { printf '    ok: %s\n' "$*"; }
fail() { printf '\nSTOPPED: %s\n' "$*" >&2; exit 1; }

[ "$(uname)" = "Darwin" ] || fail "run this on the Mac (Xcode is needed)."
xcodebuild -version >/dev/null 2>&1 || fail "Xcode isn't installed or selected (sudo xcode-select -s /Applications/Xcode.app)."
[ -f "$PBX" ] || fail "run it from the release-candidate folder (no $PBX here)."

say "1/4 Project settings"
[ "$(grep -c 'PRODUCT_BUNDLE_IDENTIFIER = com.afiyeat.app;' "$PBX")" -ge 2 ] || fail "bundle id isn't com.afiyeat.app in Debug and Release."
grep -q 'PRODUCT_BUNDLE_IDENTIFIER = com.afiyeat.app.trial' "$PBX" && fail "the trial bundle id is present."
ok "bundle id com.afiyeat.app (Debug and Release)"
grep -o 'MARKETING_VERSION = [^;]*' "$PBX" | sort -u | sed 's/^/    /'
grep -o 'CURRENT_PROJECT_VERSION = [^;]*' "$PBX" | sort -u | sed 's/^/    /'
grep -o 'IPHONEOS_DEPLOYMENT_TARGET = [^;]*' "$PBX" | sort -u | sed 's/^/    /'
grep -q 'AfiyeatNativeAuth.swift in Sources' "$PBX" || fail "AfiyeatNativeAuth.swift isn't in the App target."
ok "sign-in bridge source is in the App target"

say "2/4 Entitlements, Info.plist, storyboard"
plutil -lint "$ENT" "$PLIST" ios/App/App/PrivacyInfo.xcprivacy >/dev/null || fail "a plist doesn't parse."
/usr/libexec/PlistBuddy -c 'Print :com.apple.developer.applesignin' "$ENT" >/dev/null 2>&1 || fail "Sign in with Apple entitlement missing."
/usr/libexec/PlistBuddy -c 'Print :aps-environment' "$ENT" >/dev/null 2>&1 || fail "push entitlement missing."
/usr/libexec/PlistBuddy -c 'Print :com.apple.developer.associated-domains' "$ENT" | grep -q 'applinks:afiyeat.com' || fail "afiyeat.com universal links missing."
ok "entitlements: Sign in with Apple, push (aps-environment), applinks:afiyeat.com"
grep -q 'customClass="AfiyeatBridgeViewController"' ios/App/App/Base.lproj/Main.storyboard || fail "storyboard doesn't use AfiyeatBridgeViewController (the bridge wouldn't register)."
ok "storyboard uses AfiyeatBridgeViewController (registers the sign-in plugin)"
# CP15 final: every Capacitor plugin the app uses is registered with the native bridge.
CAPCFG=ios/App/App/capacitor.config.json
[ -f "$CAPCFG" ] || fail "ios/App/App/capacitor.config.json missing (run npx cap sync ios)."
for p in AppPlugin CAPBrowserPlugin CAPCameraPlugin GeolocationPlugin HapticsPlugin PushNotificationsPlugin SplashScreenPlugin StatusBarPlugin; do
  grep -q "\"$p\"" "$CAPCFG" || fail "Capacitor plugin $p isn't registered (packageClassList)."
done
grep -q '"appId": "com.afiyeat.app"' "$CAPCFG" && grep -q '"appName": "Afiyeat"' "$CAPCFG" || fail "capacitor.config.json isn't the real app (com.afiyeat.app / Afiyeat)."
ok "Capacitor: 8 plugins registered; app id com.afiyeat.app, name Afiyeat"
[ -f ios/App/App/public/index.html ] || fail "web build missing from ios/App/App/public."
grep -rq 'dmlkjpjubneqhbqoxlct' ios/App/App/public || fail "the web build doesn't point at the production backend."
grep -rq 'demo.afiyeat.invalid' ios/App/App/public && fail "the web build is the demo build."
ok "web build: production backend, not the demo"

say "3/4 Compiling (Release, generic iPhone, no signing) - a few minutes the first time"
mkdir -p build
if xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Release \
     -destination 'generic/platform=iOS' -derivedDataPath build/DerivedData \
     CODE_SIGNING_ALLOWED=NO build >build/verify-native.log 2>&1; then
  ok "compiled"
else
  grep -E 'error:|BUILD FAILED' build/verify-native.log | head -20
  fail "compile failed - send build/verify-native.log to Claude."
fi

say "4/4 Resolved settings"
xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Release -showBuildSettings 2>/dev/null \
  | grep -E '^\s*(PRODUCT_BUNDLE_IDENTIFIER|MARKETING_VERSION|CURRENT_PROJECT_VERSION|IPHONEOS_DEPLOYMENT_TARGET|CODE_SIGN_ENTITLEMENTS|DEVELOPMENT_TEAM) =' | sed 's/^ */    /'
printf '\nNATIVE COMPILE: OK\n'
