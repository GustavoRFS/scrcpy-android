package expo.modules.scrcpybridge.video

import java.util.concurrent.atomic.AtomicLong

internal class ScrcpyVideoMetrics {
  private val receivedFrames = AtomicLong()
  private val codecConfigPackets = AtomicLong()
  private val receivedKeyFrames = AtomicLong()
  private val decoderInputFrames = AtomicLong()
  private val decodedFrames = AtomicLong()
  private val outputDrops = AtomicLong()
  private val renderRequests = AtomicLong()
  private val frameRenderCallbacks = AtomicLong()
  private val decoderPendingFrames = AtomicLong()
  private val queueDrops = AtomicLong()
  private val receivedBytes = AtomicLong()
  private val decodeLatencyNanos = AtomicLong()
  private val queueWaitNanos = AtomicLong()
  private val currentQueueDepth = AtomicLong()
  private val maxQueueDepth = AtomicLong()
  private val inputQueueLatency = TimingSamples()
  private val decoderOutputLatency = TimingSamples()
  private val receiveToRenderLatency = TimingSamples()
  private val surfaceLatency = TimingSamples()
  private val lastReceiveNanos = AtomicLong()
  private val lastOutputNanos = AtomicLong()
  private val lastRenderRequestNanos = AtomicLong()
  private val maxReceiveGapNanos = AtomicLong()
  private val minimumTransportOffsetUs = AtomicLong(Long.MAX_VALUE)
  private val relativeTransportLagUs = AtomicLong()
  private val maxRelativeTransportLagUs = AtomicLong()

  fun receivedFrame(byteCount: Int) {
    receivedFrames.incrementAndGet()
    receivedBytes.addAndGet(byteCount.toLong())
  }

  fun packetReceived(packet: ScrcpyVideoPacket) {
    if (packet.isCodecConfig) return
    val previous = lastReceiveNanos.getAndSet(packet.receivedAtNanos)
    if (previous > 0) updateMaximum(maxReceiveGapNanos, packet.receivedAtNanos - previous)
    // Only relative growth is measurable without synchronizing the two clocks.
    // The best arrival offset in this stream is the baseline, not zero latency.
    val offsetUs = packet.receivedAtNanos / 1000L - packet.presentationTimeUs
    val baseline = minimumTransportOffsetUs.updateAndGet { minOf(it, offsetUs) }
    val lagUs = (offsetUs - baseline).coerceAtLeast(0)
    relativeTransportLagUs.set(lagUs)
    updateMaximum(maxRelativeTransportLagUs, lagUs)
  }

  fun resetTransportTimeline() {
    minimumTransportOffsetUs.set(Long.MAX_VALUE)
    relativeTransportLagUs.set(0)
    maxRelativeTransportLagUs.set(0)
    lastReceiveNanos.set(0)
  }

  fun codecConfigPacket() {
    codecConfigPackets.incrementAndGet()
  }

  fun receivedKeyFrame() {
    receivedKeyFrames.incrementAndGet()
  }

  fun decoderInputFrame() {
    decoderInputFrames.incrementAndGet()
    decoderPendingFrames.incrementAndGet()
  }

  fun inputQueued(waitNanos: Long) = inputQueueLatency.add(waitNanos)

  fun resetDecoderPending() { decoderPendingFrames.set(0) }

  fun droppedOutputFrame() { outputDrops.incrementAndGet() }

  fun renderRequested(nowNanos: Long) {
    renderRequests.incrementAndGet()
    lastRenderRequestNanos.set(nowNanos)
  }

  fun frameRendered(nowNanos: Long, receivedAtNanos: Long?, releasedAtNanos: Long?) {
    frameRenderCallbacks.incrementAndGet()
    receivedAtNanos?.let { receiveToRenderLatency.add(nowNanos - it) }
    releasedAtNanos?.let { surfaceLatency.add(nowNanos - it) }
  }

  fun queueWaited(waitNanos: Long) {
    if (waitNanos > 0) queueWaitNanos.addAndGet(waitNanos)
  }

  fun queueDepth(depth: Int) {
    val safeDepth = depth.coerceAtLeast(0).toLong()
    currentQueueDepth.set(safeDepth)
    while (true) {
      val previousMax = maxQueueDepth.get()
      if (safeDepth <= previousMax || maxQueueDepth.compareAndSet(previousMax, safeDepth)) return
    }
  }

  fun droppedFrames(count: Int = 1) {
    if (count > 0) queueDrops.addAndGet(count.toLong())
  }

  fun decodedFrame(latencyNanos: Long?, nowNanos: Long = System.nanoTime()) {
    decodedFrames.incrementAndGet()
    decoderPendingFrames.updateAndGet { (it - 1).coerceAtLeast(0) }
    lastOutputNanos.set(nowNanos)
    latencyNanos?.let { decoderOutputLatency.add(it) }
    if (latencyNanos != null && latencyNanos > 0) decodeLatencyNanos.addAndGet(latencyNanos)
  }

  fun snapshot(intervalMs: Long): Map<String, Number> {
    val decoded = decodedFrames.getAndSet(0)
    val totalLatency = decodeLatencyNanos.getAndSet(0)
    return mapOf(
      "intervalMs" to intervalMs,
      "receivedFrames" to receivedFrames.getAndSet(0),
      "codecConfigPackets" to codecConfigPackets.getAndSet(0),
      "receivedKeyFrames" to receivedKeyFrames.getAndSet(0),
      "decoderInputFrames" to decoderInputFrames.getAndSet(0),
      "decodedFrames" to decoded,
      "outputDrops" to outputDrops.getAndSet(0),
      "renderRequests" to renderRequests.getAndSet(0),
      "frameRenderCallbacks" to frameRenderCallbacks.getAndSet(0),
      "queueDrops" to queueDrops.getAndSet(0),
      "queueDepth" to currentQueueDepth.get(),
      "maxQueueDepth" to maxQueueDepth.getAndSet(0),
      "queueBackpressureMs" to queueWaitNanos.getAndSet(0).toDouble() / 1_000_000.0,
      "receivedBytes" to receivedBytes.getAndSet(0),
      "averageDecodeMs" to if (decoded == 0L) 0.0 else totalLatency.toDouble() / decoded / 1_000_000.0
    )
  }

  fun timingSnapshot(intervalMs: Long, nowNanos: Long = System.nanoTime()): Map<String, Number> {
    val queued = inputQueueLatency.snapshot()
    val output = decoderOutputLatency.snapshot()
    val rendered = receiveToRenderLatency.snapshot()
    val surface = surfaceLatency.snapshot()
    return mapOf(
      "intervalMs" to intervalMs,
      "averageInputQueueMs" to queued.first,
      "maxInputQueueMs" to queued.second,
      "averageDecoderOutputMs" to output.first,
      "maxDecoderOutputMs" to output.second,
      "averageReceiveToRenderMs" to rendered.first,
      "maxReceiveToRenderMs" to rendered.second,
      "averageSurfaceMs" to surface.first,
      "maxSurfaceMs" to surface.second,
      "relativeTransportLagMs" to relativeTransportLagUs.get() / 1000.0,
      "maxRelativeTransportLagMs" to maxRelativeTransportLagUs.getAndSet(0) / 1000.0,
      "timeSinceLastReceiveMs" to elapsedMillis(nowNanos, lastReceiveNanos.get()),
      "maxReceiveGapMs" to maxReceiveGapNanos.getAndSet(0) / 1_000_000.0,
      "timeSinceLastOutputMs" to elapsedMillis(nowNanos, lastOutputNanos.get()),
      "timeSinceLastRenderRequestMs" to elapsedMillis(nowNanos, lastRenderRequestNanos.get()),
      "decoderPendingFrames" to decoderPendingFrames.get()
    )
  }

  private fun elapsedMillis(now: Long, previous: Long): Double =
    if (previous == 0L) -1.0 else (now - previous).coerceAtLeast(0) / 1_000_000.0

  private class TimingSamples {
    private var count = 0L
    private var sum = 0L
    private var maximum = 0L

    @Synchronized fun add(nanos: Long) {
      if (nanos < 0) return
      count++
      sum += nanos
      maximum = maxOf(maximum, nanos)
    }

    @Synchronized fun snapshot(): Pair<Double, Double> {
      val result = (if (count == 0L) 0.0 else sum / count.toDouble() / 1_000_000.0) to maximum / 1_000_000.0
      count = 0; sum = 0; maximum = 0
      return result
    }
  }

  private fun updateMaximum(value: AtomicLong, candidate: Long) {
    value.updateAndGet { maxOf(it, candidate) }
  }
}
