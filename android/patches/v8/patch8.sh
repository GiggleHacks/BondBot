set -e
bash /w/v7/patch7.sh
python3 - <<'PY'
import re
p='/w/app/android/app/build.gradle'
s=open(p).read()
if 'signingConfigs.debug' not in s:
    s=s.replace('''        release {
            minifyEnabled false''','''        release {
            // Same key as before, so the new build installs over the old one.
            signingConfig signingConfigs.debug
            minifyEnabled false''',1)
s=re.sub(r'versionCode \d+','versionCode 8',s); s=re.sub(r'versionName "[^"]*"','versionName "1.7"',s)
open(p,'w').write(s)
p='/w/app/android/app/src/main/AndroidManifest.xml'
s=open(p).read()
s=s.replace('android:allowBackup="true"','android:allowBackup="false"',1)
s=s.replace('    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />\n','',1)
open(p,'w').write(s)
PY
