# Scrcpy Android Expo Bridge Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` (recommended) or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build an Expo Android app that pairs with a target Android over wireless ADB, displays its scrcpy stream, and forwards touch input.

**Architecture:** A TypeScript Expo app owns the pairing/session UI. A local Kotlin Expo module uses Kadb for ADB, starts a version-pinned scrcpy server, carries video/control over ADB abstract sockets, decodes H.264 into a native Expo view, and maps touch events back to target coordinates.

**Tech Stack:** Expo SDK 57 stable, React Native 0.86, Expo Modules API, Kotlin, Kadb 1.3.0, scrcpy server/client protocol 5.0.1, Android `MediaCodec` and `SurfaceView`.

**Spec:** `docs/superpowers/specs/2026-10-10-scrcpy-expo-bridge-design.md`

## Global Constraints

- Android controller app; no iOS or web support in this MVP.
- Target Android 11+ with Wireless debugging pairing enabled.
- Both devices are on the same local network; the user supplies the target IP and the separate pairing and ADB connection ports.
- The first MVP includes live H.264 video and touch input, with one active session.
- Video frames stay native and do not cross the React Native bridge.
- Use the official Genymobile scrcpy server artifact and keep its protocol version matched to the client implementation.
- Pairing codes are transient and never logged; ADB identity material stays in app-private storage.
- No audio, keyboard shortcuts, clipboard synchronization, recording, file transfer, USB OTG, mDNS discovery, or background streaming.
- The local native module requires a custom Expo development build; Expo Go is unsupported.
- Controller minimum is Android 7+ (Expo SDK 57); target is Android 11+ for Wireless debugging pairing.
- Automated tests are not part of the spec; use native build checks and the manual physical-device acceptance flow.

## Review Focus

- An invalid or expired pairing code must leave the app retryable and must not persist the code. Manual check in Task 2.
- The pairing port and the normal ADB connection port are different; entering the wrong one must produce a clear connection error. Manual check in Tasks 2 and 6.
- If the target disables Wireless debugging or leaves the network during session startup, sockets and server state must be cleaned up. Manual check in Tasks 3 and 7.
- A mismatched server version or malformed stream header must fail with a readable error and release native resources. Manual check in Tasks 3 and 4.
- Rotation, aspect-ratio padding, and multi-touch pointer changes must map to the intended target coordinates; canceling a gesture must release all active pointers. Manual check in Task 5.

---

## File Structure

The Expo app lives at the repository root so the existing `docs/` and `.git/` remain alongside it. Generated Expo template files are copied from a temporary scaffold directory while excluding its `.git/` folder. Keep generated `android/` output ignored under Expo prebuild's Continuous Native Generation workflow; commit app configuration and module sources so prebuild can recreate it. The local module lives at `modules/scrcpy-bridge/`.

- `src/app/**` — Expo Router app shell and connection/session routing.
- `app.json` — Android-only Expo configuration, app identity, and Android permissions.
- `src/features/connection/ConnectionScreen.tsx` — pair/connect form and setup guidance.
- `src/features/session/SessionScreen.tsx` — active stream, status, and disconnect affordance.
- `src/features/session/useScrcpySession.ts` — JavaScript session state and native event subscription.
- `src/native/ScrcpyBridge.ts` — typed wrapper around native module operations.
- `src/native/ScrcpyStreamView.tsx` — typed React wrapper for the native stream view.
- `modules/scrcpy-bridge/expo-module.config.json` — Android Expo module registration.
- `modules/scrcpy-bridge/src/index.ts` — TypeScript module exports and API types.
- `modules/scrcpy-bridge/android/build.gradle` — Kadb and Android module dependencies.
- `modules/scrcpy-bridge/android/src/main/assets/scrcpy-server` — official pinned server artifact.
- `modules/scrcpy-bridge/android/src/main/java/expo/modules/scrcpybridge/ScrcpyBridgeModule.kt` — Expo async methods and events.
- `modules/scrcpy-bridge/android/src/main/java/expo/modules/scrcpybridge/adb/AdbHost.kt` — pairing, connection, shell, transfer, and abstract-socket adapter contracts.
- `modules/scrcpy-bridge/android/src/main/java/expo/modules/scrcpybridge/adb/KadbHost.kt` — Kadb implementation and host identity persistence.
- `modules/scrcpy-bridge/android/src/main/java/expo/modules/scrcpybridge/session/ScrcpyServerManager.kt` — server transfer/start/stop and version pin.
- `modules/scrcpy-bridge/android/src/main/java/expo/modules/scrcpybridge/session/ScrcpySessionManager.kt` — single-session ownership, sockets, states, and cleanup.
- `modules/scrcpy-bridge/android/src/main/java/expo/modules/scrcpybridge/video/ScrcpyProtocolV5.kt` — video stream framing for scrcpy 5.0.1.
- `modules/scrcpy-bridge/android/src/main/java/expo/modules/scrcpybridge/video/ScrcpyVideoDecoder.kt` — `MediaCodec` setup, frame feeding, and shutdown.
- `modules/scrcpy-bridge/android/src/main/java/expo/modules/scrcpybridge/view/ScrcpyStreamView.kt` — Expo view, surface lifecycle, coordinate bounds, and pointer events.
- `modules/scrcpy-bridge/android/src/main/java/expo/modules/scrcpybridge/control/ScrcpyControlProtocolV5.kt` — touch/control message encoding for scrcpy 5.0.1.
- `modules/scrcpy-bridge/android/src/main/java/expo/modules/scrcpybridge/control/TouchMapper.kt` — mapping and pointer lifecycle.
- `README.md` — setup, pairing ports, development build, supported scope, and dependency notices.

## Interfaces

Keep these interfaces stable across tasks so the JavaScript UI does not depend on Kadb or scrcpy packet details:

```kotlin
data class PairingEndpoint(val host: String, val port: Int)
data class AdbEndpoint(val host: String, val port: Int)
data class TargetInfo(val model: String)
data class StreamInfo(val width: Int, val height: Int, val rotation: Int)
data class TouchAction(val action: Int, val pointerId: Long, val x: Int, val y: Int, val pressure: Float)

interface AdbSocketStream : Closeable {
  val input: InputStream
  val output: OutputStream
}

interface ShellSession : Closeable {
  val stdout: InputStream
  val stderr: InputStream
  suspend fun awaitStarted()
  suspend fun awaitExit(): Int
}

interface AdbHost {
  suspend fun pair(endpoint: PairingEndpoint, code: String)
  suspend fun connect(endpoint: AdbEndpoint): TargetConnection
}

interface TargetConnection : Closeable {
  suspend fun shell(command: String): ShellSession
  suspend fun push(localFile: File, remotePath: String)
  suspend fun openLocalAbstractSocket(name: String): AdbSocketStream
  suspend fun getTargetInfo(): TargetInfo
}

interface ScrcpySessionManager {
  suspend fun start(): String
  fun attachSurface(sessionId: String, surface: Surface)
  fun detachSurface(sessionId: String)
  suspend fun disconnect()
}
```

The Expo API exposes:

```ts
pairTarget(host: string, pairingPort: number, pairingCode: string): Promise<void>
connectTarget(host: string, connectionPort: number): Promise<TargetInfo>
startSession(): Promise<{ sessionId: string }>
disconnect(): Promise<void>
```

`ScrcpyStreamView` accepts `sessionId` and emits `onStreamInfo`, `onStreamError`, and `onStreamStateChange`. No encoded frames, pairing codes, or ADB private-key bytes cross into JavaScript.

## Task 1: Scaffold the Expo app and local native module

**Files:**

- Create: root Expo template files (`package.json`, `app.json`, `tsconfig.json`, Expo Router routes under `src/app/`, `assets/`, and any template-generated project instructions).
- Modify: `.gitignore` only if needed to keep generated `android/` build output ignored.
- Create: `modules/scrcpy-bridge/**` local module scaffold.
- Modify: `app.json` to set app name `Scrcpy Android`, slug `scrcpy-android`, Android package `dev.scrcpyandroid.mobile`, and Android-only platforms.

**Interfaces:**

- Consumes: approved spec; no existing app code.
- Produces: an Expo SDK 57 TypeScript app root and an autolinked Android-only Expo module named `ScrcpyBridge`.

- [x] **Step 1: Create and copy the SDK 57 blank TypeScript scaffold.**

Run from the repository root as one shell block so the temporary path remains available through the copy:

```sh
SCRCPY_SCAFFOLD_ROOT="$(mktemp -d)"
npx create-expo-app@latest "$SCRCPY_SCAFFOLD_ROOT/scrcpy-android" --template blank-typescript --yes --no-install
find "$SCRCPY_SCAFFOLD_ROOT/scrcpy-android" -mindepth 1 -maxdepth 1 ! -name .git -exec cp -a {} . \;
rm -rf "$SCRCPY_SCAFFOLD_ROOT"
```

Expected: root Expo files exist; the existing root `.git/` and `docs/` remain intact. If the stable template prompt offers SDK 58 beta, select SDK 57 stable.

- [x] **Step 2: Pin the scaffold to stable Expo SDK 57.**

Run:

```sh
npx expo install expo@^57.0.0 --fix
```

Expected: `package.json` resolves Expo SDK 57 packages; do not select the SDK 58 beta.

- [x] **Step 3: Install the Expo development client and scaffold the local module.**

Run:

```sh
npx expo install expo-dev-client
npx create-expo-module@latest scrcpy-bridge --local --name ScrcpyBridge --package expo.modules.scrcpybridge --platform android --features AsyncFunction Event View ViewEvent --barrel
```

Expected: Expo dependencies are SDK-compatible and `modules/scrcpy-bridge/` has Android module registration plus a native view entry point.

- [x] **Step 4: Set the Android-only app identity and required network permission.**

Set `expo.platforms` to `['android']`, `expo.name` to `Scrcpy Android`, `expo.slug` to `scrcpy-android`, `expo.android.package` to `dev.scrcpyandroid.mobile`, and add `android.permission.INTERNET`. SDK 57 targets Android API 36; do not add `ACCESS_LOCAL_NETWORK`, which is required only for apps targeting API 37+, or broad cleartext-network access.

- [ ] **Step 5: Generate and compile the Android project.**

Run:

```sh
npx expo prebuild --platform android
cd android && ./gradlew :app:assembleDebug
```

Expected: `BUILD SUCCESSFUL`, with the generated local module registered in the Android app.

- [x] **Step 6: Commit the scaffold sources, not generated Android output.**

```sh
git add .gitignore package.json app.json tsconfig.json App.tsx assets modules/scrcpy-bridge
git commit -m "feat: scaffold Expo scrcpy Android app"
```

Expected: app config and local module are versioned; `android/` remains generated by `expo prebuild` and is not committed.

## Task 2: Implement wireless ADB pairing and target connection

**Files:**

- Create: `modules/scrcpy-bridge/android/src/main/java/expo/modules/scrcpybridge/adb/AdbHost.kt`.
- Create: `modules/scrcpy-bridge/android/src/main/java/expo/modules/scrcpybridge/adb/KadbHost.kt`.
- Create: `modules/scrcpy-bridge/android/src/main/java/expo/modules/scrcpybridge/adb/TargetConnection.kt`.
- Modify: `modules/scrcpy-bridge/android/build.gradle` to pin Kadb `com.flyfishxu:kadb:1.3.0`.
- Modify: `modules/scrcpy-bridge/android/src/main/java/expo/modules/scrcpybridge/ScrcpyBridgeModule.kt` to expose `pairTarget` and `connectTarget`.
- Create: `modules/scrcpy-bridge/src/index.ts` API types if not already generated.

**Interfaces:**

- Consumes: Expo module scaffold from Task 1.
- Produces: `AdbHost.pair(PairingEndpoint, String)`, `AdbHost.connect(AdbEndpoint): TargetConnection`, `TargetConnection.getTargetInfo(): TargetInfo`, and JS `pairTarget(...)` / `connectTarget(...)`.

- [x] **Step 1: Add the pinned Kadb Android dependency.**

Use `implementation("com.flyfishxu:kadb:1.3.0")` in the local module Gradle file. Keep the dependency in the module rather than the app-level Gradle file. Kadb 2.1.4 is compiled with Kotlin 2.4.0 metadata, which is incompatible with the Kotlin 2.1.20 compiler bundled by Expo SDK 57; 1.3.0 retains the required API and is the newest release before Kadb's Kotlin 2.3 toolchain upgrade.

- [x] **Step 2: Implement `KadbHost` behind the `AdbHost` interface.**

Call Kadb's Android pairing API for `PairingEndpoint` and its direct connection API for `AdbEndpoint`. Keep the pairing port and normal connection port as separate inputs. Persist any host identity through app-private storage using Kadb's supported identity API; never persist `pairingCode`.

- [x] **Step 3: Map ADB failures to stable native error codes.**

Implement `PAIRING_REJECTED`, `PAIRING_TIMEOUT`, `ADB_CONNECT_FAILED`, and `TARGET_UNREACHABLE`. Avoid returning raw private-key or pairing-code values in exception messages.

- [x] **Step 4: Expose pairing and connection as Expo `AsyncFunction`s.**

`pairTarget(host, pairingPort, pairingCode)` resolves only after pairing succeeds. `connectTarget(host, connectionPort)` stores one active `TargetConnection` and resolves `{ model }` from `getTargetInfo()`.

- [ ] **Step 5: Manually check successful pairing, wrong code, and distinct ports.**

On an Android 11+ target, pair with a valid code, then connect using the separate Wireless debugging connection port. Repeat with an expired code and a wrong connection port; each failure must leave a retryable UI/native state and no persisted code.

- [x] **Step 6: Commit ADB pairing and connection.**

```sh
git add modules/scrcpy-bridge
git commit -m "feat: add wireless ADB pairing"
```

## Task 3: Add ADB abstract-socket streams and scrcpy server lifecycle

**Files:**

- Create: `modules/scrcpy-bridge/android/src/main/assets/scrcpy-server` from the official Genymobile scrcpy 5.0.1 release.
- Create: `modules/scrcpy-bridge/android/src/main/java/expo/modules/scrcpybridge/adb/AdbLocalAbstractStream.kt`.
- Create: `modules/scrcpy-bridge/android/src/main/java/expo/modules/scrcpybridge/session/ScrcpyServerManager.kt`.
- Create: `modules/scrcpy-bridge/android/src/main/java/expo/modules/scrcpybridge/session/ScrcpySessionManager.kt`.
- Modify: `modules/scrcpy-bridge/android/src/main/java/expo/modules/scrcpybridge/adb/TargetConnection.kt`.
- Modify: `modules/scrcpy-bridge/android/src/main/java/expo/modules/scrcpybridge/ScrcpyBridgeModule.kt` to expose `startSession` and `disconnect`.

**Interfaces:**

- Consumes: `TargetConnection` from Task 2.
- Produces: `TargetConnection.openLocalAbstractSocket(name): AdbSocketStream`, `ScrcpySessionManager.start(): String`, `ScrcpySessionManager.disconnect()`, and one active session identifier.

- [x] **Step 1: Pin and add the official scrcpy server artifact.**

Fetch only the server artifact from the official Genymobile v5.0.1 release. Verify the downloaded artifact against the release-provided checksum when available. Store it at the module asset path and record the version and Apache 2.0 notice beside the asset.

- [x] **Step 2: Implement `AdbSocketStream` for full-duplex local abstract sockets.**

Inspect the pinned Kadb API and implement `openLocalAbstractSocket(name)` using its public stream/forwarding primitives. If the public high-level API is insufficient, add the smallest adapter over Kadb's ADB transport primitives that can open `localabstract:scrcpy_<scid>`; do not add an ADB daemon or replace Kadb wholesale.

- [x] **Step 3: Implement server upload and launch for scrcpy 5.0.1.**

Copy the bundled asset to `/data/local/tmp/scrcpy-server.jar`, then launch it as ADB shell with `CLASSPATH=/data/local/tmp/scrcpy-server.jar app_process / com.genymobile.scrcpy.Server 5.0.1 ...`, H.264 video enabled, audio disabled, control enabled, and a per-session random `scid`. Follow the tagged v5.0.1 server arguments for socket mode and initial device metadata. Keep stdout/stderr attached to `ShellSession` to surface early server failure. Use only fixed remote paths and validated numeric/session arguments in shell commands.

- [x] **Step 4: Open the video and control channels and own their cleanup.**

Open two ADB abstract-socket streams in the order required by the v5.0.1 protocol. `disconnect()` must close both streams, close the shell session, stop session resources, and clear the active session. Keep any ADB mapping tied to the session and remove it on every exit path.

- [ ] **Step 5: Manually validate a real target session reaches both streams.**

With two devices, pair/connect, start the bundled server, confirm the server handshake opens video and control channels, and disconnect. Repeat after interrupting Wi-Fi during startup; a retry must not collide with the earlier `scid` or leave an active session.

- [x] **Step 6: Commit server lifecycle and ADB streams.**

```sh
git add modules/scrcpy-bridge
git commit -m "feat: start scrcpy server over wireless ADB"
```

## Task 4: Parse scrcpy 5.0.1 video and render it natively

**Files:**

- Create: `modules/scrcpy-bridge/android/src/main/java/expo/modules/scrcpybridge/video/ScrcpyProtocolV5.kt`.
- Create: `modules/scrcpy-bridge/android/src/main/java/expo/modules/scrcpybridge/video/ScrcpyVideoDecoder.kt`.
- Create: `modules/scrcpy-bridge/android/src/main/java/expo/modules/scrcpybridge/view/ScrcpyStreamView.kt`.
- Modify: `modules/scrcpy-bridge/android/src/main/java/expo/modules/scrcpybridge/session/ScrcpySessionManager.kt` to feed stream packets and surfaces.
- Modify: `modules/scrcpy-bridge/android/src/main/java/expo/modules/scrcpybridge/ScrcpyBridgeModule.kt` to register the native view and stream events.
- Modify: `modules/scrcpy-bridge/src/index.ts` to export the view props and events.

**Interfaces:**

- Consumes: version-pinned video stream from Task 3.
- Produces: `ScrcpyProtocolV5.readVideoPacket(input)`, `ScrcpyVideoDecoder.attach(surface)`, `queue(packet)`, `close()`, plus `ScrcpyStreamView(sessionId)` and `onStreamInfo(StreamInfo)`.

- [x] **Step 1: Implement the v5.0.1 video stream parser from tagged upstream protocol documentation.**

Parse codec/session metadata and framed H.264 packets with bounded reads. Reject invalid lengths, unsupported codecs, and malformed headers as `SCRCPY_PROTOCOL_ERROR`; do not allocate a buffer based on an unchecked peer-supplied size.

- [x] **Step 2: Implement `ScrcpyVideoDecoder` with Android `MediaCodec`.**

Configure the H.264 decoder from session dimensions, feed codec-configuration and frame packets in order, render to the attached `Surface`, and release buffers/codec on stop or decoder failure.

- [x] **Step 3: Implement the Expo native view and surface lifecycle.**

Create a Kotlin Expo view containing an Android `SurfaceView`. Attach/detach it by `sessionId`; dispatch stream info and errors through Expo view events. View teardown must detach the surface and release decoder resources.

- [ ] **Step 4: Manually verify video, rotation, and protocol failure behavior.**

On a physical target, confirm the screen appears without sending frame bytes through JavaScript and that rotation updates dimensions. Use a deliberately mismatched version constant in a development-only run; the view must show a structured stream error and release its decoder/session resources.

- [ ] **Step 5: Compile the Android debug app.**

Run `cd android && ./gradlew :app:assembleDebug`. Expected: `BUILD SUCCESSFUL`.

- [x] **Step 6: Commit native video rendering.**

```sh
git add modules/scrcpy-bridge
git commit -m "feat: render scrcpy video in native view"
```

## Task 5: Encode touch and multi-touch control messages

**Files:**

- Create: `modules/scrcpy-bridge/android/src/main/java/expo/modules/scrcpybridge/control/ScrcpyControlProtocolV5.kt`.
- Create: `modules/scrcpy-bridge/android/src/main/java/expo/modules/scrcpybridge/control/TouchMapper.kt`.
- Modify: `modules/scrcpy-bridge/android/src/main/java/expo/modules/scrcpybridge/view/ScrcpyStreamView.kt` to forward `MotionEvent`s.
- Modify: `modules/scrcpy-bridge/android/src/main/java/expo/modules/scrcpybridge/session/ScrcpySessionManager.kt` to serialize control writes on the control socket.

**Interfaces:**

- Consumes: target dimensions/rotation and control socket from Tasks 3–4.
- Produces: `TouchMapper.map(viewBounds: RectF, videoBounds: RectF, rotation: Int, event: MotionEvent): List<TouchAction>` and `ScrcpyControlProtocolV5.writeTouch(output: OutputStream, action: TouchAction)`.

- [x] **Step 1: Map the displayed video rectangle into target coordinates.**

Account for aspect-fit padding, view bounds, target dimensions, and rotation. Ignore pointer-down events in letterbox regions rather than sending out-of-range coordinates.

- [x] **Step 2: Encode scrcpy 5.0.1 touch actions.**

Support pointer down, move, pointer up, and up for all active IDs, preserving pointer IDs and pressure/button fields required by the tagged v5.0.1 control protocol.

- [x] **Step 3: Route pointer events from the native view to the control socket.**

Handle `ACTION_CANCEL` by sending release actions for all active pointers. Serialize writes so concurrent move events cannot corrupt the control stream.

- [ ] **Step 4: Manually verify taps, drags, pinch, rotation, and cancellation.**

Use a physical target to check single-finger tap/drag and two-finger pinch. Repeat with the stream letterboxed and rotated; the target interaction must match the displayed content and canceled gestures must release all pointers.

- [x] **Step 5: Commit touch control.**

```sh
git add modules/scrcpy-bridge
git commit -m "feat: forward touch controls to scrcpy target"
```

## Task 6: Build the Expo pairing and session UI

**Files:**

- Create: `src/native/ScrcpyBridge.ts`.
- Create: `src/native/ScrcpyStreamView.tsx`.
- Create: `src/features/connection/ConnectionScreen.tsx`.
- Create: `src/features/session/SessionScreen.tsx`.
- Create: `src/features/session/useScrcpySession.ts`.
- Modify: `src/app/**` and `src/features/session/ScrcpySessionProvider.tsx`.
- Modify: `modules/scrcpy-bridge/src/index.ts` for any final type exports.

**Interfaces:**

- Consumes: native methods and view from Tasks 1–5.
- Produces: UI states `idle`, `pairing`, `paired`, `connecting`, `connected`, `starting`, `streaming`, `disconnecting`, and `error`; `ConnectionScreen` calls `pairTarget` then `connectTarget`; `SessionScreen` renders `ScrcpyStreamView` and calls `disconnect`.

- [x] **Step 1: Add a typed JavaScript wrapper for module functions and events.**

Define TypeScript input/result types in `src/native/ScrcpyBridge.ts`. Keep Kadb classes, sockets, and frame payloads out of JavaScript.

- [x] **Step 2: Implement the pairing form.**

Collect target IP, pairing port, and temporary pairing code; validate IP/port/code shape locally; call `pairTarget`. After success, request the target's separate ADB connection port and call `connectTarget`.

- [x] **Step 3: Implement session startup and the stream screen.**

Call `startSession`, render `ScrcpyStreamView` with the returned `sessionId`, display native session/video errors, and provide an explicit disconnect action.

- [x] **Step 4: Wire UI transitions and retry.**

Update the visible state from native events; disable duplicate actions during pairing/startup; on error, show the mapped message and return to the relevant retry point without retaining the pairing code.

- [ ] **Step 5: Manually review the connection flow and port guidance.**

Confirm the UI distinguishes the pairing-code port from the normal ADB connection port and explains where the user finds each value in Wireless debugging settings. Try a wrong connection port and verify the user can edit it and retry.

- [x] **Step 6: Commit Expo UI integration.**

```sh
git add App.tsx src modules/scrcpy-bridge/src
git commit -m "feat: add Expo pairing and stream screens"
```

## Task 7: Finish lifecycle handling, permissions, and device acceptance

**Files:**

- Modify: `modules/scrcpy-bridge/android/src/main/java/expo/modules/scrcpybridge/ScrcpyBridgeModule.kt`.
- Modify: `modules/scrcpy-bridge/android/src/main/java/expo/modules/scrcpybridge/session/ScrcpySessionManager.kt`.
- Modify: `modules/scrcpy-bridge/android/src/main/java/expo/modules/scrcpybridge/view/ScrcpyStreamView.kt`.
- Modify: `src/features/session/useScrcpySession.ts`, `src/features/session/ScrcpySessionProvider.tsx`, and `src/app/_layout.tsx`.
- Modify: `README.md`.
- Modify: `app.json` only if generated Android permission/config differs from the final app needs.

**Interfaces:**

- Consumes: connected UI and one-session native APIs from Tasks 2–6.
- Produces: idempotent disconnect, teardown on view removal/app background, final setup documentation, and an installable Android debug/development build.

- [x] **Step 1: Make disconnect and failure cleanup idempotent.**

Close control/video streams, decoder, server shell session, target connection, and any session ADB mapping exactly once. Emit one terminal state and allow a fresh pair/connect attempt.

- [x] **Step 2: End the session when the stream view is removed or the app backgrounds.**

Because background streaming is out of MVP scope, call `disconnect()` from view teardown and the JavaScript app lifecycle when it leaves the foreground. Prevent a stale session ID from attaching to a later connection.

- [x] **Step 3: Document setup, device requirements, and notices.**

In `README.md`, list SDK 57, Android 11+ target requirement, same-network requirement, both ports, pairing-code flow, development-build instructions, excluded features, and Apache 2.0 notices for scrcpy/Kadb.

- [ ] **Step 4: Build the development app.**

Run:

```sh
npx expo prebuild --platform android
cd android && ./gradlew :app:assembleDebug
```

Expected: `BUILD SUCCESSFUL`; install the custom build on the controller device. Expo Go is not used.

- [ ] **Step 5: Complete the spec's manual physical-device acceptance flow.**

On two Android devices on the same LAN, pair with the target, connect using the separate ADB port, view H.264, send tap/drag/multi-touch input, disconnect, and reconnect. Also check wrong/expired pairing code, wrong connection port, target network loss during startup, malformed/version-mismatched stream handling, rotation, letterboxing, and view removal during a gesture. Confirm errors are actionable and all resources are released.

- [x] **Step 6: Commit lifecycle, docs, and final integration.**

```sh
git add .gitignore app.json App.tsx README.md src modules/scrcpy-bridge
git commit -m "feat: complete scrcpy session lifecycle"
```

Keep generated `android/` files out of this commit; the documented prebuild command recreates them from committed Expo configuration and module sources.

## Version references

- Expo stable release state and SDK 57 details: [Expo SDK 57 changelog](https://expo.dev/changelog/sdk-57). SDK 58 was beta on the plan date.
- Expo SDK 57 Android target SDK defaults: [Expo SDK reference](https://docs.expo.dev/versions/latest/).
- Latest official scrcpy release on the plan date: [scrcpy 5.0.1 release](https://github.com/Genymobile/scrcpy/releases).
- ADB pairing/shell/push/forward API and pinned Kadb release: [Kadb README](https://github.com/flyfishxu/Kadb).
- Local network restrictions for apps targeting Android 17+: [Android local network permission](https://developer.android.com/privacy-and-security/local-network-permission).

## Implementation verification record

- Passed: `tsc --noEmit`, `expo lint`, `git diff --check`, Expo public config, clean Android prebuild, Android Metro export, and `:scrcpy-bridge:compileDebugKotlin`.
- Deferred: `:app:assembleDebug` cannot complete on the current aarch64 Termux host because the installed Android NDK contains only Linux x86_64 host tools. The native Expo module compiles independently.
- Deferred: two-device pairing, live stream, touch/rotation, and network-loss acceptance because no physical target device is attached. These plan checkboxes intentionally remain open.
- Automated tests were not added or run, as required by the approved spec and developer instruction.
