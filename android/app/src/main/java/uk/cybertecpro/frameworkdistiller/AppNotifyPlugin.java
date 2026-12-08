package uk.cybertecpro.frameworkdistiller;

import android.Manifest;
import android.app.Activity;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.ArrayList;
import java.util.List;

/**
 * Phone notifications for study reminders, new feed items, and background security alerts (1.0.7).
 * The Android WebView has no web Notification API, so the app posts them through this bridge.
 */
@CapacitorPlugin(
    name = "AppNotify",
    permissions = @Permission(strings = { Manifest.permission.POST_NOTIFICATIONS }, alias = "display")
)
public class AppNotifyPlugin extends Plugin {
    static final String CHANNEL_ID = "study-alerts";
    static final String EXTRA_ALERT_ITEM_ID = "fd_alert_item_id";
    static final String EXTRA_ALERT_CVE_ID = "fd_alert_cve_id";
    static final String EXTRA_ALERT_LINK = "fd_alert_link";
    static final String EXTRA_ALERT_TITLE = "fd_alert_title";

    private int nextId = 1000;
    private JSObject pendingAlert;

    @Override
    public void load() {
        Activity activity = getActivity();
        if (activity != null) {
            JSObject tapped = extractAlert(activity.getIntent());
            if (tapped != null) {
                pendingAlert = tapped;
                clearAlertExtras(activity.getIntent());
            }
        }
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        JSObject tapped = extractAlert(intent);
        if (tapped != null) {
            pendingAlert = tapped;
            clearAlertExtras(intent);
            notifyListeners("alertTap", tapped);
        }
    }

    private static JSObject extractAlert(Intent intent) {
        if (intent == null) return null;
        String itemId = intent.getStringExtra(EXTRA_ALERT_ITEM_ID);
        String cveId = intent.getStringExtra(EXTRA_ALERT_CVE_ID);
        String link = intent.getStringExtra(EXTRA_ALERT_LINK);
        String title = intent.getStringExtra(EXTRA_ALERT_TITLE);
        if ((itemId == null || itemId.isEmpty()) && (cveId == null || cveId.isEmpty()) && (link == null || link.isEmpty())) {
            return null;
        }
        JSObject out = new JSObject();
        if (itemId != null && !itemId.isEmpty()) out.put("itemId", itemId);
        if (cveId != null && !cveId.isEmpty()) out.put("cveId", cveId);
        if (link != null && !link.isEmpty()) out.put("link", link);
        if (title != null && !title.isEmpty()) out.put("title", title);
        return out;
    }

    private static void clearAlertExtras(Intent intent) {
        if (intent == null) return;
        intent.removeExtra(EXTRA_ALERT_ITEM_ID);
        intent.removeExtra(EXTRA_ALERT_CVE_ID);
        intent.removeExtra(EXTRA_ALERT_LINK);
        intent.removeExtra(EXTRA_ALERT_TITLE);
    }

    /** Shared permission check for both foreground notifications and {@link SecurityAlertWorker}. */
    static boolean canPostNotifications(Context ctx) {
        if (!NotificationManagerCompat.from(ctx).areNotificationsEnabled()) return false;
        if (Build.VERSION.SDK_INT >= 33) {
            return ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED;
        }
        return true;
    }

    /** Shared channel creation for both foreground notifications and {@link SecurityAlertWorker}. */
    static void ensureChannel(Context ctx) {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel channel = new NotificationChannel(CHANNEL_ID, "Study alerts", NotificationManager.IMPORTANCE_DEFAULT);
            channel.setDescription("Study reminders and new security feed items");
            NotificationManager nm = ctx.getSystemService(NotificationManager.class);
            if (nm != null) nm.createNotificationChannel(channel);
        }
    }

    /** Posts a security alert notification whose tap opens the app directly on that item. */
    static void postSecurityAlert(
        Context ctx,
        int notifId,
        String title,
        String body,
        String itemId,
        String cveId,
        String link
    ) {
        if (!canPostNotifications(ctx)) return;
        ensureChannel(ctx);
        Intent open = new Intent(ctx, MainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP)
            .putExtra(EXTRA_ALERT_ITEM_ID, itemId)
            .putExtra(EXTRA_ALERT_CVE_ID, cveId)
            .putExtra(EXTRA_ALERT_LINK, link)
            .putExtra(EXTRA_ALERT_TITLE, title);
        PendingIntent tap = PendingIntent.getActivity(
            ctx,
            notifId,
            open,
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
        );
        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher_foreground)
            .setContentTitle(title != null && !title.isEmpty() ? title : "Framework Distiller")
            .setContentText(body != null ? body : "")
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body != null ? body : ""))
            .setContentIntent(tap)
            .setAutoCancel(true);
        try {
            NotificationManagerCompat.from(ctx).notify(notifId, b.build());
        } catch (SecurityException ignored) {
            // Permission revoked between check and notify.
        }
    }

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
        ensureChannel(ctx);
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

    /** Configures Android WorkManager background security alerts (mode: off | kev | kev_critical). */
    @PluginMethod
    public void configureSecurityAlerts(PluginCall call) {
        String mode = SecurityAlertWorker.normalizeMode(call.getString("mode", SecurityAlertWorker.MODE_OFF));
        List<String> seenIds = new ArrayList<>();
        JSArray arr = call.getArray("seenIds");
        if (arr != null) {
            for (int i = 0; i < arr.length(); i++) {
                String val = arr.optString(i, "");
                if (!val.isEmpty()) seenIds.add(val);
            }
        }
        SecurityAlertWorker.configure(getContext(), mode, seenIds);
        JSObject ret = new JSObject();
        ret.put("mode", mode);
        call.resolve(ret);
    }

    /** Returns and clears the alert item that opened the app, if any. */
    @PluginMethod
    public void consumePendingAlert(PluginCall call) {
        JSObject out = pendingAlert != null ? pendingAlert : new JSObject();
        pendingAlert = null;
        call.resolve(out);
    }
}
