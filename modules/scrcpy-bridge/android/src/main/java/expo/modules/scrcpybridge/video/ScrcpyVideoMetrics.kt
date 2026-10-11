package expo.modules.scrcpybridge.video

import java.util.concurrent.atomic.AtomicLong

internal class ScrcpyVideoMetrics {
  private val receivedFrames = AtomicLong()
  private val decodedFrames = AtomicLong()
  private val queueDrops = AtomicLong()
  private val receivedBytes = AtomicLong()
  private val decodeLatencyNanos = AtomicLong()

  fun receivedFrame(byteCount: Int) {
    receivedFrames.incrementAndGet()
    receivedBytes.addAndGet(byteCount.toLong())
  }

  fun droppedFrames(count: Int = 1) {
    if (count > 0) queueDrops.addAndGet(count.toLong())
  }

  fun decodedFrame(latencyNanos: Long?) {
    decodedFrames.incrementAndGet()
    if (latencyNanos != null && latencyNanos > 0) decodeLatencyNanos.addAndGet(latencyNanos)
  }

  fun snapshot(intervalMs: Long): Map<String, Number> {
    val decoded = decodedFrames.getAndSet(0)
    val totalLatency = decodeLatencyNanos.getAndSet(0)
    return mapOf(
      "intervalMs" to intervalMs,
      "receivedFrames" to receivedFrames.getAndSet(0),
      "decodedFrames" to decoded,
      "queueDrops" to queueDrops.getAndSet(0),
      "receivedBytes" to receivedBytes.getAndSet(0),
      "averageDecodeMs" to if (decoded == 0L) 0.0 else totalLatency.toDouble() / decoded / 1_000_000.0
    )
  }
}
