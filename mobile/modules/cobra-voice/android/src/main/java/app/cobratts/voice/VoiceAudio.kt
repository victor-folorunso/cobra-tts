package app.cobratts.voice

import java.io.File
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.abs

/** Sample-level helpers. Sentences are 24 kHz, 16-bit, mono WAV files with a 44-byte header. */
internal object VoiceAudio {
  const val HEADER = 44
  private const val RATE = VoiceHost.SAMPLE_RATE
  /** 0.012 of full scale. */
  private const val QUIET = 393

  fun pcm(samples: FloatArray, from: Int = 0, to: Int = samples.size): ByteArray {
    val out = ByteBuffer.allocate((to - from) * 2).order(ByteOrder.LITTLE_ENDIAN)
    for (i in from until to) {
      val s = samples[i]
      out.putShort(if (s.isFinite()) (s.coerceIn(-1f, 1f) * 32_767).toInt().toShort() else 0)
    }
    return out.array()
  }

  /** Writes the file under another name first, so a half-written one is never played. */
  fun writeWav(samples: FloatArray, silence: Double, to: File) {
    val quiet = (silence * RATE).toInt().coerceAtLeast(0) * 2
    val sound = pcm(samples)
    val size = sound.size + quiet
    val head = ByteBuffer.allocate(HEADER).order(ByteOrder.LITTLE_ENDIAN)
    head.put("RIFF".toByteArray()).putInt(36 + size).put("WAVEfmt ".toByteArray())
    head.putInt(16).putShort(1).putShort(1).putInt(RATE).putInt(RATE * 2).putShort(2).putShort(16)
    head.put("data".toByteArray()).putInt(size)
    to.parentFile?.mkdirs()
    val part = File(to.path + ".part")
    part.outputStream().buffered().use {
      it.write(head.array())
      it.write(sound)
      it.write(ByteArray(quiet))
    }
    if (!part.renameTo(to)) throw VoiceError("the sentence could not be saved")
  }

  /** The length of a finished sentence and its quiet stretches of 0.07 s or longer, in seconds. */
  fun pauses(wav: File): Pair<Double, List<List<Double>>> {
    val data = ByteBuffer.wrap(wav.readBytes()).order(ByteOrder.LITTLE_ENDIAN)
    val count = maxOf(0, data.capacity() - HEADER) / 2
    val window = RATE / 100
    val windows = count / window
    val found = mutableListOf<List<Double>>()
    var from = -1
    for (i in 0..windows) {
      val quiet = i < windows && (i * window until (i + 1) * window).all { abs(data.getShort(HEADER + it * 2).toInt()) < QUIET }
      if (quiet) {
        if (from < 0) from = i
      } else if (from >= 0) {
        if (i - from >= 7) found += listOf(from / 100.0, if (i < windows) i / 100.0 else count.toDouble() / RATE)
        from = -1
      }
    }
    return count.toDouble() / RATE to found
  }

  /** Keeps the folder of finished sentences under `limitMB`, deleting the oldest first. */
  fun trim(folder: File, limitMB: Int) {
    val files = folder.listFiles()?.filter { it.isFile }?.map { Triple(it, it.length(), it.lastModified()) } ?: return
    val limit = limitMB * 1_048_576L
    var total = files.sumOf { it.second }
    if (total <= limit) return
    for ((file, size) in files.sortedBy { it.third }) {
      if (total <= limit / 2) break
      if (file.delete()) total -= size
    }
  }

  /** The samples of a WAV file as bytes, read piece by piece. */
  fun eachBlock(wav: File, size: Int, use: (ByteArray, Int) -> Unit) = RandomAccessFile(wav, "r").use { file ->
    file.seek(HEADER.toLong())
    val block = ByteArray(size)
    while (true) {
      val n = file.read(block)
      if (n <= 0) break
      use(block, n)
    }
  }
}
