import { useCallback, useRef, useState } from 'react';

import { errorCode, errorMessage, ScrcpyBridge } from '@/native/ScrcpyBridge';
import type { StreamError, StreamInfo, StreamState, TargetInfo } from '@/native/ScrcpyBridge';
import type { ScrcpySessionSettings } from '../../../modules/scrcpy-bridge/src/ScrcpyBridge.types';
import { DEFAULT_SESSION_SETTINGS } from '@/features/connection/streamSettings';
import { RemoteLogClient } from '@/debug/remoteLogClient';

export type SessionPhase =
  | 'idle'
  | 'pairing'
  | 'paired'
  | 'connecting'
  | 'connected'
  | 'starting'
  | 'streaming'
  | 'disconnecting'
  | 'error';

export function useScrcpySession() {
  const [phase, setPhase] = useState<SessionPhase>('idle');
  const [paired, setPaired] = useState(false);
  const [pairedHost, setPairedHost] = useState<string | null>(null);
  const [target, setTarget] = useState<TargetInfo | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [streamInfo, setStreamInfo] = useState<StreamInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const startPending = useRef(false);
  const disconnectPending = useRef<Promise<void> | null>(null);
  const selectedSessionSettings = useRef<ScrcpySessionSettings>(DEFAULT_SESSION_SETTINGS);

  const pair = useCallback(async (host: string, pairingPort: number, pairingCode: string) => {
    const startedAt = Date.now();
    setError(null);
    setPhase('pairing');
    RemoteLogClient.log('info', 'adb.pairing', 'ADB pairing requested');
    try {
      await ScrcpyBridge.pairTarget(host, pairingPort, pairingCode);
      setPaired(true);
      setPairedHost(host.trim());
      setPhase('paired');
      RemoteLogClient.log('info', 'adb.pairing', 'ADB pairing completed', { durationMs: Date.now() - startedAt });
    } catch (cause) {
      const message = errorMessage(cause);
      setError(message);
      setPhase('error');
      RemoteLogClient.log('warn', 'adb.pairing', 'ADB pairing failed', {
        code: errorCode(cause) ?? 'PAIRING_REJECTED',
        durationMs: Date.now() - startedAt,
      });
      throw cause;
    }
  }, []);

  const connect = useCallback(async (host: string, connectionPort: number, sessionSettings: ScrcpySessionSettings) => {
    const startedAt = Date.now();
    setError(null);
    setPhase('connecting');
    selectedSessionSettings.current = { ...sessionSettings };
    RemoteLogClient.log('info', 'adb.connection', 'ADB connection requested');
    try {
      const connectedTarget = await ScrcpyBridge.connectTarget(host, connectionPort);
      setTarget(connectedTarget);
      setSessionId(null);
      setStreamInfo(null);
      setPhase('connected');
      RemoteLogClient.log('info', 'adb.connection', 'ADB connection established', { durationMs: Date.now() - startedAt });
    } catch (cause) {
      const message = errorMessage(cause);
      setError(message);
      setPhase('error');
      RemoteLogClient.log('warn', 'adb.connection', 'ADB connection failed', {
        code: errorCode(cause) ?? 'ADB_CONNECT_FAILED',
        durationMs: Date.now() - startedAt,
      });
      throw cause;
    }
  }, []);

  const resetPairing = useCallback(() => {
    setPaired(false);
    setPairedHost(null);
  }, []);

  const startSession = useCallback(async () => {
    if (startPending.current) return;
    startPending.current = true;
    setError(null);
    setPhase('starting');
    const settings = selectedSessionSettings.current;
    RemoteLogClient.log('info', 'scrcpy.session', 'Scrcpy session start requested', {
      maxSize: settings.maxSize,
      videoBitRate: settings.videoBitRate,
      maxFps: settings.maxFps,
      videoCodec: settings.videoCodec,
      preferHardwareDecoder: settings.preferHardwareDecoder,
      videoSource: settings.videoSource,
      cameraZoom: settings.cameraZoom,
      audioSource: settings.audioSource,
    });
    try {
      const started = await ScrcpyBridge.startSession(settings);
      RemoteLogClient.setSessionId(started.sessionId);
      setSessionId(started.sessionId);
      setPhase('starting');
      RemoteLogClient.log('info', 'scrcpy.session', 'Scrcpy session started', {}, started.sessionId);
    } catch (cause) {
      setError(errorMessage(cause));
      setPhase('error');
      RemoteLogClient.log('error', 'scrcpy.session', 'Scrcpy session start failed', {
        code: errorCode(cause) ?? 'SCRCPY_START_FAILED',
        message: errorMessage(cause),
      });
    } finally {
      startPending.current = false;
    }
  }, []);

  const onStreamInfo = useCallback((info: StreamInfo) => {
    setStreamInfo(info);
    RemoteLogClient.log('debug', 'scrcpy.video', 'Video stream metadata updated', {
      width: info.width,
      height: info.height,
      rotation: info.rotation,
    });
  }, []);

  const onStreamError = useCallback((streamError: StreamError) => {
    setError(streamError.message);
    setPhase('error');
    RemoteLogClient.log('error', 'scrcpy.video', 'Video stream error', {
      code: streamError.code,
      message: streamError.message,
    });
  }, []);

  const onStreamStateChange = useCallback((streamState: StreamState) => {
    if (streamState.state === 'streaming') {
      setError(null);
      setPhase('streaming');
    } else if (streamState.state === 'error') {
      setPhase('error');
    } else if (streamState.state === 'starting') {
      setPhase('starting');
    }
    RemoteLogClient.log('info', 'scrcpy.session', `Stream state changed to ${streamState.state}`, { state: streamState.state });
  }, []);

  const disconnect = useCallback(() => {
    if (disconnectPending.current) return disconnectPending.current;
    const pending = (async () => {
      setPhase('disconnecting');
      RemoteLogClient.log('info', 'scrcpy.session', 'Disconnect requested');
      try {
        await ScrcpyBridge.disconnect();
      } catch {
        // Disconnect is idempotent; clear the screen even if the ADB transport already died.
      } finally {
        RemoteLogClient.setSessionId(null);
        setTarget(null);
        setSessionId(null);
        setStreamInfo(null);
        setError(null);
        setPhase('idle');
      }
    })();
    disconnectPending.current = pending;
    void pending.finally(() => { disconnectPending.current = null; });
    return pending;
  }, []);

  return {
    phase,
    paired,
    pairedHost,
    resetPairing,
    target,
    sessionId,
    streamInfo,
    error,
    pair,
    connect,
    startSession,
    disconnect,
    onStreamInfo,
    onStreamError,
    onStreamStateChange,
  };
}
