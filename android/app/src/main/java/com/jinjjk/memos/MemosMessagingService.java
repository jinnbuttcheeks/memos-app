package com.jinjjk.memos;

import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Map;

/**
 * Data-only FCM messages. The system does not display them on its own, so a private
 * payload cannot appear unless this process accepts the visibility.
 */
public class MemosMessagingService extends FirebaseMessagingService {
    @Override
    public void onMessageReceived(RemoteMessage message) {
        Map<String, String> data = message.getData();
        String visibility = data.get("visibility");
        if (!"PUBLIC".equals(visibility) && !"PROTECTED".equals(visibility)) return;
        MemosNotifier.show(this, data.get("memo"), data.get("title"), data.get("body"));
    }

    @Override
    public void onNewToken(String token) {
        getSharedPreferences("memos_push", MODE_PRIVATE).edit().putString("token", token).putBoolean("tokenDirty", true).apply();
    }
}
