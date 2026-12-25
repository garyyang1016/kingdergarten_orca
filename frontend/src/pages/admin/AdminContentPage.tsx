import { useCallback, useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Edit2, Plus, Trash2 } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  Drawer,
  EmptyState,
  FieldWrapper,
  FileUploader,
  LoadingSkeleton,
  OfflineBanner,
  SelectInput,
  Switch,
  TextArea,
  TextInput,
  useToast,
} from '../../components';
import { adminApi, isAbortError } from '../../api';
import type { TeacherClassroomAssignment } from '../../api/admin';
import { ApiError } from '../../types/api';
import type { Classroom, ContentStatus, Facility, FacilityZone, PhilosophySection, Teacher } from '../../types/entities';
import { useI18n } from '../../i18n';

type TabKey = 'philosophy' | 'teachers' | 'facilities';

const STATUS_FILTERS: Array<{ value: '' | ContentStatus; label: string }> = [
  { value: '', label: '全部狀態' },
  { value: 'published', label: '已發布' },
  { value: 'draft', label: '草稿' },
  { value: 'archived', label: '已下架' },
];

export function AdminContentPage() {
  const { t } = useI18n();
  const toast = useToast();
  const [tab, setTab] = useState<TabKey>('teachers');
  const [statusFilter, setStatusFilter] = useState<'' | ContentStatus>('');
  const [philosophy, setPhilosophy] = useState<PhilosophySection[]>([]);
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [facilities, setFacilities] = useState<Facility[]>([]);
  const [classrooms, setClassrooms] = useState<Classroom[]>([]);
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);

  // Shared editor drawer state
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Philosophy fields
  const [phSlug, setPhSlug] = useState('');
  const [phType, setPhType] = useState('domain');
  const [phTitle, setPhTitle] = useState('');
  const [phSubtitle, setPhSubtitle] = useState('');
  const [phBody, setPhBody] = useState('');
  const [phTime, setPhTime] = useState('');

  // Teacher fields
  const [teName, setTeName] = useState('');
  const [teTitle, setTeTitle] = useState('導師');
  const [teCred, setTeCred] = useState('');
  const [teBio, setTeBio] = useState('');
  const [teSpec, setTeSpec] = useState('');
  const [teYears, setTeYears] = useState(3);
  const [tePhotoId, setTePhotoId] = useState<string | null>(null);
  const [teClassrooms, setTeClassrooms] = useState<TeacherClassroomAssignment[]>([]);

  // Facility fields
  const [faZone, setFaZone] = useState<FacilityZone>('classroom');
  const [faName, setFaName] = useState('');
  const [faArea, setFaArea] = useState('');
  const [faDesc, setFaDesc] = useState('');
  const [faBadges, setFaBadges] = useState('');
  const [faCoverId, setFaCoverId] = useState<string | null>(null);

  const [status, setStatus] = useState<ContentStatus>('published');
  const [sortOrder, setSortOrder] = useState(0);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setOffline(false);
      const st = statusFilter || undefined;
      const results = await Promise.allSettled([
        adminApi.listPhilosophy(st, signal),
        adminApi.listTeachers(st, signal),
        adminApi.listFacilities(st, signal),
        adminApi.listClassrooms(signal),
      ]);
      if (signal?.aborted) return;
      let anyOffline = false;
      if (results[0].status === 'fulfilled') setPhilosophy(results[0].value);
      else if (!isAbortError(results[0].reason) && results[0].reason instanceof ApiError && results[0].reason.isOffline) anyOffline = true;
      if (results[1].status === 'fulfilled') setTeachers(results[1].value);
      else if (!isAbortError(results[1].reason) && results[1].reason instanceof ApiError && results[1].reason.isOffline) anyOffline = true;
      if (results[2].status === 'fulfilled') setFacilities(results[2].value);
      else if (!isAbortError(results[2].reason) && results[2].reason instanceof ApiError && results[2].reason.isOffline) anyOffline = true;
      if (results[3].status === 'fulfilled') setClassrooms(results[3].value);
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

  const openCreate = () => {
    setEditingId(null);
    setStatus('draft');
    setSortOrder(0);
    setPhSlug('');
    setPhType('domain');
    setPhTitle('');
    setPhSubtitle('');
    setPhBody('');
    setPhTime('');
    setTeName('');
    setTeTitle('導師');
    setTeCred('');
    setTeBio('');
    setTeSpec('');
    setTeYears(3);
    setTePhotoId(null);
    setTeClassrooms([]);
    setFaZone('classroom');
    setFaName('');
    setFaArea('');
    setFaDesc('');
    setFaBadges('');
    setFaCoverId(null);
    setDrawerOpen(true);
  };

  const openEditPhilosophy = (item: PhilosophySection) => {
    setTab('philosophy');
    setEditingId(item.id);
    setPhSlug(item.slug);
    setPhType(item.section_type);
    setPhTitle(item.title);
    setPhSubtitle(item.subtitle || '');
    setPhBody(item.body_md || '');
    setPhTime(item.meta_json?.time || '');
    setStatus(item.status);
    setSortOrder(item.sort_order);
    setDrawerOpen(true);
  };

  const openEditTeacher = (item: Teacher) => {
    setTab('teachers');
    setEditingId(item.id);
    setTeName(item.display_name);
    setTeTitle(item.title);
    setTeCred(item.credentials || '');
    setTeBio(item.bio || '');
    setTeSpec((item.specialties || []).join(', '));
    setTeYears(item.years_experience);
    setTePhotoId(item.photo_asset_id || null);
    setTeClassrooms(
      (item.classrooms ?? [])
        .map((c) => {
          const classroomId = c.classroom_id ?? c.id ?? '';
          return classroomId ? { classroom_id: classroomId, is_lead: Boolean(c.is_lead) } : null;
        })
        .filter((x): x is TeacherClassroomAssignment => x !== null),
    );
    setStatus(item.status);
    setSortOrder(item.sort_order);
    setDrawerOpen(true);
  };

  const openEditFacility = (item: Facility) => {
    setTab('facilities');
    setEditingId(item.id);
    setFaZone(item.zone);
    setFaName(item.name);
    setFaArea(item.area_label || '');
    setFaDesc(item.description);
    setFaBadges((item.safety_badges || []).join(', '));
    setFaCoverId(item.cover_asset_id || null);
    setStatus(item.status);
    setSortOrder(item.sort_order);
    setDrawerOpen(true);
  };

  const toggleTeacherClassroom = (classroomId: string) => {
    setTeClassrooms((prev) => {
      const exists = prev.some((c) => c.classroom_id === classroomId);
      if (exists) return prev.filter((c) => c.classroom_id !== classroomId);
      return [...prev, { classroom_id: classroomId, is_lead: false }];
    });
  };

  const toggleTeacherClassroomLead = (classroomId: string) => {
    setTeClassrooms((prev) =>
      prev.map((c) => (c.classroom_id === classroomId ? { ...c, is_lead: !c.is_lead } : c)),
    );
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      if (tab === 'philosophy') {
        const payload = {
          slug: phSlug.trim(),
          section_type: phType,
          title: phTitle.trim(),
          subtitle: phSubtitle.trim() || undefined,
          body_md: phBody.trim() || undefined,
          meta_json: phTime ? { time: phTime } : undefined,
          status,
          sort_order: sortOrder,
        };
        if (editingId) await adminApi.updatePhilosophy(editingId, payload);
        else await adminApi.createPhilosophy(payload);
      } else if (tab === 'teachers') {
        const payload = {
          display_name: teName.trim(),
          title: teTitle.trim(),
          credentials: teCred.trim() || undefined,
          bio: teBio.trim() || undefined,
          specialties: teSpec.split(',').map((s) => s.trim()).filter(Boolean),
          years_experience: teYears,
          photo_asset_id: tePhotoId,
          classrooms: teClassrooms.map((c) => ({
            classroom_id: c.classroom_id,
            is_lead: c.is_lead,
          })),
          status,
          sort_order: sortOrder,
        };
        if (editingId) await adminApi.updateTeacher(editingId, payload);
        else await adminApi.createTeacher(payload);
      } else {
        const payload = {
          zone: faZone,
          name: faName.trim(),
          area_label: faArea.trim() || undefined,
          description: faDesc.trim(),
          safety_badges: faBadges.split(',').map((s) => s.trim()).filter(Boolean),
          cover_asset_id: faCoverId,
          status,
          sort_order: sortOrder,
        };
        if (editingId) await adminApi.updateFacility(editingId, payload);
        else await adminApi.createFacility(payload);
      }
      toast.success(editingId ? '內容已更新' : '內容已新增');
      setDrawerOpen(false);
      void load();
    } catch (err) {
      toast.error('儲存失敗', err instanceof Error ? err.message : '請稍後再試');
    } finally {
      setSaving(false);
    }
  };

  const togglePublish = async (kind: TabKey, id: string, current: ContentStatus) => {
    const next: ContentStatus = current === 'published' ? 'archived' : 'published';
    try {
      if (kind === 'philosophy') await adminApi.updatePhilosophy(id, { status: next });
      else if (kind === 'teachers') await adminApi.updateTeacher(id, { status: next });
      else await adminApi.updateFacility(id, { status: next });
      toast.success(`已切換為「${t.contentStatus[next]}」`);
      void load();
    } catch (err) {
      toast.error('更新狀態失敗', err instanceof Error ? err.message : '請稍後再試');
    }
  };

  const shiftOrder = async (kind: TabKey, id: string, order: number, delta: number) => {
    try {
      const nextOrder = Math.max(0, order + delta);
      if (kind === 'philosophy') await adminApi.updatePhilosophy(id, { sort_order: nextOrder });
      else if (kind === 'teachers') await adminApi.updateTeacher(id, { sort_order: nextOrder });
      else await adminApi.updateFacility(id, { sort_order: nextOrder });
      void load();
    } catch (err) {
      toast.error('調整排序失敗', err instanceof Error ? err.message : '請稍後再試');
    }
  };

  const handleDelete = async (kind: TabKey, id: string) => {
    if (!window.confirm('確定要刪除此筆內容嗎？')) return;
    try {
      if (kind === 'philosophy') await adminApi.deletePhilosophy(id);
      else if (kind === 'teachers') await adminApi.deleteTeacher(id);
      else await adminApi.deleteFacility(id);
      toast.success('已刪除內容');
      void load();
    } catch (err) {
      toast.error('刪除失敗', err instanceof Error ? err.message : '請稍後再試');
    }
  };

  const classroomNameMap = new Map(classrooms.map((c) => [c.id, c.name]));

  return (
    <div className="stack-5">
      <div className="row-between">
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 700, color: 'var(--color-primary-dark)' }}>
            內容維護管理
          </h1>
          <p className="text-muted" style={{ fontSize: 13.5 }}>
            集中維護官網教學方針、師資介紹、環境與教具資源（含草稿／已下架）之上下架、排序與公開圖片
          </p>
        </div>
        <Button variant="primary" onClick={openCreate}>
          <Plus size={16} />
          新增{tab === 'philosophy' ? '方針區塊' : tab === 'teachers' ? '師資資料' : '環境資源'}
        </Button>
      </div>

      {offline ? <OfflineBanner onRetry={() => void load()} /> : null}

      <div className="tabs" role="tablist">
        {(
          [
            { id: 'philosophy', label: `教學方針 (${philosophy.length})` },
            { id: 'teachers', label: `師資介紹 (${teachers.length})` },
            { id: 'facilities', label: `環境與資源 (${facilities.length})` },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            className={`tab-btn${tab === item.id ? ' is-active' : ''}`}
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="chip-bar" role="group" aria-label="內容狀態篩選">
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
        <LoadingSkeleton rows={4} height={60} />
      ) : tab === 'philosophy' ? (
        philosophy.length === 0 ? (
          <EmptyState title="尚無符合條件的教學方針內容" action={<Button variant="soft" onClick={openCreate}>立即新增</Button>} />
        ) : (
          <Card style={{ padding: 0, overflow: 'hidden' }}>
            <div className="table-wrap" style={{ border: 'none' }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>排序</th>
                    <th>類別</th>
                    <th>標題</th>
                    <th>狀態</th>
                    <th>前台顯示</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {philosophy.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <div className="row" style={{ gap: 4 }}>
                          <span className="mono">{item.sort_order}</span>
                          <Button variant="ghost" size="sm" onClick={() => void shiftOrder('philosophy', item.id, item.sort_order, -1)} aria-label="上移"><ArrowUp size={13} /></Button>
                          <Button variant="ghost" size="sm" onClick={() => void shiftOrder('philosophy', item.id, item.sort_order, 1)} aria-label="下移"><ArrowDown size={13} /></Button>
                        </div>
                      </td>
                      <td><Badge tone="neutral">{item.section_type}</Badge></td>
                      <td style={{ fontWeight: 600 }}>{item.title}</td>
                      <td><Badge tone={item.status === 'published' ? 'success' : item.status === 'draft' ? 'warning' : 'neutral'}>{t.contentStatus[item.status]}</Badge></td>
                      <td><Switch checked={item.status === 'published'} label="" onChange={() => void togglePublish('philosophy', item.id, item.status)} /></td>
                      <td>
                        <div className="row">
                          <Button variant="soft" size="sm" onClick={() => openEditPhilosophy(item)}><Edit2 size={14} /> 編輯</Button>
                          <Button variant="danger" size="sm" onClick={() => void handleDelete('philosophy', item.id)} aria-label="刪除"><Trash2 size={14} /></Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )
      ) : tab === 'teachers' ? (
        teachers.length === 0 ? (
          <EmptyState title="尚無符合條件的師資資料" action={<Button variant="soft" onClick={openCreate}>立即新增</Button>} />
        ) : (
          <Card style={{ padding: 0, overflow: 'hidden' }}>
            <div className="table-wrap" style={{ border: 'none' }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>排序</th>
                    <th>姓名 / 職稱</th>
                    <th>負責班級</th>
                    <th>狀態</th>
                    <th>前台顯示</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {teachers.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <div className="row" style={{ gap: 4 }}>
                          <span className="mono">{item.sort_order}</span>
                          <Button variant="ghost" size="sm" onClick={() => void shiftOrder('teachers', item.id, item.sort_order, -1)} aria-label="上移"><ArrowUp size={13} /></Button>
                          <Button variant="ghost" size="sm" onClick={() => void shiftOrder('teachers', item.id, item.sort_order, 1)} aria-label="下移"><ArrowDown size={13} /></Button>
                        </div>
                      </td>
                      <td><strong>{item.display_name}</strong> · <span className="text-muted">{item.title}</span></td>
                      <td>
                        {item.classrooms && item.classrooms.length > 0
                          ? item.classrooms
                              .map((c) => {
                                const name =
                                  c.name ||
                                  c.classroom_name ||
                                  classroomNameMap.get(c.classroom_id ?? c.id ?? '') ||
                                  c.classroom_id ||
                                  c.id;
                                return `${name}${c.is_lead ? '（主導師）' : ''}`;
                              })
                              .join('、')
                          : '—'}
                      </td>
                      <td><Badge tone={item.status === 'published' ? 'success' : item.status === 'draft' ? 'warning' : 'neutral'}>{t.contentStatus[item.status]}</Badge></td>
                      <td><Switch checked={item.status === 'published'} label="" onChange={() => void togglePublish('teachers', item.id, item.status)} /></td>
                      <td>
                        <div className="row">
                          <Button variant="soft" size="sm" onClick={() => openEditTeacher(item)}><Edit2 size={14} /> 編輯</Button>
                          <Button variant="danger" size="sm" onClick={() => void handleDelete('teachers', item.id)} aria-label="刪除"><Trash2 size={14} /></Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )
      ) : facilities.length === 0 ? (
        <EmptyState title="尚無符合條件的環境資源資料" action={<Button variant="soft" onClick={openCreate}>立即新增</Button>} />
      ) : (
        <Card style={{ padding: 0, overflow: 'hidden' }}>
          <div className="table-wrap" style={{ border: 'none' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>排序</th>
                  <th>分區</th>
                  <th>名稱</th>
                  <th>狀態</th>
                  <th>前台顯示</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {facilities.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <div className="row" style={{ gap: 4 }}>
                        <span className="mono">{item.sort_order}</span>
                        <Button variant="ghost" size="sm" onClick={() => void shiftOrder('facilities', item.id, item.sort_order, -1)} aria-label="上移"><ArrowUp size={13} /></Button>
                        <Button variant="ghost" size="sm" onClick={() => void shiftOrder('facilities', item.id, item.sort_order, 1)} aria-label="下移"><ArrowDown size={13} /></Button>
                      </div>
                    </td>
                    <td><Badge tone="primary">{t.facilityZones[item.zone]}</Badge></td>
                    <td style={{ fontWeight: 600 }}>{item.name}</td>
                    <td><Badge tone={item.status === 'published' ? 'success' : item.status === 'draft' ? 'warning' : 'neutral'}>{t.contentStatus[item.status]}</Badge></td>
                    <td><Switch checked={item.status === 'published'} label="" onChange={() => void togglePublish('facilities', item.id, item.status)} /></td>
                    <td>
                      <div className="row">
                        <Button variant="soft" size="sm" onClick={() => openEditFacility(item)}><Edit2 size={14} /> 編輯</Button>
                        <Button variant="danger" size="sm" onClick={() => void handleDelete('facilities', item.id)} aria-label="刪除"><Trash2 size={14} /></Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Drawer
        open={drawerOpen}
        title={`${editingId ? '編輯' : '新增'}${tab === 'philosophy' ? '教學方針' : tab === 'teachers' ? '師資資料' : '環境資源'}`}
        onClose={() => setDrawerOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDrawerOpen(false)}>取消</Button>
            <Button variant="primary" disabled={saving} onClick={() => void handleSave()}>
              {saving ? '儲存中…' : '儲存變更'}
            </Button>
          </>
        }
      >
        <div className="stack-4">
          {tab === 'philosophy' ? (
            <>
              <FieldWrapper id="ph-slug" label="識別碼 Slug" required>
                <TextInput id="ph-slug" value={phSlug} onChange={(e) => setPhSlug(e.target.value)} placeholder="例：vision-respect" />
              </FieldWrapper>
              <FieldWrapper id="ph-type" label="區塊類別">
                <SelectInput id="ph-type" value={phType} onChange={(e) => setPhType(e.target.value)}>
                  <option value="vision">vision（教育願景）</option>
                  <option value="domain">domain（五大領域）</option>
                  <option value="theme">theme（特色主題）</option>
                  <option value="schedule_item">schedule_item（每日作息）</option>
                </SelectInput>
              </FieldWrapper>
              <FieldWrapper id="ph-title" label="標題" required>
                <TextInput id="ph-title" value={phTitle} onChange={(e) => setPhTitle(e.target.value)} />
              </FieldWrapper>
              <FieldWrapper id="ph-sub" label="副標題">
                <TextInput id="ph-sub" value={phSubtitle} onChange={(e) => setPhSubtitle(e.target.value)} />
              </FieldWrapper>
              <FieldWrapper id="ph-time" label="作息時間（選填）">
                <TextInput id="ph-time" value={phTime} onChange={(e) => setPhTime(e.target.value)} placeholder="08:00" />
              </FieldWrapper>
              <FieldWrapper id="ph-body" label="內文說明">
                <TextArea id="ph-body" value={phBody} onChange={(e) => setPhBody(e.target.value)} />
              </FieldWrapper>
            </>
          ) : tab === 'teachers' ? (
            <>
              <FieldWrapper id="te-name" label="教師姓名" required>
                <TextInput id="te-name" value={teName} onChange={(e) => setTeName(e.target.value)} />
              </FieldWrapper>
              <div className="grid-2" style={{ gap: 12 }}>
                <FieldWrapper id="te-title" label="職稱" required>
                  <TextInput id="te-title" value={teTitle} onChange={(e) => setTeTitle(e.target.value)} />
                </FieldWrapper>
                <FieldWrapper id="te-years" label="教學年資">
                  <TextInput id="te-years" type="number" min={0} value={teYears} onChange={(e) => setTeYears(Number(e.target.value) || 0)} />
                </FieldWrapper>
              </div>
              <div className="stack-2">
                <span className="field__label">負責班級指派（N:M · classroom_teachers）</span>
                {classrooms.length === 0 ? (
                  <p className="text-muted" style={{ fontSize: 12.5 }}>目前尚無班級清單。</p>
                ) : (
                  <div className="stack-2">
                    {classrooms.map((cls) => {
                      const assigned = teClassrooms.find((c) => c.classroom_id === cls.id);
                      return (
                        <div key={cls.id} className="row-between" style={{ padding: '6px 10px', borderRadius: 10, background: 'var(--color-bg)', border: '1px solid var(--color-border)' }}>
                          <label className="checkbox-row">
                            <input
                              type="checkbox"
                              checked={Boolean(assigned)}
                              onChange={() => toggleTeacherClassroom(cls.id)}
                            />
                            <span>{cls.name}（{cls.age_group}）</span>
                          </label>
                          {assigned ? (
                            <label className="checkbox-row">
                              <input
                                type="checkbox"
                                checked={assigned.is_lead}
                                onChange={() => toggleTeacherClassroomLead(cls.id)}
                              />
                              <span style={{ fontSize: 12 }}>主導師</span>
                            </label>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
              <FieldWrapper id="te-cred" label="學歷與證照">
                <TextArea id="te-cred" value={teCred} onChange={(e) => setTeCred(e.target.value)} />
              </FieldWrapper>
              <FieldWrapper id="te-spec" label="專長標籤（以逗號分隔）">
                <TextInput id="te-spec" value={teSpec} onChange={(e) => setTeSpec(e.target.value)} placeholder="自然探索, 蒙特梭利, 繪本共讀" />
              </FieldWrapper>
              <FieldWrapper id="te-bio" label="自我介紹與教學理念">
                <TextArea id="te-bio" value={teBio} onChange={(e) => setTeBio(e.target.value)} />
              </FieldWrapper>
              <FileUploader
                visibility="public"
                accept="image/jpeg,image/png,image/webp"
                label="上傳教師形象照（公開素材）"
                onUploaded={(asset) => setTePhotoId(asset.id)}
              />
            </>
          ) : (
            <>
              <FieldWrapper id="fa-zone" label="空間分區">
                <SelectInput id="fa-zone" value={faZone} onChange={(e) => setFaZone(e.target.value as FacilityZone)}>
                  {(['classroom', 'outdoor', 'library', 'montessori', 'garden', 'safety'] as const).map((z) => (
                    <option key={z} value={z}>{t.facilityZones[z]}</option>
                  ))}
                </SelectInput>
              </FieldWrapper>
              <FieldWrapper id="fa-name" label="空間／資源名稱" required>
                <TextInput id="fa-name" value={faName} onChange={(e) => setFaName(e.target.value)} />
              </FieldWrapper>
              <FieldWrapper id="fa-area" label="坪數或規模標註">
                <TextInput id="fa-area" value={faArea} onChange={(e) => setFaArea(e.target.value)} placeholder="例：戶外 120 坪" />
              </FieldWrapper>
              <FieldWrapper id="fa-badges" label="安全檢驗徽章（逗號分隔）">
                <TextInput id="fa-badges" value={faBadges} onChange={(e) => setFaBadges(e.target.value)} placeholder="CNS 12642, 每季安全稽核" />
              </FieldWrapper>
              <FieldWrapper id="fa-desc" label="空間介紹" required>
                <TextArea id="fa-desc" value={faDesc} onChange={(e) => setFaDesc(e.target.value)} />
              </FieldWrapper>
              <FileUploader
                visibility="public"
                accept="image/jpeg,image/png,image/webp"
                label="上傳空間封面照（公開素材）"
                onUploaded={(asset) => setFaCoverId(asset.id)}
              />
            </>
          )}

          <div className="grid-2" style={{ gap: 12 }}>
            <FieldWrapper id="content-status" label="發布狀態">
              <SelectInput id="content-status" value={status} onChange={(e) => setStatus(e.target.value as ContentStatus)}>
                <option value="draft">草稿 (draft)</option>
                <option value="published">已發布 (published)</option>
                <option value="archived">已下架 (archived)</option>
              </SelectInput>
            </FieldWrapper>
            <FieldWrapper id="content-order" label="排序權重">
              <TextInput id="content-order" type="number" min={0} value={sortOrder} onChange={(e) => setSortOrder(Number(e.target.value) || 0)} />
            </FieldWrapper>
          </div>
        </div>
      </Drawer>
    </div>
  );
}
