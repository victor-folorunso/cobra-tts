import Foundation
import MLX
import MLXNN
import MLXRandom

/// A chunk of generated audio for streaming playback.
public struct AudioChunk: Sendable {
    /// Audio samples (Float, 24kHz)
    public let samples: [Float]
    /// Range of tokens in this chunk
    public let tokenRange: Range<Int>
    /// Whether this is the final chunk
    public let isFinal: Bool

    public init(samples: [Float], tokenRange: Range<Int>, isFinal: Bool) {
        self.samples = samples
        self.tokenRange = tokenRange
        self.isFinal = isFinal
    }
}

/// Configuration for the Qwen3 TTS pipeline.
public struct Qwen3TTSPipelineConfiguration: Sendable {
    /// Whether to apply mixed quantization at runtime (for non-pre-quantized models).
    /// Pre-quantized models (those with `quantization` in config.json) ignore this.
    public var applyRuntimeQuantization: Bool

    /// Default generation temperature (0.0-1.0). Higher = more varied.
    public var defaultTemperature: Float

    /// Maximum tokens per generation chunk (~12 tokens = 1 second at 12Hz).
    public var defaultMaxTokens: Int

    /// Default chunk size for streaming (frames per yield).
    public var defaultStreamingChunkSize: Int

    /// Number of samples to crossfade between text chunks (default 480 = 20ms at 24kHz).
    public var crossfadeSamples: Int

    /// Cobra: load the speaker/audio encoders used only for voice cloning (off on iPhone).
    public var loadCloningModules: Bool = false

    public init(
        applyRuntimeQuantization: Bool = true,
        defaultTemperature: Float = 0.85,
        defaultMaxTokens: Int = 2400,
        defaultStreamingChunkSize: Int = 12,
        crossfadeSamples: Int = 480
    ) {
        self.applyRuntimeQuantization = applyRuntimeQuantization
        self.defaultTemperature = defaultTemperature
        self.defaultMaxTokens = defaultMaxTokens
        self.defaultStreamingChunkSize = defaultStreamingChunkSize
        self.crossfadeSamples = crossfadeSamples
    }

    public static let `default` = Qwen3TTSPipelineConfiguration()
}

/// High-level pipeline for Qwen3 text-to-speech generation.
///
/// Usage:
/// ```swift
/// let pipeline = try Qwen3TTSPipeline(modelPath: modelURL)
/// let samples = pipeline.generate(text: "Hello world", speaker: "Aiden")
/// ```
public final class Qwen3TTSPipeline: @unchecked Sendable {
    /// Audio sample rate in Hz.
    public static let sampleRate: Int = 24000

    private let model: Qwen3Talker
    private let tokenizer: Qwen3Tokenizer
    private let decoder: AudioDecoder
    private let speakerEncoder: SpeakerEncoder?
    private let audioEncoder: Qwen3TTSAudioEncoder?
    private let config: Qwen3TTSConfig
    private let device: Device
    private let pipelineConfig: Qwen3TTSPipelineConfiguration

    /// Available built-in speaker names (from the model's spk_id map).
    public var availableSpeakers: [String] {
        config.spk_id.keys.sorted()
    }

    /// Whether voice cloning via speaker embeddings is supported.
    public var supportsVoiceCloning: Bool {
        speakerEncoder?.isWeightsLoaded ?? false
    }

    /// Whether ICL (in-context learning) audio encoding is available.
    public var supportsICL: Bool {
        audioEncoder != nil
    }

    /// The raw model type from config (nil for base, "voice_design", "custom_voice").
    public var modelType: String? {
        config.tts_model_type
    }

    /// Whether this model supports VoiceDesign (generating voices from text descriptions).
    public var supportsVoiceDesign: Bool {
        config.tts_model_type == "voice_design"
    }

    /// Whether this model supports CustomVoice (named speakers with instruct/style control).
    public var supportsCustomVoice: Bool {
        config.tts_model_type == "custom_voice"
    }

    /// Load a Qwen3 TTS model from a local directory.
    ///
    /// The directory must contain:
    /// - `config.json` — model configuration
    /// - `model.safetensors` — model weights
    /// - `tokenizer.json` — BPE tokenizer
    /// - `speech_tokenizer/` — vocoder subdirectory with its own config.json and model.safetensors
    ///
    /// - Parameters:
    ///   - modelPath: Path to the model directory
    ///   - configuration: Pipeline configuration options
    /// - Throws: If any required file is missing or loading fails
    public init(modelPath: URL, configuration: Qwen3TTSPipelineConfiguration = .default) throws {
        self.pipelineConfig = configuration

        let device = DeviceSelector.resolveDevice()
        self.device = device

        // Load in the resolved device context
        let result: (Qwen3Talker, Qwen3Tokenizer, AudioDecoder, SpeakerEncoder?, Qwen3TTSAudioEncoder?, Qwen3TTSConfig) = try Device.withDefaultDevice(device) {
            // Parse config
            let configURL = modelPath.appendingPathComponent("config.json")
            guard FileManager.default.fileExists(atPath: configURL.path) else {
                throw Qwen3TTSError.fileNotFound("config.json")
            }
            let configData = try Data(contentsOf: configURL)
            let modelConfig = try JSONDecoder().decode(Qwen3TTSConfig.self, from: configData)

            // Load tokenizer
            let tokenizer = Qwen3Tokenizer(modelPath: modelPath)

            // Load model weights (always on CPU first)
            let weightsURL = modelPath.appendingPathComponent("model.safetensors")
            guard FileManager.default.fileExists(atPath: weightsURL.path) else {
                throw Qwen3TTSError.fileNotFound("model.safetensors")
            }
            var weights = try MLX.loadArrays(url: weightsURL, stream: .cpu)

            let model = Qwen3Talker(config: modelConfig)

            // Cobra: keep the 622 MB text embedding table on disk; never load it into memory.
            let textEmbeddingKey = "talker.model.text_embedding.weight"
            model.textEmbeddingTable = try DiskEmbedding(url: weightsURL, key: textEmbeddingKey)
            weights.removeValue(forKey: textEmbeddingKey)

            // Cobra (iPhone): the random initial weights are never evaluated. They stay
            // lazy until eval and load() replaces them, so they never take memory.
            // (Upstream evaluated them first: over 1 GB of float32 on a 4 GB phone.)
            model.load(weights: weights)
            DeviceSelector.synchronizeIfNeeded(device: device)
            Memory.clearCache()

            // Load speaker encoder if weights are present
            var speakerEncoder: SpeakerEncoder? = nil
            // Cobra: named speakers don't use the speaker encoder (voice cloning only).
            let hasSpeakerEncoderWeights = configuration.loadCloningModules && weights.keys.contains { $0.hasPrefix("speaker_encoder.") }
            if hasSpeakerEncoderWeights {
                let spkEncoder = SpeakerEncoder()

                spkEncoder.load(weights: weights)
                DeviceSelector.synchronizeIfNeeded(device: device)
                Memory.clearCache()

                if spkEncoder.isWeightsLoaded {
                    speakerEncoder = spkEncoder
                }
            }

            // Materialize all weights in GPU memory before freeing source
            eval(model.parameters())
            if let spkEnc = speakerEncoder {
                eval(spkEnc.parameters())
            }
            DeviceSelector.synchronizeIfNeeded(device: device)

            // Free original weights
            weights = [:]
            Memory.clearCache()

            // Apply runtime quantization if needed
            if modelConfig.quantization == nil && configuration.applyRuntimeQuantization {
                Qwen3TTSPipeline.applyMixedQuantization(to: model)
                DeviceSelector.synchronizeIfNeeded(device: device)
                Memory.clearCache()
            }

            // Load speech tokenizer (vocoder)
            let speechTokenizerURL = modelPath.appendingPathComponent("speech_tokenizer")
            let speechConfigCandidates = [
                speechTokenizerURL.appendingPathComponent("config.json"),
                speechTokenizerURL.appendingPathComponent("configuration.json"),
                speechTokenizerURL.appendingPathComponent("speech_tokenizer_config.json")
            ]
            guard let speechConfigURL = speechConfigCandidates.first(where: { FileManager.default.fileExists(atPath: $0.path) }) else {
                throw Qwen3TTSError.fileNotFound("speech_tokenizer/config.json")
            }
            let audioConfigData = try Data(contentsOf: speechConfigURL)
            let audioConfig = try JSONDecoder().decode(AudioDecoderConfig.self, from: audioConfigData)

            let speechWeightsURL = speechTokenizerURL.appendingPathComponent("model.safetensors")
            let decoder = AudioDecoder(config: audioConfig)
            let mlxLoaded = decoder.loadMLXDecoder(configURL: speechConfigURL, weightsURL: speechWeightsURL)
            guard mlxLoaded else {
                throw Qwen3TTSError.decoderLoadFailed
            }

            // Load audio encoder for ICL (optional)
            // Cobra: the audio encoder is for voice cloning only and re-reads the vocoder file.
            var audioEncoder: Qwen3TTSAudioEncoder? = nil
            if configuration.loadCloningModules { do {
                let encoder = Qwen3TTSAudioEncoder()
                try encoder.loadWeights(from: speechWeightsURL, configURL: speechConfigURL)
                audioEncoder = encoder
            } catch {
                // ICL mode unavailable
            } }

            DeviceSelector.synchronizeIfNeeded(device: device)
            Memory.clearCache()

            return (model, tokenizer, decoder, speakerEncoder, audioEncoder, modelConfig)
        }

        self.model = result.0
        self.tokenizer = result.1
        self.decoder = result.2
        self.speakerEncoder = result.3
        self.audioEncoder = result.4
        self.config = result.5
    }

    // MARK: - Simple Generation

    /// Generate speech from text using a built-in speaker name.
    ///
    /// - Parameters:
    ///   - text: Text to synthesize
    ///   - speaker: Speaker name (e.g., "Aiden", "Serena"). Case-insensitive.
    ///   - temperature: Generation temperature (default from configuration)
    ///   - maxTokens: Maximum tokens to generate (default from configuration)
    /// - Returns: Audio samples at 24kHz
    public func generate(
        text: String,
        speaker: String,
        temperature: Float? = nil,
        maxTokens: Int? = nil
    ) -> [Float] {
        let temp = temperature ?? pipelineConfig.defaultTemperature
        let tokens = maxTokens ?? pipelineConfig.defaultMaxTokens

        return Device.withDefaultDevice(device) {
            defer {
                model.clearGenerationCache()
                decoder.clearCompiledCache()
                DeviceSelector.synchronizeIfNeeded(device: device)
                Memory.clearCache()
            }
            return model.generate(
                prompt: speaker,
                text: text,
                tokenizer: tokenizer,
                decoder: decoder,
                temperature: temp,
                maxTokens: tokens
            )
        }
    }

    /// Generate speech from text using a speaker embedding (voice cloning).
    ///
    /// - Parameters:
    ///   - text: Text to synthesize
    ///   - speakerEmbedding: 1024-dimensional speaker embedding
    ///   - temperature: Generation temperature (default from configuration)
    ///   - maxTokens: Maximum tokens to generate (default from configuration)
    /// - Returns: Audio samples at 24kHz
    public func generate(
        text: String,
        speakerEmbedding: [Float],
        temperature: Float? = nil,
        maxTokens: Int? = nil
    ) -> [Float] {
        let temp = temperature ?? pipelineConfig.defaultTemperature
        let tokens = maxTokens ?? pipelineConfig.defaultMaxTokens

        return Device.withDefaultDevice(device) {
            defer {
                model.clearGenerationCache()
                decoder.clearCompiledCache()
                DeviceSelector.synchronizeIfNeeded(device: device)
                Memory.clearCache()
            }
            let embed = MLXArray(speakerEmbedding)
            return model.generate(
                prompt: "",
                text: text,
                speakerEmbedding: embed,
                tokenizer: tokenizer,
                decoder: decoder,
                temperature: temp,
                maxTokens: tokens
            )
        }
    }

    // MARK: - Bounded-memory generation (Cobra)

    /// Frames decoded per step by the state-carrying decoder (0.96 s of audio).
    static let streamingDecodeFrames = 12

    /// Cobra's switch back to the older windowed decode, if the state-carrying
    /// decoder ever misbehaves on a phone.
    static let useStateCarryingDecoder = true

    /// What `speakBounded` reports while it works. Return false to stop the sentence.
    public enum SpeakProgress {
        case generating(frame: Int)
        case decoding(frame: Int, of: Int)
    }

    /// What one `speakBounded` call produced, including any MLX error it caught.
    public struct SpeakOutcome {
        public var samples: [Float] = []
        public var frames = 0
        /// `onProgress` asked to stop (low memory).
        public var stopped = false
        /// Generation ran into `maxTokens` without the model ending the sentence.
        public var hitLimit = false
        /// The state-carrying decoder failed with this MLX message (the one-pass decode was used instead).
        public var decoderError: String?
        public var usedFallback = false
        /// The sentence failed with this MLX message (no audio).
        public var error: String?
    }

    /// Code-0 sampling, as in the model's own generation_config (top-k 50, repetition
    /// penalty 1.05). The upstream Swift port's stronger 80 / 1.15 pushes the voice to
    /// vary and dramatise.
    static let code0TopK = 50
    static let code0RepetitionPenalty: Float = 1.05

    /// Every sentence starts from the same random state, so the one voice sounds the same
    /// from paragraph to paragraph instead of drifting with each new random draw.
    static let sentenceSeed: UInt64 = 20_261_219

    /// Speaks `text` with a named speaker (and optional style instruct). The codes are
    /// decoded a few frames at a time by a decoder that carries its state forward, so
    /// memory stays flat however long the sentence runs and the sound equals a
    /// one-pass decode. `onProgress` is called before every generated frame and every
    /// decode step; returning false stops the sentence (`stopped` is then true).
    /// MLX errors are caught (instead of MLX's default, ending the app) and reported
    /// in the outcome; a decoder error falls back to the one-pass decode.
    /// `onCPU` runs the sentence on the CPU: iOS refuses GPU work from apps in the background.
    public func speakBounded(
        text: String,
        speaker: String,
        instruct: String?,
        maxTokens: Int,
        temperature: Float? = nil,
        onCPU: Bool = false,
        onProgress: ((SpeakProgress) -> Bool)? = nil
    ) -> SpeakOutcome {
        let temp = temperature ?? pipelineConfig.defaultTemperature
        let runOn: Device = onCPU ? .cpu : device
        return Device.withDefaultDevice(runOn) {
            defer {
                model.clearGenerationCache()
                decoder.clearCompiledCache()
                DeviceSelector.synchronizeIfNeeded(device: runOn)
                Memory.clearCache()
            }
            var out = SpeakOutcome()
            MLXRandom.seed(Self.sentenceSeed)
            var stopped = false
            let codes: [[Int32]]
            do {
                codes = try withError { _ in
                    model.generateCodes(
                        prompt: speaker,
                        text: text,
                        instruct: instruct,
                        tokenizer: tokenizer,
                        temperature: temp,
                        code0TopK: Self.code0TopK,
                        code0RepetitionPenalty: Self.code0RepetitionPenalty,
                        maxTokens: maxTokens,
                        onStep: { step in
                            if onProgress?(.generating(frame: step)) == false { stopped = true }
                            return !stopped
                        }
                    )
                }
            } catch {
                out.error = "generating: \(Self.message(error))"
                return out
            }
            out.frames = codes.count
            out.hitLimit = !stopped && codes.count >= maxTokens
            // The talker's KV cache is no longer needed: free it before decoding.
            model.clearGenerationCache()
            Memory.clearCache()
            if stopped { out.stopped = true; return out }
            guard !codes.isEmpty else { return out }

            let numCodeGroups = config.code_predictor_config.num_code_groups
            func oneShot() -> Bool {
                do {
                    out.samples = try withError { _ in
                        decodeChunkAudio(codes: codes, referenceCodes: nil, numCodeGroups: numCodeGroups)
                    }
                    return true
                } catch {
                    out.error = "decoding: \(Self.message(error))"
                    return false
                }
            }
            guard Self.useStateCarryingDecoder, let streaming = decoder.makeStreamingDecoder() else {
                if oneShot() { out.samples = out.samples.map { $0.isFinite ? max(-1, min(1, $0)) : 0 } }
                return out
            }

            var samples: [Float] = []
            samples.reserveCapacity(codes.count * Self.samplesPerFrame)
            do {
                try withError { box in
                    var start = 0
                    while start < codes.count {
                        if onProgress?(.decoding(frame: start, of: codes.count)) == false {
                            stopped = true
                            return
                        }
                        let end = min(start + Self.streamingDecodeFrames, codes.count)
                        try autoreleasepool {
                            let window = codes[start..<end]
                            let flat: [Int32] = window.flatMap { $0 }
                            let codesArray = MLXArray(flat)
                                .reshaped([1, window.count, numCodeGroups])
                                .transposed(0, 2, 1)
                            let audio = streaming.decode(codesArray).reshaped([-1])
                            // never read an array whose evaluation failed
                            try box.check()
                            samples.append(contentsOf: audio.asArray(Float.self))
                        }
                        Memory.clearCache()
                        start = end
                    }
                }
            } catch {
                out.decoderError = "frame \(samples.count / Self.samplesPerFrame) of \(codes.count): \(Self.message(error))"
                samples = []
                Memory.clearCache()
                out.usedFallback = true
                guard oneShot() else { return out }
                samples = out.samples
            }
            if stopped { out.stopped = true; out.samples = []; return out }
            out.samples = samples.map { $0.isFinite ? max(-1, min(1, $0)) : 0 }
            return out
        }
    }

    static func message(_ error: Error) -> String {
        if case MLXError.caught(let message) = error { return message }
        return error.localizedDescription
    }

    // MARK: - Streaming Generation

    /// Stream audio chunks for low-latency playback.
    ///
    /// Uses buffer-and-batch approach: accumulates codes until a decode chunk is ready,
    /// then decodes and yields audio samples.
    ///
    /// - Parameters:
    ///   - text: Text to synthesize
    ///   - speaker: Speaker name (case-insensitive)
    ///   - speakerEmbedding: Optional speaker embedding for voice cloning (overrides speaker name)
    ///   - temperature: Generation temperature
    ///   - maxTokens: Maximum tokens to generate
    ///   - chunkSize: Frames per streaming yield
    /// - Returns: AsyncThrowingStream of AudioChunk
    public func generateStream(
        text: String,
        speaker: String = "",
        speakerEmbedding: [Float]? = nil,
        temperature: Float? = nil,
        maxTokens: Int? = nil,
        chunkSize: Int? = nil
    ) -> AsyncThrowingStream<AudioChunk, Error> {
        _generateStreamImpl(
            text: text,
            speaker: speaker,
            instruct: nil,
            speakerEmbedding: speakerEmbedding,
            temperature: temperature,
            maxTokens: maxTokens,
            chunkSize: chunkSize
        )
    }

    // MARK: - VoiceDesign Generation

    /// Generate speech using a voice description (VoiceDesign model only).
    ///
    /// The model generates a voice matching the text description, without requiring a speaker ID.
    /// Requires a model with `tts_model_type == "voice_design"`.
    ///
    /// - Parameters:
    ///   - text: Text to synthesize
    ///   - voiceDescription: Natural language description of the desired voice (e.g., "deep male voice with British accent")
    ///   - temperature: Generation temperature
    ///   - maxTokens: Maximum tokens to generate
    /// - Returns: Audio samples at 24kHz
    public func generateVoiceDesign(
        text: String,
        voiceDescription: String,
        temperature: Float? = nil,
        maxTokens: Int? = nil
    ) -> [Float] {
        let temp = temperature ?? pipelineConfig.defaultTemperature
        let tokens = maxTokens ?? pipelineConfig.defaultMaxTokens

        return Device.withDefaultDevice(device) {
            defer {
                model.clearGenerationCache()
                decoder.clearCompiledCache()
                DeviceSelector.synchronizeIfNeeded(device: device)
                Memory.clearCache()
            }
            return model.generate(
                prompt: "",
                text: text,
                instruct: voiceDescription,
                tokenizer: tokenizer,
                decoder: decoder,
                temperature: temp,
                maxTokens: tokens
            )
        }
    }

    /// Stream audio using a voice description (VoiceDesign model only).
    ///
    /// - Parameters:
    ///   - text: Text to synthesize
    ///   - voiceDescription: Natural language description of the desired voice
    ///   - temperature: Generation temperature
    ///   - maxTokens: Maximum tokens to generate
    ///   - chunkSize: Frames per streaming yield
    /// - Returns: AsyncThrowingStream of AudioChunk
    public func generateStreamVoiceDesign(
        text: String,
        voiceDescription: String,
        temperature: Float? = nil,
        maxTokens: Int? = nil,
        chunkSize: Int? = nil
    ) -> AsyncThrowingStream<AudioChunk, Error> {
        _generateStreamImpl(
            text: text,
            speaker: "",
            instruct: voiceDescription,
            speakerEmbedding: nil,
            temperature: temperature,
            maxTokens: maxTokens,
            chunkSize: chunkSize
        )
    }

    // MARK: - CustomVoice Generation

    /// Generate speech with a named speaker and style/emotion instruct (CustomVoice model only).
    ///
    /// Combines a built-in speaker identity with an instruct prompt for style control.
    /// Requires a model with `tts_model_type == "custom_voice"`.
    ///
    /// - Parameters:
    ///   - text: Text to synthesize
    ///   - speaker: Speaker name (e.g., "Vivian")
    ///   - instruct: Style/emotion instruction (e.g., "Say it angrily")
    ///   - temperature: Generation temperature
    ///   - maxTokens: Maximum tokens to generate
    /// - Returns: Audio samples at 24kHz
    public func generateCustomVoice(
        text: String,
        speaker: String,
        instruct: String,
        temperature: Float? = nil,
        maxTokens: Int? = nil
    ) -> [Float] {
        let temp = temperature ?? pipelineConfig.defaultTemperature
        let tokens = maxTokens ?? pipelineConfig.defaultMaxTokens

        return Device.withDefaultDevice(device) {
            defer {
                model.clearGenerationCache()
                decoder.clearCompiledCache()
                DeviceSelector.synchronizeIfNeeded(device: device)
                Memory.clearCache()
            }
            return model.generate(
                prompt: speaker,
                text: text,
                instruct: instruct,
                tokenizer: tokenizer,
                decoder: decoder,
                temperature: temp,
                maxTokens: tokens
            )
        }
    }

    /// Stream audio with a named speaker and style/emotion instruct (CustomVoice model only).
    ///
    /// - Parameters:
    ///   - text: Text to synthesize
    ///   - speaker: Speaker name
    ///   - instruct: Style/emotion instruction
    ///   - temperature: Generation temperature
    ///   - maxTokens: Maximum tokens to generate
    ///   - chunkSize: Frames per streaming yield
    /// - Returns: AsyncThrowingStream of AudioChunk
    public func generateStreamCustomVoice(
        text: String,
        speaker: String,
        instruct: String,
        temperature: Float? = nil,
        maxTokens: Int? = nil,
        chunkSize: Int? = nil
    ) -> AsyncThrowingStream<AudioChunk, Error> {
        _generateStreamImpl(
            text: text,
            speaker: speaker,
            instruct: instruct,
            speakerEmbedding: nil,
            temperature: temperature,
            maxTokens: maxTokens,
            chunkSize: chunkSize
        )
    }

    // MARK: - Streaming Implementation

    private func _generateStreamImpl(
        text: String,
        speaker: String,
        instruct: String?,
        speakerEmbedding: [Float]?,
        temperature: Float?,
        maxTokens: Int?,
        chunkSize: Int?
    ) -> AsyncThrowingStream<AudioChunk, Error> {
        let temp = temperature ?? pipelineConfig.defaultTemperature
        let tokens = maxTokens ?? pipelineConfig.defaultMaxTokens
        let chunk = chunkSize ?? pipelineConfig.defaultStreamingChunkSize
        let numCodeGroups = config.code_predictor_config.num_code_groups

        let capturedModel = model
        let capturedTokenizer = tokenizer
        let capturedDecoder = decoder
        let capturedDevice = device

        return AsyncThrowingStream { continuation in
            Task {
                do {
                    let speakerEmbed = speakerEmbedding.map { MLXArray($0) }
                    let codeStream = Device.withDefaultDevice(capturedDevice) {
                        capturedModel.generateStream(
                            prompt: speaker,
                            text: text,
                            instruct: instruct,
                            speakerEmbedding: speakerEmbed,
                            tokenizer: capturedTokenizer,
                            temperature: temp,
                            maxTokens: tokens,
                            chunkSize: chunk
                        )
                    }

                    let DECODE_CHUNK_SIZE = 18
                    let LEFT_CONTEXT_SIZE = 8
                    let SAMPLES_PER_FRAME = 1920

                    var codeBuffer: [[Int32]] = []
                    var leftContext: [[Int32]] = []
                    var isFirstDecode = true
                    var totalCodesProcessed = 0

                    func decodeBatch(codes: [[Int32]], isFinal: Bool) -> [Float] {
                        guard !codes.isEmpty else { return [] }

                        var decodeInput: [[Int32]]
                        if isFirstDecode {
                            decodeInput = codes
                            isFirstDecode = false
                        } else {
                            decodeInput = leftContext + codes
                        }

                        let allSamples = Device.withDefaultDevice(capturedDevice) { () -> [Float] in
                            defer {
                                DeviceSelector.synchronizeIfNeeded(device: capturedDevice)
                                Memory.clearCache()
                            }
                            let flatCodes: [Int32] = decodeInput.flatMap { $0 }
                            let codesArray = MLXArray(flatCodes).reshaped([1, decodeInput.count, numCodeGroups])
                            let audio = capturedDecoder.mlxDecode(codes: codesArray)
                            let flatAudio = audio.reshaped([-1])
                            eval(flatAudio)
                            return flatAudio.asArray(Float.self)
                        }

                        let contextSamplesToDrop = leftContext.count * SAMPLES_PER_FRAME
                        var newSamples: [Float]
                        if contextSamplesToDrop > 0 && allSamples.count > contextSamplesToDrop {
                            newSamples = Array(allSamples.dropFirst(contextSamplesToDrop))
                        } else {
                            newSamples = allSamples
                        }

                        leftContext = Array(codes.suffix(LEFT_CONTEXT_SIZE))
                        return newSamples
                    }

                    func cleanSamples(_ samples: [Float]) -> [Float] {
                        samples.map { val -> Float in
                            if val.isNaN || val.isInfinite { return 0.0 }
                            return max(-1.0, min(1.0, val))
                        }
                    }

                    for try await codes in codeStream {
                        if Task.isCancelled { break }
                        guard !codes.isEmpty else { continue }

                        let validCodes = codes.filter { frame in
                            guard let firstCode = frame.first else { return false }
                            return firstCode >= 0 && firstCode < 2048
                        }
                        guard !validCodes.isEmpty else { continue }

                        codeBuffer.append(contentsOf: validCodes)

                        while codeBuffer.count >= DECODE_CHUNK_SIZE {
                            let batchChunk = Array(codeBuffer.prefix(DECODE_CHUNK_SIZE))
                            codeBuffer = Array(codeBuffer.dropFirst(DECODE_CHUNK_SIZE))

                            let samples = decodeBatch(codes: batchChunk, isFinal: false)
                            totalCodesProcessed += batchChunk.count

                            guard !samples.isEmpty else { continue }
                            let tokenRange = (totalCodesProcessed - batchChunk.count)..<totalCodesProcessed
                            continuation.yield(AudioChunk(samples: cleanSamples(samples), tokenRange: tokenRange, isFinal: false))
                        }
                    }

                    // Flush remaining codes
                    if !codeBuffer.isEmpty {
                        let samples = decodeBatch(codes: codeBuffer, isFinal: true)
                        totalCodesProcessed += codeBuffer.count
                        if !samples.isEmpty {
                            let tokenRange = (totalCodesProcessed - codeBuffer.count)..<totalCodesProcessed
                            continuation.yield(AudioChunk(samples: cleanSamples(samples), tokenRange: tokenRange, isFinal: true))
                        }
                    }

                    continuation.yield(AudioChunk(samples: [], tokenRange: totalCodesProcessed..<totalCodesProcessed, isFinal: true))

                    capturedModel.clearGenerationCache()
                    capturedDecoder.clearCompiledCache()
                    DeviceSelector.synchronizeIfNeeded(device: Device.defaultDevice())
                    Memory.clearCache()

                    continuation.finish()
                } catch {
                    capturedModel.clearGenerationCache()
                    capturedDecoder.clearCompiledCache()
                    DeviceSelector.synchronizeIfNeeded(device: Device.defaultDevice())
                    Memory.clearCache()
                    continuation.finish(throwing: error)
                }
            }
        }
    }

    // MARK: - File Output (Memory-Efficient)

    /// Reference audio codes are only usable for ICL when rectangular (every
    /// codebook row the same length). A jagged array would trap when indexed or
    /// summed, so it is rejected here with a warning and treated as "no reference".
    static func validatedReferenceCodes(_ codes: [[Int32]]?) -> [[Int32]]? {
        guard let codes, !codes.isEmpty else { return nil }
        guard Qwen3Talker.referenceCodesAreRectangular(codes) else {
            FileHandle.standardError.write(Data(
                "[Qwen3TTS] Ignoring referenceAudioCodes: codebook rows have unequal lengths; all rows must have the same number of frames.\n".utf8
            ))
            return nil
        }
        return codes
    }

    /// Minimum words per chunk when in-context-learning (ICL) voice cloning is
    /// active. In ICL mode the entire text sits in the prefill and the generation
    /// loop has no per-step text-consumption signal, so the model relies purely on
    /// conditioning to decide when to stop. Short ICL chunks fail to emit EOS
    /// reliably and over-generate (rambling/repetition); long chunks stop cleanly.
    /// Raising the effective chunk size floor for ICL keeps each chunk long enough
    /// to terminate normally. Plain (non-ICL) generation has the text-consumption
    /// guide and is unaffected.
    static let iclMinChunkWords = 60

    /// Frames per vocoder decode window, matching upstream `chunked_decode`.
    static let decodeChunkFrames = 300

    /// Frames decoded before each window and then dropped, so a window starts in the
    /// state the vocoder would have reached decoding straight through. Upstream value.
    static let decodeLeftContextFrames = 25

    /// Output samples per codec frame (24 kHz at 12.5 Hz).
    static let samplesPerFrame = 1920

    /// Plans decode windows over `totalFrames` frames: each window's frame range and
    /// how many of its leading frames are context whose samples get dropped.
    static func decodeWindows(
        totalFrames: Int,
        chunkFrames: Int = decodeChunkFrames,
        leftContextFrames: Int = decodeLeftContextFrames
    ) -> [(range: Range<Int>, contextFrames: Int)] {
        var windows: [(range: Range<Int>, contextFrames: Int)] = []
        var start = 0
        while start < totalFrames {
            let end = min(start + max(1, chunkFrames), totalFrames)
            let context = min(leftContextFrames, start)
            windows.append((start - context..<end, context))
            start = end
        }
        return windows
    }

    /// Decodes one text chunk's codes to samples. With reference codes, the reference
    /// is decoded first as vocoder context and its samples dropped (upstream's ICL
    /// decode), so every chunk opens from the reference's acoustic state rather than
    /// from a cold or truncated decoder context.
    func decodeChunkAudio(codes: [[Int32]], referenceCodes: [[Int32]]?, numCodeGroups: Int) -> [Float] {
        var frames: [[Int32]] = []
        if let ref = referenceCodes, let refTime = ref.first?.count {
            frames.reserveCapacity(refTime + codes.count)
            for t in 0..<refTime {
                var frame = [Int32](repeating: 0, count: numCodeGroups)
                for q in 0..<min(ref.count, numCodeGroups) { frame[q] = ref[q][t] }
                frames.append(frame)
            }
        }
        let referenceFrames = frames.count
        frames.append(contentsOf: codes)

        var samples: [Float] = []
        samples.reserveCapacity(frames.count * Self.samplesPerFrame)
        for window in Self.decodeWindows(totalFrames: frames.count) {
            autoreleasepool {
                let windowFrames = frames[window.range]
                let flat: [Int32] = windowFrames.flatMap { $0 }
                let codesArray = MLXArray(flat).reshaped([1, windowFrames.count, numCodeGroups])
                let audio = decoder.mlxDecode(codes: codesArray).reshaped([-1])
                eval(audio)
                samples.append(contentsOf: audio.asArray(Float.self).dropFirst(window.contextFrames * Self.samplesPerFrame))
            }
            DeviceSelector.synchronizeIfNeeded(device: device)
            Memory.clearCache()
        }
        return samples.dropFirst(referenceFrames * Self.samplesPerFrame).map { $0.isFinite ? max(-1, min(1, $0)) : 0 }
    }

    /// Effective maximum words per chunk. For ICL, floored at ``iclMinChunkWords``
    /// so chunks are large enough to terminate cleanly. The caller's request is
    /// honoured when larger (e.g. a 120-word maxChunkWords).
    static func effectiveChunkWords(_ requested: Int, isICL: Bool) -> Int {
        isICL ? max(requested, iclMinChunkWords) : requested
    }

    /// Trim near-silence from one edge of a chunk's samples, leaving a small
    /// margin so adjacent chunks don't run together. Used only at internal chunk
    /// boundaries to remove the trailing/leading dead air that otherwise stacks
    /// into an audible gap. A single chunk (no internal boundary) is never trimmed,
    /// so single-chunk output is byte-identical.
    static func trimEdgeSilence(_ samples: [Float], fromStart: Bool, threshold: Float = 0.02, keepSamples: Int = 1200, maxTrimSamples: Int = 14400) -> [Float] {
        guard !samples.isEmpty else { return samples }
        var run = 0
        if fromStart {
            var i = 0
            while i < samples.count && run < maxTrimSamples && abs(samples[i]) < threshold { run += 1; i += 1 }
            let cut = max(0, run - keepSamples)
            return cut > 0 ? Array(samples.dropFirst(cut)) : samples
        } else {
            var i = samples.count - 1
            while i >= 0 && run < maxTrimSamples && abs(samples[i]) < threshold { run += 1; i -= 1 }
            let cut = max(0, run - keepSamples)
            return cut > 0 ? Array(samples.dropLast(cut)) : samples
        }
    }

    /// Generate speech and write directly to a WAV file.
    ///
    /// This method is memory-efficient for long text: it chunks the text at natural boundaries,
    /// generates each chunk independently, and writes incrementally to disk.
    ///
    /// - Parameters:
    ///   - text: Text to synthesize (any length)
    ///   - speaker: Speaker name
    ///   - speakerEmbedding: Optional speaker embedding for voice cloning
    ///   - referenceTranscript: Optional transcript for ICL voice cloning
    ///   - referenceAudioCodes: Optional pre-encoded reference audio for ICL
    ///   - outputURL: File URL to write the WAV to
    ///   - temperature: Generation temperature
    ///   - detailTemperature: Temperature for detail codebooks (1-15). Controls acoustic fidelity independently of the main temperature. When nil, defaults to max(0.3, temperature * 0.65)
    ///   - topK: Top-K sampling filter. 0 disables. When nil, uses the model default
    ///   - repetitionPenalty: Repetition penalty applied to previously generated tokens. 1.0 disables. When nil, uses the model default
    ///   - maxChunkWords: Maximum words per text chunk. When nil, uses ``TextChunker/defaultMaxWords``.
    ///     For ICL (voice-cloning) input this is raised to a floor of ``iclMinChunkWords`` so each
    ///     chunk stays long enough for the talker to terminate; small values are honoured for plain generation.
    ///   - crossfadeSamples: Number of samples to crossfade between text chunks (default from configuration, typically 480 = 20ms at 24kHz). 0 disables crossfading (hard cuts)
    ///   - interChunkSilenceSamples: Silence inserted between chunks as a sentence-end pause, in samples at 24kHz (e.g. 4800 = 200ms). When nil or 0, no extra silence is added. Works with or without crossfading
    ///   - iclMaxTokensCeiling: Maximum token cap for ICL generation. When nil, uses 600
    ///   - iclTokensPerTextToken: Multiplier for text-token-based max token estimation in ICL mode. When nil, uses 6
    ///   - seed: Optional RNG seed for reproducible generation. Sets the global MLX PRNG state once before the chunk loop (seeding per chunk would correlate the chunks' output)
    ///   - onProgress: Optional progress callback (0.0 to 1.0)
    /// - Returns: Total number of samples written
    /// - Throws: If writing fails
    public func generateToFile(
        text: String,
        speaker: String = "",
        instruct: String? = nil,
        speakerEmbedding: [Float]? = nil,
        referenceTranscript: String? = nil,
        referenceAudioCodes: [[Int32]]? = nil,
        outputURL: URL,
        temperature: Float? = nil,
        detailTemperature: Float? = nil,
        topK: Int? = nil,
        repetitionPenalty: Float? = nil,
        maxChunkWords: Int? = nil,
        crossfadeSamples: Int? = nil,
        interChunkSilenceSamples: Int? = nil,
        iclMaxTokensCeiling: Int? = nil,
        iclTokensPerTextToken: Int? = nil,
        seed: UInt64? = nil,
        onProgress: ((Float) -> Void)? = nil
    ) async throws -> Int {
        let temp = temperature ?? pipelineConfig.defaultTemperature
        let chunkWords = maxChunkWords ?? TextChunker.defaultMaxWords
        let crossfade = crossfadeSamples ?? pipelineConfig.crossfadeSamples
        let gapSamples = max(0, interChunkSilenceSamples ?? 0)
        let maxTokensCeiling = iclMaxTokensCeiling ?? 600
        let tokensPerTextToken = iclTokensPerTextToken ?? 6
        let numCodeGroups = config.code_predictor_config.num_code_groups

        let validRefCodes = Self.validatedReferenceCodes(referenceAudioCodes)
        let isICL = Qwen3Talker.isICLInput(referenceAudioCodes: validRefCodes, referenceTranscript: referenceTranscript)
        let effectiveChunkWords = Self.effectiveChunkWords(chunkWords, isICL: isICL)
        let textChunks = TextChunker.chunk(text, maxWords: effectiveChunkWords)
        guard !textChunks.isEmpty else { return 0 }

        let embeddingData = speakerEmbedding

        return try await Task.detached(priority: .userInitiated) { [self] in
            try Device.withDefaultDevice(self.device) {
                let writer = try StreamingWAVWriter(to: outputURL)
                let speakerEmbed: MLXArray? = embeddingData.map { MLXArray($0) }
                var previousTail: [Float] = []

                // Seed once for the whole generation; reseeding per chunk would replay
                // the same RNG stream for every chunk (cross-chunk correlated output).
                if let seed {
                    MLXRandom.seed(seed)
                }

                for (chunkIndex, textChunk) in textChunks.enumerated() {
                    if Task.isCancelled {
                        _ = writer.finalize()
                        return writer.sampleCount
                    }

                    let progress = Float(chunkIndex) / Float(textChunks.count)
                    onProgress?(progress)

                    self.model.clearGenerationCache()

                    // The per-chunk ICL token cap is computed inside generateCodes from
                    // the text it tokenizes anyway, so the chunk is only tokenized once.
                    var codes: [[Int32]] = []
                    autoreleasepool {
                        codes = self.model.generateCodes(
                            prompt: speaker,
                            text: textChunk,
                            instruct: instruct,
                            speakerEmbedding: speakerEmbed,
                            referenceTranscript: referenceTranscript,
                            referenceAudioCodes: validRefCodes,
                            tokenizer: self.tokenizer,
                            temperature: temp,
                            detailTemperature: detailTemperature,
                            code0TopK: topK ?? 80,
                            code0RepetitionPenalty: repetitionPenalty ?? 1.15,
                            iclMaxTokensCeiling: maxTokensCeiling,
                            iclTokensPerTextToken: tokensPerTextToken
                        )
                    }

                    DeviceSelector.synchronizeIfNeeded(device: Device.defaultDevice())
                    Memory.clearCache()

                    guard !codes.isEmpty else { continue }

                    var chunkSamples = self.decodeChunkAudio(
                        codes: codes, referenceCodes: validRefCodes, numCodeGroups: numCodeGroups)

                    guard !chunkSamples.isEmpty else { continue }

                    let isLastChunk = chunkIndex == textChunks.count - 1

                    // Trim dead air only at internal chunk boundaries: the leading
                    // silence of any non-first chunk and the trailing silence of any
                    // non-last chunk. Without this the two edges stack into an
                    // audible mid-speech gap. A single chunk has no internal
                    // boundary, so its samples are untouched (byte-identical output).
                    if chunkIndex > 0 {
                        chunkSamples = Self.trimEdgeSilence(chunkSamples, fromStart: true)
                    }
                    if !isLastChunk {
                        chunkSamples = Self.trimEdgeSilence(chunkSamples, fromStart: false)
                    }

                    // Chunk boundary handling. When gapSamples > 0 we treat the
                    // boundary as a sentence-end pause: flush the previous tail
                    // verbatim, insert silence, then fade the next chunk in from
                    // zero. This avoids overlapping speech from two chunks. When
                    // gapSamples == 0 we keep the original crossfade-blend
                    // behaviour for backwards compatibility.
                    let hadTail = !previousTail.isEmpty
                    if hadTail {
                        if gapSamples > 0 {
                            try writer.write(samples: previousTail)
                            try writer.write(samples: [Float](repeating: 0.0, count: gapSamples))
                            if crossfade > 0 {
                                let fadeLength = min(crossfade, chunkSamples.count)
                                var fadedIn: [Float] = []
                                fadedIn.reserveCapacity(fadeLength)
                                for i in 0..<fadeLength {
                                    fadedIn.append(chunkSamples[i] * (Float(i) / Float(fadeLength)))
                                }
                                try writer.write(samples: fadedIn)
                                chunkSamples = Array(chunkSamples.dropFirst(fadeLength))
                            }
                        } else if crossfade > 0 {
                            let fadeLength = min(crossfade, previousTail.count, chunkSamples.count)
                            var crossfaded: [Float] = []
                            for i in 0..<fadeLength {
                                let fadeOut = Float(fadeLength - i) / Float(fadeLength)
                                let fadeIn = Float(i) / Float(fadeLength)
                                crossfaded.append(previousTail[i] * fadeOut + chunkSamples[i] * fadeIn)
                            }
                            try writer.write(samples: crossfaded)
                            chunkSamples = Array(chunkSamples.dropFirst(fadeLength))
                        }
                        previousTail = []
                    }

                    // With crossfade == 0 no tail is ever held, so the sentence-end
                    // pause must be emitted here instead of via the previousTail path.
                    if !hadTail && chunkIndex > 0 && gapSamples > 0 {
                        try writer.write(samples: [Float](repeating: 0.0, count: gapSamples))
                    }

                    if isLastChunk {
                        try writer.write(samples: chunkSamples)
                    } else if chunkSamples.count > crossfade && crossfade > 0 {
                        try writer.write(samples: Array(chunkSamples.dropLast(crossfade)))
                        previousTail = Array(chunkSamples.suffix(crossfade))
                    } else {
                        try writer.write(samples: chunkSamples)
                    }
                    chunkSamples = []

                    self.model.clearGenerationCache()
                    DeviceSelector.synchronizeIfNeeded(device: Device.defaultDevice())
                    Memory.clearCache()
                }

                onProgress?(1.0)
                let result = writer.finalize()
                return result.sampleCount
            }
        }.value
    }

    // MARK: - Batch Generation (Silent)

    /// Generate speech for text of any length, returning all samples at once.
    ///
    /// Uses text chunking and crossfading for seamless output.
    /// For very long text, prefer `generateToFile` for lower memory usage.
    ///
    /// - Parameters:
    ///   - text: Text to synthesize (any length)
    ///   - speaker: Speaker name
    ///   - speakerEmbedding: Optional speaker embedding for voice cloning
    ///   - referenceTranscript: Optional transcript for ICL voice cloning
    ///   - referenceAudioCodes: Optional pre-encoded reference audio codes for ICL voice cloning
    ///   - temperature: Generation temperature
    ///   - detailTemperature: Temperature for detail codebooks (1-15). Controls acoustic fidelity independently of the main temperature. When nil, defaults to max(0.3, temperature * 0.65)
    ///   - topK: Top-K sampling filter. 0 disables. When nil, uses the model default
    ///   - repetitionPenalty: Repetition penalty applied to previously generated tokens. 1.0 disables. When nil, uses the model default
    ///   - maxChunkWords: Maximum words per text chunk. When nil, uses ``TextChunker/defaultMaxWords``.
    ///     For ICL (voice-cloning) input this is raised to a floor of ``iclMinChunkWords`` so each
    ///     chunk stays long enough for the talker to terminate; small values are honoured for plain generation.
    ///   - crossfadeSamples: Number of samples to crossfade between text chunks (default from configuration, typically 480 = 20ms at 24kHz). 0 disables crossfading (hard cuts)
    ///   - interChunkSilenceSamples: Silence inserted between chunks as a sentence-end pause, in samples at 24kHz (e.g. 4800 = 200ms). When nil or 0, no extra silence is added. Works with or without crossfading
    ///   - iclMaxTokensCeiling: Maximum token cap for ICL generation. When nil, uses 600
    ///   - iclTokensPerTextToken: Multiplier for text-token-based max token estimation in ICL mode. When nil, uses 6
    ///   - seed: Optional RNG seed for reproducible generation. Sets the global MLX PRNG state once before the chunk loop (seeding per chunk would correlate the chunks' output)
    ///   - onProgress: Optional progress callback (0.0 to 1.0)
    /// - Returns: Audio samples at 24kHz
    public func generateBatch(
        text: String,
        speaker: String = "",
        instruct: String? = nil,
        speakerEmbedding: [Float]? = nil,
        referenceTranscript: String? = nil,
        referenceAudioCodes: [[Int32]]? = nil,
        temperature: Float? = nil,
        detailTemperature: Float? = nil,
        topK: Int? = nil,
        repetitionPenalty: Float? = nil,
        maxChunkWords: Int? = nil,
        crossfadeSamples: Int? = nil,
        interChunkSilenceSamples: Int? = nil,
        iclMaxTokensCeiling: Int? = nil,
        iclTokensPerTextToken: Int? = nil,
        seed: UInt64? = nil,
        onProgress: ((Float) -> Void)? = nil
    ) async -> [Float] {
        let temp = temperature ?? pipelineConfig.defaultTemperature
        let crossfade = crossfadeSamples ?? pipelineConfig.crossfadeSamples
        let gapSamples = max(0, interChunkSilenceSamples ?? 0)
        let maxTokensCeiling = iclMaxTokensCeiling ?? 600
        let tokensPerTextToken = iclTokensPerTextToken ?? 6
        let chunkWords = maxChunkWords ?? TextChunker.defaultMaxWords
        let numCodeGroups = config.code_predictor_config.num_code_groups

        // Single-chunk text runs through the same loop as multi-chunk so that
        // referenceAudioCodes, referenceTranscript, speakerEmbedding, instruct and
        // the sampling controls are all honoured. (A previous fast path routed to
        // the bare generate(text:speaker:temperature:) overload, silently dropping
        // every voice-clone and sampling parameter for short text.)
        let validRefCodes = Self.validatedReferenceCodes(referenceAudioCodes)
        let isICL = Qwen3Talker.isICLInput(referenceAudioCodes: validRefCodes, referenceTranscript: referenceTranscript)
        let effectiveChunkWords = Self.effectiveChunkWords(chunkWords, isICL: isICL)
        let textChunks = TextChunker.chunk(text, maxWords: effectiveChunkWords)
        guard !textChunks.isEmpty else { return [] }

        let embeddingData = speakerEmbedding

        return await Task.detached(priority: .userInitiated) { [self] () -> [Float] in
            Device.withDefaultDevice(self.device) {
                var allSamples: [Float] = []
                var previousTail: [Float] = []
                let speakerEmbed: MLXArray? = embeddingData.map { MLXArray($0) }

                // Seed once for the whole generation; reseeding per chunk would replay
                // the same RNG stream for every chunk (cross-chunk correlated output).
                if let seed {
                    MLXRandom.seed(seed)
                }

                for (chunkIndex, textChunk) in textChunks.enumerated() {
                    if Task.isCancelled { return allSamples }

                    let isLastChunk = chunkIndex == textChunks.count - 1
                    let progress = Float(chunkIndex) / Float(textChunks.count)
                    onProgress?(progress)

                    // The per-chunk ICL token cap is computed inside generateCodes from
                    // the text it tokenizes anyway, so the chunk is only tokenized once.
                    let codes = self.model.generateCodes(
                        prompt: speaker,
                        text: textChunk,
                        instruct: instruct,
                        speakerEmbedding: speakerEmbed,
                        referenceTranscript: referenceTranscript,
                        referenceAudioCodes: validRefCodes,
                        tokenizer: self.tokenizer,
                        temperature: temp,
                        detailTemperature: detailTemperature,
                        code0TopK: topK ?? 80,
                        code0RepetitionPenalty: repetitionPenalty ?? 1.15,
                        iclMaxTokensCeiling: maxTokensCeiling,
                        iclTokensPerTextToken: tokensPerTextToken
                    )

                    guard !codes.isEmpty else { continue }

                    var chunkSamples = self.decodeChunkAudio(
                        codes: codes, referenceCodes: validRefCodes, numCodeGroups: numCodeGroups)

                    guard !chunkSamples.isEmpty else { continue }

                    // Trim dead air only at internal chunk boundaries (see
                    // `generateToFile`): leading silence of non-first chunks and
                    // trailing silence of non-last chunks, so the two edges don't
                    // stack into an audible gap. Single-chunk output is untouched.
                    if chunkIndex > 0 {
                        chunkSamples = Self.trimEdgeSilence(chunkSamples, fromStart: true)
                    }
                    if !isLastChunk {
                        chunkSamples = Self.trimEdgeSilence(chunkSamples, fromStart: false)
                    }

                    // Chunk boundary handling. See `generateToFile` for the
                    // rationale: gapSamples > 0 inserts a sentence-end pause and
                    // fades the next chunk in from zero, avoiding overlapping
                    // speech. gapSamples == 0 falls back to the original
                    // crossfade-blend behaviour.
                    let hadTail = !previousTail.isEmpty
                    if hadTail {
                        if gapSamples > 0 {
                            allSamples.append(contentsOf: previousTail)
                            allSamples.append(contentsOf: [Float](repeating: 0.0, count: gapSamples))
                            if crossfade > 0 {
                                let fadeLength = min(crossfade, chunkSamples.count)
                                var fadedIn: [Float] = []
                                fadedIn.reserveCapacity(fadeLength)
                                for i in 0..<fadeLength {
                                    fadedIn.append(chunkSamples[i] * (Float(i) / Float(fadeLength)))
                                }
                                allSamples.append(contentsOf: fadedIn)
                                chunkSamples = Array(chunkSamples.dropFirst(fadeLength))
                            }
                        } else if crossfade > 0 {
                            let fadeLength = min(crossfade, previousTail.count, chunkSamples.count)
                            var crossfaded: [Float] = []
                            for i in 0..<fadeLength {
                                let fadeOut = Float(fadeLength - i) / Float(fadeLength)
                                let fadeIn = Float(i) / Float(fadeLength)
                                crossfaded.append(previousTail[i] * fadeOut + chunkSamples[i] * fadeIn)
                            }
                            allSamples.append(contentsOf: crossfaded)
                            chunkSamples = Array(chunkSamples.dropFirst(fadeLength))
                        }
                        previousTail = []
                    }

                    // With crossfade == 0 no tail is ever held, so the sentence-end
                    // pause must be emitted here instead of via the previousTail path.
                    if !hadTail && chunkIndex > 0 && gapSamples > 0 {
                        allSamples.append(contentsOf: [Float](repeating: 0.0, count: gapSamples))
                    }

                    if isLastChunk {
                        allSamples.append(contentsOf: chunkSamples)
                    } else if chunkSamples.count > crossfade && crossfade > 0 {
                        allSamples.append(contentsOf: chunkSamples.dropLast(crossfade))
                        previousTail = Array(chunkSamples.suffix(crossfade))
                    } else {
                        allSamples.append(contentsOf: chunkSamples)
                    }

                    DeviceSelector.synchronizeIfNeeded(device: self.device)
                    Memory.clearCache()
                }

                onProgress?(1.0)
                return allSamples
            }
        }.value
    }

    // MARK: - Voice Cloning

    /// Extract a speaker embedding from audio samples.
    ///
    /// - Parameter audioSamples: Raw audio samples (any sample rate, but 16kHz preferred)
    /// - Returns: 1024-dimensional speaker embedding, or nil if speaker encoder is not loaded
    public func extractSpeakerEmbedding(audioSamples: [Float]) -> [Float]? {
        guard let spkEncoder = speakerEncoder, spkEncoder.isWeightsLoaded else {
            return nil
        }

        return Device.withDefaultDevice(device) {
            defer { Memory.clearCache() }
            let audioArray = MLXArray(audioSamples)
            let embedding = spkEncoder.extractEmbedding(audio: audioArray)
            eval(embedding)
            return embedding.asArray(Float.self)
        }
    }

    /// Encode reference audio for ICL (in-context learning) voice cloning.
    ///
    /// - Parameter audioSamples: Audio samples at 24kHz
    /// - Returns: Audio codes as [[Int32]] with shape [num_quantizers, time], or nil
    public func encodeReferenceAudio(audioSamples: [Float]) -> [[Int32]]? {
        guard let encoder = audioEncoder else { return nil }

        return Device.withDefaultDevice(device) {
            defer { Memory.clearCache() }

            let audioArray = MLXArray(audioSamples).expandedDimensions(axis: 0)
            let codes = encoder.encode(audioArray)
            eval(codes)

            let numQuantizers = codes.shape[1]
            let timeFrames = codes.shape[2]

            var result: [[Int32]] = []
            for q in 0..<numQuantizers {
                let quantizerCodes = codes[0, q, 0..<timeFrames]
                eval(quantizerCodes)
                result.append(quantizerCodes.asArray(Int32.self))
            }
            return result
        }
    }

    // MARK: - Memory Management

    /// Clear cached state from the model and decoder.
    /// Call this between generations if memory accumulates.
    public func clearCache() {
        model.clearGenerationCache()
        decoder.clearCompiledCache()
        DeviceSelector.synchronizeIfNeeded(device: device)
        Memory.clearCache()
    }

    // MARK: - Private

    /// Apply mixed 4-6 bit quantization for non-pre-quantized models.
    private static func applyMixedQuantization(to model: Module) {
        quantize(model: model) { path, module in
            guard module is Quantizable else { return nil }

            let pathLower = path.lowercased()
            let use6Bit = pathLower.contains("embed") ||
                          pathLower.contains("qproj") ||
                          pathLower.contains("kproj") ||
                          pathLower.contains("vproj") ||
                          pathLower.contains("q_proj") ||
                          pathLower.contains("k_proj") ||
                          pathLower.contains("v_proj") ||
                          pathLower.contains("lm_head") ||
                          pathLower.contains("codec_head")

            return use6Bit
                ? (groupSize: 64, bits: 6, mode: .affine)
                : (groupSize: 64, bits: 4, mode: .affine)
        }
    }
}

// MARK: - Errors

public enum Qwen3TTSError: LocalizedError {
    case fileNotFound(String)
    case decoderLoadFailed
    case modelNotLoaded

    public var errorDescription: String? {
        switch self {
        case .fileNotFound(let file):
            return "Required file not found: \(file)"
        case .decoderLoadFailed:
            return "Failed to load MLX audio decoder"
        case .modelNotLoaded:
            return "Model is not loaded"
        }
    }
}

// MARK: - WAV Utility

extension Qwen3TTSPipeline {
    /// Convert raw WAV data to float samples (assumes 16-bit PCM).
    public static func wavToFloatSamples(data: Data) -> [Float] {
        guard data.count > 44 else { return [] }
        let sampleData = data.dropFirst(44)
        var samples: [Float] = []
        samples.reserveCapacity(sampleData.count / 2)

        for i in stride(from: 0, to: sampleData.count - 1, by: 2) {
            let low = UInt16(sampleData[sampleData.startIndex + i])
            let high = UInt16(sampleData[sampleData.startIndex + i + 1])
            let int16 = Int16(bitPattern: low | (high << 8))
            samples.append(Float(int16) / 32767.0)
        }

        return samples
    }
}
