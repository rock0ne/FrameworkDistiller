package com.k2fsa.sherpa.onnx;

/**
 * Java side of sherpa-onnx's offline text-to-speech library (libsherpa-onnx-jni.so 1.13.8,
 * Apache-2.0). The library finds these classes, methods and fields by name, so the names and
 * types follow sherpa-onnx's own Kotlin API exactly. Only the Kokoro part is filled in.
 */
public final class OfflineTts {

    static {
        System.loadLibrary("sherpa-onnx-jni");
    }

    private long ptr;

    private OfflineTts(OfflineTtsConfig config) {
        ptr = newFromFile(config);
        if (ptr == 0) throw new IllegalStateException("sherpa-onnx could not load the Kokoro model.");
    }

    /**
     * Kokoro from a folder of files. (Loading straight from the APK's assets with newFromAsset
     * crashed the app in testing, so the model is copied out once and loaded from files, as
     * ReadAloud does on the phone.)
     *
     * @param dir the folder with model.onnx, voices.bin, tokens.txt and the lexicon
     * @param lexicon the lexicon file in that folder (sherpa-onnx needs one, even for phonemes)
     * @param provider "cpu", or "cpu:" and a settings file for the ONNX runtime
     */
    public static OfflineTts kokoro(String dir, String lexicon, int numThreads, String provider) {
        OfflineTtsKokoroModelConfig kokoro = new OfflineTtsKokoroModelConfig();
        kokoro.model = dir + "/model.onnx";
        kokoro.voices = dir + "/voices.bin";
        kokoro.tokens = dir + "/tokens.txt";
        kokoro.lexicon = dir + "/" + lexicon;
        OfflineTtsModelConfig model = new OfflineTtsModelConfig();
        model.kokoro = kokoro;
        model.numThreads = numThreads;
        model.provider = provider;
        OfflineTtsConfig config = new OfflineTtsConfig();
        config.model = model;
        return new OfflineTts(config);
    }

    public int sampleRate() {
        return getSampleRate(ptr);
    }

    /**
     * Speech from phonemes made by the caller, one array of Unicode code points per piece. Every
     * word is spoken: the lexicon route would skip words it does not list. The text stays empty,
     * as in sherpa-onnx's own engine app for this mode.
     */
    public GeneratedAudio generateFromPhonemes(int[][] phonemes, int sid, float speed) {
        GenerationConfig config = new GenerationConfig();
        config.sid = sid;
        config.speed = speed;
        config.phonemeCodepoints = phonemes;
        return generateWithConfigImpl(ptr, "", config, null);
    }

    public void release() {
        if (ptr != 0) delete(ptr);
        ptr = 0;
    }

    private native long newFromFile(OfflineTtsConfig config);

    private native void delete(long ptr);

    private native GeneratedAudio generateImpl(long ptr, String text, int sid, float speed);

    /** `callback` is a kotlin.jvm.functions.Function1 in sherpa-onnx; none is passed here. */
    private native GeneratedAudio generateWithConfigImpl(long ptr, String text, GenerationConfig config, Object callback);

    private native int getSampleRate(long ptr);

    private native int getNumSpeakers(long ptr);
}

// The configuration classes the library reads. Defaults follow sherpa-onnx's Kotlin API. Every
// String must be non-null, because the library reads each one.

final class OfflineTtsConfig {
    OfflineTtsModelConfig model = new OfflineTtsModelConfig();
    String ruleFsts = "";
    String ruleFars = "";
    int maxNumSentences = 1;
    float silenceScale = 0.2f;
}

final class OfflineTtsModelConfig {
    OfflineTtsVitsModelConfig vits = new OfflineTtsVitsModelConfig();
    OfflineTtsMatchaModelConfig matcha = new OfflineTtsMatchaModelConfig();
    OfflineTtsKokoroModelConfig kokoro = new OfflineTtsKokoroModelConfig();
    OfflineTtsZipVoiceModelConfig zipvoice = new OfflineTtsZipVoiceModelConfig();
    OfflineTtsKittenModelConfig kitten = new OfflineTtsKittenModelConfig();
    OfflineTtsPocketModelConfig pocket = new OfflineTtsPocketModelConfig();
    OfflineTtsSupertonicModelConfig supertonic = new OfflineTtsSupertonicModelConfig();
    int numThreads = 1;
    boolean debug = false;
    String provider = "cpu";
}

final class OfflineTtsVitsModelConfig {
    String model = "";
    String lexicon = "";
    String tokens = "";
    String dataDir = "";
    String dictDir = "";
    float noiseScale = 0.667f;
    float noiseScaleW = 0.8f;
    float lengthScale = 1.0f;
}

final class OfflineTtsMatchaModelConfig {
    String acousticModel = "";
    String vocoder = "";
    String lexicon = "";
    String tokens = "";
    String dataDir = "";
    String dictDir = "";
    float noiseScale = 1.0f;
    float lengthScale = 1.0f;
}

final class OfflineTtsKokoroModelConfig {
    String model = "";
    String voices = "";
    String tokens = "";
    String dataDir = "";
    String lexicon = "";
    String lang = "";
    String dictDir = "";
    float lengthScale = 1.0f;
}

final class OfflineTtsZipVoiceModelConfig {
    String tokens = "";
    String encoder = "";
    String decoder = "";
    String vocoder = "";
    String dataDir = "";
    String lexicon = "";
    float featScale = 0.1f;
    float tShift = 0.5f;
    float targetRms = 0.1f;
    float guidanceScale = 1.0f;
}

final class OfflineTtsKittenModelConfig {
    String model = "";
    String voices = "";
    String tokens = "";
    String dataDir = "";
    String lexicon = "";
    float lengthScale = 1.0f;
}

final class OfflineTtsPocketModelConfig {
    String decoder = "";
    String encoder = "";
    String lmFlow = "";
    String lmMain = "";
    String textConditioner = "";
    String tokenScoresJson = "";
    String vocabJson = "";
    int voiceEmbeddingCacheCapacity = 50;
}

final class OfflineTtsSupertonicModelConfig {
    String durationPredictor = "";
    String textEncoder = "";
    String ttsJson = "";
    String unicodeIndexer = "";
    String vectorEstimator = "";
    String vocoder = "";
    String voiceStyle = "";
}

/** One request's settings, read by name. Defaults as in sherpa-onnx. */
final class GenerationConfig {
    float silenceScale = 0.2f;
    float speed = 1.0f;
    int sid = 0;
    float[] referenceAudio = null;
    int referenceSampleRate = 0;
    String referenceText = null;
    int numSteps = 5;
    java.util.Map<String, String> extra = null;
    int[][] phonemeCodepoints = null;
    String[][] tokens = null;
}
