import ExpoModulesCore
import UIKit
import Foundation
import Metal
import MLX
import os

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

  static func mb(_ bytes: Int) -> Int { bytes / 1_048_576 }
  static var freeMB: Int { Int(os_proc_available_memory() / 1_048_576) }
  static var memory: String {
    "free \(freeMB) MB, mlx \(mb(Memory.activeMemory)) MB, peak \(mb(Memory.peakMemory)) MB"
  }
}

/// Cobra's own voice: Qwen3-TTS running on the iPhone's GPU through MLX.
/// One sentence at a time is turned into a 24 kHz WAV file that JS plays and caches.
public class CobraVoiceModule: Module {
  private var pipeline: Qwen3TTSPipeline?
  private var loadedPath: String?
  // MLX work must not overlap: everything runs on one serial queue.
  private let queue = DispatchQueue(label: "app.cobratts.voice", qos: .userInitiated)

  // Breadcrumbs survive iOS closing the app, so the next launch can say how far loading got.
  private static let crumbKey = "cobra.voice.lastLoad"
  private static func crumb(_ stage: String) {
    let report: [String: Any] = [
      "stage": stage,
      "availableMB": Int(os_proc_available_memory() / 1_048_576),
      "mlxActiveMB": Memory.activeMemory / 1_048_576,
      "mlxPeakMB": Memory.peakMemory / 1_048_576,
      "at": Date().timeIntervalSince1970,
    ]
    UserDefaults.standard.set(report, forKey: crumbKey)
  }

  // Older builds' "sentence in progress" breadcrumb (UserDefaults). Build 5 uses the
  // flight recorder file instead; the key is still read once after updating.
  private static let speakingKey = "cobra.voice.speaking"
  private static let speakCrashKey = "cobra.voice.speakCrash"
  private static let lastSpeakKey = "cobra.voice.lastSpeak"

  /// Stop a sentence when the app has less than this much memory left, before iOS
  /// closes the app. Normal sentences stay gigabytes above it.
  static let stopBelowMB = 300

  /// Numbers sentences in the log, so their lines can be told apart.
  private static var sentenceCount = 0

  /// True while the app is not in front. iOS refuses GPU work from background apps (MLX
  /// would end the app), so sentences then run on the CPU: slower, but reading goes on.
  private static let stateLock = NSLock()
  private static var _inBackground = false
  static var inBackground: Bool {
    get { stateLock.withLock { _inBackground } }
    set { stateLock.withLock { _inBackground = newValue } }
  }
  /// Bumped by `cancelAll` (Settings > Reset): sentences started before stop at their next step.
  private static var _epoch = 0
  static var epoch: Int {
    get { stateLock.withLock { _epoch } }
    set { stateLock.withLock { _epoch = newValue } }
  }
  private var observers: [NSObjectProtocol] = []

  /// Flight recorder: while a sentence is made, its stage and memory are written to
  /// this file every few steps. Written with plain file I/O, so it survives iOS
  /// killing the process; removed when the sentence ends. Found at launch = crash.
  private static var flightURL: URL {
    let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
    try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    return dir.appendingPathComponent("cobra-voice-flight.json")
  }

  private final class FlightRecorder {
    private var info: [String: Any]
    private(set) var lowestMB: Int
    private let started = Date()
    private var lastWrite = Date.distantPast

    init(_ base: [String: Any]) {
      info = base
      lowestMB = Int(os_proc_available_memory() / 1_048_576)
    }

    /// Updates the record. Returns the app's free memory now, in MB.
    @discardableResult
    func mark(_ stage: String, frame: Int, of total: Int? = nil, force: Bool = false) -> Int {
      let free = Int(os_proc_available_memory() / 1_048_576)
      lowestMB = min(lowestMB, free)
      // Writing every step would slow generation; every ~150 ms is enough to see where it died.
      guard force || Date().timeIntervalSince(lastWrite) > 0.15 else { return free }
      lastWrite = Date()
      info["stage"] = stage
      info["frame"] = frame
      // (no NSNull anywhere: this record is later stored in UserDefaults)
      if let total { info["of"] = total } else { info.removeValue(forKey: "of") }
      info["availableMB"] = free
      info["lowestMB"] = lowestMB
      info["mlxActiveMB"] = Memory.activeMemory / 1_048_576
      info["mlxPeakMB"] = Memory.peakMemory / 1_048_576
      info["elapsedMs"] = Int(Date().timeIntervalSince(started) * 1000)
      info["at"] = Date().timeIntervalSince1970
      if let data = try? JSONSerialization.data(withJSONObject: info) {
        try? data.write(to: CobraVoiceModule.flightURL, options: .atomic)
      }
      return free
    }

    var snapshot: [String: Any] { info }
  }

  /// The most codec frames (12.5 a second) a sentence may produce. A normal reading takes
  /// well under 2 frames per character, so this only stops a model that never ends the
  /// sentence (which would otherwise fill the rest with laughs, breaths or mumbling).
  static func frameLimit(for text: String) -> Int {
    // ~2.5x a slow, careful reading (about 0.8 frames per character): room for any real
    // reading, little room to laugh or mumble after the text ends.
    min(1200, 40 + 2 * text.count)
  }

  public func definition() -> ModuleDefinition {
    Name("CobraVoice")

    OnCreate {
      // Keep MLX from holding on to freed GPU buffers: memory is tight on 4 GB iPhones.
      Memory.cacheLimit = 32 * 1_048_576
      let defaults = UserDefaults.standard
      if let unfinished = defaults.dictionary(forKey: Self.speakingKey) {
        defaults.set(unfinished, forKey: Self.speakCrashKey)
        defaults.removeObject(forKey: Self.speakingKey)
      }
      let flight = Self.flightURL
      var leftover: [String: Any]?
      if let data = try? Data(contentsOf: flight),
         let record = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
        leftover = record
        // Only plain values: anything else in UserDefaults would crash every launch.
        defaults.set(record.filter { $0.value is String || $0.value is NSNumber }, forKey: Self.speakCrashKey)
      }
      try? FileManager.default.removeItem(at: flight)

      let center = NotificationCenter.default
      self.observers = [
        center.addObserver(forName: UIApplication.willResignActiveNotification, object: nil, queue: nil) { _ in
          Self.inBackground = true
          CobraLog.write("app left the front: new voice work runs on the CPU")
        },
        center.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: nil) { _ in
          Self.inBackground = false
          CobraLog.write("app is in front: voice work back on the GPU")
        },
      ]
      DispatchQueue.main.async { Self.inBackground = UIApplication.shared.applicationState != .active }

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

    /// Settings > Reset: stops the sentence being made (at its next step), drops the
    /// loaded voice and MLX's buffers, and forgets the last crash and stats records.
    AsyncFunction("reset") { (promise: Promise) in
      Self.epoch += 1
      CobraLog.write("reset requested · \(CobraLog.memory)")
      self.queue.async {
        self.pipeline?.clearCache()
        self.pipeline = nil
        self.loadedPath = nil
        Memory.clearCache()
        try? FileManager.default.removeItem(at: Self.flightURL)
        for key in [Self.speakCrashKey, Self.speakingKey, Self.lastSpeakKey, Self.crumbKey] {
          UserDefaults.standard.removeObject(forKey: key)
        }
        CobraLog.write("reset done · \(CobraLog.memory)")
        promise.resolve(nil)
      }
    }

    /// Lets JS add its own events (play, pause, cache hits) to the same log.
    Function("log") { (message: String) -> Void in
      CobraLog.write("js  \(message)")
    }

    /// Memory figures from the last sentence that finished (or was stopped).
    Function("lastSpeakStats") { () -> [String: Any]? in
      UserDefaults.standard.dictionary(forKey: Self.lastSpeakKey)
    }

    /// The sentence Cobra was making when iOS last closed it, if that happened.
    Function("lastSpeakCrash") { () -> [String: Any]? in
      UserDefaults.standard.dictionary(forKey: Self.speakCrashKey)
    }

    Function("clearSpeakCrash") { () -> Void in
      UserDefaults.standard.removeObject(forKey: Self.speakCrashKey)
    }

    /// What happened during the last load: stage "ready" means it finished;
    /// any other stage means iOS closed the app there.
    Function("lastLoadReport") { () -> [String: Any]? in
      UserDefaults.standard.dictionary(forKey: Self.crumbKey)
    }

    Function("isSupported") { () -> Bool in
      #if targetEnvironment(simulator)
        return false
      #else
        return MTLCreateSystemDefaultDevice() != nil
      #endif
    }

    Function("deviceMemoryMB") { () -> Int in
      Int(ProcessInfo.processInfo.physicalMemory / 1_048_576)
    }

    /// How much more memory this app may use before iOS stops it.
    Function("availableMemoryMB") { () -> Int in
      Int(os_proc_available_memory() / 1_048_576)
    }

    Function("isLoaded") { () -> Bool in
      self.pipeline != nil
    }

    /// The model is re-downloadable, so keep it out of iCloud backups (Apple's storage rules).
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

    AsyncFunction("load") { (path: String, promise: Promise) in
      self.queue.async {
        if self.loadedPath == path, let p = self.pipeline {
          promise.resolve(["speakers": p.availableSpeakers, "customVoice": p.supportsCustomVoice])
          return
        }
        self.pipeline = nil
        self.loadedPath = nil
        Memory.clearCache()
        Self.crumb("loading")
        CobraLog.write("load start · \(CobraLog.memory)")
        let loadStart = Date()
        do {
          let config = Qwen3TTSPipelineConfiguration(
            applyRuntimeQuantization: false,
            defaultTemperature: 0.7,
            defaultMaxTokens: 1200,
            defaultStreamingChunkSize: 12,
            crossfadeSamples: 480
          )
          let p = try withError { _ in try Qwen3TTSPipeline(modelPath: Self.fileURL(path), configuration: config) }
          self.pipeline = p
          self.loadedPath = path
          Memory.clearCache()
          Self.crumb("ready")
          CobraLog.write(String(format: "load ready in %.1f s · ", Date().timeIntervalSince(loadStart)) + CobraLog.memory)
          promise.resolve(["speakers": p.availableSpeakers, "customVoice": p.supportsCustomVoice])
        } catch {
          Self.crumb("failed")
          CobraLog.write("load FAILED: \(Qwen3TTSPipeline.message(error)) · \(CobraLog.memory)")
          promise.reject("E_LOAD", "Could not load the Cobra voice: \(Qwen3TTSPipeline.message(error))")
        }
      }
    }

    AsyncFunction("unload") { (promise: Promise) in
      self.queue.async {
        self.pipeline?.clearCache()
        self.pipeline = nil
        self.loadedPath = nil
        promise.resolve(nil)
      }
    }

    /// Speaks `text` into a WAV file at `outPath`. Returns timing so JS can tell
    /// whether this phone keeps up with real time.
    AsyncFunction("synthesize") { (text: String, speaker: String, instruct: String?, outPath: String, promise: Promise) in
      self.queue.async {
        guard let p = self.pipeline else {
          promise.reject("E_NOT_LOADED", "The Cobra voice is not loaded yet.")
          return
        }
        let useInstruct = (instruct?.isEmpty == false) && p.supportsCustomVoice
        let limit = Self.frameLimit(for: text)
        Memory.peakMemory = 0  // resets MLX's peak counter for this sentence
        let recorder = FlightRecorder([
          "speaker": speaker,
          "narration": useInstruct,
          "chars": text.count,
          "start": String(text.prefix(80)),
          "frameLimit": limit,
          "startMB": Int(os_proc_available_memory() / 1_048_576),
        ])
        recorder.mark("starting", frame: 0, force: true)
        Self.sentenceCount += 1
        let n = Self.sentenceCount
        CobraLog.write("speak #\(n) · \(text.count) chars · limit \(limit) frames · \(CobraLog.memory) · \"\(text.prefix(60))\(text.count > 60 ? "…" : "")\"")
        var stoppedAt: String?
        let start = Date()
        var genDoneAt: Date?
        var lastGenLog = 0
        let myEpoch = Self.epoch
        var onCPU = Self.inBackground
        var leftFront = false
        var cancelled = false
        var result = Qwen3TTSPipeline.SpeakOutcome()
        for attempt in 0..<2 {
          if attempt > 0 {
            CobraLog.write("  #\(n) the app left the front mid-sentence: starting it again on the CPU")
          }
          leftFront = false
          lastGenLog = 0
          if onCPU { CobraLog.write("  #\(n) running on the CPU (app in the background)") }
          let runningOnCPU = onCPU
          result = p.speakBounded(
            text: text,
            speaker: speaker,
            instruct: useInstruct ? instruct : nil,
            maxTokens: limit,
            onCPU: runningOnCPU,
            onProgress: { progress in
              if Self.epoch != myEpoch {
                cancelled = true
                return false
              }
              if !runningOnCPU && Self.inBackground {
                leftFront = true
                return false
              }
              let free: Int
              let stage: String
              switch progress {
              case .generating(let frame):
                stage = "generating"
                free = recorder.mark(stage, frame: frame, force: frame == 0)
                if frame - lastGenLog >= 50 {
                  lastGenLog = frame
                  CobraLog.write("  #\(n) generating frame \(frame) · \(CobraLog.memory)")
                }
              case .decoding(let frame, let total):
                stage = "decoding"
                free = recorder.mark(stage, frame: frame, of: total, force: frame == 0)
                if frame == 0 {
                  genDoneAt = Date()
                  CobraLog.write(String(format: "  #\(n) generated \(total) frames (%.1f s of audio) in %.1f s · ", Double(total) / 12.5, Date().timeIntervalSince(start)) + CobraLog.memory)
                } else {
                  CobraLog.write("  #\(n) decoding frame \(frame)/\(total) · \(CobraLog.memory)")
                }
              }
              if free < Self.stopBelowMB {
                stoppedAt = stage
                CobraLog.write("  #\(n) STOPPED while \(stage): only \(free) MB free (limit \(Self.stopBelowMB))")
                return false
              }
              return true
            }
          )
          guard leftFront, !cancelled else { break }
          onCPU = true
        }
        if cancelled {
          try? FileManager.default.removeItem(at: Self.flightURL)
          CobraLog.write("  #\(n) cancelled by reset")
          promise.reject("E_CANCELLED", "Cobra was reset while making this sentence.")
          return
        }
        let samples = result.samples
        let elapsed = Date().timeIntervalSince(start)
        Memory.clearCache()
        try? FileManager.default.removeItem(at: Self.flightURL)
        if result.hitLimit {
          CobraLog.write("  #\(n) hit the frame limit (\(limit)): the model did not end the sentence by itself")
        }
        if let decoderError = result.decoderError {
          CobraLog.write("  #\(n) DECODER ERROR (\(decoderError)) → used the one-pass decoder \(result.error == nil ? "OK" : "and it failed too")")
        }
        if let error = result.error {
          CobraLog.write("  #\(n) MLX ERROR \(error)")
        }
        let decodeSeconds = genDoneAt.map { Date().timeIntervalSince($0) } ?? 0
        CobraLog.write(String(format: "  #\(n) done · %.1f s audio in %.1f s (decode %.1f s) · lowest free \(recorder.lowestMB) MB · ", Double(samples.count) / 24_000, elapsed, decodeSeconds) + CobraLog.memory)
        var stats = recorder.snapshot
        stats["frames"] = result.frames
        stats["computeMs"] = Int(elapsed * 1000)
        stats["mlxPeakMB"] = Memory.peakMemory / 1_048_576
        stats["lowestMB"] = recorder.lowestMB
        if let stoppedAt { stats["stoppedAt"] = stoppedAt }
        if let e = result.decoderError { stats["decoderError"] = e }
        if let e = result.error { stats["error"] = e }
        stats["at"] = Date().timeIntervalSince1970
        UserDefaults.standard.set(stats, forKey: Self.lastSpeakKey)
        if result.stopped {
          promise.reject(
            "E_MEMORY",
            "This phone ran low on memory while Cobra was \(stoppedAt ?? "working") on this sentence, so Cobra stopped before iOS could close the app."
          )
          return
        }
        if let error = result.error {
          promise.reject("E_MLX", "The voice hit an error on this sentence: \(error)")
          return
        }
        guard !samples.isEmpty else {
          promise.reject("E_EMPTY", "The voice produced no audio for this sentence.")
          return
        }
        do {
          try AudioSampleWriter.write(samples: samples, to: Self.fileURL(outPath))
          let audioSeconds = Double(samples.count) / 24_000.0
          promise.resolve([
            "audioMs": audioSeconds * 1000,
            "computeMs": elapsed * 1000,
            "frames": result.frames,
            "frameLimit": limit,
            "lowestMB": recorder.lowestMB,
            "mlxPeakMB": Memory.peakMemory / 1_048_576,
          ])
        } catch {
          CobraLog.write("  #\(n) could not save the WAV: \(error.localizedDescription)")
          promise.reject("E_WRITE", "Could not save audio: \(error.localizedDescription)")
        }
      }
    }
  }

  private static func fileURL(_ path: String) -> URL {
    if path.hasPrefix("file://"), let url = URL(string: path) { return url }
    return URL(fileURLWithPath: path)
  }
}
