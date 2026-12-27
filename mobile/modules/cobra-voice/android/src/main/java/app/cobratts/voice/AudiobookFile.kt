package app.cobratts.voice

import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMuxer
import java.io.File
import java.nio.ByteBuffer

/** Turns finished sentences into an .m4a file (AAC, 48 kbit/s), in parts that are joined at the end. */
internal object AudiobookFile {
  private const val RATE = VoiceHost.SAMPLE_RATE
  private const val WAIT_US = 10_000L

  fun encode(wavs: List<File>, gaps: List<Double>, to: File) {
    val part = File(to.path + ".part")
    val format = MediaFormat.createAudioFormat(MediaFormat.MIMETYPE_AUDIO_AAC, RATE, 1).apply {
      setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC)
      setInteger(MediaFormat.KEY_BIT_RATE, 48_000)
      setInteger(MediaFormat.KEY_MAX_INPUT_SIZE, 16_384)
    }
    val codec = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_AUDIO_AAC)
    val muxer = MediaMuxer(part.path, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
    try {
      codec.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
      codec.start()
      Encoder(codec, muxer).run {
        for ((i, wav) in wavs.withIndex()) {
          VoiceAudio.eachBlock(wav, 8192, ::write)
          val gap = ByteArray(((gaps.getOrNull(i) ?: 0.0) * RATE).toInt() * 2)
          for (at in gap.indices step 8192) write(gap, minOf(8192, gap.size - at))
        }
        finish()
      }
      codec.stop()
      muxer.stop()
    } finally {
      codec.release()
      muxer.release()
    }
    if (!part.renameTo(to)) throw VoiceError("the audiobook part could not be saved")
  }

  private class Encoder(private val codec: MediaCodec, private val muxer: MediaMuxer) {
    private val info = MediaCodec.BufferInfo()
    private var track = -1
    private var fed = 0L

    fun write(bytes: ByteArray, size: Int) {
      var at = 0
      while (at < size) {
        val slot = codec.dequeueInputBuffer(WAIT_US)
        if (slot >= 0) {
          val room = codec.getInputBuffer(slot)!!
          val n = minOf(room.remaining() and 1.inv(), size - at)
          room.put(bytes, at, n)
          codec.queueInputBuffer(slot, 0, n, time(), 0)
          fed += n / 2
          at += n
        }
        drain()
      }
    }

    fun finish() {
      while (true) {
        val slot = codec.dequeueInputBuffer(WAIT_US)
        if (slot >= 0) {
          codec.queueInputBuffer(slot, 0, 0, time(), MediaCodec.BUFFER_FLAG_END_OF_STREAM)
          break
        }
        drain()
      }
      while (!drain()) Thread.yield()
    }

    private fun time() = fed * 1_000_000 / RATE

    /** Moves what is encoded into the file; true after the last piece. */
    private fun drain(): Boolean {
      while (true) {
        val slot = codec.dequeueOutputBuffer(info, 0)
        if (slot == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
          track = muxer.addTrack(codec.outputFormat)
          muxer.start()
          continue
        }
        if (slot < 0) return false
        val config = info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG != 0
        if (!config && info.size > 0) muxer.writeSampleData(track, codec.getOutputBuffer(slot)!!, info)
        codec.releaseOutputBuffer(slot, false)
        if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) return true
      }
    }
  }

  /** Puts the parts together without encoding them again; returns the length in seconds. */
  fun join(parts: List<File>, to: File): Double {
    val whole = File(to.path + ".part")
    val muxer = MediaMuxer(whole.path, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
    val block = ByteBuffer.allocate(1 shl 16)
    val info = MediaCodec.BufferInfo()
    // one AAC frame is 1024 samples
    val frameUs = 1024L * 1_000_000 / RATE
    var track = -1
    var next = 0L
    try {
      for (part in parts) {
        val source = MediaExtractor()
        try {
          source.setDataSource(part.path)
          if (track < 0) {
            track = muxer.addTrack(source.getTrackFormat(0))
            muxer.start()
          }
          source.selectTrack(0)
          val start = next
          var first = -1L
          while (true) {
            val size = source.readSampleData(block, 0)
            if (size < 0) break
            if (first < 0) first = source.sampleTime
            val at = start + (source.sampleTime - first)
            info.set(0, size, at, MediaCodec.BUFFER_FLAG_KEY_FRAME)
            muxer.writeSampleData(track, block, info)
            next = at + frameUs
            source.advance()
          }
        } finally {
          source.release()
        }
      }
      muxer.stop()
    } finally {
      muxer.release()
    }
    if (!whole.renameTo(to)) throw VoiceError("the audiobook could not be saved")
    return next / 1e6
  }
}
