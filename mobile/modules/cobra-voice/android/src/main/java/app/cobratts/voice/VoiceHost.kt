package app.cobratts.voice

import android.content.Context
import com.google.mediapipe.tasks.audio.texttospeech.SynthesisOptions
import com.google.mediapipe.tasks.audio.texttospeech.TextToSpeech
import com.google.mediapipe.tasks.audio.texttospeech.TextToSpeechOptions
import com.google.mediapipe.tasks.core.BaseOptions
import com.google.mediapipe.tasks.core.Delegate
import java.io.File
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.locks.ReentrantLock
import kotlin.concurrent.withLock

internal class VoiceError(message: String) : Exception(message)

/** A spoken word: its characters in the text, and when it is said (seconds). */
internal class SpokenWord(val start: Int, val end: Int, val from: Float)

internal class Speech(val samples: FloatArray, val words: List<SpokenWord>)

/**
 * The voice model in memory, shared by the Cobra app and by other apps that use Cobra as the
 * phone's voice. A model speaks one sentence at a time and only one fits in memory.
 */
internal object VoiceHost {
  const val SAMPLE_RATE = 24_000
  /** Other apps can keep Cobra's voice connected for hours: free the memory when nobody speaks. */
  private const val IDLE_MINUTES = 10L

  /** Bumped by Settings > Reset: sentences asked for before it are dropped. */
  val epoch = AtomicInteger()

  @Volatile
  var loadedPath: String? = null
    private set

  private val lock = ReentrantLock(true)
  private var engine: TextToSpeech? = null
  private var locales: Map<String, String> = emptyMap()

  private val timer = Executors.newSingleThreadScheduledExecutor { Thread(it, "cobra-idle").apply { isDaemon = true } }
  private var idle: ScheduledFuture<*>? = null

  /** Loads the model in `folder` unless it is in memory already; returns the names of its voices. */
  fun load(context: Context, folder: File): List<String> = lock.withLock {
    ready(context, folder)
    locales.keys.sorted()
  }

  fun speak(context: Context, folder: File, voice: String, text: String): Speech = lock.withLock {
    val engine = ready(context, folder)
    // a line of stars or dashes has nothing to say
    if (text.none { it.isLetterOrDigit() }) return Speech(FloatArray(SAMPLE_RATE / 5), emptyList())
    val locale = locales[voice] ?: throw VoiceError("there is no voice called $voice")
    val spoken = if (locale.startsWith("en")) Spoken(text) else null
    val made = engine.synthesize(spoken?.text ?: text, SynthesisOptions(voice, locale))
    if (made.sampleRateHz != SAMPLE_RATE) throw VoiceError("the voice came at ${made.sampleRateHz} Hz")
    val words = made.wordTimestamps.map { SpokenWord(it.startChar, it.endChar, it.startSec) }
    val even = evenPauses(spoken?.text ?: text, Speech(made.samples, words))
    if (spoken == null) even
    else Speech(even.samples, even.words.map { spoken.original(it.start, it.end).let { (start, end) -> SpokenWord(start, end, it.from) } })
  }

  /**
   * Both voices stop at ";" and ":" for as long as at the end of a sentence: takes out what is too
   * much. It goes by the silence alone, since the times of the words can be a second off there.
   */
  private fun evenPauses(text: String, speech: Speech): Speech {
    val inside = text.trim().dropLastWhile { !it.isLetterOrDigit() }
    val step = SAMPLE_RATE / 100
    // in hundredths of a second; "Wait. Who is there?" may take longer
    val longest = if (STOP.containsMatchIn(inside)) 50 else 30
    val cuts = mutableListOf<IntRange>()
    var from = 0
    // the silence before the first word and after the last one stay as they are
    for (i in 0 until speech.samples.size / step) {
      if ((i * step until (i + 1) * step).all { kotlin.math.abs(speech.samples[it]) < 0.02f }) continue
      if (from > 0 && i - from > longest) cuts += (from + longest / 2) * step until (i - longest / 2) * step
      from = i + 1
    }
    if (cuts.isEmpty()) return speech
    val samples = FloatArray(speech.samples.size - cuts.sumOf { it.count() })
    var read = 0
    var write = 0
    for (cut in cuts + listOf(speech.samples.size until speech.samples.size)) {
      speech.samples.copyInto(samples, write, read, cut.first)
      write += cut.first - read
      read = cut.last + 1
    }
    return Speech(samples, speech.words.map { w ->
      val at = (w.from * SAMPLE_RATE).toInt()
      SpokenWord(w.start, w.end, w.from - cuts.sumOf { (minOf(at, it.last + 1) - it.first).coerceAtLeast(0) } / SAMPLE_RATE.toFloat())
    })
  }

  private val STOP = Regex("[.!?…—][\"”’)]*\\s")

  fun drop() = lock.withLock {
    engine?.close()
    engine = null
    locales = emptyMap()
    loadedPath = null
  }

  private fun ready(context: Context, folder: File): TextToSpeech {
    idle?.cancel(false)
    idle = timer.schedule({ drop() }, IDLE_MINUTES, TimeUnit.MINUTES)
    engine?.let { if (loadedPath == folder.path) return it }
    drop()
    val model = folder.listFiles()?.firstOrNull { it.name.endsWith(".litertlm") }
      ?: throw VoiceError("the voice's file is missing")
    // The processor, not the graphics chip: every phone computes the same sound with it.
    val base = BaseOptions.builder().setModelAssetPath(model.path).setDelegate(Delegate.CPU).build()
    val cache = File(context.cacheDir, "voice-model").apply { mkdirs() }
    val made = TextToSpeech.create(TextToSpeechOptions(baseOptions = base, cacheDirectory = cache.path))
    engine = made
    locales = made.listVoices().associate { it.voiceId to it.locale }
    loadedPath = folder.path
    return made
  }
}
