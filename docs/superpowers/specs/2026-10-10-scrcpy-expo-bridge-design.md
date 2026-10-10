# Expo scrcpy Android Bridge — Design

**Date:** 2026-10-10  
**Status:** Conversational design approved; awaiting specification review

## Purpose

Create a new Expo / React Native Android app that pairs with a second Android device over wireless ADB, starts the scrcpy server on that target, displays its screen, and forwards touch input. The workspace is currently empty, so this is a greenfield app.

## MVP scope

### Included

- Android controller app built with Expo and TypeScript.
- A local Expo module implemented in Kotlin, used only by this app.
- Pairing with the target's Wireless debugging pairing endpoint and pairing code.
- Connecting to the target's separate ADB connection endpoint after pairing.
- Starting a version-pinned official scrcpy server on the target.
- Live H.264 screen display and touch interaction, including taps, drags, and multi-touch gestures.
- Session status, actionable connection errors, and explicit disconnect/cleanup.
- Manual host and port entry; the controller and target are on the same local network.

### Excluded from the first MVP

- Audio, keyboard shortcuts, clipboard synchronization, recording, file transfer, and multiple simultaneous targets.
- USB OTG transport and automatic mDNS discovery.
- iOS and web support.
- Background streaming after the user leaves the session screen.

The target must have Developer options and Wireless debugging enabled. The wireless ADB pairing workflow requires Android 11 or newer on the target. The controller's minimum Android version will follow the selected Expo SDK and the ADB library's Android support.

## User flow

1. The target user enables Wireless debugging and opens its pairing-code screen.
2. On the controller, the user enters the target IP address, pairing port, and temporary pairing code.
3. The app pairs with the target, then asks for the target's ADB connection port. The pairing port and connection port are distinct values shown in different places in Android's Wireless debugging settings.
4. The app connects to the target, uploads and starts the bundled scrcpy server, then opens a streaming session.
5. The app renders the target screen. Taps, drags, and multi-touch gestures on the rendered view are sent to the target.
6. Disconnect closes the stream and decoder, ends the server session, removes any ADB forwarding state created for the session, and returns to the connection screen.

The UI is intentionally limited to a connection/pairing screen and a session screen. It will explain where to find the pairing and connection endpoints and show the current state without exposing protocol implementation details.

## Architecture

### Expo application

- Start a new Expo app using the supported stable Expo SDK available at implementation time.
- Keep the JavaScript side responsible for the connection form, session screen, lifecycle presentation, and user-facing errors.
- Use a custom development build. Expo Go cannot load the app's local Kotlin module.
- Keep the app Android-only in this MVP.

### Local Kotlin Expo module

Create `modules/scrcpy-bridge` as a local module with Android support. Its responsibilities are:

1. Pair and connect to the target through ADB.
2. Transfer and launch the pinned scrcpy server artifact.
3. Establish the scrcpy video and control streams.
4. Decode and render H.264 frames natively.
5. Translate touch coordinates and pointer actions into scrcpy control messages.
6. Report session state and errors to JavaScript, and own deterministic cleanup.

The module should expose asynchronous operations for pairing, connecting, starting a stream, and disconnecting, plus events for session state, video dimensions/rotation, and failures. A single active session is supported.

### ADB transport

Use Kadb, a Kotlin ADB client, for wireless pairing, ADB shell, file transfer, and supported forwarding operations. Pin the dependency version and review its license and Android compatibility during implementation. Keep ADB identity material in app-private storage; keep the pairing code transient and never log it.

The scrcpy server listens on an abstract local socket. Before committing to the stream implementation, verify that the selected Kadb API can open or forward ADB streams to that socket. If its public API cannot, add the smallest transport adapter needed on top of Kadb's supported ADB primitives; do not replace the full ADB client without evidence that this is necessary.

### scrcpy session and native rendering

- Bundle the official scrcpy server artifact from the Genymobile repository and pin its exact version. The native client and server must use matching versions.
- Pass a unique session identifier to avoid collisions with another scrcpy process on the target.
- Start the server as the ADB `shell` user through `app_process`, with video and control enabled and audio disabled.
- Implement the matching scrcpy video framing and control-message protocol in Kotlin.
- Render through a native Expo view backed by an Android surface and `MediaCodec`. Encoded frames must not cross the React Native bridge.
- Map the displayed content rectangle, including aspect-ratio padding and rotation, to target screen coordinates before sending pointer events.
- Close sockets, stop the decoder, terminate the server session, and remove forwarding state on disconnect, view teardown, or app shutdown.

The scrcpy client/server protocol is internal and can change between releases. The server artifact, protocol implementation, and documented version constant must therefore be updated together.

## Native / JavaScript contract

The TypeScript API should expose a small surface such as:

- `pairTarget(host, pairingPort, pairingCode)`
- `connectTarget(host, connectionPort)`
- `startSession(options)`
- `disconnect()`
- `ScrcpyStreamView`, a native view that renders the active session and captures pointer input
- Events for state transitions, video size/rotation, and structured errors

The API names may change to fit Expo Modules conventions, but video frame bytes and raw ADB credentials must not be sent through JavaScript. State transitions should be explicit: `idle`, `pairing`, `paired`, `connecting`, `connected`, `starting`, `streaming`, `disconnecting`, and `error`.

## Error handling and cleanup

Convert native failures into stable error codes with user-facing messages for at least:

- Invalid or expired pairing code.
- Pairing or ADB connection timeout/refusal.
- Target no longer reachable or Wireless debugging disabled.
- Server transfer/start failure.
- Scrcpy version/protocol mismatch or malformed stream.
- Decoder or native surface failure.
- Session unexpectedly closed.

Every failure path must release the session's sockets, decoder, shell process, and ADB forwarding state. The user can retry without restarting the app. Pairing codes must not appear in logs or persistent storage.

## Compatibility, licensing, and constraints

- Target: Android 11+ with Wireless debugging pairing enabled.
- Transport: same local network; target IP and both ADB ports are supplied by the user.
- No backend or account is needed.
- Use only the official Genymobile scrcpy server artifact. Preserve its Apache 2.0 notices and notices for Kadb and other bundled dependencies.
- Validate input-event behavior on physical devices; some manufacturers impose additional debugging or input-injection settings.

## Acceptance criteria

On two physical Android devices on the same local network:

1. The controller can pair with the target using its Wireless debugging pairing code.
2. The controller can connect using the target's ADB connection endpoint and start a scrcpy session.
3. The target screen appears in the native stream view without routing video frames through JavaScript.
4. Taps, drags, and multi-touch gestures from the stream view are reflected on the target.
5. Disconnect and error paths release the session so a subsequent attempt can connect cleanly.
6. A custom Expo development build compiles and runs with the local module; the app does not claim Expo Go support.

Verification will be manual on physical devices. Automated tests are not part of this design.

## Alternatives considered

1. **Kadb plus a minimal Kotlin scrcpy client in a local Expo module — selected.** Keeps the UI in Expo and the latency-sensitive transport, decoding, and input native. It reuses ADB functionality while keeping the Expo integration focused on one app.
2. **Adapt an existing Android scrcpy client.** Could reduce initial protocol work, but would couple the module to a separate app's internal structure and integration assumptions. Revisit only if the native implementation proves reusable and its maintenance/license profile is suitable.
3. **Port the desktop C/SDL/FFmpeg client.** Offers broad feature parity but adds a much larger native dependency and porting surface than the MVP needs.

## Main risks and early validation

1. Confirm the ADB library can open/forward the scrcpy abstract sockets. Validate this before building the full UI.
2. Confirm the selected scrcpy release's server artifact, framing, touch messages, and cleanup behavior as one version-matched unit.
3. Validate MediaCodec surface lifecycle and coordinate mapping across rotation and aspect-ratio changes on physical devices.
4. Validate pairing and input behavior on at least one current Android target and one additional OEM/device configuration.

## References

- [scrcpy developer documentation](https://github.com/Genymobile/scrcpy/blob/master/doc/develop.md)
- [scrcpy official repository](https://github.com/Genymobile/scrcpy)
- [Android wireless debugging / ADB documentation](https://developer.android.com/tools/adb)
- [Kadb repository and API overview](https://github.com/flyfishxu/Kadb)
- [Expo Modules API](https://docs.expo.dev/modules/overview/)
