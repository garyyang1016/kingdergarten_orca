import type { ReactNode } from 'react';
import { AlertTriangle, Inbox, RefreshCw, WifiOff } from 'lucide-react';
import { ApiError } from '../types/api';
import { useI18n } from '../i18n';
import { Button } from './Button';

export function LoadingSkeleton({ rows = 3, height = 72 }: { rows?: number; height?: number }) {
  return (
    <div className="stack-3" aria-busy="true" aria-label="資料載入中">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="skeleton" style={{ width: '100%', height, borderRadius: 14 }} />
      ))}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  icon,
  action,
}: {
  title: string;
  description?: string;
  icon?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="state-card">
      <div className="state-card__icon">{icon ?? <Inbox size={26} />}</div>
      <h3 className="state-card__title">{title}</h3>
      {description ? <p className="state-card__desc">{description}</p> : null}
      {action}
    </div>
  );
}

export function ErrorState({
  error,
  onRetry,
  title,
}: {
  error: unknown;
  onRetry?: () => void;
  title?: string;
}) {
  const { t } = useI18n();
  const isOffline = error instanceof ApiError && error.isOffline;
  const message =
    error instanceof ApiError
      ? isOffline
        ? t.common.offlineDesc
        : error.message
      : error instanceof Error
        ? error.message
        : '發生未預期的錯誤，請稍後再試。';

  return (
    <div
      className={`state-card ${isOffline ? 'state-card--offline' : 'state-card--error'}`}
      role="alert"
    >
      <div className="state-card__icon">
        {isOffline ? <WifiOff size={26} /> : <AlertTriangle size={26} />}
      </div>
      <h3 className="state-card__title">
        {title ?? (isOffline ? t.common.offlineTitle : t.common.apiErrorTitle)}
      </h3>
      <p className="state-card__desc">{message}</p>
      {error instanceof ApiError && error.code && !isOffline ? (
        <span className="badge badge--neutral mono">{error.code}</span>
      ) : null}
      {onRetry ? (
        <Button variant="soft" onClick={onRetry}>
          <RefreshCw size={15} />
          {t.common.retry}
        </Button>
      ) : null}
    </div>
  );
}

export function OfflineBanner({ onRetry, message }: { onRetry?: () => void; message?: string }) {
  const { t } = useI18n();
  return (
    <div className="banner banner--warning" role="status">
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <WifiOff size={18} style={{ flexShrink: 0, marginTop: 2 }} />
        <div>
          <strong>{t.common.offlineTitle}</strong>
          <div style={{ fontSize: 12.5, marginTop: 2 }}>
            {message ?? t.common.offlineDesc}
          </div>
        </div>
      </div>
      {onRetry ? (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          <RefreshCw size={14} />
          {t.common.retry}
        </Button>
      ) : null}
    </div>
  );
}
