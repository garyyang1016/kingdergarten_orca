import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { KeyRound, UserPlus } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  FieldWrapper,
  LoadingSkeleton,
  Modal,
  OfflineBanner,
  SelectInput,
  TextInput,
  useToast,
} from '../../components';
import { adminApi, contactBookApi, isAbortError } from '../../api';
import { ApiError } from '../../types/api';
import type { AdminUserItem, AuditLogItem, Classroom, StudentSummary, UserRole } from '../../types/entities';
import { formatDateTimeTaipei } from '../../utils/date';
import { isValidEmail } from '../../utils/validation';
import { useI18n } from '../../i18n';

type TabKey = 'users' | 'classrooms' | 'audit';

export function AdminAccountsClassesPage() {
  const { t } = useI18n();
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = (searchParams.get('tab') as TabKey) || 'users';

  const [tab, setTab] = useState<TabKey>(['users', 'classrooms', 'audit'].includes(initialTab) ? initialTab : 'users');
  const [roleFilter, setRoleFilter] = useState<'' | UserRole>('');
  const [users, setUsers] = useState<AdminUserItem[]>([]);
  const [classrooms, setClassrooms] = useState<Classroom[]>([]);
  const [students, setStudents] = useState<StudentSummary[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [actionFilter, setActionFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);

  // Invite modal
  const [inviteOpen, setInviteOpen] = useState(false);
  const [invEmail, setInvEmail] = useState('');
  const [invName, setInvName] = useState('');
  const [invRel, setInvRel] = useState('mother');
  const [invStudentIds, setInvStudentIds] = useState<string[]>([]);
  const [invSubmitting, setInvSubmitting] = useState(false);
  const [invResultToken, setInvResultToken] = useState<string | null>(null);

  // Create student modal
  const [studentModalOpen, setStudentModalOpen] = useState(false);
  const [stName, setStName] = useState('');
  const [stNickname, setStNickname] = useState('');
  const [stBirth, setStBirth] = useState('');
  const [stClassId, setStClassId] = useState('');
  const [stAllergies, setStAllergies] = useState('');
  const [savingStudent, setSavingStudent] = useState(false);

  // Guardian binding modal (PUT /admin/students/{id}/guardians)
  const [guardianStudent, setGuardianStudent] = useState<StudentSummary | null>(null);
  const [selectedGuardians, setSelectedGuardians] = useState<
    Array<{
      user_id: string;
      display_name?: string;
      email?: string;
      relationship: string;
      is_primary_pickup?: boolean;
      can_sign_contact_book?: boolean;
    }>
  >([]);
  const [savingGuardians, setSavingGuardians] = useState(false);

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setOffline(false);
    const results = await Promise.allSettled([
      adminApi.listUsers({ role: roleFilter || undefined, page: 1, page_size: 50 }, signal),
      adminApi.listClassrooms(signal),
      contactBookApi.listStudents(signal),
      adminApi.listAuditLogs({ action: actionFilter.trim() || undefined, page: 1, page_size: 50 }, signal),
    ]);
    if (signal?.aborted) return;
    let anyOffline = false;
    if (results[0].status === 'fulfilled') setUsers(results[0].value.data);
    else if (!isAbortError(results[0].reason) && results[0].reason instanceof ApiError && results[0].reason.isOffline) anyOffline = true;
    if (results[1].status === 'fulfilled') {
      const classList = results[1].value;
      setClassrooms(classList);
      setStClassId((prev) => prev || classList[0]?.id || '');
    }
    if (results[2].status === 'fulfilled') setStudents(results[2].value);
    if (results[3].status === 'fulfilled') setAuditLogs(results[3].value.data);
    setOffline(anyOffline);
    setLoading(false);
  }, [roleFilter, actionFilter]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const switchTab = (next: TabKey) => {
    setTab(next);
    setSearchParams({ tab: next }, { replace: true });
  };

  const toggleInvStudent = (id: string) => {
    setInvStudentIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleCreateInvite = async () => {
    if (!isValidEmail(invEmail) || !invName.trim() || invStudentIds.length === 0) {
      toast.warning('請填寫有效的 Email、家長姓名並至少選擇一位綁定幼生');
      return;
    }
    setInvSubmitting(true);
    try {
      const res = await adminApi.createParentInvitation({
        email: invEmail.trim(),
        full_name: invName.trim(),
        relationship: invRel,
        student_ids: invStudentIds,
        expires_in_hours: 72,
      });
      setInvResultToken(res.invitation_token || '（已透過通知介面寄發）');
      toast.success('家長邀請連結已建立（72 小時有效）');
      void load();
    } catch (err) {
      toast.error('建立邀請失敗', err instanceof Error ? err.message : '請稍後再試');
    } finally {
      setInvSubmitting(false);
    }
  };

  const handleCreateStudent = async () => {
    if (!stName.trim() || !stBirth || !stClassId) {
      toast.warning('請填寫幼生姓名、生日與所屬班級');
      return;
    }
    setSavingStudent(true);
    try {
      await adminApi.createStudent({
        classroom_id: stClassId,
        full_name: stName.trim(),
        nickname: stNickname.trim() || undefined,
        birth_date: stBirth,
        allergies: stAllergies.trim() || undefined,
      });
      toast.success('已建立幼生資料');
      setStudentModalOpen(false);
      setStName('');
      setStNickname('');
      setStBirth('');
      setStAllergies('');
      void load();
    } catch (err) {
      toast.error('建立幼生失敗', err instanceof Error ? err.message : '請稍後再試');
    } finally {
      setSavingStudent(false);
    }
  };

  const openGuardianModal = (st: StudentSummary) => {
    setGuardianStudent(st);
    setSelectedGuardians(
      (st.guardians ?? []).map((g) => ({
        user_id: g.user_id,
        display_name: g.display_name || g.full_name,
        email: g.email,
        relationship: g.relationship || 'guardian',
        is_primary_pickup: g.is_primary_pickup,
        can_sign_contact_book: g.can_sign_contact_book ?? true,
      })),
    );
  };

  const toggleGuardianUser = (user: { id: string; full_name: string; email: string }) => {
    setSelectedGuardians((prev) => {
      if (prev.some((g) => g.user_id === user.id)) {
        return prev.filter((g) => g.user_id !== user.id);
      }
      return [
        ...prev,
        {
          user_id: user.id,
          display_name: user.full_name,
          email: user.email,
          relationship: 'guardian',
          is_primary_pickup: prev.length === 0,
          can_sign_contact_book: true,
        },
      ];
    });
  };

  const updateGuardianRelationship = (userId: string, relationship: string) => {
    setSelectedGuardians((prev) =>
      prev.map((g) => (g.user_id === userId ? { ...g, relationship } : g)),
    );
  };

  const handleSaveGuardians = async () => {
    if (!guardianStudent) return;
    setSavingGuardians(true);
    try {
      await adminApi.setStudentGuardians(
        guardianStudent.id,
        selectedGuardians.map((g, idx) => ({
          user_id: g.user_id,
          relationship: g.relationship,
          is_primary_pickup: g.is_primary_pickup ?? idx === 0,
          can_sign_contact_book: g.can_sign_contact_book ?? true,
        })),
      );
      toast.success('已更新幼生監護人關聯');
      setGuardianStudent(null);
      void load();
    } catch (err) {
      toast.error('更新監護關聯失敗', err instanceof Error ? err.message : '請稍後再試');
    } finally {
      setSavingGuardians(false);
    }
  };

  const parentUsers = users.filter((u) => u.role === 'parent');

  return (
    <div className="stack-5">
      <div className="row-between">
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 700, color: 'var(--color-primary-dark)' }}>
            帳號、角色、班級與稽核管理
          </h1>
          <p className="text-muted" style={{ fontSize: 13.5 }}>
            管理 admin / teacher / parent 三角色權限、家長 72h 邀請連結、多對多監護關係與 audit_logs
          </p>
        </div>
        <div className="row-wrap">
          <Button variant="secondary" onClick={() => setStudentModalOpen(true)}>
            <UserPlus size={16} /> 新增幼生
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              setInvResultToken(null);
              setInviteOpen(true);
            }}
          >
            <KeyRound size={16} /> 建立家長邀請連結
          </Button>
        </div>
      </div>

      {offline ? <OfflineBanner onRetry={() => void load()} /> : null}

      <div className="tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'users'} className={`tab-btn${tab === 'users' ? ' is-active' : ''}`} onClick={() => switchTab('users')}>
          使用者帳號 ({users.length})
        </button>
        <button type="button" role="tab" aria-selected={tab === 'classrooms'} className={`tab-btn${tab === 'classrooms' ? ' is-active' : ''}`} onClick={() => switchTab('classrooms')}>
          班級與幼生 ({classrooms.length})
        </button>
        <button type="button" role="tab" aria-selected={tab === 'audit'} className={`tab-btn${tab === 'audit' ? ' is-active' : ''}`} onClick={() => switchTab('audit')}>
          系統稽核日誌 ({auditLogs.length})
        </button>
      </div>

      {loading ? (
        <LoadingSkeleton rows={4} height={60} />
      ) : tab === 'users' ? (
        <Card className="stack-4">
          <div className="chip-bar">
            {(['', 'admin', 'teacher', 'parent'] as const).map((r) => (
              <button
                key={r || 'all'}
                type="button"
                className={`chip${roleFilter === r ? ' is-active' : ''}`}
                onClick={() => setRoleFilter(r)}
              >
                {r ? `${t.roles[r]} (${r})` : '全部角色'}
              </button>
            ))}
          </div>
          {users.length === 0 ? (
            <EmptyState title="尚無使用者帳號資料" />
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>姓名</th>
                    <th>Email</th>
                    <th>角色</th>
                    <th>狀態</th>
                    <th>最後登入</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td style={{ fontWeight: 600 }}>{u.full_name}</td>
                      <td className="mono" style={{ fontSize: 12.5 }}>{u.email}</td>
                      <td>
                        <Badge tone={u.role === 'admin' ? 'solid-primary' : u.role === 'teacher' ? 'info' : 'accent'}>
                          {t.roles[u.role]} · {u.role}
                        </Badge>
                      </td>
                      <td><Badge tone={u.is_active ? 'success' : 'neutral'}>{u.is_active ? '啟用' : '停用'}</Badge></td>
                      <td style={{ fontSize: 12 }}>{u.last_login_at ? formatDateTimeTaipei(u.last_login_at) : '尚未登入'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : tab === 'classrooms' ? (
        <div className="stack-6">
          <div className="grid-2">
            {classrooms.length === 0 ? (
              <EmptyState title="尚無班級資料" />
            ) : (
              classrooms.map((cls) => (
                <Card key={cls.id} className="stack-3">
                  <div className="row-between">
                    <div>
                      <h2 style={{ fontSize: 18, fontWeight: 700 }}>{cls.name}</h2>
                      <span className="text-muted" style={{ fontSize: 12.5 }}>{cls.age_group}</span>
                    </div>
                    <Badge tone="primary">{cls.student_count ?? 0} 位幼生</Badge>
                  </div>
                  <div className="row-wrap">
                    {(cls.teachers ?? []).map((te) => (
                      <Badge key={te.id} tone={te.is_lead ? 'success' : 'neutral'}>
                        {te.name || te.display_name}{te.is_lead ? '（主導師）' : ''}
                      </Badge>
                    ))}
                  </div>
                </Card>
              ))
            )}
          </div>

          <Card className="stack-4">
            <h2 style={{ fontSize: 18, fontWeight: 700 }}>幼生與監護人綁定（N:M · student_guardians）</h2>
            {students.length === 0 ? (
              <EmptyState title="尚無幼生資料" />
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>幼生姓名</th>
                      <th>班級</th>
                      <th>已綁定監護人</th>
                      <th>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {students.map((st) => (
                      <tr key={st.id}>
                        <td style={{ fontWeight: 600 }}>{st.full_name}</td>
                        <td>{st.classroom_name || '—'}</td>
                        <td>
                          {st.guardians?.length
                            ? st.guardians
                                .map((g) => `${g.display_name || g.full_name || g.email || g.user_id}（${g.relationship}）`)
                                .join('、')
                            : '尚未設定'}
                        </td>
                        <td>
                          <Button variant="soft" size="sm" onClick={() => openGuardianModal(st)}>
                            配置監護人
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      ) : (
        <Card className="stack-4">
          <div className="row" style={{ maxWidth: 320 }}>
            <TextInput
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              placeholder="篩選 action（例：TOUR_CONFIRMED）"
            />
          </div>
          {auditLogs.length === 0 ? (
            <EmptyState title="尚無稽核紀錄" />
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>時間</th>
                    <th>角色</th>
                    <th>操作者</th>
                    <th>動作</th>
                    <th>對象</th>
                  </tr>
                </thead>
                <tbody>
                  {auditLogs.map((log) => (
                    <tr key={log.id}>
                      <td className="mono" style={{ fontSize: 12 }}>{formatDateTimeTaipei(log.created_at)}</td>
                      <td><Badge tone="neutral">{log.actor_role}</Badge></td>
                      <td>{log.actor_name || 'system'}</td>
                      <td className="mono" style={{ fontWeight: 600 }}>{log.action}</td>
                      <td>{log.entity_type}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* Parent Invitation Modal */}
      <Modal
        open={inviteOpen}
        title="建立家長邀請連結（72 小時有效）"
        onClose={() => setInviteOpen(false)}
        footer={
          invResultToken ? (
            <Button variant="primary" onClick={() => setInviteOpen(false)}>完成</Button>
          ) : (
            <>
              <Button variant="secondary" onClick={() => setInviteOpen(false)}>取消</Button>
              <Button variant="primary" disabled={invSubmitting} onClick={() => void handleCreateInvite()}>
                {invSubmitting ? '建立中…' : '產生邀請碼並發送'}
              </Button>
            </>
          )
        }
      >
        {invResultToken ? (
          <Card warm className="stack-3">
            <strong>邀請已建立！</strong>
            <div className="mono" style={{ fontSize: 18, fontWeight: 700, color: 'var(--color-primary-dark)' }}>
              {invResultToken}
            </div>
            <p className="text-muted" style={{ fontSize: 13 }}>
              請家長前往 <code>/activate</code> 輸入代碼並設定密碼（連結 72 小時內有效）。
            </p>
          </Card>
        ) : (
          <div className="stack-4">
            <FieldWrapper id="inv-email" label="受邀家長 Email" required>
              <TextInput id="inv-email" type="email" value={invEmail} onChange={(e) => setInvEmail(e.target.value)} />
            </FieldWrapper>
            <div className="grid-2" style={{ gap: 12 }}>
              <FieldWrapper id="inv-name" label="家長姓名" required>
                <TextInput id="inv-name" value={invName} onChange={(e) => setInvName(e.target.value)} />
              </FieldWrapper>
              <FieldWrapper id="inv-rel" label="稱謂關係">
                <SelectInput id="inv-rel" value={invRel} onChange={(e) => setInvRel(e.target.value)}>
                  <option value="mother">媽媽 (mother)</option>
                  <option value="father">爸爸 (father)</option>
                  <option value="grandfather">祖父 (grandfather)</option>
                  <option value="grandmother">祖母 (grandmother)</option>
                  <option value="guardian">監護人 (guardian)</option>
                </SelectInput>
              </FieldWrapper>
            </div>
            <div className="stack-2">
              <span className="field__label">綁定幼生（N:M 可複選，支援雙寶家庭）*</span>
              {students.length === 0 ? (
                <p className="text-muted" style={{ fontSize: 12.5 }}>目前尚無幼生清單可供勾選。</p>
              ) : (
                <div className="chip-bar">
                  {students.map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      className={`chip${invStudentIds.includes(st.id) ? ' is-active' : ''}`}
                      onClick={() => toggleInvStudent(st.id)}
                    >
                      {st.full_name}{st.classroom_name ? `（${st.classroom_name}）` : ''}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Create student modal */}
      <Modal
        open={studentModalOpen}
        title="新增幼生與班級指派"
        onClose={() => setStudentModalOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setStudentModalOpen(false)}>取消</Button>
            <Button variant="primary" disabled={savingStudent} onClick={() => void handleCreateStudent()}>
              {savingStudent ? '儲存中…' : '建立幼生'}
            </Button>
          </>
        }
      >
        <div className="stack-4">
          <div className="grid-2" style={{ gap: 12 }}>
            <FieldWrapper id="st-name" label="幼生姓名" required>
              <TextInput id="st-name" value={stName} onChange={(e) => setStName(e.target.value)} />
            </FieldWrapper>
            <FieldWrapper id="st-nick" label="小名（選填）">
              <TextInput id="st-nick" value={stNickname} onChange={(e) => setStNickname(e.target.value)} />
            </FieldWrapper>
          </div>
          <div className="grid-2" style={{ gap: 12 }}>
            <FieldWrapper id="st-birth" label="出生日期" required>
              <TextInput id="st-birth" type="date" value={stBirth} onChange={(e) => setStBirth(e.target.value)} />
            </FieldWrapper>
            <FieldWrapper id="st-class" label="所屬班級" required>
              <SelectInput id="st-class" value={stClassId} onChange={(e) => setStClassId(e.target.value)}>
                {classrooms.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}（{c.age_group}）</option>
                ))}
              </SelectInput>
            </FieldWrapper>
          </div>
          <FieldWrapper id="st-allergy" label="過敏原提醒（選填）">
            <TextInput id="st-allergy" value={stAllergies} onChange={(e) => setStAllergies(e.target.value)} placeholder="例：花生、蝦蟹" />
          </FieldWrapper>
        </div>
      </Modal>
      {/* Guardian Binding Modal */}
      <Modal
        open={Boolean(guardianStudent)}
        title={guardianStudent ? `配置監護人 · ${guardianStudent.full_name}` : '配置監護人'}
        onClose={() => setGuardianStudent(null)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setGuardianStudent(null)}>取消</Button>
            <Button variant="primary" disabled={savingGuardians} onClick={() => void handleSaveGuardians()}>
              {savingGuardians ? '儲存中…' : '更新監護關聯'}
            </Button>
          </>
        }
      >
        <div className="stack-4">
          <div className="stack-2">
            <span className="field__label">已選擇的監護人（各自保留／編輯稱謂關係）</span>
            {selectedGuardians.length === 0 ? (
              <p className="text-muted" style={{ fontSize: 12.5 }}>尚未選擇任何監護人。</p>
            ) : (
              <div className="stack-2">
                {selectedGuardians.map((g) => (
                  <div
                    key={g.user_id}
                    className="row-between"
                    style={{
                      padding: '8px 10px',
                      borderRadius: 10,
                      border: '1px solid var(--color-border)',
                      background: 'var(--color-bg)',
                      gap: 10,
                    }}
                  >
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontWeight: 600, fontSize: 13.5 }} className="truncate">
                        {g.display_name || g.email || g.user_id}
                      </div>
                      {g.email ? (
                        <div className="text-muted mono truncate" style={{ fontSize: 11.5 }}>{g.email}</div>
                      ) : null}
                    </div>
                    <SelectInput
                      aria-label={`${g.display_name || g.user_id} 的稱謂關係`}
                      style={{ width: 150 }}
                      value={g.relationship}
                      onChange={(e) => updateGuardianRelationship(g.user_id, e.target.value)}
                    >
                      <option value="mother">媽媽 (mother)</option>
                      <option value="father">爸爸 (father)</option>
                      <option value="grandfather">祖父 (grandfather)</option>
                      <option value="grandmother">祖母 (grandmother)</option>
                      <option value="guardian">監護人 (guardian)</option>
                    </SelectInput>
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={() =>
                        setSelectedGuardians((prev) => prev.filter((item) => item.user_id !== g.user_id))
                      }
                    >
                      移除
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="stack-2">
            <span className="field__label">加入或切換家長帳號（N:M 可複選）</span>
            {parentUsers.length === 0 ? (
              <p className="text-muted" style={{ fontSize: 12.5 }}>目前尚無家長帳號可供勾選。</p>
            ) : (
              <div className="chip-bar">
                {parentUsers.map((pu) => {
                  const selected = selectedGuardians.some((g) => g.user_id === pu.id);
                  return (
                    <button
                      key={pu.id}
                      type="button"
                      className={`chip${selected ? ' is-active' : ''}`}
                      onClick={() => toggleGuardianUser(pu)}
                    >
                      {pu.full_name}（{pu.email}）
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </Modal>
    </div>
  );
}
