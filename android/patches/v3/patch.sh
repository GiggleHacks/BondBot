set -e
P=/w/app/android/app
M=$P/src/main
cp /w/v3/java/MainActivity.java $M/java/app/bondbot/pixel/MainActivity.java
mkdir -p $M/res/drawable-nodpi && cp /w/icon-512.png $M/res/drawable-nodpi/skull.png
python3 - <<'PY'
import re
p='/w/app/android/app/build.gradle'
s=open(p).read()
s=re.sub(r'versionCode \d+','versionCode 3',s); s=re.sub(r'versionName "[^"]*"','versionName "1.2"',s)
open(p,'w').write(s)
PY
