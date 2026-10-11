import { Stack } from 'expo-router';
import Constants from 'expo-constants';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { installRemoteLogCapture } from '@/debug/installRemoteLogCapture';
import { ScrcpySessionProvider } from '@/features/session/ScrcpySessionProvider';

installRemoteLogCapture(Constants.expoConfig?.version ?? 'unknown');

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <ScrcpySessionProvider>
        <StatusBar style="light" />
        <Stack screenOptions={{ headerShown: false }} />
      </ScrcpySessionProvider>
    </SafeAreaProvider>
  );
}
