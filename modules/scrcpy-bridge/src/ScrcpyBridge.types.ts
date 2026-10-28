import type { StyleProp, ViewStyle } from 'react-native';

export type NativeDiagnosticLog = {
  level: 'debug' | 'info' | 'warn' | 'error';
  message: string;
  fields?: Record<string, string | number | boolean | null>;
  sessionId?: string;
};

export type ScrcpyBridgeModuleEvents = {
  onDiagnosticLog: (event: NativeDiagnosticLog) => void;
};

export type TargetInfo = {
  model: string;
};

export type ScrcpyVideoSettings = {
  maxSize: 720 | 1024 | 1280 | 1920;
  videoBitRate: 1_000_000 | 2_000_000 | 4_000_000 | 8_000_000;
  maxFps: 15 | 30 | 60;
  videoCodec: 'h264' | 'h265';
  preferHardwareDecoder: boolean;
};

export type ScrcpySessionSettings = ScrcpyVideoSettings & {
  videoSource: 'display' | 'camera-front' | 'camera-back';
  cameraZoom: 0.7 | 1;
  audioSource: 'output' | 'mic';
};

export type BridgeErrorCode =
  | 'INVALID_ENDPOINT'
  | 'PAIRING_REJECTED'
  | 'PAIRING_TIMEOUT'
  | 'ADB_CONNECT_FAILED'
  | 'TARGET_UNREACHABLE'
  | 'CONNECTION_ACTIVE'
  | 'APP_CONTEXT_UNAVAILABLE'
  | 'IDENTITY_STORE_FAILED'
  | 'SESSION_ACTIVE'
  | 'INVALID_STREAM_SETTINGS'
  | 'SCRCPY_START_FAILED'
  | 'SCRCPY_PROTOCOL_ERROR'
  | 'SCRCPY_DECODE_ERROR'
  | 'SCRCPY_STREAM_CLOSED';

export type StreamInfo = {
  width: number;
  height: number;
  rotation: number;
  deviceName: string;
};

export type StreamError = {
  code: BridgeErrorCode | string;
  message: string;
};

export type StreamState = {
  state: 'starting' | 'streaming' | 'error' | 'disconnected';
};

export type ScrcpyStreamViewProps = {
  sessionId: string;
  onStreamInfo?: (event: { nativeEvent: StreamInfo }) => void;
  onStreamError?: (event: { nativeEvent: StreamError }) => void;
  onStreamStateChange?: (event: { nativeEvent: StreamState }) => void;
  style?: StyleProp<ViewStyle>;
};
