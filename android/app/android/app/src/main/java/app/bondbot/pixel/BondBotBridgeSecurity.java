package app.bondbot.pixel;

import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;

/**
 * Hardens the Android WebView JavaScript bridge against embedded iframes and third-party origins.
 *
 * <p>Android's {@code WebView.addJavascriptInterface} injects the Java object into every frame,
 * including cross-origin and sandboxed iframes, while {@code WebView.getUrl()} only reports the
 * main frame URL. To prevent embedded bot previews or third-party iframes from invoking native
 * methods:
 * <ol>
 *   <li>The raw Java interface is registered under a random per-session name.</li>
 *   <li>Every {@code @JavascriptInterface} method requires a per-session random secret token.</li>
 *   <li>{@code WebView.evaluateJavascript} (which runs strictly in the top-level main frame)
 *       injects a frozen {@code window.BondBotNative} wrapper that closes over the secret token
 *       only when the top-level frame matches the configured BondBot server origin.</li>
 * </ol>
 */
final class BondBotBridgeSecurity {
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final char[] HEX = "0123456789abcdef".toCharArray();

    private BondBotBridgeSecurity() {
    }

    static String randomHex(int numBytes) {
        byte[] bytes = new byte[numBytes];
        RANDOM.nextBytes(bytes);
        char[] out = new char[numBytes * 2];
        for (int i = 0; i < numBytes; i++) {
            int v = bytes[i] & 0xFF;
            out[i * 2] = HEX[v >>> 4];
            out[i * 2 + 1] = HEX[v & 0x0F];
        }
        return new String(out);
    }

    static String generateSessionToken() {
        return randomHex(32);
    }

    static String generateRawInterfaceName() {
        return "__BondBotInternal_" + randomHex(12);
    }

    static boolean constantTimeEquals(String expected, String provided) {
        if (expected == null || provided == null || expected.isEmpty()) {
            return false;
        }
        return MessageDigest.isEqual(
                expected.getBytes(StandardCharsets.UTF_8),
                provided.getBytes(StandardCharsets.UTF_8)
        );
    }

    /**
     * Builds a top-frame-only script that binds {@code window.BondBotNative} to a private closure
     * holding the per-session secret token and raw bridge reference.
     */
    static String buildTopFrameWrapperScript(
            String rawInterfaceName,
            String sessionToken,
            String expectedOrigin
    ) {
        String quotedRaw = JSONObject.quote(rawInterfaceName);
        String quotedToken = JSONObject.quote(sessionToken);
        String quotedOrigin = JSONObject.quote(expectedOrigin);
        return "(function(){"
                + "if(window!==window.top)return;"
                + "if(window.location.origin!==" + quotedOrigin + ")return;"
                + "var raw=window[" + quotedRaw + "];"
                + "if(!raw)return;"
                + "var token=" + quotedToken + ";"
                + "var api=Object.freeze({"
                + "resetAudio:function(){return raw.resetAudio(token);},"
                + "prepareRecording:function(){return raw.prepareRecording(token);},"
                + "switchServer:function(){return raw.switchServer(token);},"
                + "currentServerUrl:function(){return raw.currentServerUrl(token);},"
                + "toast:function(m){return raw.toast(token,m==null?'':String(m));},"
                + "appVersion:function(){return raw.appVersion(token);},"
                + "updatesEnabled:function(){return raw.updatesEnabled(token);},"
                + "checkUpdate:function(){return raw.checkUpdate(token);},"
                + "begin:function(n,m){return raw.begin(token,n==null?'':String(n),m==null?'':String(m));},"
                + "chunk:function(id,b){return raw.chunk(token,id==null?'':String(id),b==null?'':String(b));},"
                + "end:function(id){return raw.end(token,id==null?'':String(id));}"
                + "});"
                + "try{"
                + "Object.defineProperty(window,'BondBotNative',{"
                + "value:api,writable:false,configurable:true,enumerable:false"
                + "});"
                + "}catch(e){window.BondBotNative=api;}"
                + "})();";
    }
}
