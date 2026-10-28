package android.media

import android.os.Handler
import android.view.Surface
import java.nio.ByteBuffer

class MediaFormat {
  val values = mutableMapOf<String, Any>()
  fun setInteger(key: String, value: Int) { values[key] = value }
  fun getInteger(key: String) = values[key] as Int
  companion object {
    const val KEY_LOW_LATENCY = "low-latency"
    const val KEY_PRIORITY = "priority"
    const val KEY_ALLOW_FRAME_DROP = "allow-frame-drop"
    const val KEY_WIDTH = "width"
    const val KEY_HEIGHT = "height"
    fun createVideoFormat(mime: String, width: Int, height: Int) = MediaFormat().apply {
      values["mime"] = mime; values[KEY_WIDTH] = width; values[KEY_HEIGHT] = height
    }
  }
}

class MediaCodecInfo(val name: String = "fake.hardware.decoder") {
  val isEncoder = false
  val isHardwareAccelerated = true
  val isSoftwareOnly = false
  val supportedTypes = arrayOf("video/avc", "video/hevc")
  fun getCapabilitiesForType(mime: String) = CodecCapabilities()
  class CodecCapabilities {
    fun isFeatureSupported(name: String) = MediaCodec.lowLatencySupported
    companion object { const val FEATURE_LowLatency = "low-latency" }
  }
}

class MediaCodecList(kind: Int) {
  val codecInfos = arrayOf(MediaCodecInfo())
  companion object { const val REGULAR_CODECS = 0 }
}

class MediaCodec {
  data class Release(val index: Int, val render: Boolean, val timeNs: Long?)
  data class Input(val pts: Long, val flags: Int)
  val codecInfo = MediaCodecInfo()
  val name = codecInfo.name
  val inputs = mutableListOf<Input>()
  val releases = mutableListOf<Release>()
  var format: MediaFormat? = null
  var callback: Callback? = null
  private var handler: Handler? = null
  private var renderListener: OnFrameRenderedListener? = null
  private var renderHandler: Handler? = null
  private val syncOutputs = java.util.ArrayDeque<Pair<Int, BufferInfo>>()
  var stopped = false
  var released = false
  fun setCallback(cb: Callback, h: Handler) { callback = cb; handler = h }
  fun setOnFrameRenderedListener(cb: OnFrameRenderedListener?, h: Handler) { renderListener = cb; renderHandler = h }
  fun configure(f: MediaFormat, surface: Surface, crypto: Any?, flags: Int) {
    if (rejectLowLatency && f.values[MediaFormat.KEY_LOW_LATENCY] == 1) error("Low latency rejected")
    format = f
  }
  fun start() { if (autoInput) signalInput(0) }
  fun stop() { stopped = true }
  fun release() { released = true }
  fun setOutputSurface(surface: Surface) = Unit
  fun dequeueInputBuffer(timeout: Long) = 0
  fun getInputBuffer(index: Int) = ByteBuffer.allocate(128 * 1024)
  fun queueInputBuffer(index: Int, offset: Int, size: Int, pts: Long, flags: Int) {
    inputs.add(Input(pts, flags))
    if (autoInput && callback != null) signalInput(index)
  }
  fun dequeueOutputBuffer(info: BufferInfo, timeout: Long): Int {
    val next = syncOutputs.pollFirst() ?: return INFO_TRY_AGAIN_LATER
    info.set(next.second.offset, next.second.size, next.second.presentationTimeUs, next.second.flags)
    return next.first
  }
  fun releaseOutputBuffer(index: Int, render: Boolean) { releases.add(Release(index, render, null)) }
  fun releaseOutputBuffer(index: Int, timeNs: Long) { releases.add(Release(index, true, timeNs)) }
  fun signalInput(index: Int) { handler?.post { callback?.onInputBufferAvailable(this, index) } }
  fun signalOutput(index: Int, pts: Long, size: Int = 1) {
    val info = BufferInfo().apply { set(0, size, pts, 0) }
    if (callback == null) syncOutputs.addLast(index to info)
    else handler?.post { callback?.onOutputBufferAvailable(this, index, info) }
  }
  fun signalRendered(pts: Long, timeNs: Long) { renderHandler?.post { renderListener?.onFrameRendered(this, pts, timeNs) } }
  abstract class Callback {
    abstract fun onInputBufferAvailable(codec: MediaCodec, index: Int)
    abstract fun onOutputBufferAvailable(codec: MediaCodec, index: Int, info: BufferInfo)
    abstract fun onError(codec: MediaCodec, error: CodecException)
    abstract fun onOutputFormatChanged(codec: MediaCodec, format: MediaFormat)
  }
  fun interface OnFrameRenderedListener { fun onFrameRendered(codec: MediaCodec, pts: Long, timeNs: Long) }
  class CodecException : RuntimeException("Fake codec failure") { val diagnosticInfo = "fake" }
  class BufferInfo {
    var offset = 0; var size = 0; var presentationTimeUs = 0L; var flags = 0
    fun set(o: Int, s: Int, pts: Long, f: Int) { offset = o; size = s; presentationTimeUs = pts; flags = f }
  }
  companion object {
    const val BUFFER_FLAG_CODEC_CONFIG = 2
    const val BUFFER_FLAG_END_OF_STREAM = 4
    const val INFO_TRY_AGAIN_LATER = -1
    const val INFO_OUTPUT_FORMAT_CHANGED = -2
    const val INFO_OUTPUT_BUFFERS_CHANGED = -3
    var autoInput = true
    var lowLatencySupported = true
    var rejectLowLatency = false
    val instances = mutableListOf<MediaCodec>()
    fun createByCodecName(name: String) = MediaCodec().also { instances.add(it) }
    fun createDecoderByType(mime: String) = MediaCodec().also { instances.add(it) }
  }
}
