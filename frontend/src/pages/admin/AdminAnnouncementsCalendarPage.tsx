import { useCallback, useEffect, useState } from 'react';
import { Edit2, Link2, Plus, Trash2 } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  Drawer,
  EmptyState,
  FieldWrapper,
  LoadingSkeleton,
  OfflineBanner,
  SelectInput,
  TextArea,
  TextInput,
  useToast,
} from '../../components';
import { adminApi, isAbortError, toursApi } from '../../api';
import { ApiError } from '../../types/api';
import type {
  Announcement,
  AnnouncementCategory,
  CalendarEvent,
  ContentStatus,
  EventCategory,
  TourSlot,
} from '../../types/entities';
import {
  addDays,
  formatDateTimeTaipei,
  isoToTaipeiDatetimeLocal,
  startOfMonth,
  taipeiDatetimeLocalToIso,
  toISODate,
} from '../../utils/date';
import { useI18n } from '../../i18n';

const STATUS_FILTERS: Array<{ value: '' | ContentStatus; label: string }> = [
  { value: '', label: '全部狀態' },
  { value: 'published', label: '已發布' },
  { value: 'draft', label: '草稿' },
  { value: 'archived', label: '已下架' },
];

export function AdminAnnouncementsCalendarPage() {
  const { t } = useI18n();
  const toast = useToast();

  const [statusFilter, setStatusFilter] = useState<'' | ContentStatus>('');
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [tourSlots, setTourSlots] = useState<TourSlot[]>([]);
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);

  // Announcement drawer (create & edit)
  const [annOpen, setAnnOpen] = useState(false);
  const [editingAnnId, setEditingAnnId] = useState<string | null>(null);
  const [annCategory, setAnnCategory] = useState<AnnouncementCategory>('general');
  const [annTitle, setAnnTitle] = useState('');
  const [annSummary, setAnnSummary] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annPinned, setAnnPinned] = useState(false);
  const [annStatus, setAnnStatus] = useState<ContentStatus>('published');
  const [savingAnn, setSavingAnn] = useState(false);

  // Calendar event bidirectional-link drawer
  const [evOpen, setEvOpen] = useState(false);
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [evCategory, setEvCategory] = useState<EventCategory>('school_event');
  const [evTitle, setEvTitle] = useState('');
  const [evLocation, setEvLocation] = useState('');
  const [evStart, setEvStart] = useState('');
  const [evEnd, setEvEnd] = useState('');
  const [evAllDay, setEvAllDay] = useState(false);
  const [evDesc, setEvDesc] = useState('');
  const [evLinkedAnnId, setEvLinkedAnnId] = useState('');
  const [evLinkedSlotId, setEvLinkedSlotId] = useState('');
  const [savingEv, setSavingEv] = useState(false);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setOffline(false);
      const now = new Date();
      const st = statusFilter || undefined;
      const results = await Promise.allSettled([
        adminApi.listAnnouncements({ status: st, page: 1, page_size: 50 }, signal),
        adminApi.listCalendarEvents(
          {
            status: st,
            from: toISODate(addDays(startOfMonth(now), -30)),
            to: toISODate(addDays(now, 120)),
          },
          signal,
        ),
        toursApi.listSlots(undefined, signal),
      ]);
      if (signal?.aborted) return;
      let anyOffline = false;
      if (results[0].status === 'fulfilled') setAnnouncements(results[0].value.data);
      else if (!isAbortError(results[0].reason) && results[0].reason instanceof ApiError && results[0].reason.isOffline) anyOffline = true;
      if (results[1].status === 'fulfilled') setEvents(results[1].value);
      else if (!isAbortError(results[1].reason) && results[1].reason instanceof ApiError && results[1].reason.isOffline) anyOffline = true;
      if (results[2].status === 'fulfilled') setTourSlots(results[2].value);
      setOffline(anyOffline);
      setLoading(false);
    },
    [statusFilter],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const openNewAnnouncement = () => {
    setEditingAnnId(null);
    setAnnCategory('general');
    setAnnTitle('');
    setAnnSummary('');
    setAnnBody('');
    setAnnPinned(false);
    setAnnStatus('published');
    setAnnOpen(true);
  };

  const openEditAnnouncement = (item: Announcement) => {
    setEditingAnnId(item.id);
    setAnnCategory(item.category);
    setAnnTitle(item.title);
    setAnnSummary(item.summary || '');
    setAnnBody(item.body_md || '');
    setAnnPinned(item.is_pinned);
    setAnnStatus(item.status);
    setAnnOpen(true);
  };

  const handleSaveAnnouncement = async () => {
    if (!annTitle.trim() || !annBody.trim()) {
      toast.warning('請填寫公告標題與內文');
      return;
    }
    setSavingAnn(true);
    try {
      const payload = {
        category: annCategory,
        title: annTitle.trim(),
        summary: annSummary.trim() || '',
        body_md: annBody.trim(),
        is_pinned: annPinned,
        status: annStatus,
      };
      if (editingAnnId) {
        await adminApi.updateAnnouncement(editingAnnId, payload);
        toast.success('公告已更新');
      } else {
        await adminApi.createAnnouncement(payload);
        toast.success('公告已建立');
      }
      setAnnOpen(false);
      void load();
    } catch (err) {
      toast.error(editingAnnId ? '更新公告失敗' : '建立公告失敗', err instanceof Error ? err.message : '請稍後再試');
    } finally {
      setSavingAnn(false);
    }
  };

  const handleDeleteAnnouncement = async (id: string) => {
    if (!window.confirm('確定要刪除此則公告嗎？')) return;
    try {
      await adminApi.deleteAnnouncement(id);
      toast.success('公告已刪除');
      void load();
    } catch (err) {
      toast.error('刪除公告失敗', err instanceof Error ? err.message : '請稍後再試');
    }
  };

  const toggleAnnouncementStatus = async (item: Announcement) => {
    const next: ContentStatus = item.status === 'published' ? 'archived' : 'published';
    try {
      await adminApi.updateAnnouncementStatus(item.id, next);
      toast.success(`公告已切換為「${t.contentStatus[next]}」`);
      void load();
    } catch (err) {
      toast.error('狀態更新失敗', err instanceof Error ? err.message : '請稍後再試');
    }
  };

  const openNewEvent = () => {
    setEditingEventId(null);
    setEvCategory('school_event');
    setEvTitle('');
    setEvLocation('');
    setEvStart('');
    setEvEnd('');
    setEvAllDay(false);
    setEvDesc('');
    setEvLinkedAnnId('');
    setEvLinkedSlotId('');
    setEvOpen(true);
  };

  const openEditEvent = (ev: CalendarEvent) => {
    setEditingEventId(ev.id);
    setEvCategory(ev.category);
    setEvTitle(ev.title);
    setEvLocation(ev.location || '');
    setEvStart(isoToTaipeiDatetimeLocal(ev.starts_at));
    setEvEnd(isoToTaipeiDatetimeLocal(ev.ends_at));
    setEvAllDay(ev.is_all_day);
    setEvDesc(ev.description || '');
    setEvLinkedAnnId(ev.linked_announcement_id || '');
    setEvLinkedSlotId(ev.linked_tour_slot_id || '');
    setEvOpen(true);
  };

  const handleSaveEvent = async () => {
    if (!evTitle.trim() || !evStart || !evEnd) {
      toast.warning('請填寫活動標題與起訖時間');
      return;
    }
    setSavingEv(true);
    try {
      // Explicit null ensures backend clears unlinked relations rather than ignoring omitted keys (QA-010)
      const payload = {
        category: evCategory,
        title: evTitle.trim(),
        location: evLocation.trim() || null,
        starts_at: taipeiDatetimeLocalToIso(evStart),
        ends_at: taipeiDatetimeLocalToIso(evEnd),
        is_all_day: evAllDay,
        description: evDesc.trim() || null,
        linked_announcement_id: evLinkedAnnId ? evLinkedAnnId : null,
        linked_tour_slot_id: evLinkedSlotId ? evLinkedSlotId : null,
      };
      if (editingEventId) {
        await adminApi.updateCalendarEvent(editingEventId, payload);
      } else {
        await adminApi.createCalendarEvent({
          ...payload,
          location: payload.location ?? undefined,
          description: payload.description ?? undefined,
        });
      }
      toast.success('行事曆事件與雙向關聯已儲存');
      setEvOpen(false);
      void load();
    } catch (err) {
      toast.error('儲存活動失敗', err instanceof Error ? err.message : '請稍後再試');
    } finally {
      setSavingEv(false);
    }
  };

  const handleDeleteEvent = async (id: string) => {
    if (!window.confirm('確定要刪除此筆行事曆活動嗎？')) return;
    try {
      await adminApi.deleteCalendarEvent(id);
      toast.success('行事曆活動已刪除');
      void load();
    } catch (err) {
      toast.error('刪除活動失敗', err instanceof Error ? err.message : '請稍後再試');
    }
  };

  return (
    <div className="stack-6">
      <div className="row-between">
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 700, color: 'var(--color-primary-dark)' }}>
            公告與行事曆管理
          </h1>
          <p className="text-muted" style={{ fontSize: 13.5 }}>
            管理分類、置頂、草稿與下架公告，並透過雙向關聯 Drawer 連動行事曆事件與參觀場次（時區：Asia/Taipei +08:00）
          </p>
        </div>
        <div className="row-wrap">
          <Button variant="primary" onClick={openNewAnnouncement}>
            <Plus size={16} /> 新增公告
          </Button>
          <Button variant="accent" onClick={openNewEvent}>
            <Link2 size={16} /> 新增活動 / 連動
          </Button>
        </div>
      </div>

      {offline ? <OfflineBanner onRetry={() => void load()} /> : null}

      <div className="chip-bar" role="group" aria-label="狀態篩選">
        {STATUS_FILTERS.map((sf) => (
          <button
            key={sf.value || 'all'}
            type="button"
            className={`chip${statusFilter === sf.value ? ' is-active' : ''}`}
            onClick={() => setStatusFilter(sf.value)}
          >
            {sf.label}
          </button>
        ))}
      </div>

      {loading ? (
        <LoadingSkeleton rows={4} height={64} />
      ) : (
        <div className="stack-6">
          <Card className="stack-4">
            <h2 style={{ fontSize: 18, fontWeight: 700 }}>公告列表管理（announcements）</h2>
            {announcements.length === 0 ? (
              <EmptyState title="尚無符合條件的公告紀錄" />
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>置頂</th>
                      <th>分類</th>
                      <th>標題</th>
                      <th>發布時間</th>
                      <th>狀態</th>
                      <th>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {announcements.map((item) => (
                      <tr key={item.id}>
                        <td>{item.is_pinned ? <Badge tone="honey">置頂</Badge> : '—'}</td>
                        <td><Badge tone="primary">{t.announcementCategories[item.category]}</Badge></td>
                        <td style={{ fontWeight: 600 }}>{item.title}</td>
                        <td style={{ fontSize: 12 }}>{formatDateTimeTaipei(item.publish_at || item.created_at)}</td>
                        <td><Badge tone={item.status === 'published' ? 'success' : item.status === 'draft' ? 'warning' : 'neutral'}>{t.contentStatus[item.status]}</Badge></td>
                        <td>
                          <div className="row">
                            <Button variant="secondary" size="sm" onClick={() => openEditAnnouncement(item)}>
                              <Edit2 size={14} /> 編輯
                            </Button>
                            <Button variant="soft" size="sm" onClick={() => void toggleAnnouncementStatus(item)}>
                              {item.status === 'published' ? '下架' : '發布'}
                            </Button>
                            <Button variant="danger" size="sm" onClick={() => void handleDeleteAnnouncement(item.id)} aria-label="刪除公告">
                              <Trash2 size={14} />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card className="stack-4">
            <h2 style={{ fontSize: 18, fontWeight: 700 }}>行事曆事件與雙向連動（calendar_events）</h2>
            {events.length === 0 ? (
              <EmptyState title="尚無符合條件的行事曆事件" />
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>時間</th>
                      <th>類別</th>
                      <th>標題</th>
                      <th>公告連動</th>
                      <th>參觀場次</th>
                      <th>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {events.map((ev) => (
                      <tr key={ev.id}>
                        <td style={{ fontSize: 12 }}>{formatDateTimeTaipei(ev.starts_at)}</td>
                        <td><Badge tone={ev.category === 'tour' ? 'accent' : 'primary'}>{t.eventCategories[ev.category]}</Badge></td>
                        <td style={{ fontWeight: 600 }}>{ev.title}</td>
                        <td>{ev.linked_announcement_id ? <Badge tone="info">已連公告</Badge> : '—'}</td>
                        <td>{ev.linked_tour_slot_id ? <Badge tone="accent">已連場次</Badge> : '—'}</td>
                        <td>
                          <div className="row">
                            <Button variant="soft" size="sm" onClick={() => openEditEvent(ev)}>
                              編輯關聯
                            </Button>
                            <Button variant="danger" size="sm" onClick={() => void handleDeleteEvent(ev.id)} aria-label="刪除活動">
                              <Trash2 size={14} />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}

      {/* Create / Edit announcement drawer */}
      <Drawer
        open={annOpen}
        title={editingAnnId ? '編輯園務公告' : '新增園務公告'}
        onClose={() => setAnnOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setAnnOpen(false)}>取消</Button>
            <Button variant="primary" disabled={savingAnn} onClick={() => void handleSaveAnnouncement()}>
              {savingAnn ? '儲存中…' : editingAnnId ? '儲存更新' : '建立公告'}
            </Button>
          </>
        }
      >
        <div className="stack-4">
          <FieldWrapper id="ann-cat" label="分類">
            <SelectInput id="ann-cat" value={annCategory} onChange={(e) => setAnnCategory(e.target.value as AnnouncementCategory)}>
              {(['general', 'event', 'curriculum', 'health', 'admission'] as const).map((c) => (
                <option key={c} value={c}>{t.announcementCategories[c]}</option>
              ))}
            </SelectInput>
          </FieldWrapper>
          <FieldWrapper id="ann-title" label="公告標題" required>
            <TextInput id="ann-title" value={annTitle} onChange={(e) => setAnnTitle(e.target.value)} />
          </FieldWrapper>
          <FieldWrapper id="ann-sum" label="列表摘要">
            <TextInput id="ann-sum" value={annSummary} onChange={(e) => setAnnSummary(e.target.value)} />
          </FieldWrapper>
          <FieldWrapper id="ann-body" label="公告內文（支援 Markdown）" required>
            <TextArea id="ann-body" value={annBody} onChange={(e) => setAnnBody(e.target.value)} style={{ minHeight: 140 }} />
          </FieldWrapper>
          <label className="checkbox-row">
            <input type="checkbox" checked={annPinned} onChange={(e) => setAnnPinned(e.target.checked)} />
            <span>置頂顯示於公告列表與首頁</span>
          </label>
          <FieldWrapper id="ann-status" label="狀態">
            <SelectInput id="ann-status" value={annStatus} onChange={(e) => setAnnStatus(e.target.value as ContentStatus)}>
              <option value="draft">草稿 (draft)</option>
              <option value="published">立即發布 (published)</option>
              <option value="archived">下架 (archived)</option>
            </SelectInput>
          </FieldWrapper>
        </div>
      </Drawer>

      {/* Calendar event bidirectional linking drawer */}
      <Drawer
        open={evOpen}
        title={editingEventId ? '編輯行事曆事件與雙向關聯' : '新增行事曆事件'}
        onClose={() => setEvOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setEvOpen(false)}>取消</Button>
            <Button variant="primary" disabled={savingEv} onClick={() => void handleSaveEvent()}>
              {savingEv ? '儲存中…' : '儲存活動與雙向關聯'}
            </Button>
          </>
        }
      >
        <div className="stack-4">
          <FieldWrapper id="ev-title" label="事件標題" required>
            <TextInput id="ev-title" value={evTitle} onChange={(e) => setEvTitle(e.target.value)} />
          </FieldWrapper>
          <FieldWrapper id="ev-cat" label="活動類別">
            <SelectInput id="ev-cat" value={evCategory} onChange={(e) => setEvCategory(e.target.value as EventCategory)}>
              {(['school_event', 'festival', 'holiday', 'workshop', 'tour'] as const).map((c) => (
                <option key={c} value={c}>{t.eventCategories[c]}</option>
              ))}
            </SelectInput>
          </FieldWrapper>
          <FieldWrapper id="ev-loc" label="地點">
            <TextInput id="ev-loc" value={evLocation} onChange={(e) => setEvLocation(e.target.value)} />
          </FieldWrapper>
          <div className="grid-2" style={{ gap: 12 }}>
            <FieldWrapper id="ev-start" label="開始時間（台北 +08:00）" required>
              <TextInput id="ev-start" type="datetime-local" value={evStart} onChange={(e) => setEvStart(e.target.value)} />
            </FieldWrapper>
            <FieldWrapper id="ev-end" label="結束時間（台北 +08:00）" required>
              <TextInput id="ev-end" type="datetime-local" value={evEnd} onChange={(e) => setEvEnd(e.target.value)} />
            </FieldWrapper>
          </div>
          <label className="checkbox-row">
            <input type="checkbox" checked={evAllDay} onChange={(e) => setEvAllDay(e.target.checked)} />
            <span>全日活動</span>
          </label>
          <FieldWrapper id="ev-ann" label="關聯公告（linked_announcement_id）">
            <SelectInput id="ev-ann" value={evLinkedAnnId} onChange={(e) => setEvLinkedAnnId(e.target.value)}>
              <option value="">不關聯公告（解除連結）</option>
              {announcements.map((a) => (
                <option key={a.id} value={a.id}>{a.title}</option>
              ))}
            </SelectInput>
          </FieldWrapper>
          <FieldWrapper id="ev-slot" label="關聯參觀場次（linked_tour_slot_id）">
            <SelectInput id="ev-slot" value={evLinkedSlotId} onChange={(e) => setEvLinkedSlotId(e.target.value)}>
              <option value="">不關聯參觀場次（解除連結）</option>
              {tourSlots.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.slot_date} {s.start_time.slice(0, 5)}（{s.booked_count}/{s.capacity} 組）
                </option>
              ))}
            </SelectInput>
          </FieldWrapper>
          <FieldWrapper id="ev-desc" label="細節說明">
            <TextArea id="ev-desc" value={evDesc} onChange={(e) => setEvDesc(e.target.value)} />
          </FieldWrapper>
        </div>
      </Drawer>
    </div>
  );
}
