import { authApi, getAccessToken, refreshSessionSingleFlight } from '../api';
import { ApiError } from '../types/api';
import type {
  WsConnectionState,
  WsEnvelope,
  WsMessageSendData,
  WsReadMarkData,
  WsServerEventMap,
  WsServerEventType,
  WsThreadSubscribeData,
  WsThreadUnsubscribeData,
  WsTypingUpdateClientData,
} from '../types/ws';
import { generateClientId } from '../utils/id';

type EventListener<T extends WsServerEventType> = (event: WsServerEventMap[T]) => void;
type StateListener = (state: WsConnectionState) => void;
type ReconnectListener = (subscriptions: Map<string, number>) => void;

const BACKOFF_STEPS_MS = [1000, 2000, 4000, 8000, 16000, 30000];
const HEARTBEAT_STALE_MS = 65000; // 25s server ping * 2 + grace window

export class ContactWsManager {
  private ws: WebSocket | null = null;
  private state: WsConnectionState = 'idle';
  private shouldRun = false;
  private attempt = 0;
  private reconnectTimer: number | null = null;
  private staleTimer: number | null = null;
  private hasConnectedOnce = false;
  private subscriptions = new Map<string, number>(); // student_id -> last known seq_id
  private typingLastSent = new Map<string, number>();
  private typingIdleTimers = new Map<string, number>();
  private eventListeners = new Map<WsServerEventType, Set<(event: never) => void>>();
  private stateListeners = new Set<StateListener>();
  private reconnectListeners = new Set<ReconnectListener>();

  getState(): WsConnectionState {
    return this.state;
  }

  onStateChange(listener: StateListener): () => void {
    this.stateListeners.add(listener);
    listener(this.state);
    return () => {
      this.stateListeners.delete(listener);
    };
  }

  onReconnect(listener: ReconnectListener): () => void {
    this.reconnectListeners.add(listener);
    return () => {
      this.reconnectListeners.delete(listener);
    };
  }

  on<T extends WsServerEventType>(type: T, listener: EventListener<T>): () => void {
    let set = this.eventListeners.get(type);
    if (!set) {
      set = new Set();
      this.eventListeners.set(type, set);
    }
    const wrapped = listener as unknown as (event: never) => void;
    set.add(wrapped);
    return () => {
      set?.delete(wrapped);
    };
  }

  start(): void {
    if (this.shouldRun) return;
    this.shouldRun = true;
    this.attempt = 0;
    this.hasConnectedOnce = false;
    void this.connect();
  }

  stop(): void {
    this.shouldRun = false;
    this.clearTimers();
    this.clearTypingTimers();
    if (this.ws) {
      try {
        this.ws.onopen = null;
        this.ws.onmessage = null;
        this.ws.onerror = null;
        this.ws.onclose = null;
        this.ws.close(1000, 'Client disconnect');
      } catch {
        // Ignore close error
      }
      this.ws = null;
    }
    this.setState('idle');
  }

  reconnectNow(): void {
    if (!this.shouldRun) {
      this.start();
      return;
    }
    this.clearTimers();
    this.attempt = 0;
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // Ignore
      }
      this.ws = null;
    }
    void this.connect();
  }

  updateLastSeqId(studentId: string, seqId: number): void {
    const prev = this.subscriptions.get(studentId) ?? 0;
    if (seqId > prev) {
      this.subscriptions.set(studentId, seqId);
    }
  }

  subscribeThread(studentId: string, sinceSeqId = 0): void {
    const prev = this.subscriptions.get(studentId) ?? 0;
    const effective = Math.max(prev, sinceSeqId);
    this.subscriptions.set(studentId, effective);
    this.sendEnvelope<WsThreadSubscribeData>('thread.subscribe', {
      student_id: studentId,
      since_seq_id: effective,
    });
  }

  unsubscribeThread(studentId: string): void {
    this.subscriptions.delete(studentId);
    const timer = this.typingIdleTimers.get(studentId);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      this.typingIdleTimers.delete(studentId);
    }
    this.sendEnvelope<WsThreadUnsubscribeData>('thread.unsubscribe', {
      student_id: studentId,
    });
  }

  sendMessage(data: WsMessageSendData): boolean {
    return this.sendEnvelope<WsMessageSendData>('message.send', data);
  }

  sendTyping(studentId: string, isTyping: boolean): void {
    const now = Date.now();
    if (isTyping) {
      const last = this.typingLastSent.get(studentId) ?? 0;
      if (now - last >= 2000) {
        this.typingLastSent.set(studentId, now);
        this.sendEnvelope<WsTypingUpdateClientData>('typing.update', {
          student_id: studentId,
          is_typing: true,
        });
      }
      const existing = this.typingIdleTimers.get(studentId);
      if (existing !== undefined) window.clearTimeout(existing);
      this.typingIdleTimers.set(
        studentId,
        window.setTimeout(() => {
          this.typingIdleTimers.delete(studentId);
          this.sendEnvelope<WsTypingUpdateClientData>('typing.update', {
            student_id: studentId,
            is_typing: false,
          });
        }, 4000),
      );
    } else {
      const existing = this.typingIdleTimers.get(studentId);
      if (existing !== undefined) {
        window.clearTimeout(existing);
        this.typingIdleTimers.delete(studentId);
      }
      this.typingLastSent.set(studentId, 0);
      this.sendEnvelope<WsTypingUpdateClientData>('typing.update', {
        student_id: studentId,
        is_typing: false,
      });
    }
  }

  markRead(studentId: string, upToSeqId: number): boolean {
    return this.sendEnvelope<WsReadMarkData>('read.mark', {
      student_id: studentId,
      up_to_seq_id: upToSeqId,
    });
  }

  private setState(next: WsConnectionState): void {
    if (this.state === next) return;
    this.state = next;
    for (const listener of this.stateListeners) {
      listener(next);
    }
  }

  private clearTimers(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.staleTimer !== null) {
      window.clearTimeout(this.staleTimer);
      this.staleTimer = null;
    }
  }

  private clearTypingTimers(): void {
    for (const timer of this.typingIdleTimers.values()) {
      window.clearTimeout(timer);
    }
    this.typingIdleTimers.clear();
  }

  private bumpStaleWatchdog(): void {
    if (this.staleTimer !== null) {
      window.clearTimeout(this.staleTimer);
    }
    this.staleTimer = window.setTimeout(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.close(4000, 'Heartbeat stale');
      }
    }, HEARTBEAT_STALE_MS);
  }

  private sendEnvelope<T>(type: string, data: T): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    const envelope: WsEnvelope<T> = {
      type,
      event_id: generateClientId('evt_c'),
      ts: new Date().toISOString(),
      data,
    };
    try {
      this.ws.send(JSON.stringify(envelope));
      return true;
    } catch {
      return false;
    }
  }

  private buildWsUrl(ticket: string): string {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${protocol}//${window.location.host}/api/v1/ws?ticket=${encodeURIComponent(ticket)}`;
  }

  private async connect(): Promise<void> {
    if (!this.shouldRun) return;
    this.setState(this.hasConnectedOnce ? 'reconnecting' : 'connecting');

    let ticket: string;
    try {
      if (!getAccessToken()) {
        const refreshed = await refreshSessionSingleFlight();
        if (!refreshed?.access_token) {
          this.setState('offline');
          this.shouldRun = false;
          return;
        }
      }
      const res = await authApi.createWsTicket();
      ticket = res.ticket;
    } catch (err) {
      if (!this.shouldRun) return;
      if (err instanceof ApiError && err.kind === 'auth') {
        this.setState('offline');
        this.shouldRun = false;
        return;
      }
      this.scheduleReconnect();
      return;
    }

    if (!this.shouldRun) return;

    let socket: WebSocket;
    try {
      socket = new WebSocket(this.buildWsUrl(ticket));
    } catch {
      this.scheduleReconnect();
      return;
    }

    this.ws = socket;

    socket.onopen = () => {
      if (this.ws !== socket || !this.shouldRun) {
        socket.close();
        return;
      }
      const wasReconnect = this.hasConnectedOnce;
      this.hasConnectedOnce = true;
      this.attempt = 0;
      this.setState('connected');
      this.bumpStaleWatchdog();

      // Re-subscribe active threads with their last known seq_id
      for (const [studentId, lastSeq] of this.subscriptions.entries()) {
        this.sendEnvelope<WsThreadSubscribeData>('thread.subscribe', {
          student_id: studentId,
          since_seq_id: lastSeq,
        });
      }

      if (wasReconnect && this.subscriptions.size > 0) {
        const snapshot = new Map(this.subscriptions);
        for (const listener of this.reconnectListeners) {
          listener(snapshot);
        }
      }
    };

    socket.onmessage = (msg) => {
      this.bumpStaleWatchdog();
      if (typeof msg.data !== 'string') return;
      let parsed: WsEnvelope<unknown>;
      try {
        parsed = JSON.parse(msg.data) as WsEnvelope<unknown>;
      } catch {
        return;
      }
      if (!parsed || typeof parsed.type !== 'string') return;

      // Update tracked seq_id automatically when messages arrive
      if (parsed.type === 'message.new') {
        const payload = parsed.data as { student_id?: string; seq_id?: number };
        if (payload?.student_id && typeof payload.seq_id === 'number') {
          this.updateLastSeqId(payload.student_id, payload.seq_id);
        }
      }

      const listeners = this.eventListeners.get(parsed.type as WsServerEventType);
      if (listeners) {
        for (const listener of listeners) {
          listener(parsed as never);
        }
      }
    };

    socket.onerror = () => {
      // Handled by onclose to keep single reconnect path
    };

    socket.onclose = () => {
      if (this.ws === socket) {
        this.ws = null;
      }
      if (this.staleTimer !== null) {
        window.clearTimeout(this.staleTimer);
        this.staleTimer = null;
      }
      if (!this.shouldRun) {
        this.setState('idle');
        return;
      }
      this.scheduleReconnect();
    };
  }

  private scheduleReconnect(): void {
    if (!this.shouldRun) return;
    if (this.reconnectTimer !== null) return;
    const base = BACKOFF_STEPS_MS[Math.min(this.attempt, BACKOFF_STEPS_MS.length - 1)];
    this.attempt += 1;
    // ±20% jitter
    const jitter = base * (0.8 + Math.random() * 0.4);
    const delayMs = Math.round(jitter);
    this.setState(this.hasConnectedOnce ? 'reconnecting' : 'offline');
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      void this.connect();
    }, delayMs);
  }
}

export const wsManager = new ContactWsManager();
