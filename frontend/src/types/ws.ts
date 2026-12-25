import type { ChatAttachment, NotifKind, UserRole } from './entities';

export interface WsEnvelope<T = unknown> {
  type: string;
  event_id: string;
  ts: string;
  data: T;
}

/* Client -> Server payloads */
export interface WsThreadSubscribeData {
  student_id: string;
  since_seq_id?: number;
}

export interface WsThreadUnsubscribeData {
  student_id: string;
}

export interface WsMessageSendData {
  student_id: string;
  client_msg_id: string;
  body?: string;
  attachment_asset_id?: string;
}

export interface WsTypingUpdateClientData {
  student_id: string;
  is_typing: boolean;
}

export interface WsReadMarkData {
  student_id: string;
  up_to_seq_id: number;
}

/* Server -> Client payloads */
export interface WsMessageAckData {
  client_msg_id: string;
  message_id: string;
  thread_id: string;
  seq_id: number;
  created_at: string;
}

export interface WsMessageNewData {
  message_id: string;
  thread_id: string;
  student_id: string;
  seq_id: number;
  sender_id: string;
  sender_name: string;
  sender_role: UserRole;
  body: string;
  attachment?: ChatAttachment | null;
  created_at: string;
}

export interface WsTypingUpdateServerData {
  student_id: string;
  user_id: string;
  user_name: string;
  is_typing: boolean;
}

export interface WsReadUpdatedData {
  student_id: string;
  thread_id: string;
  user_id: string;
  user_name: string;
  up_to_seq_id: number;
  read_at: string;
}

export interface WsEntryPublishedData {
  entry_id: string;
  student_id: string;
  entry_date: string;
  teacher_name: string;
  summary: string;
}

export interface WsNotificationNewData {
  notification_id: string;
  kind: NotifKind;
  title: string;
  body: string;
  unread_count: number;
  payload?: Record<string, unknown>;
}

export interface WsPresenceUpdateData {
  student_id: string;
  user_id: string;
  online: boolean;
  last_seen_at: string;
}

export interface WsErrorData {
  code:
    | 'INVALID_PAYLOAD'
    | 'UNKNOWN_EVENT_TYPE'
    | 'FORBIDDEN_THREAD'
    | 'READ_ONLY_ROLE'
    | 'INVALID_ATTACHMENT'
    | 'RATE_LIMITED'
    | 'INTERNAL_ERROR'
    | string;
  message: string;
  ref_event_id?: string;
}

export type WsServerEventMap = {
  'message.ack': WsEnvelope<WsMessageAckData>;
  'message.new': WsEnvelope<WsMessageNewData>;
  'typing.update': WsEnvelope<WsTypingUpdateServerData>;
  'read.updated': WsEnvelope<WsReadUpdatedData>;
  'entry.published': WsEnvelope<WsEntryPublishedData>;
  'notification.new': WsEnvelope<WsNotificationNewData>;
  'presence.update': WsEnvelope<WsPresenceUpdateData>;
  error: WsEnvelope<WsErrorData>;
};

export type WsServerEventType = keyof WsServerEventMap;
export type WsConnectionState = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'offline';
