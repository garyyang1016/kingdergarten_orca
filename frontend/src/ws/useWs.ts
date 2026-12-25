import { useContext, useEffect } from 'react';
import { WsContext } from './WsProvider';
import type { WsServerEventMap, WsServerEventType } from '../types/ws';

export function useWs() {
  return useContext(WsContext);
}

export function useWsEvent<T extends WsServerEventType>(
  type: T,
  handler: (event: WsServerEventMap[T]) => void,
) {
  const { manager } = useWs();
  useEffect(() => {
    return manager.on(type, handler);
  }, [manager, type, handler]);
}
