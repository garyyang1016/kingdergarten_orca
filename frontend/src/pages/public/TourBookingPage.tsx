import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Calendar, CheckCircle2, Copy, Search, XCircle } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  FieldWrapper,
  LoadingSkeleton,
  OfflineBanner,
  TextArea,
  TextInput,
  useToast,
} from '../../components';
import { isAbortError, toursApi } from '../../api';
import { ApiError } from '../../types/api';
import type { TourBooking, TourSlot } from '../../types/entities';
import { formatDateWithWeekday, formatTimeShort } from '../../utils/date';
import { getRemainingSeats, mergeDefined } from '../../utils/format';
import { isValidEmail, isValidPhoneLast4, isValidTaiwanPhone } from '../../utils/validation';
import { useI18n } from '../../i18n';

export function TourBookingPage() {
  const { t } = useI18n();
  const toast = useToast();
  const [searchParams] = useSearchParams();
  const preselectSlot = searchParams.get('slot') || '';

  const [slots, setSlots] = useState<TourSlot[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(true);
  const [slotsError, setSlotsError] = useState<unknown>(null);
  const [selectedSlotId, setSelectedSlotId] = useState(preselectSlot);

  // Booking form state
  const [parentName, setParentName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [childName, setChildName] = useState('');
  const [childBirthDate, setChildBirthDate] = useState('');
  const [adults, setAdults] = useState(2);
  const [kids, setKids] = useState(1);
  const [expectedEnrollment, setExpectedEnrollment] = useState('');
  const [note, setNote] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [confirmedBooking, setConfirmedBooking] = useState<TourBooking | null>(null);

  // Lookup & cancel state
  const [lookupCode, setLookupCode] = useState('');
  const [lookupLast4, setLookupLast4] = useState('');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupResult, setLookupResult] = useState<TourBooking | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const loadSlots = useCallback(async (signal?: AbortSignal) => {
    setLoadingSlots(true);
    setSlotsError(null);
    try {
      const data = await toursApi.listSlots(undefined, signal);
      if (!signal?.aborted) {
        setSlots(data);
        if (preselectSlot && data.some((s) => s.id === preselectSlot)) {
          setSelectedSlotId(preselectSlot);
        } else if (!selectedSlotId) {
          const firstAvailable = data.find(
            (s) => s.is_open && getRemainingSeats(s.capacity, s.booked_count, s.remaining) > 0,
          );
          if (firstAvailable) setSelectedSlotId(firstAvailable.id);
        }
      }
    } catch (err) {
      if (!isAbortError(err) && !signal?.aborted) setSlotsError(err);
    } finally {
      if (!signal?.aborted) setLoadingSlots(false);
    }
  }, [preselectSlot, selectedSlotId]);

  useEffect(() => {
    const controller = new AbortController();
    void loadSlots(controller.signal);
    return () => controller.abort();
  }, [loadSlots]);

  const selectedSlot = slots.find((s) => s.id === selectedSlotId) ?? null;

  const validateForm = (): boolean => {
    const errs: Record<string, string> = {};
    if (!selectedSlotId) errs.slot = '請先選擇一個參觀場次';
    if (!parentName.trim()) errs.parentName = '請填寫家長姓名';
    if (!isValidTaiwanPhone(phone)) errs.phone = '請輸入有效的聯絡手機號碼';
    if (!isValidEmail(email)) errs.email = '請輸入有效的電子郵件格式';
    if (!childName.trim()) errs.childName = '請填寫幼兒姓名或小名';
    if (!childBirthDate) errs.childBirthDate = '請選擇幼兒出生日期';
    if (!agreed) errs.agreed = '請勾選同意個人資料使用說明';
    setFormErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!validateForm()) return;
    setSubmitting(true);
    try {
      const booking = await toursApi.createBooking({
        slot_id: selectedSlotId,
        parent_name: parentName.trim(),
        phone: phone.trim(),
        email: email.trim(),
        child_name: childName.trim(),
        child_birth_date: childBirthDate,
        attendee_adults: adults,
        attendee_kids: kids,
        expected_enrollment: expectedEnrollment.trim() || undefined,
        note: note.trim() || undefined,
      });
      setConfirmedBooking(booking);
      toast.success('參觀預約已送出', `您的專屬查詢碼：${booking.booking_code}`);
      void loadSlots();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'SLOT_FULL') {
        toast.error('此場次已額滿（SLOT_FULL）', '請改選其他開放場次。');
        void loadSlots();
      } else {
        toast.error('預約送出失敗', err instanceof Error ? err.message : '請稍後再試');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleLookup = async (e: FormEvent) => {
    e.preventDefault();
    setLookupError(null);
    setLookupResult(null);
    if (!lookupCode.trim()) {
      setLookupError('請輸入預約查詢碼');
      return;
    }
    if (!isValidPhoneLast4(lookupLast4)) {
      setLookupError('請輸入聯絡手機末 4 碼數字');
      return;
    }
    setLookupLoading(true);
    try {
      const res = await toursApi.lookupBooking(lookupCode, lookupLast4);
      setLookupResult(res);
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : '查無符合的預約資料');
    } finally {
      setLookupLoading(false);
    }
  };

  const handleCancelBooking = async () => {
    if (!lookupResult) return;
    setCancelling(true);
    try {
      const updated = await toursApi.cancelBooking(lookupResult.booking_code, lookupLast4);
      setLookupResult((prev) => (prev ? mergeDefined(prev, updated) : updated));
      toast.success('預約已取消', '名額已釋放，如需再次參觀歡迎重新預約。');
      void loadSlots();
    } catch (err) {
      toast.error('取消失敗', err instanceof Error ? err.message : '無法取消此預約');
    } finally {
      setCancelling(false);
    }
  };

  const copyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      toast.success('已複製查詢碼', code);
    } catch {
      toast.info('請手動複製查詢碼', code);
    }
  };

  const isOffline = slotsError instanceof ApiError && slotsError.isOffline;

  return (
    <div>
      <section className="page-hero">
        <div className="container">
          <Badge tone="accent">入園導覽 · Tour Booking</Badge>
          <h1 className="page-hero__title">預約入園參觀</h1>
          <p className="page-hero__lead">
            固定於週三、週五、週六開放導覽（每場上限 8 組家庭）；送出後可憑「預約查詢碼＋手機末 4 碼」隨時查詢或取消。
          </p>
        </div>
      </section>

      <div className="container section stack-6">
        {isOffline ? <OfflineBanner onRetry={() => void loadSlots()} /> : null}

        {confirmedBooking ? (
          <Card paddedLg className="stack-4" style={{ borderColor: 'var(--color-success)' }}>
            <div className="row">
              <CheckCircle2 size={28} color="var(--color-success)" />
              <div>
                <h2 style={{ fontSize: 20, fontWeight: 700, color: 'var(--color-success)' }}>
                  預約申請已送出！
                </h2>
                <p className="text-muted" style={{ fontSize: 13 }}>
                  我們已收到您的申請，並將透過 Email 寄出確認通知（開發期採 Mock Log）。
                </p>
              </div>
            </div>
            <Card warm className="row-between">
              <div>
                <div className="text-muted" style={{ fontSize: 12 }}>您的專屬預約查詢碼</div>
                <div className="mono" style={{ fontSize: 26, fontWeight: 700, color: 'var(--color-primary-dark)' }}>
                  {confirmedBooking.booking_code}
                </div>
              </div>
              <Button variant="secondary" onClick={() => void copyCode(confirmedBooking.booking_code)}>
                <Copy size={16} /> 複製查詢碼
              </Button>
            </Card>
            <div className="text-muted" style={{ fontSize: 13.5 }}>
              狀態：<Badge tone="warning">{t.tourStatus[confirmedBooking.status]}</Badge>
              {' · '}如需取消或修改，請於下方憑「查詢碼＋手機末 4 碼」操作。
            </div>
            <div>
              <Button variant="soft" onClick={() => setConfirmedBooking(null)}>
                新增另一筆預約
              </Button>
            </div>
          </Card>
        ) : (
          <div className="split-panel">
            {/* Step 1: Slots */}
            <div className="stack-4">
              <h2 className="section__title">1. 選擇參觀日期與場次</h2>
              {loadingSlots ? (
                <LoadingSkeleton rows={4} height={78} />
              ) : slotsError && !isOffline ? (
                <ErrorState error={slotsError} onRetry={() => void loadSlots()} />
              ) : slots.length === 0 ? (
                <EmptyState
                  icon={<Calendar size={26} />}
                  title={isOffline ? '待連線後載入開放參觀場次' : '目前尚無開放中的參觀場次'}
                  description={isOffline ? '後端 API 啟動後將即時顯示剩餘名額。' : '園方開放新場次後將更新於此。'}
                />
              ) : (
                <div className="stack-3">
                  {slots.map((slot) => {
                    const remaining = getRemainingSeats(slot.capacity, slot.booked_count, slot.remaining);
                    const full = !slot.is_open || remaining <= 0;
                    const active = selectedSlotId === slot.id;
                    return (
                      <button
                        key={slot.id}
                        type="button"
                        disabled={full}
                        className={`slot-card${active ? ' is-selected' : ''}`}
                        onClick={() => setSelectedSlotId(slot.id)}
                      >
                        <div className="stack-1" style={{ gap: 4 }}>
                          <strong style={{ fontSize: 15 }}>
                            {formatDateWithWeekday(slot.slot_date)}
                          </strong>
                          <span className="text-muted" style={{ fontSize: 13 }}>
                            導覽時段：{formatTimeShort(slot.start_time)} – {formatTimeShort(slot.end_time)}
                            {slot.location ? ` · ${slot.location}` : ''}
                          </span>
                        </div>
                        <div style={{ textAlign: 'right', flexShrink: 0 }}>
                          <div className="tabular-nums" style={{ fontWeight: 700, fontSize: 14 }}>
                            {slot.booked_count} / {slot.capacity} 組
                          </div>
                          <Badge tone={full ? 'danger' : remaining <= 2 ? 'warning' : 'success'}>
                            {full ? '已額滿' : `剩餘 ${remaining} 組`}
                          </Badge>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
              {formErrors.slot ? (
                <span className="field__error" role="alert">{formErrors.slot}</span>
              ) : null}
            </div>

            {/* Step 2: Form */}
            <Card paddedLg className="stack-4">
              <div>
                <h2 className="section__title">2. 填寫參觀家庭資料</h2>
                <p className="section__subtitle">
                  {selectedSlot
                    ? `已選擇：${formatDateWithWeekday(selectedSlot.slot_date)} ${formatTimeShort(selectedSlot.start_time)}–${formatTimeShort(selectedSlot.end_time)}`
                    : '請先於左側點選欲參觀的場次'}
                </p>
              </div>

              <form className="stack-4" onSubmit={(e) => void handleSubmit(e)} noValidate>
                <div className="grid-2" style={{ gap: 12 }}>
                  <FieldWrapper id="tour-parent-name" label="家長姓名" required error={formErrors.parentName}>
                    <TextInput
                      id="tour-parent-name"
                      value={parentName}
                      onChange={(e) => setParentName(e.target.value)}
                      placeholder="例：陳安琪"
                      hasError={Boolean(formErrors.parentName)}
                    />
                  </FieldWrapper>
                  <FieldWrapper id="tour-phone" label="聯絡手機" required error={formErrors.phone}>
                    <TextInput
                      id="tour-phone"
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="0912-345-678"
                      hasError={Boolean(formErrors.phone)}
                    />
                  </FieldWrapper>
                </div>

                <FieldWrapper id="tour-email" label="電子郵件（接收預約確認信）" required error={formErrors.email}>
                  <TextInput
                    id="tour-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="parent@example.com"
                    hasError={Boolean(formErrors.email)}
                  />
                </FieldWrapper>

                <div className="grid-2" style={{ gap: 12 }}>
                  <FieldWrapper id="tour-child-name" label="幼兒姓名／小名" required error={formErrors.childName}>
                    <TextInput
                      id="tour-child-name"
                      value={childName}
                      onChange={(e) => setChildName(e.target.value)}
                      placeholder="例：林小禾"
                      hasError={Boolean(formErrors.childName)}
                    />
                  </FieldWrapper>
                  <FieldWrapper id="tour-child-birth" label="幼兒出生日期" required error={formErrors.childBirthDate}>
                    <TextInput
                      id="tour-child-birth"
                      type="date"
                      value={childBirthDate}
                      onChange={(e) => setChildBirthDate(e.target.value)}
                      hasError={Boolean(formErrors.childBirthDate)}
                    />
                  </FieldWrapper>
                </div>

                <div className="grid-2" style={{ gap: 12 }}>
                  <FieldWrapper id="tour-adults" label="同行大人人數（1–4）" required>
                    <TextInput
                      id="tour-adults"
                      type="number"
                      min={1}
                      max={4}
                      value={adults}
                      onChange={(e) => setAdults(Math.min(4, Math.max(1, Number(e.target.value) || 1)))}
                    />
                  </FieldWrapper>
                  <FieldWrapper id="tour-kids" label="同行幼兒人數（1–4）" required>
                    <TextInput
                      id="tour-kids"
                      type="number"
                      min={1}
                      max={4}
                      value={kids}
                      onChange={(e) => setKids(Math.min(4, Math.max(1, Number(e.target.value) || 1)))}
                    />
                  </FieldWrapper>
                </div>

                <FieldWrapper id="tour-enrollment" label="預計入園時期（選填）">
                  <TextInput
                    id="tour-enrollment"
                    value={expectedEnrollment}
                    onChange={(e) => setExpectedEnrollment(e.target.value)}
                    placeholder="例：預計 116 學年度春季入園"
                  />
                </FieldWrapper>

                <FieldWrapper id="tour-note" label="想了解的重點或備註（選填）">
                  <TextArea
                    id="tour-note"
                    maxLength={1000}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="想特別了解蒙特梭利教具操作時間、餐點過敏調整方式等"
                  />
                </FieldWrapper>

                <div className="stack-1" style={{ gap: 4 }}>
                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={agreed}
                      onChange={(e) => setAgreed(e.target.checked)}
                    />
                    <span>我已閱讀並同意個人資料僅用於入園參觀聯繫與確認。</span>
                  </label>
                  {formErrors.agreed ? (
                    <span className="field__error" role="alert">{formErrors.agreed}</span>
                  ) : null}
                </div>

                <Button type="submit" variant="primary" size="lg" fullWidth disabled={submitting}>
                  {submitting ? '送出中…' : '送出參觀預約申請'}
                </Button>
                <p className="text-muted" style={{ fontSize: 12 }}>
                  送出後狀態為「待確認」，園方將於 1 個工作日內回覆。
                </p>
              </form>
            </Card>
          </div>
        )}

        {/* Lookup & Cancel */}
        <Card paddedLg warm className="stack-4">
          <div>
            <h2 className="section__title">憑「預約查詢碼」查詢進度／取消預約</h2>
            <p className="section__subtitle">
              免登入即可查看最新審核狀態（需同時核對查詢碼與聯絡手機後 4 碼）。
            </p>
          </div>

          <form
            className="grid-3"
            style={{ alignItems: 'end', gap: 12 }}
            onSubmit={(e) => void handleLookup(e)}
          >
            <FieldWrapper id="lookup-code" label="預約查詢碼">
              <TextInput
                id="lookup-code"
                value={lookupCode}
                onChange={(e) => setLookupCode(e.target.value.toUpperCase())}
                placeholder="例：SF-2026-84K2"
                className="mono"
              />
            </FieldWrapper>
            <FieldWrapper id="lookup-last4" label="手機末 4 碼">
              <TextInput
                id="lookup-last4"
                inputMode="numeric"
                maxLength={4}
                value={lookupLast4}
                onChange={(e) => setLookupLast4(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="例：5678"
                className="mono"
              />
            </FieldWrapper>
            <Button type="submit" variant="primary" disabled={lookupLoading} style={{ minHeight: 44 }}>
              <Search size={16} />
              {lookupLoading ? '查詢中…' : '查詢狀態'}
            </Button>
          </form>

          {lookupError ? (
            <div className="banner banner--danger" role="alert">
              <span>{lookupError}</span>
            </div>
          ) : null}

          {lookupResult ? (
            <Card className="stack-3">
              <div className="row-between">
                <div className="row-wrap">
                  <strong className="mono" style={{ fontSize: 16 }}>{lookupResult.booking_code}</strong>
                  <Badge
                    tone={
                      lookupResult.status === 'confirmed'
                        ? 'success'
                        : lookupResult.status === 'cancelled'
                          ? 'danger'
                          : 'warning'
                    }
                  >
                    {t.tourStatus[lookupResult.status]}
                  </Badge>
                </div>
                {(lookupResult.status === 'pending' || lookupResult.status === 'confirmed') ? (
                  <Button
                    variant="danger"
                    size="sm"
                    disabled={cancelling}
                    onClick={() => void handleCancelBooking()}
                  >
                    <XCircle size={15} />
                    {cancelling ? '取消中…' : '申請取消預約'}
                  </Button>
                ) : null}
              </div>
              <div className="text-muted" style={{ fontSize: 13.5 }}>
                家長：{lookupResult.parent_name} ｜ 幼兒：{lookupResult.child_name} ｜ 人數：{lookupResult.attendee_adults} 大 {lookupResult.attendee_kids} 小
              </div>
              {lookupResult.slot_date || lookupResult.slot?.slot_date ? (
                <div className="text-muted" style={{ fontSize: 13.5 }}>
                  場次：{formatDateWithWeekday(lookupResult.slot_date || lookupResult.slot?.slot_date)}{' '}
                  {formatTimeShort(lookupResult.start_time || lookupResult.slot?.start_time)}
                </div>
              ) : null}
              {lookupResult.admin_note ? (
                <div className="banner banner--info">
                  <span>園方備註：{lookupResult.admin_note}</span>
                </div>
              ) : null}
            </Card>
          ) : null}
        </Card>
      </div>
    </div>
  );
}
