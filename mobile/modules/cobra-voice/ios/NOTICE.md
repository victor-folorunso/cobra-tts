# Third-party code in this module

| Folder | From | Licence |
|---|---|---|
| `Kokoro/Pipeline` | [kokoro-coreml](https://github.com/mattmireles/kokoro-coreml) at `a95785c`, `swift/Sources/KokoroPipeline`, unchanged except that two benchmark-only files are left out | Apache-2.0 |
| `Kokoro/G2P` | [MisakiSwift](https://github.com/mattmireles/MisakiSwift) at `3a27756` (English pronunciation, changed to run without MLX), `MToken.swift` from [MLXUtilsLibrary](https://github.com/mlalma/MLXUtilsLibrary) 0.0.6, `G2PModel.swift` from [FluidAudio](https://github.com/FluidInference/FluidAudio) 0.17.4 | Apache-2.0 |
| `Phonon/Phonon.swift` | [xn-ptts](https://github.com/gradium-ai/xn-ptts) 0.10.1, unchanged | MIT or Apache-2.0 |
| `Frameworks/PhononCore.xcframework` | the compiled core of the same release, downloaded by `CobraVoice.podspec` and not kept in this repository | MIT or Apache-2.0 |

The voice models are downloaded by the app:

- [Kokoro 82M](https://huggingface.co/hexgrad/Kokoro-82M) by hexgrad, as Core ML from [mattmireles/kokoro-coreml](https://huggingface.co/mattmireles/kokoro-coreml) (Apache-2.0).
- [Phonon 31M](https://huggingface.co/gradium/phonon-31m-en) by Gradium (Apache-2.0).
