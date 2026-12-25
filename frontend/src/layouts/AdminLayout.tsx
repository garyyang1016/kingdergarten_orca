import { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  BookOpen,
  CalendarClock,
  FileText,
  Home,
  LayoutDashboard,
  LogOut,
  Menu,
  Megaphone,
  Users,
} from 'lucide-react';
import { Badge, BrandLogo, Button, Drawer } from '../components';
import { useAuth } from '../auth/AuthProvider';
import { useWs } from '../ws/useWs';
import { useI18n } from '../i18n';

const ADMIN_NAV = [
  { to: '/admin', label: '總覽儀表板', icon: LayoutDashboard, end: true },
  { to: '/admin/content', label: '內容維護管理', icon: FileText, end: false },
  { to: '/admin/announcements-calendar', label: '公告與行事曆', icon: Megaphone, end: false },
  { to: '/admin/tours', label: '預約參觀管理', icon: CalendarClock, end: false },
  { to: '/admin/accounts-classes', label: '帳號班級與稽核', icon: Users, end: false },
  { to: '/contact-book/audit', label: '聯絡簿唯讀稽核', icon: BookOpen, end: false },
];

export function AdminLayout() {
  const { t } = useI18n();
  const { user, logout } = useAuth();
  const { status: wsStatus } = useWs();
  const navigate = useNavigate();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <div className="admin-shell">
      <a href="#main-content" className="skip-link">
        {t.nav.skipToContent}
      </a>

      <aside className="admin-sidebar" aria-label="後台側邊導覽">
        <div className="admin-sidebar__brand">
          <Link to="/admin">
            <BrandLogo inverse size={36} compact />
          </Link>
          <div style={{ fontSize: 11.5, color: '#cfe0d6', marginTop: 8 }}>園務後台管理系統</div>
        </div>

        <nav className="admin-sidebar__nav">
          {ADMIN_NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) => `admin-nav-link${isActive ? ' is-active' : ''}`}
            >
              <Icon size={18} />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="admin-sidebar__status">
          <div className="row">
            <span
              className={`status-dot ${wsStatus === 'connected' ? 'status-dot--online' : 'status-dot--offline'}`}
            />
            <strong>即時通道：{t.wsStatus[wsStatus]}</strong>
          </div>
          <div style={{ opacity: 0.8 }}>API Proxy：/api/v1</div>
        </div>
      </aside>

      <div className="admin-content">
        <header className="admin-topbar">
          <div className="row">
            <button
              type="button"
              className="site-header__menu-btn"
              aria-label={t.nav.openMenu}
              onClick={() => setMobileNavOpen(true)}
            >
              <Menu size={20} />
            </button>
            <div className="row">
              <Badge tone="solid-primary">admin · 園長</Badge>
              <span style={{ fontWeight: 700, fontSize: 14 }}>{user?.full_name ?? '園長'}</span>
            </div>
          </div>

          <div className="row">
            <Link to="/" className="btn btn--secondary btn--sm">
              <Home size={15} />
              回官網
            </Link>
            <Button variant="ghost" size="sm" onClick={() => void handleLogout()}>
              <LogOut size={15} />
              {t.common.logout}
            </Button>
          </div>
        </header>

        <main id="main-content" className="admin-main">
          <Outlet />
        </main>
      </div>

      <Drawer
        open={mobileNavOpen}
        side="left"
        title="園務後台管理"
        onClose={() => setMobileNavOpen(false)}
      >
        <nav className="mobile-drawer-nav" aria-label="手機版後台導覽">
          {ADMIN_NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) => `mobile-drawer-nav__link${isActive ? ' is-active' : ''}`}
              onClick={() => setMobileNavOpen(false)}
            >
              <Icon size={18} />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
      </Drawer>
    </div>
  );
}
