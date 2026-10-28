import { createMMKV } from 'react-native-mmkv';
import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';

import type { ScrcpyVideoSettings } from '@/native/ScrcpyBridge';
import { DEFAULT_STREAM_SETTINGS } from './streamSettings';

type ConnectionStore = {
  host: string;
  connectionPort: string;
  pairingPort: string;
  streamSettings: ScrcpyVideoSettings;
  autoConnectOnLaunch: boolean;
  setHost: (host: string) => void;
  setConnectionPort: (port: string) => void;
  setPairingPort: (port: string) => void;
  setStreamSettings: (settings: ScrcpyVideoSettings) => void;
  setAutoConnectOnLaunch: (enabled: boolean) => void;
};

const mmkv = createMMKV({ id: 'scrcpy-connection-profile' });

const mmkvStateStorage: StateStorage = {
  getItem: (name) => mmkv.getString(name) ?? null,
  setItem: (name, value) => mmkv.set(name, value),
  removeItem: (name) => { mmkv.remove(name); },
};

export const useConnectionStore = create<ConnectionStore>()(
  persist(
    (set) => ({
      host: '',
      connectionPort: '',
      pairingPort: '',
      streamSettings: { ...DEFAULT_STREAM_SETTINGS },
      autoConnectOnLaunch: false,
      setHost: (host) => set({ host }),
      setConnectionPort: (connectionPort) => set({ connectionPort }),
      setPairingPort: (pairingPort) => set({ pairingPort }),
      setStreamSettings: (streamSettings) => set({ streamSettings }),
      setAutoConnectOnLaunch: (autoConnectOnLaunch) => set({ autoConnectOnLaunch }),
    }),
    {
      name: 'scrcpy-connection-profile',
      storage: createJSONStorage<ConnectionStore>(() => mmkvStateStorage),
      version: 1,
      merge: (persistedState, currentState) => {
        const persisted = persistedState as Partial<ConnectionStore> | undefined;
        const savedSettings = persisted?.streamSettings;

        return {
          ...currentState,
          host: typeof persisted?.host === 'string' ? persisted.host : currentState.host,
          connectionPort: typeof persisted?.connectionPort === 'string'
            ? persisted.connectionPort
            : currentState.connectionPort,
          pairingPort: typeof persisted?.pairingPort === 'string'
            ? persisted.pairingPort
            : currentState.pairingPort,
          streamSettings: savedSettings && typeof savedSettings === 'object'
            ? { ...currentState.streamSettings, ...savedSettings }
            : currentState.streamSettings,
          autoConnectOnLaunch: typeof persisted?.autoConnectOnLaunch === 'boolean'
            ? persisted.autoConnectOnLaunch
            : currentState.autoConnectOnLaunch,
        };
      },
    },
  ),
);

let autoReconnectCheckedThisLaunch = false;

export function claimAutoReconnectAttempt() {
  if (autoReconnectCheckedThisLaunch) return false;
  autoReconnectCheckedThisLaunch = true;
  return true;
}
