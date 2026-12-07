package uk.cybertecpro.frameworkdistiller;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/**
 * Phone notifications for study reminders and new feed items.
 * The Android WebView has no web Notification API, so the app posts them through this bridge.
 */
@CapacitorPlugin(
    name = "AppNotify",
    permissions = @Permission(strings = { Manifest.permission.POST_NOTIFICATIONS }, alias = "display")
)
public class AppNotifyPlugin extends Plugin {

    private static final String CHANNEL_ID = "study-alerts";
    private int nextId = 1000;

    private String state() {
        if (NotificationManagerCompat.from(getContext()).areNotificationsEnabled()) {
            if (Build.VERSION.SDK_INT < 33 || getPermissionState("display") == PermissionState.GRANTED) return "granted";
        }
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("display") != PermissionState.DENIED) return "default";
        return "denied";
    }

    private void resolveState(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("permission", state());
        call.resolve(ret);
    }

    @PluginMethod
    public void status(PluginCall call) {
        resolveState(call);
    }

    @PluginMethod
    public void request(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("display") != PermissionState.GRANTED) {
            requestPermissionForAlias("display", call, "afterRequest");
        } else {
            resolveState(call);
        }
    }

    @PermissionCallback
    private void afterRequest(PluginCall call) {
        resolveState(call);
    }

    @PluginMethod
    public void show(PluginCall call) {
        if (!"granted".equals(state())) {
            call.reject("Notifications are turned off for this app.");
            return;
        }
        Context ctx = getContext();
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel channel = new NotificationChannel(CHANNEL_ID, "Study alerts", NotificationManager.IMPORTANCE_DEFAULT);
            channel.setDescription("Study reminders and new security feed items");
            ctx.getSystemService(NotificationManager.class).createNotificationChannel(channel);
        }
        Intent open = new Intent(ctx, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent tap = PendingIntent.getActivity(ctx, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher_foreground)
            .setContentTitle(call.getString("title", "Framework Distiller"))
            .setContentText(call.getString("body", ""))
            .setStyle(new NotificationCompat.BigTextStyle().bigText(call.getString("body", "")))
            .setContentIntent(tap)
            .setAutoCancel(true);
        try {
            NotificationManagerCompat.from(ctx).notify(nextId++, b.build());
            call.resolve();
        } catch (SecurityException e) {
            call.reject("Notifications are turned off for this app.");
        }
    }
}
