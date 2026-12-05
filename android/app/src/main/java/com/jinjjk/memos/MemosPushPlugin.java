package com.jinjjk.memos;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.os.Build;
import com.getcapacitor.JSObject;
import java.security.MessageDigest;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.google.firebase.FirebaseApp;
import com.google.firebase.messaging.FirebaseMessaging;
import org.json.JSONObject;

@CapacitorPlugin(
    name = "MemosPush",
    permissions = { @Permission(strings = { Manifest.permission.POST_NOTIFICATIONS }, alias = "notifications") }
)
public class MemosPushPlugin extends Plugin {
    @Override
    public void load() {
        MemosNotifier.ensureChannel(getContext());
        publishMemo(readMemo(getActivity() == null ? null : getActivity().getIntent()));
    }

    @PluginMethod
    public void isAvailable(PluginCall call) {
        JSObject result = new JSObject();
        result.put("available", ensureFirebase());
        call.resolve(result);
    }

    @PluginMethod
    public void requestPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT < 33 || getPermissionState("notifications") == PermissionState.GRANTED) {
            JSObject result = new JSObject();
            result.put("granted", true);
            call.resolve(result);
            return;
        }
        requestPermissionForAlias("notifications", call, "permissionCallback");
    }

    @PermissionCallback
    private void permissionCallback(PluginCall call) {
        JSObject result = new JSObject();
        result.put("granted", getPermissionState("notifications") == PermissionState.GRANTED);
        call.resolve(result);
    }

    @PluginMethod
    public void getToken(PluginCall call) {
        if (!ensureFirebase()) {
            call.reject("Push is not configured on this build.");
            return;
        }
        FirebaseMessaging.getInstance().getToken().addOnCompleteListener(task -> {
            if (!task.isSuccessful() || task.getResult() == null || task.getResult().isEmpty()) {
                rejectToken(call, task.getException());
                return;
            }
            JSObject result = new JSObject();
            result.put("token", task.getResult());
            call.resolve(result);
        });
    }

    /**
     * Firebase already initialized. getToken talks to Google Play services, not the relay.
     * The exception is not logged: its text can carry request details, and the token must not be logged either.
     */
    private void rejectToken(PluginCall call, Exception error) {
        String detail = redact(describe(error));
        String code = tokenFailureCode(detail);
        JSObject data = new JSObject();
        data.put("fingerprints", signingFingerprints(getContext()));
        call.reject(detail.isEmpty() ? "Couldn't get a push token." : detail, code, null, data);
    }

    static String tokenFailureCode(String detail) {
        String upper = detail.toUpperCase();
        if (upper.contains("FIS_AUTH_ERROR") || upper.contains("BAD_CONFIG")) return "BAD_CONFIG";
        if (upper.contains("TOO_MANY_REQUESTS")) return "TOO_MANY_REQUESTS";
        if (upper.contains("SERVICE_NOT_AVAILABLE") || upper.contains("UNAVAILABLE")) return "UNAVAILABLE";
        return "UNKNOWN";
    }

    private static String describe(Throwable error) {
        StringBuilder out = new StringBuilder();
        Throwable current = error;
        int depth = 0;
        while (current != null && depth < 4) {
            if (out.length() > 0) out.append(' ');
            out.append(current.getClass().getSimpleName());
            if (current.getMessage() != null) out.append(' ').append(current.getMessage());
            current = current.getCause();
            depth += 1;
        }
        return out.toString();
    }

    static String redact(String raw) {
        if (raw == null || raw.isEmpty()) return "";
        String cleaned = raw.replaceAll("AIza[0-9A-Za-z_\\-]{10,}", "[redacted]").replaceAll("\\b[A-Za-z0-9_\\-]{80,}\\b", "[redacted]");
        cleaned = cleaned.replaceAll("\\s+", " ").trim();
        if (cleaned.length() > 160) cleaned = cleaned.substring(0, 160);
        return cleaned;
    }

    private static String signingFingerprints(Context context) {
        if (context == null) return "";
        try {
            Signature[] signatures = signatures(context);
            if (signatures == null || signatures.length == 0) return "";
            byte[] encoded = signatures[0].toByteArray();
            return "SHA-1 " + fingerprint(encoded, "SHA-1") + " SHA-256 " + fingerprint(encoded, "SHA-256");
        } catch (Exception ignored) {
            return "";
        }
    }

    @SuppressWarnings("deprecation")
    private static Signature[] signatures(Context context) throws Exception {
        PackageManager manager = context.getPackageManager();
        String packageName = context.getPackageName();
        if (Build.VERSION.SDK_INT >= 28) {
            PackageInfo info = manager.getPackageInfo(packageName, PackageManager.GET_SIGNING_CERTIFICATES);
            if (info.signingInfo == null) return new Signature[0];
            return info.signingInfo.getApkContentsSigners();
        }
        PackageInfo info = manager.getPackageInfo(packageName, PackageManager.GET_SIGNATURES);
        return info.signatures;
    }

    private static String fingerprint(byte[] certificate, String algorithm) throws Exception {
        byte[] digest = MessageDigest.getInstance(algorithm).digest(certificate);
        StringBuilder out = new StringBuilder();
        for (int index = 0; index < digest.length; index += 1) {
            if (index > 0) out.append(':');
            out.append(String.format("%02x", digest[index] & 0xff));
        }
        return out.toString();
    }

    @PluginMethod
    public void consumeOpen(PluginCall call) {
        String memo = MemosNotifier.consumeMemo(getContext());
        JSObject result = new JSObject();
        result.put("memo", memo == null ? JSONObject.NULL : memo);
        call.resolve(result);
    }

    @PluginMethod
    public void setContentPreview(PluginCall call) {
        Context context = getContext();
        if (context != null) MemosNotifier.setContentPreview(context, call.getBoolean("enabled", true));
        call.resolve();
    }

    @PluginMethod
    public void checkNow(PluginCall call) {
        JSObject result = new JSObject();
        result.put("checked", false);
        result.put("posted", 0);
        call.resolve(result);
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        publishMemo(readMemo(intent));
    }

    private void publishMemo(String memo) {
        if (memo == null || !memo.startsWith("memos/")) return;
        Context context = getContext();
        if (context != null) MemosNotifier.rememberMemo(context, memo);
        JSObject data = new JSObject();
        data.put("memo", memo);
        notifyListeners("open", data, true);
    }

    private String readMemo(Intent intent) {
        if (intent == null) return null;
        return intent.getStringExtra(MemosNotifier.EXTRA_MEMO);
    }

    private boolean ensureFirebase() {
        try {
            Context context = getContext();
            if (context == null) return false;
            int id = context.getResources().getIdentifier("google_app_id", "string", context.getPackageName());
            if (id == 0) return false;
            String appId = context.getString(id);
            if (appId == null || appId.isEmpty()) return false;
            if (FirebaseApp.getApps(context).isEmpty()) {
                FirebaseApp app = FirebaseApp.initializeApp(context);
                if (app == null && FirebaseApp.getApps(context).isEmpty()) return false;
            }
            FirebaseMessaging.getInstance().setAutoInitEnabled(true);
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }
}
