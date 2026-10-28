package expo.modules.scrcpybridge.session

import expo.modules.scrcpybridge.adb.AdbSocketStream
import expo.modules.scrcpybridge.adb.ScrcpyBridgeException
import expo.modules.scrcpybridge.adb.ShellSession
import expo.modules.scrcpybridge.adb.TargetConnection
import expo.modules.scrcpybridge.audio.AudioPlaybackException
import expo.modules.scrcpybridge.audio.ScrcpyAudioPlayer
import expo.modules.scrcpybridge.control.ScrcpyControlSender
import expo.modules.scrcpybridge.control.TouchAction
import expo.modules.scrcpybridge.video.ScrcpyProtocolException
import expo.modules.scrcpybridge.video.ScrcpyProtocolV5
import expo.modules.scrcpybridge.video.ScrcpyVideoDecoder
import expo.modules.scrcpybridge.video.ScrcpyVideoMetrics
import expo.modules.scrcpybridge.video.ScrcpyVideoMessage
import expo.modules.scrcpybridge.video.StreamInfo
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.cancel
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.io.InputStream
import java.io.EOFException
import java.security.SecureRandom
import java.util.Locale
import java.util.concurrent.atomic.AtomicBoolean

interface ScrcpySessionListener {
  fun onStreamInfo(info: StreamInfo, deviceName: String)
  fun onStreamError(code: String, message: String)
  fun onStreamStateChange(state: String)
}

internal class ScrcpySessionManager(
  private val connection: TargetConnection,
  private val serverManager: ScrcpyServerManager,
  private val reportDiagnostic: (level: String, message: String, fields: Map<String, Any?>, sessionId: String?) -> Unit
) {
  private val startStopLock = Mutex()
  private val stateLock = Any()
  private val workerScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
  @Volatile private var activeSession: ActiveSession? = null
  @Volatile private var lastFailure: SessionFailure? = null

  suspend fun start(settings: ScrcpyVideoSettings): String = startStopLock.withLock {
    synchronized(stateLock) {
      if (activeSession != null) {
        throw ScrcpyBridgeException("SESSION_ACTIVE", "A sessão scrcpy atual ainda está ativa.")
      }
    }

    val sessionId = newSessionId()
    val startNanos = System.nanoTime()
    reportDiagnostic("info", "Starting scrcpy session", settingsFields(settings), sessionId)
    var server: ShellSession? = null
    var video: AdbSocketStream? = null
    var audio: AdbSocketStream? = null
    var control: AdbSocketStream? = null
    var logs: ServerLogs? = null
    var logJobs: List<kotlinx.coroutines.Job> = emptyList()
    var serverExit: kotlinx.coroutines.Deferred<Int>? = null
    var pendingSession: ActiveSession? = null

    try {
      val runningServer = serverManager.start(connection, sessionId, settings)
      server = runningServer
      reportDiagnostic("debug", "Scrcpy server started", settingsFields(settings), sessionId)
      val logBuffer = ServerLogs()
      logs = logBuffer
      logJobs = listOf(
        workerScope.launch { runningServer.stdout.copyToLogs(logBuffer) },
        workerScope.launch { runningServer.stderr.copyToLogs(logBuffer) }
      )
      val runningServerExit = workerScope.async { runningServer.awaitExit() }
      serverExit = runningServerExit

      // DesktopConnection accepts the enabled channels in video/audio/control order.
      video = openSocket("scrcpy_$sessionId", "vídeo", runningServerExit, logBuffer)
      audio = openSocket("scrcpy_$sessionId", "áudio", runningServerExit, logBuffer)
      control = openSocket("scrcpy_$sessionId", "controle", runningServerExit, logBuffer)
      currentCoroutineContext().ensureActive()

      val videoSocket = requireNotNull(video)
      val audioSocket = requireNotNull(audio)
      val controlSocket = requireNotNull(control)
      val ready = ActiveSession(
        sessionId,
        runningServer,
        videoSocket,
        audioSocket,
        controlSocket,
        logJobs,
        runningServerExit,
        settings.videoCodec,
        settings.preferHardwareDecoder,
        settings.videoSource,
        settings.cameraZoom,
        settings.audioSource,
        logBuffer,
        ScrcpyVideoMetrics()
      )
      pendingSession = ready
      ready.controlSender = ScrcpyControlSender(controlSocket.output) { error ->
        failSession(ready, "SCRCPY_STREAM_CLOSED", error.message?.take(240) ?: "A conexão de controle foi encerrada.")
      }
      synchronized(stateLock) {
        if (activeSession != null) {
          throw ScrcpyBridgeException("SESSION_ACTIVE", "A sessão scrcpy atual ainda está ativa.")
        }
        activeSession = ready
        lastFailure = null
      }
      ready.audioJob = workerScope.launch(start = CoroutineStart.LAZY) { readAudioStream(ready) }
      ready.audioJob?.start()
      ready.videoJob = workerScope.launch { readVideoStream(ready) }
      ready.serverMonitor = workerScope.launch {
        try {
          runningServerExit.await()
          failSession(ready, "SCRCPY_STREAM_CLOSED", "O servidor scrcpy encerrou a sessão.")
        } catch (_: CancellationException) {
          // Normal when the session is disconnected.
        } catch (_: Throwable) {
          failSession(ready, "SCRCPY_STREAM_CLOSED", "A conexão com o servidor scrcpy foi encerrada.")
        }
      }
      ready.metricsJob = workerScope.launch {
        var previous = System.nanoTime()
        while (!ready.isClosed()) {
          delay(METRICS_INTERVAL_MS)
          val now = System.nanoTime()
          val intervalMs = (now - previous) / 1_000_000L
          val fields = ready.videoMetrics.snapshot(intervalMs)
          previous = now
          reportDiagnostic("debug", "Scrcpy video metrics", fields, sessionId)
          reportDiagnostic("debug", "Scrcpy video timing", ready.videoMetrics.timingSnapshot(intervalMs, now), sessionId)
        }
      }
      reportDiagnostic(
        "info",
        "Scrcpy session connected",
        settingsFields(settings) + ("startupMs" to (System.nanoTime() - startNanos) / 1_000_000L),
        sessionId
      )
      pendingSession = null
      server = null
      video = null
      audio = null
      control = null
      logJobs = emptyList()
      serverExit = null
      sessionId
    } catch (error: CancellationException) {
      closePartialSession(pendingSession)
      closeResources(video, audio, control, server, logJobs, serverExit)
      throw error
    } catch (error: ScrcpyBridgeException) {
      closePartialSession(pendingSession)
      closeResources(video, audio, control, server, logJobs, serverExit)
      throw error
    } catch (_: Throwable) {
      val details = logs?.usefulMessage()
      closePartialSession(pendingSession)
      closeResources(video, audio, control, server, logJobs, serverExit)
      val suffix = details?.let { " Detalhe: $it" }.orEmpty()
      throw ScrcpyBridgeException("SCRCPY_START_FAILED", "Não foi possível abrir os canais de vídeo, áudio e controle.$suffix")
    }
  }

  suspend fun disconnect() = startStopLock.withLock {
    synchronized(stateLock) { activeSession }?.let {
      reportDiagnostic("info", "Scrcpy session disconnected", emptyMap(), it.id)
    }
    closeNow()
  }

  fun closeNow() {
    val session = synchronized(stateLock) {
      activeSession.also {
        activeSession = null
        lastFailure = null
      }
    }
    session?.close()
    workerScope.cancel()
  }

  fun attachSurface(sessionId: String, surface: android.view.Surface, listener: ScrcpySessionListener): Boolean {
    val session = activeSession?.takeIf { it.id == sessionId }
    if (session == null) {
      val failure = lastFailure?.takeIf { it.sessionId == sessionId } ?: return false
      listener.onStreamError(failure.code, failure.message)
      listener.onStreamStateChange("error")
      return true
    }
    session.listener = listener
    session.surfaceGate.set(surface)
    session.decoder?.attach(surface)
    session.streamInfo?.let { listener.onStreamInfo(it, session.deviceName.orEmpty()) }
    listener.onStreamStateChange(session.state)
    return true
  }

  fun detachSurface(sessionId: String, surface: android.view.Surface, listener: ScrcpySessionListener) {
    val session = activeSession?.takeIf { it.id == sessionId } ?: return
    if (session.listener !== listener) return
    session.listener = null
    session.surfaceGate.clear(surface)
    session.decoder?.detach(surface)
  }

  fun sendTouch(sessionId: String, actions: List<TouchAction>) {
    val session = activeSession?.takeIf { it.id == sessionId } ?: return
    session.controlSender?.send(actions)
  }

  fun endSessionFromView(sessionId: String): Boolean {
    val session = synchronized(stateLock) {
      activeSession?.takeIf { it.id == sessionId }?.also {
        activeSession = null
        lastFailure = null
      }
    } ?: return false
    reportDiagnostic("info", "Scrcpy stream view removed", emptyMap(), sessionId)
    session.closeAfterControlDrain()
    workerScope.cancel()
    return true
  }

  private suspend fun openSocket(
    name: String,
    channel: String,
    serverExit: kotlinx.coroutines.Deferred<Int>,
    logs: ServerLogs
  ): AdbSocketStream {
    var lastError: Throwable? = null
    repeat(SOCKET_START_ATTEMPTS) {
      if (serverExit.isCompleted) {
        throw ScrcpyBridgeException(
          "SCRCPY_START_FAILED",
          "O servidor scrcpy encerrou antes de abrir o canal de $channel.${logs.usefulMessage()?.let { " $it" }.orEmpty()}"
        )
      }
      try {
        return connection.openLocalAbstractSocket(name)
      } catch (error: CancellationException) {
        throw error
      } catch (error: Throwable) {
        lastError = error
        delay(SOCKET_RETRY_DELAY_MS)
      }
    }
    val detail = logs.usefulMessage() ?: if (lastError != null) "Verifique se o ADB continua conectado." else ""
    throw ScrcpyBridgeException("SCRCPY_START_FAILED", "Tempo esgotado ao abrir o canal de $channel. $detail".trim())
  }

  private fun newSessionId(): String = String.format(Locale.ROOT, "%08x", secureRandom.nextInt(Int.MAX_VALUE))

  private suspend fun readVideoStream(session: ActiveSession) {
    try {
      val header = ScrcpyProtocolV5.readStreamHeader(session.video.input)
      session.deviceName = header.deviceName
      if (header.codec.serverName != session.selectedVideoCodec) {
        throw ScrcpyProtocolException("O aparelho enviou ${header.codec.label}, diferente do codec selecionado.")
      }
      val initialInfo = ScrcpyProtocolV5.readInitialSession(session.video.input)
      publishStreamInfo(session, initialInfo)
      reportDiagnostic(
        "info",
        "Scrcpy stream metadata received",
        mapOf("width" to initialInfo.width, "height" to initialInfo.height, "codec" to header.codec.serverName),
        session.id
      )

      while (!session.isClosed()) {
        when (val message = ScrcpyProtocolV5.readVideoMessage(session.video.input)) {
          null -> throw EOFException("O fluxo de vídeo foi encerrado pelo aparelho.")
          is ScrcpyVideoMessage.Session -> {
            session.videoMetrics.resetTransportTimeline()
            publishStreamInfo(session, message.info)
          }
          is ScrcpyVideoMessage.Packet -> {
            session.videoMetrics.packetReceived(message.packet)
            var decoder = session.decoder
            if (decoder == null) {
              val surface = session.surfaceGate.awaitSurface()
              currentCoroutineContext().ensureActive()
              decoder = synchronized(session.decoderLock) {
                session.decoder ?: ScrcpyVideoDecoder(
                  session.streamInfo ?: initialInfo,
                  header.codec,
                  surface,
                  session.videoMetrics,
                  session.preferHardwareDecoder,
                  { fields -> workerScope.launch { reportDiagnostic("info", "Scrcpy decoder selected", fields, session.id) } },
                  { code, detail -> workerScope.launch { failSession(session, code, detail) } }
                ).also { session.decoder = it }
              }
              decoder.attach(surface)
              session.state = "streaming"
              session.listener?.onStreamStateChange("streaming")
              reportDiagnostic(
                "info",
                "Scrcpy video decoding started",
                mapOf("codec" to header.codec.serverName, "hardwareRequested" to session.preferHardwareDecoder),
                session.id
              )
            }
            if (message.packet.isCodecConfig) {
              session.videoMetrics.codecConfigPacket()
            } else {
              session.videoMetrics.receivedFrame(message.packet.data.size)
              if (message.packet.isKeyFrame) session.videoMetrics.receivedKeyFrame()
            }
            decoder.queue(message.packet)
          }
        }
      }
    } catch (_: CancellationException) {
      // Expected when disconnect closes the active session.
    } catch (error: ScrcpyProtocolException) {
      failSession(session, "SCRCPY_PROTOCOL_ERROR", error.message ?: "O fluxo scrcpy recebido é inválido.")
    } catch (error: EOFException) {
      failSession(session, "SCRCPY_STREAM_CLOSED", error.message ?: "O aparelho encerrou o fluxo scrcpy.")
    } catch (_: Throwable) {
      failSession(session, "SCRCPY_STREAM_CLOSED", "A conexão de vídeo com o aparelho foi encerrada.")
    }
  }

  private fun readAudioStream(session: ActiveSession) {
    try {
      session.audioPlayer.play(session.audio.input) {
        if (!session.isClosed()) {
          reportDiagnostic(
            "warn",
            "Scrcpy audio unavailable",
            mapOf("audioSource" to session.selectedAudioSource, "reason" to "target_disabled_audio"),
            session.id
          )
        }
      }
    } catch (_: CancellationException) {
      // Normal when the session is disconnected.
    } catch (error: Throwable) {
      if (!session.isClosed()) {
        val reason = when (error) {
          is AudioPlaybackException -> error.reason
          is EOFException -> "audio_stream_closed"
          is java.io.IOException -> "audio_socket_failed"
          else -> "audio_playback_failed"
        }
        reportDiagnostic(
          "warn",
          "Scrcpy audio stopped",
          mapOf("audioSource" to session.selectedAudioSource, "reason" to reason),
          session.id
        )
      }
    } finally {
      // Audio failures and unavailable capture leave video/control alive.
      session.closeAudio()
    }
  }

  private fun publishStreamInfo(session: ActiveSession, info: StreamInfo) {
    session.streamInfo = info
    session.decoder?.updateStreamInfo(info)
    session.listener?.onStreamInfo(info, session.deviceName.orEmpty())
  }

  private fun failSession(session: ActiveSession, code: String, message: String) {
    val cameraStartupFailure = session.selectedVideoSource != "display" &&
      session.streamInfo == null && code == "SCRCPY_STREAM_CLOSED"
    val cameraLabel = if (session.selectedVideoSource == "camera-front") "frontal" else "traseira"
    val startupMessage = if (cameraStartupFailure) {
      "$message A câmera $cameraLabel não iniciou. Verifique se o aparelho acessado usa Android 12 ou superior e se outro app não está usando a câmera; tente outra fonte de vídeo. " +
        if (session.selectedCameraZoom < 1f) "O aparelho pode ajustar 0,7× ao zoom suportado; tente 1× se não houver imagem." else ""
    } else {
      message
    }
    val actionableMessage = if (session.selectedVideoCodec == "h265" && !startupMessage.contains("H.264", ignoreCase = true)) {
      "$startupMessage Se H.265 não for compatível com um dos aparelhos, tente H.264."
    } else {
      startupMessage
    }
    session.listener?.onStreamError(code, actionableMessage)
    session.listener?.onStreamStateChange("error")
    reportDiagnostic(
      "error",
      "Scrcpy session failed",
      mapOf(
        "code" to code,
        "message" to actionableMessage,
        "videoSource" to session.selectedVideoSource,
        "cameraZoom" to session.selectedCameraZoom,
        "cameraLogHint" to if (cameraStartupFailure) session.serverLogs.cameraFailureHint() else null
      ),
      session.id
    )
    session.state = "error"
    val shouldClose = synchronized(stateLock) {
      if (activeSession === session) {
        activeSession = null
        lastFailure = SessionFailure(session.id, code, actionableMessage)
        true
      } else {
        false
      }
    }
    if (shouldClose) session.close()
  }

  private data class SessionFailure(val sessionId: String, val code: String, val message: String)

  private fun settingsFields(settings: ScrcpyVideoSettings): Map<String, Any?> = mapOf(
    "maxSize" to settings.maxSize,
    "videoBitRate" to settings.videoBitRate,
    "maxFps" to settings.maxFps,
    "videoCodec" to settings.videoCodec,
    "preferHardwareDecoder" to settings.preferHardwareDecoder,
    "videoSource" to settings.videoSource,
    "cameraZoom" to settings.cameraZoom,
    "audioSource" to settings.audioSource
  )

  private fun closePartialSession(session: ActiveSession?) {
    if (session == null) return
    synchronized(stateLock) {
      if (activeSession === session) activeSession = null
    }
    session.close()
  }

  private fun closeResources(
    video: AdbSocketStream?,
    audio: AdbSocketStream?,
    control: AdbSocketStream?,
    server: ShellSession?,
    logJobs: List<kotlinx.coroutines.Job>,
    serverExit: kotlinx.coroutines.Deferred<Int>?
  ) {
    runCatching { audio?.close() }
    runCatching { video?.close() }
    runCatching { control?.close() }
    runCatching { server?.close() }
    logJobs.forEach { it.cancel() }
    serverExit?.cancel()
  }

  private class ActiveSession(
    val id: String,
    val server: ShellSession,
    val video: AdbSocketStream,
    val audio: AdbSocketStream,
    val control: AdbSocketStream,
    val logJobs: List<kotlinx.coroutines.Job>,
    val serverExit: kotlinx.coroutines.Deferred<Int>,
    val selectedVideoCodec: String,
    val preferHardwareDecoder: Boolean,
    val selectedVideoSource: String,
    val selectedCameraZoom: Float,
    val selectedAudioSource: String,
    val serverLogs: ServerLogs,
    val videoMetrics: ScrcpyVideoMetrics
  ) {
    private val closed = AtomicBoolean(false)
    private val audioClosed = AtomicBoolean(false)
    val audioPlayer = ScrcpyAudioPlayer()
    val decoderLock = Any()
    val surfaceGate = SurfaceGate()
    @Volatile var controlSender: ScrcpyControlSender? = null
    @Volatile var decoder: ScrcpyVideoDecoder? = null
    @Volatile var listener: ScrcpySessionListener? = null
    @Volatile var streamInfo: StreamInfo? = null
    @Volatile var deviceName: String? = null
    @Volatile var state: String = "starting"
    @Volatile var audioJob: kotlinx.coroutines.Job? = null
    @Volatile var videoJob: kotlinx.coroutines.Job? = null
    @Volatile var serverMonitor: kotlinx.coroutines.Job? = null
    @Volatile var metricsJob: kotlinx.coroutines.Job? = null

    fun isClosed(): Boolean = closed.get()

    fun close() {
      if (!closed.compareAndSet(false, true)) return
      closeResources(closeControlSender = true)
    }

    fun closeAfterControlDrain() {
      if (!closed.compareAndSet(false, true)) return
      closeAudio()
      val sender = controlSender
      if (sender == null) {
        closeResources(closeControlSender = false)
      } else {
        sender.closeAfterDraining { closeResources(closeControlSender = false) }
      }
    }

    fun closeAudio() {
      if (!audioClosed.compareAndSet(false, true)) return
      // Closing the transport first unblocks a reader waiting for the next packet.
      runCatching { audio.close() }
      runCatching { audioPlayer.close() }
      audioJob?.cancel()
    }

    private fun closeResources(closeControlSender: Boolean) {
      closeAudio()
      if (closeControlSender) runCatching { controlSender?.close() }
      runCatching { decoder?.close() }
      runCatching { video.close() }
      runCatching { control.close() }
      runCatching { server.close() }
      logJobs.forEach { it.cancel() }
      videoJob?.cancel()
      serverMonitor?.cancel()
      metricsJob?.cancel()
      serverExit.cancel()
    }
  }

  private class SurfaceGate {
    private var surface: android.view.Surface? = null
    private var changed = CompletableDeferred<android.view.Surface?>()

    @Synchronized fun set(value: android.view.Surface) {
      surface = value
      changed.complete(value)
    }

    @Synchronized fun clear(value: android.view.Surface) {
      if (surface === value) {
        surface = null
        changed.complete(null)
        changed = CompletableDeferred()
      }
    }

    suspend fun awaitSurface(): android.view.Surface {
      while (true) {
        val (current, signal) = synchronized(this) { surface to changed }
        if (current?.isValid == true) return current
        signal.await()
      }
    }
  }

  private class ServerLogs {
    private val buffer = StringBuilder()
    private val lock = Any()

    fun append(bytes: ByteArray, count: Int) {
      synchronized(lock) {
        val remaining = MAX_LOG_CHARS - buffer.length
        if (remaining > 0) buffer.append(String(bytes, 0, count, Charsets.UTF_8).take(remaining))
      }
    }

    fun usefulMessage(): String? = synchronized(lock) {
      buffer.toString()
        .lineSequence()
        .map { line -> line.filter { !it.isISOControl() || it == '\t' }.trim() }
        .lastOrNull { it.isNotBlank() }
        ?.take(MAX_ERROR_CHARS)
    }

    fun cameraFailureHint(): String? = synchronized(lock) {
      val output = buffer.toString().lowercase(Locale.ROOT)
      when {
        "permission" in output && "camera" in output -> "camera_permission"
        "camera" in output && listOf("in use", "busy", "unavailable").any { output.contains(it) } -> "camera_unavailable"
        "camera" in output -> "camera_error_reported"
        else -> null
      }
    }

    private companion object {
      const val MAX_LOG_CHARS = 8192
      const val MAX_ERROR_CHARS = 240
    }
  }

  private suspend fun InputStream.copyToLogs(logs: ServerLogs) {
    val bytes = ByteArray(1024)
    try {
      while (true) {
        val count = read(bytes)
        if (count < 0) return
        if (count > 0) logs.append(bytes, count)
      }
    } catch (_: Throwable) {
      // Closing a shell session closes its pipes; this is expected during teardown.
    } finally {
      runCatching { close() }
    }
  }

  private companion object {
    const val SOCKET_START_ATTEMPTS = 40
    const val SOCKET_RETRY_DELAY_MS = 100L
    const val METRICS_INTERVAL_MS = 1000L
    val secureRandom = SecureRandom()
  }
}
