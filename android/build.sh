set -e
# Hosts come from android/.env, which is untracked (copy android/.env.example).
ENV_FILE="$(cd "$(dirname "$0")" && pwd)/.env"
if [ -f "$ENV_FILE" ]; then set -a; . "$ENV_FILE"; set +a; fi
: "${BONDBOT_SERVER_URL:?Set BONDBOT_SERVER_URL in android/.env (see android/.env.example)}"
export BONDBOT_SERVER_URL BONDBOT_UPDATE_URL="${BONDBOT_UPDATE_URL:-}"
export DEBIAN_FRONTEND=noninteractive
export JAVA_HOME=/usr/lib/jvm/java-17-openjdk-amd64
export ANDROID_HOME=/w/sdk ANDROID_SDK_ROOT=/w/sdk GRADLE_USER_HOME=/w/gradle-home
export PATH=$JAVA_HOME/bin:$ANDROID_HOME/cmdline-tools/latest/bin:$PATH
cd /w
echo "[1] apt"; apt-get update -qq >/dev/null; apt-get install -y -qq openjdk-17-jdk-headless unzip curl ca-certificates >/dev/null
echo "[2] sdk"
if [ ! -d sdk/cmdline-tools/latest ]; then
  mkdir -p sdk/cmdline-tools && curl -sL -o /tmp/cmd.zip https://dl.google.com/android/repository/commandlinetools-linux-11076708_latest.zip
  unzip -q /tmp/cmd.zip -d sdk/cmdline-tools && mv sdk/cmdline-tools/cmdline-tools sdk/cmdline-tools/latest
fi
yes | sdkmanager --licenses >/dev/null 2>&1 || true
sdkmanager "platform-tools" "platforms;android-34" "build-tools;34.0.0" >/dev/null
echo "[3] project"
mkdir -p app && cd app
if [ ! -f package.json ]; then npm init -y >/dev/null; fi
npm i --silent @capacitor/core@6 @capacitor/cli@6 @capacitor/android@6 @capacitor/assets@3 sharp >/dev/null 2>&1
mkdir -p www assets
echo '<!doctype html><title>BondBot</title><body style="background:#0a0a0a">' > www/index.html
cat > capacitor.config.json <<JSON
{
  "appId": "app.bondbot.pixel",
  "appName": "BondBot",
  "webDir": "www",
  "backgroundColor": "#0a0a0a",
  "server": { "url": "${BONDBOT_SERVER_URL}", "cleartext": false },
  "android": { "allowMixedContent": false, "backgroundColor": "#0a0a0a" }
}
JSON
[ -d android ] || npx cap add android >/dev/null
echo "[4] icons"
cat > mk.js <<'JS'
const sharp = require('sharp');
(async () => {
  const src = '/w/icon-512.png', bg = { r: 10, g: 10, b: 10, alpha: 1 };
  const big = await sharp(src).resize(1024, 1024, { kernel: 'nearest' }).toBuffer();
  await sharp(big).toFile('assets/icon-only.png');
  const fg = await sharp(src).resize(680, 680, { kernel: 'nearest' }).toBuffer();
  await sharp({ create: { width: 1024, height: 1024, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite([{ input: fg, gravity: 'center' }]).png().toFile('assets/icon-foreground.png');
  await sharp({ create: { width: 1024, height: 1024, channels: 3, background: bg } }).png().toFile('assets/icon-background.png');
  const sp = await sharp(src).resize(560, 560, { kernel: 'nearest' }).toBuffer();
  await sharp({ create: { width: 2732, height: 2732, channels: 3, background: bg } }).composite([{ input: sp, gravity: 'center' }]).png().toFile('assets/splash.png');
  await sharp('assets/splash.png').toFile('assets/splash-dark.png');
})();
JS
node mk.js
npx capacitor-assets generate --android --iconBackgroundColor '#0a0a0a' --iconBackgroundColorDark '#0a0a0a' --splashBackgroundColor '#0a0a0a' --splashBackgroundColorDark '#0a0a0a' >/dev/null 2>&1 || echo "assets gen warn"
echo "[5] manifest + sync"
M=android/app/src/main/AndroidManifest.xml
grep -q RECORD_AUDIO $M || sed -i 's#<uses-permission android:name="android.permission.INTERNET" />#<uses-permission android:name="android.permission.INTERNET" />\n    <uses-permission android:name="android.permission.RECORD_AUDIO" />\n    <uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />\n    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />#' $M
echo "sdk.dir=/w/sdk" > android/local.properties
npx cap sync android >/dev/null
NSC=android/app/src/main/res/xml/network_security_config.xml
UPDATE_HOST=""
case "$BONDBOT_UPDATE_URL" in
  http://\[*) echo "BONDBOT_UPDATE_URL: use a hostname or IPv4 address for an http update server" >&2; exit 1 ;;
esac
case "$BONDBOT_UPDATE_URL" in http://*) UPDATE_HOST=$(printf '%s' "$BONDBOT_UPDATE_URL" | sed -E 's#^http://([^/:]+).*#\1#') ;; esac
{
  echo '<?xml version="1.0" encoding="utf-8"?>'
  echo '<network-security-config>'
  if [ -n "$UPDATE_HOST" ]; then
    printf '    <domain-config cleartextTrafficPermitted="true">\n        <domain includeSubdomains="false">%s</domain>\n    </domain-config>\n' "$UPDATE_HOST"
  fi
  echo '</network-security-config>'
} > "$NSC"
echo "[6] gradle"
cd android && ./gradlew assembleDebug --no-daemon -Dorg.gradle.jvmargs=-Xmx1536m 2>&1 | tail -15
cp app/build/outputs/apk/debug/app-debug.apk /w/BondBot-debug.apk
ls -la /w/BondBot-debug.apk
echo BUILD_DONE
