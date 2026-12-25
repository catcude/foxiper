#!/bin/bash
# One-click setup for Foxiper and Foxiper Real Estate.
set -u

ROOT="$(cd "$(dirname "$0")" && pwd)"
APPS="$HOME/Applications"
APP="$APPS/Foxiper.app"
STAMP=$(date +%Y%m%d-%H%M%S)
BACKUP="$HOME/Library/Application Support/Foxiper Real Estate/before-install/$STAMP"
BUILT="/private/tmp/foxiper-package-$STAMP/Foxiper-darwin-arm64/Foxiper.app"
REAL_ESTATE_APP="$HOME/Applications/Foxiper Real Estate.app"

say() { printf '\n%s\n' "$1"; }
fail() { say "Setup stopped: $1"; read -r -p 'Press Return to close this window. ' _; exit 1; }

cd "$ROOT" || fail "I couldn't open the Foxiper folder."
[ "$(uname -s)" = Darwin ] || fail "This installer runs on macOS."
[ "$(id -u)" -ne 0 ] || fail "Run this as your usual Mac user."
command -v node >/dev/null 2>&1 || fail "Install Node.js 22.12 or later, then double-click this again."
node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=12)?0:1)' || fail "Node.js 22.12 or later is needed."
xcode-select -p >/dev/null 2>&1 || fail "Install Apple's Command Line Tools with: xcode-select --install"
command -v npm >/dev/null 2>&1 || fail "npm was not found. Reinstall Node.js, then try again."

REAL_ESTATE_SOURCE="$ROOT/packages/foxiperRE"
if [ ! -f "$REAL_ESTATE_SOURCE/install.sh" ]; then
  REAL_ESTATE_SOURCE="$ROOT/foxiperRE"
  if [ ! -f "$REAL_ESTATE_SOURCE/install.sh" ]; then
    [ ! -e "$REAL_ESTATE_SOURCE" ] || fail "The foxiperRE folder exists but has no install.sh. Move it aside, then run this installer again."
    command -v git >/dev/null 2>&1 || fail "Git was not found. Install Apple's Command Line Tools, then try again."
    say "Downloading Foxiper Real Estate…"
    git clone --depth 1 https://github.com/catcude/foxiperRE.git "$REAL_ESTATE_SOURCE" || fail "Foxiper Real Estate couldn't be downloaded. Check your internet and try again."
  fi
fi

if pgrep -x Foxiper >/dev/null 2>&1; then
  fail "Quit Foxiper first, then run this installer again."
fi

say "Installing Foxiper's dependencies and running its checks…"
npm ci --no-audit --no-fund || fail "Foxiper's dependencies couldn't be installed. Check your internet and see npm's message above."
if [ ! -d node_modules/electron/dist/Electron.app ]; then
  node node_modules/electron/install.js || fail "Electron couldn't be downloaded. Check your internet and try again."
fi
npm test || fail "Foxiper's checks failed. See the message above."

say "Building the updated Foxiper app…"
npm run package:mac -- "/private/tmp/foxiper-package-$STAMP" || fail "Foxiper couldn't be packaged. See the message above."
[ -d "$BUILT" ] || fail "The Foxiper app was not created at $BUILT."

say "Installing Foxiper Real Estate…"
(cd "$REAL_ESTATE_SOURCE" && ./install.sh app) || fail "Foxiper Real Estate did not install. See its release/install.log."

say "Updating Foxiper in your Applications folder…"
mkdir -p "$APPS" "$BACKUP" || fail "I couldn't prepare the app folders."
if [ -d "$APP" ]; then
  ditto "$APP" "$BACKUP/Foxiper.app" || fail "I couldn't make a backup of the current Foxiper app."
  rm -rf "$APP" || fail "I couldn't replace the current Foxiper app. Its backup is in $BACKUP."
fi
if ! ditto "$BUILT" "$APP"; then
  rm -rf "$APP"
  [ -d "$BACKUP/Foxiper.app" ] && ditto "$BACKUP/Foxiper.app" "$APP"
  fail "Foxiper couldn't be copied into Applications. The previous app was restored if a backup existed."
fi

say "Opening both apps…"
[ -d "$REAL_ESTATE_APP" ] || REAL_ESTATE_APP="/Applications/Foxiper Real Estate.app"
open -a "$REAL_ESTATE_APP" || fail "Foxiper Real Estate installed but did not open."
open -a "$APP" || fail "Foxiper Real Estate is ready, but Foxiper did not open."
say "Done. Foxiper now has a Foxiper Real Estate button in its chatbox."
say "You can close this window. Your Foxiper conversations, projects, and Real Estate records remain in their usual data folders."
read -r -p 'Press Return to close this window. ' _ || true
