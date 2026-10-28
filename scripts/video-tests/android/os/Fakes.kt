package android.os

object Build {
  object VERSION { var SDK_INT = 36 }
  object VERSION_CODES { const val Q = 29; const val R = 30; const val S = 31 }
}

object Process { const val THREAD_PRIORITY_DISPLAY = -4 }

class HandlerThread(val name: String, priority: Int = 0) {
  val looper = Any()
  fun start() = Unit
  fun quitSafely() = true
}

class Handler(looper: Any) {
  fun post(action: Runnable): Boolean {
    EventLoop.pending.addLast(action)
    return true
  }
}

object EventLoop {
  val pending = java.util.ArrayDeque<Runnable>()
  fun drain() {
    var count = 0
    while (pending.isNotEmpty()) {
      check(++count < 1000) { "Decoder kept scheduling work without available buffers" }
      pending.removeFirst().run()
    }
  }
}
