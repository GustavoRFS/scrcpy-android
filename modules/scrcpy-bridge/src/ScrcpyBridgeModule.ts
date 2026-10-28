import { NativeModule, requireNativeModule } from 'expo';

import type { ScrcpyBridgeModuleEvents, TargetInfo } from './ScrcpyBridge.types';

declare class ScrcpyBridgeModule extends NativeModule<ScrcpyBridgeModuleEvents> {
  setImmersiveMode(enabled: boolean): Promise<void>;
  pairTarget(host: string, pairingPort: number, pairingCode: string): Promise<void>;
  connectTarget(host: string, connectionPort: number): Promise<TargetInfo>;
  startSession(maxSize: number, videoBitRate: number, maxFps: number, videoCodec: 'h264' | 'h265', preferHardwareDecoder: boolean): Promise<{ sessionId: string }>;
  disconnect(): Promise<void>;
}

export default requireNativeModule<ScrcpyBridgeModule>('ScrcpyBridge');
