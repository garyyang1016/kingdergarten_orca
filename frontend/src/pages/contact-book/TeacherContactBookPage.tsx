import { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Save, Search, Send, X } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  FieldWrapper,
  FileUploader,
  LoadingSkeleton,
  OfflineBanner,
  SelectInput,
  TextArea,
  TextInput,
  useToast,
} from '../../components';
import { contactBookApi, isAbortError } from '../../api';
import { ApiError } from '../../types/api';
import type { ContactBookEntry, MediaAsset, StudentSummary } from '../../types/entities';
import { addDays, formatDateWithWeekday, getTodayISO, parseISODate, toISODate } from '../../utils/date';
import { mergeDefined } from '../../utils/format';
import { ChatThreadPanel } from './ChatThreadPanel';

const MOOD_PRESETS = ['開心活躍', '專注探索', '食慾佳', '略顯疲倦', '需要安撫'];
const MEAL_PRESETS = ['全吃完', '半碗', '少量', '拒食'];

export function TeacherContactBookPage() {
  const toast = useToast();
  const [students, setStudents] = useState<StudentSummary[]>([]);
  const [search, setSearch] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [entryDate, setEntryDate] = useState(getTodayISO());
  const [loadingStudents, setLoadingStudents] = useState(true);
  const [loadingEntry, setLoadingEntry] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [mobileTab, setMobileTab] = useState<'editor' | 'chat'>('editor');

  // Editor form state
  const [currentEntry, setCurrentEntry] = useState<ContactBookEntry | null>(null);
  const [breakfast, setBreakfast] = useState('全吃完');
  const [lunch, setLunch] = useState('全吃完');
  const [snack, setSnack] = useState('全吃完');
  const [mealsNote, setMealsNote] = useState('');
  const [waterMl, setWaterMl] = useState<number>(600);
  const [napStart, setNapStart] = useState('12:50');
  const [napEnd, setNapEnd] = useState('14:20');
  const [napQuality, setNapQuality] = useState('安穩熟睡');
  const [tempMorning, setTempMorning] = useState('36.5');
  const [tempNoon, setTempNoon] = useState('36.6');
  const [tempDismiss, setTempDismiss] = useState('');
  const [bowelNote, setBowelNote] = useState('正常 1 次');
  const [moodTags, setMoodTags] = useState<string[]>(['開心活躍']);
  const [healthNote, setHealthNote] = useState('');
  const [pickupInfo, setPickupInfo] = useState('');
  const [teacherNote, setTeacherNote] = useState('');
  const [uploadedAssets, setUploadedAssets] = useState<MediaAsset[]>([]);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);

  const loadStudents = useCallback(async (signal?: AbortSignal) => {
    setLoadingStudents(true);
    setError(null);
    try {
      const list = await contactBookApi.listStudents(signal);
      if (!signal?.aborted) {
        setStudents(list);
        setSelectedStudentId((prev) => prev || list[0]?.id || '');
      }
    } catch (err) {
      if (!isAbortError(err) && !signal?.aborted) setError(err);
    } finally {
      if (!signal?.aborted) setLoadingStudents(false);
    }
  }, []);

  const populateForm = (entry: ContactBookEntry | null) => {
    setCurrentEntry(entry);
    if (!entry) {
      setBreakfast('全吃完');
      setLunch('全吃完');
      setSnack('全吃完');
      setMealsNote('');
      setWaterMl(600);
      setNapStart('12:50');
      setNapEnd('14:20');
      setNapQuality('安穩熟睡');
      setTempMorning('36.5');
      setTempNoon('36.6');
      setTempDismiss('');
      setBowelNote('正常 1 次');
      setMoodTags(['開心活躍']);
      setHealthNote('');
      setPickupInfo('');
      setTeacherNote('');
      setUploadedAssets([]);
      return;
    }
    setBreakfast(entry.meals_json?.breakfast || '');
    setLunch(entry.meals_json?.lunch || '');
    setSnack(entry.meals_json?.snack || '');
    setMealsNote(entry.meals_json?.note || '');
    setWaterMl(entry.water_ml ?? 0);
    setNapStart(entry.nap_start || '');
    setNapEnd(entry.nap_end || '');
    setNapQuality(entry.nap_quality || '');
    setTempMorning(entry.temperatures_json?.[0]?.c ? String(entry.temperatures_json[0].c) : '');
    setTempNoon(entry.temperatures_json?.[1]?.c ? String(entry.temperatures_json[1].c) : '');
    setTempDismiss(entry.temperatures_json?.[2]?.c ? String(entry.temperatures_json[2].c) : '');
    setBowelNote(entry.bowel_note || '');
    setMoodTags(entry.mood_tags ?? []);
    setHealthNote(entry.health_note || '');
    setPickupInfo(entry.pickup_info || '');
    setTeacherNote(entry.teacher_note || '');
    setUploadedAssets(
      (entry.attachments ?? []).map((a) => ({
        id: a.media_asset_id,
        visibility: 'private',
        original_name: a.original_name || a.caption || '附件',
        mime_type: a.mime_type || 'image/jpeg',
        size_bytes: 0,
      })),
    );
  };

  useEffect(() => {
    const controller = new AbortController();
    void loadStudents(controller.signal);
    return () => controller.abort();
  }, [loadStudents]);

  useEffect(() => {
    if (!selectedStudentId) return;
    const controller = new AbortController();
    setLoadingEntry(true);
    contactBookApi
      .getEntry(selectedStudentId, entryDate, controller.signal)
      .then((entry) => {
        if (!controller.signal.aborted) populateForm(entry);
      })
      .catch((err) => {
        if (!isAbortError(err) && !controller.signal.aborted) {
          populateForm(null);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingEntry(false);
      });
    return () => controller.abort();
  }, [selectedStudentId, entryDate]);

  const buildPayload = () => {
    const temps = [];
    if (tempMorning && !Number.isNaN(Number(tempMorning))) temps.push({ at: '08:15', c: Number(tempMorning) });
    if (tempNoon && !Number.isNaN(Number(tempNoon))) temps.push({ at: '12:30', c: Number(tempNoon) });
    if (tempDismiss && !Number.isNaN(Number(tempDismiss))) temps.push({ at: '16:00', c: Number(tempDismiss) });

    return {
      student_id: selectedStudentId,
      entry_date: entryDate,
      meals_json: { breakfast, lunch, snack, note: mealsNote || undefined },
      water_ml: waterMl,
      nap_start: napStart || undefined,
      nap_end: napEnd || undefined,
      nap_quality: napQuality || undefined,
      temperatures_json: temps,
      bowel_note: bowelNote || undefined,
      mood_tags: moodTags,
      health_note: healthNote || undefined,
      pickup_info: pickupInfo || undefined,
      teacher_note: teacherNote || undefined,
      attachment_asset_ids: uploadedAssets.map((a) => a.id),
    };
  };

  const handleSaveDraft = async (): Promise<ContactBookEntry | null> => {
    if (!selectedStudentId) return null;
    setSaving(true);
    try {
      const saved = await contactBookApi.upsertEntry(buildPayload());
      let merged: ContactBookEntry = saved;
      setCurrentEntry((prev) => {
        merged = prev ? mergeDefined(prev, saved) : saved;
        return merged;
      });
      toast.success('聯絡簿草稿已儲存');
      return merged;
    } catch (err) {
      toast.error('儲存失敗', err instanceof Error ? err.message : '請稍後再試');
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handlePublish = async () => {
    setPublishing(true);
    try {
      const saved = await handleSaveDraft();
      if (!saved?.id) return;
      const published = await contactBookApi.publishEntry(saved.id);
      setCurrentEntry((prev) => (prev ? mergeDefined(prev, published) : mergeDefined(saved, published)));
      // Re-fetch authoritative entry so server-computed fields stay in sync
      try {
        const refreshed = await contactBookApi.getEntry(selectedStudentId, entryDate);
        if (refreshed) populateForm(refreshed);
      } catch {
        // Keep merged state if re-fetch fails transiently
      }
      toast.success('已發布並推播通知！', '家長將立即收到 WebSocket 即時更新。');
    } catch (err) {
      toast.error('發布失敗', err instanceof Error ? err.message : '請稍後再試');
    } finally {
      setPublishing(false);
    }
  };

  const toggleMood = (tag: string) => {
    setMoodTags((prev) => (prev.includes(tag) ? prev.filter((x) => x !== tag) : [...prev, tag]));
  };

  const filteredStudents = students.filter((s) =>
    !search.trim() ? true : s.full_name.includes(search.trim()) || (s.nickname || '').includes(search.trim()),
  );
  const activeStudent = students.find((s) => s.id === selectedStudentId) ?? null;
  const isOffline = error instanceof ApiError && error.isOffline;

  return (
    <div className="stack-4">
      {isOffline ? <OfflineBanner onRetry={() => void loadStudents()} /> : null}

      <div className="row-between">
        <div>
          <h1 style={{ fontSize: 20, fontWeight: 700, color: 'var(--color-primary-dark)' }}>
            老師聯絡簿工作台
          </h1>
          <p className="text-muted" style={{ fontSize: 12.5 }}>
            管理所屬班級每日作息、私密照片上傳與家長即時對話
          </p>
        </div>

        <div className="row">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setEntryDate(toISODate(addDays(parseISODate(entryDate), -1)))}
          >
            <ChevronLeft size={16} />
          </Button>
          <strong style={{ fontSize: 14, minWidth: 140, textAlign: 'center' }}>
            {formatDateWithWeekday(entryDate)}
          </strong>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setEntryDate(toISODate(addDays(parseISODate(entryDate), 1)))}
          >
            <ChevronRight size={16} />
          </Button>
        </div>
      </div>

      {loadingStudents ? (
        <LoadingSkeleton rows={4} height={72} />
      ) : error && !isOffline && students.length === 0 ? (
        <ErrorState error={error} onRetry={() => void loadStudents()} />
      ) : students.length === 0 ? (
        <EmptyState
          title={isOffline ? '待連線後顯示班級幼生名單' : '尚未指派班級或幼生'}
          description="請確認園長已於後台完成 classroom_teachers 與幼生班級配置。"
        />
      ) : (
        <div className="cb-teacher-grid">
          {/* Roster sidebar */}
          <Card className="stack-3" style={{ padding: 14 }}>
            <div className="input-with-icon">
              <span className="input-with-icon__icon">
                <Search size={15} />
              </span>
              <TextInput
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="搜尋幼生姓名…"
                aria-label="搜尋幼生"
              />
            </div>

            <div className="stack-2" style={{ maxHeight: 540, overflowY: 'auto' }}>
              {filteredStudents.map((st) => (
                <button
                  key={st.id}
                  type="button"
                  className={`student-list-item${st.id === selectedStudentId ? ' is-selected' : ''}`}
                  onClick={() => setSelectedStudentId(st.id)}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: 14 }}>{st.full_name}</div>
                    <div className="text-muted" style={{ fontSize: 11.5 }}>{st.classroom_name}</div>
                  </div>
                  <Badge
                    tone={
                      st.today_acked
                        ? 'primary'
                        : st.today_entry_status === 'published'
                          ? 'success'
                          : st.today_entry_status === 'draft'
                            ? 'warning'
                            : 'neutral'
                    }
                  >
                    {st.today_acked
                      ? '已簽名'
                      : st.today_entry_status === 'published'
                        ? '已發布'
                        : st.today_entry_status === 'draft'
                          ? '草稿'
                          : '待填寫'}
                  </Badge>
                </button>
              ))}
            </div>
          </Card>

          {/* Mobile switcher between editor and chat */}
          <div className="cb-mobile-tabs" style={{ gridColumn: '1 / -1' }}>
            <Button
              variant={mobileTab === 'editor' ? 'primary' : 'secondary'}
              onClick={() => setMobileTab('editor')}
            >
              作息編輯
            </Button>
            <Button
              variant={mobileTab === 'chat' ? 'primary' : 'secondary'}
              onClick={() => setMobileTab('chat')}
            >
              家長對話
            </Button>
          </div>

          {/* Entry editor */}
          <Card paddedLg className={`stack-4${mobileTab === 'chat' ? ' cb-hide-mobile' : ''}`}>
            <div className="row-between">
              <div>
                <h2 style={{ fontSize: 18, fontWeight: 700 }}>
                  {activeStudent?.full_name} · 每日作息編輯
                </h2>
                {activeStudent?.allergies ? (
                  <div className="text-danger" style={{ fontSize: 12, fontWeight: 600 }}>
                    過敏原提醒：{activeStudent.allergies}
                  </div>
                ) : null}
              </div>
              <Badge tone={currentEntry?.status === 'published' ? 'success' : 'warning'}>
                {currentEntry?.status === 'published' ? '已發布' : '草稿編輯中'}
              </Badge>
            </div>

            {loadingEntry ? (
              <LoadingSkeleton rows={4} height={60} />
            ) : (
              <>
                <div className="grid-3" style={{ gap: 12 }}>
                  <FieldWrapper id="meal-b" label="早餐">
                    <SelectInput id="meal-b" value={breakfast} onChange={(e) => setBreakfast(e.target.value)}>
                      {MEAL_PRESETS.map((p) => <option key={p} value={p}>{p}</option>)}
                    </SelectInput>
                  </FieldWrapper>
                  <FieldWrapper id="meal-l" label="午餐">
                    <SelectInput id="meal-l" value={lunch} onChange={(e) => setLunch(e.target.value)}>
                      {MEAL_PRESETS.map((p) => <option key={p} value={p}>{p}</option>)}
                    </SelectInput>
                  </FieldWrapper>
                  <FieldWrapper id="meal-s" label="點心">
                    <SelectInput id="meal-s" value={snack} onChange={(e) => setSnack(e.target.value)}>
                      {MEAL_PRESETS.map((p) => <option key={p} value={p}>{p}</option>)}
                    </SelectInput>
                  </FieldWrapper>
                </div>

                <div className="grid-2" style={{ gap: 12 }}>
                  <FieldWrapper id="meal-note" label="餐點備註">
                    <TextInput
                      id="meal-note"
                      value={mealsNote}
                      onChange={(e) => setMealsNote(e.target.value)}
                      placeholder="例：南瓜燉飯 1 碗、紅豆湯圓"
                    />
                  </FieldWrapper>
                  <FieldWrapper id="water-ml" label="飲水量 (ml)">
                    <TextInput
                      id="water-ml"
                      type="number"
                      min={0}
                      max={3000}
                      value={waterMl}
                      onChange={(e) => setWaterMl(Number(e.target.value) || 0)}
                    />
                  </FieldWrapper>
                </div>

                <div className="grid-4" style={{ gap: 12 }}>
                  <FieldWrapper id="nap-s" label="入睡時間">
                    <TextInput id="nap-s" type="time" value={napStart} onChange={(e) => setNapStart(e.target.value)} />
                  </FieldWrapper>
                  <FieldWrapper id="nap-e" label="起床時間">
                    <TextInput id="nap-e" type="time" value={napEnd} onChange={(e) => setNapEnd(e.target.value)} />
                  </FieldWrapper>
                  <FieldWrapper id="nap-q" label="睡眠品質">
                    <TextInput id="nap-q" value={napQuality} onChange={(e) => setNapQuality(e.target.value)} />
                  </FieldWrapper>
                  <FieldWrapper id="bowel" label="排便狀況">
                    <TextInput id="bowel" value={bowelNote} onChange={(e) => setBowelNote(e.target.value)} />
                  </FieldWrapper>
                </div>

                <div className="grid-3" style={{ gap: 12 }}>
                  <FieldWrapper id="t-m" label="入園額溫 (°C)">
                    <TextInput id="t-m" type="number" step="0.1" value={tempMorning} onChange={(e) => setTempMorning(e.target.value)} />
                  </FieldWrapper>
                  <FieldWrapper id="t-n" label="午間體溫 (°C)">
                    <TextInput id="t-n" type="number" step="0.1" value={tempNoon} onChange={(e) => setTempNoon(e.target.value)} />
                  </FieldWrapper>
                  <FieldWrapper id="t-d" label="放學體溫 (°C)">
                    <TextInput id="t-d" type="number" step="0.1" value={tempDismiss} onChange={(e) => setTempDismiss(e.target.value)} />
                  </FieldWrapper>
                </div>

                <div className="stack-2">
                  <span className="field__label">情緒與狀態標籤</span>
                  <div className="chip-bar">
                    {MOOD_PRESETS.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        className={`chip${moodTags.includes(tag) ? ' is-active' : ''}`}
                        onClick={() => toggleMood(tag)}
                      >
                        {tag}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid-2" style={{ gap: 12 }}>
                  <FieldWrapper id="health-note" label="健康狀況備註">
                    <TextInput id="health-note" value={healthNote} onChange={(e) => setHealthNote(e.target.value)} placeholder="例：無咳嗽流鼻水" />
                  </FieldWrapper>
                  <FieldWrapper id="pickup-info" label="接送人與時間">
                    <TextInput id="pickup-info" value={pickupInfo} onChange={(e) => setPickupInfo(e.target.value)} placeholder="例：爸爸 17:15" />
                  </FieldWrapper>
                </div>

                <FieldWrapper id="teacher-note" label="老師今日叮嚀">
                  <TextArea
                    id="teacher-note"
                    value={teacherNote}
                    onChange={(e) => setTeacherNote(e.target.value)}
                    placeholder="分享孩子今天的亮點與需協助準備事項…"
                  />
                </FieldWrapper>

                <div className="stack-2">
                  <span className="field__label">私密照片與附件上傳（單日最多 9 張）</span>
                  <FileUploader
                    visibility="private"
                    currentCount={uploadedAssets.length}
                    maxFiles={9}
                    onUploaded={(asset) => setUploadedAssets((prev) => [...prev, asset])}
                  />
                  {uploadedAssets.length > 0 ? (
                    <div className="row-wrap">
                      {uploadedAssets.map((a) => (
                        <span key={a.id} className="badge badge--primary" style={{ gap: 6 }}>
                          {a.original_name}
                          <button
                            type="button"
                            aria-label={`移除 ${a.original_name}`}
                            onClick={() => setUploadedAssets((prev) => prev.filter((x) => x.id !== a.id))}
                          >
                            <X size={13} />
                          </button>
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>

                <div className="row-wrap" style={{ justifyContent: 'flex-end', paddingTop: 8, borderTop: '1px solid var(--color-border)' }}>
                  <Button variant="secondary" disabled={saving || publishing} onClick={() => void handleSaveDraft()}>
                    <Save size={16} />
                    {saving ? '儲存中…' : '儲存草稿'}
                  </Button>
                  <Button variant="accent" disabled={saving || publishing} onClick={() => void handlePublish()}>
                    <Send size={16} />
                    {publishing ? '發布中…' : '發布並推播通知'}
                  </Button>
                </div>
              </>
            )}
          </Card>

          {/* Chat panel */}
          {activeStudent ? (
            <div className={mobileTab === 'editor' ? 'cb-hide-mobile' : ''}>
              <ChatThreadPanel
                studentId={activeStudent.id}
                title={`${activeStudent.full_name} 家庭對話`}
                subtitle={activeStudent.classroom_name}
              />
            </div>
          ) : null}
          <style>{`@media (max-width: 1023px) { .cb-hide-mobile { display: none !important; } }`}</style>
        </div>
      )}
    </div>
  );
}
