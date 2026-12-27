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
    val locale = locales[voice] ?: throw VoiceError("there is no voice called $voice")
    val spoken = if (locale.startsWith("en")) Spoken(text) else null
    val made = engine.synthesize(spoken?.text ?: text, SynthesisOptions(voice, locale))
    if (made.sampleRateHz != SAMPLE_RATE) throw VoiceError("the voice came at ${made.sampleRateHz} Hz")
    Speech(made.samples, made.wordTimestamps.map {
      val (start, end) = spoken?.original(it.startChar, it.endChar) ?: (it.startChar to it.endChar)
      SpokenWord(start, end, it.startSec)
    })
  }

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
