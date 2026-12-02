set -e
P=/w/app/android/app
M=$P/src/main
cp /w/v2/java/MainActivity.java $M/java/app/bondbot/pixel/MainActivity.java
cp /w/v2/res/xml/network_security_config.xml $M/res/xml/network_security_config.xml
python3 - <<'PY'
import re
p='/w/app/android/app/src/main/AndroidManifest.xml'
s=open(p).read()
if 'networkSecurityConfig' not in s:
    s=s.replace('android:theme="@style/AppTheme">','android:theme="@style/AppTheme"\n        android:networkSecurityConfig="@xml/network_security_config">',1)
if 'REQUEST_INSTALL_PACKAGES' not in s:
    s=s.replace('<uses-permission android:name="android.permission.INTERNET" />','<uses-permission android:name="android.permission.INTERNET" />\n    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />',1)
open(p,'w').write(s)
p='/w/app/android/app/src/main/res/values/styles.xml'
s=open(p).read()
if 'statusBarColor' not in s:
    s=s.replace('<item name="android:background">@null</item>','<item name="android:background">@null</item>\n        <item name="android:statusBarColor">#0A0A0A</item>\n        <item name="android:navigationBarColor">#0A0A0A</item>\n        <item name="android:windowLightStatusBar">false</item>',1)
open(p,'w').write(s)
p='/w/app/android/app/build.gradle'
s=open(p).read()
s=re.sub(r'versionCode \d+','versionCode 2',s); s=re.sub(r'versionName "[^"]*"','versionName "1.1"',s)
open(p,'w').write(s)
PY
