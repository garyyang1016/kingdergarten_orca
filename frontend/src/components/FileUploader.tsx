import { useRef, useState } from 'react';
import { UploadCloud } from 'lucide-react';
import { mediaApi } from '../api';
import { validateUploadFile } from '../utils/validation';
import type { MediaAsset, MediaVisibility } from '../types/entities';
import { useToast } from './ToastProvider';

interface FileUploaderProps {
  visibility: MediaVisibility;
  accept?: string;
  label?: string;
  hint?: string;
  disabled?: boolean;
  maxFiles?: number;
  currentCount?: number;
  onUploaded: (asset: MediaAsset) => void;
}

export function FileUploader({
  visibility,
  accept = 'image/jpeg,image/png,image/webp,application/pdf',
  label = '拖曳照片或點擊上傳',
  hint = 'JPG / PNG / WebP / PDF · 單檔上限 10 MB',
  disabled,
  maxFiles = 9,
  currentCount = 0,
  onUploaded,
}: FileUploaderProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const toast = useToast();

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0 || disabled) return;
    if (currentCount >= maxFiles) {
      toast.warning(`已達上傳上限（最多 ${maxFiles} 個附件）`);
      return;
    }

    const file = fileList[0];
    const validationError = validateUploadFile(file);
    if (validationError) {
      toast.error('檔案驗證失敗', validationError);
      return;
    }

    setUploading(true);
    try {
      const asset = await mediaApi.upload(file, visibility);
      onUploaded(asset);
      toast.success('檔案上傳成功', asset.original_name);
    } catch (err) {
      toast.error('上傳失敗', err instanceof Error ? err.message : '請稍後再試');
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  return (
    <div
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-label={label}
      className={`dropzone${dragging ? ' is-dragging' : ''}`}
      onClick={() => !disabled && !uploading && inputRef.current?.click()}
      onKeyDown={(e) => {
        if ((e.key === 'Enter' || e.key === ' ') && !disabled && !uploading) {
          e.preventDefault();
          inputRef.current?.click();
        }
      }}
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled) setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        void handleFiles(e.dataTransfer.files);
      }}
    >
      <UploadCloud size={24} color="var(--color-primary)" />
      <div style={{ fontWeight: 600, fontSize: 13.5 }}>
        {uploading ? '上傳中…' : label}
      </div>
      <div className="text-muted" style={{ fontSize: 12 }}>
        {hint}（目前 {currentCount}/{maxFiles}）
      </div>
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        style={{ display: 'none' }}
        onChange={(e) => void handleFiles(e.target.files)}
        disabled={disabled || uploading}
      />
    </div>
  );
}
