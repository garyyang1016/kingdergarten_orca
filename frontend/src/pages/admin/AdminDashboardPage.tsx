import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CheckCircle2 } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  LoadingSkeleton,
  OfflineBanner,
  useToast,
} from '../../components';
import { adminApi, announcementsApi, calendarApi, isAbortError } from '../../api';
import { ApiError } from '../../types/api';
import type { AuditLogItem, Classroom, TourBooking } from '../../types/entities';
import { endOfMonth, formatDateTimeTaipei, formatTimeShort, startOfMonth, toISODate } from '../../utils/date';
import { useI18n } from '../../i18n';

export function AdminDashboardPage() {
  const { t } = useI18n();
  const toast = useToast();

  const [pendingTours, setPendingTours] = useState<TourBooking[]>([]);
  const [pendingTotal, setPendingTotal] = useState(0);
  const [classrooms, setClassrooms] = useState<Classroom[]>([]);
  const [announcementTotal, setAnnouncementTotal] = useState(0);
  const [calendarTotal, setCalendarTotal] = useState(0);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setOffline(false);
    const now = new Date();
    const results = await Promise.allSettled([
      adminApi.listTourBookings({ status: 'pending', page: 1, page_size: 5 }, signal),
      adminApi.listClassrooms(signal),
      announcementsApi.list({ page: 1, page_size: 1 }, signal),
      calendarApi.list({ from: toISODate(startOfMonth(now)), to: toISODate(endOfMonth(now)) }, signal),
      adminApi.listAuditLogs({ page: 1, page_size: 6 }, signal),
    ]);
    if (signal?.aborted) return;

    let anyOffline = false;
    const [toursRes, clsRes, annRes, calRes, logRes] = results;

    if (toursRes.status === 'fulfilled') {
      setPendingTours(toursRes.value.data);
      setPendingTotal(toursRes.value.meta.total ?? toursRes.value.data.length);
    } else if (!isAbortError(toursRes.reason) && toursRes.reason instanceof ApiError && toursRes.reason.isOffline) {
      anyOffline = true;
    }

    if (clsRes.status === 'fulfilled') setClassrooms(clsRes.value);
    if (annRes.status === 'fulfilled') setAnnouncementTotal(annRes.value.meta.total ?? annRes.value.data.length);
    if (calRes.status === 'fulfilled') setCalendarTotal(calRes.value.length);
    if (logRes.status === 'fulfilled') setAuditLogs(logRes.value.data);

    setOffline(anyOffline);
    setLoading(false);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const quickConfirm = async (id: string) => {
    try {
      await adminApi.updateTourBookingStatus(id, { status: 'confirmed', notify_parent: true });
      toast.success('已確認預約並觸發通知');
      void load();
    } catch (err) {
      toast.error('審核失敗', err instanceof Error ? err.message : '請稍後再試');
    }
  };

  const totalStudents = classrooms.reduce((sum, c) => sum + (c.student_count ?? 0), 0);
  const totalPublished = classrooms.reduce((sum, c) => sum + (c.published_today_count ?? 0), 0);
  const publishRate = totalStudents > 0 ? Math.round((totalPublished / totalStudents) * 100) : 0;

  return (
    <div className="stack-6">
      <div className="row-between">
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 700, color: 'var(--color-primary-dark)' }}>
            園務總覽儀表板
          </h1>
          <p className="text-muted" style={{ fontSize: 13.5 }}>
            即時掌握預約審核、聯絡簿發布率與最新系統動態
          </p>
        </div>
        <div className="row-wrap">
          <Link to="/admin/tours" className="btn btn--primary btn--sm">前往預約審核</Link>
          <Link to="/admin/announcements-calendar" className="btn btn--soft btn--sm">發布公告/活動</Link>
        </div>
      </div>

      {offline ? <OfflineBanner onRetry={() => void load()} /> : null}

      {/* KPI cards */}
      <div className="grid-4">
        <div className="kpi-card">
          <span className="text-muted" style={{ fontSize: 12.5 }}>待審核參觀預約</span>
          <strong className="kpi-card__value tabular-nums">{pendingTotal} 組</strong>
          <Link to="/admin/tours" className="text-accent inline-action-link" style={{ fontSize: 12, fontWeight: 600 }}>
            立即處理 →
          </Link>
        </div>
        <div className="kpi-card">
          <span className="text-muted" style={{ fontSize: 12.5 }}>今日聯絡簿發布率</span>
          <strong className="kpi-card__value tabular-nums">{totalStudents > 0 ? `${publishRate}%` : '—'}</strong>
          <span className="text-muted" style={{ fontSize: 12 }}>
            {totalStudents > 0 ? `${totalPublished} / ${totalStudents} 位幼生已發布` : '待後端回傳班級統計'}
          </span>
        </div>
        <div className="kpi-card">
          <span className="text-muted" style={{ fontSize: 12.5 }}>有效公開公告數</span>
          <strong className="kpi-card__value tabular-nums">{announcementTotal} 則</strong>
          <Link to="/admin/announcements-calendar" className="text-primary inline-action-link" style={{ fontSize: 12, fontWeight: 600 }}>
            管理公告 →
          </Link>
        </div>
        <div className="kpi-card">
          <span className="text-muted" style={{ fontSize: 12.5 }}>本月行事曆活動</span>
          <strong className="kpi-card__value tabular-nums">{calendarTotal} 場</strong>
          <Link to="/calendar" className="text-primary inline-action-link" style={{ fontSize: 12, fontWeight: 600 }}>
            檢視行事曆 →
          </Link>
        </div>
      </div>

      {loading ? (
        <LoadingSkeleton rows={4} height={80} />
      ) : (
        <div className="grid-2">
          {/* Pending tours */}
          <Card className="stack-4">
            <div className="row-between">
              <h2 style={{ fontSize: 17, fontWeight: 700 }}>待審核預約清單（前 5 筆）</h2>
              <Link to="/admin/tours" className="text-primary inline-action-link" style={{ fontSize: 12.5, fontWeight: 600 }}>
                全部預約 <ArrowRight size={13} style={{ display: 'inline' }} />
              </Link>
            </div>
            {pendingTours.length === 0 ? (
              <EmptyState title="目前無待審核預約" />
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>查詢碼</th>
                      <th>聯絡家長</th>
                      <th>場次</th>
                      <th>人數</th>
                      <th>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pendingTours.map((b) => (
                      <tr key={b.id}>
                        <td className="mono" style={{ fontWeight: 600 }}>{b.booking_code}</td>
                        <td>{b.parent_name}</td>
                        <td>
                          {b.slot_date || b.slot?.slot_date || '—'}{' '}
                          {formatTimeShort(b.start_time || b.slot?.start_time)}
                        </td>
                        <td>{b.attendee_adults}大{b.attendee_kids}小</td>
                        <td>
                          <Button variant="soft" size="sm" onClick={() => void quickConfirm(b.id)}>
                            <CheckCircle2 size={14} /> 確認
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          {/* Classroom progress */}
          <Card className="stack-4">
            <h2 style={{ fontSize: 17, fontWeight: 700 }}>各班今日聯絡簿發布進度</h2>
            {classrooms.length === 0 ? (
              <EmptyState title="尚無班級統計資料" />
            ) : (
              <div className="stack-4">
                {classrooms.map((c) => {
                  const total = c.student_count ?? 0;
                  const pub = c.published_today_count ?? 0;
                  const ack = c.acked_today_count ?? 0;
                  const pubPct = total > 0 ? Math.round((pub / total) * 100) : 0;
                  const ackPct = total > 0 ? Math.round((ack / total) * 100) : 0;
                  return (
                    <div key={c.id} className="stack-2">
                      <div className="row-between" style={{ fontSize: 13 }}>
                        <strong>{c.name}（{c.age_group}）</strong>
                        <span className="text-muted tabular-nums">
                          發布 {pub}/{total}（{pubPct}%） · 已簽 {ack}/{total}
                        </span>
                      </div>
                      <div className="progress-bar">
                        <div className="progress-bar__fill" style={{ width: `${pubPct}%` }} />
                      </div>
                      <div className="progress-bar" style={{ height: 6 }}>
                        <div className="progress-bar__fill progress-bar__fill--accent" style={{ width: `${ackPct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>
      )}

      {/* Recent audit logs */}
      <Card className="stack-4">
        <div className="row-between">
          <h2 style={{ fontSize: 17, fontWeight: 700 }}>近期系統動態與稽核摘要（audit_logs）</h2>
          <Link to="/admin/accounts-classes?tab=audit" className="text-primary inline-action-link" style={{ fontSize: 12.5, fontWeight: 600 }}>
            完整稽核紀錄 →
          </Link>
        </div>
        {auditLogs.length === 0 ? (
          <EmptyState title="尚無稽核日誌資料" />
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>時間</th>
                  <th>角色</th>
                  <th>操作者</th>
                  <th>動作代碼</th>
                  <th>對象類型</th>
                </tr>
              </thead>
              <tbody>
                {auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="mono" style={{ fontSize: 12 }}>{formatDateTimeTaipei(log.created_at)}</td>
                    <td><Badge tone="neutral">{t.roles[log.actor_role as keyof typeof t.roles] ?? log.actor_role}</Badge></td>
                    <td>{log.actor_name || 'system'}</td>
                    <td className="mono" style={{ fontWeight: 600 }}>{log.action}</td>
                    <td>{log.entity_type}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
