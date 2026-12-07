package uk.cybertecpro.frameworkdistiller;

import android.util.Base64;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.k2fsa.sherpa.onnx.GeneratedAudio;
import com.k2fsa.sherpa.onnx.OfflineTts;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * The offline Kokoro voice, run natively by sherpa-onnx with 4 CPU threads (1.0.5). Before, the
 * voice ran inside the WebView on one thread and was about five times slower than speech. The
 * model ships in the app's assets (assets/kokoro-native), so nothing is downloaded; it is copied
 * out to the app's private storage the first time the voice loads. The web side
 * turns text into phonemes with eSpeak, so every word is spoken.
 */
@CapacitorPlugin(name = "NativeVoice")
public class NativeVoicePlugin extends Plugin {
    static final String DIR = "kokoro-native";
    static final String LEXICON = "lexicon-gb-en.txt";
    static final int THREADS = 4;

    /** One clip at a time, off the plugin thread: loading takes seconds, each clip less. */
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private OfflineTts tts;

    @PluginMethod
    public void init(PluginCall call) {
        worker.execute(() -> {
            try {
                long started = System.nanoTime();
                boolean wasLoaded = tts != null;
                loadModel();
                JSObject out = new JSObject();
                out.put("loadMs", wasLoaded ? 0 : (System.nanoTime() - started) / 1_000_000);
                out.put("sampleRate", tts.sampleRate());
                call.resolve(out);
            } catch (Throwable e) {
                call.reject("The offline voice could not load: " + e.getMessage());
            }
        });
    }

    /** phonemes: one string of Kokoro phonemes per piece. Returns a 16-bit WAV as base64. */
    @PluginMethod
    public void synthesize(PluginCall call) {
        JSArray pieces = call.getArray("phonemes");
        Integer sid = call.getInt("sid");
        if (pieces == null || pieces.length() == 0 || sid == null) {
            call.reject("There is no text or no voice to speak it with.");
            return;
        }
        int[][] codepoints;
        try {
            codepoints = new int[pieces.length()][];
            for (int i = 0; i < pieces.length(); i++) codepoints[i] = pieces.getString(i).codePoints().toArray();
        } catch (Exception e) {
            call.reject("The phonemes were not text.");
            return;
        }
        worker.execute(() -> {
            try {
                loadModel();
                long started = System.nanoTime();
                GeneratedAudio audio = tts.generateFromPhonemes(codepoints, sid, 1.0f);
                // Never pass silence off as speech.
                if (audio.getSamples().length == 0) throw new IllegalStateException("the voice made no sound");
                JSObject out = new JSObject();
                out.put("wav", Base64.encodeToString(wav(audio.getSamples(), audio.getSampleRate()), Base64.NO_WRAP));
                out.put("makeMs", (System.nanoTime() - started) / 1_000_000);
                out.put("seconds", audio.getSamples().length / (double) audio.getSampleRate());
                call.resolve(out);
            } catch (Throwable e) {
                call.reject("The offline voice could not make this clip: " + e.getMessage());
            }
        });
    }

    static final String[] FILES = {"model.onnx", "voices.bin", "tokens.txt", LEXICON};

    /**
     * The model, copied out of the APK once per install: sherpa-onnx's load from assets
     * crashed in testing, and its load from files is the one ReadAloud uses on the phone. Copied
     * into a new folder first and then swapped in, so a half-copied model is never used.
     */
    private File modelDir() throws Exception {
        File dir = new File(getContext().getNoBackupFilesDir(), DIR);
        // Changes with every install or update of the app, so a new model is always copied.
        String stamp = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0).lastUpdateTime + "\n";
        File ready = new File(dir, "READY");
        try {
            if (stamp.equals(new String(Files.readAllBytes(ready.toPath()), StandardCharsets.UTF_8))) return dir;
        } catch (IOException e) {
            // Not copied yet, or copied by another version.
        }
        File fresh = new File(getContext().getNoBackupFilesDir(), DIR + ".new");
        deleteTree(fresh);
        deleteTree(dir);
        if (!fresh.mkdirs()) throw new IOException("no folder for the voice");
        if (fresh.getUsableSpace() < 420L * 1024 * 1024) {
            throw new IOException("there is not enough free space: the offline voice needs about 360 MB once");
        }
        byte[] buf = new byte[1 << 20];
        for (String name : FILES) {
            try (InputStream in = getContext().getAssets().open(DIR + "/" + name);
                 OutputStream out = new FileOutputStream(new File(fresh, name))) {
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            }
        }
        Files.write(new File(fresh, "READY").toPath(), stamp.getBytes(StandardCharsets.UTF_8));
        if (!fresh.renameTo(dir)) throw new IOException("could not put the voice in place");
        return dir;
    }

    private static void deleteTree(File file) {
        File[] kids = file.listFiles();
        if (kids != null) for (File kid : kids) deleteTree(kid);
        file.delete();
    }

    /**
     * Worker thread only. A crash inside the native library ends the whole app, and Java cannot
     * catch it. So a marker is written before the native load and removed after it: if the marker
     * is still there for this install, the last load crashed, and the voice stays off. Listen then
     * uses the device voice instead of the app crashing on every start. Updating the app tries again.
     */
    private void loadModel() throws Exception {
        if (tts != null) return;
        String stamp = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0).lastUpdateTime + "\n";
        File marker = new File(getContext().getNoBackupFilesDir(), DIR + ".loading");
        try {
            if (stamp.equals(new String(Files.readAllBytes(marker.toPath()), StandardCharsets.UTF_8))) {
                throw new IllegalStateException("it stopped the app the last time it loaded on this phone, so it is turned off");
            }
        } catch (IOException e) {
            // No marker: the last load did not crash.
        }
        File dir = modelDir();
        // Idle ONNX worker threads sleep instead of spinning, which saves battery between clips.
        File policy = new File(getContext().getCacheDir(), "kokoro-cpu.conf");
        try (FileOutputStream out = new FileOutputStream(policy)) {
            out.write(("SessionConfig.session.intra_op.allow_spinning=0\n"
                + "SessionConfig.session.inter_op.allow_spinning=0\n").getBytes(StandardCharsets.UTF_8));
        }
        Files.write(marker.toPath(), stamp.getBytes(StandardCharsets.UTF_8));
        OfflineTts loaded = null;
        try {
            loaded = OfflineTts.kokoro(dir.getAbsolutePath(), LEXICON, THREADS, "cpu:" + policy.getAbsolutePath());
            // The first clip runs the model for the first time, so the marker goes only after it.
            GeneratedAudio probe = loaded.generateFromPhonemes(new int[][] {"ɹˈɛdi.".codePoints().toArray()}, 3, 1.0f);
            if (probe.getSamples().length == 0) throw new IllegalStateException("the voice made no sound");
            tts = loaded;
        } catch (Throwable e) {
            // A reported failure is not a crash: the next load may try again.
            if (loaded != null) loaded.release();
            throw e;
        } finally {
            marker.delete();
        }
    }

    /** 16-bit mono PCM WAV. */
    static byte[] wav(float[] samples, int rate) {
        ByteBuffer b = ByteBuffer.allocate(44 + samples.length * 2).order(ByteOrder.LITTLE_ENDIAN);
        b.put("RIFF".getBytes(StandardCharsets.US_ASCII)).putInt(36 + samples.length * 2);
        b.put("WAVEfmt ".getBytes(StandardCharsets.US_ASCII)).putInt(16);
        b.putShort((short) 1).putShort((short) 1).putInt(rate).putInt(rate * 2).putShort((short) 2).putShort((short) 16);
        b.put("data".getBytes(StandardCharsets.US_ASCII)).putInt(samples.length * 2);
        for (float s : samples) {
            float c = Math.max(-1f, Math.min(1f, s));
            b.putShort((short) (c < 0 ? c * 32768 : c * 32767));
        }
        return b.array();
    }

    @Override
    protected void handleOnDestroy() {
        worker.execute(() -> {
            if (tts != null) tts.release();
            tts = null;
        });
        worker.shutdown();
    }
}
