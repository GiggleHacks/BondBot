#!/bin/bash
# Build BondBot for macOS on this Mac.
#   scripts/build-macos.sh            signed .app for local use (no notarization, no DMG)
#   scripts/build-macos.sh --release  signed, notarized and stapled DMG
#   --replace                         also install the .app over /Applications/BondBot.app
#
# Reads the repo's untracked .env for the signing values (APP_IDENTITY; APPLE_ID, APPLE_TEAM_ID,
# APPLE_APP_SPECIFIC_PASSWORD for --release) and BONDBOT_CLOUD_URL, the server the app connects to.
# RAKAZO_CLOUD_URL on the command line wins.
#
# Takes several minutes (more with --release); run it in the background:
#   scripts/build-macos.sh > /tmp/build-macos.log 2>&1 &
set -euo pipefail

RELEASE=0
REPLACE=0
for arg in "$@"; do
  case "$arg" in
    --release) RELEASE=1 ;;
    --replace) REPLACE=1 ;;
    *) echo "usage: $0 [--release] [--replace]" >&2; exit 2 ;;
  esac
done
INSTALLED=/Applications/BondBot.app

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DESKTOP="$ROOT/apps/desktop"
APP="$DESKTOP/out/mac-arm64/BondBot.app"

step() { printf '\n==> %s\n' "$*"; }
fail() { printf 'error: %s\n' "$*" >&2; exit 1; }

step "Loading $ROOT/.env"
[[ -f "$ROOT/.env" ]] || fail "no .env at the repo root"
set -a
# shellcheck disable=SC1091
source "$ROOT/.env"
set +a

RAKAZO_CLOUD_URL="${RAKAZO_CLOUD_URL:-${BONDBOT_CLOUD_URL:-}}"
export RAKAZO_CLOUD_URL

missing=()
required=(APP_IDENTITY RAKAZO_CLOUD_URL)
((RELEASE)) && required+=(APPLE_ID APPLE_TEAM_ID APPLE_APP_SPECIFIC_PASSWORD)
for v in "${required[@]}"; do
  [[ -n "${!v:-}" ]] || missing+=("$v")
done
((${#missing[@]} == 0)) || fail "missing: ${missing[*]}"
[[ "$APP_IDENTITY" =~ ^[0-9A-Fa-f]{40}$ ]] ||
  fail "APP_IDENTITY must be the 40-character SHA-1 from 'security find-identity -v -p codesigning'"
export CSC_NAME="$APP_IDENTITY"
echo "server: $RAKAZO_CLOUD_URL"

step "Building the web app"
pnpm --dir "$ROOT" --filter @rakazo/web build

step "Building the desktop app"
pnpm --dir "$DESKTOP" build

if ((RELEASE)); then
  step "Packaging, signing and notarizing the DMG"
  (cd "$DESKTOP" && pnpm exec electron-builder --mac dmg --arm64 --publish never -c.forceCodeSigning=true)
else
  step "Packaging and signing the app (not notarized)"
  (cd "$DESKTOP" && pnpm exec electron-builder --mac dir --arm64 --publish never \
    -c.forceCodeSigning=true -c.mac.notarize=false)
fi

step "Verifying $APP"
codesign --verify --deep --strict "$APP"
if ((RELEASE)); then
  xcrun stapler validate "$APP"
  spctl -a -vv "$APP"
fi
codesign -d --entitlements - --xml "$APP" 2>/dev/null | grep -q "com.apple.security.device.audio-input" ||
  fail "microphone entitlement missing"

if ((REPLACE)); then
  step "Replacing $INSTALLED"
  osascript -e 'tell application id "dev.bondbot.desktop" to quit' 2>/dev/null || true
  pkill -x BondBot 2>/dev/null || true
  # /Applications is usually writable by admins; fall back to sudo when it isn't.
  SUDO=""
  if [[ ! -w /Applications ]] || { [[ -e "$INSTALLED" ]] && [[ ! -w "$INSTALLED" ]]; }; then SUDO=sudo; fi
  $SUDO rm -rf "$INSTALLED"
  $SUDO ditto "$APP" "$INSTALLED"
  echo "installed $INSTALLED"
fi

step "Done"
if ((RELEASE)); then ls -1 "$DESKTOP"/out/*.dmg; else echo "$APP"; fi
