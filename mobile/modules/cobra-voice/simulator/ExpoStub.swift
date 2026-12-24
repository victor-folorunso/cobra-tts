import UIKit

/// The few parts of ExpoModulesCore that the page views use, so they can run without React Native.
public final class AppContext {}

open class ExpoView: UIView {
  public required init(appContext: AppContext? = nil) { super.init(frame: .zero) }
  public required init?(coder: NSCoder) { nil }
}

public final class EventDispatcher {
  public init() {}
  public var heard: (([String: Any]) -> Void)?
  public func callAsFunction(_ payload: [String: Any] = [:]) { heard?(payload) }
}
