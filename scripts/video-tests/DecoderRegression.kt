package expo.modules.scrcpybridge.video

import android.media.MediaCodec
import android.media.MediaFormat
import android.os.EventLoop
import android.os.Build
import android.view.Surface
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.yield

private fun packet(pts: Long, config: Boolean = false) = ScrcpyVideoPacket(pts, config, true, byteArrayOf(1))

fun main() = runBlocking {
  val errors = mutableListOf<String>()
  val selected = mutableListOf<Map<String, Any?>>()
  val metrics = ScrcpyVideoMetrics()
  val surface = Surface()
  val decoder = ScrcpyVideoDecoder(StreamInfo(720, 1280), ScrcpyVideoCodec.H264, surface, metrics, true,
    { selected.add(it) }, { _, message -> errors.add(message) })
  EventLoop.drain()
  val codec = MediaCodec.instances.last()
  check(codec.format?.values?.get(MediaFormat.KEY_ALLOW_FRAME_DROP) == 1)
  check(codec.format?.values?.get(MediaFormat.KEY_PRIORITY) == 0)
  decoder.queue(packet(0, config = true))
  decoder.queue(packet(100_000))
  EventLoop.drain()
  codec.signalOutput(1, 100_000)
  EventLoop.drain()
  check(codec.releases.any { it.index == 1 && it.render }) {
    "A decoded frame must be rendered without another network packet"
  }
  check(codec.releases.last().timeNs != null) { "Rendering must use the controller clock" }

  decoder.queue(packet(200_000)); decoder.queue(packet(300_000))
  EventLoop.drain()
  codec.signalOutput(2, 200_000); codec.signalOutput(3, 300_000)
  EventLoop.drain()
  check(codec.releases.single { it.index == 2 }.render == false) { "A burst must replace the older pending frame" }
  check(codec.releases.single { it.index == 3 }.render) { "The newest decoded frame must be presented" }
  codec.signalRendered(300_000, System.nanoTime())
  EventLoop.drain()
  check(errors.isEmpty()) { errors.toString() }
  check(selected.last()["lowLatencyEnabled"] == true) { "Supported low latency must be requested" }
  val snapshot = metrics.snapshot(1000)
  check(snapshot["outputDrops"] == 1L)
  check(snapshot["frameRenderCallbacks"] == 1L)

  decoder.updateStreamInfo(StreamInfo(1280, 720)); EventLoop.drain()
  val replacement = MediaCodec.instances.last()
  codec.signalInput(5); codec.signalOutput(9, 400_000); EventLoop.drain()
  check(replacement.inputs.isEmpty()) { "Callbacks from a released decoder must be ignored" }
  decoder.close(); EventLoop.drain()
  check(replacement.released)

  MediaCodec.rejectLowLatency = true
  val fallback = ScrcpyVideoDecoder(StreamInfo(720, 1280), ScrcpyVideoCodec.H265, Surface(), ScrcpyVideoMetrics(), true,
    { selected.add(it) }, { _, message -> errors.add(message) })
  EventLoop.drain()
  check(selected.last()["lowLatencyEnabled"] == false) { "Rejected low latency must retry normal decoding" }
  check(errors.isEmpty()) { "Optional low latency must not break connection: $errors" }
  fallback.close(); EventLoop.drain()

  Build.VERSION.SDK_INT = 29
  MediaCodec.rejectLowLatency = false
  val api29 = ScrcpyVideoDecoder(StreamInfo(720, 1280), ScrcpyVideoCodec.H265, Surface(), ScrcpyVideoMetrics(), true,
    { selected.add(it) }, { _, message -> errors.add(message) })
  EventLoop.drain()
  check(MediaCodec.instances.last().format?.values?.containsKey(MediaFormat.KEY_ALLOW_FRAME_DROP) == false) {
    "Android 10 codecs must not receive an option introduced in Android 12"
  }
  check(selected.last()["lowLatencySupported"] == false)
  api29.close(); EventLoop.drain()
  Build.VERSION.SDK_INT = 36

  MediaCodec.autoInput = false
  MediaCodec.rejectLowLatency = false
  val boundedMetrics = ScrcpyVideoMetrics()
  val bounded = ScrcpyVideoDecoder(StreamInfo(720, 1280), ScrcpyVideoCodec.H264, Surface(), boundedMetrics, false,
    {}, { _, message -> errors.add(message) })
  EventLoop.drain()
  val boundedCodec = MediaCodec.instances.last()
  bounded.queue(packet(10)); boundedCodec.signalInput(0); EventLoop.drain()
  bounded.queue(packet(20)); bounded.queue(packet(30)); bounded.queue(packet(40))
  val waiting = launch(start = CoroutineStart.UNDISPATCHED) { bounded.queue(packet(50)) }
  EventLoop.drain()
  check(!waiting.isCompleted) { "A full input queue must bound memory" }
  boundedCodec.signalOutput(10, 10); EventLoop.drain()
  check(boundedCodec.releases.any { it.index == 10 && it.render }) {
    "Output must remain responsive while input is backpressured"
  }
  boundedCodec.signalInput(0); EventLoop.drain(); yield()
  check(waiting.isCompleted) { "A new input buffer must resume the receiver" }
  val waitingOnClose = launch(start = CoroutineStart.UNDISPATCHED) { bounded.queue(packet(60)) }
  check(!waitingOnClose.isCompleted)
  bounded.close(); EventLoop.drain(); yield()
  check(waitingOnClose.isCompleted) { "Closing must release a suspended receiver" }
  check(boundedCodec.inputs.map { it.pts } == listOf(10L, 20L)) { "Encoded frame order must be preserved" }
  check(errors.isEmpty()) { errors.toString() }

  val transport = ScrcpyVideoMetrics()
  transport.packetReceived(packet(1_000_000).copy(receivedAtNanos = 10_000_000_000L))
  transport.packetReceived(packet(1_033_000).copy(receivedAtNanos = 10_533_000_000L))
  val lag = transport.timingSnapshot(1000, 10_600_000_000L)
  check(lag["relativeTransportLagMs"] == 500.0) { "Clock offset must be excluded from transport lag" }
  check(lag["timeSinceLastReceiveMs"] == 67.0)
  transport.resetTransportTimeline()
  transport.packetReceived(packet(0).copy(receivedAtNanos = 20_000_000_000L))
  check(transport.timingSnapshot(1000)["relativeTransportLagMs"] == 0.0) { "A new stream needs a new clock baseline" }
  println("PASS: independent output; latest frame; local clock; render metrics; stale callbacks; low-latency fallback; API-level options; bounded queue; resume/close; transport clock offset/reset")
}
