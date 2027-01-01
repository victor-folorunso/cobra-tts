package app.cobratts.voice

/**
 * A sentence as the voice should get it. The larger voice reads "$1,250" as "twelve fifty", so
 * thousands are written out ("1 thousand 250 dollars"). Remembers where each part came from.
 * Other apps hand over their text as it is, so hyphens, dashes and signs are put right here too:
 * the larger voice leaves out "~50" and "#1", number and all.
 */
internal class Spoken(written: String) {
  private class Change(val from: Int, val to: Int, val at: Int, val length: Int)

  private val changes = mutableListOf<Change>()
  val text: String

  init {
    val original = dashes(written)
    val out = StringBuilder()
    var done = 0
    val thousands = THOUSANDS.findAll(original).map { found ->
      val (money, thousands, rest) = found.destructured
      found.range to listOfNotNull("$thousands thousand", rest.trimStart('0').ifEmpty { null }, MONEY[money]).joinToString(" ")
    }
    val signs = SIGNS.asSequence().flatMap { (sign, words) ->
      sign.findAll(original).map { found -> found.range to words.replace("{1}", found.groupValues.getOrElse(1) { "" }) }
    }
    // in the order of the text; where two want the same place, the one listed first has it
    val found = mutableListOf<Pair<IntRange, String>>()
    for (one in thousands + signs) if (found.none { it.first.first <= one.first.last && one.first.first <= it.first.last }) found += one
    for ((range, words) in found.sortedBy { it.first.first }) {
      out.append(original, done, range.first)
      done = range.last + 1
      changes += Change(range.first, done, out.length, words.length)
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

    /** What the voices leave out or stumble over, as it is said. {1} is the first group. */
    val SIGNS = listOf(
      Regex("""(?<=\d)\s?km/h\b""") to " kilometers per hour",
      Regex("""(?<=(?<![\d/])\d{1,2})/(?=\d{1,2}/\d{2,4}\b)""") to ", ",
      Regex("""(?<=\d/\d{1,2})/(?=\d{2,4}\b)""") to ", ",
      Regex("""(?<=\d)\s1/2(?![\d/])""") to " and a half",
      Regex("""(?<![\d/])1/2(?![\d/])""") to "a half",
      Regex("""(?<![\d/])1/4(?![\d/])""") to "a quarter",
      Regex("""(?<![\d/])3/4(?![\d/])""") to "three quarters",
      Regex("""(?<![\d/])(\d{1,2})/(?=\d{1,2}(?![\d/]))""") to "{1} out of ",
      Regex("""(?<![\p{L}\d])[*_~]{1,3}(?=\p{L})|(?<=[\p{L}.,!?])[*_~]{1,3}(?![\p{L}\d])""") to "",
      Regex("""\s?[\x{1F000}-\x{1FAFF}\x{2600}-\x{27BF}\x{FE0F}\x{200D}]+""") to "",
      Regex("""\[\d{1,3}]|(?<=\p{L}{3}|[.,;:!?"”’])[¹²³⁴-⁹⁰]+""") to "",
      Regex("""https?://(?:www\.)?|\bwww\.(?=\p{L})""") to "",
      Regex("""(?<=[\w])@(?=\w)""") to " at ",
      Regex("""(?<=\w)\.(?=(?:com|org|net|io|app|dev|edu|gov|co\.uk)\b)""") to " dot ",
      Regex("""(?<=\.(?:com|org|net|io|app|dev|edu|gov))/(?=\w)""") to " slash ",
      Regex("""(?<=\d)\s?½""") to " and a half",
      Regex("""(?<=\d)\s?¼""") to " and a quarter",
      Regex("""(?<=\d)\s?¾""") to " and three quarters",
      Regex("""½""") to "a half",
      Regex("""¼""") to "a quarter",
      Regex("""¾""") to "three quarters",
      Regex("""⅓""") to "a third",
      Regex("""⅔""") to "two thirds",
      Regex("""(?<=\d)['’′]\s?(?=\d{1,2}["”″])""") to " foot ",
      Regex("""(?<=\d['’′]\d{1,2})["”″]""") to "",
      Regex("""(?<=\d['’′]\s\d{1,2})["”″]""") to "",
      Regex("""(?<=\d)\s?km²""") to " square kilometers",
      Regex("""(?<=\d)\s?cm²""") to " square centimeters",
      Regex("""(?<=\d)\s?m²""") to " square meters",
      Regex("""(?<=\d)\s?ft²""") to " square feet",
      Regex("""(?<=\d)\s?cm³""") to " cubic centimeters",
      Regex("""(?<=\d)\s?m³""") to " cubic meters",
      Regex("""²""") to " squared",
      Regex("""³""") to " cubed",
      Regex("""\s?°\s?C\b""") to " degrees Celsius",
      Regex("""\s?°\s?F\b""") to " degrees Fahrenheit",
      Regex("""\s?°""") to " degrees",
      Regex("""[~≈]\s?(?=[\d${'$'}£€])""") to "about ",
      Regex("""(?:≥|>=)\s?(?=[\d${'$'}£€])""") to "at least ",
      Regex("""(?:≤|<=)\s?(?=[\d${'$'}£€])""") to "at most ",
      Regex("""(?<![-=])>\s?(?=[\d${'$'}£€])""") to "more than ",
      Regex("""<\s?(?=[\d${'$'}£€])""") to "less than ",
      Regex("""#(?=\d)""") to "number ",
      Regex("""#(?=\p{L})""") to "hashtag ",
      Regex("""\s?×\s?""") to " times ",
      Regex("""\s?÷\s?""") to " divided by ",
      Regex("""\s?±\s?""") to " plus or minus ",
      Regex("""\s?≠\s?""") to " is not equal to ",
      Regex("""(?<=[\p{L}\d)])\s?=\s?(?=[\p{L}\d(-])""") to " equals ",
      Regex("""\bAT&T\b""") to "A.T. and T",
      Regex("""\s?&\s?""") to " and ",
      Regex("""§{1,2}\s?""") to "section ",
      Regex("""©\s?""") to "copyright ",
      Regex("""(?<=\d)/(?=(?:second|minute|hour|day|night|week|month|year|person|kg)\b)""") to " per ",
      Regex("""\b(s?he|his|him|hers?)/(?=(?:s?he|his|him|hers?)\b)""") to "{1} or ",
      Regex("""(?<=\p{L}{2})/(?=\p{L}{2})""") to " ",
      Regex("""(?<![\d:])(\d{1,3}):(?=\d(?![\d:]))""") to "{1} to ",
      Regex("""\s?[→|]\s?""") to ", ",
      Regex("""(?<=\p{Ll}{2})\.(?=\p{Lu}\p{Ll})""") to ". ",
      Regex("""(?<=\p{Ll}{2}):(?=\p{Ll}{2})""") to ": ",
    )

    val MONEY = mapOf("$" to "dollars", "£" to "pounds", "€" to "euros")
    val THOUSANDS = Regex("([$£€]?)(?<![\\d,.])([1-9]),(\\d{3})(?![\\d,]|\\.\\d|[ -](?:thousand|million|billion|trillion))")
  }
}
