set -e
bash /w/v8/patch8.sh
python3 - <<'PY'
import re
p='/w/app/android/app/src/main/java/app/bondbot/pixel/MainActivity.java'
s=open(p).read()
if 'prepareRecording' not in s:
    anchor='''        @JavascriptInterface
        public String begin(String name, String mime) {'''
    assert anchor in s
    s=s.replace(anchor,'''        /** Before a recording: leave call mode and drop any Bluetooth call route, so the phone's own microphone is used. */
        @JavascriptInterface
        public void prepareRecording() {
            try {
                AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
                if (am == null) return;
                am.setMode(AudioManager.MODE_NORMAL);
                if (Build.VERSION.SDK_INT >= 31) am.clearCommunicationDevice();
                am.stopBluetoothSco();
                am.setBluetoothScoOn(false);
            } catch (Exception ignored) {
                // best effort
            }
        }

        /** A short message on screen, so the page can show which microphone it got. */
        @JavascriptInterface
        public void toast(final String message) {
            runOnUiThread(() -> Toast.makeText(MainActivity.this, message, Toast.LENGTH_LONG).show());
        }

'''+anchor,1)
open(p,'w').write(s)
p='/w/app/android/app/build.gradle'
s=open(p).read()
s=re.sub(r'versionCode \d+','versionCode 9',s); s=re.sub(r'versionName "[^"]*"','versionName "1.8"',s)
open(p,'w').write(s)
PY
