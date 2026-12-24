import ExpoModulesCore
import Foundation
import os
import PDFKit
import UIKit

/// Cobra's diagnostic log: one plain-text file the owner can copy from the app and paste
/// to whoever is fixing Cobra. Each line is written straight to the file (no buffering),
/// so the lines before iOS closes the app are still there at the next launch.
enum CobraLog {
  private static let lock = NSLock()
  private static let maxBytes = 400_000
  static var url: URL {
    let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
    try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    return dir.appendingPathComponent("cobra-log.txt")
  }
  private static let stamp: DateFormatter = {
    let f = DateFormatter()
    f.locale = Locale(identifier: "en_US_POSIX")
    f.dateFormat = "HH:mm:ss.SSS"
    return f
  }()

  static func write(_ message: String) {
    lock.lock()
    defer { lock.unlock() }
    let line = "\(stamp.string(from: Date())) \(message)\n"
    guard let data = line.data(using: .utf8) else { return }
    let file = url
    if let handle = try? FileHandle(forWritingTo: file) {
      handle.seekToEndOfFile()
      handle.write(data)
      try? handle.close()
    } else {
      try? data.write(to: file)
    }
  }

  static func read() -> String {
    lock.lock()
    defer { lock.unlock() }
    return (try? String(contentsOf: url, encoding: .utf8)) ?? ""
  }

  static func clear() {
    lock.lock()
    defer { lock.unlock() }
    try? FileManager.default.removeItem(at: url)
  }

  /// Keeps the file small: the newest half is kept once it passes the limit.
  static func trim() {
    lock.lock()
    defer { lock.unlock() }
    guard let data = try? Data(contentsOf: url), data.count > maxBytes else { return }
    try? data.suffix(maxBytes / 2).write(to: url, options: .atomic)
  }

  static var freeMB: Int { Int(os_proc_available_memory() / 1_048_576) }
  static var memory: String { "free \(freeMB) MB" }
  static var heat: String {
    switch ProcessInfo.processInfo.thermalState {
    case .nominal: return "cool"
    case .fair: return "warm"
    case .serious: return "hot"
    case .critical: return "very hot"
    @unknown default: return "unknown"
    }
  }
}

/// Cobra's voices: Kokoro and Phonon, two small speech models that run on the Neural
/// Engine and the CPU. One sentence at a time becomes a 24 kHz WAV file that JS plays.
public class CobraVoiceModule: Module {
  // Only touched on `queue`: the models handle one sentence at a time.
  private var engine: VoiceEngine?
  private let queue = DispatchQueue(label: "app.cobratts.voice", qos: .userInitiated)

  // UserDefaults records that survive iOS closing the app.
  private static let crumbKey = "cobra.voice.lastLoad"
  private static let speakCrashKey = "cobra.voice.speakCrash"
  private static let lastSpeakKey = "cobra.voice.lastSpeak"

  private static let stateLock = NSLock()
  private static var _inBackground = false
  /// True while Cobra is minimized or the phone is locked (for the log and the speed test).
  static var inBackground: Bool {
    get { stateLock.withLock { _inBackground } }
    set { stateLock.withLock { _inBackground = newValue } }
  }
  private static var _epoch = 0
  /// Bumped by Settings > Reset: sentences asked for before it are dropped.
  static var epoch: Int {
    get { stateLock.withLock { _epoch } }
    set { stateLock.withLock { _epoch = newValue } }
  }
  private static var _loadedPath: String?
  /// Folder of the model in memory, if one is loaded.
  static var loadedPath: String? {
    get { stateLock.withLock { _loadedPath } }
    set { stateLock.withLock { _loadedPath = newValue } }
  }
  private var observers: [NSObjectProtocol] = []
  /// Numbers sentences in the log, so their lines can be told apart.
  private var sentenceCount = 0

  /// Written while a sentence is made and removed when it ends. Found at launch = the app
  /// was closed in the middle of it.
  private static var flightURL: URL {
    let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
    try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    return dir.appendingPathComponent("cobra-voice-flight.json")
  }

  public func definition() -> ModuleDefinition {
    Name("CobraVoice")

    OnCreate {
      // Kokoro's optional GPU path stays off: iOS refuses GPU work to background apps.
      setenv("KOKORO_HYBRID_GENERATOR", "0", 1)
      let defaults = UserDefaults.standard
      var leftover: [String: Any]?
      if let data = try? Data(contentsOf: Self.flightURL),
         let record = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
        leftover = record
        // Only plain values: anything else in UserDefaults would crash every launch.
        defaults.set(record.filter { $0.value is String || $0.value is NSNumber }, forKey: Self.speakCrashKey)
      }
      try? FileManager.default.removeItem(at: Self.flightURL)

      let center = NotificationCenter.default
      self.observers = [
        center.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: nil) { _ in
          Self.inBackground = true
          CobraLog.write("app minimized · \(CobraLog.memory) · phone \(CobraLog.heat)")
        },
        center.addObserver(forName: UIApplication.willEnterForegroundNotification, object: nil, queue: nil) { _ in
          Self.inBackground = false
          CobraLog.write("app back in front · \(CobraLog.memory) · phone \(CobraLog.heat)")
        },
        center.addObserver(forName: UIApplication.didReceiveMemoryWarningNotification, object: nil, queue: nil) { _ in
          CobraLog.write("iOS memory warning · \(CobraLog.memory)")
        },
        center.addObserver(forName: ProcessInfo.thermalStateDidChangeNotification, object: nil, queue: nil) { _ in
          CobraLog.write("phone is now \(CobraLog.heat)")
        },
      ]
      DispatchQueue.main.async { Self.inBackground = UIApplication.shared.applicationState == .background }

      CobraLog.trim()
      let info = Bundle.main.infoDictionary
      var sys = utsname()
      uname(&sys)
      let model = withUnsafePointer(to: &sys.machine) { $0.withMemoryRebound(to: CChar.self, capacity: 256) { String(cString: $0) } }
      CobraLog.write("")
      CobraLog.write("=== Cobra \(info?["CFBundleShortVersionString"] ?? "?") (build \(info?["CFBundleVersion"] ?? "?")) started · \(model) · iOS \(UIDevice.current.systemVersion) · RAM \(ProcessInfo.processInfo.physicalMemory / 1_048_576) MB · \(CobraLog.memory)")
      if let leftover {
        CobraLog.write("!! the previous run ended while speaking (iOS closed Cobra or it crashed): \(leftover.map { "\($0.key)=\($0.value)" }.sorted().joined(separator: " "))")
      }
    }

    /// The diagnostic log, for the "Copy log" button.
    Function("readLog") { () -> String in
      CobraLog.read()
    }

    Function("clearLog") { () -> Void in
      CobraLog.clear()
    }

    /// Lets JS add its own events (play, pause, cache hits) to the same log.
    Function("log") { (message: String) -> Void in
      CobraLog.write("js  \(message)")
    }

    /// Settings > Reset: drops waiting sentences and the loaded voice, and forgets the
    /// last crash and stats records.
    AsyncFunction("reset") { (promise: Promise) in
      Self.epoch += 1
      CobraLog.write("reset requested · \(CobraLog.memory)")
      self.queue.async {
        self.drop()
        try? FileManager.default.removeItem(at: Self.flightURL)
        for key in [Self.speakCrashKey, Self.lastSpeakKey, Self.crumbKey] {
          UserDefaults.standard.removeObject(forKey: key)
        }
        CobraLog.write("reset done · \(CobraLog.memory)")
        promise.resolve(nil)
      }
    }

    /// Figures from the last sentence that finished.
    Function("lastSpeakStats") { () -> [String: Any]? in
      UserDefaults.standard.dictionary(forKey: Self.lastSpeakKey)
    }

    /// The sentence Cobra was making when the app was last closed, if that happened.
    Function("lastSpeakCrash") { () -> [String: Any]? in
      UserDefaults.standard.dictionary(forKey: Self.speakCrashKey)
    }

    Function("clearSpeakCrash") { () -> Void in
      UserDefaults.standard.removeObject(forKey: Self.speakCrashKey)
    }

    /// The last load: stage "ready" means it finished; any other stage means it did not.
    Function("lastLoadReport") { () -> [String: Any]? in
      UserDefaults.standard.dictionary(forKey: Self.crumbKey)
    }

    Function("isSupported") { () -> Bool in
      #if targetEnvironment(simulator)
        return false
      #else
        return true
      #endif
    }

    Function("deviceMemoryMB") { () -> Int in
      Int(ProcessInfo.processInfo.physicalMemory / 1_048_576)
    }

    /// How much more memory this app may use before iOS stops it.
    Function("availableMemoryMB") { () -> Int in
      CobraLog.freeMB
    }

    /// Is the model in this folder in memory?
    Function("isLoaded") { (path: String) -> Bool in
      Self.loadedPath == path
    }

    /// The models are re-downloadable, so keep them out of iCloud backups (Apple's storage rules).
    Function("excludeFromBackup") { (path: String) -> Bool in
      var url = Self.fileURL(path)
      var values = URLResourceValues()
      values.isExcludedFromBackup = true
      do {
        try url.setResourceValues(values)
        return true
      } catch {
        return false
      }
    }

    /// The text of each page of a PDF, as iOS reads it (scanned pages come back empty).
    AsyncFunction("pdfPages") { (path: String, promise: Promise) in
      DispatchQueue.global(qos: .userInitiated).async {
        guard let pdf = PDFDocument(url: Self.fileURL(path)) else {
          promise.reject("E_PDF", "This PDF could not be opened. The file may be damaged.")
          return
        }
        if pdf.isLocked {
          promise.reject("E_PDF", "This PDF is locked with a password. Save a copy without the password and open that.")
          return
        }
        let pages = (0..<pdf.pageCount).map { i in autoreleasepool { pdf.page(at: i)?.string ?? "" } }
        promise.resolve(pages)
      }
    }

    /// Checks a downloaded model bundle and unpacks it into `folder`.
    AsyncFunction("unpack") { (zip: String, folder: String, sha256: String, promise: Promise) in
      DispatchQueue.global(qos: .userInitiated).async {
        do {
          try ModelArchive.unpack(Self.fileURL(zip), into: Self.fileURL(folder), sha256: sha256)
          promise.resolve(nil)
        } catch {
          CobraLog.write("unpacking FAILED: \(Self.message(error))")
          promise.reject("E_UNPACK", Self.message(error))
        }
      }
    }

    /// Loads a model ahead of time. `synthesize` also loads it when needed.
    AsyncFunction("load") { (kind: String, path: String, promise: Promise) in
      self.queue.async {
        do {
          let engine = try self.ready(kind, path)
          promise.resolve(["voices": engine.voices])
        } catch {
          promise.reject("E_LOAD", "Could not load the voice: \(Self.message(error))")
        }
      }
    }

    AsyncFunction("unload") { (promise: Promise) in
      self.queue.async {
        self.drop()
        promise.resolve(nil)
      }
    }

    /// Keeps the folder of finished sentences under `limitMB`, deleting the oldest first.
    AsyncFunction("trimAudio") { (folder: String, limitMB: Int, promise: Promise) in
      DispatchQueue.global(qos: .utility).async {
        AudioCache.trim(Self.fileURL(folder), toMB: limitMB)
        promise.resolve(nil)
      }
    }

    /// Speaks `text` into a WAV file at `outPath` and says how long it took.
    AsyncFunction("synthesize") { (kind: String, path: String, voice: String, text: String, outPath: String, promise: Promise) in
      let asked = Self.epoch
      self.queue.async {
        guard Self.epoch == asked else {
          promise.reject("E_CANCELLED", "Cobra was reset before this sentence.")
          return
        }
        let engine: VoiceEngine
        do {
          engine = try self.ready(kind, path)
        } catch {
          promise.reject("E_LOAD", "Could not load the voice: \(Self.message(error))")
          return
        }
        self.sentenceCount += 1
        let n = self.sentenceCount
        let background = Self.inBackground
        var record: [String: Any] = [
          "model": kind,
          "voice": voice,
          "chars": text.count,
          "start": String(text.prefix(80)),
          "background": background,
          "availableMB": CobraLog.freeMB,
          "at": Date().timeIntervalSince1970,
        ]
        if let data = try? JSONSerialization.data(withJSONObject: record) {
          try? data.write(to: Self.flightURL, options: .atomic)
        }
        defer { try? FileManager.default.removeItem(at: Self.flightURL) }

        let start = Date()
        do {
          var samples: [Float] = []
          if text.contains(where: { $0.isLetter || $0.isNumber }) {
            samples = try autoreleasepool { try engine.speak(text, voice: voice) }
          }
          // Lines such as "* * *" have nothing to say: a short pause.
          if samples.isEmpty { samples = VoiceAudio.silence(0.4) }
          let seconds = Date().timeIntervalSince(start)
          guard Self.epoch == asked else {
            promise.reject("E_CANCELLED", "Cobra was reset while making this sentence.")
            return
          }
          try VoiceAudio.writeWAV(samples, to: Self.fileURL(outPath))
          let audio = Double(samples.count) / Double(voiceSampleRate)
          let heat = CobraLog.heat
          let place = background ? "minimized" : "in front"
          CobraLog.write(String(
            format: "#%d %@ %@ · %d chars · %.1f s audio in %.2f s (%.1fx) · %@ · phone %@ · ",
            n, kind, voice, text.count, audio, seconds, audio / max(seconds, 0.001), place, heat
          ) + CobraLog.memory + " · \"\(text.prefix(40))\(text.count > 40 ? "…" : "")\"")
          record["audioMs"] = Int(audio * 1000)
          record["computeMs"] = Int(seconds * 1000)
          record["heat"] = heat
          UserDefaults.standard.set(record, forKey: Self.lastSpeakKey)
          promise.resolve(record)
        } catch {
          CobraLog.write("#\(n) FAILED (\(kind) \(voice)): \(Self.message(error)) · \(CobraLog.memory) · \"\(text.prefix(60))\"")
          promise.reject("E_VOICE", "The voice hit an error on this sentence: \(Self.message(error))")
        }
      }
    }
  }

  // MARK: - On the voice queue

  /// The engine for the model in `path`, loading it if another one (or none) is in memory.
  private func ready(_ kind: String, _ path: String) throws -> VoiceEngine {
    if let engine, Self.loadedPath == path { return engine }
    drop()
    Self.crumb(kind, "loading")
    CobraLog.write("load \(kind) · \(CobraLog.memory) · phone \(CobraLog.heat)")
    let start = Date()
    do {
      let folder = Self.fileURL(path)
      let made: VoiceEngine = try autoreleasepool {
        switch kind {
        case "kokoro": return try KokoroEngine(folder: folder)
        case "phonon": return try PhononEngine(folder: folder)
        default: throw VoiceError("unknown voice model \(kind)")
        }
      }
      engine = made
      Self.loadedPath = path
      Self.crumb(kind, "ready")
      CobraLog.write(String(format: "load %@ ready in %.1f s · ", kind, Date().timeIntervalSince(start)) + CobraLog.memory)
      return made
    } catch {
      Self.crumb(kind, "failed")
      CobraLog.write("load \(kind) FAILED: \(Self.message(error)) · \(CobraLog.memory)")
      throw error
    }
  }

  private func drop() {
    engine = nil
    Self.loadedPath = nil
  }

  private static func crumb(_ kind: String, _ stage: String) {
    let report: [String: Any] = [
      "model": kind,
      "stage": stage,
      "availableMB": CobraLog.freeMB,
      "at": Date().timeIntervalSince1970,
    ]
    UserDefaults.standard.set(report, forKey: crumbKey)
  }

  private static func message(_ error: Error) -> String {
    if let phonon = error as? PhononError { return phonon.description }
    return error.localizedDescription
  }

  private static func fileURL(_ path: String) -> URL {
    if path.hasPrefix("file://"), let url = URL(string: path) { return url }
    return URL(fileURLWithPath: path)
  }
}
