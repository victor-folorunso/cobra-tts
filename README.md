# Cobra TTS

A free, open-source reader that speaks. Cobra reads your books, PDFs, articles and notes aloud **on your phone** — no account, no internet once the voice is downloaded, no limits.

- **Voices**, running on-device with Core ML. Pick a model, then a voice from the United States or the United Kingdom:
  - [Kokoro 82M](https://huggingface.co/hexgrad/Kokoro-82M) (Apache-2.0), through [kokoro-coreml](https://github.com/mattmireles/kokoro-coreml) and [MisakiSwift](https://github.com/mattmireles/MisakiSwift) (Apache-2.0).
  - [Phonon 31M](https://github.com/gradium-ai/xn-ptts) by Gradium (code MIT or Apache-2.0, model Apache-2.0).
- **App**: Expo / React Native (`mobile/`), with a native iOS module in `mobile/modules/cobra-voice` ([credits](mobile/modules/cobra-voice/ios/NOTICE.md)).

Status: iPhone version 1.0 is in final testing. Android is being built.

## Develop

```sh
cd mobile
npm install
npx expo start
```

The voices need a real iPhone build with iOS 18 or later (they do not run in Expo Go, the simulator or the web preview).

## Licence

Apache-2.0. See [LICENSE](LICENSE).
