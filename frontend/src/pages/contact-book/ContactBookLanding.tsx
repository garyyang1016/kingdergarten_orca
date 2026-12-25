import { Navigate } from 'react-router-dom';
import { useAuth } from '../../auth/AuthProvider';

export function ContactBookLanding() {
  const { user, status } = useAuth();

  if (status === 'loading') {
    return (
      <div className="container section">
        <div className="state-card">
          <div className="skeleton" style={{ width: 56, height: 56, borderRadius: '50%' }} />
          <p className="state-card__title">正在驗證登入狀態…</p>
        </div>
      </div>
    );
  }

  if (!user) return <Navigate to="/login" replace />;
  if (user.role === 'teacher') return <Navigate to="/contact-book/teacher" replace />;
  if (user.role === 'admin') return <Navigate to="/contact-book/audit" replace />;
  return <Navigate to="/contact-book/parent" replace />;
}
