#!/usr/bin/env bash
# Puts the native Kokoro voice (sherpa-onnx, Apache-2.0) into the Android app.
#
# The files come from the k2-fsa sherpa-onnx 1.13.8 Kokoro TTS engine APK:
#   sherpa-onnx-1.13.8-arm64-v8a-eng-tts-engine-kokoro-multi-lang-v1_0.apk
#   https://github.com/k2-fsa/sherpa-onnx/releases (tag v1.13.8, "tts-engines")
# They total about 380 MB, so they are not kept in git.
#
# Usage (Linux or WSL):  bash android/native-voice.sh /path/to/that.apk
set -euo pipefail
APK="${1:?give the path to the sherpa-onnx Kokoro engine APK}"
WANT=402c3628712668fb5eb8cc838add6a8f62caffd69ccc53af75384dde1e2142ec
GOT=$(sha256sum "$APK" | cut -d' ' -f1)
if [ "$GOT" != "$WANT" ]; then
  echo "SHA-256 mismatch: got $GOT, want $WANT" >&2
  exit 1
fi
HERE="$(cd "$(dirname "$(readlink -f "$0")")" && pwd)"
LIBS="$HERE/app/src/main/jniLibs/arm64-v8a"
MODEL="$HERE/app/src/main/assets/kokoro-native"
mkdir -p "$LIBS" "$MODEL"
unzip -o -j -q "$APK" lib/arm64-v8a/libsherpa-onnx-jni.so lib/arm64-v8a/libonnxruntime.so -d "$LIBS"
unzip -o -j -q "$APK" \
  assets/kokoro-multi-lang-v1_0/model.onnx \
  assets/kokoro-multi-lang-v1_0/voices.bin \
  assets/kokoro-multi-lang-v1_0/tokens.txt \
  assets/kokoro-multi-lang-v1_0/lexicon-gb-en.txt \
  assets/kokoro-multi-lang-v1_0/LICENSE \
  assets/kokoro-multi-lang-v1_0/README.md \
  -d "$MODEL"
ls -la "$LIBS" "$MODEL"
