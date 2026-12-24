import ExpoModulesCore

/// The book view: pages that turn like paper.
public class CobraPagesModule: Module {
  public func definition() -> ModuleDefinition {
    Name("CobraPages")

    /// Hands over a book's text once, so it does not travel again with every highlighted word.
    Function("setBook") { (id: String, sentences: [String], paragraphs: [Int]) in
      BookText.open = BookText(id: id, sentences: sentences, paragraphs: paragraphs)
    }

    View(PageBookView.self) {
      Events("onSentence", "onPage", "onBlank")

      Prop("book") { (view: PageBookView, id: String) in view.book = id }
      /// [sentence, word start, word end]; the word is -1, -1 when it is not known.
      Prop("place") { (view: PageBookView, place: [Int]) in view.place = place }
      Prop("fontSize") { (view: PageBookView, size: Double) in view.fontSize = size }
      /// Raise it to go back to the place being read.
      Prop("returns") { (view: PageBookView, count: Int) in view.returns = count }

      Prop("highlight") { (view: PageBookView, style: String) in view.look.style = style }
      Prop("highlightColor") { (view: PageBookView, color: String) in view.look.color = color }
      /// While the controls are hidden a tap only brings them back.
      Prop("quiet") { (view: PageBookView, quiet: Bool) in view.quiet = quiet }

      OnViewDidUpdateProps { (view: PageBookView) in view.sync() }
    }
  }
}
