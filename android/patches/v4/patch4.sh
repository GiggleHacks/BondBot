set -e
bash /w/v3/patch.sh
python3 - <<'PY'
import re
p='/w/app/android/app/src/main/AndroidManifest.xml'
s=open(p).read()
if 'android:scheme="bondbot"' not in s:
    flt='''            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="bondbot" />
            </intent-filter>
'''
    s=s.replace('        </activity>', flt+'        </activity>',1)
open(p,'w').write(s)
p='/w/app/android/app/build.gradle'
s=open(p).read()
s=re.sub(r'versionCode \d+','versionCode 4',s); s=re.sub(r'versionName "[^"]*"','versionName "1.3"',s)
open(p,'w').write(s)
PY
