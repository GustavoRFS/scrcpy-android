package expo.modules.scrcpybridge

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class ScrcpyBridgeModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("ScrcpyBridge")

    Events("onChange")

    AsyncFunction("setValueAsync") { value: String ->
      sendEvent("onChange", mapOf(
        "value" to value
      ))
    }

    View(ScrcpyBridgeView::class) {
      // Defines an event that the view can send to JavaScript.
      Events("onTap")
    }
  }
}
