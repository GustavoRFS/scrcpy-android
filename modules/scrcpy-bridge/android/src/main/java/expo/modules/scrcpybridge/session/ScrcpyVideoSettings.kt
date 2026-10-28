package expo.modules.scrcpybridge.session

import expo.modules.scrcpybridge.adb.ScrcpyBridgeException

internal data class ScrcpyVideoSettings private constructor(
  val maxSize: Int,
  val videoBitRate: Int,
  val maxFps: Int,
  val videoCodec: String,
  val preferHardwareDecoder: Boolean,
  val videoSource: String,
  val cameraZoom: Float,
  val audioSource: String
) {
  companion object {
    fun validate(values: Map<String, Any?>): ScrcpyVideoSettings {
      val maxSize = validInt(values["maxSize"], setOf(720, 1024, 1280, 1920), "A resolução máxima escolhida não é válida.")
      val videoBitRate = validInt(values["videoBitRate"], setOf(1_000_000, 2_000_000, 4_000_000, 8_000_000), "A taxa de bits escolhida não é válida.")
      val maxFps = validInt(values["maxFps"], setOf(15, 30, 60), "A taxa de quadros escolhida não é válida.")
      val videoCodec = validChoice(values["videoCodec"], setOf("h264", "h265"), "O codec de vídeo escolhido não é válido.")
      val preferHardwareDecoder = values["preferHardwareDecoder"] as? Boolean
        ?: invalid("A preferência de decodificação escolhida não é válida.")
      val videoSource = validChoice(values["videoSource"], setOf("display", "camera-front", "camera-back"), "A fonte de vídeo escolhida não é válida.")
      val cameraZoom = (values["cameraZoom"] as? Number)?.toDouble()
        ?: invalid("O zoom de câmera escolhido não é válido.")
      if (cameraZoom != 0.7 && cameraZoom != 1.0) {
        invalid("O zoom de câmera escolhido não é válido.")
      }
      val audioSource = validChoice(values["audioSource"], setOf("output", "mic"), "A fonte de áudio escolhida não é válida.")
      return ScrcpyVideoSettings(maxSize, videoBitRate, maxFps, videoCodec, preferHardwareDecoder, videoSource, cameraZoom.toFloat(), audioSource)
    }

    private fun validInt(value: Any?, choices: Set<Int>, message: String): Int {
      val number = (value as? Number)?.toDouble() ?: invalid(message)
      val integer = number.toInt()
      if (number != integer.toDouble() || integer !in choices) invalid(message)
      return integer
    }

    private fun validChoice(value: Any?, choices: Set<String>, message: String): String {
      if (value !is String || value !in choices) invalid(message)
      return value
    }

    private fun invalid(message: String): Nothing = throw ScrcpyBridgeException("INVALID_STREAM_SETTINGS", message)
  }
}
