import SwiftUI
import WidgetKit

/// The widget's half of its button: iOS runs the app's half instead.
enum CobraPlay {
  static func press(_ play: Bool) async {}
}

/// What was last read. The app writes it (WidgetLink.show).
struct Reading {
  var title = ""
  var docId = ""
  var progress = 0.0
  var minutesLeft = 0
  var playing = false
  /// a voice is on the phone, so the button can play
  var ready = false
  var at = Date.distantPast

  static func last() -> Reading {
    guard let group = Bundle.main.object(forInfoDictionaryKey: "ExpoWidgetsAppGroupIdentifier") as? String,
          let saved = UserDefaults(suiteName: group)?.dictionary(forKey: "cobra.widget") else { return Reading() }
    return Reading(
      title: saved["title"] as? String ?? "",
      docId: saved["docId"] as? String ?? "",
      progress: min(max(saved["progress"] as? Double ?? 0, 0), 1),
      minutesLeft: saved["minutesLeft"] as? Int ?? 0,
      playing: saved["playing"] as? Bool ?? false,
      ready: saved["ready"] as? Bool ?? false,
      at: Date(timeIntervalSince1970: saved["at"] as? Double ?? 0))
  }

  var hasBook: Bool { !docId.isEmpty }
  var canPlay: Bool { hasBook && ready }
  var name: String { hasBook ? title : "Open something to read" }
  var left: String {
    minutesLeft >= 60 ? "\(minutesLeft / 60) h \(minutesLeft % 60) min left" : "\(minutesLeft) min left"
  }
  var link: URL? {
    var parts = URLComponents(string: "cobratts://continue")
    if hasBook { parts?.queryItems = [URLQueryItem(name: "doc", value: docId)] }
    return hasBook ? parts?.url : URL(string: "cobratts://")
  }
}

struct ReadingEntry: TimelineEntry {
  let date: Date
  let reading: Reading
}

struct ReadingProvider: TimelineProvider {
  func placeholder(in context: Context) -> ReadingEntry {
    ReadingEntry(date: .now, reading: Reading(title: "Your book", docId: "-", progress: 0.4, minutesLeft: 42, ready: true))
  }

  func getSnapshot(in context: Context, completion: @escaping (ReadingEntry) -> Void) {
    let last = Reading.last()
    completion(context.isPreview && !last.hasBook ? placeholder(in: context) : ReadingEntry(date: .now, reading: last))
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<ReadingEntry>) -> Void) {
    let now = Date.now
    let last = Reading.last()
    var stopped = last
    stopped.playing = false
    // While Cobra reads it reports every few sentences. Long silence means that iOS closed it.
    let quiet = last.at.addingTimeInterval(600)
    var entries = [ReadingEntry(date: now, reading: last.playing && quiet > now ? last : stopped)]
    if entries[0].reading.playing { entries.append(ReadingEntry(date: quiet, reading: stopped)) }
    completion(Timeline(entries: entries, policy: .never))
  }
}

private enum Ink {
  static let back = Color(red: 7 / 255, green: 9 / 255, blue: 13 / 255)
  static let text = Color(red: 244 / 255, green: 247 / 255, blue: 246 / 255)
  static let dim = Color(red: 154 / 255, green: 165 / 255, blue: 161 / 255)
  static let accent = Color(red: 61 / 255, green: 242 / 255, blue: 176 / 255)
}

/// Shows the new state the moment it is pressed, before the app has answered.
private struct PlayStyle: ToggleStyle {
  let size: CGFloat
  var filled = true

  func makeBody(configuration: Configuration) -> some View {
    Image(systemName: (configuration.isOn ? "pause" : "play") + (filled ? ".circle.fill" : ".fill"))
      .font(.system(size: size, weight: .semibold))
      .foregroundStyle(filled ? Ink.accent : Color.primary)
      .contentShape(Rectangle())
      .accessibilityLabel(configuration.isOn ? "Pause" : "Play")
  }
}

private struct PlayButton: View {
  let reading: Reading
  let size: CGFloat
  var filled = true

  var body: some View {
    if reading.canPlay {
      Toggle(isOn: reading.playing, intent: CobraPlayIntent(play: !reading.playing)) { EmptyView() }
        .toggleStyle(PlayStyle(size: size, filled: filled))
        .widgetAccentable()
    } else {
      Image(systemName: "book.fill")
        .font(.system(size: size * 0.6))
        .foregroundStyle(filled ? Ink.accent : Color.primary)
    }
  }
}

struct ReadingView: View {
  let reading: Reading
  let family: WidgetFamily

  var body: some View {
    switch family {
    case .accessoryCircular:
      Gauge(value: reading.progress) { EmptyView() } currentValueLabel: {
        PlayButton(reading: reading, size: 18, filled: false)
      }
      .gaugeStyle(.accessoryCircularCapacity)
    case .accessoryRectangular:
      HStack(spacing: 8) {
        VStack(alignment: .leading, spacing: 3) {
          Text(reading.name).font(.system(size: 14, weight: .bold)).lineLimit(1)
          ProgressView(value: reading.progress)
          Text(reading.hasBook ? reading.left : "Cobra").font(.system(size: 12))
        }
        if reading.canPlay { PlayButton(reading: reading, size: 20, filled: false) }
      }
    default:
      let wide = family == .systemMedium
      VStack(alignment: .leading, spacing: 6) {
        Text(reading.playing ? "READING" : "CONTINUE")
          .font(.system(size: 11, weight: .bold)).foregroundStyle(Ink.accent)
        Text(reading.name)
          .font(.system(size: wide ? 18 : 15, weight: .bold)).foregroundStyle(Ink.text)
          .lineLimit(2).multilineTextAlignment(.leading)
        Spacer(minLength: 0)
        HStack(alignment: .bottom, spacing: 8) {
          VStack(alignment: .leading, spacing: 4) {
            if reading.hasBook {
              Text("\(Int((reading.progress * 100).rounded()))%").font(.system(size: 13, weight: .bold)).foregroundStyle(Ink.text)
              Text(reading.left).font(.system(size: 11)).foregroundStyle(Ink.dim).lineLimit(1).minimumScaleFactor(0.8)
            } else {
              Text("Cobra reads it to you").font(.system(size: 11)).foregroundStyle(Ink.dim)
            }
          }
          Spacer(minLength: 0)
          PlayButton(reading: reading, size: wide ? 48 : 40)
        }
        ProgressView(value: reading.progress).tint(Ink.accent)
      }
    }
  }
}

private struct ReadingEntryView: View {
  @Environment(\.widgetFamily) private var family
  let entry: ReadingEntry

  var body: some View {
    let small = family == .accessoryCircular || family == .accessoryRectangular
    ReadingView(reading: entry.reading, family: family)
      .widgetURL(entry.reading.link)
      .containerBackground(small ? Color.clear : Ink.back, for: .widget)
  }
}

struct ContinueReading: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "ContinueReading", provider: ReadingProvider()) { ReadingEntryView(entry: $0) }
      .configurationDisplayName("Continue reading")
      .description("Play and pause what you last listened to.")
      .supportedFamilies([.systemSmall, .systemMedium, .accessoryCircular, .accessoryRectangular])
  }
}
