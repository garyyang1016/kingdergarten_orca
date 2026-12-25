import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import { Badge, BrandLogo, Button, FieldWrapper, OfflineBanner, TextInput, useToast } from '../../components';
import { getRoleHomePath, useAuth } from '../../auth/AuthProvider';
import { ApiError } from '../../types/api';
import { isValidEmail } from '../../utils/validation';
import { useI18n } from '../../i18n';

export function LoginPage() {
  const { t } = useI18n();
  const { login, apiOffline } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();

  const [roleHint, setRoleHint] = useState<'parent' | 'teacher' | 'admin'>('parent');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const fromPath = (location.state as { from?: string } | null)?.from;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    const nextErrors: Record<string, string> = {};
    if (!isValidEmail(email)) nextErrors.email = '請輸入有效的電子郵件格式';
    if (password.length < 8) nextErrors.password = '密碼長度至少需要 8 碼';
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setSubmitting(true);
    try {
      const user = await login(email.trim(), password);
      toast.success(`歡迎回來，${user.full_name}`, `身分：${t.roles[user.role]}`);
      const target = fromPath && fromPath !== '/login' ? fromPath : getRoleHomePath(user.role);
      navigate(target, { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.isOffline) {
        setSubmitError('目前無法連線至認證伺服器，請確認後端 API 已啟動。');
      } else {
        setSubmitError(err instanceof Error ? err.message : '帳號或密碼錯誤');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-page">
      <aside className="auth-aside">
        <div className="stack-6">
          <Link to="/" aria-label="返回向日葵森林幼兒園首頁">
            <BrandLogo inverse size={42} />
          </Link>
          <div className="stack-3" style={{ marginTop: 12 }}>
            <Badge tone="honey">親師聯絡簿與園務管理入口</Badge>
            <h1 style={{ fontSize: 'clamp(1.6rem, 2.8vw, 2.2rem)', lineHeight: 1.35, fontWeight: 700 }}>
              每天的陽光與成長，
              <br />
              都在這裡安心交接。
            </h1>
            <p style={{ color: '#dce8e1', maxWidth: 420 }}>
              為保護幼生隱私，本系統不開放匿名自助註冊；家長帳號統一由園長後台建立並寄發 72 小時邀請連結啟用。
            </p>
          </div>
          <div className="stack-2" style={{ fontSize: 13.5, color: '#edf4ef' }}>
            <div>• 家長（parent）：寶貝每日作息紀錄、確認簽名與即時對話</div>
            <div>• 老師（teacher）：所屬班級工作台、編輯草稿與發布聯絡簿</div>
            <div>• 園長（admin）：內容維護、預約審核、帳號與稽核管理</div>
          </div>
        </div>

        <div className="row" style={{ fontSize: 12.5, color: '#cfe0d6' }}>
          <ShieldCheck size={16} />
          <span>Access Token 僅存記憶體 · Refresh Token 採 HttpOnly Cookie</span>
        </div>
      </aside>

      <main className="auth-main">
        <div className="auth-card stack-5">
          <div className="stack-2">
            <h2 style={{ fontSize: 22, fontWeight: 700, color: 'var(--color-primary-dark)' }}>
              {t.auth.loginTitle}
            </h2>
            <p className="text-muted" style={{ fontSize: 13 }}>{t.auth.loginSub}</p>
          </div>

          {apiOffline ? (
            <OfflineBanner message="偵測到後端 API 尚未啟動，您仍可檢視表單介面；實際登入需待後端服務就緒。" />
          ) : null}

          <div className="chip-bar" role="group" aria-label="身分提示切換">
            {(
              [
                { id: 'parent', label: '家長' },
                { id: 'teacher', label: '老師' },
                { id: 'admin', label: '園長' },
              ] as const
            ).map((r) => (
              <button
                key={r.id}
                type="button"
                className={`chip${roleHint === r.id ? ' is-active' : ''}`}
                onClick={() => setRoleHint(r.id)}
              >
                {r.label}
              </button>
            ))}
          </div>

          {submitError ? (
            <div className="banner banner--danger" role="alert">
              <span>{submitError}</span>
            </div>
          ) : null}

          <form className="stack-4" onSubmit={(e) => void handleSubmit(e)} noValidate>
            <FieldWrapper id="login-email" label={t.auth.email} required error={errors.email}>
              <TextInput
                id="login-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={
                  roleHint === 'admin'
                    ? 'admin@sunlitforest.example'
                    : roleHint === 'teacher'
                      ? 'teacher@sunlitforest.example'
                      : 'parent@example.com'
                }
                hasError={Boolean(errors.email)}
              />
            </FieldWrapper>

            <FieldWrapper id="login-password" label={t.auth.password} required error={errors.password}>
              <TextInput
                id="login-password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="請輸入密碼（至少 8 碼）"
                hasError={Boolean(errors.password)}
              />
            </FieldWrapper>

            <Button type="submit" variant="primary" size="lg" fullWidth disabled={submitting}>
              <Lock size={17} />
              {submitting ? '登入驗證中…' : t.auth.submitLogin}
            </Button>
          </form>

          <div
            style={{
              paddingTop: 16,
              borderTop: '1px solid var(--color-border)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div className="text-muted" style={{ fontSize: 13 }}>
              {t.auth.firstTimeParent}
            </div>
            <Link to="/activate" className="btn btn--soft btn--full">
              <KeyRound size={16} />
              {t.auth.activateLink}
            </Link>
            <Link to="/" className="btn btn--ghost btn--sm" style={{ alignSelf: 'center' }}>
              <ArrowLeft size={15} />
              返回向日葵森林幼兒園官網首頁
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
