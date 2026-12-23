# Qwen3TTS (vendored)

Swift sources from [sammcj/mlx-swift-qwen3-tts](https://github.com/sammcj/mlx-swift-qwen3-tts)
at commit `1529e9f5beb5fb3a4decf284d97ab9e799772979`, licensed Apache-2.0 (see `LICENSE`).

Changes made for Cobra TTS (iPhone memory and fidelity):

- The model's random initial weights are no longer evaluated before the real weights are
  loaded (they cost over 1 GB of float32 memory and were replaced straight away).
- The speaker encoder and audio encoder, used only for voice cloning, are not loaded unless
  `Qwen3TTSPipelineConfiguration.loadCloningModules` is set.
- The text embedding table (151,936 x 2,048 bf16, 622 MB) is no longer loaded into memory:
  `Model/DiskEmbedding.swift` (new) reads only the rows each lookup needs from
  `model.safetensors`, byte for byte, so output is identical. `Qwen3Talker.text_embedding`
  became a method backed by it.
- New `Qwen3TTSPipeline.speakBounded`: generates the codes, then decodes them 12 frames at
  a time with `Vocoder/StreamingCodecDecoder.swift` (new), which carries every causal
  layer's history between steps (convolution tails, the previous frame of each transposed
  convolution, the transformer's sliding-window keys and values with absolute positions).
  The samples equal a one-pass decode up to float rounding, and decoder memory no longer
  grows with the length of the sentence. A progress callback lets the app record each
  step and stop a sentence when memory runs low. `CausalTransposeConv1d` and
  `DecoderBlockUpsample` now keep their kernel size and stride for this.
- `Qwen3Talker.generateCodes` no longer trims its KV cache to the last 192 positions,
  which dropped the speaker, the style instruction and the start of the text from the
  model's context in long sentences. It also takes an optional per-step callback.
- `speakBounded` catches MLX errors (MLX's default handler ends the app) and returns them
  in a `SpeakOutcome`; when the state-carrying decoder fails, the sentence is decoded in
  one pass instead. It also seeds the random generator the same way for every sentence
  and samples code 0 with the model's own generation_config values (top-k 50,
  repetition penalty 1.05) instead of the port's 80 / 1.15.
