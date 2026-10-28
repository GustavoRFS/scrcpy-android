import type { ScrcpySessionSettings, ScrcpyVideoSettings } from '../../../modules/scrcpy-bridge/src/ScrcpyBridge.types';

export type StreamPresetName = 'quality' | 'balanced' | 'unstable';

export const DEFAULT_STREAM_SETTINGS: ScrcpyVideoSettings = {
  maxSize: 1280,
  videoBitRate: 4_000_000,
  maxFps: 30,
  videoCodec: 'h264',
  preferHardwareDecoder: false,
};

export const DEFAULT_SESSION_SETTINGS: ScrcpySessionSettings = {
  ...DEFAULT_STREAM_SETTINGS,
  videoSource: 'display',
  cameraZoom: 1,
  audioSource: 'output',
};

export const STREAM_PRESETS: Record<StreamPresetName, ScrcpyVideoSettings> = {
  quality: {
    maxSize: 1920,
    videoBitRate: 8_000_000,
    maxFps: 60,
    videoCodec: 'h264',
    preferHardwareDecoder: false,
  },
  balanced: DEFAULT_STREAM_SETTINGS,
  unstable: {
    maxSize: 1024,
    videoBitRate: 2_000_000,
    maxFps: 15,
    videoCodec: 'h264',
    preferHardwareDecoder: false,
  },
};

export const STREAM_SETTING_CHOICES = {
  maxSize: [720, 1024, 1280, 1920],
  videoBitRate: [1_000_000, 2_000_000, 4_000_000, 8_000_000],
  maxFps: [15, 30, 60],
} as const;

export function getMatchingStreamPreset(settings: ScrcpyVideoSettings): StreamPresetName | null {
  return (Object.entries(STREAM_PRESETS) as [StreamPresetName, ScrcpyVideoSettings][])
    .find(([, preset]) => preset.maxSize === settings.maxSize &&
      preset.videoBitRate === settings.videoBitRate &&
      preset.maxFps === settings.maxFps &&
      preset.videoCodec === settings.videoCodec)?.[0] ?? null;
}

export function formatBitRate(bitRate: number): string {
  return `${bitRate / 1_000_000} Mbps`;
}
