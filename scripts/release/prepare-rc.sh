#!/usr/bin/env bash
# Prepares the Afiyeat 1.1 release-candidate iPhone build from ONE pinned commit, in a NEW folder:
#
#   bash prepare-rc.sh <full 40-character commit id>
#
# Result: ~/AfiyeatTrial/cp15.1-safety-rc-<first 7 of the commit> (CP15.1; earlier folders are never touched), the real app (com.afiyeat.app, "Afiyeat"),
# production backend, version/build as committed. It compiles the native project (no signing) and
# opens Xcode. It never reuses or changes another folder, never runs git reset/clean/pull, never
# archives, uploads, signs in to anything or touches App Store Connect.
set -euo pipefail
REPO="https://github.com/cavigidor/afiyeat.git"
PROD_REF="dmlkjpjubneqhbqoxlct"
DEMO_MARK="demo.afiyeat.invalid"
say()  { printf '\n==> %s\n' "$*"; }
ok()   { printf '    ok: %s\n' "$*"; }
fail() { printf '\nSTOPPED: %s\nNo other folder was touched.\n' "$*" >&2; exit 1; }

COMMIT="${1:-}"
[[ "$COMMIT" =~ ^[0-9a-f]{40}$ ]] || fail "pass the full 40-character commit id."
DEST="${AFIYEAT_RC_DIR:-$HOME/AfiyeatTrial/cp15.1-safety-rc-${COMMIT:0:7}}"

say "1/6 Tools"
[ "$(uname)" = "Darwin" ] || fail "run this on the Mac."
command -v git >/dev/null || fail "git is not installed."
command -v node >/dev/null || fail "Node.js 20+ is needed: https://nodejs.org"
node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 20 ? 0 : 1)' || fail "Node.js 20+ is needed (found $(node -v))."
xcodebuild -version >/dev/null 2>&1 || fail "Xcode isn't installed or selected (sudo xcode-select -s /Applications/Xcode.app)."
ok "git, Node $(node -v), $(xcodebuild -version | head -1)"

say "2/6 New folder: $DEST"
[ -e "$DEST" ] && fail "$DEST already exists; this script never reuses a folder."
PARENT="$(dirname "$DEST")"; mkdir -p "$PARENT"
git -C "$PARENT" rev-parse --is-inside-work-tree >/dev/null 2>&1 && fail "$PARENT is inside a git repository."
mkdir "$DEST"

say "3/6 Downloading exactly $COMMIT"
git -C "$DEST" init -q
git -C "$DEST" remote add origin "$REPO"
git -C "$DEST" fetch -q --depth 1 origin "$COMMIT" || fail "couldn't download $COMMIT."
git -C "$DEST" -c advice.detachedHead=false checkout -q FETCH_HEAD
[ "$(git -C "$DEST" rev-parse HEAD)" = "$COMMIT" ] || fail "downloaded a different commit."
ok "HEAD $(git -C "$DEST" log -1 --format='%h %s' | cut -c1-80)"
cd "$DEST"

say "4/6 Packages and production web build"
npm ci --no-audit --no-fund --loglevel=error
npm run build --silent
grep -rq "$PROD_REF" dist || fail "the web build doesn't use the production backend."
grep -rq "$DEMO_MARK" dist && fail "the web build is the demo build."
npx cap sync ios >/dev/null
ok "built and copied into the iOS project"

say "5/6 Native checks and compile (no signing)"
bash scripts/release/verify-native.sh

say "6/6 Ready"
cat <<DONE
Afiyeat release candidate, commit ${COMMIT:0:12}, in:
  $DEST
Open:   open "$DEST/ios/App/App.xcodeproj"
Then:   choose your iPhone > Signing & Capabilities: team A7V4PN4DWK, automatic signing > Run.
This installs over the Afiyeat app on that phone (same bundle id) and uses the PRODUCTION backend.
Checklist: docs/release/cp15/IPHONE_ACCEPTANCE.md (start with section 1; tests marked [Now] work with today's backend).
Not authorized: Archive / TestFlight / App Store.
DONE
open ios/App/App.xcodeproj
