import { createContext, useContext, type PropsWithChildren } from 'react';

import { useScrcpySession } from '@/features/session/useScrcpySession';

type SessionContextValue = ReturnType<typeof useScrcpySession>;

const SessionContext = createContext<SessionContextValue | null>(null);

export function ScrcpySessionProvider({ children }: PropsWithChildren) {
  const session = useScrcpySession();
  return <SessionContext.Provider value={session}>{children}</SessionContext.Provider>;
}

export function useScrcpySessionContext() {
  const session = useContext(SessionContext);
  if (!session) throw new Error('useScrcpySessionContext must be used inside ScrcpySessionProvider');
  return session;
}
