# Kokoro offline voice files

The on-device read-aloud voice (Kokoro 82M, Apache-2.0) is bundled into the Windows and Android
builds from this folder. The files total about 444 MB, so they are not kept in git. The released
installers and APK already include them.

To build from source, put these files here:

| Path | Source |
|---|---|
| `model/config.json`, `model/tokenizer.json`, `model/tokenizer_config.json` | Hugging Face `onnx-community/Kokoro-82M-v1.0-ONNX` |
| `model/onnx/model.onnx` (fp32, graphics card) | same repository, `onnx/model.onnx` |
| `model/onnx/model_quantized.onnx` (q8, processor) | same repository, `onnx/model_quantized.onnx` |
| `voices/*.bin` (28 English voices) | same repository, `voices/` |
| `ort/ort-wasm-simd-threaded{,.jsep}.{mjs,wasm}` | `node_modules/onnxruntime-web/dist/` |

The worker in `src/lib/kokoro/kokoroWorker.ts` serves these local copies and blocks any other
network request, so read-aloud works offline.
