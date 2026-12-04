set -e
export DEBIAN_FRONTEND=noninteractive JAVA_HOME=/usr/lib/jvm/java-17-openjdk-amd64 ANDROID_HOME=/w/sdk ANDROID_SDK_ROOT=/w/sdk GRADLE_USER_HOME=/w/gradle-home
export PATH=$JAVA_HOME/bin:$PATH
apt-get update -qq >/dev/null; apt-get install -y -qq openjdk-17-jdk-headless python3 >/dev/null
mkdir -p /root/.android && cp /w/app-signing.keystore /root/.android/debug.keystore
bash /w/v11/patch11.sh
cd /w/app/android && ./gradlew assembleRelease -x lintVitalRelease -x lintVitalAnalyzeRelease --no-daemon -Dorg.gradle.jvmargs=-Xmx1536m 2>&1 | tail -10
cp app/build/outputs/apk/release/app-release.apk /w/BondBot-v11.apk
$ANDROID_HOME/build-tools/34.0.0/apksigner verify --print-certs /w/BondBot-v11.apk | head -2
$ANDROID_HOME/build-tools/34.0.0/aapt2 dump badging /w/BondBot-v11.apk | grep -E "^package:|debuggable"
echo BUILD11_DONE
