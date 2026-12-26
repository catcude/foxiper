#!/bin/bash
# Installs Foxiper Real Estate on this Mac. No AI needed: ./install.sh
#   ./install.sh                      the app only
#   ./install.sh connect [folder]     add the Real Estate button to Foxiper (after the app is installed)
#   ./install.sh all [folder]         both
# Safe to run again. Prints little on purpose; the full log is release/install.log. Works with the old bash that ships with macOS.
set -u
cd "$(dirname "$0")" || exit 1
HERE=$(pwd); APP="Foxiper Real Estate"; DATA="$HOME/Library/Application Support/$APP"
STAMP=$(date +%Y%m%d-%H%M%S); KEEP="$DATA/before-install/$STAMP"; LOG="$HERE/release/install.log"
MODE=${1:-app}; FOX=${2:-}
mkdir -p release; : > "$LOG"

ok()   { echo "ok    $1"; }
note() { echo "note  $1"; }
stop() { echo "STOP  $1"; [ -n "${2:-}" ] && echo "do    $2"; exit 1; }
quiet() { # what, fix, command...
  local what=$1 fix=$2; shift 2
  if "$@" >> "$LOG" 2>&1; then ok "$what"; else echo "----- last lines of $LOG"; tail -n 15 "$LOG" | cut -c1-240; echo "-----"; stop "$what: failed" "$fix"; fi
}
running() { # prints the process id if the app is running
  local pid; pid=$(sed -n 's/.*"pid": *\([0-9][0-9]*\).*/\1/p' "$DATA/service.json" 2>/dev/null)
  [ -n "$pid" ] && ps -p "$pid" -o command= 2>/dev/null | grep -q "$APP" && echo "$pid"
}
quit_app() {
  local pid n=0; pid=$(running); [ -z "$pid" ] && return 0
  kill "$pid"
  while [ -n "$(running)" ]; do n=$((n+1)); [ $n -gt 20 ] && stop "$APP won't quit" "Quit it by hand, then run this again."; sleep 1; done
}

case "$MODE" in app|connect|all) ;; *) stop "I don't know \"$MODE\"" "Use: ./install.sh, ./install.sh connect, or ./install.sh all" ;; esac
[ "$(uname -s)" = Darwin ] || stop "This only runs on a Mac"
[ "$(id -u)" != 0 ] || stop "Don't use sudo" "Run it as the person who will use the app."

install_app() {
  local major arch flag built dest mine all other n
  major=$(sw_vers -productVersion | cut -d. -f1)
  [ "$major" -ge 13 ] || stop "macOS 13 or later is needed" "Update macOS first."
  xcode-select -p >/dev/null 2>&1 || stop "Apple's command line tools are missing" "Run: xcode-select --install   Press Install, wait, then run this again."
  command -v node >/dev/null || stop "Node is missing" "Install the LTS version from https://nodejs.org, open a new Terminal window, then run this again."
  node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=12)?0:1)' || stop "Node $(node -v) is too old" "Install the LTS version from https://nodejs.org, open a new Terminal window, then run this again."
  [ "$(df -Pk . | awk 'NR==2{print $4}')" -gt 3000000 ] || stop "Less than 3 GB free" "Free some space, then run this again."
  ok "this Mac is ready"

  quiet "downloading the parts" "Check the internet connection, then run this again." npm ci --no-audit --no-fund
  # npm 11 can block dependency install scripts by default. Electron ships its
  # own downloader, so run it explicitly when npm did not fetch the app binary.
  if [ ! -d node_modules/electron/dist/Electron.app ]; then
    quiet "downloading Electron" "Check the internet connection, then run this again." node node_modules/electron/install.js
  fi
  quiet "the rule tests" "Don't edit the tests. Send the lines above to the person who set this up." npm test
  arch=$(uname -m); if [ "$arch" = arm64 ]; then flag=--arm64; built="release/mac-arm64/$APP.app"; else flag=--x64; built="release/mac/$APP.app"; fi
  rm -rf release/mac release/mac-arm64
  quiet "building the app" "Send the lines above to the person who set this up." npm run build
  quiet "packaging the app" "Send the lines above to the person who set this up." env CSC_IDENTITY_AUTO_DISCOVERY=false npx electron-builder --mac dir "$flag"
  [ -d "$built" ] || stop "The finished app isn't where it should be" "Look in release/ and $LOG."
  quiet "checking its signature" "Send the lines above to the person who set this up." codesign --verify --deep --strict "$built"

  quit_app
  mkdir -p "$KEEP" && chmod 700 "$DATA/before-install" "$KEEP"
  if [ -f "$DATA/desk.db" ]; then
    cp -p "$DATA"/desk.db* "$KEEP/" || stop "Couldn't copy her records" "Nothing was replaced. Check free space."
    ok "copied her records first"
  fi
  # Update the copy that is already there. Foxiper's button looks in her own Applications folder first, so that one wins.
  mine="$HOME/Applications"; all="${FRE_APPLICATIONS:-/Applications}"
  if [ -d "$mine/$APP.app" ]; then dest=$mine; elif [ -w "$all" ]; then dest=$all; else dest=$mine; mkdir -p "$dest"; fi
  for other in "$mine" "$all"; do [ "$other" != "$dest" ] && [ -d "$other/$APP.app" ] && note "another copy is in $other. I left it alone. The new one is in $dest."; done
  # Keep one old copy of the app, not one per update. Records are never deleted here.
  [ -d "$dest/$APP.app" ] && rm -rf "$DATA"/before-install/*/"$APP.app"
  [ -d "$dest/$APP.app" ] && { mv "$dest/$APP.app" "$KEEP/" || stop "Couldn't move the old app aside" "Quit it, then run this again."; }
  if ! ditto "$built" "$dest/$APP.app" >> "$LOG" 2>&1; then
    rm -rf "$dest/$APP.app"; [ -d "$KEEP/$APP.app" ] && mv "$KEEP/$APP.app" "$dest/"
    stop "Couldn't copy the app into $dest" "The old one, if there was one, is back in place."
  fi
  ok "installed in $dest"

  rm -f "$DATA/service.json"
  open -g -a "$dest/$APP.app" --args --background >> "$LOG" 2>&1
  n=0; while [ -z "$(running)" ]; do n=$((n+1)); [ $n -gt 40 ] && stop "The app was installed but didn't start" "Open it from $dest and read what it says. If macOS asks about Keychain, press Always Allow."; sleep 1; done
  ok "it starts"
  security find-generic-password -s "$APP" -a foxiper-link >/dev/null 2>&1 && ok "Keychain holds the Foxiper link" || stop "Keychain has no Foxiper link" "Open the app once, allow Keychain if macOS asks, then run this again."
  curl -s -m 5 http://127.0.0.1:11434/api/tags 2>/dev/null | grep -q '"name":"qwen' && ok "the writing model is there" || note "no Qwen model answering. Open Ollama before drafting; everything else works without it."
  fdesetup status 2>/dev/null | grep -q "FileVault is On" && ok "FileVault is on" || note "FileVault looks off. Tell her; turning it on is her choice, in System Settings, Privacy & Security."
}

is_fox() { [ -f "$1/assistant.js" ] && [ -f "$1/chat.html" ] && [ -f "$1/preload.js" ]; }
fox_tests() { ( cd "$FOX" && for t in test_*.js; do [ -f "$t" ] && { node "$t" >> "$LOG" 2>&1 || echo "$t"; }; done ) | sort; }

connect() {
  local d patch before after new
  patch="$HERE/integration/foxiper/foxiper-e24654b.patch"
  if [ -z "$FOX" ]; then for d in "$HOME/foxiper-app" "$HOME/foxiper" "$HOME/Documents/foxiper" "$HOME/Developer/foxiper" "$HOME/Projects/foxiper"; do is_fox "$d" && { FOX=$d; break; }; done; fi
  [ -n "$FOX" ] && is_fox "$FOX" || stop "I can't find Foxiper's code folder" "Run: ./install.sh connect /path/to/foxiper   It holds assistant.js and chat.html. It isn't Desktop/Foxiper, which holds her files."
  FOX=$(cd "$FOX" && pwd)
  if [ -f "$FOX/realty.js" ]; then ok "Foxiper already has the Real Estate button"; return 0; fi
  # Run from the top of the filesystem: inside another repository, git apply would skip files without saying so.
  apply() { ( cd "$FOX" && GIT_CEILING_DIRECTORIES="$(dirname "$FOX")" git apply "$@" "$patch" ) >> "$LOG" 2>&1; }
  apply --check || stop "Foxiper has changed since this was written, so the button needs fitting by hand" "Give Codex the second prompt in INSTALL.md. Nothing was changed."
  ps -axo command= | grep -F "$FOX/" | grep -v grep | grep -q -i electron && stop "Foxiper is open" "Quit it, then run this again."
  before=$(fox_tests)
  mkdir -p "$KEEP" && chmod 700 "$DATA" "$DATA/before-install" "$KEEP"
  ( cd "$FOX" && tar -czf "$KEEP/foxiper-code.tgz" --exclude node_modules --exclude data . ) >> "$LOG" 2>&1 || stop "Couldn't back up Foxiper" "Nothing was changed."
  ok "backed up Foxiper's code"
  apply || stop "The change to Foxiper didn't go in" "Restore $KEEP/foxiper-code.tgz over $FOX."
  [ -f "$FOX/realty.js" ] || stop "The change to Foxiper didn't go in" "Nothing should have changed. Check with: git -C \"$FOX\" status"
  after=$(fox_tests); new=$(comm -13 <(echo "$before") <(echo "$after") | tr '\n' ' ' | sed 's/^ *//;s/ *$//')
  if [ -n "$new" ]; then apply -R && stop "Foxiper's own tests broke ($new), so I took the button out again" "Give Codex the second prompt in INSTALL.md." || stop "Foxiper's own tests broke ($new)" "Restore $KEEP/foxiper-code.tgz over $FOX."; fi
  [ -n "$before" ] && note "these Foxiper tests failed before I touched it: $(echo $before)"
  ok "added the Real Estate button; Foxiper's tests pass as before"
}

[ "$MODE" = connect ] || install_app
[ "$MODE" = app ] || connect
echo
echo "DONE. Next: the checks she can do herself, in INSTALL.md."
[ "$MODE" = app ] && echo "To add the button to Foxiper: ./install.sh connect"
exit 0
