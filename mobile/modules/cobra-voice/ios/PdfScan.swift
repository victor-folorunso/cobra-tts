import CoreGraphics
import PDFKit
import Vision

/// Reads a page of a PDF that is only a picture (a scan), with the text recognition of the phone
/// itself. JS (lib/scan.ts) puts the lines it finds in order.
enum PdfScan {
  struct Line {
    let text: String
    /// left, right, top, bottom in points from the top left corner of the page as it is shown
    let box: [Double]
    /// for every word: first character, length, left, right, top, bottom
    let words: [Double]
  }

  /// Long side of the picture that is read, in pixels: small print stays readable.
  private static let detail: CGFloat = 2600

  static func shownSize(_ page: PDFPage) -> CGSize {
    let size = page.bounds(for: .cropBox).size
    return page.rotation % 180 == 0 ? size : CGSize(width: size.height, height: size.width)
  }

  static func read(_ page: PDFPage) throws -> (size: CGSize, lines: [Line]) {
    let size = shownSize(page)
    guard size.width > 1, size.height > 1, let picture = self.picture(of: page, size: size) else { return (size, []) }
    let results: [VNRecognizedTextObservation]
    do {
      results = try recognize(picture, onlyProcessor: false)
    } catch {
      // the graphics chip can be out of reach, as when Cobra is in the background
      results = try recognize(picture, onlyProcessor: true)
    }

    let place = { (box: CGRect) -> [Double] in
      let (width, height) = (Double(size.width), Double(size.height))
      let left = Double(box.minX) * width, right = Double(box.maxX) * width
      let top = (1 - Double(box.maxY)) * height, bottom = (1 - Double(box.minY)) * height
      return [left, right, top, bottom]
    }
    let lines = results.compactMap { found -> Line? in
      guard let best = found.topCandidates(1).first, best.confidence > 0.2 else { return nil }
      let text = best.string
      var words: [Double] = []
      for word in text.split(separator: " ") {
        let range = word.startIndex..<word.endIndex
        let box = (try? best.boundingBox(for: range))??.boundingBox ?? found.boundingBox
        let place16 = NSRange(range, in: text)
        words += [Double(place16.location), Double(place16.length)] + place(box)
      }
      return Line(text: text, box: place(found.boundingBox), words: words)
    }
    return (size, lines)
  }

  private static func recognize(_ picture: CGImage, onlyProcessor: Bool) throws -> [VNRecognizedTextObservation] {
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.usesLanguageCorrection = true
    request.recognitionLanguages = ["en-US"]
    if onlyProcessor {
      for (stage, devices) in try request.supportedComputeStageDevices {
        for device in devices {
          if case .cpu = device { request.setComputeDevice(device, for: stage) }
        }
      }
    }
    try VNImageRequestHandler(cgImage: picture, options: [:]).perform([request])
    return request.results ?? []
  }

  private static func picture(of page: PDFPage, size: CGSize) -> CGImage? {
    let scale = detail / max(size.width, size.height)
    let (width, height) = (Int(size.width * scale), Int(size.height * scale))
    guard width > 0, height > 0,
          let context = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
                                  space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)
    else { return nil }
    context.setFillColor(red: 1, green: 1, blue: 1, alpha: 1)
    context.fill(CGRect(x: 0, y: 0, width: width, height: height))
    context.interpolationQuality = .high
    context.scaleBy(x: scale, y: scale)
    page.draw(with: .cropBox, to: context) // turns the page upright by itself
    return context.makeImage()
  }
}
