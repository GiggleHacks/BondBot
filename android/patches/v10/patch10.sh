set -e
bash /w/v9/patch9.sh
python3 - <<'PY'
import re
p='/w/app/android/app/src/main/java/app/bondbot/pixel/MainActivity.java'
s=open(p).read()
if 'checkUpdate' not in s:
    # 1) manual flag on the update check
    s=s.replace('new Thread(this::checkForUpdate).start();','new Thread(() -> checkForUpdate(false)).start();',1)
    s=s.replace('    private void checkForUpdate() {','    private void checkForUpdate(final boolean manual) {',1)
    old='''            if (code > currentVersionCode()) {
                runOnUiThread(() -> showUpdateDialog(name, notes));
            }
        } catch (Exception ignored) {
            // offline or server off: no prompt
        }'''
    assert old in s
    s=s.replace(old,'''            if (code > currentVersionCode()) {
                runOnUiThread(() -> showUpdateDialog(name, notes));
            } else if (manual) {
                runOnUiThread(() -> Toast.makeText(this, "BondBot " + currentVersionName() + " is up to date", Toast.LENGTH_LONG).show());
            }
        } catch (Exception ignored) {
            // offline or server off: no prompt unless asked
            if (manual) {
                runOnUiThread(() -> Toast.makeText(this, "Could not reach the update server. Is Tailscale on?", Toast.LENGTH_LONG).show());
            }
        }''',1)
    # 2) version name helper
    anchor='    private int currentVersionCode() {'
    assert anchor in s
    s=s.replace(anchor,'''    private String currentVersionName() {
        try {
            PackageInfo pi = getPackageManager().getPackageInfo(getPackageName(), 0);
            return pi.versionName == null ? "" : pi.versionName;
        } catch (Exception e) {
            return "";
        }
    }

'''+anchor,1)
    # 3) bridge methods the Settings page can call
    anchor='''        @JavascriptInterface
        public String begin(String name, String mime) {'''
    assert anchor in s
    s=s.replace(anchor,'''        /** The app's version, shown in Settings. */
        @JavascriptInterface
        public String appVersion() {
            return currentVersionName();
        }

        /** Settings: "Check for updates". Shows the update box, or says the app is up to date. */
        @JavascriptInterface
        public void checkUpdate() {
            new Thread(() -> checkForUpdate(true)).start();
        }

'''+anchor,1)
open(p,'w').write(s)
p='/w/app/android/app/build.gradle'
s=open(p).read()
s=re.sub(r'versionCode \d+','versionCode 10',s); s=re.sub(r'versionName "[^"]*"','versionName "1.9"',s)
open(p,'w').write(s)
PY
