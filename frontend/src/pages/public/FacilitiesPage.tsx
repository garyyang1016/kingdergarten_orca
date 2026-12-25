import { useCallback, useEffect, useState } from 'react';
import { ShieldCheck, Trees } from 'lucide-react';
import {
  Badge,
  Card,
  EmptyState,
  ErrorState,
  FacilityIllustration,
  LoadingSkeleton,
  Modal,
  OfflineBanner,
} from '../../components';
import { isAbortError, publicApi } from '../../api';
import { ApiError } from '../../types/api';
import type { Facility, FacilityZone } from '../../types/entities';
import { useI18n } from '../../i18n';

const ZONES: Array<{ value: '' | FacilityZone; label: string }> = [
  { value: '', label: '全部分區' },
  { value: 'classroom', label: '室內教室' },
  { value: 'outdoor', label: '戶外自然遊戲場' },
  { value: 'library', label: '繪本閱覽室' },
  { value: 'montessori', label: '蒙特梭利教具庫' },
  { value: 'garden', label: '四季食農菜園' },
  { value: 'safety', label: '安全與衛生設施' },
];

export function FacilitiesPage() {
  const { t } = useI18n();
  const [zone, setZone] = useState<'' | FacilityZone>('');
  const [facilities, setFacilities] = useState<Facility[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [selected, setSelected] = useState<Facility | null>(null);

  const load = useCallback(async (selectedZone: '' | FacilityZone, signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const data = await publicApi.getFacilities(selectedZone || undefined, signal);
      if (!signal?.aborted) setFacilities(data);
    } catch (err) {
      if (!isAbortError(err) && !signal?.aborted) setError(err);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(zone, controller.signal);
    return () => controller.abort();
  }, [zone, load]);

  const isOffline = error instanceof ApiError && error.isOffline;

  const safetyCertifications = [
    { title: 'CNS 12642 遊具檢驗合格', desc: '第三方定期複檢通過' },
    { title: '消防安全設備年度申報', desc: '每半年演練與設備點檢' },
    { title: '廚房食材履歷與 48H 留樣', desc: 'HACCP 精神把關每日午餐' },
    { title: '教室每日清消紀錄', desc: '紫外線＋次氯酸雙重消毒' },
  ];

  return (
    <div>
      <section className="page-hero">
        <div className="container">
          <Badge tone="primary">環境與教具 · Environment</Badge>
          <h1 className="page-hero__title">環境及資源介紹</h1>
          <p className="page-hero__lead">
            以自然採光、原木無毒建材與分齡安全動線設計，為孩子打造第二個安心溫暖的家。
          </p>
        </div>
      </section>

      <div className="container section stack-6">
        {isOffline ? <OfflineBanner onRetry={() => void load(zone)} /> : null}

        <div className="chip-bar" role="tablist" aria-label="空間分區篩選">
          {ZONES.map((item) => (
            <button
              key={item.value || 'all'}
              type="button"
              role="tab"
              aria-selected={zone === item.value}
              className={`chip${zone === item.value ? ' is-active' : ''}`}
              onClick={() => setZone(item.value)}
            >
              {item.label}
            </button>
          ))}
        </div>

        {loading ? (
          <div className="grid-3">
            <LoadingSkeleton rows={1} height={260} />
            <LoadingSkeleton rows={1} height={260} />
            <LoadingSkeleton rows={1} height={260} />
          </div>
        ) : error && !isOffline ? (
          <ErrorState error={error} onRetry={() => void load(zone)} />
        ) : facilities.length === 0 ? (
          <EmptyState
            icon={<Trees size={26} />}
            title={isOffline ? '待連線後顯示空間與資源清單' : '此分區尚無環境資源資料'}
            description={
              isOffline
                ? '連線至 /api/v1/public/facilities 後將顯示各空間圖文、坪數與安全檢驗徽章。'
                : '請切換其他分區標籤檢視。'
            }
          />
        ) : (
          <div className="grid-3">
            {facilities.map((fac) => (
              <Card
                key={fac.id}
                interactive
                className="stack-3"
                style={{ cursor: 'pointer' }}
                onClick={() => setSelected(fac)}
              >
                {fac.cover_url ? (
                  <img
                    src={fac.cover_url}
                    alt={fac.name}
                    style={{ width: '100%', aspectRatio: '16 / 10', objectFit: 'cover', borderRadius: 12 }}
                  />
                ) : (
                  <FacilityIllustration zone={fac.zone} />
                )}
                <div className="row-between">
                  <Badge tone="primary">{t.facilityZones[fac.zone]}</Badge>
                  {fac.area_label ? (
                    <span className="text-muted" style={{ fontSize: 12 }}>{fac.area_label}</span>
                  ) : null}
                </div>
                <h2 style={{ fontSize: 17, fontWeight: 700 }}>{fac.name}</h2>
                <p className="text-muted" style={{ fontSize: 13 }}>{fac.description}</p>
                {fac.safety_badges && fac.safety_badges.length > 0 ? (
                  <div className="row-wrap">
                    {fac.safety_badges.map((b) => (
                      <Badge key={b} tone="success">{b}</Badge>
                    ))}
                  </div>
                ) : null}
              </Card>
            ))}
          </div>
        )}

        {/* Campus schematic */}
        <Card className="stack-4">
          <div>
            <h2 className="section__title" style={{ fontSize: 19 }}>園區空間平面導覽簡圖（示意）</h2>
            <p className="section__subtitle">1F 戶外遊戲與分齡教學動線分明，兼顧採光通風與安全看護。</p>
          </div>
          <div className="floor-plan">
            <button type="button" className="floor-zone floor-zone--outdoor" onClick={() => setZone('outdoor')}>
              <div style={{ fontWeight: 700 }}>戶外森林遊戲場</div>
              <div className="text-muted" style={{ fontSize: 12 }}>沙坑 · 草坡 · 滑梯</div>
            </button>
            <button type="button" className="floor-zone floor-zone--outdoor" onClick={() => setZone('garden')}>
              <div style={{ fontWeight: 700 }}>四季食農菜園</div>
              <div className="text-muted" style={{ fontSize: 12 }}>分班種植觀察區</div>
            </button>
            <button type="button" className="floor-zone floor-zone--library" onClick={() => setZone('library')}>
              <div style={{ fontWeight: 700 }}>繪本閱覽室</div>
              <div className="text-muted" style={{ fontSize: 12 }}>1,800+ 冊 · 親子活動</div>
            </button>
            <button type="button" className="floor-zone" onClick={() => setZone('classroom')}>
              <div style={{ fontWeight: 700 }}>向陽木質教室區</div>
              <div className="text-muted" style={{ fontSize: 12 }}>大 / 中 / 小 / 幼幼班</div>
            </button>
          </div>
        </Card>

        {/* Safety Badges */}
        <div className="grid-4">
          {safetyCertifications.map((cert) => (
            <Card key={cert.title} warm className="stack-2">
              <ShieldCheck size={22} color="var(--color-success)" />
              <div style={{ fontWeight: 700, fontSize: 14 }}>{cert.title}</div>
              <div className="text-muted" style={{ fontSize: 12 }}>{cert.desc}</div>
            </Card>
          ))}
        </div>
      </div>

      <Modal
        open={Boolean(selected)}
        title={selected?.name ?? '環境資源詳情'}
        onClose={() => setSelected(null)}
        size="lg"
      >
        {selected ? (
          <div className="stack-4">
            {selected.cover_url ? (
              <img
                src={selected.cover_url}
                alt={selected.name}
                style={{ width: '100%', maxHeight: 340, objectFit: 'cover', borderRadius: 14 }}
              />
            ) : (
              <FacilityIllustration zone={selected.zone} />
            )}
            <div className="row-wrap">
              <Badge tone="primary">{t.facilityZones[selected.zone]}</Badge>
              {selected.area_label ? <Badge tone="neutral">{selected.area_label}</Badge> : null}
            </div>
            <p style={{ whiteSpace: 'pre-line', lineHeight: 1.7 }}>{selected.description}</p>
            {selected.safety_badges?.length > 0 ? (
              <div className="row-wrap">
                {selected.safety_badges.map((b) => (
                  <Badge key={b} tone="success">{b}</Badge>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
