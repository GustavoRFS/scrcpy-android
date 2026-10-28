package expo.modules.scrcpybridge.audio

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import java.io.Closeable
import java.io.DataInputStream
import java.io.IOException
import java.io.InputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.atomic.AtomicBoolean

/** Plays scrcpy 5.0.1 raw audio entirely on the native worker thread. */
internal class ScrcpyAudioPlayer : Closeable {
  private val closed = AtomicBoolean(false)
  private val trackLock = Any()
  private var track: AudioTrack? = null

  fun play(input: InputStream, onUnavailable: () -> Unit) {
    if (closed.get()) return
    try {
      val frames = DataInputStream(input)
      when (frames.readInt()) {
        0 -> {
          onUnavailable()
          return
        }
        RAW_CODEC_ID -> Unit
        else -> throw AudioPlaybackException("unsupported_codec")
      }
      if (closed.get()) return
      val output = createTrack()
      synchronized(trackLock) {
        if (closed.get()) {
          output.release()
          return
        }
        track = output
        output.play()
      }

      val payload = ByteArray(MAX_PACKET_BYTES)
      val pcm = ByteBuffer.wrap(payload).order(ByteOrder.nativeOrder())
      while (!closed.get()) {
        // Metadata is big endian; PCM payload stays in Android's native byte order.
        val ptsAndFlags = frames.readLong()
        val size = frames.readInt()
        if (ptsAndFlags and PACKET_FLAGS != 0L) {
          throw AudioPlaybackException("invalid_frame_flags")
        }
        if (size !in PCM_FRAME_BYTES..MAX_PACKET_BYTES || size % PCM_FRAME_BYTES != 0) {
          throw AudioPlaybackException("invalid_frame_length")
        }
        frames.readFully(payload, 0, size)
        pcm.clear()
        pcm.limit(size)
        while (pcm.hasRemaining() && !closed.get()) {
          val written = output.write(pcm, pcm.remaining(), AudioTrack.WRITE_BLOCKING)
          if (written <= 0 || written % PCM_FRAME_BYTES != 0) throw AudioPlaybackException("playback_write_failed")
        }
      }
    } finally {
      close()
    }
  }

  private fun createTrack(): AudioTrack {
    val minimumBuffer = AudioTrack.getMinBufferSize(SAMPLE_RATE, AudioFormat.CHANNEL_OUT_STEREO, AudioFormat.ENCODING_PCM_16BIT)
    if (minimumBuffer <= 0) throw AudioPlaybackException("playback_format_unavailable")
    val output = AudioTrack.Builder()
      .setAudioAttributes(
        AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_MEDIA)
          .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
          .build()
      )
      .setAudioFormat(
        AudioFormat.Builder()
          .setSampleRate(SAMPLE_RATE)
          .setChannelMask(AudioFormat.CHANNEL_OUT_STEREO)
          .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
          .build()
      )
      .setTransferMode(AudioTrack.MODE_STREAM)
      .setBufferSizeInBytes(maxOf(minimumBuffer, SAMPLE_RATE * PCM_FRAME_BYTES / 20))
      .build()
    if (output.state != AudioTrack.STATE_INITIALIZED) {
      output.release()
      throw AudioPlaybackException("playback_initialization_failed")
    }
    return output
  }

  override fun close() {
    if (!closed.compareAndSet(false, true)) return
    val output = synchronized(trackLock) { track.also { track = null } }
    // Do not hold trackLock across blocking writes; pause/stop interrupts a pending write.
    runCatching { output?.pause() }
    runCatching { output?.flush() }
    runCatching { output?.stop() }
    runCatching { output?.release() }
  }

  private companion object {
    const val RAW_CODEC_ID = 0x00726177
    const val SAMPLE_RATE = 48_000
    const val PCM_FRAME_BYTES = 4 // stereo, two bytes per sample
    const val MAX_PACKET_BYTES = 64 * 1024
    const val PACKET_FLAGS = -0x2000000000000000L // session/config/keyframe bits
  }
}

internal class AudioPlaybackException(val reason: String) : IOException(reason)
