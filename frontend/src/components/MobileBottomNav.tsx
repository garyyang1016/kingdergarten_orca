import { NavLink } from 'react-router-dom';
import { BookOpen, Calendar, Home, Megaphone } from 'lucide-react';
import { useI18n } from '../i18n';

export function MobileBottomNav() {
  const { t } = useI18n();
  const items = [
    { to: '/', label: t.nav.home, icon: Home, end: true },
    { to: '/announcements', label: '公告', icon: Megaphone, end: false },
    { to: '/calendar', label: t.nav.calendar, icon: Calendar, end: false },
    { to: '/contact-book', label: t.nav.contactBook, icon: BookOpen, end: false },
  ];

  return (
    <nav className="bottom-nav" aria-label="底部快速導覽">
      {items.map(({ to, label, icon: Icon, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          className={({ isActive }) => `bottom-nav__item${isActive ? ' is-active' : ''}`}
        >
          <Icon size={20} strokeWidth={1.9} />
          <span>{label}</span>
        </NavLink>
      ))}
    </nav>
  );
}
