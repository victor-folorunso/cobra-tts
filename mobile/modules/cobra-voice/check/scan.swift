import Foundation
import PDFKit

// Reads PDFs that are only pictures of pages, on a Mac: scan <folder with PDFs> <folder for the results>
@main enum ScanCheck {
  static func main() throws {
    let (from, to) = (URL(fileURLWithPath: CommandLine.arguments[1]), URL(fileURLWithPath: CommandLine.arguments[2]))
    for file in try FileManager.default.contentsOfDirectory(at: from, includingPropertiesForKeys: nil) where file.pathExtension == "pdf" {
      let pdf = PDFDocument(url: file)!
      let name = file.deletingPathExtension().lastPathComponent
      let start = Date()
      let pages = (0..<pdf.pageCount).map { i -> [String: Any] in
        let found: (size: CGSize, lines: [PdfScan.Line])
        do { found = try PdfScan.read(pdf.page(at: i)!) } catch {
          print("page \(i + 1) failed: \(error as NSError)")
          found = (.zero, [])
        }
        return ["width": found.size.width, "height": found.size.height,
                "lines": found.lines.map { ["text": $0.text, "box": $0.box, "words": $0.words] as [String: Any] }]
      }
      try JSONSerialization.data(withJSONObject: pages).write(to: to.appendingPathComponent(name + ".mac.json"))
      let lines = pages.reduce(0) { $0 + ($1["lines"] as! [Any]).count }
      print("SCAN \(name): \(pages.count) pages, \(lines) lines, \(String(format: "%.1f", -start.timeIntervalSinceNow)) s")
      if lines < 18 * pages.count { print("BROKEN \(name)"); exit(1) }
    }
    print("DONE")
  }
}
