import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import { ScrcpySessionProvider } from '@/features/session/ScrcpySessionProvider';

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <ScrcpySessionProvider>
        <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: '#07121E' }}>
          <StatusBar style="light" />
          <Stack screenOptions={{ headerShown: false }} />
        </SafeAreaView>
      </ScrcpySessionProvider>
    </SafeAreaProvider>
  );
}
