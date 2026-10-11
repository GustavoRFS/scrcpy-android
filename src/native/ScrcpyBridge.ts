import NativeScrcpyBridge from '../../modules/scrcpy-bridge/src/ScrcpyBridgeModule';
import type { BridgeErrorCode, ScrcpyVideoSettings, StreamError, StreamInfo, StreamState, TargetInfo } from '../../modules/scrcpy-bridge/src/ScrcpyBridge.types';

export type { BridgeErrorCode, ScrcpyVideoSettings, StreamError, StreamInfo, StreamState, TargetInfo };

export const ScrcpyBridge = NativeScrcpyBridge;

export function errorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code : undefined;
}

export function errorMessage(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string' && message.trim()) return message;
  }
  return 'Não foi possível concluir a operação. Confira a conexão e tente novamente.';
}
