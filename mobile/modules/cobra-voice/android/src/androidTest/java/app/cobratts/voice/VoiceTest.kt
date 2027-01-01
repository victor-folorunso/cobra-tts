package app.cobratts.voice

import android.os.Bundle
import android.util.Log
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader
import com.tom_roush.pdfbox.pdmodel.PDDocument
import org.json.JSONArray
import org.json.JSONObject
import org.junit.AfterClass
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.BeforeClass
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.io.IOException
import java.net.URL
import java.net.URLStreamHandler
import java.util.Locale
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import android.speech.tts.TextToSpeech as PhoneSpeech
import android.speech.tts.UtteranceProgressListener

/**
 * Speaks with both voices, reads PDFs, makes an audiobook and speaks as another app would, on
 * an emulator. .github/workflows/android-check.yml puts the models in /data/local/tmp/cobra.
 */
@RunWith(AndroidJUnit4::class)
class VoiceTest {
  companion object {
    /** Every web address that anything in this process tried to open */
    private val opened = java.util.concurrent.CopyOnWriteArrayList<String>()

    @JvmStatic
    @BeforeClass
    fun watchTheWeb() = URL.setURLStreamHandlerFactory { protocol ->
      if (!protocol.startsWith("http")) null
      else object : URLStreamHandler() {
        override fun openConnection(url: URL) = throw IOException("no web in this test").also { opened += url.toString() }
      }
    }

    @JvmStatic
    @AfterClass
    fun nothingWasReported() {
      VoiceHost.drop()
      Thread.sleep(8_000)
      Log.i("CobraTest", "opened: $opened")
      InstrumentationRegistry.getInstrumentation().sendStatus(0, Bundle().apply { putString("stream", "\nCOBRA web addresses opened: $opened") })
      assertTrue("something reached for the web: $opened", opened.all { it.startsWith("https://127.0.0.1:9/") })
    }
  }

  private val context = InstrumentationRegistry.getInstrumentation().targetContext
  private val given = File("/data/local/tmp/cobra")
  private val out = File(context.getExternalFilesDir(null), "out").apply { mkdirs() }

  private fun say(line: String) {
    Log.i("CobraTest", line)
    InstrumentationRegistry.getInstrumentation().sendStatus(0, Bundle().apply { putString("stream", "\nCOBRA $line") })
  }

  private fun model(kind: String) = File(given, kind)

  private fun speak(kind: String, voice: String, name: String, text: String): File {
    val from = System.nanoTime()
    val speech = VoiceHost.speak(context, model(kind), voice, text)
    val took = (System.nanoTime() - from) / 1e9
    val seconds = speech.samples.size / 24_000.0
    val file = File(out, "$kind-$voice-$name.wav")
    VoiceAudio.writeWav(speech.samples, 0.5, file)
    say("%s %s %s: %.1f s of sound in %.1f s, %d words timed".format(kind, voice, name, seconds, took, speech.words.size))
    if (name.startsWith("semi") || name == "colon") {
      val inside = VoiceAudio.pauses(file).second.filter { it[0] > 0.2 && it[1] < seconds - 0.05 }.map { it[1] - it[0] }
      say("$kind $name pauses: ${inside.map { "%.2f".format(it) }}, words at ${speech.words.map { "%.2f".format(it.from) }}")
      assertTrue("$kind $name stops too long: $inside", inside.all { it < 0.5 })
    }
    assertTrue("$kind $voice $name is only $seconds s", seconds > text.length / 40.0)
    return file
  }

  private val lines = mapOf(
    "comma" to "She opened the door, looked around, and sat down.",
    "quote" to "“Come here,” she said, “and close the door.”",
    "dash" to "The house — old and cold — stood on the hill.",
    "long" to "Mr. Hale had warned her about this, of course; but warnings are easily forgotten when the kettle is on, the rain is falling, and nobody is there to remind you.",
    "number" to "It cost ${'$'}1,250 in 1998, and 3.5 percent more a year later.",
    "price2" to "It cost 1,250 dollars in 1998, and nobody paid it.",
    "price3" to "It cost 1250 dollars in 1998, and nobody paid it.",
    "price4" to "The prices were ${'$'}15, ${'$'}3.99, ${'$'}900, £2,400 and €12,000 that day.",
    "joined" to "The well-known author has a three-year-old son and a part-time job.",
    "joined-said" to "The well known author has a three year old son and a part time job.",
    "special" to "It was a long\u2011term, high\u2010quality plan.",
    "oneside" to "He stopped- and then he left -without a word.",
    "spaced" to "We waited - as always - for the last bus.",
    "endash" to "He opened the box\u2013it was empty.",
    "semi1" to "She was tired; however, she kept walking; the road was long.",
    "semi2" to "We packed bread, milk, and eggs; blankets and pillows; and a small red lamp.",
    "semi3" to "I came; I saw; I left.",
    "semi3c" to "I came, I saw, I left.",
    "cutsemi" to "The rain had been falling since the early morning;",
    "colon" to "There was one rule: never look back.",
    "large" to "About 48,300 people lived there, and 1,250 of them left.",
  )

  @Test
  fun kokoro() {
    val voices = VoiceHost.load(context, model("kokoro"))
    say("kokoro voices: $voices")
    for ((name, text) in lines) speak("kokoro", "af_heart", name, text)
    speak("kokoro", "bm_george", "british", lines.getValue("long"))
    speak("kokoro", "ef_dora", "spanish", "Buenos días. Hoy hace mucho sol y vamos a leer un libro en el jardín, sin prisa y sin ruido.")
    speak("kokoro", "ff_siwis", "french", "Bonjour à tous. Aujourd'hui, il fait beau et nous allons lire un livre dans le jardin, sans bruit.")
    speak("kokoro", "if_sara", "italian", "Buongiorno a tutti. Oggi c'è il sole e leggeremo un libro in giardino, senza fretta e senza rumore.")
    speak("kokoro", "pf_dora", "portuguese", "Bom dia a todos. Hoje faz sol e vamos ler um livro no jardim, sem pressa e sem barulho.")
    speak("kokoro", "em_alex", "spanish", "Hola, soy Alex. Puedo leer tus libros, artículos y notas en voz alta, incluso sin internet.")
    speak("kokoro", "im_nicola", "italian", "Ciao, sono Nicola. Posso leggere i tuoi libri, articoli e appunti ad alta voce, anche senza internet.")
    speak("kokoro", "pm_alex", "portuguese", "Olá, eu sou Alex. Posso ler seus livros, artigos e notas em voz alta, mesmo sem internet.")
  }

  @Test
  fun phonon() {
    say("phonon voices: ${VoiceHost.load(context, model("phonon"))}")
    for ((name, text) in lines) speak("phonon", "freya", name, text)
    speak("phonon", "lukas", "long", lines.getValue("long"))
  }

  /** Every mark and sign, as other apps hand them over (raw) and as Cobra's own reader does (voiced). */
  private fun marks(kind: String, voice: String) {
    VoiceHost.load(context, model(kind))
    val cases = org.json.JSONArray(File(given, "cases.json").readText())
    for (i in 0 until cases.length()) {
      val case = cases.getJSONObject(i)
      val id = case.getString("id")
      if (!id.startsWith("sign-") && !id.startsWith("mark-")) continue
      for (way in listOf("raw", "voiced")) {
        val speech = VoiceHost.speak(context, model(kind), voice, case.getString(way))
        val file = File(out, "$kind-$id-$way.wav")
        VoiceAudio.writeWav(speech.samples, 0.3, file)
        val (seconds, pauses) = VoiceAudio.pauses(file)
        say("$kind $id $way %.2f s pauses [%s]".format(seconds, pauses.joinToString(" ") { "%.2f-%.2f".format(it[0], it[1]) }))
        if (way == "voiced") assertTrue("$kind $id stops too long: $pauses", pauses.all { it[0] < 0.1 || it[1] > seconds - 0.05 || it[1] - it[0] < 0.7 })
      }
    }
  }

  @Test
  fun marksClear() = marks("kokoro", "af_heart")

  @Test
  fun marksQuick() = marks("phonon", "freya")

  @Test
  fun audiobook() {
    val wavs = listOf("comma", "long").map { speak("phonon", "claire", "book-$it", lines.getValue(it)) }
    val made = wavs.sumOf { VoiceAudio.pauses(it).first }
    val parts = (0..1).map { File(out, "part-$it.m4a") }
    parts.forEach { AudiobookFile.encode(wavs, listOf(0.0, 1.0), it) }
    val seconds = AudiobookFile.join(parts, File(out, "book.m4a"))
    say("audiobook: %.2f s from %.2f s of sound".format(seconds, (made + 1) * 2))
    assertEquals((made + 1) * 2, seconds, 0.5)
  }

  @Test
  fun dashes() {
    val said = mapOf(
      "A well-known, three-year\u2011old dog" to "A well known, three year old dog",
      "He stopped- and left -without a word" to "He stopped\u2014 and left \u2014without a word",
      "We waited - as always - for it" to "We waited \u2014 as always \u2014 for it",
      "The pre- and post-war years" to "The pre  and post war years",
      "COVID-19 at -5 degrees, pages 5-10" to "COVID 19 at -5 degrees, pages 5-10",
      "One--two" to "One\u2014 two",
    )
    for ((written, wanted) in said) {
      assertEquals(wanted, Spoken(written).text)
      assertEquals(written.length, wanted.length)
    }
  }

  @Test
  fun signs() {
    val said = mapOf(
      "Bring tea and/or milk at 120 km/h." to "Bring tea and or milk at 120 kilometers per hour.",
      "On 12/31/2026 she got 7/10 and 1/2 a cup." to "On 12, 31, 2026 she got 7 out of 10 and a half a cup.",
      "This is **very** _big_ 🎉 news." to "This is very big news.",
      "Add 2 1/2 cups" to "Add 2 and a half cups",
      "It takes ~50 people, >10 cars and ≥3 days." to "It takes about 50 people, more than 10 cars and at least 3 days.",
      "She is #1 in the #music world." to "She is number 1 in the hashtag music world.",
      "Wait 2½ hours, add ½ cup." to "Wait 2 and a half hours, add a half cup.",
      "It is 50 m² at 20°C, or 68 °F." to "It is 50 square meters at 20 degrees Celsius, or 68 degrees Fahrenheit.",
      "We know 3 × 4 = 12." to "We know 3 times 4 equals 12.",
      "AT&T paid for R&D." to "A.T. and T paid for R and D.",
      "Write to anna@example.com or see https://www.example.com/help." to "Write to anna at example dot com or see example dot com slash help.",
      "The king died.[3] It was the end.Then it began:slowly." to "The king died. It was the end. Then it began: slowly.",
      "Ask him/her at 10:30, 3:1, ${'$'}5/month." to "Ask him or her at 10:30, 3 to 1, ${'$'}5 per month.",
      "See §5, ©2026. He is 5'10\" tall." to "See section 5, copyright 2026. He is 5 foot 10 tall.",
      "It cost ${'$'}1,250 & more." to "It cost 1 thousand 250 dollars and more.",
    )
    for ((written, wanted) in said) assertEquals(wanted, Spoken(written).text)
    // a word after the changes still points at its place in the text of the other app
    val text = "About ~50 people & 2½ dogs came"
    val spoken = Spoken(text)
    val at = spoken.text.indexOf("dogs")
    val (from, to) = spoken.original(at, at + 4)
    assertEquals("dogs", text.substring(from, to))
  }

  @Test
  fun thousands() {
    val text = "It cost ${'$'}1,250 in 1998, not £2,000 or 48,300, and ${'$'}1,500.50 is ${'$'}3,000 million."
    val spoken = Spoken(text)
    assertEquals("It cost 1 thousand 250 dollars in 1998, not 2 thousand pounds or 48,300, and ${'$'}1,500.50 is ${'$'}3,000 million.", spoken.text)
    fun word(said: String) = spoken.text.indexOf(said).let { spoken.original(it, it + said.length) }.let { (from, to) -> text.substring(from, to) }
    assertEquals(listOf("cost", "${'$'}1,250", "${'$'}1,250", "1998", "£2,000", "48,300", "million"), listOf("cost", "thousand", "dollars", "1998", "pounds", "48,300", "million").map(::word))
  }

  @Test
  fun sentences() {
    val text = "Mr. Hale came at 5 p.m. with J. Moss. Dr. No was out. Was he? Yes."
    val found = SystemVoiceService.sentences(text, Locale.US).map { (from, to) -> text.substring(from, to).trim() }
    assertEquals(listOf("Mr. Hale came at 5 p.m. with J. Moss.", "Dr. No was out.", "Was he?", "Yes."), found)
  }

  @Test
  fun pauses() {
    val wav = File(out, "tone.wav")
    val sound = FloatArray(24_000) { if (it in 9_600 until 14_400) 0f else 0.5f }
    VoiceAudio.writeWav(sound, 0.5, wav)
    assertEquals(1.5 to listOf(listOf(0.4, 0.6), listOf(1.0, 1.5)), VoiceAudio.pauses(wav))
  }

  @Test
  fun pdfs() {
    PDFBoxResourceLoader.init(context)
    for (file in File(given, "pdfs").listFiles()!!.filter { it.extension == "pdf" }) {
      val (pages, lines) = PDDocument.load(file).use { PdfText(it).read() }
      say("pdf ${file.name}: ${pages.size} pages, ${lines.sumOf { it.size / 8 }} lines")
      assertTrue(lines.sumOf { it.size } > 200)
      File(out, "${file.nameWithoutExtension}.json").writeText(
        JSONObject().put("pages", JSONArray(pages)).put("lines", JSONArray(lines.map { JSONArray(it) })).toString(),
      )
    }
  }

  /** Android starts Cobra's engine and speaks into a file, the way any other app does. */
  @Test
  fun otherApps() {
    // the model must look like one the app has downloaded
    val folder = File(context.filesDir, "models/phonon").apply { mkdirs() }
    model("phonon").listFiles()!!.forEach { it.copyTo(File(folder, it.name), overwrite = true) }
    File(folder, ".complete").writeText("1")
    SystemVoice.save(context, folder, "freya", listOf("freya", "lukas"))
    val ready = CountDownLatch(1)
    var status = PhoneSpeech.ERROR
    val phone = PhoneSpeech(context, { status = it; ready.countDown() }, context.packageName)
    assertTrue(ready.await(20, TimeUnit.SECONDS))
    assertEquals(PhoneSpeech.SUCCESS, status)
    say("phone voices: ${phone.voices.map { it.name }}; en-US ${phone.isLanguageAvailable(Locale.US)}, de ${phone.isLanguageAvailable(Locale.GERMANY)}")
    assertEquals(PhoneSpeech.LANG_NOT_SUPPORTED, phone.isLanguageAvailable(Locale.GERMANY))
    phone.language = Locale.US
    val length = mutableListOf<Double>()
    for (rate in listOf(1f, 2f)) {
      val done = CountDownLatch(1)
      var failed = false
      phone.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
        override fun onStart(id: String?) {}
        override fun onDone(id: String?) = done.countDown()
        @Deprecated("needed by the class")
        override fun onError(id: String?) {
          failed = true
          done.countDown()
        }
      })
      phone.setSpeechRate(rate)
      val file = File(out, "other-app-$rate.wav")
      assertEquals(PhoneSpeech.SUCCESS, phone.synthesizeToFile("Hello there. ${lines["long"]}", Bundle(), file, "x$rate"))
      assertTrue("nothing after 2 minutes", done.await(120, TimeUnit.SECONDS))
      assertTrue("the engine reported an error", !failed)
      length += VoiceAudio.pauses(file).first
    }
    phone.shutdown()
    say("another app got $length s of sound at 1x and 2x")
    assertTrue(length[0] > 5 && length[1] < length[0] * 0.62)
  }
}
