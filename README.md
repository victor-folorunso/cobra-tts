# Cobra TTS

A free, open-source reader that speaks. Cobra reads your books, articles and notes aloud **on your phone** — no account, no internet once the voice is downloaded, no limits.

- **Cobra Neural voice**: [Qwen3-TTS](https://github.com/QwenLM/Qwen3-TTS) (Apache-2.0) running on-device through [MLX](https://github.com/ml-explore/mlx-swift), via [mlx-swift-qwen3-tts](https://github.com/sammcj/mlx-swift-qwen3-tts) (Apache-2.0).
- **App**: Expo / React Native (`mobile/`), with a native iOS module in `mobile/modules/cobra-voice`.

Status: early TestFlight builds, iPhone first.

## Develop

```sh
cd mobile
npm install
npx expo start
```

The neural voice needs a real iPhone build (it does not run in Expo Go, the simulator or the web preview).

## Licence

Apache-2.0. See [LICENSE](LICENSE).
