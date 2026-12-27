package app.cobratts.voice

import com.tom_roush.pdfbox.pdmodel.PDDocument
import com.tom_roush.pdfbox.text.PDFTextStripper
import com.tom_roush.pdfbox.text.TextPosition
import java.io.StringWriter

/**
 * The text of a PDF, and where each line of it is printed (see lib/pdf-text.ts): eight numbers
 * for every line: first character and length in the page's text; left, right, top and bottom
 * edge in points from the top left corner; type size; 1 when bold.
 */
internal class PdfText(private val pdf: PDDocument) : PDFTextStripper() {
  private val text = StringBuilder()
  private val lines = mutableListOf<Double>()
  private var lineStart = 0
  private val printed = mutableListOf<TextPosition>()

  fun read(): Pair<List<String>, List<List<Double>>> {
    val pages = mutableListOf<String>()
    val places = mutableListOf<List<Double>>()
    for (page in 1..pdf.numberOfPages) {
      text.clear()
      lines.clear()
      printed.clear()
      lineStart = 0
      startPage = page
      endPage = page
      // one unreadable page is no reason to refuse the others
      runCatching { writeText(pdf, StringWriter()) }
      endLine()
      pages += text.trimEnd('\n').toString()
      places += lines.toList()
    }
    return pages to places
  }

  override fun writeString(words: String, positions: List<TextPosition>) {
    text.append(words)
    printed += positions
  }

  override fun writeWordSeparator() {
    text.append(' ')
  }

  override fun writeLineSeparator() = endLine()
  override fun writeParagraphSeparator() = endLine()
  override fun writePageEnd() = endLine()

  private fun endLine() {
    val length = text.length - lineStart
    if (length > 0 && printed.isNotEmpty() && text.substring(lineStart).isNotBlank()) {
      val size = printed.groupingBy { Math.round(it.fontSizeInPt * 2) / 2.0 }.eachCount().maxByOrNull { it.value }!!.key
      val tall = if (size > 2) size else printed.maxOf { it.heightDir } * 1.4
      val base = printed.map { it.yDirAdj }.sorted()[printed.size / 2].toDouble()
      val bold = printed.count(::isBold) * 3 > printed.size * 2
      lines += listOf(
        lineStart.toDouble(), length.toDouble(),
        printed.minOf { it.xDirAdj }.toDouble(), printed.maxOf { it.xDirAdj + it.widthDirAdj }.toDouble(),
        base - tall * 0.8, base + tall * 0.2, tall, if (bold) 1.0 else 0.0,
      )
    }
    if (length > 0) text.append('\n')
    lineStart = text.length
    printed.clear()
  }

  private fun isBold(at: TextPosition): Boolean {
    val font = at.font ?: return false
    val name = font.name?.lowercase().orEmpty()
    return "bold" in name || "black" in name || "heavy" in name || font.fontDescriptor?.isForceBold == true
  }
}
