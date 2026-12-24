import AppIntents

/// The widget's play and pause button. Both the widget and the app hold this type. iOS runs it
/// in the app, in the background, because it plays audio: nothing opens on the screen.
struct CobraPlayIntent: AudioPlaybackIntent {
  static let title: LocalizedStringResource = "Play or pause reading"
  static let isDiscoverable = false

  @Parameter(title: "Play")
  var play: Bool

  init() {}
  init(play: Bool) { self.play = play }

  func perform() async throws -> some IntentResult {
    await CobraPlay.press(play)
    return .result()
  }
}
