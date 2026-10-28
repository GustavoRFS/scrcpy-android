package expo.modules.scrcpybridge.session

import android.content.Context
import expo.modules.scrcpybridge.adb.ScrcpyBridgeException
import expo.modules.scrcpybridge.adb.ShellSession
import expo.modules.scrcpybridge.adb.TargetConnection
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File

internal class ScrcpyServerManager(context: Context) {
  private val appContext = context.applicationContext

  suspend fun start(connection: TargetConnection, sessionId: String, settings: ScrcpyVideoSettings): ShellSession {
    require(sessionId.matches(Regex("[0-9a-f]{8}"))) { "Invalid scrcpy session id" }
    val serverCopy = File.createTempFile("scrcpy-server-", ".jar", appContext.cacheDir)

    try {
      withContext(Dispatchers.IO) {
        appContext.assets.open(ASSET_NAME).use { input ->
          serverCopy.outputStream().use { output -> input.copyTo(output) }
        }
      }
      connection.push(serverCopy, REMOTE_SERVER_PATH)
    } catch (error: CancellationException) {
      throw error
    } catch (_: Throwable) {
      throw ScrcpyBridgeException("SCRCPY_START_FAILED", "Não foi possível enviar o servidor scrcpy ao aparelho.")
    } finally {
      serverCopy.delete()
    }

    val videoSourceArgs = when (settings.videoSource) {
      "camera-front" -> "video_source=camera camera_facing=front camera_zoom=${settings.cameraZoom}"
      "camera-back" -> "video_source=camera camera_facing=back camera_zoom=${settings.cameraZoom}"
      else -> "video_source=display"
    }
    val command = "CLASSPATH=$REMOTE_SERVER_PATH app_process / $SERVER_CLASS $VERSION " +
      "scid=$sessionId tunnel_forward=true video=true video_codec=${settings.videoCodec} $videoSourceArgs " +
      "audio=true audio_codec=raw audio_source=${settings.audioSource} " +
      "video_bit_rate=${settings.videoBitRate} max_size=${settings.maxSize} max_fps=${settings.maxFps} control=true " +
      "send_device_meta=true send_stream_meta=true send_frame_meta=true send_dummy_byte=false cleanup=false"

    try {
      return connection.shell(command).also { it.awaitStarted() }
    } catch (error: CancellationException) {
      throw error
    } catch (_: Throwable) {
      throw ScrcpyBridgeException("SCRCPY_START_FAILED", "O Android não iniciou o servidor scrcpy. Confira a versão do sistema e tente novamente.")
    }
  }

  private companion object {
    const val ASSET_NAME = "scrcpy-server"
    const val REMOTE_SERVER_PATH = "/data/local/tmp/scrcpy-server.jar"
    const val SERVER_CLASS = "com.genymobile.scrcpy.Server"
    const val VERSION = "5.0.1"
  }
}
