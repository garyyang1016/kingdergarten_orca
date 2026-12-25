const TAIPEI_TZ = 'Asia/Taipei';
const WEEKDAY_LABELS = ['週日', '週一', '週二', '週三', '週四', '週五', '週六'];
const WEEKDAY_SHORT = ['日', '一', '二', '三', '四', '五', '六'];

export function toISODate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getTodayISO(): string {
  return toISODate(new Date());
}

export function parseISODate(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function addDays(date: Date, days: number): Date {
  const next = new Date(date.getTime());
  next.setDate(next.getDate() + days);
  return next;
}

export function startOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

export function endOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth() + 1, 0);
}

export function startOfWeekSunday(date: Date): Date {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() - d.getDay());
  return d;
}

export function buildMonthGrid(year: number, monthIndex: number): Date[] {
  const first = new Date(year, monthIndex, 1);
  const start = startOfWeekSunday(first);
  const cells: Date[] = [];
  for (let i = 0; i < 42; i++) {
    cells.push(addDays(start, i));
  }
  return cells;
}

export function formatYearMonth(date: Date): string {
  return `${date.getFullYear()} 年 ${date.getMonth() + 1} 月`;
}

export function formatDateWithWeekday(dateStr?: string | null): string {
  if (!dateStr) return '—';
  const d = dateStr.includes('T') ? new Date(dateStr) : parseISODate(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  const iso = toISODate(d);
  return `${iso}（${WEEKDAY_LABELS[d.getDay()]}）`;
}

export function formatMonthDay(isoOrTimestamp?: string | null): { md: string; wd: string } {
  if (!isoOrTimestamp) return { md: '—', wd: '' };
  const d = isoOrTimestamp.includes('T') ? new Date(isoOrTimestamp) : parseISODate(isoOrTimestamp);
  if (Number.isNaN(d.getTime())) return { md: isoOrTimestamp, wd: '' };
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return { md: `${m}/${day}`, wd: WEEKDAY_LABELS[d.getDay()] };
}

export function getWeekdayShort(dayIndex: number): string {
  return WEEKDAY_SHORT[dayIndex] ?? '';
}

export function formatTimeShort(ts?: string | null): string {
  if (!ts) return '';
  if (/^\d{2}:\d{2}/.test(ts)) return ts.slice(0, 5);
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return ts;
  return new Intl.DateTimeFormat('zh-TW', {
    timeZone: TAIPEI_TZ,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
}

export function formatDateTimeTaipei(ts?: string | null): string {
  if (!ts) return '—';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return ts;
  return new Intl.DateTimeFormat('zh-TW', {
    timeZone: TAIPEI_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
}

export function extractLocalDate(ts: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(ts)) return ts;
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return ts.slice(0, 10);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TAIPEI_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d);
  const y = parts.find((p) => p.type === 'year')?.value ?? '';
  const m = parts.find((p) => p.type === 'month')?.value ?? '';
  const day = parts.find((p) => p.type === 'day')?.value ?? '';
  return `${y}-${m}-${day}`;
}

/**
 * Converts an ISO-8601 / RFC 3339 timestamp (UTC `Z` or any explicit offset like `+08:00`)
 * into an Asia/Taipei (`+08:00`) `YYYY-MM-DDTHH:mm` value for `<input type="datetime-local">`.
 */
export function isoToTaipeiDatetimeLocal(ts?: string | null): string {
  if (!ts) return '';
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(ts)) return ts;
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TAIPEI_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const y = parts.find((p) => p.type === 'year')?.value ?? '';
  const m = parts.find((p) => p.type === 'month')?.value ?? '';
  const day = parts.find((p) => p.type === 'day')?.value ?? '';
  const rawHour = parts.find((p) => p.type === 'hour')?.value ?? '00';
  const hour = rawHour === '24' ? '00' : rawHour;
  const min = parts.find((p) => p.type === 'minute')?.value ?? '00';
  return `${y}-${m}-${day}T${hour}:${min}`;
}

/**
 * Converts an Asia/Taipei `<input type="datetime-local">` value (`YYYY-MM-DDTHH:mm`)
 * into an explicit RFC 3339 timestamp with `+08:00` offset (zero drift on round-trip).
 */
export function taipeiDatetimeLocalToIso(localValue: string): string {
  const trimmed = localValue.trim();
  if (!trimmed) return '';
  if (/(Z|[+-]\d{2}:\d{2})$/.test(trimmed)) return trimmed;
  const normalized = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed) ? `${trimmed}:00` : trimmed;
  return `${normalized}+08:00`;
}

export function calcNapMinutes(start?: string | null, end?: string | null): number | null {
  if (!start || !end) return null;
  const [sh, sm] = start.slice(0, 5).split(':').map(Number);
  const [eh, em] = end.slice(0, 5).split(':').map(Number);
  if ([sh, sm, eh, em].some((n) => Number.isNaN(n))) return null;
  const diff = eh * 60 + em - (sh * 60 + sm);
  return diff > 0 ? diff : null;
}
