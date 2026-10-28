import { NativeModule, requireNativeModule } from 'expo';

import type { ScrcpyBridgeModuleEvents, ScrcpySessionSettings, TargetInfo } from './ScrcpyBridge.types';

declare class ScrcpyBridgeModule extends NativeModule<ScrcpyBridgeModuleEvents> {
  setImmersiveMode(enabled: boolean): Promise<void>;
  pairTarget(host: string, pairingPort: number, pairingCode: string): Promise<void>;
  connectTarget(host: string, connectionPort: number): Promise<TargetInfo>;
  startSession(settings: ScrcpySessionSettings): Promise<{ sessionId: string }>;
  disconnect(): Promise<void>;
}

export default requireNativeModule<ScrcpyBridgeModule>('ScrcpyBridge');
