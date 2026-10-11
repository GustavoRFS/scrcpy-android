package expo.modules.scrcpybridge.session

import expo.modules.scrcpybridge.adb.AdbSocketStream
import expo.modules.scrcpybridge.adb.ScrcpyBridgeException
import expo.modules.scrcpybridge.adb.ShellSession
import expo.modules.scrcpybridge.adb.TargetConnection
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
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
import java.security.SecureRandom
import java.util.Locale
import java.util.concurrent.atomic.AtomicBoolean

internal class ScrcpySessionManager(
  private val connection: TargetConnection,
  private val serverManager: ScrcpyServerManager
) {
  private val startStopLock = Mutex()
  private val stateLock = Any()
  private val workerScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
  @Volatile private var activeSession: ActiveSession? = null

  suspend fun start(): String = startStopLock.withLock {
    synchronized(stateLock) {
      if (activeSession != null) {
        throw ScrcpyBridgeException("SESSION_ACTIVE", "A sessão scrcpy atual ainda está ativa.")
      }
    }

    val sessionId = newSessionId()
    var server: ShellSession? = null
    var video: AdbSocketStream? = null
    var control: AdbSocketStream? = null
    var logs: ServerLogs? = null
    var logJobs: List<kotlinx.coroutines.Job> = emptyList()
    var serverExit: kotlinx.coroutines.Deferred<Int>? = null

    try {
      val runningServer = serverManager.start(connection, sessionId)
      server = runningServer
      val logBuffer = ServerLogs()
      logs = logBuffer
      logJobs = listOf(
        workerScope.launch { runningServer.stdout.copyToLogs(logBuffer) },
        workerScope.launch { runningServer.stderr.copyToLogs(logBuffer) }
      )
      val runningServerExit = workerScope.async { runningServer.awaitExit() }
      serverExit = runningServerExit

      // DesktopConnection accepts video first and control second when audio is disabled.
      video = openSocket("scrcpy_$sessionId", "vídeo", runningServerExit, logBuffer)
      control = openSocket("scrcpy_$sessionId", "controle", runningServerExit, logBuffer)
      currentCoroutineContext().ensureActive()

      val videoSocket = requireNotNull(video)
      val controlSocket = requireNotNull(control)
      val ready = ActiveSession(sessionId, runningServer, videoSocket, controlSocket, logJobs, runningServerExit)
      synchronized(stateLock) {
        if (activeSession != null) {
          throw ScrcpyBridgeException("SESSION_ACTIVE", "A sessão scrcpy atual ainda está ativa.")
        }
        activeSession = ready
      }
      server = null
      video = null
      control = null
      logJobs = emptyList()
      serverExit = null
      sessionId
    } catch (error: CancellationException) {
      closeResources(video, control, server, logJobs, serverExit)
      throw error
    } catch (error: ScrcpyBridgeException) {
      closeResources(video, control, server, logJobs, serverExit)
      throw error
    } catch (_: Throwable) {
      val details = logs?.usefulMessage()
      closeResources(video, control, server, logJobs, serverExit)
      val suffix = details?.let { " Detalhe: $it" }.orEmpty()
      throw ScrcpyBridgeException("SCRCPY_START_FAILED", "Não foi possível abrir os canais de vídeo e controle.$suffix")
    }
  }

  suspend fun disconnect() = startStopLock.withLock {
    closeNow()
  }

  fun closeNow() {
    val session = synchronized(stateLock) {
      activeSession.also { activeSession = null }
    }
    session?.close()
    workerScope.cancel()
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

  private fun closeResources(
    video: AdbSocketStream?,
    control: AdbSocketStream?,
    server: ShellSession?,
    logJobs: List<kotlinx.coroutines.Job>,
    serverExit: kotlinx.coroutines.Deferred<Int>?
  ) {
    runCatching { video?.close() }
    runCatching { control?.close() }
    runCatching { server?.close() }
    logJobs.forEach { it.cancel() }
    serverExit?.cancel()
  }

  private data class ActiveSession(
    val id: String,
    val server: ShellSession,
    val video: AdbSocketStream,
    val control: AdbSocketStream,
    val logJobs: List<kotlinx.coroutines.Job>,
    val serverExit: kotlinx.coroutines.Deferred<Int>
  ) {
    private val closed = AtomicBoolean(false)

    fun close() {
      if (!closed.compareAndSet(false, true)) return
      runCatching { video.close() }
      runCatching { control.close() }
      runCatching { server.close() }
      logJobs.forEach { it.cancel() }
      serverExit.cancel()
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
    val secureRandom = SecureRandom()
  }
}
