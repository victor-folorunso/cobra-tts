package app.cobratts.voice

/**
 * A sentence as the voice should get it. The larger voice reads "$1,250" as "twelve fifty", so
 * thousands are written out ("1 thousand 250 dollars"). Remembers where each part came from.
 * Other apps hand over their text as it is, so hyphens and dashes are told apart here too.
 */
internal class Spoken(written: String) {
  private class Change(val from: Int, val to: Int, val at: Int, val length: Int)

  private val changes = mutableListOf<Change>()
  val text: String

  init {
    val original = dashes(written)
    val out = StringBuilder()
    var done = 0
    for (found in THOUSANDS.findAll(original)) {
      val (money, thousands, rest) = found.destructured
      out.append(original, done, found.range.first)
      val words = listOfNotNull("$thousands thousand", rest.trimStart('0').ifEmpty { null }, MONEY[money]).joinToString(" ")
      done = found.range.last + 1
      changes += Change(found.range.first, done, out.length, words.length)
      out.append(words)
    }
    text = out.append(original, done, original.length).toString()
  }

  /** The characters of the original that a word of `text` stands for. */
  fun original(start: Int, end: Int): Pair<Int, Int> {
    var moved = 0
    for (c in changes) {
      if (start < c.at) break
      if (start < c.at + c.length) return c.from to c.to
      moved = c.to - (c.at + c.length)
    }
    return start + moved to end + moved
  }

  private companion object {
    /** Every change here keeps the length, so that each word stays where it was. */
    fun dashes(text: String) = text
      .replace('\u2010', '-').replace('\u2011', '-').replace('\u037E', ';')
      .replace("--", "\u2014 ")
      // "stopped- and", "left -without", "waited - as always"
      .replace(Regex("(?<=[\\p{L},.;:!?])-(?=\\s(?!(?:and|or|to)\\s+\\p{L}+-))|(?<=\\s)[-\u2013](?=[\\s\\p{L}])"), "\u2014")
      // "well-known", "COVID-19"
      .replace(Regex("(?<=\\p{L})-(?=[\\p{L}\\d])|(?<=\\d)-(?=\\p{L})|(?<=\\p{L})-(?=\\s)"), " ")

    val MONEY = mapOf("$" to "dollars", "£" to "pounds", "€" to "euros")
    val THOUSANDS = Regex("([$£€]?)(?<![\\d,.])([1-9]),(\\d{3})(?![\\d,]|\\.\\d|[ -](?:thousand|million|billion|trillion))")
  }
}
