import ExpoModulesCore
import Foundation
import PDFKit

/// Cobra's voices: Kokoro and Phonon, two small speech models that run on the Neural
/// Engine and the CPU. One sentence at a time becomes a 24 kHz WAV file that JS plays.
public class CobraVoiceModule: Module {
  // Only touched on `queue`: the models handle one sentence at a time.
  private var engine: VoiceEngine?
  private let queue = DispatchQueue(label: "app.cobratts.voice", qos: .userInitiated)

  private let keeper = ExportKeeper()

  /// The PDF whose scanned pages are being read. Only touched on `scans`.
  private var scanned: (path: String, pdf: PDFDocument)?
  private let scans = DispatchQueue(label: "app.cobratts.scans", qos: .userInitiated)

  private static let stateLock = NSLock()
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

  public func definition() -> ModuleDefinition {
    Name("CobraVoice")

    OnCreate {
      // Kokoro's optional GPU path stays off: iOS refuses GPU work to background apps.
      setenv("KOKORO_HYBRID_GENERATOR", "0", 1)
      Self.deleteTestRecords()
      self.keeper.onStopped = { [weak self] in self?.sendEvent("onExportStopped") }
    }

    /// iOS or the person ended the background work for an audiobook.
    Events("onExportStopped")

    /// Asks iOS to keep Cobra working on an audiobook while other apps are open.
    Function("beginExport") { (title: String, done: Int, total: Int) in
      self.keeper.begin(title: title, done: done, total: total)
    }

    Function("exportProgress") { (done: Int, note: String) in
      self.keeper.progress(done, note: note)
    }

    Function("endExport") { (success: Bool) in
      self.keeper.end(success: success)
    }

    /// Encodes finished sentences into one part of an audiobook.
    AsyncFunction("encodePart") { (wavs: [String], gaps: [Double], out: String, promise: Promise) in
      DispatchQueue.global(qos: .utility).async {
        do {
          try AudiobookFile.encode(wavs.map(Self.fileURL), gaps: gaps, to: Self.fileURL(out))
          promise.resolve(nil)
        } catch {
          promise.reject("E_ENCODE", Self.message(error))
        }
      }
    }

    /// Puts the parts together into the finished file; returns its length in seconds.
    AsyncFunction("joinParts") { (parts: [String], out: String, title: String) async throws -> Double in
      try await AudiobookFile.join(parts.map(Self.fileURL), to: Self.fileURL(out), title: title)
    }

    /// Settings > Reset: drops waiting sentences and the loaded voice.
    AsyncFunction("reset") { (promise: Promise) in
      Self.epoch += 1
      self.queue.async {
        self.drop()
        promise.resolve(nil)
      }
    }

    Function("isSupported") { () -> Bool in
      #if targetEnvironment(simulator)
        return false
      #else
        return true
      #endif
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

    /// The text of each page of a PDF, as iOS reads it (scanned pages come back empty), and its lines.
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
        let found = PdfLines.read(pdf)
        promise.resolve(["pages": found.pages, "lines": found.lines] as [String: Any])
      }
    }

    /// Reads one page that is only a picture: its size and the lines printed on it.
    AsyncFunction("scanPage") { (path: String, index: Int, promise: Promise) in
      self.scans.async {
        if self.scanned?.path != path {
          self.scanned = PDFDocument(url: Self.fileURL(path)).map { (path, $0) }
        }
        guard let page = self.scanned?.pdf.page(at: index) else {
          promise.reject("E_SCAN", "Page \(index + 1) could not be opened.")
          return
        }
        do {
          let found = try autoreleasepool { try PdfScan.read(page) }
          promise.resolve([
            "width": Double(found.size.width), "height": Double(found.size.height),
            "lines": found.lines.map { ["text": $0.text, "box": $0.box, "words": $0.words] as [String: Any] },
          ] as [String: Any])
        } catch {
          promise.reject("E_SCAN", Self.message(error))
        }
      }
    }

    /// Lets go of the PDF that was being read.
    AsyncFunction("endScan") { (promise: Promise) in
      self.scans.async {
        self.scanned = nil
        promise.resolve(nil)
      }
    }

    /// Checks a downloaded model bundle and unpacks it into `folder`.
    AsyncFunction("unpack") { (zip: String, folder: String, sha256: String, promise: Promise) in
      DispatchQueue.global(qos: .userInitiated).async {
        do {
          try ModelArchive.unpack(Self.fileURL(zip), into: Self.fileURL(folder), sha256: sha256)
          promise.resolve(nil)
        } catch {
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

    /// Speaks `text` into a WAV file at `outPath`, with `after` seconds of silence at its end.
    AsyncFunction("synthesize") { (kind: String, path: String, voice: String, text: String, after: Double, outPath: String, promise: Promise) in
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
        do {
          var samples: [Float] = []
          if text.contains(where: { $0.isLetter || $0.isNumber }) {
            samples = try autoreleasepool { try engine.speak(text, voice: voice) }
          }
          // Lines such as "* * *" have nothing to say: a short pause.
          if samples.isEmpty { samples = VoiceAudio.silence(0.4) }
          samples += VoiceAudio.silence(after)
          guard Self.epoch == asked else {
            promise.reject("E_CANCELLED", "Cobra was reset while making this sentence.")
            return
          }
          try VoiceAudio.writeWAV(samples, to: Self.fileURL(outPath))
          promise.resolve(nil)
        } catch {
          promise.reject("E_VOICE", "The voice hit an error on this sentence: \(Self.message(error))")
        }
      }
    }

    /// How long a finished sentence is and where the voice goes quiet in it, in seconds.
    /// JS uses it to know which word is being spoken.
    AsyncFunction("pauses") { (path: String, promise: Promise) in
      DispatchQueue.global(qos: .userInitiated).async {
        do {
          let found = try VoiceAudio.pauses(inWAV: Self.fileURL(path))
          promise.resolve(["seconds": found.seconds, "pauses": found.pauses] as [String: Any])
        } catch {
          promise.reject("E_PAUSES", Self.message(error))
        }
      }
    }
  }

  // MARK: - On the voice queue

  /// The engine for the model in `path`, loading it if another one (or none) is in memory.
  private func ready(_ kind: String, _ path: String) throws -> VoiceEngine {
    if let engine, Self.loadedPath == path { return engine }
    drop()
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
    return made
  }

  private func drop() {
    engine = nil
    Self.loadedPath = nil
  }

  /// Test builds kept a log and crash notes on the phone. Nothing reads them any more.
  private static func deleteTestRecords() {
    let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
    for name in ["cobra-log.txt", "cobra-voice-flight.json"] {
      try? FileManager.default.removeItem(at: dir.appendingPathComponent(name))
    }
    for key in ["cobra.voice.lastLoad", "cobra.voice.speakCrash", "cobra.voice.lastSpeak"] {
      UserDefaults.standard.removeObject(forKey: key)
    }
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
