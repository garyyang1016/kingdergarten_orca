import { useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { Menu, Calendar, LogIn, BookOpen, Shield } from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { Drawer } from './Drawer';
import { useAuth, getRoleHomePath } from '../auth/AuthProvider';
import { useI18n } from '../i18n';

export function PublicHeader() {
  const { t } = useI18n();
  const { user, status } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);

  const navItems = [
    { to: '/philosophy', label: t.nav.philosophy },
    { to: '/teachers', label: t.nav.teachers },
    { to: '/facilities', label: t.nav.facilities },
    { to: '/announcements', label: t.nav.announcements },
    { to: '/calendar', label: t.nav.calendar },
    { to: '/tour-booking', label: t.nav.tourBooking },
  ];

  const isAuthed = status === 'authenticated' && user;

  return (
    <header className="site-header">
      <div className="container site-header__inner">
        <Link to="/" className="site-header__brand-link" aria-label={t.brand.name}>
          <BrandLogo />
        </Link>

        <nav className="site-nav" aria-label="主要導覽">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) => `site-nav__link${isActive ? ' is-active' : ''}`}
            >
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="site-header__actions">
          {isAuthed ? (
            <Link to={getRoleHomePath(user.role)} className="btn btn--soft btn--sm">
              {user.role === 'admin' ? <Shield size={15} /> : <BookOpen size={15} />}
              {user.role === 'admin' ? t.nav.adminPanel : t.nav.contactBook}
            </Link>
          ) : (
            <Link to="/login" className="btn btn--secondary btn--sm">
              <LogIn size={15} />
              {t.nav.contactBookLogin}
            </Link>
          )}
          <Link to="/tour-booking" className="btn btn--primary btn--sm">
            <Calendar size={15} />
            {t.nav.bookShort}
          </Link>
        </div>

        <button
          type="button"
          className="site-header__menu-btn"
          onClick={() => setMenuOpen(true)}
          aria-label={t.nav.openMenu}
          aria-expanded={menuOpen}
        >
          <Menu size={22} />
        </button>
      </div>

      <Drawer
        open={menuOpen}
        title={t.brand.name}
        onClose={() => setMenuOpen(false)}
        footer={
          <div className="row" style={{ width: '100%' }}>
            <Link
              to="/tour-booking"
              className="btn btn--primary"
              style={{ flex: 1 }}
              onClick={() => setMenuOpen(false)}
            >
              {t.nav.tourBooking}
            </Link>
            <Link
              to={isAuthed ? getRoleHomePath(user.role) : '/login'}
              className="btn btn--secondary"
              style={{ flex: 1 }}
              onClick={() => setMenuOpen(false)}
            >
              {isAuthed ? (user.role === 'admin' ? t.nav.adminPanel : t.nav.contactBook) : t.nav.contactBookLogin}
            </Link>
          </div>
        }
      >
        <nav className="mobile-drawer-nav" aria-label="手機版導覽">
          <NavLink
            to="/"
            end
            className={({ isActive }) => `mobile-drawer-nav__link${isActive ? ' is-active' : ''}`}
            onClick={() => setMenuOpen(false)}
          >
            {t.nav.home}
          </NavLink>
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) => `mobile-drawer-nav__link${isActive ? ' is-active' : ''}`}
              onClick={() => setMenuOpen(false)}
            >
              {item.label}
            </NavLink>
          ))}
        </nav>
      </Drawer>
    </header>
  );
}
