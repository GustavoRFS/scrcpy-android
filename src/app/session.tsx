import { useCallback, useEffect, useRef } from 'react';
import { AppState, BackHandler, View } from 'react-native';
import { useRouter } from 'expo-router';

import { SessionScreen } from '@/features/session/SessionScreen';
import { useScrcpySessionContext } from '@/features/session/ScrcpySessionProvider';
import { ScrcpyBridge } from '@/native/ScrcpyBridge';

export default function SessionRoute() {
  const router = useRouter();
  const session = useScrcpySessionContext();
  const { target, phase, startSession, disconnect, sessionId, streamInfo, error, onStreamInfo, onStreamError, onStreamStateChange } = session;
  const hadConnection = useRef(Boolean(target));
  const exitPending = useRef(false);

  useEffect(() => {
    void ScrcpyBridge.setImmersiveMode(true).catch(() => undefined);
    return () => {
      void ScrcpyBridge.setImmersiveMode(false).catch(() => undefined);
    };
  }, []);

  useEffect(() => {
    if (target) {
      hadConnection.current = true;
    } else if (!hadConnection.current) {
      router.replace('/');
    }
    if (target && phase === 'connected') {
      void startSession();
    }
  }, [router, phase, startSession, target]);

  const disconnectAndReturn = useCallback(async () => {
    if (exitPending.current) return;
    exitPending.current = true;
    await disconnect();
    router.back();
  }, [router, disconnect]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      void disconnectAndReturn();
      return true;
    });
    return () => subscription.remove();
  }, [disconnectAndReturn]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'background' && target && phase !== 'disconnecting') {
        void disconnectAndReturn();
      }
    });
    return () => subscription.remove();
  }, [disconnectAndReturn, phase, target]);

  if (!target) return <View style={{ flex: 1, backgroundColor: '#07121E' }} />;

  return (
    <SessionScreen
      phase={phase}
      target={target}
      sessionId={sessionId}
      streamInfo={streamInfo}
      error={error}
      onStart={startSession}
      onDisconnect={() => { void disconnectAndReturn(); }}
      onStreamInfo={onStreamInfo}
      onStreamError={onStreamError}
      onStreamStateChange={onStreamStateChange}
    />
  );
}
