import { useCallback, useEffect, useState } from 'react';
import { Link, Outlet, useNavigate } from 'react-router-dom';
import { Bell, Home, LogOut, RefreshCw, Shield } from 'lucide-react';
import { Badge, BrandLogo, Button, NotificationDrawer } from '../components';
import { useAuth } from '../auth/AuthProvider';
import { useWs, useWsEvent } from '../ws/useWs';
import { notificationsApi } from '../api';
import { useI18n } from '../i18n';

export function ContactBookLayout() {
  const { t } = useI18n();
  const { user, logout } = useAuth();
  const { status: wsStatus, reconnectNow } = useWs();
  const navigate = useNavigate();
  const [notifOpen, setNotifOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    if (!user) return;
    notificationsApi
      .list({ unread_only: true, page: 1, page_size: 1 })
      .then((res) => {
        const count =
          typeof res.meta.unread_count === 'number' ? res.meta.unread_count : res.meta.total ?? res.data.length;
        setUnreadCount(count);
      })
      .catch(() => {
        // Silent fail when offline
      });
  }, [user]);

  useWsEvent(
    'notification.new',
    useCallback((evt) => {
      setUnreadCount(evt.data.unread_count);
    }, []),
  );

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const dotClass =
    wsStatus === 'connected'
      ? 'status-dot--online'
      : wsStatus === 'connecting' || wsStatus === 'reconnecting'
        ? 'status-dot--connecting'
        : 'status-dot--offline';

  return (
    <div className="cb-shell">
      <a href="#main-content" className="skip-link">
        {t.nav.skipToContent}
      </a>
      <header className="cb-header">
        <div className="cb-header__inner">
          <div className="cb-header__left">
            <Link to="/" aria-label="返回官網首頁">
              <BrandLogo compact size={34} />
            </Link>
            {user ? (
              <Badge tone={user.role === 'admin' ? 'solid-primary' : user.role === 'teacher' ? 'info' : 'accent'}>
                {t.roles[user.role]}端聯絡簿
              </Badge>
            ) : null}
          </div>

          <div className="cb-header__right">
            <button
              type="button"
              onClick={reconnectNow}
              className="badge badge--neutral"
              title="點擊手動重連即時通道"
              style={{ cursor: 'pointer', gap: 6 }}
            >
              <span className={`status-dot ${dotClass}`} />
              <span>{t.wsStatus[wsStatus]}</span>
              {wsStatus === 'offline' || wsStatus === 'reconnecting' ? <RefreshCw size={12} /> : null}
            </button>

            <button
              type="button"
              className="btn btn--ghost btn--icon notif-btn"
              aria-label={`通知中心（${unreadCount} 則未讀）`}
              onClick={() => setNotifOpen(true)}
            >
              <Bell size={20} />
              {unreadCount > 0 ? <span className="notif-count">{unreadCount > 99 ? '99+' : unreadCount}</span> : null}
            </button>

            {user?.role === 'admin' ? (
              <Link to="/admin" className="btn btn--soft btn--sm">
                <Shield size={15} />
                <span>後台</span>
              </Link>
            ) : null}

            <Link to="/" className="btn btn--ghost btn--icon" aria-label="回官網">
              <Home size={19} />
            </Link>

            <Button variant="ghost" size="sm" onClick={() => void handleLogout()}>
              <LogOut size={15} />
              <span className="truncate">{t.common.logout}</span>
            </Button>
          </div>
        </div>
      </header>

      <main id="main-content" className="cb-main">
        <Outlet />
      </main>

      <NotificationDrawer
        open={notifOpen}
        onClose={() => setNotifOpen(false)}
        onUnreadChange={setUnreadCount}
      />
    </div>
  );
}
