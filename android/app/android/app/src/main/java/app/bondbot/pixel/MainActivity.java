package app.bondbot.pixel;

import android.content.ContentValues;
import android.content.Context;
import android.media.AudioManager;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import androidx.activity.OnBackPressedCallback;
import androidx.appcompat.app.AlertDialog;
import androidx.core.content.FileProvider;

import com.getcapacitor.BridgeActivity;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

public class MainActivity extends BridgeActivity {
    // Both come from android/.env at build time (see android/.env.example).
    // The update server is optional; when unset the app never checks for updates.
    private static final String UPDATE_BASE = BuildConfig.UPDATE_URL.replaceAll("/+$", "");
    private static final String APP_URL = BuildConfig.SERVER_URL.replaceAll("/+$", "") + "/";
    private static final String READY_JS =
            "(function(){var e=document.querySelector('[data-rakazo-app-state]');return e?e.getAttribute('data-rakazo-app-state'):''})()";
    private static final int BLUE = 0xFF3B82F6;

    private final Handler ui = new Handler(Looper.getMainLooper());
    private AlertDialog progress;

    // Opening screen
    private FrameLayout overlay;
    private ProgressBar bar;
    private TextView title, subtitle, step1, step2, step3;
    private Button retry;
    private volatile boolean reachable, failed, ready;
    private long startedAt, loadedAt;
    private int attempt;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().setOverScrollMode(View.OVER_SCROLL_NEVER);
            getBridge().getWebView().addJavascriptInterface(new DownloadBridge(), "BondBotNative");
        }
        try {
            buildOverlay();
            startOpening();
        } catch (Throwable t) {
            // The opening screen must never take the app down: fall back to the plain page.
            if (overlay != null) overlay.setVisibility(View.GONE);
        }
        new Thread(() -> checkForUpdate(false)).start();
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

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }

    private TextView text(float sp, int color, boolean bold) {
        TextView t = new TextView(this);
        t.setTextSize(sp);
        t.setTextColor(color);
        t.setGravity(Gravity.CENTER);
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
        return t;
    }

    private void buildOverlay() {
        overlay = new FrameLayout(this);
        overlay.setBackgroundColor(0xFF0A0A0A);
        overlay.setClickable(true);

        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setGravity(Gravity.CENTER_HORIZONTAL);
        FrameLayout.LayoutParams colLp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER);
        colLp.leftMargin = dp(40);
        colLp.rightMargin = dp(40);

        ImageView skull = new ImageView(this);
        skull.setImageResource(R.drawable.skull);
        skull.setScaleType(ImageView.ScaleType.FIT_CENTER);
        col.addView(skull, new LinearLayout.LayoutParams(dp(96), dp(96)));

        bar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        bar.setMax(100);
        bar.setIndeterminate(true);
        bar.setIndeterminateTintList(ColorStateList.valueOf(BLUE));
        bar.setProgressTintList(ColorStateList.valueOf(BLUE));
        LinearLayout.LayoutParams barLp = new LinearLayout.LayoutParams(dp(220), dp(6));
        barLp.topMargin = dp(48);
        col.addView(bar, barLp);

        title = text(16, Color.WHITE, true);
        LinearLayout.LayoutParams tLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        tLp.topMargin = dp(18);
        col.addView(title, tLp);

        subtitle = text(12.5f, 0xFF9A9AA6, false);
        LinearLayout.LayoutParams sLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        sLp.topMargin = dp(6);
        col.addView(subtitle, sLp);

        LinearLayout steps = new LinearLayout(this);
        steps.setOrientation(LinearLayout.VERTICAL);
        step1 = text(12.5f, 0xFF6A6A76, false);
        step2 = text(12.5f, 0xFF6A6A76, false);
        step3 = text(12.5f, 0xFF6A6A76, false);
        for (TextView s : new TextView[]{step1, step2, step3}) {
            s.setGravity(Gravity.START);
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            lp.topMargin = dp(6);
            steps.addView(s, lp);
        }
        LinearLayout.LayoutParams stepsLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        stepsLp.topMargin = dp(18);
        col.addView(steps, stepsLp);

        retry = new Button(this);
        retry.setText("Try again");
        retry.setAllCaps(false);
        retry.setTextColor(Color.WHITE);
        retry.setBackgroundColor(BLUE);
        retry.setVisibility(View.GONE);
        retry.setOnClickListener(v -> {
            WebView w = getBridge() != null ? getBridge().getWebView() : null;
            if (w != null) w.loadUrl(APP_URL);
            startOpening();
        });
        LinearLayout.LayoutParams rLp = new LinearLayout.LayoutParams(dp(150), dp(44));
        rLp.topMargin = dp(24);
        col.addView(retry, rLp);

        overlay.addView(col, colLp);
        addContentView(overlay, new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    private void startOpening() {
        final int mine = ++attempt;
        reachable = false;
        failed = false;
        ready = false;
        startedAt = System.currentTimeMillis();
        loadedAt = 0;
        overlay.setAlpha(1f);
        overlay.setVisibility(View.VISIBLE);
        retry.setVisibility(View.GONE);
        bar.setVisibility(View.VISIBLE);
        bar.setIndeterminate(true);
        title.setTextColor(Color.WHITE);
        render("Connecting to BondBot...", "Reaching the BondBot server", 0, 0);
        new Thread(() -> {
            boolean ok = false;
            try {
                HttpURLConnection c = (HttpURLConnection) new URL(APP_URL).openConnection();
                c.setConnectTimeout(12000);
                c.setReadTimeout(12000);
                c.getResponseCode();
                ok = true;
            } catch (Exception ignored) {
            }
            final boolean reached = ok;
            ui.post(() -> {
                if (mine != attempt) return;
                if (reached) reachable = true; else failed = true;
            });
        }).start();
        ui.post(new Runnable() {
            @Override
            public void run() {
                if (mine != attempt) return;
                boolean again;
                try {
                    again = tick();
                } catch (Throwable t) {
                    overlay.setVisibility(View.GONE);
                    again = false;
                }
                if (again) ui.postDelayed(this, 250);
            }
        });
    }

    /** One refresh of the opening screen. Returns false when the screen is done. */
    private boolean tick() {
        long now = System.currentTimeMillis();
        long secs = (now - startedAt) / 1000;
        WebView w = getBridge() != null ? getBridge().getWebView() : null;
        int pct = w != null ? w.getProgress() : 0;
        if (failed || (!reachable && now - startedAt > 13000)) {
            showFailed("Can't reach BondBot", "Is Tailscale turned on?");
            return false;
        }
        if (!reachable) {
            render("Connecting to BondBot...", "Reaching the BondBot server (" + secs + " s)", 0, 0);
            return true;
        }
        if (pct < 100) {
            if (now - startedAt > 45000) {
                showFailed("BondBot is taking too long", "Check your connection, then try again.");
                return false;
            }
            bar.setIndeterminate(false);
            bar.setProgress(pct);
            render("Loading BondBot... " + pct + "%", "", 1, 0);
            return true;
        }
        if (loadedAt == 0) loadedAt = now;
        bar.setIndeterminate(false);
        bar.setProgress(100);
        render("Opening your chats...", "", 2, 0);
        if (w != null) {
            w.evaluateJavascript(READY_JS, value -> {
                if (value != null && value.contains("ready")) ready = true;
            });
        }
        if (ready || now - loadedAt > 8000) {
            overlay.animate().alpha(0f).setDuration(250).withEndAction(() -> overlay.setVisibility(View.GONE)).start();
            return false;
        }
        return true;
    }

    private void render(String t, String sub, int stage, int unused) {
        title.setText(t);
        subtitle.setText(sub);
        step1.setVisibility(View.VISIBLE);
        step2.setVisibility(View.VISIBLE);
        step3.setVisibility(View.VISIBLE);
        mark(step1, "Connected to the server", stage > 0 ? 2 : 1);
        mark(step2, "Downloading the app", stage > 1 ? 2 : stage == 1 ? 1 : 0);
        mark(step3, "Opening your chats", stage == 2 ? 1 : 0);
    }

    /** state: 0 waiting, 1 in progress, 2 done */
    private void mark(TextView v, String label, int state) {
        if (state == 2) {
            v.setText("✓  " + label);
            v.setTextColor(0xFF8FD18F);
        } else if (state == 1) {
            v.setText("•  " + label);
            v.setTextColor(Color.WHITE);
        } else {
            v.setText("○  " + label);
            v.setTextColor(0xFF6A6A76);
        }
    }

    private void showFailed(String t, String sub) {
        bar.setVisibility(View.GONE);
        title.setText(t);
        title.setTextColor(0xFFFF8A7A);
        subtitle.setText(sub);
        step1.setVisibility(View.GONE);
        step2.setVisibility(View.GONE);
        step3.setVisibility(View.GONE);
        retry.setVisibility(View.VISIBLE);
    }

    private String currentVersionName() {
        try {
            PackageInfo pi = getPackageManager().getPackageInfo(getPackageName(), 0);
            return pi.versionName == null ? "" : pi.versionName;
        } catch (Exception e) {
            return "";
        }
    }

    private int currentVersionCode() {
        try {
            PackageInfo pi = getPackageManager().getPackageInfo(getPackageName(), 0);
            return Build.VERSION.SDK_INT >= 28 ? (int) pi.getLongVersionCode() : pi.versionCode;
        } catch (Exception e) {
            return Integer.MAX_VALUE;
        }
    }

    private void checkForUpdate(final boolean manual) {
        if (UPDATE_BASE.isEmpty()) return;
        try {
            HttpURLConnection c = (HttpURLConnection) new URL(UPDATE_BASE + "/version.json").openConnection();
            c.setConnectTimeout(4000);
            c.setReadTimeout(4000);
            InputStream in = c.getInputStream();
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            in.close();
            JSONObject j = new JSONObject(out.toString("UTF-8"));
            final int code = j.getInt("versionCode");
            final String name = j.optString("versionName", String.valueOf(code));
            final String notes = j.optString("notes", "");
            if (code > currentVersionCode()) {
                runOnUiThread(() -> showUpdateDialog(name, notes));
                if (manual) reportToPage("available", name);
            } else if (manual) {
                reportToPage("current", currentVersionName());
            }
        } catch (Exception ignored) {
            // offline or server off: no prompt unless asked
            if (manual) reportToPage("offline", "");
        }
    }

    /** Tells the Settings page how a manual update check ended, so it can show it. */
    private void reportToPage(final String status, final String text) {
        runOnUiThread(() -> {
            WebView w = getBridge() != null ? getBridge().getWebView() : null;
            if (w == null) return;
            w.evaluateJavascript("window.bondbotUpdateResult&&window.bondbotUpdateResult("
                    + JSONObject.quote(status) + "," + JSONObject.quote(text) + ")", null);
        });
    }

    private void showUpdateDialog(String name, String notes) {
        if (isFinishing()) return;
        new AlertDialog.Builder(this)
                .setTitle("Update available")
                .setMessage("BondBot " + name + (notes.isEmpty() ? "" : "\n\n" + notes))
                .setPositiveButton("Update", (d, w) -> startUpdate())
                .setNegativeButton("Later", null)
                .show();
    }

    private void startUpdate() {
        if (Build.VERSION.SDK_INT >= 26 && !getPackageManager().canRequestPackageInstalls()) {
            Toast.makeText(this, "Allow installs from BondBot, then reopen the app and tap Update", Toast.LENGTH_LONG).show();
            startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName())));
            return;
        }
        progress = new AlertDialog.Builder(this).setTitle("Updating").setMessage("Downloading BondBot...").setCancelable(false).show();
        new Thread(() -> {
            try {
                File dir = new File(getCacheDir(), "update");
                dir.mkdirs();
                File apk = new File(dir, "BondBot.apk");
                HttpURLConnection c = (HttpURLConnection) new URL(UPDATE_BASE + "/BondBot.apk").openConnection();
                c.setConnectTimeout(8000);
                c.setReadTimeout(30000);
                InputStream in = c.getInputStream();
                FileOutputStream fo = new FileOutputStream(apk);
                byte[] buf = new byte[16384];
                int n;
                while ((n = in.read(buf)) > 0) fo.write(buf, 0, n);
                fo.close();
                in.close();
                runOnUiThread(() -> {
                    if (progress != null) progress.dismiss();
                    installApk(apk);
                });
            } catch (Exception e) {
                runOnUiThread(() -> {
                    if (progress != null) progress.dismiss();
                    Toast.makeText(this, "Update failed. Check Tailscale and try again.", Toast.LENGTH_LONG).show();
                });
            }
        }).start();
    }

    private void installApk(File apk) {
        Uri uri = FileProvider.getUriForFile(this, getPackageName() + ".fileprovider", apk);
        Intent i = new Intent(Intent.ACTION_VIEW);
        i.setDataAndType(uri, "application/vnd.android.package-archive");
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        startActivity(i);
    }

    /**
     * Saves files the page builds in memory (an HTML page, a document) into Downloads/BondBot.
     * The page hands them over in pieces; a WebView cannot save a blob link by itself.
     */
    private class DownloadBridge {
        private final Map<String, OutputStream> streams = new HashMap<>();
        private final Map<String, String> names = new HashMap<>();

        /**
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

        /** Before a recording: leave call mode and drop any Bluetooth call route, so the phone's own microphone is used. */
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

        /** The app's version, shown in Settings. */
        @JavascriptInterface
        public String appVersion() {
            return currentVersionName();
        }

        /** Settings hides "Check for updates" when the build has no update server. */
        @JavascriptInterface
        public boolean updatesEnabled() {
            return !UPDATE_BASE.isEmpty();
        }

        /** Settings: "Check for updates". Shows the update box, or says the app is up to date. */
        @JavascriptInterface
        public void checkUpdate() {
            new Thread(() -> checkForUpdate(true)).start();
        }

        @JavascriptInterface
        public String begin(String name, String mime) {
            try {
                if (Build.VERSION.SDK_INT < 29) return "";
                String safe = name == null || name.isEmpty() ? "file" : name.replaceAll("[\\\\/:*?\"<>|]", "_");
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
}
