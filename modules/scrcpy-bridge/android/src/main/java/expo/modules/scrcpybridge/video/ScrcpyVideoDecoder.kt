package expo.modules.scrcpybridge.video

import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaCodecList
import android.media.MediaFormat
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.Process
import android.view.Surface
import kotlinx.coroutines.channels.Channel
import java.io.Closeable
import java.util.ArrayDeque
import java.util.LinkedHashMap
import java.util.concurrent.atomic.AtomicBoolean

internal class ScrcpyVideoDecoder(
  initialInfo: StreamInfo,
  private val videoCodec: ScrcpyVideoCodec,
  initialSurface: Surface,
  private val metrics: ScrcpyVideoMetrics,
  private val preferHardwareDecoder: Boolean,
  private val onDecoderSelected: (fields: Map<String, Any?>) -> Unit,
  private val onError: (code: String, message: String) -> Unit
) : Closeable {
  private val thread = HandlerThread("scrcpy-video-decoder", Process.THREAD_PRIORITY_DISPLAY).apply { start() }
  private val handler = Handler(thread.looper)
  private val queueLock = Any()
  private val packets = ArrayDeque<ScrcpyVideoPacket>()
  private val queueSpaceAvailable = Channel<Unit>(Channel.CONFLATED)
  private val closed = AtomicBoolean(false)
  private val errorReported = AtomicBoolean(false)

  @Volatile private var streamInfo = initialInfo
  @Volatile private var surface: Surface? = initialSurface
  @Volatile private var reconfigurePending = false
  private var codec: MediaCodec? = null
  private var lastCodecConfig: ScrcpyVideoPacket? = null
  // These collections and codec handles are owned by the decoder handler.
  private val availableInputs = ArrayDeque<Int>()
  private val inputTimestamps = LinkedHashMap<Long, FrameTiming>()
  private val renderTimestamps = LinkedHashMap<Long, RenderTiming>()
  private var pendingOutput: PendingOutput? = null
  private var renderPosted = false
  private var lastRenderedPts: Long? = null
  private var drainPosted = false
  private var awaitingKeyFrame = false

  init {
    handler.post {
      try {
        configureDecoder()
      } catch (error: Throwable) {
        reportError(error)
      }
    }
  }

  fun attach(newSurface: Surface) {
    if (closed.get()) return
    handler.post {
      if (closed.get() || !newSurface.isValid) return@post
      val previous = surface
      if (previous === newSurface && codec != null) return@post
      try {
        val currentCodec = codec
        if (currentCodec != null && previous?.isValid == true) {
          try {
            currentCodec.setOutputSurface(newSurface)
            surface = newSurface
          } catch (_: Throwable) {
            surface = newSurface
            configureDecoder()
          }
        } else {
          surface = newSurface
          configureDecoder()
        }
        postDrain()
      } catch (error: Throwable) {
        reportError(error)
      }
    }
  }

  fun detach(oldSurface: Surface) {
    if (closed.get()) return
    handler.post {
      if (surface !== oldSurface) return@post
      surface = null
      synchronized(queueLock) {
        packets.clear()
        awaitingKeyFrame = true
        metrics.queueDepth(0)
      }
      queueSpaceAvailable.trySend(Unit)
      releaseCodec()
    }
  }

  fun updateStreamInfo(info: StreamInfo) {
    if (closed.get()) return
    val dimensionsChanged = streamInfo.width != info.width || streamInfo.height != info.height
    streamInfo = info
    if (!dimensionsChanged) return
    reconfigurePending = true
    synchronized(queueLock) {
      lastCodecConfig = null
      awaitingKeyFrame = false
      packets.clear()
      metrics.queueDepth(0)
    }
    queueSpaceAvailable.trySend(Unit)
    handler.post {
      try {
        releaseCodec()
        configureDecoder()
        reconfigurePending = false
        postDrain()
      } catch (error: Throwable) {
        reportError(error)
      }
    }
  }

  suspend fun queue(packet: ScrcpyVideoPacket) {
    if (closed.get()) return
    if (packet.isCodecConfig) {
      synchronized(queueLock) {
        if (closed.get()) return
        lastCodecConfig = packet
        packets.removeAll { it.isCodecConfig }
        packets.addFirst(packet)
        postDrainLocked()
      }
      return
    }

    val waitStartedNanos = System.nanoTime()
    var waitedForSpace = false
    while (!closed.get()) {
      var discardedUntilKeyFrame = false
      val added = synchronized(queueLock) {
        if (closed.get()) {
          false
        } else if (awaitingKeyFrame && !packet.isKeyFrame) {
          metrics.droppedFrames()
          discardedUntilKeyFrame = true
          false
        } else if (packets.count { !it.isCodecConfig } >= MAX_QUEUED_PACKETS) {
          false
        } else {
          if (packet.isKeyFrame) awaitingKeyFrame = false
          packets.addLast(packet)
          metrics.queueDepth(packets.count { !it.isCodecConfig })
          postDrainLocked()
          true
        }
      }
      if (added) {
        if (waitedForSpace) metrics.queueWaited(System.nanoTime() - waitStartedNanos)
        return
      }
      if (discardedUntilKeyFrame || closed.get()) return
      waitedForSpace = true
      if (queueSpaceAvailable.receiveCatching().isClosed) return
    }
  }

  private fun configureDecoder() {
    if (closed.get()) return
    val outputSurface = surface?.takeIf { it.isValid } ?: return
    releaseCodec()

    val configured = createConfiguredDecoder(outputSurface)
    val created = configured.codec
    val selectedInfo = configured.info
    codec = created
    val hardwareAccelerated: Any = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) selectedInfo.isHardwareAccelerated else "unknown"
    val softwareOnly: Any = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) selectedInfo.isSoftwareOnly else "unknown"
    onDecoderSelected(
      mapOf(
        "codecName" to selectedInfo.name,
        "hardwareAccelerated" to hardwareAccelerated,
        "softwareOnly" to softwareOnly,
        "hardwareRequested" to preferHardwareDecoder,
        "hardwareFallbackReason" to configured.fallbackReason,
        "hardwareFallbackError" to configured.fallbackError,
        "lowLatencySupported" to configured.lowLatencySupported,
        "lowLatencyEnabled" to configured.lowLatencyEnabled,
        "lowLatencyFallbackError" to configured.lowLatencyFallbackError,
        "decoderMode" to "async_latest_frame",
        "mimeType" to videoCodec.mimeType,
        "width" to streamInfo.width,
        "height" to streamInfo.height
      )
    )
    val config = synchronized(queueLock) { lastCodecConfig }
    config?.let {
      synchronized(queueLock) {
        if (packets.none { packet -> packet.isCodecConfig }) packets.addFirst(it)
      }
    }
    postDrain()
  }

  private fun createConfiguredDecoder(
    outputSurface: Surface
  ): ConfiguredDecoder {
    var fallbackReason: String? = null
    var fallbackError: String? = null

    if (preferHardwareDecoder && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      val hardwareDecoders = MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos.filter { info ->
        !info.isEncoder && info.isHardwareAccelerated && info.supportedTypes.any { it.equals(videoCodec.mimeType, ignoreCase = true) }
      }
      var lastHardwareError: Throwable? = null
      for (info in hardwareDecoders) {
        try {
          return startDecoder({ MediaCodec.createByCodecName(info.name) }, outputSurface)
        } catch (error: Throwable) {
          lastHardwareError = error
        }
      }
      fallbackReason = if (hardwareDecoders.isEmpty()) "no_hardware_decoder" else "hardware_decoder_failed"
      fallbackError = lastHardwareError?.let { "${it.javaClass.simpleName}: ${it.message.orEmpty()}".take(180) }
    } else if (preferHardwareDecoder) {
      fallbackReason = "hardware_detection_unavailable"
    }

    return startDecoder({ MediaCodec.createDecoderByType(videoCodec.mimeType) }, outputSurface)
      .copy(fallbackReason = fallbackReason, fallbackError = fallbackError)
  }

  private fun startDecoder(create: () -> MediaCodec, outputSurface: Surface): ConfiguredDecoder {
    var lowLatencyError: String? = null
    for (attempt in 0..1) {
      val candidate = create()
      val info = candidate.codecInfo
      val supportsLowLatency = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && runCatching {
        info.getCapabilitiesForType(videoCodec.mimeType)
          .isFeatureSupported(MediaCodecInfo.CodecCapabilities.FEATURE_LowLatency)
      }.getOrDefault(false)
      val enableLowLatency = supportsLowLatency && attempt == 0
      try {
        val format = MediaFormat.createVideoFormat(videoCodec.mimeType, streamInfo.width, streamInfo.height)
        format.setInteger(MediaFormat.KEY_PRIORITY, 0)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) format.setInteger(MediaFormat.KEY_ALLOW_FRAME_DROP, 1)
        if (enableLowLatency) format.setInteger(MediaFormat.KEY_LOW_LATENCY, 1)
        candidate.setCallback(createCodecCallback(), handler)
        candidate.setOnFrameRenderedListener({ renderedCodec, pts, timeNs ->
          if (renderedCodec === codec && !closed.get()) {
            val timing = renderTimestamps.remove(pts)
            metrics.frameRendered(timeNs, timing?.receivedAtNanos, timing?.releasedAtNanos)
          }
        }, handler)
        candidate.configure(format, outputSurface, null, 0)
        candidate.start()
        return ConfiguredDecoder(candidate, info, lowLatencySupported = supportsLowLatency,
          lowLatencyEnabled = enableLowLatency, lowLatencyFallbackError = lowLatencyError)
      } catch (error: Throwable) {
        runCatching { candidate.release() }
        if (!enableLowLatency) throw error
        lowLatencyError = "${error.javaClass.simpleName}: ${error.message.orEmpty()}".take(180)
      }
    }
    error("No decoder configuration succeeded")
  }

  private data class ConfiguredDecoder(
    val codec: MediaCodec,
    val info: MediaCodecInfo,
    val fallbackReason: String? = null,
    val fallbackError: String? = null,
    val lowLatencySupported: Boolean,
    val lowLatencyEnabled: Boolean,
    val lowLatencyFallbackError: String?
  )

  private fun createCodecCallback(): MediaCodec.Callback = object : MediaCodec.Callback() {
    override fun onInputBufferAvailable(current: MediaCodec, index: Int) {
      if (!isActiveCodec(current)) return
      availableInputs.addLast(index)
      postDrain()
    }

    override fun onOutputBufferAvailable(current: MediaCodec, index: Int, info: MediaCodec.BufferInfo) {
      if (!isActiveCodec(current)) return
      try {
        val timing = inputTimestamps.remove(info.presentationTimeUs)
        val isFrame = info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG == 0 && (timing != null || info.size > 0)
        if (!isFrame) {
          current.releaseOutputBuffer(index, false)
          return
        }
        val now = System.nanoTime()
        metrics.decodedFrame(timing?.let { now - it.submittedAtNanos }, now)
        val alreadyRendered = lastRenderedPts
        val previous = pendingOutput
        if ((alreadyRendered != null && info.presentationTimeUs <= alreadyRendered) ||
          (previous != null && info.presentationTimeUs < previous.presentationTimeUs)) {
          current.releaseOutputBuffer(index, false)
          metrics.droppedOutputFrame()
          return
        }
        previous?.let {
          it.codec.releaseOutputBuffer(it.index, false)
          metrics.droppedOutputFrame()
        }
        pendingOutput = PendingOutput(current, index, info.presentationTimeUs, timing?.receivedAtNanos)
        if (!renderPosted) {
          renderPosted = true
          handler.post {
            renderPosted = false
            renderLatestOutput()
          }
        }
      } catch (error: Throwable) {
        reportError(error)
      }
    }

    override fun onError(current: MediaCodec, error: MediaCodec.CodecException) {
      if (isActiveCodec(current)) reportError(error)
    }

    override fun onOutputFormatChanged(current: MediaCodec, format: MediaFormat) = Unit
  }

  private fun isActiveCodec(current: MediaCodec): Boolean =
    current === codec && !closed.get() && !reconfigurePending && surface?.isValid == true

  private fun drainQueue() {
    try {
      // Yield to output/lifecycle callbacks after a small batch. Never poll or
      // wait for an input buffer on the thread that delivers decoded output.
      repeat(MAX_INPUTS_PER_DRAIN) {
        val current = codec ?: return
        if (!isActiveCodec(current) || availableInputs.isEmpty()) return
        val packet = synchronized(queueLock) {
          packets.pollFirst().also {
            metrics.queueDepth(packets.count { queued -> !queued.isCodecConfig })
          }
        } ?: return
        queueSpaceAvailable.trySend(Unit)
        submitPacket(current, availableInputs.removeFirst(), packet)
      }
    } catch (error: Throwable) {
      reportError(error)
    } finally {
      synchronized(queueLock) { drainPosted = false }
      if (!closed.get() && !reconfigurePending && codec != null && surface?.isValid == true && availableInputs.isNotEmpty() && synchronized(queueLock) { packets.isNotEmpty() }) {
        postDrain()
      }
    }
  }

  private fun submitPacket(currentCodec: MediaCodec, inputIndex: Int, packet: ScrcpyVideoPacket) {
    val inputBuffer = currentCodec.getInputBuffer(inputIndex)
      ?: throw IllegalStateException("MediaCodec returned an empty input buffer")
    inputBuffer.clear()
    if (packet.data.size > inputBuffer.remaining()) {
      currentCodec.queueInputBuffer(inputIndex, 0, 0, packet.presentationTimeUs, 0)
      throw IllegalArgumentException("${videoCodec.label} packet exceeds the decoder input buffer")
    }
    inputBuffer.put(packet.data)
    val flags = if (packet.isCodecConfig) MediaCodec.BUFFER_FLAG_CODEC_CONFIG else 0
    if (!packet.isCodecConfig) {
      val submittedAt = System.nanoTime()
      inputTimestamps[packet.presentationTimeUs] = FrameTiming(packet.receivedAtNanos, submittedAt)
      while (inputTimestamps.size > MAX_TRACKED_INPUT_TIMESTAMPS) {
        inputTimestamps.remove(inputTimestamps.keys.first())
      }
      metrics.inputQueued(submittedAt - packet.receivedAtNanos)
    }
    currentCodec.queueInputBuffer(inputIndex, 0, packet.data.size, packet.presentationTimeUs, flags)
    if (!packet.isCodecConfig) metrics.decoderInputFrame()
  }

  private fun renderLatestOutput() {
    val output = pendingOutput ?: return
    pendingOutput = null
    if (!isActiveCodec(output.codec)) return
    try {
      val now = System.nanoTime()
      renderTimestamps[output.presentationTimeUs] = RenderTiming(output.receivedAtNanos, now)
      while (renderTimestamps.size > MAX_TRACKED_INPUT_TIMESTAMPS) {
        renderTimestamps.remove(renderTimestamps.keys.first())
      }
      // Remote PTS belongs to another clock. Use local time so SurfaceView can
      // present immediately and discard excess frames at the same VSYNC.
      output.codec.releaseOutputBuffer(output.index, now)
      lastRenderedPts = output.presentationTimeUs
      metrics.renderRequested(now)
    } catch (error: Throwable) {
      reportError(error)
    }
  }

  private fun postDrain() {
    synchronized(queueLock) {
      postDrainLocked()
    }
  }

  private fun postDrainLocked() {
    if (closed.get() || drainPosted || packets.isEmpty()) return
    drainPosted = true
    handler.post(::drainQueue)
  }

  private fun releaseCodec() {
    val oldCodec = codec
    codec = null
    pendingOutput = null
    lastRenderedPts = null
    availableInputs.clear()
    inputTimestamps.clear()
    renderTimestamps.clear()
    metrics.resetDecoderPending()
    if (oldCodec != null) {
      runCatching { oldCodec.stop() }
      runCatching { oldCodec.release() }
    }
  }

  private data class FrameTiming(val receivedAtNanos: Long, val submittedAtNanos: Long)
  private data class RenderTiming(val receivedAtNanos: Long?, val releasedAtNanos: Long)
  private data class PendingOutput(val codec: MediaCodec, val index: Int, val presentationTimeUs: Long, val receivedAtNanos: Long?)

  private fun reportError(error: Throwable) {
    if (!errorReported.compareAndSet(false, true)) return
    onError("SCRCPY_DECODE_ERROR", error.message?.take(240) ?: "Falha ao decodificar o vídeo scrcpy.")
    close()
  }

  override fun close() {
    if (!closed.compareAndSet(false, true)) return
    synchronized(queueLock) {
      packets.clear()
      metrics.queueDepth(0)
    }
    queueSpaceAvailable.close()
    handler.post {
      releaseCodec()
      thread.quitSafely()
    }
  }

  private companion object {
    const val MAX_QUEUED_PACKETS = 3
    const val MAX_TRACKED_INPUT_TIMESTAMPS = 256
    const val MAX_INPUTS_PER_DRAIN = 4
  }
}
