internal import CobraVoice
internal import Expo
import React
import UIKit

/// The app's half of the widget's button.
enum CobraPlay {
  @MainActor static func press(_ play: Bool) async {
    start(play)
    await WidgetLink.shared.answer()
  }

  @MainActor static func start(_ play: Bool) {
    WidgetLink.shared.press(play: play) {
      // Cobra was not running: start it without a window. If the app is opened later, its
      // window takes this same view (WidgetRootHandler).
      guard let app = UIApplication.shared.delegate as? AppDelegate, let factory = app.reactNativeFactory else { return nil }
      let root = factory.rootViewFactory.view(
        withModuleName: "main", initialProperties: nil, launchOptions: nil,
        bundleConfiguration: factory.bundleConfiguration, devMenuConfiguration: factory.devMenuConfiguration ?? RCTDevMenuConfiguration.default())
      root.frame = UIScreen.main.bounds
      root.layoutIfNeeded()
      return root
    }
  }
}

#if targetEnvironment(simulator)
  @objc(CobraPressCheck) final class PressCheck: NSObject {
    @objc static func press() {
      MainActor.assumeIsolated {
        CobraPlay.start(true)
        let began = Date()
        Task { @MainActor in
          await WidgetLink.shared.answer()
          NSLog("PRESS answered after %.1f s", Date().timeIntervalSince(began))
        }
      }
    }
  }
#endif
