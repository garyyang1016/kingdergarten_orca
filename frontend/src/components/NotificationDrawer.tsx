import { useCallback, useEffect, useState } from 'react';
import { Bell, CheckCheck } from 'lucide-react';
import { Drawer } from './Drawer';
import { Button } from './Button';
import { Badge } from './Badge';
import { EmptyState, ErrorState, LoadingSkeleton } from './StateViews';
import { notificationsApi } from '../api';
import { useWsEvent } from '../ws/useWs';
import type { AppNotification } from '../types/entities';
import { formatDateTimeTaipei } from '../utils/date';
import { useI18n } from '../i18n';

interface NotificationDrawerProps {
  open: boolean;
  onClose: () => void;
  onUnreadChange: (count: number) => void;
}

export function NotificationDrawer({ open, onClose, onUnreadChange }: NotificationDrawerProps) {
  const { t } = useI18n();
  const [items, setItems] = useState<AppNotification[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await notificationsApi.list({ page: 1, page_size: 30 });
      setItems(res.data);
      const unread =
        typeof res.meta.unread_count === 'number'
          ? res.meta.unread_count
          : res.data.filter((n) => !n.is_read).length;
      onUnreadChange(unread);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [onUnreadChange]);

  useEffect(() => {
    if (open) {
      void load();
    }
  }, [open, load]);

  useWsEvent(
    'notification.new',
    useCallback(
      (evt) => {
        const d = evt.data;
        onUnreadChange(d.unread_count);
        setItems((prev) => [
          {
            id: d.notification_id,
            kind: d.kind,
            title: d.title,
            body: d.body,
            payload_json: d.payload,
            is_read: false,
            created_at: evt.ts,
          },
          ...prev.filter((x) => x.id !== d.notification_id),
        ]);
      },
      [onUnreadChange],
    ),
  );

  const handleReadOne = async (item: AppNotification) => {
    if (item.is_read) return;
    try {
      await notificationsApi.markRead(item.id);
      setItems((prev) => {
        const next = prev.map((n) => (n.id === item.id ? { ...n, is_read: true } : n));
        onUnreadChange(next.filter((n) => !n.is_read).length);
        return next;
      });
    } catch (err) {
      setError(err);
    }
  };

  const handleReadAll = async () => {
    try {
      await notificationsApi.markAllRead();
      setItems((prev) => prev.map((n) => ({ ...n, is_read: true })));
      onUnreadChange(0);
    } catch (err) {
      setError(err);
    }
  };

  return (
    <Drawer
      open={open}
      title={t.common.notifications}
      onClose={onClose}
      footer={
        <Button
          variant="soft"
          size="sm"
          onClick={() => void handleReadAll()}
          disabled={items.every((n) => n.is_read)}
        >
          <CheckCheck size={15} />
          {t.common.markAllRead}
        </Button>
      }
    >
      {loading ? (
        <LoadingSkeleton rows={4} height={68} />
      ) : error ? (
        <ErrorState error={error} onRetry={() => void load()} />
      ) : items.length === 0 ? (
        <EmptyState icon={<Bell size={24} />} title={t.common.noNotifications} />
      ) : (
        <div className="stack-3">
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => void handleReadOne(item)}
              className={`announcement-row${item.is_read ? '' : ' is-selected'}`}
            >
              <div className="row-between" style={{ width: '100%' }}>
                <span style={{ fontWeight: 700, fontSize: 14 }}>{item.title}</span>
                {!item.is_read ? <Badge tone="accent">未讀</Badge> : null}
              </div>
              <span className="text-muted" style={{ fontSize: 13 }}>
                {item.body}
              </span>
              <span className="text-subtle" style={{ fontSize: 11.5 }}>
                {formatDateTimeTaipei(item.created_at)}
              </span>
            </button>
          ))}
        </div>
      )}
    </Drawer>
  );
}
