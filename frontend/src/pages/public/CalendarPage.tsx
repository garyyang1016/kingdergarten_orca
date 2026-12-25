import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, ExternalLink, MapPin } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  Drawer,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  OfflineBanner,
} from '../../components';
import { calendarApi, isAbortError } from '../../api';
import { ApiError } from '../../types/api';
import type { CalendarEvent, EventCategory } from '../../types/entities';
import {
  addDays,
  buildMonthGrid,
  endOfMonth,
  extractLocalDate,
  formatDateWithWeekday,
  formatMonthDay,
  formatTimeShort,
  formatYearMonth,
  getTodayISO,
  getWeekdayShort,
  startOfMonth,
  startOfWeekSunday,
  toISODate,
} from '../../utils/date';
import { getRemainingSeats } from '../../utils/format';
import { useI18n } from '../../i18n';

type ViewMode = 'month' | 'week' | 'list';

const EVENT_CATS: Array<{ value: '' | EventCategory; label: string }> = [
  { value: '', label: '全部類別' },
  { value: 'school_event', label: '全園活動' },
  { value: 'festival', label: '節慶慶典' },
  { value: 'holiday', label: '停課／休園' },
  { value: 'workshop', label: '親職講座' },
  { value: 'tour', label: '參觀場次' },
];

export function CalendarPage() {
  const { t } = useI18n();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialView = (searchParams.get('view') as ViewMode) || 'month';

  const [cursorDate, setCursorDate] = useState<Date>(() => new Date());
  const [viewMode, setViewMode] = useState<ViewMode>(
    ['month', 'week', 'list'].includes(initialView) ? initialView : 'month',
  );
  const [category, setCategory] = useState<'' | EventCategory>('');
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const [selectedEvent, setSelectedEvent] = useState<CalendarEvent | null>(null);

  const dateRange = useMemo(() => {
    if (viewMode === 'week') {
      const start = startOfWeekSunday(cursorDate);
      return { from: toISODate(start), to: toISODate(addDays(start, 6)) };
    }
    const start = startOfWeekSunday(startOfMonth(cursorDate));
    const end = addDays(endOfMonth(cursorDate), 6);
    return { from: toISODate(start), to: toISODate(end) };
  }, [cursorDate, viewMode]);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const data = await calendarApi.list(
          {
            from: dateRange.from,
            to: dateRange.to,
            category: category || undefined,
          },
          signal,
        );
        if (!signal?.aborted) setEvents(data);
      } catch (err) {
        if (!isAbortError(err) && !signal?.aborted) setError(err);
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [dateRange, category],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  // Open event drawer from ?event=<id>
  const deepEventId = searchParams.get('event');
  useEffect(() => {
    if (!deepEventId) return;
    const found = events.find((e) => e.id === deepEventId);
    if (found) {
      setSelectedEvent(found);
      return;
    }
    const controller = new AbortController();
    calendarApi
      .getById(deepEventId, controller.signal)
      .then((detail) => {
        if (!controller.signal.aborted) setSelectedEvent(detail);
      })
      .catch(() => {
        // Ignore missing event
      });
    return () => controller.abort();
  }, [deepEventId, events]);

  const openEvent = async (ev: CalendarEvent) => {
    setSelectedEvent(ev);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('event', ev.id);
    setSearchParams(nextParams, { replace: true });
    try {
      const detail = await calendarApi.getById(ev.id);
      setSelectedEvent(detail);
    } catch {
      // Keep list data
    }
  };

  const closeEvent = () => {
    setSelectedEvent(null);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('event');
    setSearchParams(nextParams, { replace: true });
  };

  const shiftPeriod = (dir: -1 | 1) => {
    setCursorDate((prev) =>
      viewMode === 'week'
        ? addDays(prev, dir * 7)
        : new Date(prev.getFullYear(), prev.getMonth() + dir, 1),
    );
  };

  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const ev of events) {
      const key = extractLocalDate(ev.starts_at);
      const list = map.get(key) ?? [];
      list.push(ev);
      map.set(key, list);
    }
    return map;
  }, [events]);

  const monthCells = useMemo(
    () => buildMonthGrid(cursorDate.getFullYear(), cursorDate.getMonth()),
    [cursorDate],
  );
  const weekDays = useMemo(() => {
    const start = startOfWeekSunday(cursorDate);
    return Array.from({ length: 7 }, (_, i) => addDays(start, i));
  }, [cursorDate]);

  const todayISO = getTodayISO();
  const isOffline = error instanceof ApiError && error.isOffline;

  const selectedSeats = selectedEvent?.linked_tour_slot
    ? getRemainingSeats(
        selectedEvent.linked_tour_slot.capacity,
        selectedEvent.linked_tour_slot.booked_count,
        selectedEvent.linked_tour_slot.remaining,
      )
    : null;

  return (
    <div>
      <section className="page-hero">
        <div className="container">
          <Badge tone="primary">行事曆 · Calendar</Badge>
          <h1 className="page-hero__title">學期行事曆</h1>
          <p className="page-hero__lead">
            支援月／週／清單三種檢視，並直接連動園務公告與預約參觀時段。
          </p>
        </div>
      </section>

      <div className="container section stack-5">
        {isOffline ? <OfflineBanner onRetry={() => void load()} /> : null}

        {/* Toolbar */}
        <div className="row-between">
          <div className="row">
            <Button variant="secondary" size="sm" onClick={() => shiftPeriod(-1)} aria-label="上一期">
              <ChevronLeft size={16} />
            </Button>
            <strong style={{ minWidth: 112, textAlign: 'center', fontSize: 16 }}>
              {formatYearMonth(cursorDate)}
            </strong>
            <Button variant="secondary" size="sm" onClick={() => shiftPeriod(1)} aria-label="下一期">
              <ChevronRight size={16} />
            </Button>
            <Button variant="soft" size="sm" onClick={() => setCursorDate(new Date())}>
              {t.common.today}
            </Button>
          </div>

          <div className="chip-bar" role="group" aria-label="檢視模式切換">
            {(
              [
                { id: 'month', label: '月檢視' },
                { id: 'week', label: '週檢視' },
                { id: 'list', label: '清單檢視' },
              ] as const
            ).map((mode) => (
              <button
                key={mode.id}
                type="button"
                className={`chip${viewMode === mode.id ? ' is-active' : ''}`}
                onClick={() => {
                  setViewMode(mode.id);
                  const next = new URLSearchParams(searchParams);
                  next.set('view', mode.id);
                  setSearchParams(next, { replace: true });
                }}
              >
                {mode.label}
              </button>
            ))}
          </div>
        </div>

        <div className="chip-bar" role="tablist" aria-label="活動類別篩選">
          {EVENT_CATS.map((cat) => (
            <button
              key={cat.value || 'all'}
              type="button"
              role="tab"
              aria-selected={category === cat.value}
              className={`chip${category === cat.value ? ' is-active' : ''}`}
              onClick={() => setCategory(cat.value)}
            >
              {cat.label}
            </button>
          ))}
        </div>

        {loading ? <LoadingSkeleton rows={4} height={76} /> : null}
        {error && !isOffline ? <ErrorState error={error} onRetry={() => void load()} /> : null}

        {viewMode === 'month' ? (
          <div className="calendar-shell calendar-scroll-wrap">
            <div className="calendar-grid calendar-grid--min-w">
              {[0, 1, 2, 3, 4, 5, 6].map((d) => (
                <div key={d} className="calendar-weekday">
                  週{getWeekdayShort(d)}
                </div>
              ))}
              {monthCells.map((cell) => {
                const iso = toISODate(cell);
                const outside = cell.getMonth() !== cursorDate.getMonth();
                const dayEvents = eventsByDate.get(iso) ?? [];
                return (
                  <div
                    key={iso}
                    className={`calendar-cell${outside ? ' is-outside' : ''}${iso === todayISO ? ' is-today' : ''}`}
                  >
                    <span className="calendar-cell__date">{cell.getDate()}</span>
                    {dayEvents.slice(0, 3).map((ev) => (
                      <button
                        key={ev.id}
                        type="button"
                        className={`calendar-event-pill calendar-event-pill--${ev.category}`}
                        onClick={() => void openEvent(ev)}
                        title={ev.title}
                      >
                        {ev.title}
                      </button>
                    ))}
                    {dayEvents.length > 3 ? (
                      <span className="text-subtle" style={{ fontSize: 10.5 }}>
                        +{dayEvents.length - 3} 筆
                      </span>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}

        {viewMode === 'week' ? (
          <div className="grid-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))' }}>
            {weekDays.map((day) => {
              const iso = toISODate(day);
              const dayEvents = eventsByDate.get(iso) ?? [];
              return (
                <Card key={iso} warm={iso === todayISO} className="stack-3">
                  <div className="row-between">
                    <strong>{day.getMonth() + 1}/{day.getDate()}</strong>
                    <span className="text-muted" style={{ fontSize: 12 }}>
                      週{getWeekdayShort(day.getDay())}
                    </span>
                  </div>
                  {dayEvents.length === 0 ? (
                    <div className="text-subtle" style={{ fontSize: 12 }}>無活動安排</div>
                  ) : (
                    dayEvents.map((ev) => (
                      <button
                        key={ev.id}
                        type="button"
                        className={`calendar-event-pill calendar-event-pill--${ev.category}`}
                        style={{ padding: '6px 8px', whiteSpace: 'normal' }}
                        onClick={() => void openEvent(ev)}
                      >
                        <div style={{ fontSize: 10.5, opacity: 0.85 }}>
                          {ev.is_all_day ? '全日' : formatTimeShort(ev.starts_at)}
                        </div>
                        <div>{ev.title}</div>
                      </button>
                    ))
                  )}
                </Card>
              );
            })}
          </div>
        ) : null}

        {viewMode === 'list' && !loading ? (
          events.length === 0 ? (
            <EmptyState
              icon={<CalendarIcon size={26} />}
              title={isOffline ? '待連線後顯示行事曆清單' : '目前尚無符合條件的活動'}
              description={isOffline ? '後端 API 啟動後將自動載入活動與參觀場次。' : '請調整分類篩選或切換月份。'}
              action={
                category ? (
                  <Button variant="soft" onClick={() => setCategory('')}>
                    {t.common.resetFilter}
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <div className="stack-3">
              {events.map((ev) => {
                const { md, wd } = formatMonthDay(ev.starts_at);
                return (
                  <button
                    key={ev.id}
                    type="button"
                    className="announcement-row"
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}
                    onClick={() => void openEvent(ev)}
                  >
                    <div
                      style={{
                        width: 64,
                        padding: '8px 4px',
                        borderRadius: 12,
                        background: 'var(--color-surface-warm)',
                        textAlign: 'center',
                        flexShrink: 0,
                      }}
                    >
                      <div style={{ fontWeight: 700, fontSize: 15 }}>{md}</div>
                      <div className="text-muted" style={{ fontSize: 11 }}>{wd}</div>
                    </div>
                    <div style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
                      <div className="row-wrap">
                        <Badge tone={ev.category === 'tour' ? 'accent' : ev.category === 'holiday' ? 'danger' : 'primary'}>
                          {t.eventCategories[ev.category]}
                        </Badge>
                        {ev.linked_announcement_id ? <Badge tone="info">關聯公告</Badge> : null}
                      </div>
                      <div style={{ fontWeight: 700, fontSize: 15.5, marginTop: 4 }}>{ev.title}</div>
                      <div className="text-muted" style={{ fontSize: 12.5 }}>
                        {ev.is_all_day
                          ? '全日活動'
                          : `${formatTimeShort(ev.starts_at)}–${formatTimeShort(ev.ends_at)}`}
                        {ev.location ? ` · ${ev.location}` : ''}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )
        ) : null}
      </div>

      <Drawer
        open={Boolean(selectedEvent)}
        title={selectedEvent ? formatDateWithWeekday(extractLocalDate(selectedEvent.starts_at)) : '活動詳情'}
        onClose={closeEvent}
        footer={
          selectedEvent?.linked_tour_slot_id ? (
            <Link
              to={`/tour-booking?slot=${encodeURIComponent(selectedEvent.linked_tour_slot_id)}`}
              className="btn btn--accent"
              onClick={closeEvent}
            >
              預約此參觀場次
              {selectedSeats !== null ? `（剩 ${selectedSeats} 組）` : ''}
            </Link>
          ) : undefined
        }
      >
        {selectedEvent ? (
          <div className="stack-5">
            <div className="stack-2">
              <div className="row-wrap">
                <Badge tone={selectedEvent.category === 'tour' ? 'accent' : 'primary'}>
                  {t.eventCategories[selectedEvent.category]}
                </Badge>
                {selectedEvent.linked_tour_slot ? (
                  <Badge tone={selectedSeats && selectedSeats > 0 ? 'success' : 'danger'}>
                    {selectedSeats && selectedSeats > 0 ? `剩餘 ${selectedSeats} 組名額` : '已額滿'}
                  </Badge>
                ) : null}
              </div>
              <h2 style={{ fontSize: 22, fontWeight: 700 }}>{selectedEvent.title}</h2>
              <div className="text-muted" style={{ fontSize: 13.5 }}>
                時間：
                {selectedEvent.is_all_day
                  ? '全日活動'
                  : `${formatTimeShort(selectedEvent.starts_at)} – ${formatTimeShort(selectedEvent.ends_at)}`}
              </div>
              {selectedEvent.location ? (
                <div className="row text-muted" style={{ fontSize: 13.5 }}>
                  <MapPin size={15} />
                  <span>{selectedEvent.location}</span>
                </div>
              ) : null}
            </div>

            {selectedEvent.description ? (
              <p style={{ whiteSpace: 'pre-line', lineHeight: 1.7 }}>{selectedEvent.description}</p>
            ) : null}

            {selectedEvent.linked_tour_slot ? (
              <Card warm className="stack-2">
                <strong>參觀場次名額資訊</strong>
                <div className="text-muted" style={{ fontSize: 13 }}>
                  已預約 {selectedEvent.linked_tour_slot.booked_count} / {selectedEvent.linked_tour_slot.capacity} 組家庭
                  （剩餘 {selectedSeats} 組）
                </div>
              </Card>
            ) : null}

            {selectedEvent.linked_announcement_id ? (
              <Card className="stack-2">
                <div className="row">
                  <ExternalLink size={16} color="var(--color-primary)" />
                  <strong>關聯園務公告</strong>
                </div>
                {selectedEvent.linked_announcement?.title ? (
                  <div style={{ fontWeight: 600 }}>{selectedEvent.linked_announcement.title}</div>
                ) : null}
                <Link
                  to={`/announcements/${encodeURIComponent(selectedEvent.linked_announcement_id)}`}
                  className="btn btn--soft btn--sm"
                  style={{ alignSelf: 'flex-start' }}
                  onClick={closeEvent}
                >
                  查看完整公告與附件 →
                </Link>
              </Card>
            ) : null}
          </div>
        ) : null}
      </Drawer>
    </div>
  );
}
