# Third-party code

## Zamer

- Source: https://github.com/yelloduxx/zamer
- Author: yelloduxx
- License: Apache License 2.0 (full text in [third_party/zamer/LICENSE](third_party/zamer/LICENSE))

Tapeline's protocol code (`js/proto.js` and `js/laser.js`) is a JavaScript port of Zamer's Xiaomi
"standard auth" login and pairing, its session frame encryption, and its measurement report parsing,
by way of the Tapeline Android app's Kotlin port. The test vectors in `test/proto.test.mjs` come from
Zamer's tests. The code was changed: rewritten in JavaScript for Web Bluetooth and WebCrypto, with a
small AES-128 block cipher for AES-CCM, and reorganised.

## MediaPipe Tasks Vision

- Source: https://github.com/google-ai-edge/mediapipe (npm package `@mediapipe/tasks-vision` 1.4.0)
- Author: Google
- License: Apache License 2.0 (full text in [third_party/mediapipe/LICENSE](third_party/mediapipe/LICENSE))

`third_party/mediapipe/` holds the unchanged library bundle (source map comment removed) and its
WebAssembly files, used by the live camera's object recognition. `efficientdet_lite0.tflite` is Google's
EfficientDet-Lite0 object detection model (int8) from the MediaPipe models page, under Apache 2.0.
