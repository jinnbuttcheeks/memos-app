package com.jinjjk.memos;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

/** Shows a memo preview. The body is whatever the relay already decided is shareable. */
public final class MemosNotifier {
    static final String CHANNEL_ID = "memos";
    private static final String PREFS = "memos_push";
    static final String EXTRA_MEMO = "memo";

    private MemosNotifier() {}

    static void ensureChannel(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null) return;
        NotificationChannel channel = new NotificationChannel(CHANNEL_ID, "New memos", NotificationManager.IMPORTANCE_HIGH);
        channel.setDescription("When someone posts a memo you can see");
        manager.createNotificationChannel(channel);
    }

    static void show(Context context, String memo, String title, String body) {
        if (memo == null || !memo.startsWith("memos/")) return;
        if (title == null || title.isEmpty() || body == null || body.isEmpty()) return;
        if (Build.VERSION.SDK_INT >= 33) {
            int granted = ContextCompat.checkSelfPermission(context, android.Manifest.permission.POST_NOTIFICATIONS);
            if (granted != PackageManager.PERMISSION_GRANTED) return;
        }
        ensureChannel(context);
        Intent open = new Intent(context, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        open.putExtra(EXTRA_MEMO, memo);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        PendingIntent pending = PendingIntent.getActivity(context, memo.hashCode(), open, flags);
        String text = showsPreview(context) ? body : "New memo";
        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_memo)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(text))
            .setAutoCancel(true)
            .setContentIntent(pending)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setColor(0xFF496D9C);
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null) return;
        try {
            manager.notify(memo.hashCode(), builder.build());
        } catch (SecurityException ignored) {
            /* permission was revoked after the check */
        }
    }

    static void setContentPreview(Context context, boolean enabled) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean("preview", enabled).apply();
    }

    static boolean showsPreview(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean("preview", true);
    }

    static void rememberMemo(Context context, String memo) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(EXTRA_MEMO, memo).apply();
    }

    static String consumeMemo(Context context) {
        android.content.SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String memo = prefs.getString(EXTRA_MEMO, null);
        if (memo != null) prefs.edit().remove(EXTRA_MEMO).apply();
        return memo;
    }
}
