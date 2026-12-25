export function formatFileSize(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function getRemainingSeats(capacity: number, bookedCount: number, explicitRemaining?: number): number {
  if (typeof explicitRemaining === 'number') return Math.max(0, explicitRemaining);
  return Math.max(0, capacity - bookedCount);
}

export function cn(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(' ');
}

export function buildQueryString(params: Record<string, string | number | boolean | undefined | null>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    search.set(key, String(value));
  }
  const str = search.toString();
  return str ? `?${str}` : '';
}

export function extractPhoneLast4(phone: string): string {
  return phone.replace(/\D/g, '').slice(-4);
}

export function getInitial(name?: string | null): string {
  if (!name) return '?';
  const trimmed = name.trim();
  return trimmed.slice(-1) || '?';
}

/** Merges a sparse mutation response onto an existing record without wiping fields to `undefined`. */
export function mergeDefined<T extends object>(prev: T, patch: Partial<T>): T {
  const next = { ...prev };
  for (const key of Object.keys(patch) as Array<keyof T>) {
    const val = patch[key];
    if (val !== undefined) {
      next[key] = val as T[keyof T];
    }
  }
  return next;
}
