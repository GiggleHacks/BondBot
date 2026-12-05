#!/bin/bash
# Build a signed, notarized BondBot macOS DMG on this Mac.
#
# Reads the repo's untracked .env for the signing values (APPLE_ID, APPLE_TEAM_ID,
# APPLE_APP_SPECIFIC_PASSWORD, APP_IDENTITY) and for:
#   BONDBOT_SERVER_SSH  ssh target of the self-hosted server; its .env API_URL becomes the app's server
#   BONDBOT_CLOUD_URL   server URL used when RAKAZO_CLOUD_URL is unset and the server can't be read
# RAKAZO_CLOUD_URL on the command line wins over both.
#
# Takes several minutes (build + notarization); run it in the background:
#   scripts/build-macos.sh > /tmp/build-macos.log 2>&1 &
set -euo pipefail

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

if [[ -z "${RAKAZO_CLOUD_URL:-}" && -n "${BONDBOT_SERVER_SSH:-}" ]]; then
  step "Reading API_URL from the server's .env over ssh"
  RAKAZO_CLOUD_URL="$(ssh -o ConnectTimeout=10 "$BONDBOT_SERVER_SSH" \
    'grep -E "^API_URL=" ~/stacks/bondbot/.env | tail -1 | cut -d= -f2-' 2>/dev/null || true)"
  [[ -n "$RAKAZO_CLOUD_URL" ]] || echo "could not read it; falling back to BONDBOT_CLOUD_URL"
fi
RAKAZO_CLOUD_URL="${RAKAZO_CLOUD_URL:-${BONDBOT_CLOUD_URL:-}}"
export RAKAZO_CLOUD_URL

missing=()
for v in APPLE_ID APPLE_TEAM_ID APPLE_APP_SPECIFIC_PASSWORD APP_IDENTITY RAKAZO_CLOUD_URL; do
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

step "Packaging, signing and notarizing the DMG"
(cd "$DESKTOP" && pnpm exec electron-builder --mac dmg --arm64 --publish never -c.forceCodeSigning=true)

step "Verifying $APP"
codesign --verify --deep --strict "$APP"
xcrun stapler validate "$APP"
spctl -a -vv "$APP"
codesign -d --entitlements - --xml "$APP" 2>/dev/null | grep -q "com.apple.security.device.audio-input" ||
  fail "microphone entitlement missing"

step "Done"
ls -1 "$DESKTOP"/out/*.dmg
