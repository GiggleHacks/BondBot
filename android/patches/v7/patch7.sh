set -e
bash /w/v6/patch6.sh
python3 - <<'PY'
import re
p='/w/app/android/app/src/main/java/app/bondbot/pixel/MainActivity.java'
s=open(p).read()
if 'resetAudio' not in s:
    s=s.replace('import android.content.ContentValues;','import android.content.ContentValues;\nimport android.content.Context;\nimport android.media.AudioManager;',1)
    anchor='''        @JavascriptInterface
        public String begin(String name, String mime) {'''
    assert anchor in s
    s=s.replace(anchor,'''        /**
         * After a recording: leave call mode so the next sound plays on the connected headphones
         * and not through a call route or the earpiece.
         */
        @JavascriptInterface
        public void resetAudio() {
            try {
                AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
                if (am == null) return;
                am.setMode(AudioManager.MODE_NORMAL);
                if (Build.VERSION.SDK_INT >= 31) am.clearCommunicationDevice();
                am.setSpeakerphoneOn(false);
                am.stopBluetoothSco();
                am.setBluetoothScoOn(false);
            } catch (Exception ignored) {
                // best effort
            }
        }

'''+anchor,1)
open(p,'w').write(s)
p='/w/app/android/app/build.gradle'
s=open(p).read()
s=re.sub(r'versionCode \d+','versionCode 7',s); s=re.sub(r'versionName "[^"]*"','versionName "1.6"',s)
open(p,'w').write(s)
PY
