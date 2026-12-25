import UIKit

/// The few parts of ExpoModulesCore that the page views use, so they can run without React Native.
public final class AppContext {}

open class ExpoView: UIView {
  public required init(appContext: AppContext? = nil) { super.init(frame: .zero) }
  @available(*, unavailable) public required init?(coder: NSCoder) { fatalError() }
}

public final class EventDispatcher {
  public init() {}
  public var heard: (([String: Any]) -> Void)?
  public func callAsFunction(_ payload: [String: Any] = [:]) { heard?(payload) }
}
