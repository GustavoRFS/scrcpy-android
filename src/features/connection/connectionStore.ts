import { createMMKV } from 'react-native-mmkv';
import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';

import type { ScrcpyVideoSettings } from '@/native/ScrcpyBridge';
import type { ScrcpySessionSettings } from '../../../modules/scrcpy-bridge/src/ScrcpyBridge.types';
import { DEFAULT_SESSION_SETTINGS, DEFAULT_STREAM_SETTINGS } from './streamSettings';

export type SavedDevice = {
  id: string;
  name: string;
  host: string;
  connectionPort: string;
  settings: ScrcpySessionSettings;
};

export type SaveDeviceResult =
  | { status: 'saved'; device: SavedDevice }
  | { status: 'duplicate'; device: SavedDevice };

export type NewSavedDevice = Omit<SavedDevice, 'id'>;

type ConnectionStore = {
  host: string;
  connectionPort: string;
  pairingPort: string;
  streamSettings: ScrcpyVideoSettings;
  devices: SavedDevice[];
  lastConnectedDeviceId: string | null;
  autoConnectOnLaunch: boolean;
  setHost: (host: string) => void;
  setConnectionPort: (port: string) => void;
  setPairingPort: (port: string) => void;
  setStreamSettings: (settings: ScrcpyVideoSettings) => void;
  setAutoConnectOnLaunch: (enabled: boolean) => void;
  saveDevice: (device: NewSavedDevice) => SaveDeviceResult;
  removeDevice: (deviceId: string) => void;
  updateDeviceSettings: (deviceId: string, settings: ScrcpySessionSettings) => void;
  markDeviceConnected: (deviceId: string) => void;
};

type PersistedConnectionStore = {
  host?: unknown;
  connectionPort?: unknown;
  pairingPort?: unknown;
  streamSettings?: unknown;
  devices?: unknown;
  lastConnectedDeviceId?: unknown;
  autoConnectOnLaunch?: unknown;
};

function isSavedDevice(value: unknown): value is SavedDevice {
  if (!value || typeof value !== 'object') return false;
  const device = value as Partial<SavedDevice>;
  return typeof device.id === 'string' && typeof device.name === 'string' &&
    typeof device.host === 'string' && typeof device.connectionPort === 'string' &&
    Boolean(device.settings && typeof device.settings === 'object');
}

function normalizeEndpoint(host: string, port: string) {
  const trimmedPort = port.trim();
  const numericPort = trimmedPort ? Number(trimmedPort) : 5555;
  const normalizedPort = Number.isFinite(numericPort) ? String(numericPort) : trimmedPort;
  return `${host.trim().toLowerCase()}\u0000${normalizedPort}`;
}

function settingsWithDefaults(settings: unknown): ScrcpySessionSettings {
  return { ...DEFAULT_SESSION_SETTINGS, ...(settings && typeof settings === 'object' ? settings : {}) } as ScrcpySessionSettings;
}

function migratePersistedState(state: unknown, version: number): PersistedConnectionStore {
  const persisted = (state && typeof state === 'object' ? state : {}) as PersistedConnectionStore;
  if (version >= 2) return persisted;

  // Version 1 stored a single profile. Keep its video options and upgrade it
  // to a device record exactly once during Zustand's version migration.
  if (Array.isArray(persisted.devices)) return persisted;
  const host = typeof persisted.host === 'string' ? persisted.host.trim() : '';
  const connectionPort = typeof persisted.connectionPort === 'string' ? persisted.connectionPort : '';
  if (!host) return { ...persisted, devices: [], lastConnectedDeviceId: null };

  const device: SavedDevice = {
    id: 'legacy-default',
    name: host,
    host,
    connectionPort,
    settings: settingsWithDefaults(persisted.streamSettings),
  };
  const autoConnectOnLaunch = persisted.autoConnectOnLaunch === true;
  return {
    ...persisted,
    devices: [device],
    lastConnectedDeviceId: autoConnectOnLaunch ? device.id : null,
  };
}

const mmkv = createMMKV({ id: 'scrcpy-connection-profile' });

const mmkvStateStorage: StateStorage = {
  getItem: (name) => mmkv.getString(name) ?? null,
  setItem: (name, value) => mmkv.set(name, value),
  removeItem: (name) => { mmkv.remove(name); },
};

export const useConnectionStore = create<ConnectionStore>()(
  persist<ConnectionStore, [], [], PersistedConnectionStore>(
    (set, get) => ({
      host: '',
      connectionPort: '',
      pairingPort: '',
      streamSettings: { ...DEFAULT_STREAM_SETTINGS },
      devices: [],
      lastConnectedDeviceId: null,
      autoConnectOnLaunch: false,
      setHost: (host) => set({ host }),
      setConnectionPort: (connectionPort) => set({ connectionPort }),
      setPairingPort: (pairingPort) => set({ pairingPort }),
      setStreamSettings: (streamSettings) => set({ streamSettings }),
      setAutoConnectOnLaunch: (autoConnectOnLaunch) => set({ autoConnectOnLaunch }),
      saveDevice: (input) => {
        const host = input.host.trim();
        const connectionPort = input.connectionPort.trim();
        const state = get();
        const endpoint = normalizeEndpoint(host, connectionPort);
        const duplicate = state.devices.find((device) =>
          normalizeEndpoint(device.host, device.connectionPort) === endpoint);
        if (duplicate) return { status: 'duplicate', device: duplicate };

        let id: string;
        do {
          id = `device-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        } while (state.devices.some((device) => device.id === id));

        const device: SavedDevice = {
          id,
          name: input.name.trim() || host,
          host,
          connectionPort,
          settings: settingsWithDefaults(input.settings),
        };
        set((current) => ({ devices: [...current.devices, device] }));
        return { status: 'saved', device };
      },
      removeDevice: (deviceId) => set((state) => ({
        devices: state.devices.filter((device) => device.id !== deviceId),
        lastConnectedDeviceId: state.lastConnectedDeviceId === deviceId ? null : state.lastConnectedDeviceId,
      })),
      updateDeviceSettings: (deviceId, settings) => set((state) => ({
        devices: state.devices.map((device) => device.id === deviceId
          ? { ...device, settings: settingsWithDefaults(settings) }
          : device),
      })),
      markDeviceConnected: (deviceId) => set((state) => {
        const device = state.devices.find((item) => item.id === deviceId);
        return device ? {
          lastConnectedDeviceId: deviceId,
          autoConnectOnLaunch: true,
          host: device.host,
          connectionPort: device.connectionPort,
          streamSettings: device.settings,
        } : {};
      }),
    }),
    {
      name: 'scrcpy-connection-profile',
      storage: createJSONStorage<PersistedConnectionStore>(() => mmkvStateStorage),
      version: 2,
      partialize: (state) => ({
        host: state.host,
        connectionPort: state.connectionPort,
        pairingPort: state.pairingPort,
        streamSettings: state.streamSettings,
        devices: state.devices,
        lastConnectedDeviceId: state.lastConnectedDeviceId,
        autoConnectOnLaunch: state.autoConnectOnLaunch,
      }),
      migrate: (persistedState, version) => migratePersistedState(persistedState, version),
      merge: (persistedState, currentState) => {
        const persisted = persistedState as PersistedConnectionStore | undefined;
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
          devices: Array.isArray(persisted?.devices)
            ? persisted.devices.filter(isSavedDevice).map((device) => ({
              ...device,
              settings: settingsWithDefaults(device.settings),
            }))
            : currentState.devices,
          lastConnectedDeviceId: typeof persisted?.lastConnectedDeviceId === 'string' &&
            Array.isArray(persisted.devices) && persisted.devices.some((device) =>
              isSavedDevice(device) && device.id === persisted.lastConnectedDeviceId)
            ? persisted.lastConnectedDeviceId
            : currentState.lastConnectedDeviceId,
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
