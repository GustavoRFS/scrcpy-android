# Multi Device Sources Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Save several Android devices with individual stream settings, connect quickly, and keep automatic reconnection to the last successfully connected device while enabling screen/camera and audio capture.

**Architecture:** Keep the existing Expo Router connection route and persist device records in its existing Zustand/MMKV store. Pass each device's stream settings through the Expo module to scrcpy 5.0.1, consume raw PCM in Kotlin, and play it with Android `AudioTrack`.

**Tech Stack:** Expo SDK 57, React Native 0.86, `@expo/ui` universal BottomSheet/Picker, Zustand 5, MMKV, Expo Modules API, Kotlin coroutines, scrcpy server 5.0.1.

**Spec:** `docs/superpowers/specs/2026-10-28-multi-device-sources-design.md`

## Global Constraints

- Keep Expo SDK 57 and use `npx expo install @expo/ui` for the SDK-matched UI dependency.
- Keep the native scrcpy server and client protocol aligned at version 5.0.1.
- Persist device endpoints/settings locally; never persist a temporary six-digit ADB pairing code.
- Preserve the current single active session and the last-successful-device auto reconnect behavior.
- Camera capture requires Android 12+ on the target; audio capture requires Android 11+.
- Do not add or run test suites; run the repository-required lint and TypeScript checks, and compile native Android code on `ligma`.

## File Map

- `src/features/connection/connectionStore.ts`: persisted device collection, legacy migration, last-connected ID, CRUD/settings actions.
- `src/features/connection/streamSettings.ts`: default and preset values for video/audio source options.
- `src/features/connection/ConnectionScreen.tsx`: device list, one-tap quick connect, option-sheet state, and error/loading states.
- `src/features/connection/AddDeviceSheet.tsx`: endpoint/name entry and transient pairing-code UI.
- `src/features/connection/DeviceOptionsSheet.tsx`: per-device capture, resolution, bitrate, and advanced stream controls.
- `src/features/session/useScrcpySession.ts`: pass the complete session settings to the native bridge.
- `modules/scrcpy-bridge/src/ScrcpyBridge.types.ts`: session capture setting types.
- `modules/scrcpy-bridge/src/ScrcpyBridgeModule.ts`: typed JavaScript native-module signature.
- `modules/scrcpy-bridge/android/src/main/java/expo/modules/scrcpybridge/ScrcpyBridgeModule.kt`: native argument validation and session startup.
- `modules/scrcpy-bridge/android/src/main/java/expo/modules/scrcpybridge/session/ScrcpyVideoSettings.kt`: validate screen/camera, zoom, audio source, and existing video settings.
- `modules/scrcpy-bridge/android/src/main/java/expo/modules/scrcpybridge/session/ScrcpyServerManager.kt`: construct the scrcpy 5.0.1 server arguments.
- `modules/scrcpy-bridge/android/src/main/java/expo/modules/scrcpybridge/audio/ScrcpyAudioPlayer.kt`: parse raw audio stream frames and write PCM to `AudioTrack`.
- `modules/scrcpy-bridge/android/src/main/java/expo/modules/scrcpybridge/session/ScrcpySessionManager.kt`: open video/audio/control sockets in protocol order and own audio playback lifecycle.
- `README.md`: document device profiles, camera/audio Android requirements, and current runtime/build behavior.
- `app.json`: increment the app version because this feature changes the native runtime and uses the `appVersion` runtime policy.
- `package.json`, `package-lock.json`: SDK-compatible `@expo/ui` dependency.

## Review Focus

- A v1 persisted profile with host, port, custom stream settings, and auto-connect enabled must migrate into a saved device and remain the auto-connect target.
- A duplicate host/port must not create two records; the UI must retain the existing entry.
- A failed manual or automatic connection must not replace the last successfully connected device.
- A camera startup failure must leave the device and its stored settings intact and give camera-specific recovery guidance. The target may clamp a requested zoom to its supported range.
- An audio stream disabled by the target must not terminate video; disconnect and screen teardown must stop playback and release the audio socket/player.

## Tasks

### Task 1: Device settings model and MMKV migration

**Files:**
- Modify: `modules/scrcpy-bridge/src/ScrcpyBridge.types.ts`
- Modify: `src/features/connection/streamSettings.ts`
- Modify: `src/features/connection/connectionStore.ts`

**Interfaces:**
- Add `ScrcpySessionSettings = ScrcpyVideoSettings & { videoSource: 'display' | 'camera-front' | 'camera-back'; cameraZoom: 0.7 | 1; audioSource: 'output' | 'mic' }`.
- Add `SavedDevice = { id: string; name: string; host: string; connectionPort: string; settings: ScrcpySessionSettings }`.
- Store `devices`, `lastConnectedDeviceId`, and `autoConnectOnLaunch`; provide `saveDevice`, `removeDevice`, `updateDeviceSettings`, and `markDeviceConnected` actions.

- [x] Add new source defaults while retaining existing balanced video settings and stream presets.
- [x] Upgrade persistence version from 1 to 2. If the old profile has a non-empty host, migrate it into one stable `legacy-default` record, copy port/settings, and set it as last device only when old auto-connect was enabled.
- [x] Validate host/port duplicates in the store action and update settings by device ID without changing other devices.
- [x] Review migration branches for empty profile, valid legacy profile, and already-versioned device list.

### Task 2: Pass per-device settings through the JS/native API

**Files:**
- Modify: `modules/scrcpy-bridge/src/ScrcpyBridge.types.ts`
- Modify: `modules/scrcpy-bridge/src/ScrcpyBridgeModule.ts`
- Modify: `src/features/session/useScrcpySession.ts`
- Modify: `modules/scrcpy-bridge/android/src/main/java/expo/modules/scrcpybridge/ScrcpyBridgeModule.kt`
- Modify: `modules/scrcpy-bridge/android/src/main/java/expo/modules/scrcpybridge/session/ScrcpyVideoSettings.kt`
- Modify: `modules/scrcpy-bridge/android/src/main/java/expo/modules/scrcpybridge/session/ScrcpyServerManager.kt`

**Interfaces:**
- `ScrcpyBridge.startSession(settings: ScrcpySessionSettings): Promise<{ sessionId: string }>` in TypeScript, represented as positional Expo module arguments for native serialization.
- Kotlin `ScrcpyVideoSettings.validate(...)` validates the new source enums and permits camera zoom `0.7f` or `1f`.

- [x] Pass the entire selected settings object into `useScrcpySession`'s session ref and log only the selected enum/numeric fields.
- [x] Extend the Expo Module function and validation to reject unknown source values and invalid zoom values with `INVALID_STREAM_SETTINGS`.
- [x] Build server args with `video_source=display|camera`, `camera_facing=front|back`, `camera_zoom`, `audio=true`, `audio_codec=raw`, `audio_source=output|mic`, and explicit `send_frame_meta=true` as appropriate.
- [x] Keep screen mode free of camera-only flags and preserve existing codec, FPS, decoder, and bitrate behavior.

### Task 3: Native raw PCM playback and session lifecycle

**Files:**
- Create: `modules/scrcpy-bridge/android/src/main/java/expo/modules/scrcpybridge/audio/ScrcpyAudioPlayer.kt`
- Modify: `modules/scrcpy-bridge/android/src/main/java/expo/modules/scrcpybridge/session/ScrcpySessionManager.kt`

**Interfaces:**
- `ScrcpyAudioPlayer.play(input: InputStream, onUnavailable: () -> Unit)` consumes the four-byte codec ID and framed audio packets from the scrcpy stream, accepts `raw` PCM, and writes 48 kHz stereo PCM16 to `AudioTrack`.
- An explicit disabled-stream codec ID closes only audio and reports a diagnostic; malformed audio frames or socket failures do not fail the video session.

- [x] Open sockets in scrcpy `DesktopConnection` order: video, audio, control; include audio in startup cleanup if any channel fails.
- [x] Start the audio reader in the session worker scope and keep it independent from video decode/metrics.
- [x] Add an audio job/player to `ActiveSession`; stop and release it from normal disconnect, video failure, stream view teardown, and partial-start cleanup.
- [x] Preserve the current video behavior when the server signals audio unavailable, and log the source and unavailability without logging PCM data.

### Task 4: Device list, add form, and per-device options sheet

**Files:**
- Install: SDK-compatible `@expo/ui`
- Create: `src/features/connection/AddDeviceSheet.tsx`
- Create: `src/features/connection/DeviceOptionsSheet.tsx`
- Modify: `src/features/connection/ConnectionScreen.tsx`
- Modify: `package.json`
- Modify: `package-lock.json`

**Interfaces:**
- `AddDeviceSheet` receives visible/busy state and `onSave({ name, host, connectionPort })`; pairing port/code remain transient in component state.
- `DeviceOptionsSheet` receives a `SavedDevice`, its pending state, `onSettingsChange(settings)`, `onConnect(device, transientPairing?)`, `onDismiss`, and `onRemove`.

- [x] Install `@expo/ui` with `npx expo install @expo/ui` and use the universal `BottomSheet`/`Picker` API in SDK 57, wrapped in `Host`.
- [x] Replace the single endpoint form on the connection home screen with persisted device rows, an empty state, an add action, and a one-tap quick-connect action using saved options.
- [x] Tapping the row opens its options sheet with screen/front/back, camera zoom 0.7×/1×, output/microphone, resolution, bitrate, and the existing FPS/codec/decoder controls.
- [x] Save edited options to the selected device; validate IPv4 and port; reject duplicate endpoints; provide remove action and preserve actionable ADB/pair errors.
- [x] Keep the optional wireless-pair flow and ensure its six-digit code is cleared after use and never written to MMKV.

### Task 5: Reconnect from the last device and update documentation

**Files:**
- Modify: `src/features/connection/ConnectionScreen.tsx`
- Modify: `src/app/index.tsx` only if route props need adjustment
- Modify: `README.md`

- [x] Run the existing one-attempt-per-launch guard against the migrated last device and pass its own endpoint/settings to `onConnect`.
- [x] After a successful connection only, persist `lastConnectedDeviceId` and enable auto-connect; leave it unchanged on a failed attempt.
- [x] Document adding/removing devices, one-tap connection, per-device options, target Android version requirements, and the native-build requirement for this change.

### Task 6: Required verification and publish

**Files:**
- Inspect: all changed TypeScript, Kotlin, and project docs.

- [x] Run `npx expo lint`.
- [x] Run `npx tsc --noEmit`.
- [x] Increment `expo.version` so EAS Update does not target the old native runtime.
- [x] Sync the branch to `ligma` and compile the Android development build there; `./gradlew assembleDebug` succeeded.
- [x] Inspect `git diff --check`, confirm generated native files are not tracked, commit the feature, and push the current branch to `origin`.

## Self-review

- Spec coverage: saved devices and per-device settings (Tasks 1 and 4); requested video/audio sources and playback (Tasks 2 and 3); last-success reconnect (Tasks 1 and 5); compatibility and docs (Tasks 4 and 5); validation/publish (Task 6).
- Dependencies: `@expo/ui` is selected at the installed SDK 57 compatible version; no new storage or audio playback dependency is needed.
- Native lifecycle: audio socket opens between video and control, audio failure is isolated from video, and all owned resources are released with the session.
- Tests: no tests will be added or run under the active developer instruction; lint/typecheck/native compilation remain required checks.
