import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Calendar, FileText, Megaphone, Pin, Search } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  Drawer,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  OfflineBanner,
  TextInput,
} from '../../components';
import { announcementsApi, isAbortError } from '../../api';
import { ApiError } from '../../types/api';
import type { Announcement, AnnouncementCategory } from '../../types/entities';
import { formatDateTimeTaipei } from '../../utils/date';
import { formatFileSize } from '../../utils/format';
import { useI18n } from '../../i18n';

const CATEGORIES: Array<{ value: '' | AnnouncementCategory; label: string }> = [
  { value: '', label: '全部' },
  { value: 'general', label: '園務' },
  { value: 'event', label: '活動' },
  { value: 'curriculum', label: '課程' },
  { value: 'health', label: '防疫' },
  { value: 'admission', label: '招生' },
];

export function AnnouncementsPage() {
  const { t } = useI18n();
  const { id: routeId } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [category, setCategory] = useState<'' | AnnouncementCategory>('');
  const [searchInput, setSearchInput] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<Announcement[]>([]);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const [selected, setSelected] = useState<Announcement | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  const loadList = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const res = await announcementsApi.list(
          {
            page,
            page_size: 10,
            category: category || undefined,
            q: query || undefined,
            sort: '-is_pinned,-publish_at',
          },
          signal,
        );
        if (!signal?.aborted) {
          setItems(res.data);
          setTotalPages(Math.max(1, res.meta.total_pages || 1));
        }
      } catch (err) {
        if (!isAbortError(err) && !signal?.aborted) setError(err);
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [page, category, query],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadList(controller.signal);
    return () => controller.abort();
  }, [loadList]);

  useEffect(() => {
    if (!routeId) return;
    const controller = new AbortController();
    setDetailLoading(true);
    announcementsApi
      .getById(routeId, controller.signal)
      .then((detail) => {
        if (!controller.signal.aborted) {
          setSelected(detail);
          if (window.innerWidth < 1024) setMobileDrawerOpen(true);
        }
      })
      .catch(() => {
        // Ignore if not found / offline
      })
      .finally(() => {
        if (!controller.signal.aborted) setDetailLoading(false);
      });
    return () => controller.abort();
  }, [routeId]);

  const handleSelect = async (item: Announcement) => {
    setSelected(item);
    if (window.innerWidth < 1024) {
      setMobileDrawerOpen(true);
    }
    navigate(`/announcements/${item.id}`, { replace: true });
    setDetailLoading(true);
    try {
      const detail = await announcementsApi.getById(item.id);
      setSelected(detail);
    } catch {
      // Fallback to list snapshot
    } finally {
      setDetailLoading(false);
    }
  };

  const isOffline = error instanceof ApiError && error.isOffline;
  const linkedEvent =
    selected?.linked_calendar_event ?? selected?.linked_events?.[0] ?? null;

  const renderDetail = (item: Announcement | null) => {
    if (detailLoading && !item) return <LoadingSkeleton rows={4} height={48} />;
    if (!item) {
      return (
        <EmptyState
          icon={<Megaphone size={26} />}
          title="請點選左側公告檢視內容"
          description="支援查看公告內文、公開附件下載與關聯行事曆活動跳轉。"
        />
      );
    }

    return (
      <div className="stack-5">
        <div className="stack-2">
          <div className="row-wrap">
            {item.is_pinned ? (
              <Badge tone="honey">
                <Pin size={12} /> 置頂公告
              </Badge>
            ) : null}
            <Badge tone="primary">{t.announcementCategories[item.category]}</Badge>
            <Badge tone={item.status === 'published' ? 'success' : 'warning'}>
              {t.contentStatus[item.status]}
            </Badge>
          </div>
          <h2 style={{ fontSize: 22, fontWeight: 700, color: 'var(--color-primary-dark)' }}>
            {item.title}
          </h2>
          <div className="text-muted" style={{ fontSize: 12.5 }}>
            發布時間：{formatDateTimeTaipei(item.publish_at || item.created_at)}
            {item.author_name ? ` ｜ 發布單位：${item.author_name}` : ''}
            {typeof item.view_count === 'number' ? ` ｜ 瀏覽：${item.view_count}` : ''}
          </div>
        </div>

        <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.75 }}>
          {item.body_md || item.summary}
        </div>

        {linkedEvent ? (
          <Card warm className="stack-2">
            <div className="row-between">
              <div className="row">
                <Calendar size={18} color="var(--color-primary-dark)" />
                <strong>關聯行事曆活動</strong>
              </div>
              <Link
                to={`/calendar?event=${encodeURIComponent(linkedEvent.id)}`}
                className="btn btn--primary btn--sm"
              >
                前往行事曆
              </Link>
            </div>
            <div style={{ fontWeight: 600 }}>{linkedEvent.title}</div>
            <div className="text-muted" style={{ fontSize: 12.5 }}>
              {formatDateTimeTaipei(linkedEvent.starts_at)}
              {linkedEvent.location ? ` · ${linkedEvent.location}` : ''}
              {typeof linkedEvent.remaining_seats === 'number'
                ? ` · 剩餘 ${linkedEvent.remaining_seats} 組名額`
                : ''}
            </div>
          </Card>
        ) : null}

        {item.attachments && item.attachments.length > 0 ? (
          <div className="stack-2">
            <h3 style={{ fontSize: 15, fontWeight: 700 }}>公告附件下載（公開素材）</h3>
            <div className="stack-2">
              {item.attachments.map((att) => (
                <a
                  key={att.media_asset_id}
                  href={att.url || `/api/v1/media/${att.media_asset_id}`}
                  target="_blank"
                  rel="noreferrer"
                  className="announcement-row"
                  style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
                >
                  <span className="row">
                    <FileText size={17} color="var(--color-primary)" />
                    <span style={{ fontWeight: 600 }}>{att.display_name}</span>
                  </span>
                  <span className="text-muted" style={{ fontSize: 12 }}>
                    {formatFileSize(att.size_bytes)}
                  </span>
                </a>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    );
  };

  return (
    <div>
      <section className="page-hero">
        <div className="container">
          <Badge tone="primary">園務公告 · Announcements</Badge>
          <h1 className="page-hero__title">園務公告系統</h1>
          <p className="page-hero__lead">
            掌握最新園務、節慶活動、課程花絮、防疫提醒與招生資訊；可直連行事曆與附件下載。
          </p>
        </div>
      </section>

      <div className="container section stack-5">
        {isOffline ? <OfflineBanner onRetry={() => void loadList()} /> : null}

        <div className="row-between">
          <div className="chip-bar" role="tablist" aria-label="公告分類">
            {CATEGORIES.map((cat) => (
              <button
                key={cat.value || 'all'}
                type="button"
                role="tab"
                aria-selected={category === cat.value}
                className={`chip${category === cat.value ? ' is-active' : ''}`}
                onClick={() => {
                  setCategory(cat.value);
                  setPage(1);
                }}
              >
                {cat.label}
              </button>
            ))}
          </div>

          <form
            className="row"
            style={{ minWidth: 260, flex: '0 1 320px' }}
            onSubmit={(e) => {
              e.preventDefault();
              setQuery(searchInput.trim());
              setPage(1);
            }}
          >
            <div className="input-with-icon" style={{ flex: 1 }}>
              <span className="input-with-icon__icon">
                <Search size={16} />
              </span>
              <TextInput
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="搜尋公告標題或關鍵字…"
                aria-label="搜尋公告"
              />
            </div>
            <Button type="submit" variant="soft" size="sm">
              {t.common.search}
            </Button>
          </form>
        </div>

        <div className="split-panel">
          <div className="stack-3">
            {loading ? (
              <LoadingSkeleton rows={5} height={88} />
            ) : error && !isOffline ? (
              <ErrorState error={error} onRetry={() => void loadList()} />
            ) : items.length === 0 ? (
              <EmptyState
                icon={<Megaphone size={26} />}
                title={isOffline ? '待連線後載入公告清單' : '目前尚無符合條件的公告'}
                description={isOffline ? '後端 API 啟動後將顯示置頂與分類公告。' : '請嘗試調整分類或搜尋關鍵字。'}
                action={
                  category || query ? (
                    <Button
                      variant="soft"
                      onClick={() => {
                        setCategory('');
                        setQuery('');
                        setSearchInput('');
                        setPage(1);
                      }}
                    >
                      {t.common.resetFilter}
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <>
                {items.map((item) => {
                  const hasEvent = Boolean(item.linked_calendar_event || item.linked_events?.length);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className={`announcement-row${selected?.id === item.id ? ' is-selected' : ''}`}
                      onClick={() => void handleSelect(item)}
                    >
                      <div className="row-between" style={{ width: '100%' }}>
                        <div className="row-wrap">
                          {item.is_pinned ? <Badge tone="honey">置頂</Badge> : null}
                          <Badge tone="primary">{t.announcementCategories[item.category]}</Badge>
                          {hasEvent ? <Badge tone="info">已關聯行事曆</Badge> : null}
                        </div>
                        <span className="text-subtle" style={{ fontSize: 12 }}>
                          {(item.publish_at || item.created_at || '').slice(0, 10)}
                        </span>
                      </div>
                      <div style={{ fontWeight: 700, fontSize: 15.5 }}>{item.title}</div>
                      {item.summary ? (
                        <div className="text-muted" style={{ fontSize: 13 }}>{item.summary}</div>
                      ) : null}
                    </button>
                  );
                })}

                {totalPages > 1 ? (
                  <div className="row" style={{ justifyContent: 'center', marginTop: 8 }}>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => p - 1)}
                    >
                      {t.common.prev}
                    </Button>
                    <span className="text-muted" style={{ fontSize: 13 }}>
                      第 {page} / {totalPages} 頁
                    </span>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={page >= totalPages}
                      onClick={() => setPage((p) => p + 1)}
                    >
                      {t.common.next}
                    </Button>
                  </div>
                ) : null}
              </>
            )}
          </div>

          <div style={{ display: 'none' }} className="desktop-detail-pane">
            <Card paddedLg>{renderDetail(selected)}</Card>
          </div>
          <style>{`@media (min-width: 1024px) { .desktop-detail-pane { display: block !important; position: sticky; top: 92px; } }`}</style>
        </div>
      </div>

      <Drawer
        open={mobileDrawerOpen && Boolean(selected)}
        title="公告詳情"
        onClose={() => setMobileDrawerOpen(false)}
      >
        {renderDetail(selected)}
      </Drawer>
    </div>
  );
}
