package app.cobratts.voice

import android.content.Context
import android.net.Uri
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader
import com.tom_roush.pdfbox.io.MemoryUsageSetting
import com.tom_roush.pdfbox.pdmodel.PDDocument
import com.tom_roush.pdfbox.pdmodel.encryption.InvalidPasswordException
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.util.concurrent.Executors

/** Cobra's voices on Android. index.ts describes what each function does. */
class CobraVoiceModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()

  /** One sentence at a time; everything else happens beside it. */
  private val voice = Executors.newSingleThreadExecutor { Thread(it, "cobra-voice") }
  private val files = Executors.newFixedThreadPool(2) { Thread(it, "cobra-files") }

  override fun definition() = ModuleDefinition {
    Name("CobraVoice")
    Events("onExportStopped")

    OnCreate { ExportService.onStopped = { sendEvent("onExportStopped") } }
    OnDestroy {
      ExportService.onStopped = null
      voice.shutdown()
      files.shutdown()
    }

    Function("isSupported") { true }
    Function("isLoaded") { path: String -> VoiceHost.loadedPath == file(path).path }
    // res/xml/cobra_backup*.xml keep the voices out of backups
    Function("excludeFromBackup") { _: String -> true }

    AsyncFunction("reset") { promise: Promise ->
      VoiceHost.epoch.incrementAndGet()
      voice.answer(promise, "E_VOICE") { VoiceHost.drop() }
    }
    AsyncFunction("unload") { promise: Promise -> voice.answer(promise, "E_VOICE") { VoiceHost.drop() } }

    AsyncFunction("load") { _: String, path: String, promise: Promise ->
      voice.answer(promise, "E_LOAD", "Could not load the voice: ") {
        mapOf("voices" to VoiceHost.load(context, file(path)))
      }
    }

    AsyncFunction("synthesize") { _: String, path: String, name: String, text: String, after: Double, out: String, promise: Promise ->
      val asked = VoiceHost.epoch.get()
      voice.execute {
        if (VoiceHost.epoch.get() != asked) {
          promise.reject("E_CANCELLED", "Cobra was reset before this sentence.", null)
          return@execute
        }
        try {
          VoiceHost.load(context, file(path))
        } catch (e: Throwable) {
          promise.reject("E_LOAD", "Could not load the voice: ${e.message}", e)
          return@execute
        }
        try {
          val samples = if (text.any { it.isLetterOrDigit() }) VoiceHost.speak(context, file(path), name, text).samples else FloatArray(0)
          if (VoiceHost.epoch.get() != asked) {
            promise.reject("E_CANCELLED", "Cobra was reset while making this sentence.", null)
            return@execute
          }
          // lines such as "* * *" have nothing to say: a short pause
          VoiceAudio.writeWav(samples, if (samples.isEmpty()) after + 0.4 else after, file(out))
          promise.resolve(null)
        } catch (e: Throwable) {
          promise.reject("E_VOICE", "The voice hit an error on this sentence: ${e.message}", e)
        }
      }
    }

    /** Other apps speak with this voice when Cobra is the phone's text-to-speech engine. */
    Function("setSystemVoice") { path: String, name: String, voices: List<String> ->
      SystemVoice.save(context, file(path), name, voices)
    }

    AsyncFunction("pauses") { path: String, promise: Promise ->
      files.answer(promise, "E_PAUSES") {
        val (seconds, pauses) = VoiceAudio.pauses(file(path))
        mapOf("seconds" to seconds, "pauses" to pauses)
      }
    }
    AsyncFunction("trimAudio") { folder: String, limitMB: Int, promise: Promise ->
      files.answer(promise, "E_FILES") { VoiceAudio.trim(file(folder), limitMB) }
    }

    AsyncFunction("pdfPages") { path: String, promise: Promise ->
      files.answer(promise, "E_PDF") {
        PDFBoxResourceLoader.init(context)
        val memory = MemoryUsageSetting.setupMixed(32L shl 20).setTempDir(context.cacheDir)
        val pdf = try {
          PDDocument.load(file(path), memory)
        } catch (e: InvalidPasswordException) {
          throw VoiceError("This PDF is locked with a password. Save a copy without the password and open that.")
        } catch (e: java.io.IOException) {
          throw VoiceError("This PDF could not be opened. The file may be damaged.")
        }
        val (pages, lines) = pdf.use { PdfText(it).read() }
        mapOf("pages" to pages, "lines" to lines)
      }
    }
    AsyncFunction("scanPage") { _: String, _: Int, promise: Promise ->
      promise.reject("E_SCAN", "Cobra cannot read pictures of pages on Android yet.", null)
    }
    AsyncFunction("endScan") { }
    AsyncFunction("unpack") { _: String, _: String, _: String, promise: Promise ->
      promise.reject("E_UNPACK", "Android voices are not packed.", null)
    }

    Function("beginExport") { title: String, done: Int, total: Int -> ExportService.begin(context, title, done, total) }
    Function("exportProgress") { done: Int, note: String -> ExportService.progress(context, done, note) }
    Function("endExport") { _: Boolean -> ExportService.end(context) }
    AsyncFunction("encodePart") { wavs: List<String>, gaps: List<Double>, out: String, promise: Promise ->
      files.answer(promise, "E_ENCODE") { AudiobookFile.encode(wavs.map(::file), gaps, file(out)) }
    }
    AsyncFunction("joinParts") { parts: List<String>, out: String, _: String, promise: Promise ->
      files.answer(promise, "E_ENCODE") { AudiobookFile.join(parts.map(::file), file(out)) }
    }
  }

  private fun java.util.concurrent.Executor.answer(promise: Promise, code: String, before: String = "", work: () -> Any?) = execute {
    try {
      promise.resolve(work().takeIf { it != Unit })
    } catch (e: Throwable) { // also when memory runs out
      promise.reject(code, before + (e.message ?: e.toString()), e)
    }
  }

  private fun file(path: String) = File(if (path.startsWith("file:")) Uri.parse(path).path!! else path)
}
