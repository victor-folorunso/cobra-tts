package app.cobratts.voice

import android.media.AudioFormat
import android.speech.tts.SynthesisCallback
import android.speech.tts.SynthesisRequest
import android.speech.tts.TextToSpeech
import android.speech.tts.TextToSpeechService
import android.speech.tts.Voice
import android.util.Log
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.audio.AudioProcessor
import androidx.media3.common.audio.SonicAudioProcessor
import androidx.media3.common.util.UnstableApi
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.text.BreakIterator
import java.util.Locale

/** Cobra as the phone's text-to-speech engine: every app that speaks can use Cobra's voice. */
class SystemVoiceService : TextToSpeechService() {
  @Volatile
  private var stopped = false
  private var language = arrayOf("eng", "USA", "")

  override fun onIsLanguageAvailable(lang: String?, country: String?, variant: String?): Int {
    val voice = SystemVoice.current(this) ?: return TextToSpeech.LANG_MISSING_DATA
    val found = voice.forLanguage(lang.orEmpty(), country.orEmpty()) ?: return TextToSpeech.LANG_NOT_SUPPORTED
    val sameCountry = !country.isNullOrEmpty() && SystemVoice.localeOf(found).isO3Country == country
    return if (sameCountry) TextToSpeech.LANG_COUNTRY_AVAILABLE else TextToSpeech.LANG_AVAILABLE
  }

  override fun onGetLanguage() = language

  override fun onLoadLanguage(lang: String?, country: String?, variant: String?): Int {
    val answer = onIsLanguageAvailable(lang, country, variant)
    if (answer >= TextToSpeech.LANG_AVAILABLE) {
      language = arrayOf(lang.orEmpty(), if (answer == TextToSpeech.LANG_COUNTRY_AVAILABLE) country.orEmpty() else "", "")
    }
    return answer
  }

  override fun onGetVoices(): List<Voice> = SystemVoice.current(this)?.voices.orEmpty().map {
    Voice(it, SystemVoice.localeOf(it), Voice.QUALITY_VERY_HIGH, Voice.LATENCY_NORMAL, false, emptySet())
  }

  override fun onIsValidVoiceName(name: String?): Int =
    if (SystemVoice.current(this)?.voices?.contains(name) == true) TextToSpeech.SUCCESS else TextToSpeech.ERROR

  override fun onLoadVoice(name: String?): Int = onIsValidVoiceName(name)

  override fun onGetDefaultVoiceNameFor(lang: String?, country: String?, variant: String?): String? =
    SystemVoice.current(this)?.forLanguage(lang.orEmpty(), country.orEmpty())

  override fun onStop() {
    stopped = true
  }

  override fun onSynthesizeText(request: SynthesisRequest, callback: SynthesisCallback) {
    stopped = false
    val chosen = SystemVoice.current(this)
    if (chosen == null) {
      callback.error(TextToSpeech.ERROR_NOT_INSTALLED_YET)
      return
    }
    val voice = request.voiceName?.takeIf { it in chosen.voices }
      ?: chosen.forLanguage(request.language.orEmpty(), request.country.orEmpty())
    if (voice == null) {
      callback.error(TextToSpeech.ERROR_INVALID_REQUEST)
      return
    }
    try {
      if (callback.start(VoiceHost.SAMPLE_RATE, AudioFormat.ENCODING_PCM_16BIT, 1) != TextToSpeech.SUCCESS) return
      val text = request.charSequenceText?.toString().orEmpty()
      val sound = Reshaper(request.speechRate / 100f, request.pitch / 100f)
      var frames = 0
      for ((from, to) in sentences(text, SystemVoice.localeOf(voice))) {
        if (stopped) return
        val sentence = text.substring(from, to)
        if (sentence.none { it.isLetterOrDigit() }) continue
        val speech = VoiceHost.speak(this, chosen.folder, voice, sentence)
        for (word in speech.words) {
          callback.rangeStart(frames + (word.from * VoiceHost.SAMPLE_RATE / sound.speed).toInt(), from + word.start, from + word.end)
        }
        val bytes = sound.reshape(VoiceAudio.pcm(speech.samples))
        frames += bytes.size / 2
        for (at in bytes.indices step callback.maxBufferSize) {
          if (stopped) return
          if (callback.audioAvailable(bytes, at, minOf(callback.maxBufferSize, bytes.size - at)) != TextToSpeech.SUCCESS) return
        }
      }
      callback.done()
    } catch (e: Exception) {
      Log.e("CobraVoice", "could not speak", e)
      callback.error(TextToSpeech.ERROR_SYNTHESIS)
    }
  }

  companion object {
    private const val LONGEST = 280

    /** A full stop that Android takes for the end of a sentence: "Mr. Hale", "No. 5", "J. Moss" */
    private val NOT_THE_END = Regex("(?:^|[\\s(\"“‘'])(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|Mt|Gen|Col|Capt|Lt|Sgt|Rev|Hon|vs|No|Nos|Fig|Vol|pp?|[A-HJ-Z])\\.\\s*$")

    /** Where each sentence starts and ends, so that speaking starts after the first one is made. */
    fun sentences(text: String, locale: Locale): List<Pair<Int, Int>> {
      val out = mutableListOf<Pair<Int, Int>>()
      val marks = BreakIterator.getSentenceInstance(locale).apply { setText(text) }
      var from = marks.first()
      var to = marks.next()
      while (to != BreakIterator.DONE) {
        if (to < text.length && NOT_THE_END.containsMatchIn(text.substring(maxOf(from, to - 12), to))) {
          to = marks.next()
          continue
        }
        while (to - from > LONGEST) {
          val piece = text.substring(from, from + LONGEST)
          val comma = piece.indexOfLast { it in ",;:" }
          val cut = (if (comma > LONGEST / 3) comma else piece.lastIndexOf(' ')).takeIf { it > 0 } ?: (LONGEST - 1)
          out += from to from + cut + 1
          from += cut + 1
        }
        out += from to to
        from = to
        to = marks.next()
      }
      return out
    }
  }
}

/** Speaks faster or slower without changing the pitch, and the other way round. */
@OptIn(UnstableApi::class)
internal class Reshaper(speed: Float, pitch: Float) {
  val speed = speed.coerceIn(0.2f, 6f)
  private val pitch = pitch.coerceIn(0.25f, 4f)

  fun reshape(pcm: ByteArray): ByteArray {
    if (speed == 1f && pitch == 1f) return pcm
    val sonic = SonicAudioProcessor()
    sonic.setSpeed(speed)
    sonic.setPitch(pitch)
    sonic.configure(AudioProcessor.AudioFormat(VoiceHost.SAMPLE_RATE, 1, C.ENCODING_PCM_16BIT))
    sonic.flush(AudioProcessor.StreamMetadata.DEFAULT) // starts it
    val input = ByteBuffer.allocateDirect(pcm.size).order(ByteOrder.nativeOrder()).put(pcm)
    input.flip()
    sonic.queueInput(input)
    sonic.queueEndOfStream()
    val out = java.io.ByteArrayOutputStream()
    while (!sonic.isEnded) {
      val made = sonic.output
      if (!made.hasRemaining()) break
      out.write(ByteArray(made.remaining()).also { made.get(it) })
    }
    return out.toByteArray()
  }
}
