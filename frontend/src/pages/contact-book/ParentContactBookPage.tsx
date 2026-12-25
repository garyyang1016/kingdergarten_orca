import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, ChevronLeft, ChevronRight, Moon, Smile, Thermometer, Utensils } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  FieldWrapper,
  LoadingSkeleton,
  OfflineBanner,
  SignedMediaImage,
  TextArea,
  useToast,
} from '../../components';
import { contactBookApi, isAbortError } from '../../api';
import { useWsEvent } from '../../ws/useWs';
import { ApiError } from '../../types/api';
import type { ContactBookEntry, StudentSummary } from '../../types/entities';
import { addDays, calcNapMinutes, formatDateTimeTaipei, formatDateWithWeekday, getTodayISO, parseISODate, toISODate } from '../../utils/date';
import { mergeDefined } from '../../utils/format';
import { ChatThreadPanel } from './ChatThreadPanel';

export function ParentContactBookPage() {
  const toast = useToast();
  const [students, setStudents] = useState<StudentSummary[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [entryDate, setEntryDate] = useState<string>(getTodayISO());
  const [entry, setEntry] = useState<ContactBookEntry | null>(null);
  const [loadingStudents, setLoadingStudents] = useState(true);
  const [loadingEntry, setLoadingEntry] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const [ackNote, setAckNote] = useState('');
  const [acking, setAcking] = useState(false);
  const [mobileTab, setMobileTab] = useState<'entry' | 'chat'>('entry');

  const loadStudents = useCallback(async (signal?: AbortSignal) => {
    setLoadingStudents(true);
    setError(null);
    try {
      const list = await contactBookApi.listStudents(signal);
      if (!signal?.aborted) {
        setStudents(list);
        setSelectedStudentId((prev) => prev || list[0]?.id || '');
      }
    } catch (err) {
      if (!isAbortError(err) && !signal?.aborted) setError(err);
    } finally {
      if (!signal?.aborted) setLoadingStudents(false);
    }
  }, []);

  const loadEntry = useCallback(async (studentId: string, date: string, signal?: AbortSignal) => {
    if (!studentId) return;
    setLoadingEntry(true);
    try {
      const data = await contactBookApi.getEntry(studentId, date, signal);
      if (!signal?.aborted) {
        setEntry(data);
        setAckNote(data?.ack_note || '');
      }
    } catch (err) {
      if (!isAbortError(err) && !signal?.aborted) {
        if (err instanceof ApiError && err.kind === 'not_found') {
          setEntry(null);
        } else {
          setError(err);
        }
      }
    } finally {
      if (!signal?.aborted) setLoadingEntry(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadStudents(controller.signal);
    return () => controller.abort();
  }, [loadStudents]);

  useEffect(() => {
    if (!selectedStudentId) return;
    const controller = new AbortController();
    void loadEntry(selectedStudentId, entryDate, controller.signal);
    return () => controller.abort();
  }, [selectedStudentId, entryDate, loadEntry]);

  // Live refresh when teacher publishes today's entry
  useWsEvent(
    'entry.published',
    useCallback(
      (evt) => {
        if (evt.data.student_id === selectedStudentId && evt.data.entry_date === entryDate) {
          void loadEntry(selectedStudentId, entryDate);
          toast.info('今日聯絡簿已更新', evt.data.summary);
        }
      },
      [selectedStudentId, entryDate, loadEntry, toast],
    ),
  );

  const handleAck = async () => {
    if (!entry) return;
    setAcking(true);
    try {
      const updated = await contactBookApi.ackEntry(entry.id, ackNote.trim() || undefined);
      setEntry((prev) => (prev ? mergeDefined(prev, updated) : updated));
      void loadEntry(selectedStudentId, entryDate);
      toast.success('已完成確認簽名', '老師與其他共同監護人將同步看到已確認狀態。');
    } catch (err) {
      toast.error('簽名失敗', err instanceof Error ? err.message : '請稍後再試');
    } finally {
      setAcking(false);
    }
  };

  const shiftDate = (delta: number) => {
    setEntryDate(toISODate(addDays(parseISODate(entryDate), delta)));
  };

  const activeStudent = students.find((s) => s.id === selectedStudentId) ?? null;
  const napMins = calcNapMinutes(entry?.nap_start, entry?.nap_end);
  const isOffline = error instanceof ApiError && error.isOffline;

  return (
    <div className="stack-5">
      {isOffline ? <OfflineBanner onRetry={() => void loadStudents()} /> : null}

      {/* Child Selector + Date Switcher */}
      <div className="row-between">
        <div className="chip-bar" role="tablist" aria-label="切換寶貝">
          {students.map((st) => (
            <button
              key={st.id}
              type="button"
              role="tab"
              aria-selected={st.id === selectedStudentId}
              className={`chip${st.id === selectedStudentId ? ' is-active' : ''}`}
              onClick={() => setSelectedStudentId(st.id)}
            >
              {st.full_name}
              {st.classroom_name ? ` · ${st.classroom_name}` : ''}
            </button>
          ))}
        </div>

        <div className="row">
          <Button variant="secondary" size="sm" onClick={() => shiftDate(-1)} aria-label="前一天">
            <ChevronLeft size={16} />
          </Button>
          <strong style={{ fontSize: 14, minWidth: 140, textAlign: 'center' }}>
            {formatDateWithWeekday(entryDate)}
          </strong>
          <Button variant="secondary" size="sm" onClick={() => shiftDate(1)} aria-label="後一天">
            <ChevronRight size={16} />
          </Button>
        </div>
      </div>

      {/* Mobile section switcher (390px friendly) */}
      <div className="cb-mobile-tabs">
        <Button
          variant={mobileTab === 'entry' ? 'primary' : 'secondary'}
          onClick={() => setMobileTab('entry')}
        >
          每日作息紀錄
        </Button>
        <Button
          variant={mobileTab === 'chat' ? 'primary' : 'secondary'}
          onClick={() => setMobileTab('chat')}
        >
          即時雙向對話
        </Button>
      </div>

      {loadingStudents ? (
        <LoadingSkeleton rows={4} height={90} />
      ) : error && !isOffline && students.length === 0 ? (
        <ErrorState error={error} onRetry={() => void loadStudents()} />
      ) : !activeStudent ? (
        <EmptyState
          title={isOffline ? '待連線後顯示幼生資料' : '目前尚未綁定任何幼生'}
          description="如需新增共同監護人或綁定雙寶，請聯繫園長室協助設定。"
        />
      ) : (
        <div className="cb-parent-grid">
          <div className={mobileTab === 'chat' ? 'cb-hide-mobile stack-4' : 'stack-4'}>
            {loadingEntry ? (
              <LoadingSkeleton rows={4} height={110} />
            ) : !entry ? (
              <EmptyState
                title={`${activeStudent.full_name} 今日聯絡簿尚未發布`}
                description="老師發布後將透過 WebSocket 即時通知您，亦可先在對話室留言。"
              />
            ) : (
              <>
                <Card paddedLg className="stack-4">
                  <div className="row-between">
                    <div>
                      <div className="row-wrap">
                        <h1 style={{ fontSize: 20, fontWeight: 700 }}>
                          {activeStudent.full_name} 今日作息紀錄
                        </h1>
                        <Badge tone={entry.status === 'published' ? 'success' : 'warning'}>
                          {entry.status === 'published' ? '老師已發布' : '草稿'}
                        </Badge>
                      </div>
                      <div className="text-muted" style={{ fontSize: 12.5, marginTop: 4 }}>
                        {entry.author_teacher_name ? `導師：${entry.author_teacher_name}` : ''}
                        {entry.published_at ? ` · 發布於 ${formatDateTimeTaipei(entry.published_at)}` : ''}
                      </div>
                    </div>
                    {entry.ack_at ? (
                      <Badge tone="primary">
                        <CheckCircle2 size={13} /> 已確認簽名
                      </Badge>
                    ) : null}
                  </div>

                  {/* Mood tags */}
                  {entry.mood_tags?.length > 0 || entry.health_note || entry.bowel_note ? (
                    <div className="row-wrap">
                      {entry.mood_tags?.map((tag) => (
                        <Badge key={tag} tone="honey">
                          <Smile size={12} /> {tag}
                        </Badge>
                      ))}
                      {entry.bowel_note ? <Badge tone="neutral">排便：{entry.bowel_note}</Badge> : null}
                      {entry.health_note ? <Badge tone="info">健康：{entry.health_note}</Badge> : null}
                    </div>
                  ) : null}

                  <div className="grid-3">
                    <Card warm className="stack-2">
                      <div className="row">
                        <Utensils size={16} color="var(--color-primary-dark)" />
                        <strong>飲食與飲水</strong>
                      </div>
                      <div style={{ fontSize: 13 }}>
                        <div>早餐：{entry.meals_json?.breakfast || '—'}</div>
                        <div>午餐：{entry.meals_json?.lunch || '—'}</div>
                        <div>點心：{entry.meals_json?.snack || '—'}</div>
                        <div>飲水：{entry.water_ml != null ? `${entry.water_ml} ml` : '—'}</div>
                        {entry.meals_json?.note ? (
                          <div className="text-muted" style={{ marginTop: 4 }}>{entry.meals_json.note}</div>
                        ) : null}
                      </div>
                    </Card>

                    <Card warm className="stack-2">
                      <div className="row">
                        <Moon size={16} color="var(--color-primary-dark)" />
                        <strong>午睡紀錄</strong>
                      </div>
                      <div style={{ fontSize: 13 }}>
                        <div>入睡：{entry.nap_start || '—'}</div>
                        <div>起床：{entry.nap_end || '—'}</div>
                        <div>時長：{napMins ? `${napMins} 分鐘` : '—'}</div>
                        <div>品質：{entry.nap_quality || '—'}</div>
                      </div>
                    </Card>

                    <Card warm className="stack-2">
                      <div className="row">
                        <Thermometer size={16} color="var(--color-primary-dark)" />
                        <strong>體溫監測</strong>
                      </div>
                      <div style={{ fontSize: 13 }}>
                        {entry.temperatures_json?.length > 0 ? (
                          entry.temperatures_json.map((temp, i) => (
                            <div key={i}>
                              {temp.at}：<strong className="tabular-nums">{temp.c}°C</strong>
                            </div>
                          ))
                        ) : (
                          <div>今日暫無紀錄</div>
                        )}
                      </div>
                    </Card>
                  </div>

                  {entry.pickup_info ? (
                    <div className="banner banner--info">
                      <span><strong>今日接送資訊：</strong>{entry.pickup_info}</span>
                    </div>
                  ) : null}

                  {entry.teacher_note ? (
                    <div className="stack-2">
                      <h2 style={{ fontSize: 15, fontWeight: 700 }}>老師今日叮嚀</h2>
                      <p style={{ whiteSpace: 'pre-line', lineHeight: 1.7 }}>{entry.teacher_note}</p>
                    </div>
                  ) : null}

                  {entry.attachments && entry.attachments.length > 0 ? (
                    <div className="stack-2">
                      <h2 style={{ fontSize: 15, fontWeight: 700 }}>
                        今日成長照片（私密附件 · 簽名 URL 保護）
                      </h2>
                      <div className="grid-3">
                        {entry.attachments.map((att) => (
                          <SignedMediaImage
                            key={att.media_asset_id}
                            assetId={att.media_asset_id}
                            alt={att.caption || att.original_name || '成長照片'}
                            mimeType={att.mime_type}
                            caption={att.caption}
                          />
                        ))}
                      </div>
                      <p className="text-subtle" style={{ fontSize: 11.5 }}>
                        僅本幼生綁定之監護人與本班導師可瀏覽（TTL 300s 簽名網址）。
                      </p>
                    </div>
                  ) : null}
                </Card>

                {/* Parent Ack Sign-off */}
                <Card paddedLg className="stack-3">
                  <div className="row-between">
                    <h2 style={{ fontSize: 16, fontWeight: 700 }}>家長回饋與確認簽名</h2>
                    {entry.ack_at ? (
                      <Badge tone="success">
                        已簽名 · {formatDateTimeTaipei(entry.ack_at)}
                      </Badge>
                    ) : null}
                  </div>
                  <FieldWrapper id="ack-note" label="給老師的簡短回饋（選填）">
                    <TextArea
                      id="ack-note"
                      maxLength={1000}
                      value={ackNote}
                      onChange={(e) => setAckNote(e.target.value)}
                      placeholder="例：謝謝老師用心照顧！週末我們會準備替換衣物。"
                    />
                  </FieldWrapper>
                  <div className="row-between">
                    <span className="text-subtle" style={{ fontSize: 12 }}>
                      同家庭其他監護人亦會同步看到已確認狀態。
                    </span>
                    <Button variant="primary" disabled={acking} onClick={() => void handleAck()}>
                      <CheckCircle2 size={16} />
                      {acking ? '提交中…' : entry.ack_at ? '更新簽名與回饋' : '確認簽名'}
                    </Button>
                  </div>
                </Card>
              </>
            )}
          </div>

          <div className={mobileTab === 'entry' ? 'cb-hide-mobile' : ''}>
            <ChatThreadPanel
              studentId={activeStudent.id}
              title={activeStudent.lead_teacher_name ? `${activeStudent.lead_teacher_name} 老師` : `${activeStudent.full_name} 親師對話`}
              subtitle={activeStudent.classroom_name ? `${activeStudent.classroom_name} · thread` : undefined}
            />
          </div>
          <style>{`@media (max-width: 1023px) { .cb-hide-mobile { display: none !important; } }`}</style>
        </div>
      )}
    </div>
  );
}
