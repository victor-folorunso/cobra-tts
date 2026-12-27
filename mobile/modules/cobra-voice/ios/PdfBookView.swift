import ExpoModulesCore
import PDFKit
import UIKit

private let pageBox = PDFDisplayBox.cropBox

/// An open PDF. Pages are drawn on a queue of their own, from a second copy of the document,
/// so turning and scrolling never wait for them.
private final class PdfFile {
  let sizes: [CGSize]
  private let reading: PDFDocument
  private let drawing: PDFDocument
  private let queue = DispatchQueue(label: "cobra.pdf.pages", qos: .userInitiated)
  /// Words of pages that are only pictures: first character, length, then the left, right, top
  /// and bottom edge as parts of the page (0 to 1).
  private let scanned: [Int: [Double]]

  init?(url: URL, scan: URL?) {
    guard let reading = PDFDocument(url: url), let drawing = PDFDocument(url: url),
          !reading.isLocked, reading.pageCount > 0 else { return nil }
    self.reading = reading
    self.drawing = drawing
    let words = scan.flatMap { try? Data(contentsOf: $0) }.flatMap { try? JSONDecoder().decode([String: [Double]].self, from: $0) }
    scanned = Dictionary(uniqueKeysWithValues: (words ?? [:]).compactMap { key, value in Int(key).map { ($0, value) } })
    sizes = (0..<reading.pageCount).map { i in
      guard let page = reading.page(at: i) else { return CGSize(width: 612, height: 792) }
      let size = page.bounds(for: pageBox).size
      guard size.width > 1, size.height > 1 else { return CGSize(width: 612, height: 792) }
      return page.rotation % 180 == 0 ? size : CGSize(width: size.height, height: size.width)
    }
  }

  func height(_ index: Int, width: CGFloat) -> CGFloat {
    (sizes[index].height * width / sizes[index].width).rounded()
  }

  func picture(_ index: Int, size: CGSize, scale: CGFloat, done: @escaping (UIImage) -> Void) -> DispatchWorkItem {
    var item: DispatchWorkItem!
    item = DispatchWorkItem { [drawing, sizes] in
      guard !item.isCancelled else { return }
      let image: UIImage? = autoreleasepool {
        guard let page = drawing.page(at: index) else { return nil }
        let format = UIGraphicsImageRendererFormat()
        format.scale = scale
        format.opaque = true
        format.preferredRange = .standard
        return UIGraphicsImageRenderer(size: size, format: format).image { renderer in
          let context = renderer.cgContext
          UIColor.white.setFill()
          context.fill(CGRect(origin: .zero, size: size))
          context.translateBy(x: 0, y: size.height)
          context.scaleBy(x: size.width / sizes[index].width, y: -size.height / sizes[index].height)
          page.draw(with: pageBox, to: context)
        }
      }
      let cancelled = item.isCancelled
      item = nil
      guard let image, !cancelled else { return }
      DispatchQueue.main.async { done(image) }
    }
    // the block lets go of `item` when it is done, which can be before this returns
    let made: DispatchWorkItem = item
    queue.async(execute: made)
    return made
  }

  /// From the PDF's own coordinates to a page shown at `size`.
  private func toView(_ index: Int, _ page: PDFPage, size: CGSize) -> CGAffineTransform {
    page.transform(for: pageBox).concatenating(CGAffineTransform(
      a: size.width / sizes[index].width, b: 0, c: 0, d: -size.height / sizes[index].height, tx: 0, ty: size.height))
  }

  /// A box around each line of the marked characters: [page, first, length, page, ...].
  func boxes(_ marks: [Int], page index: Int, size: CGSize) -> [CGRect] {
    if let words = scanned[index] { return boxes(marks, words: words, page: index, size: size) }
    guard let page = reading.page(at: index) else { return [] }
    let map = toView(index, page, size: size)
    var out: [CGRect] = []
    for i in stride(from: 0, to: marks.count - 2, by: 3) where marks[i] == index {
      let range = NSRange(location: marks[i + 1], length: marks[i + 2])
      guard range.length > 0, range.location + range.length <= page.numberOfCharacters,
            let selection = page.selection(for: range) else { continue }
      for line in selection.selectionsByLine() {
        let box = line.bounds(for: page).applying(map)
        if box.width > 0.5, box.height > 0.5, !box.isInfinite { out.append(box) }
      }
    }
    return out
  }

  private func box(_ words: [Double], _ i: Int, _ size: CGSize) -> CGRect {
    CGRect(x: words[i + 2] * size.width, y: words[i + 4] * size.height,
           width: (words[i + 3] - words[i + 2]) * size.width, height: (words[i + 5] - words[i + 4]) * size.height)
  }

  /// The marked words of a scanned page, those next to each other in one box.
  private func boxes(_ marks: [Int], words: [Double], page index: Int, size: CGSize) -> [CGRect] {
    var out: [CGRect] = []
    for m in stride(from: 0, to: marks.count - 2, by: 3) where marks[m] == index {
      let (from, to) = (Double(marks[m + 1]), Double(marks[m + 1] + marks[m + 2]))
      var line = CGRect.null
      for i in stride(from: 0, to: words.count - 5, by: 6) where words[i] < to && words[i] + words[i + 1] > from {
        let next = box(words, i, size)
        let together = !line.isNull && next.minX >= line.minX && abs(next.midY - line.midY) < line.height * 0.6
          && next.minX - line.maxX < line.height * 3
        if !together, !line.isNull { out.append(line) }
        line = together ? line.union(next) : next
      }
      if !line.isNull { out.append(line) }
    }
    return out
  }

  /// The character of the page under a point, or nil when no text is near it.
  func character(_ index: Int, at point: CGPoint, size: CGSize) -> Int? {
    if let words = scanned[index] {
      let near = stride(from: 0, to: words.count - 5, by: 6).map { (Int(words[$0]), box(words, $0, size)) }
        .filter { $0.1.insetBy(dx: -24, dy: -16).contains(point) }
      return near.min { hypot($0.1.midX - point.x, $0.1.midY - point.y) < hypot($1.1.midX - point.x, $1.1.midY - point.y) }?.0
    }
    guard let page = reading.page(at: index) else { return nil }
    let map = toView(index, page, size: size)
    let at = page.characterIndex(at: point.applying(map.inverted()))
    guard at >= 0, at != NSNotFound, at < page.numberOfCharacters else { return nil }
    let near = page.characterBounds(at: at).applying(map).insetBy(dx: -24, dy: -16)
    return near.contains(point) ? at : nil
  }
}

/// The colour on the words being read. It repaints the bit of the page under them, so the
/// letters stay crisp with a marker and can take the colour themselves.
private final class MarksView: UIView {
  private var picture: UIImage?
  private var page = CGRect.zero
  private var layers: [(boxes: [CGRect], strength: CGFloat)] = []
  private var look = ReadingLook()

  override init(frame: CGRect) {
    super.init(frame: frame)
    isOpaque = false
    isUserInteractionEnabled = false
    contentMode = .redraw
  }

  required init?(coder: NSCoder) { nil }

  func show(_ layers: [(boxes: [CGRect], strength: CGFloat)], on picture: UIImage?, page: CGRect, look: ReadingLook) {
    self.picture = picture
    self.page = page
    self.look = look
    self.layers = layers
    let area = layers.flatMap(\.boxes).reduce(CGRect.null) { $0.union($1) }
    isHidden = area.isNull || picture == nil
    if !area.isNull { frame = area.insetBy(dx: -4, dy: -4).integral }
    setNeedsDisplay()
  }

  override func draw(_ rect: CGRect) {
    guard let context = UIGraphicsGetCurrentContext(), let picture else { return }
    context.translateBy(x: -frame.minX, y: -frame.minY)
    let grow: CGFloat = look.style == "text" ? 0.5 : 2
    for layer in layers where !layer.boxes.isEmpty {
      context.saveGState()
      let path = UIBezierPath()
      for box in layer.boxes { path.append(UIBezierPath(roundedRect: box.insetBy(dx: -grow, dy: -grow / 2), cornerRadius: grow)) }
      path.addClip()
      picture.draw(in: page)
      look.tint.withAlphaComponent(layer.strength).setFill()
      // lighten: black letters take the colour and white paper stays white
      UIRectFillUsingBlendMode(page, look.style == "text" ? .lighten : .multiply)
      context.restoreGState()
    }
  }
}

private final class PdfPageView: UIView {
  let index: Int
  private let file: PdfFile
  private let picture = UIImageView()
  private let marks = MarksView()
  private var job: DispatchWorkItem?
  private var drawn: (size: CGSize, scale: CGFloat) = (.zero, 0)
  private var shown: (sentence: [Int], word: [Int], look: ReadingLook) = ([], [], ReadingLook())
  var turn: ((Int) -> Bool)?

  init(file: PdfFile, index: Int) {
    self.file = file
    self.index = index
    super.init(frame: .zero)
    backgroundColor = .white
    clipsToBounds = true
    addSubview(picture)
    addSubview(marks)
    isAccessibilityElement = true
    accessibilityLabel = "Page \(index + 1)"
    accessibilityTraits = [.staticText, .causesPageTurn]
  }

  required init?(coder: NSCoder) { nil }

  deinit { job?.cancel() }

  override func accessibilityScroll(_ direction: UIAccessibilityScrollDirection) -> Bool {
    switch direction {
    case .left, .next: return turn?(1) ?? false
    case .right, .previous: return turn?(-1) ?? false
    default: return false
    }
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    picture.frame = bounds
    if drawn.size != bounds.size { sharpen(1) }
  }

  /// Draws the page again for how far it is zoomed in, within what the phone's memory allows.
  func sharpen(_ zoom: CGFloat) {
    let size = bounds.size
    guard size.width > 1, size.height > 1 else { return }
    let most = (9_000_000 / (size.width * size.height)).squareRoot()
    let scale = min(max(traitCollection.displayScale, 2) * max(zoom, 1), max(most, 1))
    guard drawn.size != size || abs(drawn.scale - scale) > 0.2 else { return }
    drawn = (size, scale)
    job?.cancel()
    job = file.picture(index, size: size, scale: scale) { [weak self] image in
      guard let self, self.drawn.size == size, self.drawn.scale == scale else { return }
      self.picture.image = image
      self.marks.contentScaleFactor = scale
      self.paint()
    }
  }

  func mark(sentence: [Int], word: [Int], look: ReadingLook) {
    guard shown.sentence != sentence || shown.word != word || shown.look != look else { return }
    let before = shown
    shown = (sentence, word, look)
    if touches(before.sentence) || touches(before.word) || touches(sentence) || touches(word) { paint() }
  }

  private func touches(_ marks: [Int]) -> Bool {
    stride(from: 0, to: marks.count, by: 3).contains { marks[$0] == index }
  }

  private func paint() {
    var layers: [(boxes: [CGRect], strength: CGFloat)] = []
    switch shown.look.style {
    case "marker":
      layers = [(file.boxes(shown.sentence, page: index, size: bounds.size), 0.28), (file.boxes(shown.word, page: index, size: bounds.size), 0.85)]
    case "text":
      layers = [(file.boxes(shown.word, page: index, size: bounds.size), 1)]
    default: break
    }
    marks.show(layers, on: picture.image, page: bounds, look: shown.look)
  }

  func character(at point: CGPoint) -> Int? { file.character(index, at: point, size: bounds.size) }
  func boxes(_ marks: [Int]) -> [CGRect] { file.boxes(marks, page: index, size: bounds.size) }
}

/// One page to turn; it can be pinched to look closer.
private final class PdfPageController: UIViewController, UIScrollViewDelegate {
  let index: Int
  let page: PdfPageView
  private let file: PdfFile
  private let zoomer = UIScrollView()
  var zoomed: ((Bool) -> Void)?

  init(file: PdfFile, index: Int) {
    self.file = file
    self.index = index
    page = PdfPageView(file: file, index: index)
    super.init(nibName: nil, bundle: nil)
  }

  required init?(coder: NSCoder) { nil }

  override func loadView() {
    zoomer.backgroundColor = .white
    zoomer.delegate = self
    zoomer.maximumZoomScale = 4
    zoomer.isScrollEnabled = false
    zoomer.showsVerticalScrollIndicator = false
    zoomer.showsHorizontalScrollIndicator = false
    zoomer.contentInsetAdjustmentBehavior = .never
    zoomer.addSubview(page)
    view = zoomer
  }

  override func viewDidLayoutSubviews() {
    super.viewDidLayoutSubviews()
    guard zoomer.zoomScale == 1, zoomer.bounds.width > 1 else { return }
    let (room, own) = (zoomer.bounds.size, file.sizes[index])
    let fit = min(room.width / own.width, room.height / own.height)
    let size = CGSize(width: (own.width * fit).rounded(), height: (own.height * fit).rounded())
    page.frame = CGRect(x: ((room.width - size.width) / 2).rounded(), y: ((room.height - size.height) / 2).rounded(), width: size.width, height: size.height)
    zoomer.contentSize = room
  }

  func viewForZooming(in scrollView: UIScrollView) -> UIView? { page }

  func scrollViewDidZoom(_ scroll: UIScrollView) {
    let near = scroll.zoomScale > 1.01
    scroll.isScrollEnabled = near
    zoomed?(near)
    // keep it in the middle while it is smaller than the screen
    let (room, size) = (scroll.bounds.size, page.frame.size)
    page.center = CGPoint(x: max(room.width, size.width) / 2, y: max(room.height, size.height) / 2)
    scroll.contentSize = CGSize(width: max(room.width, size.width), height: max(room.height, size.height))
  }

  func scrollViewDidEndZooming(_ scroll: UIScrollView, with view: UIView?, atScale scale: CGFloat) { page.sharpen(scale) }
}

/// The original pages of a PDF, scrolled or turned like paper, with the words being read marked
/// on them. It follows the voice until the person moves to another place themselves.
final class PdfBookView: ExpoView, UIPageViewControllerDataSource, UIPageViewControllerDelegate, UIScrollViewDelegate {
  let onPlace = EventDispatcher()
  let onPage = EventDispatcher()
  let onBlank = EventDispatcher()
  let onProblem = EventDispatcher()

  var path = ""
  /// file with the places of the words on scanned pages, or empty
  var scan = ""
  var turns = false
  /// [page, first character, length, ...] of what is being read
  var sentence: [Int] = []
  var word: [Int] = []
  /// where the voice is, also when nothing is marked
  var spot: [Int] = []
  var look = ReadingLook()
  var returns = 0
  /// while the controls are hidden a tap only brings them back
  var quiet = false

  private var file: PdfFile?
  private var opened = ""
  private var built: (path: String, turns: Bool, size: CGSize) = ("", false, .zero)
  private var following = true
  private var seenReturns = 0
  private var shown = -1

  private var pager: UIPageViewController?
  private var turning = false

  private let scroller = UIScrollView()
  private let sheet = UIView()
  private var tops: [CGFloat] = []
  private var onScreen: [Int: PdfPageView] = [:]
  private let gap: CGFloat = 10

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    clipsToBounds = true
    layer.cornerRadius = 14
    layer.cornerCurve = .continuous
    backgroundColor = UIColor(white: 0.13, alpha: 1)
    scroller.delegate = self
    scroller.maximumZoomScale = 4
    scroller.contentInsetAdjustmentBehavior = .never
    scroller.indicatorStyle = .white
    scroller.addSubview(sheet)
    addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(tapped)))
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if let pager { adopt(pager) }
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    sync()
  }

  func sync() {
    if returns != seenReturns {
      seenReturns = returns
      following = true
    }
    if opened != path { open() }
    guard file != nil, bounds.width > 80, bounds.height > 80 else { return }
    if built != (path, turns, bounds.size) {
      if built.path != path { following = true }
      let keep = following ? -1 : shown
      built = (path, turns, bounds.size)
      turns ? buildPager(at: keep) : buildScroller(at: keep)
    }
    mark()
    follow(animated: true)
  }

  private func open() {
    opened = path
    file = nil
    let wanted = path
    guard !wanted.isEmpty else { return }
    let place = { (path: String) in path.hasPrefix("file:") ? URL(string: path) : URL(fileURLWithPath: path) }
    let (url, words) = (place(wanted), scan.isEmpty ? nil : place(scan))
    DispatchQueue.global(qos: .userInitiated).async { [weak self] in
      let file = url.flatMap { PdfFile(url: $0, scan: words) }
      DispatchQueue.main.async {
        guard let self, self.opened == wanted else { return }
        self.file = file
        self.built = ("", false, .zero)
        if file == nil { self.onProblem([:]) } else { self.sync() }
      }
    }
  }

  private var visiblePages: [PdfPageView] {
    turns ? (pager?.viewControllers ?? []).compactMap { ($0 as? PdfPageController)?.page } : Array(onScreen.values)
  }

  private func mark() {
    for page in visiblePages { page.mark(sentence: sentence, word: word, look: look) }
  }

  private func follow(animated: Bool) {
    guard following, let file, let page = spot.first, file.sizes.indices.contains(page) else { return }
    turns ? followByTurning(page, animated: animated) : followByScrolling(page, animated: animated)
  }

  private func report() {
    guard let file, shown >= 0 else { return }
    onPage(["page": shown + 1, "pages": file.sizes.count, "following": following])
  }

  @objc private func tapped(_ tap: UITapGestureRecognizer) {
    guard !turning else { return }
    let at = tap.location(in: self)
    if turns, at.x < 28 { turn(-1); return }
    if turns, at.x > bounds.width - 28 { turn(1); return }
    if !quiet {
      for page in visiblePages {
        let point = tap.location(in: page)
        guard page.bounds.contains(point), let char = page.character(at: point) else { continue }
        following = true
        onPlace(["page": page.index, "char": char])
        return
      }
    }
    onBlank([:])
  }

  // MARK: - Scrolling

  private func buildScroller(at page: Int) {
    guard let file else { return }
    if let pager {
      pager.willMove(toParent: nil)
      pager.view.removeFromSuperview()
      pager.removeFromParent()
      self.pager = nil
    }
    onScreen.values.forEach { $0.removeFromSuperview() }
    onScreen = [:]
    turning = false
    if scroller.superview == nil { addSubview(scroller) }
    scroller.zoomScale = 1
    scroller.frame = bounds
    var y: CGFloat = 0
    tops = file.sizes.indices.map { i in
      defer { y += file.height(i, width: bounds.width) + gap }
      return y
    }
    sheet.frame = CGRect(x: 0, y: 0, width: bounds.width, height: max(y - gap, 1))
    scroller.contentSize = sheet.frame.size
    shown = -1
    if page >= 0 { scroller.contentOffset.y = min(tops[page], lowest) }
    fillScreen()
    follow(animated: false)
  }

  private var lowest: CGFloat { max(0, scroller.contentSize.height - scroller.bounds.height) }

  private func pageAt(_ y: CGFloat) -> Int {
    var (low, high) = (0, max(tops.count - 1, 0))
    while low < high {
      let mid = (low + high + 1) / 2
      if tops[mid] <= y { low = mid } else { high = mid - 1 }
    }
    return low
  }

  /// Keeps only the pages on screen and the next ones, since each is a large picture.
  private func fillScreen() {
    guard !turns, let file, !tops.isEmpty else { return }
    let zoom = scroller.zoomScale
    let (top, height) = (scroller.contentOffset.y / zoom, scroller.bounds.height / zoom)
    let wanted = pageAt(max(0, top - height * 0.4))...pageAt(top + height * 1.4)
    for (i, page) in onScreen where !wanted.contains(i) {
      page.removeFromSuperview()
      onScreen[i] = nil
    }
    for i in wanted where onScreen[i] == nil {
      let page = PdfPageView(file: file, index: i)
      page.frame = CGRect(x: 0, y: tops[i], width: bounds.width, height: file.height(i, width: bounds.width))
      page.mark(sentence: sentence, word: word, look: look)
      sheet.addSubview(page)
      onScreen[i] = page
    }
    let now = pageAt(top + height * 0.35)
    if now != shown {
      shown = now
      report()
    }
  }

  private func followByScrolling(_ page: Int, animated: Bool) {
    guard let file, tops.indices.contains(page), !scroller.isTracking, !scroller.isDecelerating, !scroller.isZooming else { return }
    let size = CGSize(width: bounds.width, height: file.height(page, width: bounds.width))
    let line = file.boxes(spot, page: page, size: size).first
    let zoom = scroller.zoomScale
    let y = (tops[page] + (line?.minY ?? 0)) * zoom
    let (top, height) = (scroller.contentOffset.y, scroller.bounds.height)
    // it moves only when the voice leaves the comfortable middle of the screen
    guard y < top + height * 0.12 || y > top + height * 0.68 else { return }
    var to = CGPoint(x: scroller.contentOffset.x, y: min(max(0, y - height * 0.25), lowest))
    if zoom > 1.01, let line {
      to.x = min(max(0, line.minX * zoom - 24), max(0, scroller.contentSize.width - scroller.bounds.width))
    }
    let near = abs(to.y - top) < height * 2
    scroller.setContentOffset(to, animated: animated && near && !UIAccessibility.isReduceMotionEnabled)
    fillScreen()
  }

  func viewForZooming(in scrollView: UIScrollView) -> UIView? { sheet }
  func scrollViewDidScroll(_ scrollView: UIScrollView) { fillScreen() }

  func scrollViewWillBeginDragging(_ scrollView: UIScrollView) {
    guard following else { return }
    following = false
    report()
  }

  func scrollViewDidEndZooming(_ scrollView: UIScrollView, with view: UIView?, atScale scale: CGFloat) {
    for page in onScreen.values { page.sharpen(scale) }
  }

  // MARK: - Turning pages

  private func buildPager(at page: Int) {
    onScreen.values.forEach { $0.removeFromSuperview() }
    onScreen = [:]
    scroller.removeFromSuperview()
    if pager == nil {
      let new = UIPageViewController(transitionStyle: .pageCurl, navigationOrientation: .horizontal)
      new.dataSource = self
      new.delegate = self
      new.view.backgroundColor = .white
      // a tap picks a sentence instead of turning half a page
      for case let tap as UITapGestureRecognizer in new.gestureRecognizers { tap.isEnabled = false }
      pager = new
    }
    pager?.view.frame = bounds
    turning = false
    shown = -1
    let start = page >= 0 ? page : (spot.first ?? 0)
    show(min(max(start, 0), (file?.sizes.count ?? 1) - 1), animated: false)
  }

  private func controller(_ index: Int) -> PdfPageController? {
    guard let file, file.sizes.indices.contains(index) else { return nil }
    let made = PdfPageController(file: file, index: index)
    made.page.mark(sentence: sentence, word: word, look: look)
    made.page.turn = { [weak self] step in self?.turn(step) ?? false }
    made.zoomed = { [weak self] near in
      // zoomed in, a finger moves the page around instead of turning it
      for case let pan as UIPanGestureRecognizer in self?.pager?.gestureRecognizers ?? [] { pan.isEnabled = !near }
    }
    return made
  }

  private func show(_ index: Int, animated: Bool) {
    guard !turning, let next = controller(index), let pager else { return }
    let forward = index >= shown
    shown = index
    turning = animated
    for case let pan as UIPanGestureRecognizer in pager.gestureRecognizers { pan.isEnabled = true }
    pager.setViewControllers([next], direction: forward ? .forward : .reverse, animated: animated) { [weak self] _ in
      guard animated else { return }
      DispatchQueue.main.async { self?.settled() }
    }
    attach(pager)
    report()
  }

  private func settled() {
    turning = false
    mark()
    follow(animated: true)
  }

  private func followByTurning(_ page: Int, animated: Bool) {
    guard !turning, page != shown else { return }
    show(page, animated: animated && abs(page - shown) == 1 && !UIAccessibility.isReduceMotionEnabled)
  }

  @discardableResult
  private func turn(_ step: Int) -> Bool {
    guard turns, !turning, let file, file.sizes.indices.contains(shown + step) else { return false }
    following = shown + step == spot.first
    show(shown + step, animated: !UIAccessibility.isReduceMotionEnabled)
    return true
  }

  func pageViewController(_ pager: UIPageViewController, viewControllerBefore page: UIViewController) -> UIViewController? {
    (page as? PdfPageController).flatMap { controller($0.index - 1) }
  }

  func pageViewController(_ pager: UIPageViewController, viewControllerAfter page: UIViewController) -> UIViewController? {
    (page as? PdfPageController).flatMap { controller($0.index + 1) }
  }

  func pageViewController(_ pager: UIPageViewController, willTransitionTo pending: [UIViewController]) { turning = true }

  func pageViewController(
    _ pager: UIPageViewController, didFinishAnimating finished: Bool,
    previousViewControllers: [UIViewController], transitionCompleted completed: Bool
  ) {
    if completed, let page = pager.viewControllers?.first as? PdfPageController {
      shown = page.index
      following = shown == spot.first
      report()
    }
    DispatchQueue.main.async { self.settled() }
  }

  func pageViewController(
    _ pager: UIPageViewController, spineLocationFor orientation: UIInterfaceOrientation
  ) -> UIPageViewController.SpineLocation {
    pager.isDoubleSided = false
    return .min
  }
}
