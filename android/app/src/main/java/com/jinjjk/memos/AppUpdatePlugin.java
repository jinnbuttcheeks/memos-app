package com.jinjjk.memos;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import androidx.core.content.pm.PackageInfoCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Locale;

/**
 * Downloads a release APK from this app's GitHub releases, checks it, and hands it to the system installer.
 * Android itself refuses an APK signed with a different key, so only builds signed like the installed app can install.
 */
@CapacitorPlugin(name = "AppUpdate")
public class AppUpdatePlugin extends Plugin {
    private static final String ALLOWED_PREFIX = "https://github.com/jinnbuttcheeks/memos-app/releases/download/";
    private static final String FILE_NAME = "memos-update.apk";
    private volatile boolean busy = false;

    private File updateFile() {
        File dir = new File(getContext().getCacheDir(), "updates");
        if (!dir.exists()) dir.mkdirs();
        return new File(dir, FILE_NAME);
    }

    private boolean canInstall() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return true;
        return getContext().getPackageManager().canRequestPackageInstalls();
    }

    @PluginMethod
    public void info(PluginCall call) {
        try {
            Context context = getContext();
            PackageInfo info = context.getPackageManager().getPackageInfo(context.getPackageName(), 0);
            JSObject result = new JSObject();
            result.put("versionName", info.versionName);
            result.put("versionCode", PackageInfoCompat.getLongVersionCode(info));
            result.put("canInstall", canInstall());
            call.resolve(result);
        } catch (Exception error) {
            call.reject("Couldn't read app version", error);
        }
    }

    @PluginMethod
    public void openInstallSettings(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            call.resolve();
            return;
        }
        Intent intent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
            Uri.parse("package:" + getContext().getPackageName()));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve();
    }

    @PluginMethod
    public void downloadAndInstall(PluginCall call) {
        String url = call.getString("url");
        String sha256 = call.getString("sha256");
        if (url == null || !url.startsWith(ALLOWED_PREFIX) || url.contains("..")) {
            call.reject("Update URL isn't from this app's releases");
            return;
        }
        if (sha256 == null || !sha256.matches("[0-9a-fA-F]{64}")) {
            call.reject("Missing checksum");
            return;
        }
        if (busy) {
            call.reject("An update is already downloading");
            return;
        }
        busy = true;
        new Thread(() -> {
            try {
                File file = updateFile();
                download(url, file);
                String actual = digest(file);
                if (!actual.equalsIgnoreCase(sha256)) {
                    file.delete();
                    call.reject("Checksum didn't match, so the download was deleted");
                    return;
                }
                verifyPackage(file);
                JSObject result = new JSObject();
                if (!canInstall()) {
                    result.put("needsPermission", true);
                    call.resolve(result);
                    return;
                }
                launchInstaller(file);
                result.put("needsPermission", false);
                call.resolve(result);
            } catch (Exception error) {
                call.reject(error.getMessage() == null ? "Update failed" : error.getMessage(), error);
            } finally {
                busy = false;
            }
        }).start();
    }

    @PluginMethod
    public void installDownloaded(PluginCall call) {
        File file = updateFile();
        if (!file.exists()) {
            call.reject("No downloaded update");
            return;
        }
        try {
            verifyPackage(file);
            JSObject result = new JSObject();
            if (!canInstall()) {
                result.put("needsPermission", true);
                call.resolve(result);
                return;
            }
            launchInstaller(file);
            result.put("needsPermission", false);
            call.resolve(result);
        } catch (Exception error) {
            call.reject(error.getMessage() == null ? "Update failed" : error.getMessage(), error);
        }
    }

    private void download(String start, File target) throws Exception {
        String location = start;
        HttpURLConnection connection = null;
        for (int hop = 0; hop < 6; hop++) {
            connection = (HttpURLConnection) new URL(location).openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(15000);
            connection.setReadTimeout(30000);
            connection.setRequestProperty("Accept", "application/octet-stream");
            int code = connection.getResponseCode();
            if (code >= 300 && code < 400) {
                String next = connection.getHeaderField("Location");
                connection.disconnect();
                if (next == null) throw new Exception("Download redirect had no location");
                URL resolved = new URL(new URL(location), next);
                if (!"https".equals(resolved.getProtocol())) throw new Exception("Download left HTTPS");
                location = resolved.toString();
                continue;
            }
            if (code != 200) {
                connection.disconnect();
                throw new Exception("Download failed (HTTP " + code + ")");
            }
            break;
        }
        if (connection == null) throw new Exception("Download failed");
        long total = connection.getContentLengthLong();
        File partial = new File(target.getParentFile(), FILE_NAME + ".part");
        try (InputStream in = connection.getInputStream(); FileOutputStream out = new FileOutputStream(partial)) {
            byte[] buffer = new byte[64 * 1024];
            long done = 0;
            int lastPercent = -1;
            int read;
            while ((read = in.read(buffer)) != -1) {
                out.write(buffer, 0, read);
                done += read;
                if (total > 0) {
                    int percent = (int) (done * 100 / total);
                    if (percent != lastPercent) {
                        lastPercent = percent;
                        JSObject event = new JSObject();
                        event.put("percent", percent);
                        notifyListeners("progress", event);
                    }
                }
            }
        } finally {
            connection.disconnect();
        }
        if (target.exists()) target.delete();
        if (!partial.renameTo(target)) throw new Exception("Couldn't save the update");
    }

    private static String digest(File file) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new java.io.FileInputStream(file)) {
            byte[] buffer = new byte[64 * 1024];
            int read;
            while ((read = in.read(buffer)) != -1) md.update(buffer, 0, read);
        }
        StringBuilder hex = new StringBuilder();
        for (byte b : md.digest()) hex.append(String.format(Locale.US, "%02x", b));
        return hex.toString();
    }

    private void verifyPackage(File file) throws Exception {
        Context context = getContext();
        PackageManager pm = context.getPackageManager();
        PackageInfo archive = pm.getPackageArchiveInfo(file.getAbsolutePath(), 0);
        if (archive == null) throw new Exception("Downloaded file isn't an app package");
        if (!context.getPackageName().equals(archive.packageName)) throw new Exception("Update is for a different app");
        PackageInfo current = pm.getPackageInfo(context.getPackageName(), 0);
        if (PackageInfoCompat.getLongVersionCode(archive) <= PackageInfoCompat.getLongVersionCode(current)) {
            throw new Exception("Update isn't newer than this version");
        }
    }

    private void launchInstaller(File file) {
        Context context = getContext();
        Uri uri = FileProvider.getUriForFile(context, context.getPackageName() + ".fileprovider", file);
        Intent intent = new Intent(Intent.ACTION_VIEW);
        intent.setDataAndType(uri, "application/vnd.android.package-archive");
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        context.startActivity(intent);
    }
}
