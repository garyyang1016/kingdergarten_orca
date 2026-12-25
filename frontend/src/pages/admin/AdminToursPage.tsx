import { useCallback, useEffect, useState } from 'react';
import { Plus, Search } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  Drawer,
  EmptyState,
  FieldWrapper,
  LoadingSkeleton,
  Modal,
  OfflineBanner,
  TextArea,
  TextInput,
  useToast,
} from '../../components';
import { adminApi, isAbortError, toursApi } from '../../api';
import { ApiError } from '../../types/api';
import type { TourBooking, TourSlot, TourStatus } from '../../types/entities';
import { formatDateWithWeekday, formatTimeShort } from '../../utils/date';
import { getRemainingSeats, mergeDefined } from '../../utils/format';
import { useI18n } from '../../i18n';

const STATUS_TABS: Array<{ value: '' | TourStatus; label: string }> = [
  { value: '', label: '全部' },
  { value: 'pending', label: '待確認' },
  { value: 'confirmed', label: '已確認' },
  { value: 'completed', label: '已完成' },
  { value: 'cancelled', label: '已取消' },
  { value: 'no_show', label: '未報到' },
];

export function AdminToursPage() {
  const { t } = useI18n();
  const toast = useToast();

  const [slots, setSlots] = useState<TourSlot[]>([]);
  const [bookings, setBookings] = useState<TourBooking[]>([]);
  const [statusFilter, setStatusFilter] = useState<'' | TourStatus>('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);

  // Create slot modal
  const [slotModalOpen, setSlotModalOpen] = useState(false);
  const [slotDate, setSlotDate] = useState('');
  const [slotStart, setSlotStart] = useState('10:00');
  const [slotEnd, setSlotEnd] = useState('11:00');
  const [slotCap, setSlotCap] = useState(8);
  const [slotLoc, setSlotLoc] = useState('教學大樓 1F 接待廳');
  const [creatingSlot, setCreatingSlot] = useState(false);

  // Review booking drawer
  const [selected, setSelected] = useState<TourBooking | null>(null);
  const [adminNote, setAdminNote] = useState('');
  const [notifyParent, setNotifyParent] = useState(true);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setOffline(false);
    const results = await Promise.allSettled([
      toursApi.listSlots(undefined, signal),
      adminApi.listTourBookings(
        { status: statusFilter || undefined, q: search.trim() || undefined, page: 1, page_size: 50 },
        signal,
      ),
    ]);
    if (signal?.aborted) return;
    let anyOffline = false;
    if (results[0].status === 'fulfilled') setSlots(results[0].value);
    else if (!isAbortError(results[0].reason) && results[0].reason instanceof ApiError && results[0].reason.isOffline) anyOffline = true;
    if (results[1].status === 'fulfilled') setBookings(results[1].value.data);
    else if (!isAbortError(results[1].reason) && results[1].reason instanceof ApiError && results[1].reason.isOffline) anyOffline = true;
    setOffline(anyOffline);
    setLoading(false);
  }, [statusFilter, search]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const handleCreateSlot = async () => {
    if (!slotDate || !slotStart || !slotEnd) {
      toast.warning('請填寫完整場次日期與時間');
      return;
    }
    setCreatingSlot(true);
    try {
      await adminApi.createTourSlot({
        slot_date: slotDate,
        start_time: slotStart,
        end_time: slotEnd,
        capacity: slotCap,
        location: slotLoc.trim() || undefined,
        is_open: true,
      });
      toast.success('已建立新參觀場次');
      setSlotModalOpen(false);
      void load();
    } catch (err) {
      toast.error('建立場次失敗', err instanceof Error ? err.message : '請稍後再試');
    } finally {
      setCreatingSlot(false);
    }
  };

  const transitionStatus = async (bookingId: string, nextStatus: TourStatus) => {
    setUpdatingStatus(true);
    try {
      const updated = await adminApi.updateTourBookingStatus(bookingId, {
        status: nextStatus,
        admin_note: adminNote.trim() || undefined,
        notify_parent: notifyParent,
      });
      toast.success(`已更新為「${t.tourStatus[nextStatus]}」`);
      setSelected((prev) => (prev ? mergeDefined(prev, updated) : updated));
      void load();
    } catch (err) {
      toast.error('狀態更新失敗', err instanceof Error ? err.message : '請稍後再試');
    } finally {
      setUpdatingStatus(false);
    }
  };

  return (
    <div className="stack-6">
      <div className="row-between">
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 700, color: 'var(--color-primary-dark)' }}>
            預約參觀管理
          </h1>
          <p className="text-muted" style={{ fontSize: 13.5 }}>
            控管固定參觀場次名額上限，並審核家長申請與狀態轉換
          </p>
        </div>
        <Button variant="primary" onClick={() => setSlotModalOpen(true)}>
          <Plus size={16} /> 新增參觀場次
        </Button>
      </div>

      {offline ? <OfflineBanner onRetry={() => void load()} /> : null}

      {/* Slots */}
      <div className="stack-3">
        <h2 style={{ fontSize: 18, fontWeight: 700 }}>固定參觀場次與名額（tour_slots）</h2>
        {slots.length === 0 ? (
          <EmptyState title="尚無參觀場次" />
        ) : (
          <div className="grid-4">
            {slots.map((s) => {
              const rem = getRemainingSeats(s.capacity, s.booked_count, s.remaining);
              return (
                <Card key={s.id} className="stack-2">
                  <strong style={{ fontSize: 14.5 }}>{formatDateWithWeekday(s.slot_date)}</strong>
                  <div className="text-muted" style={{ fontSize: 12.5 }}>
                    {formatTimeShort(s.start_time)} – {formatTimeShort(s.end_time)}
                  </div>
                  <div className="row-between">
                    <span className="tabular-nums" style={{ fontWeight: 700 }}>
                      {s.booked_count} / {s.capacity} 組
                    </span>
                    <Badge tone={!s.is_open || rem <= 0 ? 'danger' : rem <= 2 ? 'warning' : 'success'}>
                      {!s.is_open ? '已關閉' : rem <= 0 ? '已額滿' : `剩 ${rem} 組`}
                    </Badge>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>

      {/* Bookings */}
      <Card className="stack-4">
        <div className="row-between">
          <div className="chip-bar">
            {STATUS_TABS.map((st) => (
              <button
                key={st.value || 'all'}
                type="button"
                className={`chip${statusFilter === st.value ? ' is-active' : ''}`}
                onClick={() => setStatusFilter(st.value)}
              >
                {st.label}
              </button>
            ))}
          </div>

          <div className="input-with-icon" style={{ minWidth: 220 }}>
            <span className="input-with-icon__icon"><Search size={15} /></span>
            <TextInput
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜尋查詢碼 / 家長姓名…"
            />
          </div>
        </div>

        {loading ? (
          <LoadingSkeleton rows={4} height={54} />
        ) : bookings.length === 0 ? (
          <EmptyState title="目前尚無符合條件的預約申請" />
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>查詢碼</th>
                  <th>家長 / 幼兒</th>
                  <th>場次</th>
                  <th>人數</th>
                  <th>狀態</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {bookings.map((b) => (
                  <tr key={b.id}>
                    <td className="mono" style={{ fontWeight: 600 }}>{b.booking_code}</td>
                    <td>{b.parent_name} / {b.child_name}</td>
                    <td>{b.slot_date || b.slot?.slot_date || '—'} {formatTimeShort(b.start_time || b.slot?.start_time)}</td>
                    <td>{b.attendee_adults}大{b.attendee_kids}小</td>
                    <td>
                      <Badge
                        tone={
                          b.status === 'confirmed'
                            ? 'success'
                            : b.status === 'cancelled' || b.status === 'no_show'
                              ? 'danger'
                              : 'warning'
                        }
                      >
                        {t.tourStatus[b.status]}
                      </Badge>
                    </td>
                    <td>
                      <Button
                        variant="soft"
                        size="sm"
                        onClick={() => {
                          setSelected(b);
                          setAdminNote(b.admin_note || '');
                        }}
                      >
                        審核 / 檢視
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Create slot modal */}
      <Modal
        open={slotModalOpen}
        title="新增參觀場次"
        onClose={() => setSlotModalOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setSlotModalOpen(false)}>取消</Button>
            <Button variant="primary" disabled={creatingSlot} onClick={() => void handleCreateSlot()}>
              {creatingSlot ? '建立中…' : '建立場次'}
            </Button>
          </>
        }
      >
        <div className="stack-4">
          <FieldWrapper id="slot-date" label="參觀日期" required>
            <TextInput id="slot-date" type="date" value={slotDate} onChange={(e) => setSlotDate(e.target.value)} />
          </FieldWrapper>
          <div className="grid-2" style={{ gap: 12 }}>
            <FieldWrapper id="slot-start" label="開始時間" required>
              <TextInput id="slot-start" type="time" value={slotStart} onChange={(e) => setSlotStart(e.target.value)} />
            </FieldWrapper>
            <FieldWrapper id="slot-end" label="結束時間" required>
              <TextInput id="slot-end" type="time" value={slotEnd} onChange={(e) => setSlotEnd(e.target.value)} />
            </FieldWrapper>
          </div>
          <div className="grid-2" style={{ gap: 12 }}>
            <FieldWrapper id="slot-cap" label="名額上限（預設 8 組）" required>
              <TextInput id="slot-cap" type="number" min={1} max={30} value={slotCap} onChange={(e) => setSlotCap(Number(e.target.value) || 8)} />
            </FieldWrapper>
            <FieldWrapper id="slot-loc" label="集合地點">
              <TextInput id="slot-loc" value={slotLoc} onChange={(e) => setSlotLoc(e.target.value)} />
            </FieldWrapper>
          </div>
        </div>
      </Modal>

      {/* Booking review drawer */}
      <Drawer
        open={Boolean(selected)}
        title={selected ? `預約詳情 · ${selected.booking_code}` : '預約詳情'}
        onClose={() => setSelected(null)}
      >
        {selected ? (
          <div className="stack-4">
            <Badge tone={selected.status === 'confirmed' ? 'success' : selected.status === 'cancelled' ? 'danger' : 'warning'}>
              {t.tourStatus[selected.status]}
            </Badge>
            <Card warm className="stack-2" style={{ fontSize: 13.5 }}>
              <div><strong>家長：</strong>{selected.parent_name}（{selected.attendee_adults} 大 {selected.attendee_kids} 小）</div>
              {selected.phone ? <div><strong>手機：</strong>{selected.phone}</div> : null}
              {selected.email ? <div><strong>Email：</strong>{selected.email}</div> : null}
              <div><strong>幼兒：</strong>{selected.child_name}</div>
              {selected.expected_enrollment ? <div><strong>預計入園：</strong>{selected.expected_enrollment}</div> : null}
              {selected.note ? <div><strong>家長備註：</strong>{selected.note}</div> : null}
            </Card>
            <FieldWrapper id="admin-note" label="園方審核備註">
              <TextArea id="admin-note" value={adminNote} onChange={(e) => setAdminNote(e.target.value)} />
            </FieldWrapper>
            <label className="checkbox-row">
              <input type="checkbox" checked={notifyParent} onChange={(e) => setNotifyParent(e.target.checked)} />
              <span>狀態變更後透過 NotificationAdapter 通知家長</span>
            </label>
            <div className="grid-2" style={{ gap: 10 }}>
              <Button variant="primary" disabled={updatingStatus} onClick={() => void transitionStatus(selected.id, 'confirmed')}>
                確認預約
              </Button>
              <Button variant="danger" disabled={updatingStatus} onClick={() => void transitionStatus(selected.id, 'cancelled')}>
                取消預約
              </Button>
              <Button variant="soft" disabled={updatingStatus} onClick={() => void transitionStatus(selected.id, 'completed')}>
                標記已完成
              </Button>
              <Button variant="secondary" disabled={updatingStatus} onClick={() => void transitionStatus(selected.id, 'no_show')}>
                標記未報到
              </Button>
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  );
}
