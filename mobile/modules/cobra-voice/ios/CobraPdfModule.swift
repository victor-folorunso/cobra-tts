import ExpoModulesCore

/// The original pages of a PDF, with the words being read marked on them.
public class CobraPdfModule: Module {
  public func definition() -> ModuleDefinition {
    Name("CobraPdf")

    View(PdfBookView.self) {
      Events("onPlace", "onPage", "onBlank", "onProblem")

      Prop("file") { (view: PdfBookView, path: String) in view.path = path }
      Prop("scan") { (view: PdfBookView, path: String) in view.scan = path }
      Prop("turns") { (view: PdfBookView, turns: Bool) in view.turns = turns }
      Prop("sentence") { (view: PdfBookView, marks: [Int]) in view.sentence = marks }
      Prop("word") { (view: PdfBookView, marks: [Int]) in view.word = marks }
      Prop("spot") { (view: PdfBookView, spot: [Int]) in view.spot = spot }
      Prop("highlight") { (view: PdfBookView, style: String) in view.look.style = style }
      Prop("highlightColor") { (view: PdfBookView, color: String) in view.look.color = color }
      Prop("returns") { (view: PdfBookView, count: Int) in view.returns = count }
      Prop("quiet") { (view: PdfBookView, quiet: Bool) in view.quiet = quiet }

      OnViewDidUpdateProps { (view: PdfBookView) in view.sync() }
    }
  }
}
