import { createContext, useEffect, useState, type ReactNode } from 'react';
import { wsManager } from './client';
import { useAuth } from '../auth/AuthProvider';
import type { WsConnectionState } from '../types/ws';

export interface WsContextValue {
  manager: typeof wsManager;
  status: WsConnectionState;
  reconnectNow: () => void;
}

export const WsContext = createContext<WsContextValue>({
  manager: wsManager,
  status: 'idle',
  reconnectNow: () => {},
});

export function WsProvider({ children }: { children: ReactNode }) {
  const { user, status: authStatus } = useAuth();
  const [wsStatus, setWsStatus] = useState<WsConnectionState>(wsManager.getState());

  useEffect(() => {
    return wsManager.onStateChange(setWsStatus);
  }, []);

  useEffect(() => {
    if (authStatus === 'authenticated' && user) {
      wsManager.start();
      return () => {
        wsManager.stop();
      };
    }
    wsManager.stop();
  }, [authStatus, user]);

  return (
    <WsContext.Provider
      value={{
        manager: wsManager,
        status: wsStatus,
        reconnectNow: () => wsManager.reconnectNow(),
      }}
    >
      {children}
    </WsContext.Provider>
  );
}
