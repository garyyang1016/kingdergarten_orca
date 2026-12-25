import type { ReactNode } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { Lock, ShieldAlert } from 'lucide-react';
import { getRoleHomePath, useAuth } from './AuthProvider';
import type { UserRole } from '../types/entities';
import { useI18n } from '../i18n';

interface ProtectedRouteProps {
  allowedRoles: UserRole[];
  children: ReactNode;
}

export function ProtectedRoute({ allowedRoles, children }: ProtectedRouteProps) {
  const { user, status, apiOffline } = useAuth();
  const location = useLocation();
  const { t } = useI18n();

  if (status === 'loading') {
    return (
      <div className="container section" aria-busy="true">
        <div className="state-card">
          <div className="skeleton" style={{ width: 56, height: 56, borderRadius: '50%' }} />
          <p className="state-card__title">{t.common.loading}</p>
        </div>
      </div>
    );
  }

  if (status === 'unauthenticated' || !user) {
    if (apiOffline) {
      return (
        <div className="container section">
          <div className="state-card state-card--offline">
            <div className="state-card__icon">
              <Lock size={26} />
            </div>
            <h1 className="state-card__title">{t.common.offlineTitle}</h1>
            <p className="state-card__desc">
              {t.common.offlineDesc} 若您想預覽登入畫面與系統說明，請點擊下方前往登入頁。
            </p>
            <div className="row-wrap" style={{ justifyContent: 'center' }}>
              <Link className="btn btn--primary" to="/login" state={{ from: location.pathname }}>
                {t.common.loginAction}
              </Link>
              <Link className="btn btn--secondary" to="/">
                {t.common.backHome}
              </Link>
            </div>
          </div>
        </div>
      );
    }
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  }

  if (!allowedRoles.includes(user.role)) {
    return (
      <div className="container section">
        <div className="state-card state-card--error">
          <div className="state-card__icon">
            <ShieldAlert size={26} />
          </div>
          <h1 className="state-card__title">{t.common.forbiddenTitle}</h1>
          <p className="state-card__desc">
            目前登入身分為「{t.roles[user.role]}（{user.role}）」，此頁面僅開放給指定角色存取。
          </p>
          <div className="row-wrap" style={{ justifyContent: 'center' }}>
            <Link className="btn btn--primary" to={getRoleHomePath(user.role)}>
              前往我的專屬頁面
            </Link>
            <Link className="btn btn--secondary" to="/">
              {t.common.backHome}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
