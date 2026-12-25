import { useCallback, useEffect, useState } from 'react';
import { Eye, Lock } from 'lucide-react';
import { Badge, Card, EmptyState, ErrorState, LoadingSkeleton, OfflineBanner, SignedMediaImage } from '../../components';
import { contactBookApi, isAbortError } from '../../api';
import { ApiError } from '../../types/api';
import type { ContactBookEntry, StudentSummary } from '../../types/entities';
import { formatDateTimeTaipei, getTodayISO } from '../../utils/date';
import { ChatThreadPanel } from './ChatThreadPanel';

/** Admin Read-Only Audit Contact Book View (RBAC compliant; triggers audit_logs server-side) */
export function AdminAuditContactPage() {
  const [students, setStudents] = useState<StudentSummary[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [entry, setEntry] = useState<ContactBookEntry | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const loadStudents = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const list = await contactBookApi.listStudents(signal);
      if (!signal?.aborted) {
        setStudents(list);
        setSelectedId((prev) => prev || list[0]?.id || '');
      }
    } catch (err) {
      if (!isAbortError(err) && !signal?.aborted) setError(err);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadStudents(controller.signal);
    return () => controller.abort();
  }, [loadStudents]);

  useEffect(() => {
    if (!selectedId) return;
    const controller = new AbortController();
    contactBookApi
      .getEntry(selectedId, getTodayISO(), controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) setEntry(res);
      })
      .catch(() => {
        if (!controller.signal.aborted) setEntry(null);
      });
    return () => controller.abort();
  }, [selectedId]);

  const active = students.find((s) => s.id === selectedId) ?? null;
  const isOffline = error instanceof ApiError && error.isOffline;

  return (
    <div className="stack-5">
      <div className="banner banner--info">
        <div className="row">
          <Lock size={17} />
          <span>
            <strong>園長唯讀稽核模式：</strong>跨班檢閱聯絡簿與私密附件將由後端自動寫入 audit_logs；管理員不可代發對話訊息。
          </span>
        </div>
      </div>

      {isOffline ? <OfflineBanner onRetry={() => void loadStudents()} /> : null}

      {loading ? (
        <LoadingSkeleton rows={4} height={72} />
      ) : error && !isOffline && students.length === 0 ? (
        <ErrorState error={error} onRetry={() => void loadStudents()} />
      ) : students.length === 0 ? (
        <EmptyState icon={<Eye size={26} />} title="尚無可檢閱的幼生聯絡簿" />
      ) : (
        <div className="cb-teacher-grid">
          <Card className="stack-2" style={{ padding: 14 }}>
            <h2 style={{ fontSize: 15, fontWeight: 700, padding: '0 4px' }}>全園幼生清單</h2>
            <div className="stack-2" style={{ maxHeight: 540, overflowY: 'auto' }}>
              {students.map((st) => (
                <button
                  key={st.id}
                  type="button"
                  className={`student-list-item${st.id === selectedId ? ' is-selected' : ''}`}
                  onClick={() => setSelectedId(st.id)}
                >
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 14 }}>{st.full_name}</div>
                    <div className="text-muted" style={{ fontSize: 11.5 }}>{st.classroom_name}</div>
                  </div>
                  <Badge tone="neutral">唯讀</Badge>
                </button>
              ))}
            </div>
          </Card>

          <Card paddedLg className="stack-4">
            <div className="row-between">
              <h1 style={{ fontSize: 18, fontWeight: 700 }}>
                {active?.full_name} · 今日聯絡簿稽核
              </h1>
              <Badge tone="solid-primary">READ ONLY</Badge>
            </div>
            {!entry ? (
              <EmptyState title="今日尚無聯絡簿紀錄" />
            ) : (
              <div className="stack-3">
                <div className="row-wrap">
                  <Badge tone={entry.status === 'published' ? 'success' : 'warning'}>{entry.status}</Badge>
                  {entry.ack_at ? <Badge tone="primary">已簽名 {formatDateTimeTaipei(entry.ack_at)}</Badge> : null}
                </div>
                <div className="text-muted" style={{ fontSize: 13 }}>
                  早餐：{entry.meals_json?.breakfast || '—'} ｜ 午餐：{entry.meals_json?.lunch || '—'} ｜ 飲水：{entry.water_ml ?? '—'} ml
                </div>
                <div className="text-muted" style={{ fontSize: 13 }}>
                  午睡：{entry.nap_start || '—'} – {entry.nap_end || '—'}（{entry.nap_quality || '—'}）
                </div>
                {entry.teacher_note ? (
                  <Card warm>
                    <p style={{ whiteSpace: 'pre-line' }}>{entry.teacher_note}</p>
                  </Card>
                ) : null}
                {entry.attachments?.length ? (
                  <div className="grid-2">
                    {entry.attachments.map((att) => (
                      <SignedMediaImage
                        key={att.media_asset_id}
                        assetId={att.media_asset_id}
                        alt={att.caption || '私密附件'}
                        mimeType={att.mime_type}
                        caption={att.caption}
                      />
                    ))}
                  </div>
                ) : null}
              </div>
            )}
          </Card>

          {active ? (
            <ChatThreadPanel
              studentId={active.id}
              title={`${active.full_name} 對話監控`}
              subtitle={active.classroom_name}
              readOnly
            />
          ) : null}
        </div>
      )}
    </div>
  );
}
