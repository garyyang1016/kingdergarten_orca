import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, KeyRound } from 'lucide-react';
import { Badge, BrandLogo, Button, Card, FieldWrapper, TextInput, useToast } from '../../components';
import { authApi } from '../../api';
import { useAuth } from '../../auth/AuthProvider';
import type { InvitationVerifyResponse } from '../../types/entities';
import { useI18n } from '../../i18n';

export function ActivatePage() {
  const { t } = useI18n();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { applyAuthenticatedUser } = useAuth();

  const [token, setToken] = useState(searchParams.get('token') || '');
  const [verifying, setVerifying] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [inviteInfo, setInviteInfo] = useState<InvitationVerifyResponse | null>(null);

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const verify = async (rawToken: string) => {
    const trimmed = rawToken.trim();
    if (!trimmed) {
      setVerifyError('請輸入邀請代碼');
      return;
    }
    setVerifying(true);
    setVerifyError(null);
    setInviteInfo(null);
    try {
      const info = await authApi.verifyInvitation(trimmed);
      setInviteInfo(info);
    } catch (err) {
      setVerifyError(err instanceof Error ? err.message : '邀請碼無效或已過期');
    } finally {
      setVerifying(false);
    }
  };

  useEffect(() => {
    const urlToken = searchParams.get('token');
    if (urlToken) {
      setToken(urlToken);
      void verify(urlToken);
    }
  }, [searchParams]);

  const handleAccept = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (password.length < 8) {
      setFormError('密碼長度至少需要 8 碼');
      return;
    }
    if (password !== confirmPassword) {
      setFormError('兩次輸入的密碼不一致');
      return;
    }
    if (!agreed) {
      setFormError('請勾選同意隱私保護規範');
      return;
    }
    setSubmitting(true);
    try {
      const res = await authApi.acceptInvitation(token.trim(), password);
      applyAuthenticatedUser(res.user, res.access_token);
      toast.success('帳號啟用成功！', '歡迎使用向日葵森林數位聯絡簿。');
      navigate('/contact-book/parent', { replace: true });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : '啟用失敗，請確認邀請碼狀態');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-page">
      <aside className="auth-aside">
        <div className="stack-6">
          <Link to="/">
            <BrandLogo inverse size={42} />
          </Link>
          <div className="stack-3">
            <Badge tone="honey">邀請制安全啟用 · 72 小時有效</Badge>
            <h1 style={{ fontSize: 28, fontWeight: 700, lineHeight: 1.35 }}>
              啟用您的家長聯絡簿帳號
            </h1>
            <p style={{ color: '#dce8e1', maxWidth: 420 }}>
              本園不開放匿名自助註冊，唯有園長建立並綁定幼生之邀請碼可完成帳號啟用，確保寶貝照片與作息紀錄僅限授權家庭瀏覽。
            </p>
          </div>
        </div>
        <div style={{ fontSize: 12.5, color: '#cfe0d6' }}>
          若邀請碼已過期，請聯繫班導或園長室重新發送。
        </div>
      </aside>

      <main className="auth-main">
        <div className="auth-card stack-5">
          <div className="stack-2">
            <h2 style={{ fontSize: 22, fontWeight: 700, color: 'var(--color-primary-dark)' }}>
              {t.auth.activateTitle}
            </h2>
            <p className="text-muted" style={{ fontSize: 13 }}>{t.auth.activateSub}</p>
          </div>

          <div className="stack-3">
            <FieldWrapper id="invite-token" label={t.auth.inviteToken} required>
              <div className="row">
                <TextInput
                  id="invite-token"
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder="例：INV-7H9K-2M4P"
                  className="mono"
                />
                <Button variant="soft" disabled={verifying} onClick={() => void verify(token)}>
                  {verifying ? '驗證中…' : t.auth.verifyToken}
                </Button>
              </div>
            </FieldWrapper>

            {verifyError ? (
              <div className="banner banner--danger" role="alert">
                <span>{verifyError}</span>
              </div>
            ) : null}
          </div>

          {inviteInfo ? (
            <Card warm className="stack-3">
              <div className="row">
                <CheckCircle2 size={18} color="var(--color-success)" />
                <strong>已驗證邀請對象：{inviteInfo.full_name}（{inviteInfo.relationship}）</strong>
              </div>
              {inviteInfo.masked_email ? (
                <div className="text-muted" style={{ fontSize: 13 }}>帳號：{inviteInfo.masked_email}</div>
              ) : null}
              {inviteInfo.students?.length > 0 ? (
                <div className="row-wrap">
                  <span className="text-muted" style={{ fontSize: 12.5 }}>綁定幼生：</span>
                  {inviteInfo.students.map((st) => (
                    <Badge key={st.id} tone="primary">
                      {st.display_name}{st.classroom_name ? `（${st.classroom_name}）` : ''}
                    </Badge>
                  ))}
                </div>
              ) : null}
            </Card>
          ) : null}

          <form className="stack-4" onSubmit={(e) => void handleAccept(e)} noValidate>
            <FieldWrapper id="act-password" label={t.auth.newPassword} required>
              <TextInput
                id="act-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="至少 8 碼含英數"
                disabled={!inviteInfo}
              />
            </FieldWrapper>

            <FieldWrapper id="act-password-confirm" label={t.auth.confirmPassword} required>
              <TextInput
                id="act-password-confirm"
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="再次輸入新密碼"
                disabled={!inviteInfo}
              />
            </FieldWrapper>

            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={agreed}
                onChange={(e) => setAgreed(e.target.checked)}
                disabled={!inviteInfo}
              />
              <span>{t.auth.agreePrivacy}</span>
            </label>

            {formError ? (
              <div className="banner banner--danger" role="alert">
                <span>{formError}</span>
              </div>
            ) : null}

            <Button type="submit" variant="primary" size="lg" fullWidth disabled={!inviteInfo || submitting}>
              <KeyRound size={17} />
              {submitting ? '啟用中…' : t.auth.completeActivate}
            </Button>
          </form>

          <Link to="/login" className="btn btn--ghost btn--sm" style={{ alignSelf: 'center' }}>
            <ArrowLeft size={15} />
            {t.auth.backToLogin}
          </Link>
        </div>
      </main>
    </div>
  );
}
