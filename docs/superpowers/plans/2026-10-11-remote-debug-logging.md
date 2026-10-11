# Remote Debug Logging Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Collect app and Scrcpy diagnostics without slowing streaming, store them on this Termux machine at `192.168.3.167:6767`, and produce a compatible Preview APK.

**Architecture:** A dependency-free Node HTTP receiver accepts bounded JSON batches and appends NDJSON files. The app captures console/errors and subscribes to a native Expo-module diagnostic event; the Kotlin Scrcpy pipeline emits lifecycle events and one-second video metric windows. The sender batches asynchronously with a capped memory queue, while an Android network-security config permits HTTP only to the receiver IP.

**Tech Stack:** Node.js built-in `http`/`fs`, Expo SDK 57 config plugins and module events, React Native segmented controls, Kotlin coroutines and `MediaCodec` (AVC/HEVC), EAS Build Preview.

**Spec:** `docs/superpowers/specs/2026-10-11-remote-debug-logging-design.md`

## Global Constraints

- Bind the receiver only to `192.168.3.167:6767`; never silently fall back to wildcard or another port.
- Use no new Node or app runtime dependency.
- Keep the app sender asynchronous with a bounded in-memory queue; do not persist logs on the phone.
- Batch video diagnostics at one-second intervals; never send one network request per frame.
- Never record pairing codes, credentials, screen pixels, or touch coordinates.
- App-owned diagnostics do not include global Android `logcat`.
- Retain server log files for seven days and keep them out of git.
- Native module and manifest changes require app/runtime version `1.0.2` and a new EAS Preview APK; do not publish OTA for this change.
- Use balanced defaults (1280 px, 4 Mbps, 30 FPS, H.264); native code accepts only listed sizes, rates, frame limits, and codecs.
- Do not add or run automated tests unless the user asks; use static checks and the authorized native build for the planned verification.

## Review Focus

- Missing host address or occupied port: startup must fail with a direct message and must not bind elsewhere.
- Malformed or oversized HTTP payload: reject it without a partial append or server crash.
- Receiver unreachable or slow: preserve streaming, cap queue growth, and drop oldest queued events only at the fixed limit.
- Burst logging during video: cap serialized event size and batch app events; keep video metrics to one event per second.
- Secret-like values in free-form errors/console arguments: redact known secret fields/patterns before enqueue and keep pairing code out of native event construction.
- H.265 unavailable on either device: report the codec failure clearly and recommend reconnecting with H.264; retain H.264 as the default.
- Invalid bridge inputs: reject each setting before it can enter the shell command.

---

### Task 1: Local NDJSON receiver and run instructions

**Files:**
- Create: `scripts/scrcpy-debug-server.mjs`
- Modify: `package.json`
- Modify: `.gitignore`
- Modify: `README.md`

**Interfaces:**
- Consumes: HTTP on `192.168.3.167:6767`.
- Produces: `GET /health` returns HTTP 200 with `{"status":"ok"}`; `POST /logs` accepts `{ "schemaVersion": 1, "clientId": string, "appVersion": string, "events": RemoteLogEvent[] }` and returns HTTP 202 after append.
- `RemoteLogEvent` contains `timestamp`, `level`, `source`, `message`, optional `fields`, and optional `sessionId`.
- Invalid JSON/schema returns 400; payloads over 256 KiB return 413; unknown routes return 404.
- Append one normalized event per NDJSON line to `debug-logs/YYYY-MM-DD.ndjson`; include `receivedAt`, `clientId`, and `appVersion` in every stored line.

- [ ] **Step 1: Implement the receiver** using built-in `node:http`, `node:fs/promises`, and `node:path`. Bind only the specified IP and port. Cap request body at 256 KiB, validate the batch before writing, create the log directory as needed, prune daily files older than seven days, print concise request/error summaries, and distinguish `EADDRNOTAVAIL` from `EADDRINUSE` in startup errors.
- [ ] **Step 2: Add `npm run logs:server`** mapped to `node scripts/scrcpy-debug-server.mjs`; ignore `debug-logs/` in git.
- [ ] **Step 3: Document operation** in `README.md`, including the receiver command, `GET /health`, the dated NDJSON path, and `tail -F debug-logs/YYYY-MM-DD.ndjson` for live viewing.
- [ ] **Step 4: Check JavaScript syntax** with `node --check scripts/scrcpy-debug-server.mjs`; expected result is exit code 0.

### Task 2: Pre-connect stream quality controls

**Files:**
- Create: `src/features/connection/streamSettings.ts`
- Modify: `src/features/connection/ConnectionScreen.tsx`
- Modify: `src/features/session/useScrcpySession.ts`
- Modify: `src/native/ScrcpyBridge.ts`
- Modify: `modules/scrcpy-bridge/src/ScrcpyBridgeModule.ts`
- Modify: `modules/scrcpy-bridge/src/ScrcpyBridge.types.ts`
- Modify: `modules/scrcpy-bridge/android/src/main/java/expo/modules/scrcpybridge/ScrcpyBridgeModule.kt`
- Modify: `modules/scrcpy-bridge/android/src/main/java/expo/modules/scrcpybridge/session/ScrcpyServerManager.kt`
- Create: `modules/scrcpy-bridge/android/src/main/java/expo/modules/scrcpybridge/session/ScrcpyVideoSettings.kt`
- Modify: `modules/scrcpy-bridge/android/src/main/java/expo/modules/scrcpybridge/session/ScrcpySessionManager.kt`
- Modify: `modules/scrcpy-bridge/android/src/main/java/expo/modules/scrcpybridge/video/ScrcpyProtocolV5.kt`
- Modify: `modules/scrcpy-bridge/android/src/main/java/expo/modules/scrcpybridge/video/ScrcpyVideoDecoder.kt`

**Interfaces:**
- `ScrcpyVideoSettings`: `maxSize`, `videoBitRate`, `maxFps`, and `videoCodec: 'h264' | 'h265'`.
- Balanced defaults: `1280`, `4000000`, `30`, `h264`.
- Presets: Quality (`1920`, `8000000`, `60`, `h264`), Balanced (`1280`, `4000000`, `30`, `h264`), Unstable (`1024`, `2000000`, `15`, `h264`).
- Manual values: max size `720|1024|1280|1920`, bitrate `1000000|2000000|4000000|8000000`, max FPS `15|30|60`, codec `h264|h265`.
- Native bridge signature: `startSession(maxSize, videoBitRate, maxFps, videoCodec)`. Native code validates each value against the allowlist before manager start.
- Protocol maps `h264` to AVC and `h265` to HEVC; decoder creates `MediaCodec` for the stream codec announced by the server.
- User-facing note: H.265 may require both devices to support HEVC; use H.264 when an H.265 session fails.

- [ ] **Step 1: Define shared video settings and defaults** in `streamSettings.ts` and `ScrcpyBridge.types.ts`; carry settings from the pre-connect screen through `useScrcpySession` into `ScrcpyBridge.startSession`.
- [ ] **Step 2: Add preset and manual segmented controls** before the connect button in `ConnectionScreen.tsx`. Default to Balanced, explain that lower size/rate/FPS reduce network and decoder load, show codec compatibility guidance, and never place the IP or pairing inputs into video diagnostics.
- [ ] **Step 3: Validate native settings and construct the command** in `ScrcpyBridgeModule.kt` and `ScrcpyServerManager.kt`; update `ScrcpySessionManager` to pass the actual stream codec into decoder creation.
- [ ] **Step 4: Add H.265 protocol and MediaCodec support** in `ScrcpyProtocolV5.kt` and `ScrcpyVideoDecoder.kt`. Keep unsupported identifiers as a direct protocol error; surface a codec-specific failure recommending H.264.
- [ ] **Step 5: Run static checks** with `npx tsc --noEmit` and `npm run lint`; expected result is exit code 0 for both.

### Task 3: Host-scoped Android HTTP configuration

**Files:**
- Create: `plugins/with-debug-log-network-security.js`
- Modify: `app.json`

**Interfaces:**
- Consumes: fixed receiver host `192.168.3.167`.
- Produces: generated `res/xml/network_security_config.xml` with default cleartext denied and an exact host exception for `192.168.3.167`; generated manifest points to that resource.

- [ ] **Step 1: Implement the config plugin** with `withAndroidManifest` and `withDangerousMod`; add the network security resource and manifest attribute without editing generated `android/` files.
- [ ] **Step 2: Register the plugin** in `app.json` and set Expo `version` to `1.0.2` so `runtimeVersion: { "policy": "appVersion" }` isolates the new native runtime.
- [ ] **Step 3: Resolve Expo config** with `npx expo config --type public --json`; confirm version `1.0.2` and plugin registration. Inspect the plugin output/config to ensure only the requested receiver IP opts into cleartext.

### Task 4: Native Scrcpy diagnostic event and video metrics

**Files:**
- Modify: `modules/scrcpy-bridge/src/ScrcpyBridge.types.ts`
- Modify: `modules/scrcpy-bridge/src/ScrcpyBridgeModule.ts`
- Modify: `modules/scrcpy-bridge/android/src/main/java/expo/modules/scrcpybridge/ScrcpyBridgeModule.kt`
- Modify: `modules/scrcpy-bridge/android/src/main/java/expo/modules/scrcpybridge/session/ScrcpySessionManager.kt`
- Modify: `modules/scrcpy-bridge/android/src/main/java/expo/modules/scrcpybridge/video/ScrcpyVideoDecoder.kt`

**Interfaces:**
- Produces a module event `onDiagnosticLog` with `{ level: 'debug' | 'info' | 'warn' | 'error', message: string, fields?: Record<string, string | number | boolean | null>, sessionId?: string }`.
- Native reporter signature: `(level, message, fields?, sessionId?) -> Unit`; native callers must omit pairing codes, credentials, screen pixels, and touch coordinates.
- `ScrcpyVideoMetricWindow` fields: `intervalMs`, `receivedFrames`, `decodedFrames`, `queueDrops`, `receivedBytes`, and `averageDecodeMs`.

- [ ] **Step 1: Add the typed Expo module event** to `ScrcpyBridge.types.ts`, declare `Events("onDiagnosticLog")`, and expose the listener typing through the existing native module class.
- [ ] **Step 2: Thread a diagnostic reporter into `ScrcpySessionManager`** from `ScrcpyBridgeModule.kt`; emit connection/session lifecycle and failure events with duration, stable error code, and session id where available.
- [ ] **Step 3: Instrument the video pipeline**: count packets and bytes in `ScrcpySessionManager`; count decoded packets, time spent in `decode`, and dropped queued packets in `ScrcpyVideoDecoder`; emit and reset one `ScrcpyVideoMetricWindow` every 1000 ms from the session worker scope.
- [ ] **Step 4: Keep reports off the frame path** by updating atomic/window counters in the video callbacks and only dispatching the aggregated Expo event from the interval job; never perform HTTP or synchronous disk work in Kotlin.

### Task 5: App-wide log capture and batch transport

**Files:**
- Create: `src/debug/remoteLogClient.ts`
- Create: `src/debug/installRemoteLogCapture.ts`
- Modify: `src/app/_layout.tsx`
- Modify: `src/features/session/useScrcpySession.ts`
- Modify: `modules/scrcpy-bridge/src/ScrcpyBridge.types.ts` (if event fields need alignment)

**Interfaces:**
- `RemoteLogClient.log(level, source, message, fields?, sessionId?) -> void` never throws into the caller.
- `RemoteLogClient.configure({ appVersion: string, clientId: string }) -> void` sets the envelope metadata once during startup; derive the version from existing `expo-constants` and generate a random per-process client id without a new dependency.
- `RemoteLogClient.setSessionId(sessionId: string | null) -> void` tags app events with the current session.
- `installRemoteLogCapture() -> void` is idempotent; preserves original console methods and React Native's existing global exception handler.
- Envelope endpoint: `http://192.168.3.167:6767/logs`, schema version `1`, maximum 50 events or 2 seconds per batch, maximum queue 1000 events, maximum serialized event size 4 KiB, retry backoff capped at 60 seconds.

- [ ] **Step 1: Implement the transport** with batch construction, fetch POST, a fixed-size in-memory queue, oldest-first eviction at capacity, timer/size-triggered flush, bounded retry, and no console output from transport failure paths.
- [ ] **Step 2: Implement safe serialization and redaction** for console arguments and error stacks; clip event fields at 4 KiB, replace cycles/unsupported objects with summaries, and redact keys/patterns for pairing codes, tokens, passwords, and authorization headers.
- [ ] **Step 3: Install capture once from `_layout.tsx`**; configure the client with `Constants.expoConfig?.version` and a random per-process id, wrap `console.log/info/warn/error/debug`, preserve their original behavior, forward global JS exceptions, and subscribe to `ScrcpyBridge.onDiagnosticLog` as source `native`.
- [ ] **Step 4: Add app lifecycle and session context logs** in the collector/session hook; capture app foreground/background changes, flush queued events when backgrounding, call `setSessionId` when `startSession()` resolves, and clear it on disconnect. Capture unhandled promise rejections when surfaced by React Native's rejection handler/console. Do not log form contents or pairing-code values, and do not write mobile logs to disk.
- [ ] **Step 5: Run project static checks** with `npx tsc --noEmit` and `npm run lint`; expected result is exit code 0 for both.

### Task 6: Build the native Preview APK and start the receiver

**Files:**
- No additional source files; outputs are the EAS build artifact and a running receiver process.

**Interfaces:**
- EAS target: Android, profile `preview`, channel `preview`, APK, app/runtime `1.0.2`; existing `autoIncrement` advances remote Android `versionCode`.
- Runtime command: `npm run logs:server`, bound to `192.168.3.167:6767`.

- [ ] **Step 1: Submit the authorized native Preview build** with `EAS_SKIP_AUTO_FINGERPRINT=1 npx eas-cli@latest build --platform android --profile preview --non-interactive`.
- [ ] **Step 2: Confirm EAS metadata** reports `FINISHED`, Android APK artifact, app/runtime `1.0.2`, and the incremented `versionCode`; provide the install/download link.
- [ ] **Step 3: Start the local receiver** with `npm run logs:server` and keep the process attached to a live session; report its bound URL and the NDJSON path to follow while reproducing the freeze.

---

## Plan self-review

- Spec coverage: receiver routes, bounded request size, NDJSON/day rotation/retention, pre-connect presets/manual stream settings, AVC/HEVC decode, console and uncaught JS errors, native lifecycle, one-second video metrics, bounded async sender, redaction, offline behavior, README usage, native runtime bump, and Preview APK each map to a task.
- Step scan: each step changes one concern or produces one command result; route paths, limits, event fields, retry/queue bounds, host, port, retention, allowed stream settings, and version are fixed above.
- Type consistency: `onDiagnosticLog` carries the same level/message/fields/session shape from Kotlin to TypeScript and into `RemoteLogClient.log`; server envelope names match the sender.
- Settings interface: Task 2 stores one `ScrcpyVideoSettings` shape, threads it from screen to bridge, validates it natively, and selects the decoder from the protocol header.
- Review focus: startup bind failures and body validation belong to Task 1; settings validation and unavailable HEVC to Task 2; host scope to Task 3; event rate to Task 4; network failure, bounds, and redaction to Task 5.
- Proportion: the plan covers one cohesive diagnostics pipeline and its native Preview delivery; no new library or separate UI is introduced.
