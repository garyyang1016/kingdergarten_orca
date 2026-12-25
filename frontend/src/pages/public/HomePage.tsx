import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  Calendar,
  CalendarDays,
  Leaf,
  Megaphone,
  ShieldCheck,
  Sparkles,
  Trees,
  Users,
} from 'lucide-react';
import {
  AvatarPlaceholder,
  Badge,
  Card,
  EmptyState,
  FacilityIllustration,
  HeroForestIllustration,
  LoadingSkeleton,
  OfflineBanner,
} from '../../components';
import { announcementsApi, calendarApi, isAbortError, publicApi } from '../../api';
import { ApiError } from '../../types/api';
import type { Announcement, CalendarEvent, Facility, Teacher } from '../../types/entities';
import { addDays, formatMonthDay, toISODate } from '../../utils/date';
import { useI18n } from '../../i18n';

export function HomePage() {
  const { t } = useI18n();
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [facilities, setFacilities] = useState<Facility[]>([]);
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setOffline(false);
    const today = new Date();
    const from = toISODate(today);
    const to = toISODate(addDays(today, 45));

    const results = await Promise.allSettled([
      announcementsApi.list({ page: 1, page_size: 4 }, signal),
      calendarApi.list({ from, to }, signal),
      publicApi.getTeachers(undefined, signal),
      publicApi.getFacilities(undefined, signal),
    ]);

    if (signal?.aborted) return;

    let anyOffline = false;
    const [annRes, evRes, teaRes, facRes] = results;

    if (annRes.status === 'fulfilled') setAnnouncements(annRes.value.data);
    else if (!isAbortError(annRes.reason) && annRes.reason instanceof ApiError && annRes.reason.isOffline) anyOffline = true;

    if (evRes.status === 'fulfilled') setEvents(evRes.value.slice(0, 4));
    else if (!isAbortError(evRes.reason) && evRes.reason instanceof ApiError && evRes.reason.isOffline) anyOffline = true;

    if (teaRes.status === 'fulfilled') setTeachers(teaRes.value.slice(0, 3));
    else if (!isAbortError(teaRes.reason) && teaRes.reason instanceof ApiError && teaRes.reason.isOffline) anyOffline = true;

    if (facRes.status === 'fulfilled') setFacilities(facRes.value.slice(0, 3));
    else if (!isAbortError(facRes.reason) && facRes.reason instanceof ApiError && facRes.reason.isOffline) anyOffline = true;

    setOffline(anyOffline);
    setLoading(false);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const quickLinks = [
    { to: '/philosophy', icon: BookOpen, title: '教學方針', desc: '五大領域與每日作息' },
    { to: '/teachers', icon: Users, title: '師資團隊', desc: '合格教保與專長介紹' },
    { to: '/facilities', icon: Trees, title: '環境與教具', desc: '明亮教室與戶外草坡' },
    { to: '/calendar', icon: CalendarDays, title: '行事曆與活動', desc: '節慶講座與參觀場次' },
  ];

  const highlights = [
    {
      icon: Sparkles,
      title: '蒙特梭利生活區',
      subtitle: '培養專注與自主整理習慣',
      desc: '低矮木質教具架讓孩子自由選擇與歸位，建立秩序感與自信心。',
      tone: 'primary' as const,
    },
    {
      icon: Leaf,
      title: '每日戶外自然探索',
      subtitle: '充足陽光與大肌肉律動',
      desc: '每日至少 60 分鐘戶外草坡、沙坑與菜園觀察，親近四季變化。',
      tone: 'success' as const,
    },
    {
      icon: Megaphone,
      title: '親師數位聯絡簿',
      subtitle: '即時溝通、安心零時差',
      desc: '飲食午睡體溫一目了然，搭配私密簽名照片與雙向已讀訊息對話。',
      tone: 'accent' as const,
    },
  ];

  return (
    <div>
      {/* Hero */}
      <section className="home-hero">
        <div className="container home-hero__grid">
          <div>
            <Badge tone="honey">{t.home.badge}</Badge>
            <h1 className="home-hero__title">
              {t.home.heroTitle1}
              <br />
              {t.home.heroTitle2}
            </h1>
            <p className="home-hero__lead">{t.home.heroLead}</p>

            <div className="row-wrap" style={{ marginTop: 24 }}>
              <Link to="/tour-booking" className="btn btn--primary btn--lg">
                <Calendar size={18} />
                {t.home.ctaBook}
              </Link>
              <Link to="/philosophy" className="btn btn--secondary btn--lg">
                {t.home.ctaPhilosophy}
                <ArrowRight size={17} />
              </Link>
            </div>

            <div className="home-hero__stats">
              <div className="home-stat">
                <div className="home-stat__value">{t.home.statClasses}</div>
                <div className="home-stat__label">{t.home.statClassesSub}</div>
              </div>
              <div className="home-stat">
                <div className="home-stat__value">{t.home.statRatio}</div>
                <div className="home-stat__label">{t.home.statRatioSub}</div>
              </div>
              <div className="home-stat">
                <div className="home-stat__value">{t.home.statContact}</div>
                <div className="home-stat__label">{t.home.statContactSub}</div>
              </div>
            </div>
          </div>

          <div className="hero-visual">
            <HeroForestIllustration />
            <div className="hero-visual__badge">
              <span
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 10,
                  background: 'var(--color-success-soft)',
                  color: 'var(--color-success)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <ShieldCheck size={20} />
              </span>
              <div>
                <div style={{ fontWeight: 700, fontSize: 13 }}>{t.home.safetyBadgeTitle}</div>
                <div className="text-muted" style={{ fontSize: 11.5 }}>{t.home.safetyBadgeSub}</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <div className="container">
        {offline ? (
          <div style={{ marginTop: 24 }}>
            <OfflineBanner
              message="目前尚未連接後端 API，首頁靜態導覽仍可瀏覽；公告、行事曆、師資與環境資料將於後端啟動後自動載入。"
              onRetry={() => void load()}
            />
          </div>
        ) : null}

        {/* Quick Entry */}
        <section className="section">
          <div className="grid-4">
            {quickLinks.map(({ to, icon: Icon, title, desc }) => (
              <Link key={to} to={to} className="quick-link-card">
                <span className="quick-link-card__icon">
                  <Icon size={21} />
                </span>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 15 }}>{title}</div>
                  <div className="text-muted" style={{ fontSize: 12.5 }}>{desc}</div>
                </div>
              </Link>
            ))}
          </div>
        </section>

        {/* Philosophy highlights */}
        <section className="section" style={{ paddingTop: 8 }}>
          <div className="section__header">
            <div>
              <h2 className="section__title">{t.home.highlightsTitle}</h2>
              <p className="section__subtitle">{t.home.highlightsSub}</p>
            </div>
            <Link to="/philosophy" className="btn btn--soft btn--sm">
              探索完整教學方針 <ArrowRight size={14} />
            </Link>
          </div>
          <div className="grid-3">
            {highlights.map(({ icon: Icon, title, subtitle, desc, tone }) => (
              <Card key={title} className="stack-3">
                <div className="row">
                  <Badge tone={tone}>
                    <Icon size={13} />
                    特色亮點
                  </Badge>
                </div>
                <div>
                  <h3 style={{ fontSize: 17, fontWeight: 700 }}>{title}</h3>
                  <div className="text-primary" style={{ fontSize: 12.5, fontWeight: 600, marginTop: 2 }}>
                    {subtitle}
                  </div>
                </div>
                <p className="text-muted" style={{ fontSize: 13.5 }}>{desc}</p>
              </Card>
            ))}
          </div>
        </section>

        {/* Announcements & Calendar live preview */}
        <section className="section" style={{ paddingTop: 8 }}>
          <div className="grid-2">
            <div className="stack-4">
              <div className="section__header" style={{ marginBottom: 0 }}>
                <h2 className="section__title">最新置頂公告</h2>
                <Link to="/announcements" className="text-primary inline-action-link" style={{ fontSize: 13, fontWeight: 700 }}>
                  檢視全部公告 →
                </Link>
              </div>
              {loading ? (
                <LoadingSkeleton rows={3} height={74} />
              ) : announcements.length === 0 ? (
                <EmptyState
                  title={offline ? '待連線後顯示最新公告' : '目前尚無公告'}
                  description={offline ? '後端 API 尚未啟動，請點擊上方重試。' : '園方發布最新消息後將立即顯示於此。'}
                  action={
                    <Link to="/announcements" className="btn btn--soft btn--sm">
                      前往公告專區
                    </Link>
                  }
                />
              ) : (
                <div className="stack-3">
                  {announcements.map((item) => (
                    <Link key={item.id} to={`/announcements/${item.id}`} className="announcement-row">
                      <div className="row-between">
                        <div className="row-wrap">
                          {item.is_pinned ? <Badge tone="honey">置頂</Badge> : null}
                          <Badge tone="primary">{t.announcementCategories[item.category]}</Badge>
                        </div>
                        <span className="text-subtle" style={{ fontSize: 12 }}>
                          {(item.publish_at || item.created_at || '').slice(0, 10)}
                        </span>
                      </div>
                      <div style={{ fontWeight: 700, fontSize: 15 }}>{item.title}</div>
                      {item.summary ? (
                        <div className="text-muted truncate" style={{ fontSize: 13 }}>{item.summary}</div>
                      ) : null}
                    </Link>
                  ))}
                </div>
              )}
            </div>

            <div className="stack-4">
              <div className="section__header" style={{ marginBottom: 0 }}>
                <h2 className="section__title">近期行事曆活動</h2>
                <Link to="/calendar" className="text-primary inline-action-link" style={{ fontSize: 13, fontWeight: 700 }}>
                  前往行事曆 →
                </Link>
              </div>
              {loading ? (
                <LoadingSkeleton rows={3} height={74} />
              ) : events.length === 0 ? (
                <EmptyState
                  title={offline ? '待連線後顯示近期活動' : '近期尚無行事曆活動'}
                  description={offline ? '後端 API 啟動後將自動同步活動與參觀場次。' : '歡迎前往行事曆檢視其他月份活動。'}
                  action={
                    <Link to="/calendar" className="btn btn--soft btn--sm">
                      瀏覽學期行事曆
                    </Link>
                  }
                />
              ) : (
                <div className="stack-3">
                  {events.map((ev) => {
                    const { md, wd } = formatMonthDay(ev.starts_at);
                    return (
                      <Link
                        key={ev.id}
                        to={`/calendar?event=${encodeURIComponent(ev.id)}`}
                        className="card card--interactive"
                        style={{ padding: 14, display: 'flex', alignItems: 'center', gap: 14 }}
                      >
                        <div
                          style={{
                            width: 60,
                            height: 56,
                            borderRadius: 12,
                            background: 'var(--color-primary-soft)',
                            color: 'var(--color-primary-dark)',
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                        >
                          <strong style={{ fontSize: 15, lineHeight: 1.1 }}>{md}</strong>
                          <span style={{ fontSize: 11 }}>{wd}</span>
                        </div>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontWeight: 700, fontSize: 14.5 }} className="truncate">
                            {ev.title}
                          </div>
                          <div className="text-muted" style={{ fontSize: 12.5 }}>
                            {t.eventCategories[ev.category]}
                            {ev.location ? ` · ${ev.location}` : ''}
                          </div>
                        </div>
                        <Badge tone={ev.category === 'tour' ? 'accent' : 'primary'}>
                          {ev.category === 'tour' ? '可預約' : '詳情'}
                        </Badge>
                      </Link>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Teachers & Facilities preview (rendered cleanly when data exists) */}
        {(teachers.length > 0 || facilities.length > 0) ? (
          <section className="section" style={{ paddingTop: 8 }}>
            <div className="grid-2">
              {teachers.length > 0 ? (
                <div className="stack-4">
                  <div className="section__header" style={{ marginBottom: 0 }}>
                    <h2 className="section__title">師資團隊預覽</h2>
                    <Link to="/teachers" className="text-primary inline-action-link" style={{ fontSize: 13, fontWeight: 700 }}>
                      全部師資 →
                    </Link>
                  </div>
                  <div className="stack-3">
                    {teachers.map((teacher, idx) => (
                      <Card key={teacher.id} style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                        {teacher.photo_url ? (
                          <img
                            src={teacher.photo_url}
                            alt={teacher.display_name}
                            style={{ width: 48, height: 48, borderRadius: '50%', objectFit: 'cover' }}
                          />
                        ) : (
                          <AvatarPlaceholder
                            name={teacher.display_name}
                            tone={idx % 2 === 0 ? 'sage' : 'apricot'}
                          />
                        )}
                        <div style={{ minWidth: 0 }}>
                          <div className="row-wrap">
                            <strong>{teacher.display_name}</strong>
                            <Badge tone="primary">{teacher.title}</Badge>
                          </div>
                          <div className="text-muted truncate" style={{ fontSize: 12.5 }}>
                            {teacher.credentials || `${teacher.years_experience} 年教學經驗`}
                          </div>
                        </div>
                      </Card>
                    ))}
                  </div>
                </div>
              ) : null}

              {facilities.length > 0 ? (
                <div className="stack-4">
                  <div className="section__header" style={{ marginBottom: 0 }}>
                    <h2 className="section__title">環境空間預覽</h2>
                    <Link to="/facilities" className="text-primary inline-action-link" style={{ fontSize: 13, fontWeight: 700 }}>
                      全部空間 →
                    </Link>
                  </div>
                  <div className="grid-2">
                    {facilities.slice(0, 2).map((fac) => (
                      <Card key={fac.id} style={{ padding: 12 }} className="stack-2">
                        {fac.cover_url ? (
                          <img
                            src={fac.cover_url}
                            alt={fac.name}
                            style={{ width: '100%', aspectRatio: '16 / 10', objectFit: 'cover', borderRadius: 10 }}
                          />
                        ) : (
                          <FacilityIllustration zone={fac.zone} />
                        )}
                        <div style={{ fontWeight: 700, fontSize: 14 }}>{fac.name}</div>
                        <Badge tone="primary">{t.facilityZones[fac.zone]}</Badge>
                      </Card>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          </section>
        ) : null}

        {/* Tour CTA banner */}
        <section className="section" style={{ paddingTop: 8 }}>
          <div className="cta-banner">
            <div className="stack-2" style={{ maxWidth: 620 }}>
              <h2 style={{ fontSize: 22, fontWeight: 700 }}>{t.home.ctaBannerTitle}</h2>
              <p style={{ color: '#dce8e1', fontSize: 14 }}>{t.home.ctaBannerSub}</p>
            </div>
            <Link to="/tour-booking" className="btn btn--accent btn--lg">
              <Calendar size={18} />
              {t.home.ctaBannerBtn}
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}
