# Remote debug logging design

## Goal

Collect enough diagnostics to investigate freezes and slow video in the Scrcpy Android app. The app sends its logs to a receiver running on this Termux machine at `192.168.3.167:6767`. Logging must not block the scrcpy video or touch path.

## Current environment

- The machine currently has `192.168.3.167` assigned to its Wi-Fi interface.
- A bind probe confirmed that `192.168.3.167:6767` was available during design.
- The app is Expo SDK 57, Android-only, and already has a local Kotlin Expo module for ADB and scrcpy.
- The project uses `runtimeVersion` policy `appVersion`; the latest preview APK is version/runtime `1.0.1`.

The server must verify the address and port again when it starts. If the address is no longer assigned or the port is occupied, it exits with a direct explanation instead of binding to every interface or a different port.

## Architecture

### Local receiver

Add a small Node.js HTTP receiver using built-in Node modules, without a new dependency. It listens only on `192.168.3.167:6767` and provides:

- `GET /health` for an availability check.
- `POST /logs` for JSON batches from the app.

The receiver validates each request, limits request size, appends accepted events as newline-delimited JSON under `debug-logs/`, and prints concise receipt/error summaries to its terminal. Files are split by date and old daily files are pruned after seven days. A project script starts the receiver in the foreground so it can be run from Termux and stopped with Ctrl+C.

### App-side collection

Initialize a single app-wide collector early in startup. It captures:

- `console.log`, `info`, `warn`, `error`, and `debug` calls, while preserving normal console behavior.
- Uncaught JavaScript exceptions and unhandled promise rejections, while preserving the previous React Native error handler.
- App lifecycle, ADB connection, scrcpy start/stop, stream state, and stream errors.
- Native video diagnostics aggregated once per second: received/decoded frames, decode time, queue drops, and bytes received. Do not emit one network event per video frame.

Each event includes a UTC timestamp, severity/category, app version, a random per-process client identifier, and current scrcpy session identifier where available. Pairing codes, credentials, and frame contents are never collected. Values are safely serialized and truncated so logging cannot grow without bound.

The collector posts batches on a background timer and after a batch-size threshold. Failed sends use bounded retry with backoff; an in-memory queue has a fixed maximum size and drops oldest events if it fills. Logging/network failures are swallowed by the collector and cannot change connection or stream behavior. No log data is persisted on the phone.

### Android networking

The receiver uses local HTTP. Add Android native network configuration allowing cleartext traffic only to `192.168.3.167` if supported by the generated manifest/config. Do not enable cleartext traffic globally without confirming the host-specific option works. If Android cannot scope the permission to that address through the current Expo prebuild tooling, stop and report the constraint before widening it. The native module event/API and this manifest configuration require a new Android build; an OTA update alone cannot deliver them.

## Log boundary and privacy

“All logs” means events produced by this app and its Scrcpy bridge, including JavaScript console/errors and the native diagnostics listed above. It does not include the Android system's entire `logcat`: third-party apps cannot read that privileged buffer with `READ_LOGS`.

Traffic and saved files are unencrypted and available to devices that can reach this private LAN address. The receiver is bound only to the specified Wi-Fi IP, exposes no log-reading HTTP route, and does not accept connections on the Tailscale or wildcard interfaces. Do not include screen pixels, touch coordinates, pairing codes, or credentials. The app must keep its stream functional when the receiver is stopped or unreachable.

## Delivery and operation

- Start the receiver from the repository using a named package script and leave its terminal open while reproducing a freeze.
- Inspect live events by following the active NDJSON file; retain daily files for seven days.
- Add a config/native change for local HTTP plus native diagnostic events. Increment app version/runtime to `1.0.2` and `versionCode` through the existing preview profile.
- Produce a new EAS Preview APK after implementation; do not publish an OTA for a bundle that depends on the new native API/configuration.

## Completion criteria

1. The receiver starts on `192.168.3.167:6767`, reports a useful startup error if the address/port is unavailable, and exposes a working health route.
2. A log batch is appended as valid NDJSON and appears in the receiver terminal.
3. The app sends console output and uncaught JS errors, plus native Scrcpy lifecycle and once-per-second video metrics, with timestamps and a session identifier.
4. The app continues to stream and control the target when the log receiver is down; the sender remains bounded and does not emit per-frame network requests.
5. Pairing secrets and video/touch content never appear in received logs.
6. A Preview APK builds with the expected new runtime and version code, and the receiver run command and log path are documented in the project README.

## Self-review

- The requested IP/port, local-only listener, receiver behavior, mobile payloads, and offline behavior are explicit.
- Native transport requirements are called out because this is not an OTA-only change.
- “All logs” is bounded to app-owned diagnostics, avoiding an impossible promise to read Android's privileged global `logcat`.
- The main privacy and performance risks are addressed with secret redaction, no payload capture, batching, a bounded queue, and a server bound to one interface.
