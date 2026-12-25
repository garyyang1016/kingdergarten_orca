const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_LAST4_RE = /^[0-9]{4}$/;
const ALLOWED_UPLOAD_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB per assumptions.md

export function isValidEmail(value: string): boolean {
  return EMAIL_RE.test(value.trim());
}

export function isValidPhoneLast4(value: string): boolean {
  return PHONE_LAST4_RE.test(value.trim());
}

export function isValidTaiwanPhone(value: string): boolean {
  const digits = value.replace(/\D/g, '');
  return digits.length >= 8 && digits.length <= 15;
}

export function validateUploadFile(file: File, maxBytes = MAX_UPLOAD_BYTES): string | null {
  if (!ALLOWED_UPLOAD_TYPES.has(file.type)) {
    return '僅支援 JPG、PNG、WebP 圖片或 PDF 檔案格式';
  }
  if (file.size <= 0) {
    return '檔案內容不可為空';
  }
  if (file.size > maxBytes) {
    return `檔案大小超過上限（最大 ${Math.round(maxBytes / (1024 * 1024))} MB）`;
  }
  return null;
}

export { MAX_UPLOAD_BYTES };
