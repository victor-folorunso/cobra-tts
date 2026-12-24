import CoreText
import ExpoModulesCore
import UIKit

/// A book's text as one string, with the place of every sentence in it.
final class BookText {
  private static let lock = NSLock()
  private static var _open: BookText?
  static var open: BookText? {
    get { lock.withLock { _open } }
    set {
      lock.withLock { _open = newValue }
      DispatchQueue.main.async { NotificationCenter.default.post(name: arrived, object: nil) }
    }
  }
  /// Posted when a book's text is there: the view may be on screen before it.
  static let arrived = Notification.Name("CobraBookText")

  let id: String
  let text: String
  let sentences: [NSRange]

  init(id: String, sentences: [String], paragraphs: [Int]) {
    self.id = id
    let all = NSMutableString()
    var ranges: [NSRange] = []
    ranges.reserveCapacity(sentences.count)
    for (i, sentence) in sentences.enumerated() {
      if i > 0 {
        let sameParagraph = i < paragraphs.count && paragraphs[i] == paragraphs[i - 1]
        all.append(sameParagraph ? " " : "\n")
      }
      ranges.append(NSRange(location: all.length, length: (sentence as NSString).length))
      all.append(sentence)
    }
    text = all as String
    self.sentences = ranges
  }

  /// The sentence at a character, or the one before it.
  func sentence(at location: Int) -> Int {
    BookText.last(sentences, startingBy: location)
  }

  /// Index of the last range that starts at or before `location`.
  static func last(_ ranges: [NSRange], startingBy location: Int) -> Int {
    var (low, high) = (0, ranges.count - 1)
    while low < high {
      let mid = (low + high + 1) / 2
      if ranges[mid].location <= location { low = mid } else { high = mid - 1 }
    }
    return low
  }
}

private enum Paper {
  static let color = UIColor(red: 0.97, green: 0.95, blue: 0.90, alpha: 1)
  static let ink = UIColor(red: 0.13, green: 0.12, blue: 0.10, alpha: 1)
  static let faint = UIColor(red: 0.13, green: 0.12, blue: 0.10, alpha: 0.45)
  static let margins = UIEdgeInsets(top: 28, left: 26, bottom: 44, right: 26)
}

/// The text set in type for one page size.
private final class Typeset {
  let framesetter: CTFramesetter
  let size: CGSize

  init(_ string: NSAttributedString, size: CGSize) {
    framesetter = CTFramesetterCreateWithAttributedString(string)
    self.size = size
  }

  /// Where the text goes, in Core Text's coordinates (y points up).
  var area: CGRect {
    CGRect(
      x: Paper.margins.left, y: Paper.margins.bottom,
      width: size.width - Paper.margins.left - Paper.margins.right,
      height: size.height - Paper.margins.top - Paper.margins.bottom)
  }

  func frame(_ range: CFRange) -> CTFrame {
    CTFramesetterCreateFrame(framesetter, range, CGPath(rect: area, transform: nil), nil)
  }

  static func string(_ text: String, fontSize: CGFloat) -> NSAttributedString {
    let base = UIFont.systemFont(ofSize: fontSize)
    let font = base.fontDescriptor.withDesign(.serif).map { UIFont(descriptor: $0, size: fontSize) } ?? base
    var line = fontSize * 0.38
    var paragraph = fontSize * 0.65
    let style = withUnsafePointer(to: &line) { line in
      withUnsafePointer(to: &paragraph) { paragraph in
        let bytes = MemoryLayout<CGFloat>.size
        let settings = [
          CTParagraphStyleSetting(spec: .lineSpacingAdjustment, valueSize: bytes, value: UnsafeRawPointer(line)),
          CTParagraphStyleSetting(spec: .paragraphSpacing, valueSize: bytes, value: UnsafeRawPointer(paragraph)),
        ]
        return CTParagraphStyleCreate(settings, settings.count)
      }
    }
    return NSAttributedString(string: text, attributes: [
      .font: font,
      NSAttributedString.Key(kCTForegroundColorAttributeName as String): Paper.ink.cgColor,
      NSAttributedString.Key(kCTParagraphStyleAttributeName as String): style,
    ])
  }
}

/// One page: its text, the marks for the sentence and word being read, and its number.
private final class PageCanvas: UIView {
  private let type: Typeset
  private let number: Int
  private let lines: [(line: CTLine, origin: CGPoint)]
  private let frameToDraw: CTFrame
  var sentence: NSRange? { didSet { if sentence != oldValue { setNeedsDisplay() } } }
  var word: NSRange? { didSet { if word != oldValue { setNeedsDisplay() } } }
  var look = ReadingLook() { didSet { if look != oldValue { setNeedsDisplay() } } }
  var turn: ((Int) -> Bool)?

  init(type: Typeset, range: NSRange, number: Int, text: String) {
    self.type = type
    self.number = number
    frameToDraw = type.frame(CFRange(location: range.location, length: range.length))
    let found = CTFrameGetLines(frameToDraw) as? [CTLine] ?? []
    var origins = [CGPoint](repeating: .zero, count: found.count)
    CTFrameGetLineOrigins(frameToDraw, CFRange(location: 0, length: 0), &origins)
    let area = type.area
    lines = zip(found, origins).map { ($0, CGPoint(x: $1.x + area.minX, y: $1.y + area.minY)) }
    super.init(frame: CGRect(origin: .zero, size: type.size))
    backgroundColor = Paper.color
    isOpaque = true
    contentMode = .redraw
    isAccessibilityElement = true
    accessibilityLabel = text
    accessibilityTraits = [.staticText, .causesPageTurn]
    accessibilityValue = "Page \(number)"
  }

  required init?(coder: NSCoder) { nil }

  override func accessibilityScroll(_ direction: UIAccessibilityScrollDirection) -> Bool {
    switch direction {
    case .left, .next: return turn?(1) ?? false
    case .right, .previous: return turn?(-1) ?? false
    default: return false
    }
  }

  override func draw(_ rect: CGRect) {
    guard let context = UIGraphicsGetCurrentContext() else { return }
    Paper.color.setFill()
    context.fill(bounds)
    let label = NSAttributedString(string: "\(number)", attributes: [
      .font: UIFont.monospacedDigitSystemFont(ofSize: 12, weight: .regular), .foregroundColor: Paper.faint,
    ])
    let width = label.size().width
    label.draw(at: CGPoint(x: (bounds.width - width) / 2, y: bounds.height - 28))
    // Core Text draws from the bottom up
    context.textMatrix = .identity
    context.translateBy(x: 0, y: bounds.height)
    context.scaleBy(x: 1, y: -1)
    if look.style == "marker" {
      fill(sentence, look.tint.withAlphaComponent(0.28), context)
      fill(word, look.tint.withAlphaComponent(0.8), context)
    }
    CTFrameDraw(frameToDraw, context)
    // the letters from the start of the sentence to the word being said take the colour
    if look.style == "text", let sentence, let word {
      let said = NSRange(location: sentence.location, length: word.location + word.length - sentence.location)
      context.setBlendMode(.lighten)
      fill(said, look.tint, context, grow: 0)
      context.setBlendMode(.normal)
    }
  }

  private func fill(_ range: NSRange?, _ color: UIColor, _ context: CGContext, grow: CGFloat = 2) {
    guard let range, range.length > 0 else { return }
    context.setFillColor(color.cgColor)
    for (line, origin) in lines {
      let own = CTLineGetStringRange(line)
      let from = max(range.location, own.location)
      let to = min(range.location + range.length, own.location + own.length)
      guard from < to else { continue }
      let left = CTLineGetOffsetForStringIndex(line, from, nil)
      let right = CTLineGetOffsetForStringIndex(line, to, nil)
      var (ascent, descent): (CGFloat, CGFloat) = (0, 0)
      _ = CTLineGetTypographicBounds(line, &ascent, &descent, nil)
      let box = CGRect(x: origin.x + left, y: origin.y - descent, width: right - left, height: ascent + descent).insetBy(dx: -grow, dy: -grow)
      context.addPath(UIBezierPath(roundedRect: box, cornerRadius: grow * 2).cgPath)
    }
    context.fillPath()
  }

  /// The character under a finger, or nil when it is not on a line of text.
  func character(at point: CGPoint) -> Int? {
    let y = bounds.height - point.y
    for (line, origin) in lines {
      var (ascent, descent): (CGFloat, CGFloat) = (0, 0)
      _ = CTLineGetTypographicBounds(line, &ascent, &descent, nil)
      guard y <= origin.y + ascent + 6, y >= origin.y - descent - 6 else { continue }
      let at = CTLineGetStringIndexForPosition(line, CGPoint(x: point.x - origin.x, y: 0))
      let own = CTLineGetStringRange(line)
      return at == kCFNotFound ? nil : min(at, own.location + max(own.length - 1, 0))
    }
    return nil
  }
}

private final class PageController: UIViewController {
  let index: Int
  let canvas: PageCanvas

  init(index: Int, canvas: PageCanvas) {
    self.index = index
    self.canvas = canvas
    super.init(nibName: nil, bundle: nil)
  }

  required init?(coder: NSCoder) { nil }

  override func loadView() { view = canvas }
}

/// A book that is read by turning pages, with iOS's own paper curl. It follows the voice from
/// page to page until the person turns a page themselves.
final class PageBookView: ExpoView, UIPageViewControllerDataSource, UIPageViewControllerDelegate {
  let onSentence = EventDispatcher()
  let onPage = EventDispatcher()
  let onBlank = EventDispatcher()

  var book = ""
  var place: [Int] = []
  var fontSize: Double = 20
  var returns = 0
  var look = ReadingLook()
  var quiet = false

  /// Made with the first page: on screen without one, UIKit's page curl stops the whole app.
  private var pager: UIPageViewController?
  private var content: BookText?
  private var type: Typeset?
  private var pages: [NSRange] = []
  private var allPagesFound = false
  /// Goes up with every new layout, so an older one still being worked out is dropped.
  private var layoutNumber = 0
  private var laidOut: (book: String, size: CGSize, font: Double) = ("", .zero, 0)
  private var shown = -1
  private var turning = false
  private var following = true
  private var seenReturns = 0

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    clipsToBounds = true
    layer.cornerRadius = 14
    layer.cornerCurve = .continuous
    backgroundColor = Paper.color
    NotificationCenter.default.addObserver(self, selector: #selector(textArrived), name: BookText.arrived, object: nil)
    addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(tapped)))
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if let pager { adopt(pager) }
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    pager?.view.frame = bounds
    sync()
  }

  /// Brings the pages in line with the props and the size.
  func sync() {
    if returns != seenReturns {
      seenReturns = returns
      following = true
    }
    let size = bounds.size
    guard !book.isEmpty, size.width > 120, size.height > 160 else { return }
    if laidOut.book != book || laidOut.size != size || laidOut.font != fontSize {
      if laidOut.book != book { following = true }
      laidOut = (book, size, fontSize)
      startLayout()
    } else {
      mark()
      follow()
    }
  }

  @objc private func textArrived() {
    guard content?.id != book else { return }
    laidOut = ("", .zero, 0)
    sync()
  }

  // MARK: - Finding the pages

  private func startLayout() {
    layoutNumber += 1
    let mine = layoutNumber
    guard let content = BookText.open, content.id == book else { return }
    self.content = content
    type = nil
    pages = []
    allPagesFound = false
    shown = -1
    let (size, font) = (bounds.size, CGFloat(fontSize))
    DispatchQueue.global(qos: .userInitiated).async { [weak self] in
      let string = Typeset.string(content.text, fontSize: font)
      // one to draw with on the main thread, one to measure with here
      let drawing = Typeset(string, size: size)
      let measuring = Typeset(string, size: size)
      DispatchQueue.main.async {
        guard let self, self.layoutNumber == mine else { return }
        self.type = drawing
      }
      var batch: [NSRange] = []
      var at = 0
      func send(last: Bool) {
        let found = batch
        batch = []
        DispatchQueue.main.async { self?.add(found, last: last, layout: mine) }
      }
      while at < string.length {
        let fits = autoreleasepool { CTFrameGetVisibleStringRange(measuring.frame(CFRange(location: at, length: 0))) }
        guard fits.length > 0 else { break }
        batch.append(NSRange(location: at, length: fits.length))
        at += fits.length
        if batch.count >= 40 { send(last: false) }
      }
      send(last: true)
    }
  }

  private func add(_ found: [NSRange], last: Bool, layout: Int) {
    guard layout == layoutNumber else { return }
    pages += found
    allPagesFound = last
    if shown < 0 { follow() } else if last { report() }
  }

  // MARK: - Following the voice

  private var sentenceRange: NSRange? {
    guard let content, let i = place.first, content.sentences.indices.contains(i) else { return nil }
    return content.sentences[i]
  }

  private var wordRange: NSRange? {
    guard let sentence = sentenceRange, place.count == 3, place[1] >= 0, place[2] > place[1], place[2] <= sentence.length
    else { return nil }
    return NSRange(location: sentence.location + place[1], length: place[2] - place[1])
  }

  /// The page with the word (or the sentence's start) being read, once it is laid out.
  private var readingPage: Int? {
    guard let spot = (wordRange ?? sentenceRange)?.location, let end = pages.last.map({ $0.location + $0.length })
    else { return nil }
    guard spot < end || allPagesFound else { return nil }
    return BookText.last(pages, startingBy: spot)
  }

  private func follow() {
    guard !turning, type != nil, let target = readingPage else { return }
    if target == shown {
      if !following {
        following = true
        report()
      }
    } else if following || shown < 0 {
      show(target, animated: shown >= 0 && abs(target - shown) == 1 && !UIAccessibility.isReduceMotionEnabled)
    }
  }

  private func mark() {
    for case let page as PageController in pager?.viewControllers ?? [] {
      page.canvas.sentence = sentenceRange
      page.canvas.word = wordRange
      page.canvas.look = look
    }
  }

  private func show(_ index: Int, animated: Bool) {
    guard !turning, let page = page(index) else { return }
    let forward = index >= shown
    shown = index
    turning = animated
    let pager = self.pager ?? makePager()
    pager.setViewControllers([page], direction: forward ? .forward : .reverse, animated: animated) { [weak self] _ in
      guard animated else { return }
      // UIKit is still tidying up inside this callback
      DispatchQueue.main.async {
        guard let self else { return }
        self.turning = false
        self.mark()
        self.follow()
      }
    }
    report()
  }

  private func makePager() -> UIPageViewController {
    let new = UIPageViewController(transitionStyle: .pageCurl, navigationOrientation: .horizontal)
    new.dataSource = self
    new.delegate = self
    new.view.backgroundColor = Paper.color
    // Its own tap areas are half the page each; a tap here picks a sentence instead.
    for case let tap as UITapGestureRecognizer in new.gestureRecognizers { tap.isEnabled = false }
    pager = new
    new.view.frame = bounds
    addSubview(new.view)
    if window != nil { adopt(new) }
    return new
  }

  private func page(_ index: Int) -> PageController? {
    guard let type, let content, pages.indices.contains(index) else { return nil }
    let text = (content.text as NSString).substring(with: pages[index])
    let canvas = PageCanvas(type: type, range: pages[index], number: index + 1, text: text)
    canvas.sentence = sentenceRange
    canvas.word = wordRange
    canvas.look = look
    canvas.turn = { [weak self] step in self?.turn(step) ?? false }
    return PageController(index: index, canvas: canvas)
  }

  /// A page turned by the person: the book stops following the voice unless it lands on it.
  @discardableResult
  private func turn(_ step: Int) -> Bool {
    guard !turning, pages.indices.contains(shown + step) else { return false }
    following = shown + step == readingPage
    show(shown + step, animated: !UIAccessibility.isReduceMotionEnabled)
    return true
  }

  private func report() {
    guard let content, !content.sentences.isEmpty, pages.indices.contains(shown) else { return }
    let start = pages[shown].location
    var first = content.sentence(at: start)
    // begin with the first sentence that starts on this page, if there is one
    if content.sentences[first].location < start, first + 1 < content.sentences.count,
       content.sentences[first + 1].location < start + pages[shown].length { first += 1 }
    onPage([
      "page": shown + 1,
      "pages": allPagesFound ? pages.count : 0,
      "following": following,
      "sentence": first,
    ])
  }

  @objc private func tapped(_ tap: UITapGestureRecognizer) {
    guard !turning, let page = pager?.viewControllers?.first as? PageController else { return }
    let point = tap.location(in: page.canvas)
    if point.x < Paper.margins.left { turn(-1) }
    else if point.x > bounds.width - Paper.margins.right { turn(1) }
    else if !quiet, let at = page.canvas.character(at: point), let content, !content.sentences.isEmpty {
      following = true
      onSentence(["index": content.sentence(at: at)])
    } else { onBlank([:]) }
  }

  // MARK: - UIPageViewController

  func pageViewController(_ pager: UIPageViewController, viewControllerBefore page: UIViewController) -> UIViewController? {
    (page as? PageController).flatMap { self.page($0.index - 1) }
  }

  func pageViewController(_ pager: UIPageViewController, viewControllerAfter page: UIViewController) -> UIViewController? {
    (page as? PageController).flatMap { self.page($0.index + 1) }
  }

  func pageViewController(_ pager: UIPageViewController, willTransitionTo pending: [UIViewController]) {
    turning = true
  }

  func pageViewController(
    _ pager: UIPageViewController, didFinishAnimating finished: Bool,
    previousViewControllers: [UIViewController], transitionCompleted completed: Bool
  ) {
    if completed, let page = pager.viewControllers?.first as? PageController {
      shown = page.index
      following = shown == readingPage
      report()
    }
    DispatchQueue.main.async {
      self.turning = false
      self.mark()
      self.follow()
    }
  }

  func pageViewController(
    _ pager: UIPageViewController, spineLocationFor orientation: UIInterfaceOrientation
  ) -> UIPageViewController.SpineLocation {
    pager.isDoubleSided = false
    return .min
  }
}
