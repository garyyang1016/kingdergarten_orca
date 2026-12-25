import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, CheckCheck, Lock, Paperclip, Send } from 'lucide-react';
import { Badge, Button, EmptyState, ErrorState, LoadingSkeleton, SignedMediaImage, useToast } from '../../components';
import { contactBookApi, isAbortError, mediaApi } from '../../api';
import { useAuth } from '../../auth/AuthProvider';
import { useWs, useWsEvent } from '../../ws/useWs';
import type { ContactMessage } from '../../types/entities';
import { formatTimeShort } from '../../utils/date';
import { generateClientId } from '../../utils/id';
import { validateUploadFile } from '../../utils/validation';

interface ChatThreadPanelProps {
  studentId: string;
  title: string;
  subtitle?: string;
  readOnly?: boolean;
}

function mergeMessages(existing: ContactMessage[], incoming: ContactMessage[]): ContactMessage[] {
  const byKey = new Map<string, ContactMessage>();
  for (const m of existing) {
    const key = m.message_id || m.client_msg_id || '';
    if (key) byKey.set(key, m);
  }
  for (const m of incoming) {
    if (m.client_msg_id) {
      // Remove optimistic temp message matching client_msg_id
      for (const [k, v] of byKey.entries()) {
        if (v.client_msg_id === m.client_msg_id && k !== m.message_id) {
          byKey.delete(k);
        }
      }
    }
    const key = m.message_id || m.client_msg_id || '';
    if (key) byKey.set(key, { ...byKey.get(key), ...m });
  }
  return Array.from(byKey.values()).sort((a, b) => {
    if (a.seq_id && b.seq_id && a.seq_id !== b.seq_id) return a.seq_id - b.seq_id;
    return a.created_at.localeCompare(b.created_at);
  });
}

export function ChatThreadPanel({ studentId, title, subtitle, readOnly = false }: ChatThreadPanelProps) {
  const { user } = useAuth();
  const { manager, status: wsStatus } = useWs();
  const toast = useToast();

  const [messages, setMessages] = useState<ContactMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [typingName, setTypingName] = useState<string | null>(null);
  const [peerReadSeq, setPeerReadSeq] = useState<number>(0);
  const [peerOnline, setPeerOnline] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const lastSeqRef = useRef<number>(0);

  const scrollToBottom = useCallback(() => {
    window.requestAnimationFrame(() => {
      if (scrollRef.current) {
        scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
      }
    });
  }, []);

  const loadHistory = useCallback(
    async (sinceSeqId?: number, signal?: AbortSignal) => {
      if (!sinceSeqId) setLoading(true);
      setError(null);
      try {
        const res = await contactBookApi.listMessages(
          studentId,
          { since_seq_id: sinceSeqId, limit: 50 },
          signal,
        );
        if (signal?.aborted) return;
        const incoming = Array.isArray(res.messages) ? res.messages : [];
        const responseLastSeq = typeof res.last_seq_id === 'number' ? res.last_seq_id : 0;
        setMessages((prev) => {
          const merged = sinceSeqId ? mergeMessages(prev, incoming) : mergeMessages([], incoming);
          const maxSeq = merged.reduce(
            (max, m) => Math.max(max, m.seq_id || 0),
            Math.max(lastSeqRef.current, responseLastSeq),
          );
          lastSeqRef.current = maxSeq;
          manager.updateLastSeqId(studentId, maxSeq);
          return merged;
        });
        scrollToBottom();
      } catch (err) {
        if (!isAbortError(err) && !signal?.aborted && !sinceSeqId) {
          setError(err);
        }
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [studentId, manager, scrollToBottom],
  );

  // Initial load + subscribe room
  useEffect(() => {
    lastSeqRef.current = 0;
    setMessages([]);
    setTypingName(null);
    setPeerReadSeq(0);

    const controller = new AbortController();
    void loadHistory(undefined, controller.signal).then(() => {
      manager.subscribeThread(studentId, lastSeqRef.current);
    });

    const unsubReconnect = manager.onReconnect((subs) => {
      if (subs.has(studentId)) {
        void loadHistory(lastSeqRef.current);
      }
    });

    return () => {
      controller.abort();
      unsubReconnect();
      manager.unsubscribeThread(studentId);
    };
  }, [studentId, manager, loadHistory]);

  // Mark read on new visible messages
  useEffect(() => {
    if (readOnly || !user || messages.length === 0) return;
    const last = messages[messages.length - 1];
    if (last.seq_id > 0 && last.sender_id !== user.id) {
      if (!manager.markRead(studentId, last.seq_id)) {
        void contactBookApi.markRead(studentId, last.seq_id).catch(() => {});
      }
    }
  }, [messages, readOnly, user, studentId, manager]);

  // WS Events
  useWsEvent(
    'message.new',
    useCallback(
      (evt) => {
        if (evt.data.student_id !== studentId) return;
        const d = evt.data;
        if (d.seq_id > lastSeqRef.current) lastSeqRef.current = d.seq_id;
        setMessages((prev) =>
          mergeMessages(prev, [
            {
              message_id: d.message_id,
              thread_id: d.thread_id,
              student_id: d.student_id,
              seq_id: d.seq_id,
              sender_id: d.sender_id,
              sender_name: d.sender_name,
              sender_role: d.sender_role,
              body: d.body,
              attachment: d.attachment,
              created_at: d.created_at,
              status: 'sent',
            },
          ]),
        );
        scrollToBottom();
      },
      [studentId, scrollToBottom],
    ),
  );

  useWsEvent(
    'message.ack',
    useCallback(
      (evt) => {
        const d = evt.data;
        if (d.seq_id > lastSeqRef.current) lastSeqRef.current = d.seq_id;
        manager.updateLastSeqId(studentId, d.seq_id);
        setMessages((prev) =>
          prev.map((m) =>
            m.client_msg_id === d.client_msg_id
              ? { ...m, message_id: d.message_id, seq_id: d.seq_id, created_at: d.created_at, status: 'sent' }
              : m,
          ),
        );
      },
      [studentId, manager],
    ),
  );

  useWsEvent(
    'typing.update',
    useCallback(
      (evt) => {
        if (evt.data.student_id !== studentId || evt.data.user_id === user?.id) return;
        setTypingName(evt.data.is_typing ? evt.data.user_name : null);
      },
      [studentId, user?.id],
    ),
  );

  useWsEvent(
    'read.updated',
    useCallback(
      (evt) => {
        if (evt.data.student_id !== studentId || evt.data.user_id === user?.id) return;
        setPeerReadSeq((prev) => Math.max(prev, evt.data.up_to_seq_id));
      },
      [studentId, user?.id],
    ),
  );

  useWsEvent(
    'presence.update',
    useCallback(
      (evt) => {
        if (evt.data.student_id !== studentId || evt.data.user_id === user?.id) return;
        setPeerOnline(evt.data.online);
      },
      [studentId, user?.id],
    ),
  );

  useWsEvent(
    'error',
    useCallback(
      (evt) => {
        if (evt.data.code === 'READ_ONLY_ROLE' || evt.data.code === 'FORBIDDEN_THREAD') {
          toast.error('即時通訊權限限制', evt.data.message);
        }
      },
      [toast],
    ),
  );

  const sendPayload = async (bodyText: string, attachmentAssetId?: string) => {
    if (readOnly || !user) return;
    const trimmed = bodyText.trim();
    if (!trimmed && !attachmentAssetId) return;

    const clientMsgId = generateClientId('tmp');
    const optimistic: ContactMessage = {
      message_id: clientMsgId,
      client_msg_id: clientMsgId,
      student_id: studentId,
      seq_id: lastSeqRef.current + 0.001,
      sender_id: user.id,
      sender_name: user.full_name,
      sender_role: user.role,
      body: trimmed,
      attachment_asset_id: attachmentAssetId ?? null,
      created_at: new Date().toISOString(),
      status: 'sending',
    };

    setMessages((prev) => [...prev, optimistic]);
    setDraft('');
    manager.sendTyping(studentId, false);
    scrollToBottom();

    const sentOverWs =
      wsStatus === 'connected' &&
      manager.sendMessage({
        student_id: studentId,
        client_msg_id: clientMsgId,
        body: trimmed || undefined,
        attachment_asset_id: attachmentAssetId,
      });

    if (!sentOverWs) {
      setSending(true);
      try {
        const saved = await contactBookApi.sendMessageRest(studentId, {
          client_msg_id: clientMsgId,
          body: trimmed || undefined,
          attachment_asset_id: attachmentAssetId ?? null,
        });
        setMessages((prev) => mergeMessages(prev, [{ ...saved, client_msg_id: clientMsgId, status: 'sent' }]));
      } catch (err) {
        setMessages((prev) =>
          prev.map((m) => (m.client_msg_id === clientMsgId ? { ...m, status: 'failed' } : m)),
        );
        toast.error('訊息發送失敗', err instanceof Error ? err.message : '請稍後再試');
      } finally {
        setSending(false);
      }
    }
  };

  const handleAttachFile = async (file: File | null) => {
    if (!file || readOnly) return;
    const errMsg = validateUploadFile(file);
    if (errMsg) {
      toast.error('附件驗證失敗', errMsg);
      return;
    }
    setUploading(true);
    try {
      const asset = await mediaApi.upload(file, 'private');
      await sendPayload('', asset.id);
    } catch (err) {
      toast.error('附件上傳失敗', err instanceof Error ? err.message : '請稍後再試');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <section className="chat-panel" aria-label="即時親師對話">
      <div className="chat-panel__header">
        <div style={{ minWidth: 0 }}>
          <div className="row">
            <span className={`status-dot ${peerOnline ? 'status-dot--online' : 'status-dot--offline'}`} />
            <strong className="truncate">{title}</strong>
          </div>
          {subtitle ? (
            <div className="text-muted truncate" style={{ fontSize: 11.5 }}>{subtitle}</div>
          ) : null}
        </div>
        {readOnly ? (
          <Badge tone="neutral">
            <Lock size={12} /> 唯讀稽核
          </Badge>
        ) : (
          <Badge tone={wsStatus === 'connected' ? 'success' : 'warning'}>
            {wsStatus === 'connected' ? 'WS 即時' : 'REST 備援'}
          </Badge>
        )}
      </div>

      <div className="chat-panel__messages" ref={scrollRef}>
        {loading ? (
          <LoadingSkeleton rows={3} height={52} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => void loadHistory()} />
        ) : messages.length === 0 ? (
          <EmptyState
            title="目前尚無對話紀錄"
            description={readOnly ? '此幼生對話室尚未有任何訊息。' : '傳送第一則訊息給對方開始溝通吧！'}
          />
        ) : (
          messages.map((msg) => {
            const mine = msg.sender_id === user?.id;
            const isRead = mine && msg.seq_id > 0 && msg.seq_id <= peerReadSeq;
            const assetId = msg.attachment?.asset_id || msg.attachment_asset_id;
            return (
              <div key={msg.message_id || msg.client_msg_id} className={`chat-msg ${mine ? 'chat-msg--mine' : 'chat-msg--theirs'}`}>
                {!mine && msg.sender_name ? (
                  <span className="text-muted" style={{ fontSize: 11, fontWeight: 600 }}>
                    {msg.sender_name}
                  </span>
                ) : null}
                {msg.body ? <div className="chat-bubble">{msg.body}</div> : null}
                {assetId ? (
                  <div style={{ maxWidth: 220 }}>
                    <SignedMediaImage
                      assetId={assetId}
                      alt={msg.attachment?.original_name || '對話附件'}
                      mimeType={msg.attachment?.mime_type}
                      caption={msg.attachment?.original_name}
                    />
                  </div>
                ) : null}
                <div className="chat-meta">
                  <span>{formatTimeShort(msg.created_at)}</span>
                  {mine ? (
                    msg.status === 'failed' ? (
                      <span className="text-danger">發送失敗</span>
                    ) : msg.status === 'sending' ? (
                      <span>傳送中…</span>
                    ) : isRead ? (
                      <span className="row" style={{ gap: 2, color: 'var(--color-info)' }}>
                        <CheckCheck size={13} /> 已讀
                      </span>
                    ) : (
                      <span className="row" style={{ gap: 2 }}>
                        <Check size={13} /> 已送達
                      </span>
                    )
                  ) : null}
                </div>
              </div>
            );
          })
        )}

        {typingName ? (
          <div className="badge badge--neutral" style={{ alignSelf: 'flex-start' }}>
            {typingName} 正在輸入中…
          </div>
        ) : null}
      </div>

      {readOnly ? (
        <div
          className="chat-composer"
          style={{ justifyContent: 'center', fontSize: 12.5, color: 'var(--color-muted)', background: 'var(--color-bg)' }}
        >
          管理員唯讀稽核模式不可代發訊息（READ_ONLY_ROLE）。
        </div>
      ) : (
        <form
          className="chat-composer"
          onSubmit={(e) => {
            e.preventDefault();
            void sendPayload(draft);
          }}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,application/pdf"
            style={{ display: 'none' }}
            onChange={(e) => void handleAttachFile(e.target.files?.[0] ?? null)}
          />
          <Button
            variant="ghost"
            size="icon"
            aria-label="上傳私密附件"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
          >
            <Paperclip size={19} />
          </Button>
          <textarea
            className="chat-composer__input"
            rows={1}
            maxLength={2000}
            value={draft}
            placeholder="輸入訊息…"
            aria-label="輸入訊息"
            onChange={(e) => {
              setDraft(e.target.value);
              if (e.target.value.trim()) manager.sendTyping(studentId, true);
              else manager.sendTyping(studentId, false);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void sendPayload(draft);
              }
            }}
          />
          <Button
            type="submit"
            variant="primary"
            size="icon"
            aria-label="送出訊息"
            disabled={sending || !draft.trim()}
          >
            <Send size={18} />
          </Button>
        </form>
      )}
    </section>
  );
}
