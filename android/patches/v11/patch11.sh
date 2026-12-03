set -e
bash /w/v10/patch10.sh
python3 - <<'PY'
import re
p='/w/app/android/app/src/main/java/app/bondbot/pixel/MainActivity.java'
s=open(p).read()
old='''            if (code > currentVersionCode()) {
                runOnUiThread(() -> showUpdateDialog(name, notes));
            } else if (manual) {
                runOnUiThread(() -> Toast.makeText(this, "BondBot " + currentVersionName() + " is up to date", Toast.LENGTH_LONG).show());
            }
        } catch (Exception ignored) {
            // offline or server off: no prompt unless asked
            if (manual) {
                runOnUiThread(() -> Toast.makeText(this, "Could not reach the update server. Is Tailscale on?", Toast.LENGTH_LONG).show());
            }
        }'''
assert old in s
new='''            if (code > currentVersionCode()) {
                runOnUiThread(() -> showUpdateDialog(name, notes));
                if (manual) reportToPage("available", name);
            } else if (manual) {
                reportToPage("current", currentVersionName());
            }
        } catch (Exception ignored) {
            // offline or server off: no prompt unless asked
            if (manual) reportToPage("offline", "");
        }'''
s=s.replace(old,new,1)
anchor='    private void showUpdateDialog(String name, String notes) {'
assert anchor in s
s=s.replace(anchor,'''    /** Tells the Settings page how a manual update check ended, so it can show it. */
    private void reportToPage(final String status, final String text) {
        runOnUiThread(() -> {
            WebView w = getBridge() != null ? getBridge().getWebView() : null;
            if (w == null) return;
            w.evaluateJavascript("window.bondbotUpdateResult&&window.bondbotUpdateResult("
                    + JSONObject.quote(status) + "," + JSONObject.quote(text) + ")", null);
        });
    }

'''+anchor,1)
open(p,'w').write(s)
p='/w/app/android/app/build.gradle'
s=open(p).read()
s=re.sub(r'versionCode \d+','versionCode 11',s); s=re.sub(r'versionName "[^"]*"','versionName "1.10"',s)
open(p,'w').write(s)
print('patched11')
PY
