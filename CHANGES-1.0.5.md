# Framework Distiller 1.0.5: native offline voice on Android

Scope: the acceptance-testing point on 1.0.4 that read-aloud takes too long to prepare on the phone, compared with ReadAloud. Nothing else changed. Windows is unchanged apart from the version number.

Documents, digests, feeds and settings from 1.0.4 carry over.

## Why it was slow

On Android, the offline Kokoro voice ran inside the WebView. It used one CPU thread and the 8-bit model, because the phone's WebView has no WebGPU. That made speech at about 0.2 times real time: a 5-second sentence took about 25 seconds to prepare. ReadAloud runs the same Kokoro voice natively through sherpa-onnx, with 4 threads, at about 1.26 times real time on the S21+.

## What changed

| Change | Detail | Files |
|---|---|---|
| **Native voice on Android** | A new NativeVoice plugin runs Kokoro with sherpa-onnx 1.13.8 (Apache-2.0) and 4 CPU threads, as ReadAloud does. The model, `kokoro-multi-lang-v1_0`, ships in the APK. The first time the voice loads, it is copied to the app's private storage (about 360 MB, once per install), because sherpa-onnx's direct load from the APK crashed in testing. Idle threads sleep between clips, to save battery. | `android/app/src/main/java/uk/cybertecpro/frameworkdistiller/NativeVoicePlugin.java` (new), `android/app/src/main/java/com/k2fsa/sherpa/onnx/OfflineTts.java` and `GeneratedAudio.java` (new), `MainActivity.java` |
| **Every word is spoken** | The app turns text into Kokoro phonemes with eSpeak, exactly as kokoro-js does on Windows, and gives the phonemes to the native voice. Its own word list would skip words it does not know. UK voices get British phonemes and US voices American ones. Long parts are split into pieces the model accepts. | `src/lib/kokoro/phonemes.ts` (new), `src/lib/kokoro/nativeVoice.ts` (new), `package.json` (`phonemizer`) |
| **Same queue rules** | One clip at a time, in the order asked for, with the part you are waiting for first. Stopping Listen drops parts that have not started. Phonemes for the next part are worked out while the current clip is made. The 14 offline voices keep their names; each maps to its speaker in the native model. | `src/lib/kokoro/nativeVoice.ts`, `src/lib/kokoro/kokoroClient.ts` |
| **Crash guard** | A crash inside a native library closes the whole app, and the app cannot catch it. So the voice writes a marker before it loads and removes it after its first clip. If a load ever crashes, the next start finds the marker and keeps the native voice off for that install. Listen then uses the device voice and says so, instead of the app crashing on every start. Updating the app tries the native voice again. | `NativeVoicePlugin.java` |
| **APK size about the same** | The Android build no longer carries the WebView copy of the voice (444 MB before compression), so the native voice takes its place. The APK is 398 MB; 1.0.4's was 406 MB. On the phone, the voice also uses about 360 MB of storage after its first load, as noted above. | `vite.android.config.ts`, `android/app/build.gradle` |
| **Building from source** | The native voice files (about 380 MB) are not kept in git. `android/native-voice.sh` takes them from the sherpa-onnx 1.13.8 Kokoro engine APK, after checking its SHA-256. | `android/native-voice.sh` (new), `.gitignore` |

## Regression evidence

- `npm test` runs 78 tests, all passing. The 14 new tests are in `tests/review105.test.ts`. They cover:
  - a speaker number for every offline voice;
  - accents;
  - text normalisation;
  - the eSpeak fix-ups, plus real eSpeak for both accents;
  - splitting long phoneme runs;
  - queue order and stopping;
  - load once, and retry after a failed load;
  - warm-up;
  - the Android routing;
  - the build leaving out the web voice;
  - the crash guard.
- **Mutation check.** It was run on a scratch copy, never in the repository. Each of 21 new behaviours was broken in turn, and the tests failed every time.
- `tsc --noEmit` is clean.
- **On the Android emulator** (x86_64, which runs the arm64 voice libraries through translation):
  - eSpeak phonemes are made inside the app's WebView in 331 ms, including its first load;
  - the voice model is copied out and the native library loads;
  - ONNX Runtime then crashes under the emulator's translation, at the same point with 1 or 4 threads;
  - the crash guard works: the second start stayed up, the voice reported itself off, and Listen falls back to the device voice.

## Not verified

- **The native voice speaking on a real phone, and its speed.** The emulator cannot run it, as described above. The same sherpa-onnx and ONNX Runtime libraries, model and settings run in ReadAloud on the S21+ at about 1.26 times real time. Framework Distiller loads them from files, as ReadAloud does.
- **What happens if the native voice cannot run on your phone.** The app would close once, the first time the voice loads (about 3 seconds after opening, if voice warm-up is on). After that, Listen uses the device voice.
