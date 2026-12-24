import AVFoundation
import BackgroundTasks
import UIKit

/// Turns finished sentences into one audiobook file (AAC in .m4a).
enum AudiobookFile {
  /// Encodes sentence WAVs, one after the other, into one part of the book. `gaps` holds the
  /// extra silence after each sentence, in seconds. A part that exists is always complete.
  static func encode(_ wavs: [URL], gaps: [Double], to url: URL) throws {
    let work = url.deletingPathExtension().appendingPathExtension("tmp.m4a")
    let fm = FileManager.default
    try? fm.removeItem(at: work)
    let settings: [String: Any] = [
      AVFormatIDKey: kAudioFormatMPEG4AAC,
      AVSampleRateKey: Double(voiceSampleRate),
      AVNumberOfChannelsKey: 1,
      AVEncoderBitRateKey: 48_000,
    ]
    let out = try AVAudioFile(forWriting: work, settings: settings)
    for (i, wav) in wavs.enumerated() {
      let sentence = try AVAudioFile(forReading: wav)
      guard sentence.processingFormat == out.processingFormat else {
        throw VoiceError("a sentence has an unexpected audio format")
      }
      if sentence.length > 0 {
        guard let buffer = AVAudioPCMBuffer(pcmFormat: out.processingFormat, frameCapacity: AVAudioFrameCount(sentence.length))
        else { throw VoiceError("not enough memory for a sentence") }
        try sentence.read(into: buffer)
        try out.write(from: buffer)
      }
      let silent = AVAudioFrameCount((i < gaps.count ? gaps[i] : 0) * Double(voiceSampleRate))
      if silent > 0, let pause = AVAudioPCMBuffer(pcmFormat: out.processingFormat, frameCapacity: silent) {
        pause.frameLength = silent
        if let samples = pause.floatChannelData?[0] { samples.update(repeating: 0, count: Int(silent)) }
        try out.write(from: pause)
      }
    }
    out.close()
    try? fm.removeItem(at: url)
    try fm.moveItem(at: work, to: url)
  }

  /// Puts the parts together without encoding them again. Returns the length in seconds.
  static func join(_ parts: [URL], to url: URL, title: String) async throws -> Double {
    let book = AVMutableComposition()
    guard let track = book.addMutableTrack(withMediaType: .audio, preferredTrackID: kCMPersistentTrackID_Invalid)
    else { throw VoiceError("could not start the audiobook file") }
    var end = CMTime.zero
    for part in parts {
      let asset = AVURLAsset(url: part, options: [AVURLAssetPreferPreciseDurationAndTimingKey: true])
      guard let source = try await asset.loadTracks(withMediaType: .audio).first else {
        throw VoiceError("a part of the audiobook has no sound")
      }
      let range = try await source.load(.timeRange)
      try track.insertTimeRange(range, of: source, at: end)
      end = end + range.duration
    }
    guard let export = AVAssetExportSession(asset: book, presetName: AVAssetExportPresetPassthrough) else {
      throw VoiceError("this iPhone could not put the audiobook together")
    }
    export.metadata = [
      item(.commonIdentifierTitle, title),
      item(.commonIdentifierAlbumName, title),
      item(.commonIdentifierArtist, "Read by Cobra"),
    ]
    let work = url.deletingPathExtension().appendingPathExtension("tmp.m4a")
    try? FileManager.default.removeItem(at: work)
    try await export.export(to: work, as: .m4a)
    try? FileManager.default.removeItem(at: url)
    try FileManager.default.moveItem(at: work, to: url)
    return end.seconds
  }

  private static func item(_ id: AVMetadataIdentifier, _ value: String) -> AVMetadataItem {
    let item = AVMutableMetadataItem()
    item.identifier = id
    item.value = value as NSString
    item.extendedLanguageTag = "und"
    return item
  }
}

/// Keeps Cobra running while it makes an audiobook and the person uses other apps. On iOS 26
/// and later this is Apple's "continued processing" task: iOS shows the progress on the Lock
/// Screen, where it can be cancelled. Older iPhones only allow about half a minute.
final class ExportKeeper {
  /// iOS or the person ended the work. Called on the main thread.
  var onStopped: (() -> Void)?

  // Everything below is only touched on the main thread.
  private var current: String?
  private var task: BGTask?
  private var short = UIBackgroundTaskIdentifier.invalid
  private var done: Int64 = 0
  private var total: Int64 = 1
  private var title = ""

  func begin(title: String, done: Int, total: Int) {
    DispatchQueue.main.async {
      self.finish(true)
      self.title = title
      self.done = Int64(done)
      self.total = Int64(max(total, 1))
      if #available(iOS 26.0, *), self.beginContinued() { return }
      self.short = UIApplication.shared.beginBackgroundTask(withName: "audiobook") { [weak self] in
        self?.endShort()
      }
    }
  }

  func progress(_ done: Int, note: String) {
    DispatchQueue.main.async {
      self.done = Int64(done)
      if #available(iOS 26.0, *), let task = self.task as? BGContinuedProcessingTask {
        task.progress.completedUnitCount = min(self.done, self.total)
        task.updateTitle(self.title, subtitle: note)
      }
    }
  }

  func end(success: Bool) {
    DispatchQueue.main.async { self.finish(success) }
  }

  @available(iOS 26.0, *)
  private func beginContinued() -> Bool {
    // Every task needs its own identifier: iOS refuses to register one twice.
    let id = "\(Bundle.main.bundleIdentifier ?? "com.wonderperk.cobratts").audiobook.\(UUID().uuidString)"
    let registered = BGTaskScheduler.shared.register(forTaskWithIdentifier: id, using: .main) { [weak self] task in
      guard let self, self.current == id, let task = task as? BGContinuedProcessingTask else {
        task.setTaskCompleted(success: true)  // the work ended before iOS started the task
        return
      }
      self.task = task
      task.progress.totalUnitCount = self.total
      task.progress.completedUnitCount = min(self.done, self.total)
      task.expirationHandler = { [weak self] in
        DispatchQueue.main.async {
          guard let self, self.current == id else { return }
          self.finish(false)
          self.onStopped?()
        }
      }
    }
    guard registered else { return false }
    let request = BGContinuedProcessingTaskRequest(identifier: id, title: title, subtitle: "Making your audiobook")
    request.strategy = .queue
    do {
      current = id
      try BGTaskScheduler.shared.submit(request)
      return true
    } catch {
      current = nil
      return false
    }
  }

  private func finish(_ success: Bool) {
    if let id = current, task == nil { BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: id) }
    current = nil
    task?.setTaskCompleted(success: success)
    task = nil
    endShort()
  }

  private func endShort() {
    guard short != .invalid else { return }
    UIApplication.shared.endBackgroundTask(short)
    short = .invalid
  }
}
