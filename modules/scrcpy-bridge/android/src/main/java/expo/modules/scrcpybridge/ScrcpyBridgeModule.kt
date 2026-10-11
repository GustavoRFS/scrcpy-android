package expo.modules.scrcpybridge

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.scrcpybridge.adb.AdbEndpoint
import expo.modules.scrcpybridge.adb.KadbHost
import expo.modules.scrcpybridge.adb.PairingEndpoint
import expo.modules.scrcpybridge.adb.ScrcpyBridgeException
import expo.modules.scrcpybridge.adb.TargetConnection
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

class ScrcpyBridgeModule : Module() {
  private val connectionLock = Any()
  private val moduleScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
  private var adbHost: KadbHost? = null
  private var activeConnection: TargetConnection? = null

  override fun definition() = ModuleDefinition {
    Name("ScrcpyBridge")

    AsyncFunction("pairTarget") { host: String, pairingPort: Int, pairingCode: String, promise: Promise ->
      moduleScope.launch {
        try {
          host().pair(PairingEndpoint(host.trim(), pairingPort), pairingCode)
          promise.resolve()
        } catch (error: Throwable) {
          reject(promise, error, "PAIRING_REJECTED", "Não foi possível concluir o pareamento.")
        }
      }
    }

    AsyncFunction("connectTarget") { host: String, connectionPort: Int, promise: Promise ->
      moduleScope.launch {
        var candidate: TargetConnection? = null
        try {
          synchronized(connectionLock) {
            if (activeConnection != null) {
              throw ScrcpyBridgeException("CONNECTION_ACTIVE", "Desconecte o aparelho atual antes de conectar outro.")
            }
          }

          candidate = host().connect(AdbEndpoint(host.trim(), connectionPort))
          val targetInfo = candidate.getTargetInfo()
          synchronized(connectionLock) {
            if (activeConnection != null) {
              throw ScrcpyBridgeException("CONNECTION_ACTIVE", "Desconecte o aparelho atual antes de conectar outro.")
            }
            activeConnection = candidate
            candidate = null
          }
          promise.resolve(mapOf("model" to targetInfo.model))
        } catch (error: Throwable) {
          candidate?.close()
          reject(promise, error, "ADB_CONNECT_FAILED", "Não foi possível conectar ao aparelho via ADB.")
        }
      }
    }

    View(ScrcpyBridgeView::class) {
      Events("onTap")
    }

    OnDestroy {
      moduleScope.cancel()
      synchronized(connectionLock) {
        activeConnection?.close()
        activeConnection = null
      }
    }
  }

  private fun host(): KadbHost {
    synchronized(connectionLock) {
      adbHost?.let { return it }
      val context = appContext.reactContext
        ?: throw ScrcpyBridgeException("APP_CONTEXT_UNAVAILABLE", "O contexto do app não está disponível.")
      return KadbHost(context).also { adbHost = it }
    }
  }

  private fun reject(promise: Promise, error: Throwable, fallbackCode: String, fallbackMessage: String) {
    if (error is CodedException) {
      promise.reject(error)
    } else {
      promise.reject(fallbackCode, fallbackMessage, null)
    }
  }
}
