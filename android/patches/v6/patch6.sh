set -e
bash /w/v5/patch5.sh
python3 - <<'PY'
import re
p='/w/app/android/app/src/main/java/app/bondbot/pixel/MainActivity.java'
s=open(p).read()
if 'BondBotNative' not in s:
    # imports
    s=s.replace('import android.content.Intent;','import android.content.ContentValues;\nimport android.content.Intent;',1)
    s=s.replace('import android.os.Bundle;','import android.os.Bundle;\nimport android.os.Environment;',1)
    s=s.replace('import android.provider.Settings;','import android.provider.MediaStore;\nimport android.provider.Settings;\nimport android.util.Base64;',1)
    s=s.replace('import java.io.FileOutputStream;','import java.io.FileOutputStream;\nimport java.io.OutputStream;\nimport java.util.HashMap;\nimport java.util.Map;\nimport java.util.UUID;',1)
    s=s.replace('import android.webkit.WebView;','import android.webkit.JavascriptInterface;\nimport android.webkit.WebView;',1)
    old='''            getBridge().getWebView().setOverScrollMode(View.OVER_SCROLL_NEVER);'''
    assert old in s
    s=s.replace(old, old+'''
            getBridge().getWebView().addJavascriptInterface(new DownloadBridge(), "BondBotNative");''',1)
    cls='''
    /**
     * Saves files the page builds in memory (an HTML page, a document) into Downloads/BondBot.
     * The page hands them over in pieces; a WebView cannot save a blob link by itself.
     */
    private class DownloadBridge {
        private final Map<String, OutputStream> streams = new HashMap<>();
        private final Map<String, String> names = new HashMap<>();

        @JavascriptInterface
        public String begin(String name, String mime) {
            try {
                if (Build.VERSION.SDK_INT < 29) return "";
                String safe = name == null || name.isEmpty() ? "file" : name.replaceAll("[\\\\\\\\/:*?\\"<>|]", "_");
                ContentValues v = new ContentValues();
                v.put(MediaStore.MediaColumns.DISPLAY_NAME, safe);
                v.put(MediaStore.MediaColumns.MIME_TYPE, mime == null || mime.isEmpty() ? "application/octet-stream" : mime);
                v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/BondBot");
                Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                if (uri == null) return "";
                OutputStream os = getContentResolver().openOutputStream(uri);
                if (os == null) return "";
                String id = UUID.randomUUID().toString();
                synchronized (this) {
                    streams.put(id, os);
                    names.put(id, safe);
                }
                return id;
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public boolean chunk(String id, String base64) {
            try {
                OutputStream os;
                synchronized (this) {
                    os = streams.get(id);
                }
                if (os == null) return false;
                os.write(Base64.decode(base64, Base64.DEFAULT));
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean end(String id) {
            try {
                OutputStream os;
                String name;
                synchronized (this) {
                    os = streams.remove(id);
                    name = names.remove(id);
                }
                if (os == null) return false;
                os.close();
                final String shown = name == null ? "file" : name;
                runOnUiThread(() -> Toast.makeText(MainActivity.this, "Saved to Downloads/BondBot: " + shown, Toast.LENGTH_LONG).show());
                return true;
            } catch (Exception e) {
                return false;
            }
        }
    }
'''
    i=s.rindex('}')
    s=s[:i]+cls+s[i:]
open(p,'w').write(s)
p='/w/app/android/app/build.gradle'
s=open(p).read()
s=re.sub(r'versionCode \d+','versionCode 6',s); s=re.sub(r'versionName "[^"]*"','versionName "1.5"',s)
open(p,'w').write(s)
PY
