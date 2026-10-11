import { NativeModule, requireNativeModule } from 'expo';

import { ScrcpyBridgeModuleEvents } from './ScrcpyBridge.types';

declare class ScrcpyBridgeModule extends NativeModule<ScrcpyBridgeModuleEvents> {
  setValueAsync(value: string): Promise<void>;
}

export default requireNativeModule<ScrcpyBridgeModule>('ScrcpyBridge');
