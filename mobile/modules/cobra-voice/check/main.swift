import Foundation
import PDFKit

// Runs Cobra's PDF reading and both voices on a Mac: check <work folder> <folder with PDFs>
struct Case: Codable { let id: String; let raw: String; let voiced: String }
setvbuf(stdout, nil, _IONBF, 0)
let work = URL(fileURLWithPath: CommandLine.arguments[1])
let out = work.appendingPathComponent("out")
try FileManager.default.createDirectory(at: out, withIntermediateDirectories: true)

for file in try FileManager.default.contentsOfDirectory(at: URL(fileURLWithPath: CommandLine.arguments[2]), includingPropertiesForKeys: nil) where file.pathExtension == "pdf" {
  let found = PdfLines.read(PDFDocument(url: file)!)
  let name = file.deletingPathExtension().lastPathComponent
  try JSONSerialization.data(withJSONObject: ["pages": found.pages, "lines": found.lines]).write(to: out.appendingPathComponent("\(name).json"))
  print("PDF \(name): \(found.pages.count) pages, \(found.lines.reduce(0) { $0 + $1.count / 8 }) lines")
}

let cases = try JSONDecoder().decode([Case].self, from: Data(contentsOf: work.appendingPathComponent("cases.json")))
func speakAll(_ name: String, _ make: () throws -> VoiceEngine, voice: String) {
  do {
    let engine = try make()
    for c in cases {
      for (kind, text) in [("raw", c.raw), ("voiced", c.voiced)] {
        let samples = try engine.speak(text, voice: voice)
        let wav = out.appendingPathComponent("\(name)-\(c.id)-\(kind).wav")
        try VoiceAudio.writeWAV(samples, to: wav)
        let heard = try VoiceAudio.pauses(inWAV: wav)
        let pauses = heard.pauses.map { String(format: "%.2f-%.2f", $0[0], $0[1]) }.joined(separator: " ")
        if let clear = engine as? KokoroEngine {
          var line = String.UnicodeScalarView()
          line.append(contentsOf: try clear.sounds(text, british: false))
          print("SOUNDS \(c.id) \(kind) \(String(line))")
        }
        print("\(name) \(c.id) \(kind) \(String(format: "%.2f", heard.seconds))s pauses [\(pauses)] | \(text)")
      }
    }
  } catch { print("BROKEN \(name): \(error)") }
}
speakAll("clear", { try KokoroEngine(folder: work.appendingPathComponent("kokoro")) }, voice: "af_heart")
speakAll("quick", { try PhononEngine(folder: work.appendingPathComponent("phonon")) }, voice: "Easton")
print("DONE")
