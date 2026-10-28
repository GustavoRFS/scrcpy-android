package expo.modules.scrcpybridge.session

import expo.modules.scrcpybridge.adb.ScrcpyBridgeException

internal data class ScrcpyVideoSettings private constructor(
  val maxSize: Int,
  val videoBitRate: Int,
  val maxFps: Int,
  val videoCodec: String,
  val preferHardwareDecoder: Boolean
) {
  companion object {
    fun validate(maxSize: Int, videoBitRate: Int, maxFps: Int, videoCodec: String, preferHardwareDecoder: Boolean): ScrcpyVideoSettings {
      if (maxSize !in setOf(720, 1024, 1280, 1920)) {
        throw ScrcpyBridgeException("INVALID_STREAM_SETTINGS", "A resolução máxima escolhida não é válida.")
      }
      if (videoBitRate !in setOf(1_000_000, 2_000_000, 4_000_000, 8_000_000)) {
        throw ScrcpyBridgeException("INVALID_STREAM_SETTINGS", "A taxa de bits escolhida não é válida.")
      }
      if (maxFps !in setOf(15, 30, 60)) {
        throw ScrcpyBridgeException("INVALID_STREAM_SETTINGS", "A taxa de quadros escolhida não é válida.")
      }
      if (videoCodec !in setOf("h264", "h265")) {
        throw ScrcpyBridgeException("INVALID_STREAM_SETTINGS", "O codec de vídeo escolhido não é válido.")
      }
      return ScrcpyVideoSettings(maxSize, videoBitRate, maxFps, videoCodec, preferHardwareDecoder)
    }
  }
}
