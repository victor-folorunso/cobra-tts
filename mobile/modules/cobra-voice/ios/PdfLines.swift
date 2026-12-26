import CoreText
import PDFKit

/// The text of a PDF, and where each line of it is printed. JS (lib/pdf-text.ts) needs that to
/// tell a title or the end of a paragraph from a line that simply reached the edge.
enum PdfLines {
  /// Eight numbers for every line: first character and length in the page's text; left, right,
  /// top and bottom edge in points from the top left corner; type size; 1 when bold.
  static func read(_ pdf: PDFDocument) -> (pages: [String], lines: [[Double]]) {
    var pages: [String] = []
    var lines: [[Double]] = []
    for i in 0..<pdf.pageCount {
      autoreleasepool {
        let page = pdf.page(at: i)
        let text = page?.string ?? ""
        pages.append(text)
        lines.append(page.map { self.lines(of: $0, text: text as NSString) } ?? [])
      }
    }
    return (pages, lines)
  }

  private static func lines(of page: PDFPage, text: NSString) -> [Double] {
    var found: [Double] = []
    let paper = page.bounds(for: .cropBox)
    let styled = page.attributedString
    var next = 0
    while next < text.length {
      var end = 0
      var contentsEnd = 0
      text.getLineStart(nil, end: &end, contentsEnd: &contentsEnd, for: NSRange(location: next, length: 0))
      let range = NSRange(location: next, length: contentsEnd - next)
      next = max(end, next + 1)
      guard range.length > 0, !text.substring(with: range).trimmingCharacters(in: .whitespaces).isEmpty,
            let box = page.selection(for: range)?.bounds(for: page), box.width > 0, box.height > 0
      else { continue }
      let type = self.type(of: range, in: styled)
      found += [
        Double(range.location), Double(range.length),
        box.minX - paper.minX, box.maxX - paper.minX, paper.maxY - box.maxY, paper.maxY - box.minY,
        type.size > 2 ? type.size : box.height * 0.8, type.bold ? 1 : 0,
      ]
    }
    return found
  }

  /// The size and weight most of a line is set in, from a few places in it.
  private static func type(of range: NSRange, in styled: NSAttributedString?) -> (size: Double, bold: Bool) {
    guard let styled, NSMaxRange(range) <= styled.length else { return (0, false) }
    var sizes: [Double: Int] = [:]
    var bold = 0
    var asked = 0
    for i in stride(from: range.location, to: NSMaxRange(range), by: max(1, range.length / 9)) {
      guard let value = styled.attribute(.font, at: i, effectiveRange: nil) else { continue }
      let font = value as! CTFont  // UIFont and NSFont are the same thing
      asked += 1
      sizes[(CTFontGetSize(font) * 2).rounded() / 2, default: 0] += 1
      let name = (CTFontCopyPostScriptName(font) as String).lowercased()
      if CTFontGetSymbolicTraits(font).contains(.boldTrait) || name.contains("bold") || name.contains("black") || name.contains("heavy") { bold += 1 }
    }
    let size = sizes.max { ($0.value, $0.key) < ($1.value, $1.key) }?.key ?? 0
    return (size, bold * 3 > asked * 2)
  }
}
