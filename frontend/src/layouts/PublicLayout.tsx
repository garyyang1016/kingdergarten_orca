import { Outlet } from 'react-router-dom';
import { PublicHeader, PublicFooter, MobileBottomNav } from '../components';
import { useI18n } from '../i18n';

export function PublicLayout() {
  const { t } = useI18n();
  return (
    <div className="public-shell">
      <a href="#main-content" className="skip-link">
        {t.nav.skipToContent}
      </a>
      <PublicHeader />
      <main id="main-content" className="public-main public-main--with-bottom-nav">
        <Outlet />
      </main>
      <PublicFooter />
      <MobileBottomNav />
    </div>
  );
}
