import type { StyleProp, ViewStyle } from 'react-native';

export type ScrcpyBridgeModuleEvents = Record<string, never>;

export type TargetInfo = {
  model: string;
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
  | 'SCRCPY_START_FAILED';

export type OnTapEventPayload = Record<string, never>;

export type ScrcpyBridgeViewProps = {
  onTap: (event: { nativeEvent: OnTapEventPayload }) => void;
  style?: StyleProp<ViewStyle>;
};
