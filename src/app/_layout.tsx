import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { ScrcpySessionProvider } from '@/features/session/ScrcpySessionProvider';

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
