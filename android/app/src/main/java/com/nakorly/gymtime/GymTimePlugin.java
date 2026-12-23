package com.nakorly.gymtime;

import android.app.Activity;
import android.app.ActivityManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.session.MediaController;
import android.media.session.MediaSessionManager;
import android.media.session.PlaybackState;
import android.net.Uri;
import android.os.SystemClock;
import android.provider.Settings;
import android.util.Base64;
import android.view.KeyEvent;
import android.view.WindowManager;

import androidx.annotation.NonNull;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import androidx.fragment.app.FragmentActivity;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.List;

/**
 * Everything Gym Time needs from the phone that a web page cannot do:
 *
 *  - pin / unpin: Android's screen pinning. While pinned, no other app opens,
 *    Home and Recents do nothing and notifications stay out of sight.
 *  - authenticate: fingerprint, face or the phone's own PIN / pattern.
 *  - media: play, pause and skip whatever music app is playing.
 *  - keepAwake: stop the screen from dimming mid-workout.
 *  - shareFile: hand a backup file to another app (Drive, email, ...).
 *
 * The web side calls these through window.Capacitor (see www/js/native.js).
 */
@CapacitorPlugin(name = "GymTime")
public class GymTimePlugin extends Plugin {

    private static final int AUTHENTICATORS =
        BiometricManager.Authenticators.BIOMETRIC_WEAK | BiometricManager.Authenticators.DEVICE_CREDENTIAL;

    // ---------------------------------------------------------------- status

    /** One cheap call the workout screen polls: are we pinned, what is playing. */
    @PluginMethod
    public void status(PluginCall call) {
        // Polled every couple of seconds, so it must never take the app down:
        // an exception thrown out of a plugin method crashes the process.
        try {
            call.resolve(readStatus());
        } catch (Exception e) {
            call.reject("Could not read the phone's status", e);
        }
    }

    private JSObject readStatus() {
        JSObject out = new JSObject();
        out.put("pinned", isPinned());
        out.put("canAuthenticate", canAuthenticate());

        boolean access = hasNowPlayingAccess();
        out.put("nowPlayingAccess", access);
        out.put("playing", audio().isMusicActive());

        MediaController controller = access ? activeController() : null;
        if (controller != null) {
            MediaMetadata meta = controller.getMetadata();
            if (meta != null) {
                out.put("title", meta.getString(MediaMetadata.METADATA_KEY_TITLE));
                out.put("artist", meta.getString(MediaMetadata.METADATA_KEY_ARTIST));
            }
            PlaybackState state = controller.getPlaybackState();
            if (state != null) out.put("playing", state.getState() == PlaybackState.STATE_PLAYING);
        }
        return out;
    }

    // --------------------------------------------------------------- pinning

    private boolean isPinned() {
        ActivityManager am = (ActivityManager) getContext().getSystemService(Context.ACTIVITY_SERVICE);
        return am != null && am.getLockTaskModeState() != ActivityManager.LOCK_TASK_MODE_NONE;
    }

    /**
     * Asks Android to pin the phone to this app. Android shows its own
     * "App is pinned" confirmation; the web side polls status() to see whether
     * the user accepted.
     */
    @PluginMethod
    public void pin(PluginCall call) {
        Activity activity = getActivity();
        activity.runOnUiThread(() -> {
            try {
                if (!isPinned()) activity.startLockTask();
                call.resolve();
            } catch (Exception e) {
                call.reject("Could not pin the app", e);
            }
        });
    }

    @PluginMethod
    public void unpin(PluginCall call) {
        Activity activity = getActivity();
        activity.runOnUiThread(() -> {
            try {
                if (isPinned()) activity.stopLockTask();
            } catch (Exception ignored) {
                // Pinned by the user from Recents rather than by us: only they can unpin.
            }
            call.resolve();
        });
    }

    /** Opens the phone's security settings, where "ask for PIN before unpinning" lives. */
    @PluginMethod
    public void openPinSettings(PluginCall call) {
        open(call, new Intent(Settings.ACTION_SECURITY_SETTINGS), new Intent(Settings.ACTION_SETTINGS));
    }

    // ---------------------------------------------------------------- screen

    @PluginMethod
    public void keepAwake(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", true));
        Activity activity = getActivity();
        activity.runOnUiThread(() -> {
            if (on) activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            call.resolve();
        });
    }

    // --------------------------------------------------------- proving it's you

    private boolean canAuthenticate() {
        return BiometricManager.from(getContext()).canAuthenticate(AUTHENTICATORS) == BiometricManager.BIOMETRIC_SUCCESS;
    }

    /** Resolves { ok: true } only after a fingerprint, face or phone PIN / pattern. */
    @PluginMethod
    public void authenticate(PluginCall call) {
        if (!canAuthenticate()) {
            resolveAuth(call, false, "No screen lock is set up on this phone");
            return;
        }
        FragmentActivity activity = getActivity();
        String title = call.getString("title", "Leave locked mode?");
        String subtitle = call.getString("subtitle", "Confirm it is you");

        activity.runOnUiThread(() -> {
            try {
                BiometricPrompt prompt = new BiometricPrompt(
                    activity,
                    ContextCompat.getMainExecutor(activity),
                    new BiometricPrompt.AuthenticationCallback() {
                        @Override
                        public void onAuthenticationSucceeded(@NonNull BiometricPrompt.AuthenticationResult result) {
                            resolveAuth(call, true, null);
                        }

                        @Override
                        public void onAuthenticationError(int code, @NonNull CharSequence message) {
                            resolveAuth(call, false, message.toString());
                        }
                        // onAuthenticationFailed (a wrong finger) keeps the prompt open, so nothing to do.
                    }
                );
                prompt.authenticate(
                    new BiometricPrompt.PromptInfo.Builder()
                        .setTitle(title)
                        .setSubtitle(subtitle)
                        .setAllowedAuthenticators(AUTHENTICATORS)
                        .build()
                );
            } catch (Exception e) {
                resolveAuth(call, false, e.getMessage());
            }
        });
    }

    private void resolveAuth(PluginCall call, boolean ok, String error) {
        JSObject out = new JSObject();
        out.put("ok", ok);
        if (error != null) out.put("error", error);
        call.resolve(out);
    }

    // ----------------------------------------------------------------- music

    private AudioManager audio() {
        return (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
    }

    private boolean hasNowPlayingAccess() {
        return NotificationManagerCompat.getEnabledListenerPackages(getContext()).contains(getContext().getPackageName());
    }

    /** The music app that is playing (or was last), if the user allowed us to see it. */
    private MediaController activeController() {
        try {
            MediaSessionManager manager = (MediaSessionManager) getContext().getSystemService(Context.MEDIA_SESSION_SERVICE);
            List<MediaController> controllers = manager.getActiveSessions(new ComponentName(getContext(), NowPlayingService.class));
            for (MediaController c : controllers) {
                PlaybackState state = c.getPlaybackState();
                if (state != null && state.getState() == PlaybackState.STATE_PLAYING) return c;
            }
            return controllers.isEmpty() ? null : controllers.get(0);
        } catch (Exception e) {
            return null;
        }
    }

    /**
     * action: "toggle" | "next" | "previous".
     * Works like the buttons on a pair of headphones, so it controls Spotify,
     * YouTube Music, a podcast app: whatever is playing. No account needed.
     */
    @PluginMethod
    public void media(PluginCall call) {
        String action = call.getString("action", "toggle");
        int key;
        switch (action) {
            case "next":
                key = KeyEvent.KEYCODE_MEDIA_NEXT;
                break;
            case "previous":
                key = KeyEvent.KEYCODE_MEDIA_PREVIOUS;
                break;
            default:
                key = KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE;
        }
        long now = SystemClock.uptimeMillis();
        AudioManager audio = audio();
        audio.dispatchMediaKeyEvent(new KeyEvent(now, now, KeyEvent.ACTION_DOWN, key, 0));
        audio.dispatchMediaKeyEvent(new KeyEvent(now, now, KeyEvent.ACTION_UP, key, 0));
        call.resolve();
    }

    /** Opens the music app so a playlist can be started before locking in. */
    @PluginMethod
    public void openMusicApp(PluginCall call) {
        Intent spotify = getContext().getPackageManager().getLaunchIntentForPackage("com.spotify.music");
        Intent anyMusicApp = Intent.makeMainSelectorActivity(Intent.ACTION_MAIN, Intent.CATEGORY_APP_MUSIC);
        if (spotify != null) open(call, spotify, anyMusicApp);
        else open(call, anyMusicApp);
    }

    /** Opens the settings page where the user can let Gym Time see the song title. */
    @PluginMethod
    public void openNowPlayingSettings(PluginCall call) {
        open(call, new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS), new Intent(Settings.ACTION_SETTINGS));
    }

    // ---------------------------------------------------------------- touch

    /** kind: "light" for an ordinary tap, "success" for a finished set. */
    @PluginMethod
    public void haptic(PluginCall call) {
        boolean success = "success".equals(call.getString("kind", "light"));
        Activity activity = getActivity();
        activity.runOnUiThread(() -> {
            try {
                int effect = success && android.os.Build.VERSION.SDK_INT >= 30
                    ? android.view.HapticFeedbackConstants.CONFIRM
                    : android.view.HapticFeedbackConstants.VIRTUAL_KEY;
                activity.getWindow().getDecorView().performHapticFeedback(effect);
            } catch (Exception ignored) {
                // A phone without a vibration motor: nothing to feel.
            }
            call.resolve();
        });
    }

    // ---------------------------------------------------------------- backup

    /** Writes a text file or a picture and opens the share sheet (save to Drive, send it, ...). */
    @PluginMethod
    public void shareFile(PluginCall call) {
        String name = call.getString("name", "gym-time-backup.json");
        String text = call.getString("text", "");
        String base64 = call.getString("base64"); // set instead of text for a picture
        String mime = call.getString("mime", "application/json");
        String title = call.getString("title", "Save your Gym Time backup");
        try {
            File dir = new File(getContext().getCacheDir(), "backups");
            if (!dir.exists() && !dir.mkdirs()) throw new IllegalStateException("No room for the backup file");
            File file = new File(dir, new File(name).getName());
            try (FileOutputStream out = new FileOutputStream(file)) {
                out.write(base64 != null ? Base64.decode(base64, Base64.DEFAULT) : text.getBytes(StandardCharsets.UTF_8));
            }
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
            Intent send = new Intent(Intent.ACTION_SEND)
                .setType(mime)
                .putExtra(Intent.EXTRA_STREAM, uri)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            open(call, Intent.createChooser(send, title));
        } catch (Exception e) {
            call.reject("Could not create the file to share", e);
        }
    }

    // --------------------------------------------------------------- helpers

    /** Starts the first of these screens that the phone can show. */
    private void open(PluginCall call, Intent... candidates) {
        for (Intent intent : candidates) {
            try {
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(intent);
                call.resolve();
                return;
            } catch (Exception ignored) {
                // Try the next one.
            }
        }
        call.reject("Nothing on this phone can open that");
    }
}
