import UIKit

/// How the words being read are shown: "off", "marker" (colour behind them) or "text" (the
/// letters themselves change colour).
struct ReadingLook: Equatable {
  var style = "marker"
  var color = "#3DF2B0"

  var tint: UIColor {
    var value: UInt64 = 0
    guard Scanner(string: String(color.dropFirst())).scanHexInt64(&value) else { return .green }
    return UIColor(
      red: CGFloat((value >> 16) & 0xFF) / 255, green: CGFloat((value >> 8) & 0xFF) / 255,
      blue: CGFloat(value & 0xFF) / 255, alpha: 1)
  }
}

extension UIView {
  /// Puts a page view controller under the screen this view is on, as UIKit expects.
  func adopt(_ child: UIViewController) {
    if window == nil {
      child.willMove(toParent: nil)
      child.removeFromParent()
      return
    }
    guard child.parent == nil else { return }
    var next: UIResponder? = self.next
    while let responder = next, !(responder is UIViewController) { next = responder.next }
    guard let parent = next as? UIViewController else { return }
    parent.addChild(child)
    child.didMove(toParent: parent)
  }
}
