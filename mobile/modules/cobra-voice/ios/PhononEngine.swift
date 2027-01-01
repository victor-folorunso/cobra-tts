import Foundation

/// Phonon 31M by Gradium on the Neural Engine. Phonon.swift is their Swift API; the
/// compiled core comes from their release (see CobraVoice.podspec).
final class PhononEngine: VoiceEngine {
  private let phonon: Phonon
  private var current: String?

  /// How much each reading may vary. Low, and with a fixed seed: a reader should sound
  /// the same from one sentence to the next.
  private static let temperature: Float = 0.3

  var voices: [String] { phonon.voices }

  init(folder: URL) throws {
    let loaded = try Self.wait { try await Phonon.load(models: folder, language: .english) }
    phonon = loaded
    try Self.wait {
      try await loaded.setTemperature(Self.temperature)
      await loaded.setSeed(0)
    }
  }

  func speak(_ text: String, voice: String) throws -> [Float] {
    let phonon = self.phonon
    if current != voice {
      guard phonon.voices.contains(voice) else { throw VoiceError("the voice \(voice) is missing") }
      try Self.wait { try await phonon.setVoice(voice) }
      current = voice
    }
    let marked = Self.marked(text)
    // a line of stars or dashes has nothing to say
    guard marked.contains(where: { $0.isLetter || $0.isNumber }) else { return VoiceAudio.silence(0.2) }
    let samples = try Self.wait { try await phonon.synthesize(marked) }
    return VoiceAudio.trimmed(samples, lead: 0.06, tail: 0.25)
  }

  /// This model runs straight over long dashes, and over a comma before a closing quotation
  /// mark. It pauses properly at plain commas.
  static func marked(_ text: String) -> String {
    text.replacingOccurrences(of: "[“”\"]", with: "", options: .regularExpression)
      .replacingOccurrences(of: "\\s*—\\s*", with: ", ", options: .regularExpression)
      .replacingOccurrences(of: "([,;:.!?…]),", with: "$1", options: .regularExpression)
      .trimmingCharacters(in: CharacterSet(charactersIn: " ,"))
  }

  private final class Outcome<T>: @unchecked Sendable {
    var result: Result<T, Error>?
  }

  /// Runs async work to its end from the voice queue (never the main thread).
  private static func wait<T: Sendable>(_ work: @escaping @Sendable () async throws -> T) throws -> T {
    let outcome = Outcome<T>()
    let done = DispatchSemaphore(value: 0)
    Task.detached(priority: .userInitiated) {
      do { outcome.result = .success(try await work()) } catch { outcome.result = .failure(error) }
      done.signal()
    }
    done.wait()
    guard let result = outcome.result else { throw VoiceError("the voice gave no answer") }
    return try result.get()
  }
}
