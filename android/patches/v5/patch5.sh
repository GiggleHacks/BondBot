set -e
bash /w/v3/patch.sh
M=/w/app/android/app/src/main
python3 - <<'PY'
import re
p='/w/app/android/app/src/main/java/app/bondbot/pixel/MainActivity.java'
s=open(p).read()
if 'OnBackPressedCallback' not in s:
    s=s.replace('import androidx.appcompat.app.AlertDialog;','import androidx.activity.OnBackPressedCallback;\nimport androidx.appcompat.app.AlertDialog;',1)
    hook='''        new Thread(this::checkForUpdate).start();
    }
'''
    assert hook in s
    s=s.replace(hook,'''        new Thread(this::checkForUpdate).start();
        installBackHandler();
    }

    /**
     * The back gesture goes to the page first: it closes a dialog or panel, or goes from a chat
     * back to the chat list. Only when the page says it is already on the list (or is not loaded)
     * does the app step back to the home screen.
     */
    private void installBackHandler() {
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView w = getBridge() != null ? getBridge().getWebView() : null;
                boolean loading = overlay != null && overlay.getVisibility() == View.VISIBLE;
                if (w == null || loading) {
                    moveTaskToBack(true);
                    return;
                }
                w.evaluateJavascript(
                        "(function(){try{return window.bondbotBack?window.bondbotBack():false}catch(e){return false}})()",
                        value -> {
                            if (value == null || !value.contains("true")) moveTaskToBack(true);
                        });
            }
        });
    }
''',1)
open(p,'w').write(s)
p='/w/app/android/app/build.gradle'
s=open(p).read()
s=re.sub(r'versionCode \d+','versionCode 5',s); s=re.sub(r'versionName "[^"]*"','versionName "1.4"',s)
open(p,'w').write(s)
# keep the notification deep link from 1.3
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
PY
