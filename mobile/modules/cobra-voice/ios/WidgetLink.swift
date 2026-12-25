import ExpoModulesCore
import UIKit
import WidgetKit

/// The app's side of the Continue reading widget (the widget itself is in mobile/widget).
/// JS tells it what to show; the widget's button comes back to JS as something to play or pause.
@MainActor
public final class WidgetLink {
  public static let shared = WidgetLink()
  private static let kind = "ContinueReading"
  private static let key = "cobra.widget"
  /// iOS gives a widget's button about 30 seconds.
  private static let patience = 25.0

  /// React Native runs, on screen or not.
  fileprivate var started = false
  /// Cobra's screen, made while there was no window to put it in.
  fileprivate var hiddenRoot: UIView?

  /// What the button asked for, until JS picks it up.
  private var asked: Bool?
  /// Pressed, and the sound has not started or stopped yet.
  private var busy = false
  private var waiting: CheckedContinuation<Void, Never>?
  private var round = 0
  var tellJS: (() -> Void)?

  private static var store: UserDefaults? {
    (Bundle.main.object(forInfoDictionaryKey: "ExpoWidgetsAppGroupIdentifier") as? String).flatMap { UserDefaults(suiteName: $0) }
  }

  /// The widget's button. `makeRoot` starts React Native when the app was not running at all.
  public func press(play: Bool, makeRoot: () -> UIView?) {
    finish()
    round += 1
    asked = play
    busy = true
    if started { tellJS?() } else { hiddenRoot = makeRoot() }
  }

  /// Returns when the sound has started or stopped, so iOS keeps the app running until then.
  public func answer() async {
    guard busy else { return }
    let mine = round
    let task = UIApplication.shared.beginBackgroundTask(withName: "Cobra widget")
    defer { if task != .invalid { UIApplication.shared.endBackgroundTask(task) } }
    Task { @MainActor in
      try? await Task.sleep(nanoseconds: UInt64(Self.patience * 1_000_000_000))
      if self.round == mine { self.finish() }
    }
    await withCheckedContinuation { waiting = $0 }
  }

  func take() -> String? {
    defer { asked = nil }
    return asked.map { $0 ? "play" : "pause" }
  }

  func finish() {
    asked = nil
    busy = false
    waiting?.resume()
    waiting = nil
  }

  func show(_ reading: [String: Any]) {
    var reading = reading
    reading["at"] = Date().timeIntervalSince1970
    Self.store?.set(reading, forKey: Self.key)
    WidgetCenter.shared.reloadTimelines(ofKind: Self.kind)
  }

  fileprivate func stopped() {
    guard var reading = Self.store?.dictionary(forKey: Self.key), reading["playing"] as? Bool == true else { return }
    reading["playing"] = false
    show(reading)
  }
}

/// Uses the screen that the widget's button already made, so there is never a second player.
public final class WidgetRootHandler: ExpoReactDelegateHandler {
  public override func createReactRootView(
    reactDelegate: ExpoReactDelegate, moduleName: String, initialProperties: [AnyHashable: Any]?,
    launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> UIView? {
    MainActor.assumeIsolated {
      let link = WidgetLink.shared
      link.started = true
      defer { link.hiddenRoot = nil }
      return link.hiddenRoot
    }
  }
}

/// When Cobra is closed the widget must not go on saying that it reads.
public final class WidgetAppDelegate: ExpoAppDelegateSubscriber {
  #if targetEnvironment(simulator)
    /// The simulator check presses the widget's button before Cobra has a window.
    public func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
      let press = { _ = (NSClassFromString("CobraPressCheck") as? NSObject.Type)?.perform(NSSelectorFromString("press")) }
      switch ProcessInfo.processInfo.environment["COBRA_PRESS"] {
      case nil: break
      case "later": DispatchQueue.main.asyncAfter(deadline: .now() + 12, execute: press)
      default: press()
      }
      return true
    }
  #endif

  public func applicationWillTerminate(_ application: UIApplication) {
    MainActor.assumeIsolated { WidgetLink.shared.stopped() }
  }
}

public class CobraWidgetModule: Module {
  public func definition() -> ModuleDefinition {
    Name("CobraWidget")

    /// The widget's button was pressed: `take` says what for.
    Events("onAsk")

    OnCreate {
      Task { @MainActor in WidgetLink.shared.tellJS = { [weak self] in self?.sendEvent("onAsk") } }
    }

    /// "play", "pause" or null.
    Function("take") { () -> String? in
      Self.onMain { WidgetLink.shared.take() }
    }

    /// What was asked for has happened, or cannot.
    Function("done") {
      Task { @MainActor in WidgetLink.shared.finish() }
    }

    Function("show") { (reading: [String: Any]) in
      Task { @MainActor in WidgetLink.shared.show(reading) }
    }
  }

  private static func onMain<T: Sendable>(_ work: @MainActor () -> T) -> T {
    if Thread.isMainThread { return MainActor.assumeIsolated(work) }
    return DispatchQueue.main.sync { MainActor.assumeIsolated(work) }
  }
}
