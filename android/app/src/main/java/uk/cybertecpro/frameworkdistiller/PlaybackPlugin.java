package uk.cybertecpro.frameworkdistiller;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.os.Build;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * The web side's link to {@link PlaybackService} (1.0.6): what is being read and whether it is
 * playing, and the lock-screen, notification, car and headset buttons back as "media" events.
 */
@CapacitorPlugin(name = "Playback")
public class PlaybackPlugin extends Plugin {
    private boolean askedForNotifications;

    @Override
    public void load() {
        PlaybackService.listener = action -> {
            JSObject data = new JSObject();
            data.put("action", action);
            notifyListeners("media", data);
        };
    }

    /** state: "playing", "paused" or "stopped". Only "playing" starts the service. */
    @PluginMethod
    public void update(PluginCall call) {
        String state = call.getString("state", "stopped");
        Context ctx = getContext();
        boolean live = PlaybackService.running || PlaybackService.starting;
        if (!live && !"playing".equals(state)) {
            call.resolve();
            return;
        }
        if ("playing".equals(state)) askForNotificationsOnce();
        Intent intent = new Intent(ctx, PlaybackService.class)
                .setAction(PlaybackService.ACTION_UPDATE)
                .putExtra(PlaybackService.EXTRA_STATE, state)
                .putExtra(PlaybackService.EXTRA_TITLE, call.getString("title", "Framework Distiller"))
                .putExtra(PlaybackService.EXTRA_DETAIL, call.getString("detail", ""));
        try {
            if (live || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
                ctx.startService(intent);
            } else {
                PlaybackService.starting = true;
                ctx.startForegroundService(intent);
            }
            call.resolve();
        } catch (RuntimeException e) {
            PlaybackService.starting = false;
            call.reject("Reading with the screen off could not start: " + e.getMessage());
        }
    }

    /**
     * Takes the audio focus and lets it go at once, just before reading starts, so another
     * player such as Spotify stops and stays stopped. The WebView asks for focus itself while each
     * clip plays; a focus held here would be taken by that request, so it is not kept.
     */
    @PluginMethod
    public void takeAudioFocus(PluginCall call) {
        AudioManager audio = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
        int result;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            AudioFocusRequest request = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                    .setAudioAttributes(new AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_MEDIA)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                            .build())
                    .build();
            result = audio.requestAudioFocus(request);
            audio.abandonAudioFocusRequest(request);
        } else {
            AudioManager.OnAudioFocusChangeListener none = change -> {};
            result = audio.requestAudioFocus(none, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN);
            audio.abandonAudioFocus(none);
        }
        JSObject out = new JSObject();
        out.put("granted", result == AudioManager.AUDIOFOCUS_REQUEST_GRANTED);
        call.resolve(out);
    }

    /** Android 13+ hides the reading notification, and its lock-screen controls, until allowed. */
    private void askForNotificationsOnce() {
        if (askedForNotifications || Build.VERSION.SDK_INT < 33) return;
        askedForNotifications = true;
        Activity activity = getActivity();
        if (activity == null || activity.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) return;
        activity.runOnUiThread(() -> activity.requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, 47));
    }

    @Override
    protected void handleOnDestroy() {
        PlaybackService.listener = null;
        if (PlaybackService.running) {
            try {
                getContext().startService(new Intent(getContext(), PlaybackService.class)
                        .setAction(PlaybackService.ACTION_UPDATE)
                        .putExtra(PlaybackService.EXTRA_STATE, "stopped"));
            } catch (RuntimeException e) {
                // The service ends by itself after 30 minutes paused.
            }
        }
    }
}
