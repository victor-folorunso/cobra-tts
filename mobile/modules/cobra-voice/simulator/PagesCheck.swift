import ExpoModulesCore
import SwiftUI
import UIKit
import WidgetKit

/// Opens a book the way the Listen screen does (the view first, its text a moment later), then
/// reads, turns, resizes and swaps books. Started with "pdf" it does the same with a PDF's own
/// pages. It prints PAGES OK when nothing crashed on the way.
@main
final class PagesCheck: UIResponder, UIApplicationDelegate {
  func application(_ app: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
    setvbuf(stdout, nil, _IONBF, 0)
    NSSetUncaughtExceptionHandler { print("CRASH: \($0.name.rawValue): \($0.reason ?? "")\n\($0.callStackSymbols.prefix(14).joined(separator: "\n"))") }
    return true
  }

  func application(_ app: UIApplication, configurationForConnecting session: UISceneSession, options: UIScene.ConnectionOptions) -> UISceneConfiguration {
    let made = UISceneConfiguration(name: nil, sessionRole: session.role)
    made.delegateClass = CheckScene.self
    return made
  }
}

final class CheckScene: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?
  private let holder = UIView()
  private var last = ""
  private var turns = 0

  func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
    guard let scene = scene as? UIWindowScene else { return }
    let window = UIWindow(windowScene: scene)
    self.window = window
    let root = UIViewController()
    root.view.backgroundColor = .black
    window.rootViewController = root
    window.makeKeyAndVisible()
    holder.frame = root.view.bounds.insetBy(dx: 8, dy: 60)
    root.view.addSubview(holder)
    Task { @MainActor in CommandLine.arguments.contains("pdf") ? await runPdf() : await run() }
  }

  private func step(_ name: String) { print("STEP \(name)  [\(last)]") }
  private func wait(_ seconds: Double) async { try? await Task.sleep(for: .seconds(seconds)) }

  private func book(_ id: String, paragraphs: Int) -> BookText {
    var (sentences, numbers): ([String], [Int]) = ([], [])
    for p in 0..<paragraphs {
      for s in 0..<4 {
        sentences.append("This is sentence \(s + 1) of paragraph \(p + 1), long enough to run over a line or two of the page.")
        numbers.append(p)
      }
    }
    return BookText(id: id, sentences: sentences, paragraphs: numbers)
  }

  private func mount(_ id: String) -> PageBookView {
    let view = PageBookView()
    view.onPage.heard = { [weak self] in self?.last = "page \($0["page"]!) of \($0["pages"]!) following \($0["following"]!)" }
    view.book = id
    view.place = [0, -1, -1]
    view.sync()
    holder.addSubview(view)
    view.frame = holder.bounds
    return view
  }

  private func turn(_ view: UIView, _ way: UIAccessibilityScrollDirection) {
    var all: [UIView] = [view]
    while let next = all.popLast() {
      if next.accessibilityTraits.contains(.causesPageTurn) {
        if next.accessibilityScroll(way) { turns += 1 }
        return
      }
      all += next.subviews
    }
  }

  private func finish() async {
    print(turns >= 6 ? "PAGES OK" : "PAGES DID NOT TURN")
    await wait(3)  // or the last lines can get lost
    exit(0)
  }

  private func pdf(_ name: String, pages: Int) -> String {
    let url = FileManager.default.temporaryDirectory.appendingPathComponent(name + ".pdf")
    let sheet = CGRect(x: 0, y: 0, width: 612, height: 792)
    try? UIGraphicsPDFRenderer(bounds: sheet).writePDF(to: url) { made in
      for p in 1...pages {
        made.beginPage()
        let text = (1...20).map { "Page \(p) of \(name), line \($0), with a few words to read." }.joined(separator: "\n")
        (text as NSString).draw(in: sheet.insetBy(dx: 60, dy: 60), withAttributes: [.font: UIFont.systemFont(ofSize: 18)])
      }
    }
    return url.path
  }

  private func mountPdf(_ path: String, turns: Bool, scan: String = "") -> PdfBookView {
    let view = PdfBookView()
    view.onPage.heard = { [weak self] in self?.last = "page \($0["page"]!) of \($0["pages"]!) following \($0["following"]!)" }
    view.onProblem.heard = { [weak self] _ in self?.last = "could not open" }
    view.path = path
    view.scan = scan
    view.turns = turns
    view.spot = [0, 0, 10]
    view.sentence = [0, 0, 40]
    view.sync()
    holder.addSubview(view)
    view.frame = holder.bounds
    return view
  }

  @MainActor private func runPdf() async {
    let long = pdf("long", pages: 12)
    step("mount, turning from the start")
    // page 4 plays a scan: its words are where this file says, here on the fifth line
    var words: [Double] = []
    for i in 0..<6 {
      let left = 0.1 + Double(i) * 0.12
      words += [Double(195 + i * 5), 4, left, left + 0.1, 0.183, 0.21]
    }
    let scan = FileManager.default.temporaryDirectory.appendingPathComponent("scan.json")
    try? JSONEncoder().encode(["3": words]).write(to: scan)
    var view = mountPdf(long, turns: true, scan: scan.path)
    await wait(1.5)
    step("scroll instead")
    view.turns = false
    view.sync()
    await wait(1)
    step("turn pages again")
    view.turns = true
    view.sync()
    await wait(1)
    step("read on")
    for i in 0..<24 {
      view.spot = [i / 6, (i % 6) * 40, 10]
      view.sentence = view.spot
      view.sync()
      await wait(0.3)
    }
    await wait(1)
    step("turn by hand")
    for _ in 0..<4 { turn(view, .next); await wait(1) }
    for _ in 0..<2 { turn(view, .previous); await wait(1) }
    step("turned \(turns) times; back to the voice")
    view.returns += 1
    view.sync()
    await wait(1)
    print("SCREENSHOT")
    await wait(4)
    step("smaller and larger, in the middle of a turn")
    turn(view, .next)
    view.frame.size.height -= 120
    await wait(0.4)
    view.frame = holder.bounds
    await wait(1)
    step("another file while it is open")
    view.path = pdf("short", pages: 1)
    view.spot = [0, 0, 10]
    view.sync()
    await wait(1.5)
    step("leave and come back")
    view.removeFromSuperview()
    await wait(0.3)
    holder.addSubview(view)
    await wait(0.5)
    view.removeFromSuperview()
    view = mountPdf(long, turns: true)
    await wait(1)
    step("a file that is gone")
    view.path = "/nowhere.pdf"
    view.sync()
    await wait(1)
    step("open and close quickly")
    for i in 0..<30 {
      view.removeFromSuperview()
      view = mountPdf(long, turns: i % 3 != 0)
      await wait(Double(i % 6) * 0.03)
    }
    await wait(1)
    print("SCREENSHOT3")
    await wait(8)
    step("done")
    await finish()
  }

  @MainActor private func run() async {
    step("mount, text not there yet")
    var view = mount("a")
    await wait(0.6)
    step("text arrives")
    BookText.open = book("a", paragraphs: 120)
    await wait(1.5)
    step("read on")
    for i in 0..<40 {
      view.place = [i, 0, 4]
      view.sync()
      await wait(0.12)
    }
    await wait(1)
    step("turn by hand")
    for _ in 0..<4 { turn(view, .next); await wait(1) }
    for _ in 0..<2 { turn(view, .previous); await wait(1) }
    step("turned \(turns) times; back to the voice")
    view.returns += 1
    view.sync()
    await wait(1)
    print("SCREENSHOT")
    await wait(4)
    step("smaller, larger, bigger type, in the middle of a turn")
    turn(view, .next)
    view.frame.size.height -= 120
    await wait(0.4)
    view.frame = holder.bounds
    view.fontSize = 28
    view.sync()
    await wait(1.5)
    step("another book while it is open")
    view.book = "b"
    view.sync()
    await wait(0.3)
    BookText.open = book("b", paragraphs: 3)
    await wait(1)
    step("leave and come back")
    view.removeFromSuperview()
    await wait(0.3)
    holder.addSubview(view)
    await wait(0.5)
    view.removeFromSuperview()
    view = mount("b")
    await wait(1)
    step("an empty book")
    view.book = "c"
    view.sync()
    BookText.open = BookText(id: "c", sentences: [], paragraphs: [])
    await wait(1)
    view.removeFromSuperview()
    step("the widget")
    let widgets = UIHostingController(rootView: WidgetLooks())
    widgets.view.frame = holder.bounds
    holder.addSubview(widgets.view)
    await wait(1)
    print("SCREENSHOT2")
    await wait(12)
    step("open and close quickly")
    widgets.view.removeFromSuperview()
    let again = book("a", paragraphs: 40)
    for i in 0..<30 {
      view.removeFromSuperview()
      BookText.open = i % 2 == 0 ? nil : again
      view = mount("a")
      await wait(Double(i % 6) * 0.03)
      BookText.open = again
    }
    await wait(1)
    print("SCREENSHOT3")
    await wait(8)
    step("done")
    await finish()
  }
}

/// Every size of the Continue reading widget, about as large as on an iPhone.
private struct WidgetLooks: View {
  private let paused = Reading(title: "The Wonderful Wizard of Oz, with the original pictures", docId: "a", progress: 0.37, minutesLeft: 192, ready: true)
  private var playing: Reading { var r = paused; r.title = "Pride and Prejudice"; r.playing = true; r.minutesLeft = 9; return r }

  private func home(_ reading: Reading, _ family: WidgetFamily, _ width: CGFloat) -> some View {
    ReadingView(reading: reading, family: family).padding(16).frame(width: width, height: 158)
      .background(Color(white: 0.05), in: RoundedRectangle(cornerRadius: 24))
  }

  var body: some View {
    VStack(spacing: 14) {
      HStack { home(paused, .systemSmall, 158); home(playing, .systemSmall, 158) }
      home(playing, .systemMedium, 338)
      home(Reading(), .systemSmall, 158)
      HStack(spacing: 24) {
        ReadingView(reading: paused, family: .accessoryCircular).frame(width: 72, height: 72)
        ReadingView(reading: playing, family: .accessoryRectangular).frame(width: 165, height: 72)
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity).background(Color(white: 0.35)).environment(\.colorScheme, .dark)
  }
}
