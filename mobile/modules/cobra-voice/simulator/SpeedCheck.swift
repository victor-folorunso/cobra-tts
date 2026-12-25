// Plays six seconds of sound the way expo-audio does and times it: at 3x it must end after about two.
import AVFoundation

let file = URL(fileURLWithPath: NSTemporaryDirectory()).appendingPathComponent("speed.wav")
do {
  let format = AVAudioFormat(standardFormatWithSampleRate: 24_000, channels: 1)!
  let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 144_000)!
  buffer.frameLength = 144_000
  for i in 0..<144_000 { buffer.floatChannelData![0][i] = 0.2 * sinf(Float(i) * 2 * .pi * 220 / 24_000) }
  let out = try AVAudioFile(forWriting: file, settings: format.settings)
  try out.write(from: buffer)
}
#if os(iOS)
try AVAudioSession.sharedInstance().setCategory(.playback)
try AVAudioSession.sharedInstance().setActive(true)
#endif

var broken = false
for speed: Float in [1, 2, 3] {
  let item = AVPlayerItem(asset: AVURLAsset(url: file))
  item.audioTimePitchAlgorithm = .spectral
  let player = AVQueuePlayer(items: [item])
  player.actionAtItemEnd = .pause
  var ended = false
  let watch = NotificationCenter.default.addObserver(forName: .AVPlayerItemDidPlayToEndTime, object: item, queue: nil) { _ in ended = true }
  player.playImmediately(atRate: speed)
  let limit = Date().addingTimeInterval(20)
  while player.currentTime().seconds < 0.3 && Date() < limit { RunLoop.main.run(until: Date().addingTimeInterval(0.01)) }
  let from = player.currentTime().seconds
  let began = Date()
  let rate = player.rate
  while !ended && Date() < limit { RunLoop.main.run(until: Date().addingTimeInterval(0.01)) }
  let real = Float((6 - from) / Date().timeIntervalSince(began))
  let fine = ended && abs(real - speed) < speed * 0.15
  if !fine { broken = true }
  print("RESULT speed \(speed)x: rate \(rate), really \(real)x, allowed \(item.canPlayFastForward) \(fine ? "fine" : "WRONG")")
  NotificationCenter.default.removeObserver(watch)
}
exit(broken ? 1 : 0)
