import Foundation

/// Kokoro 82M through kokoro-coreml: text -> phonemes (Kokoro/G2P) -> speech (Kokoro/Pipeline).
/// Runs on the Neural Engine and the CPU only, never the GPU: iOS stops background apps
/// from using the GPU, and Cobra has to keep reading while minimized.
final class KokoroEngine: VoiceEngine {
  /// Seconds of speech each downloaded set of models can make in one go.
  private static let buckets = [7, 15]
  /// The duration model takes 128 tokens, two of which frame the text.
  private static let tokenLength = 128
  private static let maxPhonemes = tokenLength - 2
  private static let styleSize = 256

  let voices: [String]
  private let folder: URL
  private let pipeline: KokoroPipeline
  private let vocabulary: [Unicode.Scalar: Int32]
  private let words: G2PModel
  private var phonemizers: [Bool: EnglishG2P] = [:]
  private var styles: [String: [Float]] = [:]

  init(folder: URL) throws {
    self.folder = folder
    guard let weights = try Self.json(folder.appendingPathComponent("hnsf_weights.json")) as? [String: Any],
          let linear = weights["linear_weights"] as? [NSNumber],
          let bias = weights["linear_bias"] as? NSNumber
    else { throw VoiceError("hnsf_weights.json is unreadable") }
    guard let table = try Self.json(folder.appendingPathComponent("kokoro-vocab.json")) as? [String: Any],
          let entries = table["vocab"] as? [String: NSNumber]
    else { throw VoiceError("kokoro-vocab.json is unreadable") }

    var vocabulary: [Unicode.Scalar: Int32] = [:]
    for (key, id) in entries where key.unicodeScalars.count == 1 {
      vocabulary[key.unicodeScalars.first!] = id.int32Value
    }
    self.vocabulary = vocabulary
    let files = try FileManager.default.contentsOfDirectory(atPath: folder.appendingPathComponent("voices").path)
    voices = files.filter { $0.hasSuffix(".bin") }.map { String($0.dropLast(4)) }.sorted()
    words = try G2PModel(directory: folder.appendingPathComponent("g2p"))
    pipeline = try KokoroPipeline(
      modelsDirectory: folder.appendingPathComponent("coreml"),
      buckets: Self.buckets,
      linearWeights: linear.map { $0.floatValue },
      linearBias: bias.floatValue,
      compiledModelCache: folder.appendingPathComponent("compiled")
    )
    guard pipeline.availableBucketSeconds() == Self.buckets else {
      throw VoiceError("some of the voice's files are missing")
    }
    // Open everything now, so no sentence has to wait for a model later.
    for seconds in Self.buckets {
      guard let frames = PipelineConstants.tFramesForBucket[seconds] else { continue }
      try pipeline.prepareForBucket(bucketSec: seconds, tFrames: frames)
    }
    guard let first = voices.first else { throw VoiceError("the voices are missing") }
    _ = try speak(Array("hˈI.".unicodeScalars), style: style(first))
  }

  func speak(_ text: String, voice: String) throws -> [Float] {
    let british = voice.hasPrefix("b")
    let phonemes = try sounds(text, british: british)
    let style = try self.style(voice)
    var joined: [Float] = []
    for piece in Self.split(Array(phonemes), max: Self.maxPhonemes) {
      let audio = try speak(piece.phonemes, style: style)
      // A cut at punctuation keeps a short pause; a cut between two words almost none.
      joined += VoiceAudio.trimmed(audio, lead: joined.isEmpty ? 0.06 : 0.02, tail: piece.atPause ? 0.2 : 0.03)
    }
    return joined
  }

  func sounds(_ text: String, british: Bool) throws -> [Unicode.Scalar] {
    try phonemizer(british: british).phonemize(text: Self.spelledOut(text)).0
      .unicodeScalars.filter { vocabulary[$0] != nil }
  }

  private func speak(_ phonemes: [Unicode.Scalar], style: [Float]) throws -> [Float] {
    // At a semicolon the model may stop as long as at the end of a sentence. It gets a comma,
    // and the pause that belongs there comes from `pauses`.
    let ids = phonemes.compactMap { vocabulary[$0 == ";" ? "," : $0] }
    guard phonemes.contains(where: { $0.properties.isAlphabetic }) else { return VoiceAudio.silence(0.2) }
    let framed: [Int32] = [0] + ids + [0]
    let padding = [Int32](repeating: 0, count: Self.tokenLength - framed.count)
    let rows = style.count / Self.styleSize
    let row = min(phonemes.count - 1, rows - 1) * Self.styleSize
    let result = try pipeline.synthesize(
      inputIds: framed + padding,
      attentionMask: [Int32](repeating: 1, count: framed.count) + padding,
      refS: Array(style[row..<(row + Self.styleSize)])
    )
    // A very slow voice can need more time than the largest model has, which would cut
    // the end off: speak it in two halves instead.
    if result.audioDurationSeconds > Double(Self.buckets.last!), phonemes.count > 20 {
      return try Self.split(phonemes, max: phonemes.count * 2 / 3).flatMap { try speak($0.phonemes, style: style) }
    }
    return Self.paced(result.audio, phonemes: phonemes, frames: result.tokenDurationFrames)
  }

  /// The shortest silence, in seconds, that belongs at a mark inside a sentence. The model runs
  /// straight over some of them ("…" above all).
  private static let pauses: [Unicode.Scalar: Double] = [
    ",": 0.14, ";": 0.24, ":": 0.28, "—": 0.24, "…": 0.4, ".": 0.4, "!": 0.4, "?": 0.4,
  ]

  /// Lengthens the pauses that came out too short. `frames` is how long each sound was planned
  /// to take, starting with the frame around the text.
  static func paced(_ audio: [Float], phonemes: [Unicode.Scalar], frames: [Int]) -> [Float] {
    guard frames.count > phonemes.count + 1,
          let last = phonemes.lastIndex(where: { $0.properties.isAlphabetic })
    else { return audio }
    let step = PipelineConstants.samplesPerDurationFrame
    let rate = Double(voiceSampleRate)
    var out: [Float] = []
    var copied = 0
    var time = max(0, frames[0]) * step
    var from = time  // where the marks between two words begin
    var wanted = 0.0
    var heard = false  // anything said yet?
    for (i, sound) in phonemes.enumerated() where i <= last {
      let length = max(0, frames[i + 1]) * step
      if sound.properties.isAlphabetic {
        if wanted > 0, heard {
          let window = max(copied, from - Int(0.08 * rate))..<min(audio.count, time + Int(0.1 * rate))
          if let (cut, silent) = VoiceAudio.quietest(audio, in: window), silent < wanted {
            out += VoiceAudio.faded(Array(audio[copied..<cut]), start: copied > 0, end: true)
            out += VoiceAudio.silence(wanted - silent)
            copied = cut
          }
        }
        heard = true
        wanted = 0
        from = time + length
      } else {
        wanted = max(wanted, pauses[sound] ?? 0)
      }
      time += length
    }
    return out + VoiceAudio.faded(Array(audio[copied...]), start: copied > 0, end: false)
  }

  // MARK: - Text

  private func phonemizer(british: Bool) throws -> EnglishG2P {
    if let made = phonemizers[british] { return made }
    let words = self.words
    let made = try EnglishG2P(british: british, dictionaries: folder.appendingPathComponent("dictionaries")) { word in
      let american = ((try? words.phonemize(word: word)) ?? nil)?.joined() ?? ""
      return british ? Self.british(american) : american
    }
    phonemizers = [british: made]  // one at a time: each dictionary takes tens of megabytes
    return made
  }

  private static let shortForms: [(String, String)] = [
    (#"\bMr\."#, "Mr"), (#"\bMrs\."#, "Mrs"), (#"\bMs\."#, "Mizz"), (#"\bDr\."#, "Dr"),
    (#"\bProf\."#, "Professor"), (#"\bSt\.(?=\s+\p{Lu})"#, "Saint"), (#"\bJr\."#, "Junior"),
    (#"\bSr\."#, "Senior"), (#"\bvs\."#, "versus"), (#"\be\.g\."#, "for example"),
    (#"\bi\.e\."#, "that is"), (#"\bNo\.(?=\s*\d)"#, "number"), (#"\bFig\.(?=\s*\d)"#, "figure"),
    // the letter, not the little word: "Q and A", "vitamin A"
    (#"(?<=\band |\b[Vv]itamin |\b[Pp]lan |\b[Gg]rade |\b[Tt]ype |\b[Tt]eam |\b[Gg]roup |\b[Aa]ppendix |\b[Oo]ption )A\b(?![.'’]\p{L})"#, "eh"),
  ]
  private static let abbreviations: [(pattern: NSRegularExpression, words: String)] = shortForms.map {
    (pattern: try! NSRegularExpression(pattern: $0.0), words: $0.1)
  }

  /// Writes out abbreviations, whose full stop would otherwise be read as a pause.
  private static func spelledOut(_ text: String) -> String {
    var out = text.replacingOccurrences(of: "\u{2019}", with: "'").replacingOccurrences(of: "\u{2018}", with: "'")
    out = out.components(separatedBy: .whitespacesAndNewlines).filter { !$0.isEmpty }.joined(separator: " ")
    for (pattern, words) in abbreviations {
      let all = NSRange(location: 0, length: (out as NSString).length)
      out = pattern.stringByReplacingMatches(in: out, range: all, withTemplate: words)
    }
    return out
  }

  /// The word model only knows American sounds; this brings a guess close to British ones.
  static func british(_ american: String) -> String {
    let vowels = Set("AIOQWYaiuæɑɒɔəɛɜɪʊʌᵻ")
    let sounds = Array(american)
    var out = ""
    for (i, sound) in sounds.enumerated() {
      let next = sounds[(i + 1)...].first { $0 != "ˈ" && $0 != "ˌ" }
      switch sound {
      case "ɹ":
        if let next, vowels.contains(next) {
          out.append(sound)
        } else if let last = out.last, "ɑɔɜɛ".contains(last) {
          out.append("ː")
        } else if let last = out.last, "ɪʊ".contains(last) {
          out.append("ə")
        }
      case "ɑ": out.append(next == "ɹ" ? "ɑ" : "ɒ")
      case "ɔ": out += next == "ɹ" ? "ɔ" : "ɔː"
      case "i": out += next == nil ? "i" : "iː"
      case "u": out += "uː"
      case "O": out.append("Q")
      case "æ": out.append("a")
      case "ᵻ": out.append("ɪ")
      case "ɾ", "ʔ": out.append("t")
      default: out.append(sound)
      }
    }
    return out
  }

  /// Cuts a long sentence into pieces of at most `max` phonemes: after punctuation where
  /// there is some, else between two words.
  static func split(_ phonemes: [Unicode.Scalar], max limit: Int) -> [(phonemes: [Unicode.Scalar], atPause: Bool)] {
    var rest = phonemes[...]
    var pieces: [(phonemes: [Unicode.Scalar], atPause: Bool)] = []
    while rest.count > limit {
      let window = rest.prefix(limit)
      let earliest = rest.startIndex + limit / 3
      var cut: Int?
      var atPause = true
      for marks in [".!?…", ",;:—", " "] {
        let set = Set(marks.unicodeScalars)
        if let found = window.lastIndex(where: { set.contains($0) }), found >= earliest {
          cut = found + 1
          atPause = marks != " "
          break
        }
      }
      let end = cut ?? window.endIndex
      if cut == nil { atPause = false }
      pieces.append((Array(rest[rest.startIndex..<end]), atPause))
      rest = rest[end...].drop(while: { $0 == " " })
    }
    if !rest.isEmpty { pieces.append((Array(rest), true)) }
    return pieces
  }

  // MARK: - Files

  private func style(_ voice: String) throws -> [Float] {
    if let known = styles[voice] { return known }
    let data = try Data(contentsOf: folder.appendingPathComponent("voices/\(voice).bin"))
    guard data.count >= Self.styleSize * 4, data.count % (Self.styleSize * 4) == 0 else {
      throw VoiceError("the voice \(voice) is damaged")
    }
    var values = [Float](repeating: 0, count: data.count / 4)
    _ = values.withUnsafeMutableBytes { data.copyBytes(to: $0) }
    styles = [voice: values]
    return values
  }

  private static func json(_ url: URL) throws -> Any {
    try JSONSerialization.jsonObject(with: Data(contentsOf: url))
  }
}
