import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Award, Calendar, Users } from 'lucide-react';
import {
  AvatarPlaceholder,
  Badge,
  Button,
  Card,
  Drawer,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  OfflineBanner,
} from '../../components';
import { isAbortError, publicApi } from '../../api';
import { ApiError } from '../../types/api';
import type { Classroom, Teacher } from '../../types/entities';

export function TeachersPage() {
  const [classrooms, setClassrooms] = useState<Classroom[]>([]);
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [selectedClassroom, setSelectedClassroom] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const [activeTeacher, setActiveTeacher] = useState<Teacher | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const loadClassrooms = useCallback(async (signal?: AbortSignal) => {
    try {
      const data = await publicApi.getClassrooms(signal);
      if (!signal?.aborted) setClassrooms(data);
    } catch {
      // Classroom filter gracefully degrades if unavailable
    }
  }, []);

  const loadTeachers = useCallback(async (classroomId: string, signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const data = await publicApi.getTeachers(classroomId || undefined, signal);
      if (!signal?.aborted) setTeachers(data);
    } catch (err) {
      if (!isAbortError(err) && !signal?.aborted) setError(err);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadClassrooms(controller.signal);
    return () => controller.abort();
  }, [loadClassrooms]);

  useEffect(() => {
    const controller = new AbortController();
    void loadTeachers(selectedClassroom, controller.signal);
    return () => controller.abort();
  }, [selectedClassroom, loadTeachers]);

  const openTeacher = async (teacher: Teacher) => {
    setActiveTeacher(teacher);
    setDetailLoading(true);
    try {
      const detail = await publicApi.getTeacher(teacher.id);
      setActiveTeacher(detail);
    } catch {
      // Keep summary card data if detail request fails
    } finally {
      setDetailLoading(false);
    }
  };

  const isOffline = error instanceof ApiError && error.isOffline;

  return (
    <div>
      <section className="page-hero">
        <div className="container">
          <Badge tone="primary">師資團隊 · Faculty</Badge>
          <h1 className="page-hero__title">師資團隊介紹</h1>
          <p className="page-hero__lead">
            全園教保員均具合格證照與每年 BLS 急救認證，以 1:8 低師生比細膩陪伴每一位孩子。
          </p>
        </div>
      </section>

      <div className="container section stack-6">
        {isOffline ? <OfflineBanner onRetry={() => void loadTeachers(selectedClassroom)} /> : null}

        <div className="chip-bar" role="tablist" aria-label="班級篩選">
          <button
            type="button"
            role="tab"
            aria-selected={selectedClassroom === ''}
            className={`chip${selectedClassroom === '' ? ' is-active' : ''}`}
            onClick={() => setSelectedClassroom('')}
          >
            全部師資
          </button>
          {classrooms.map((cls) => (
            <button
              key={cls.id}
              type="button"
              role="tab"
              aria-selected={selectedClassroom === cls.id}
              className={`chip${selectedClassroom === cls.id ? ' is-active' : ''}`}
              onClick={() => setSelectedClassroom(cls.id)}
            >
              {cls.name} · {cls.age_group}
            </button>
          ))}
        </div>

        {loading ? (
          <div className="grid-3">
            <LoadingSkeleton rows={2} height={180} />
            <LoadingSkeleton rows={2} height={180} />
            <LoadingSkeleton rows={2} height={180} />
          </div>
        ) : error && !isOffline ? (
          <ErrorState error={error} onRetry={() => void loadTeachers(selectedClassroom)} />
        ) : teachers.length === 0 ? (
          <EmptyState
            icon={<Users size={26} />}
            title={isOffline ? '待連線後顯示師資名單' : '此班級尚無師資資料'}
            description={
              isOffline
                ? '後端 API 啟動後，此處將顯示依班級分類的師資團隊與詳細經歷。'
                : '請切換其他班級篩選條件或重設篩選。'
            }
            action={
              selectedClassroom ? (
                <Button variant="soft" onClick={() => setSelectedClassroom('')}>
                  檢視全部師資
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="grid-3">
            {teachers.map((teacher, idx) => (
              <Card key={teacher.id} interactive className="stack-4">
                <div className="row" style={{ alignItems: 'flex-start', gap: 14 }}>
                  {teacher.photo_url ? (
                    <img
                      src={teacher.photo_url}
                      alt={teacher.display_name}
                      style={{
                        width: 60,
                        height: 60,
                        borderRadius: '50%',
                        objectFit: 'cover',
                        border: '1px solid var(--color-border)',
                        flexShrink: 0,
                      }}
                    />
                  ) : (
                    <AvatarPlaceholder
                      name={teacher.display_name}
                      tone={(['sage', 'apricot', 'info', 'honey'] as const)[idx % 4]}
                    />
                  )}
                  <div style={{ minWidth: 0 }}>
                    <div className="row-wrap">
                      <h2 style={{ fontSize: 18, fontWeight: 700 }}>{teacher.display_name}</h2>
                      <Badge tone="primary">{teacher.title}</Badge>
                    </div>
                    <div className="text-muted" style={{ fontSize: 12.5, marginTop: 4 }}>
                      {teacher.classrooms && teacher.classrooms.length > 0
                        ? teacher.classrooms.map((c) => c.name).join('、')
                        : '全園行政與教學支援'}
                    </div>
                    <div className="text-subtle" style={{ fontSize: 12 }}>
                      資歷 {teacher.years_experience} 年
                    </div>
                  </div>
                </div>

                {teacher.credentials ? (
                  <p className="text-muted" style={{ fontSize: 13 }}>{teacher.credentials}</p>
                ) : null}

                {teacher.specialties && teacher.specialties.length > 0 ? (
                  <div className="row-wrap">
                    {teacher.specialties.slice(0, 4).map((sp) => (
                      <Badge key={sp} tone="neutral">{sp}</Badge>
                    ))}
                  </div>
                ) : null}

                <div style={{ marginTop: 'auto', paddingTop: 8, borderTop: '1px solid var(--color-border)' }}>
                  <Button variant="soft" size="sm" fullWidth onClick={() => void openTeacher(teacher)}>
                    查看完整介紹
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>

      <Drawer
        open={Boolean(activeTeacher)}
        title={activeTeacher ? `${activeTeacher.display_name} 老師` : '師資詳情'}
        onClose={() => setActiveTeacher(null)}
        footer={
          <Link to="/tour-booking" className="btn btn--primary" onClick={() => setActiveTeacher(null)}>
            <Calendar size={16} />
            預約參觀認識師資團隊
          </Link>
        }
      >
        {activeTeacher ? (
          <div className="stack-5">
            <div className="row" style={{ gap: 16 }}>
              {activeTeacher.photo_url ? (
                <img
                  src={activeTeacher.photo_url}
                  alt={activeTeacher.display_name}
                  style={{ width: 72, height: 72, borderRadius: '50%', objectFit: 'cover' }}
                />
              ) : (
                <AvatarPlaceholder name={activeTeacher.display_name} tone="sage" />
              )}
              <div>
                <div className="row-wrap">
                  <Badge tone="primary">{activeTeacher.title}</Badge>
                  <Badge tone="honey">年資 {activeTeacher.years_experience} 年</Badge>
                </div>
                {activeTeacher.classrooms && activeTeacher.classrooms.length > 0 ? (
                  <p className="text-muted" style={{ fontSize: 13, marginTop: 6 }}>
                    負責班級：{activeTeacher.classrooms.map((c) => `${c.name}${c.is_lead ? '（主導師）' : ''}`).join('、')}
                  </p>
                ) : null}
              </div>
            </div>

            {detailLoading ? <LoadingSkeleton rows={2} height={48} /> : null}

            {activeTeacher.credentials ? (
              <div className="stack-2">
                <h3 className="row" style={{ fontSize: 15, fontWeight: 700 }}>
                  <Award size={17} color="var(--color-primary)" />
                  學歷與專業證照
                </h3>
                <p className="text-muted" style={{ whiteSpace: 'pre-line' }}>{activeTeacher.credentials}</p>
              </div>
            ) : null}

            {activeTeacher.bio ? (
              <div className="stack-2">
                <h3 style={{ fontSize: 15, fontWeight: 700 }}>教學理念與自介</h3>
                <Card warm>
                  <p style={{ whiteSpace: 'pre-line' }}>{activeTeacher.bio}</p>
                </Card>
              </div>
            ) : null}

            {activeTeacher.specialties && activeTeacher.specialties.length > 0 ? (
              <div className="stack-2">
                <h3 style={{ fontSize: 15, fontWeight: 700 }}>專長領域標籤</h3>
                <div className="row-wrap">
                  {activeTeacher.specialties.map((tag) => (
                    <Badge key={tag} tone="primary">{tag}</Badge>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </Drawer>
    </div>
  );
}
