import Compression
import CryptoKit
import Foundation

struct VoiceError: LocalizedError, CustomStringConvertible {
  let description: String
  var errorDescription: String? { description }
  init(_ description: String) { self.description = description }
}

/// What the module needs from a voice model. Calls come one at a time, off the main thread.
protocol VoiceEngine: AnyObject {
  /// Names of the voices found in the model's folder.
  var voices: [String] { get }
  /// Speaks `text` as 24 kHz mono samples.
  func speak(_ text: String, voice: String) throws -> [Float]
}

let voiceSampleRate = 24_000

/// Sample-level helpers shared by both engines.
enum VoiceAudio {
  /// Below this level a sample counts as silence (about -46 dB).
  private static let quiet: Float = 0.005

  /// Shortens the silence at both ends to at most `lead` and `tail` seconds.
  static func trimmed(_ samples: [Float], lead: Double, tail: Double) -> [Float] {
    guard let first = samples.firstIndex(where: { abs($0) > quiet }),
          let last = samples.lastIndex(where: { abs($0) > quiet })
    else { return samples }
    let from = max(0, first - Int(lead * Double(voiceSampleRate)))
    let to = min(samples.count, last + 1 + Int(tail * Double(voiceSampleRate)))
    return Array(samples[from..<to])
  }

  static func silence(_ seconds: Double) -> [Float] {
    [Float](repeating: 0, count: Int(seconds * Double(voiceSampleRate)))
  }

  /// The middle of the longest silence in a stretch of sound and how many seconds it lasts;
  /// without any silence, the quietest moment.
  static func quietest(_ samples: [Float], in range: Range<Int>) -> (at: Int, seconds: Double)? {
    let window = voiceSampleRate / 200
    let count = range.count / window
    guard count > 0 else { return nil }
    let peaks = (0..<count).map { w in
      samples[(range.lowerBound + w * window)..<(range.lowerBound + (w + 1) * window)].reduce(Float(0)) { max($0, abs($1)) }
    }
    var best = 0..<0
    var start: Int?
    for w in 0...count {
      if w < count, peaks[w] < 0.012 {
        if start == nil { start = w }
      } else if let from = start {
        if w - from > best.count { best = from..<w }
        start = nil
      }
    }
    let middle = best.isEmpty ? peaks.indices.min { peaks[$0] < peaks[$1] }! : (best.lowerBound + best.upperBound) / 2
    return (range.lowerBound + middle * window + window / 2, Double(best.count * window) / Double(voiceSampleRate))
  }

  /// Softens the edges of a cut, so that it does not click.
  static func faded(_ samples: [Float], start: Bool, end: Bool) -> [Float] {
    var out = samples
    let n = min(voiceSampleRate / 80, out.count / 2)
    for i in 0..<n {
      let level = Float(i) / Float(n)
      if start { out[i] *= level }
      if end { out[out.count - 1 - i] *= level }
    }
    return out
  }

  /// Finds the quiet stretches (0.07 s or longer) in a WAV file that `writeWAV` made.
  static func pauses(inWAV url: URL) throws -> (seconds: Double, pauses: [[Double]]) {
    let data = try Data(contentsOf: url)
    let count = max(0, data.count - 44) / 2
    let window = voiceSampleRate / 100
    let limit = 393  // 0.012 of full scale
    var found: [[Double]] = []
    data.withUnsafeBytes { (raw: UnsafeRawBufferPointer) in
      var quietFrom: Int?
      let windows = count / window
      for i in 0...windows {
        var isQuiet = i < windows
        if isQuiet {
          for n in (i * window)..<((i + 1) * window) {
            let sample = Int16(littleEndian: raw.loadUnaligned(fromByteOffset: 44 + n * 2, as: Int16.self))
            if abs(Int(sample)) >= limit {
              isQuiet = false
              break
            }
          }
        }
        if isQuiet {
          if quietFrom == nil { quietFrom = i }
        } else if let from = quietFrom {
          if i - from >= 7 {
            let end = i < windows ? Double(i) / 100 : Double(count) / Double(voiceSampleRate)
            found.append([Double(from) / 100, end])
          }
          quietFrom = nil
        }
      }
    }
    return (Double(count) / Double(voiceSampleRate), found)
  }

  /// Writes a 16-bit mono WAV file.
  static func writeWAV(_ samples: [Float], to url: URL) throws {
    var data = Data(capacity: 44 + samples.count * 2)
    func u32(_ v: Int) { withUnsafeBytes(of: UInt32(v).littleEndian) { data.append(contentsOf: $0) } }
    func u16(_ v: Int) { withUnsafeBytes(of: UInt16(v).littleEndian) { data.append(contentsOf: $0) } }
    data.append(contentsOf: Array("RIFF".utf8))
    u32(36 + samples.count * 2)
    data.append(contentsOf: Array("WAVEfmt ".utf8))
    u32(16)
    u16(1)  // PCM
    u16(1)  // mono
    u32(voiceSampleRate)
    u32(voiceSampleRate * 2)
    u16(2)
    u16(16)
    data.append(contentsOf: Array("data".utf8))
    u32(samples.count * 2)
    let pcm = samples.map { s -> Int16 in
      s.isFinite ? Int16(max(-1, min(1, s)) * 32_767).littleEndian : 0
    }
    pcm.withUnsafeBytes { data.append(contentsOf: $0) }
    try data.write(to: url, options: .atomic)
  }
}

/// Unpacks a downloaded model bundle (a plain .zip) after checking its SHA-256.
enum ModelArchive {
  private struct Entry {
    let name: String
    let method: Int
    let packed: Int
    let size: Int
    let header: Int
  }

  /// Unpacks `zip` into `folder`, leaving out the zip's single top folder.
  static func unpack(_ zip: URL, into folder: URL, sha256: String) throws {
    guard try digest(zip) == sha256.lowercased() else {
      throw VoiceError("the downloaded file is damaged")
    }
    let data = try Data(contentsOf: zip, options: .alwaysMapped)
    let fm = FileManager.default
    for entry in try entries(data) {
      let parts = entry.name.split(separator: "/").map(String.init)
      guard !parts.contains(".."), !entry.name.hasPrefix("/") else {
        throw VoiceError("unexpected path in the download: \(entry.name)")
      }
      guard !entry.name.hasSuffix("/"), parts.count > 1 else { continue }
      let target = parts.dropFirst().reduce(folder) { $0.appendingPathComponent($1) }
      try fm.createDirectory(at: target.deletingLastPathComponent(), withIntermediateDirectories: true)
      try? fm.removeItem(at: target)
      guard fm.createFile(atPath: target.path, contents: nil) else {
        throw VoiceError("could not create \(entry.name)")
      }
      let out = try FileHandle(forWritingTo: target)
      defer { try? out.close() }
      try write(entry, of: data, to: out)
      let written = try out.offset()
      guard Int(written) == entry.size else {
        throw VoiceError("\(entry.name) unpacked to \(written) bytes instead of \(entry.size)")
      }
    }
  }

  private static func write(_ entry: Entry, of data: Data, to out: FileHandle) throws {
    let start = entry.header + 30 + number(data, entry.header + 26, 2) + number(data, entry.header + 28, 2)
    let end = start + entry.packed
    guard end <= data.count else { throw VoiceError("\(entry.name) is cut short") }
    let step = 1 << 20
    switch entry.method {
    case 0:
      for at in stride(from: start, to: end, by: step) {
        try out.write(contentsOf: data.subdata(in: at..<min(at + step, end)))
      }
    case 8:
      let filter = try OutputFilter(.decompress, using: .zlib) { (chunk: Data?) throws -> Void in
        if let chunk { try out.write(contentsOf: chunk) }
      }
      for at in stride(from: start, to: end, by: step) {
        try filter.write(data.subdata(in: at..<min(at + step, end)))
      }
      try filter.finalize()
    default:
      throw VoiceError("\(entry.name) uses an unknown compression")
    }
  }

  /// Reads the zip's list of files (the "central directory" at its end).
  private static func entries(_ data: Data) throws -> [Entry] {
    var end = data.count - 22
    let earliest = max(0, data.count - 22 - 65_535)
    while end >= earliest, number(data, end, 4) != 0x0605_4b50 { end -= 1 }
    guard end >= earliest else { throw VoiceError("the downloaded file is not a zip") }
    let count = number(data, end + 10, 2)
    var at = number(data, end + 16, 4)
    var found: [Entry] = []
    for _ in 0..<count {
      guard at + 46 <= data.count, number(data, at, 4) == 0x0201_4b50 else {
        throw VoiceError("the downloaded zip is damaged")
      }
      let nameLength = number(data, at + 28, 2)
      guard at + 46 + nameLength <= data.count,
            let name = String(data: data.subdata(in: (at + 46)..<(at + 46 + nameLength)), encoding: .utf8)
      else { throw VoiceError("the downloaded zip has an unreadable file name") }
      found.append(Entry(
        name: name,
        method: number(data, at + 10, 2),
        packed: number(data, at + 20, 4),
        size: number(data, at + 24, 4),
        header: number(data, at + 42, 4)
      ))
      at += 46 + nameLength + number(data, at + 30, 2) + number(data, at + 32, 2)
    }
    return found
  }

  /// A little-endian number of `bytes` bytes at `offset`; 0 past the end.
  private static func number(_ data: Data, _ offset: Int, _ bytes: Int) -> Int {
    guard offset >= 0, offset + bytes <= data.count else { return 0 }
    var value = 0
    for i in 0..<bytes { value |= Int(data[data.startIndex + offset + i]) << (8 * i) }
    return value
  }

  private static func digest(_ url: URL) throws -> String {
    let file = try FileHandle(forReadingFrom: url)
    defer { try? file.close() }
    var hash = SHA256()
    while let chunk = try file.read(upToCount: 4 << 20), !chunk.isEmpty { hash.update(data: chunk) }
    return hash.finalize().map { String(format: "%02x", $0) }.joined()
  }
}

/// Keeps the folder of finished sentences from growing without end.
enum AudioCache {
  static func trim(_ folder: URL, toMB limit: Int) {
    let keys: Set<URLResourceKey> = [.fileSizeKey, .contentModificationDateKey]
    guard let urls = try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: Array(keys)) else { return }
    var files = urls.map { url -> (url: URL, size: Int, date: Date) in
      let values = try? url.resourceValues(forKeys: keys)
      return (url, values?.fileSize ?? 0, values?.contentModificationDate ?? .distantPast)
    }
    var total = files.reduce(0) { $0 + $1.size }
    guard total > limit * 1_048_576 else { return }
    files.sort { $0.date < $1.date }
    for file in files where total > limit * 1_048_576 / 2 {
      try? FileManager.default.removeItem(at: file.url)
      total -= file.size
    }
  }
}
