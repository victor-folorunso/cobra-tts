package app.cobratts.voice

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.speech.tts.TextToSpeech
import java.io.File
import java.util.Locale

/** The voice chosen in Cobra, which other apps get as well. */
internal class SystemVoice(val folder: File, val voice: String, val voices: List<String>) {
  val installed get() = File(folder, ".complete").exists()

  /** The voice for a language (three-letter code, as Android asks), the person's own choice first. */
  fun forLanguage(language: String, country: String): String? {
    val same = (listOf(voice) + voices).filter { localeOf(it).isO3Language == language }
    return same.firstOrNull { country.isEmpty() || localeOf(it).isO3Country == country } ?: same.firstOrNull()
  }

  companion object {
    private fun store(context: Context) = context.getSharedPreferences("cobra.system-voice", Context.MODE_PRIVATE)

    fun save(context: Context, folder: File, voice: String, voices: List<String>) =
      store(context).edit().putString("folder", folder.path).putString("voice", voice).putString("voices", voices.joinToString(",")).apply()

    /** Null until a voice has been set up in Cobra. */
    fun current(context: Context): SystemVoice? {
      val saved = store(context)
      val folder = saved.getString("folder", null) ?: return null
      val voice = saved.getString("voice", null) ?: return null
      return SystemVoice(File(folder), voice, saved.getString("voices", "")!!.split(",").filter { it.isNotEmpty() })
        .takeIf { it.installed }
    }

    /** Kokoro names say the language in their first letter; Phonon speaks American English. */
    fun localeOf(voice: String): Locale {
      if (voice.getOrNull(2) != '_') return Locale.US
      return when (voice[0]) {
        'b' -> Locale.UK
        'e' -> Locale("es", "ES")
        'f' -> Locale.FRANCE
        'h' -> Locale("hi", "IN")
        'i' -> Locale.ITALY
        'j' -> Locale.JAPAN
        'p' -> Locale("pt", "BR")
        'z' -> Locale.CHINA
        else -> Locale.US
      }
    }
  }
}

/** Android asks which languages can be spoken. */
class CheckVoiceActivity : Activity() {
  override fun onCreate(state: Bundle?) {
    super.onCreate(state)
    val voice = SystemVoice.current(this)
    val found = ArrayList(voice?.voices.orEmpty().map { SystemVoice.localeOf(it).run { "$isO3Language-$isO3Country" } }.distinct())
    val missing = if (voice == null) arrayListOf("eng-USA", "eng-GBR") else arrayListOf()
    setResult(
      if (voice == null) TextToSpeech.Engine.CHECK_VOICE_DATA_FAIL else TextToSpeech.Engine.CHECK_VOICE_DATA_PASS,
      Intent()
        .putStringArrayListExtra(TextToSpeech.Engine.EXTRA_AVAILABLE_VOICES, found)
        .putStringArrayListExtra(TextToSpeech.Engine.EXTRA_UNAVAILABLE_VOICES, missing),
    )
    finish()
  }
}

/** The sentence behind "Play" in Android's text-to-speech settings. */
class SampleTextActivity : Activity() {
  override fun onCreate(state: Bundle?) {
    super.onCreate(state)
    val text = when (intent.getStringExtra("language")?.take(2)) {
      "es", "sp" -> "Hola, soy Cobra. Te leo en voz alta."
      "fr" -> "Bonjour, je suis Cobra. Je lis pour vous à voix haute."
      "it" -> "Ciao, sono Cobra. Leggo per te ad alta voce."
      "pt", "po" -> "Olá, eu sou a Cobra. Eu leio em voz alta para você."
      else -> "Hello, I am Cobra. I read to you out loud."
    }
    setResult(TextToSpeech.LANG_AVAILABLE, Intent().putExtra(TextToSpeech.Engine.EXTRA_SAMPLE_TEXT, text))
    finish()
  }
}

/** Voices are downloaded and chosen in Cobra itself. */
class OpenCobraActivity : Activity() {
  override fun onCreate(state: Bundle?) {
    super.onCreate(state)
    packageManager.getLaunchIntentForPackage(packageName)?.let { startActivity(it) }
    finish()
  }
}
