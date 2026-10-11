import { useEffect } from 'react';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ConnectionScreen } from '@/features/connection/ConnectionScreen';
import { useScrcpySessionContext } from '@/features/session/ScrcpySessionProvider';

export default function ConnectionRoute() {
  const router = useRouter();
  const session = useScrcpySessionContext();

  useEffect(() => {
    if (session.target) router.push('/session');
  }, [router, session.target]);

  return (
    <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: '#07121E' }}>
      <ConnectionScreen
        phase={session.phase}
        paired={session.paired}
        pairedHost={session.pairedHost}
        error={session.error}
        onResetPairing={session.resetPairing}
        onPair={session.pair}
        onConnect={session.connect}
      />
    </SafeAreaView>
  );
}
