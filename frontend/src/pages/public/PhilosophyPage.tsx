import { useCallback, useEffect, useState } from 'react';
import { Clock, Heart, Leaf, Sparkles } from 'lucide-react';
import { Badge, Card, EmptyState, ErrorState, LoadingSkeleton, OfflineBanner } from '../../components';
import { isAbortError, publicApi } from '../../api';
import { ApiError } from '../../types/api';
import type { PhilosophySection } from '../../types/entities';

export function PhilosophyPage() {
  const [sections, setSections] = useState<PhilosophySection[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const data = await publicApi.getPhilosophy(signal);
      if (!signal?.aborted) setSections(data);
    } catch (err) {
      if (!isAbortError(err) && !signal?.aborted) setError(err);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const isOffline = error instanceof ApiError && error.isOffline;
  const visions = sections.filter((s) => s.section_type === 'vision');
  const domains = sections.filter((s) => s.section_type === 'domain');
  const themes = sections.filter((s) => s.section_type === 'theme');
  const schedules = sections.filter((s) => s.section_type === 'schedule_item');
  const others = sections.filter(
    (s) => !['vision', 'domain', 'theme', 'schedule_item'].includes(s.section_type),
  );

  return (
    <div>
      <section className="page-hero">
        <div className="container">
          <Badge tone="primary">教學方針 · Curriculum &amp; Rhythm</Badge>
          <h1 className="page-hero__title">順著孩子的節奏，種下終身學習的種子</h1>
          <p className="page-hero__lead">
            融合自然探索與蒙特梭利生活教育，以尊重、自由與秩序打造溫暖的成長環境。
          </p>
        </div>
      </section>

      <div className="container section stack-6">
        {isOffline ? <OfflineBanner onRetry={() => void load()} /> : null}

        {loading ? (
          <LoadingSkeleton rows={4} height={96} />
        ) : error && !isOffline ? (
          <ErrorState error={error} onRetry={() => void load()} />
        ) : sections.length === 0 ? (
          <>
            {/* Editorial principle shell so layout stays warm and inspectable */}
            <div className="grid-3">
              {[
                { icon: Heart, title: '尊重與自主', desc: '提供適齡選擇權，培養內在自律與責任感。' },
                { icon: Leaf, title: '自然與感官', desc: '從沙土、四季植栽與木質素材打開五感。' },
                { icon: Sparkles, title: '共融與關懷', desc: '透過混齡合作與繪本討論學習同理他人。' },
              ].map(({ icon: Icon, title, desc }) => (
                <Card key={title} className="stack-2">
                  <Badge tone="primary">
                    <Icon size={13} /> 核心精神
                  </Badge>
                  <h2 style={{ fontSize: 17, fontWeight: 700 }}>{title}</h2>
                  <p className="text-muted">{desc}</p>
                </Card>
              ))}
            </div>
            <EmptyState
              title={isOffline ? '尚未載入後台教學方針內容' : '目前尚無已發布的教學方針區塊'}
              description={
                isOffline
                  ? '連線至 /api/v1/public/philosophy 後，此處將顯示五大領域、主題活動與每日作息時間軸。'
                  : '管理者可於後台「內容維護管理」新增並發布教學方針。'
              }
            />
          </>
        ) : (
          <>
            {visions.length > 0 ? (
              <div className="stack-4">
                <h2 className="section__title">核心教育願景</h2>
                <div className="grid-3">
                  {visions.map((item) => (
                    <Card key={item.id} className="stack-2">
                      <Badge tone="primary">教育理念</Badge>
                      <h3 style={{ fontSize: 17, fontWeight: 700 }}>{item.title}</h3>
                      {item.subtitle ? (
                        <div className="text-primary" style={{ fontSize: 13, fontWeight: 600 }}>
                          {item.subtitle}
                        </div>
                      ) : null}
                      {item.body_md ? (
                        <p className="text-muted" style={{ whiteSpace: 'pre-line' }}>{item.body_md}</p>
                      ) : null}
                    </Card>
                  ))}
                </div>
              </div>
            ) : null}

            {domains.length > 0 ? (
              <div className="stack-4">
                <h2 className="section__title">五大課程領域</h2>
                <div className="grid-5">
                  {domains.map((item) => (
                    <Card key={item.id} warm className="stack-2">
                      <h3 style={{ fontSize: 16, fontWeight: 700, color: 'var(--color-primary-dark)' }}>
                        {item.title}
                      </h3>
                      {item.subtitle ? <div style={{ fontSize: 12.5, fontWeight: 600 }}>{item.subtitle}</div> : null}
                      {item.body_md ? <p className="text-muted" style={{ fontSize: 13 }}>{item.body_md}</p> : null}
                    </Card>
                  ))}
                </div>
              </div>
            ) : null}

            {themes.length > 0 ? (
              <div className="stack-4">
                <h2 className="section__title">特色主題活動與輔助教學</h2>
                <div className="grid-3">
                  {themes.map((item) => (
                    <Card key={item.id} className="stack-3">
                      {item.cover_url ? (
                        <img
                          src={item.cover_url}
                          alt={item.title}
                          style={{ width: '100%', aspectRatio: '16 / 10', objectFit: 'cover', borderRadius: 12 }}
                        />
                      ) : null}
                      <h3 style={{ fontSize: 16, fontWeight: 700 }}>{item.title}</h3>
                      {item.body_md ? <p className="text-muted">{item.body_md}</p> : null}
                    </Card>
                  ))}
                </div>
              </div>
            ) : null}

            {schedules.length > 0 ? (
              <div className="stack-4">
                <div className="row">
                  <Clock size={20} color="var(--color-primary-dark)" />
                  <h2 className="section__title">每日作息時間軸</h2>
                </div>
                <div className="timeline">
                  {schedules.map((item) => (
                    <div key={item.id} className="timeline-item">
                      <div className="timeline-item__time">{item.meta_json?.time ?? '—'}</div>
                      <div>
                        <div style={{ fontWeight: 700, fontSize: 15 }}>{item.title}</div>
                        <div className="text-muted" style={{ fontSize: 13 }}>
                          {item.subtitle || item.body_md || ''}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {others.length > 0 ? (
              <div className="grid-2">
                {others.map((item) => (
                  <Card key={item.id} className="stack-2">
                    <h3 style={{ fontSize: 16, fontWeight: 700 }}>{item.title}</h3>
                    {item.body_md ? <p className="text-muted" style={{ whiteSpace: 'pre-line' }}>{item.body_md}</p> : null}
                  </Card>
                ))}
              </div>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}
