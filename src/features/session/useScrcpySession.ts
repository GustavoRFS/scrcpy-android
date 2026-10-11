import { useCallback, useRef, useState } from 'react';

import { errorMessage, ScrcpyBridge } from '@/native/ScrcpyBridge';
import type { StreamError, StreamInfo, StreamState, TargetInfo } from '@/native/ScrcpyBridge';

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

  const pair = useCallback(async (host: string, pairingPort: number, pairingCode: string) => {
    setError(null);
    setPhase('pairing');
    try {
      await ScrcpyBridge.pairTarget(host, pairingPort, pairingCode);
      setPaired(true);
      setPairedHost(host.trim());
      setPhase('paired');
    } catch (cause) {
      const message = errorMessage(cause);
      setError(message);
      setPhase('error');
      throw cause;
    }
  }, []);

  const connect = useCallback(async (host: string, connectionPort: number) => {
    setError(null);
    setPhase('connecting');
    try {
      const connectedTarget = await ScrcpyBridge.connectTarget(host, connectionPort);
      setTarget(connectedTarget);
      setSessionId(null);
      setStreamInfo(null);
      setPhase('connected');
    } catch (cause) {
      const message = errorMessage(cause);
      setError(message);
      setPhase('error');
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
    try {
      const started = await ScrcpyBridge.startSession();
      setSessionId(started.sessionId);
      setPhase('starting');
    } catch (cause) {
      setError(errorMessage(cause));
      setPhase('error');
    } finally {
      startPending.current = false;
    }
  }, []);

  const onStreamInfo = useCallback((info: StreamInfo) => {
    setStreamInfo(info);
  }, []);

  const onStreamError = useCallback((streamError: StreamError) => {
    setError(streamError.message);
    setPhase('error');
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
  }, []);

  const disconnect = useCallback(() => {
    if (disconnectPending.current) return disconnectPending.current;
    const pending = (async () => {
      setPhase('disconnecting');
      try {
        await ScrcpyBridge.disconnect();
      } catch {
        // Disconnect is idempotent; clear the screen even if the ADB transport already died.
      } finally {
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
