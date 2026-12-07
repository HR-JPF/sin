import React, { useEffect, useMemo, useState } from 'react';
import {
  Ban,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  KeyRound,
  Lock,
  MessageSquare,
  Plus,
  RotateCcw,
  Shield,
  SlidersHorizontal,
  Stamp,
  Trash2,
  Upload,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type {
  Department,
  DirectoryMember,
  EnvelopeVisibilityScope,
  MemberAdminInviteMeta,
  OfficialStamp,
  SignatureChangeRequest,
  UserRole,
} from '../types';
import { makeOfficialStampSvgDataUrl, ORG_ID } from '../data/seedData';
import {
  formatArabicDateTime,
  getDefaultEnvelopeVisibility,
  getEffectiveUserPermissions,
  getEnvelopeVisibilityLabel,
  getRoleLabel,
} from '../utils/workflow';

interface AdminPanelViewProps {
  adminUid: string;
  adminName: string;
  isFullAdmin: boolean;
  initialTab?: 'requests' | 'members' | 'permissions' | 'departments' | 'stamps';
  departments: Department[];
  directory: DirectoryMember[];
  adminInviteMeta: MemberAdminInviteMeta[];
  stamps: OfficialStamp[];
  signatureRequests: SignatureChangeRequest[];
  demoEnvelopesCount?: number;
  totalEnvelopesCount?: number;
  demoMembersCount?: number;
  whatsappLogsCount?: number;
  onPurgeDemoTransactions?: () => Promise<void> | void;
  onPurgeAllEnvelopes?: () => Promise<void> | void;
  onPurgeDemoMembers?: () => Promise<void> | void;
  onClearWhatsAppLogs?: () => Promise<void> | void;
  onDeleteMember?: (member: DirectoryMember) => Promise<void> | void;
  onReviewSignatureRequest: (
    req: SignatureChangeRequest,
    decision: 'approved' | 'rejected',
    adminNote: string
  ) => Promise<void> | void;
  onSaveDepartment: (dept: Department, isNew: boolean) => Promise<void> | void;
  onDeleteDepartment: (deptId: string) => Promise<void> | void;
  onSaveMember: (member: DirectoryMember, isNew: boolean) => Promise<void> | void;
  onCreateDirectMember: (payload: {
    name: string;
    roleTitle: string;
    employeeNumber?: string;
    departmentId: string;
    departmentName: string;
    role: UserRole;
    envelopeVisibility?: EnvelopeVisibilityScope;
    canManageMembers?: boolean;
    phone: string;
    email: string;
  }) => Promise<void>;
  onOpenMemberInviteModal: (member: DirectoryMember) => void;
  onToggleMemberSuspended: (member: DirectoryMember) => Promise<void> | void;
  onSaveStamp: (stamp: OfficialStamp, isNew: boolean) => Promise<void> | void;
  onDeleteStamp: (stampId: string) => Promise<void> | void;
}

type AdminTab = 'requests' | 'members' | 'permissions' | 'departments' | 'stamps';

type ConfirmCleanupAction =
  | { type: 'delete_member'; member: DirectoryMember }
  | { type: 'purge_demo_members' }
  | { type: 'purge_all_envelopes' }
  | { type: 'clear_whatsapp_logs' };

export function AdminPanelView({
  adminUid,
  adminName,
  isFullAdmin,
  initialTab,
  departments,
  directory,
  adminInviteMeta,
  stamps,
  signatureRequests,
  demoEnvelopesCount = 0,
  totalEnvelopesCount = 0,
  demoMembersCount = 0,
  whatsappLogsCount = 0,
  onPurgeDemoTransactions,
  onPurgeAllEnvelopes,
  onPurgeDemoMembers,
  onClearWhatsAppLogs,
  onDeleteMember,
  onReviewSignatureRequest,
  onSaveDepartment,
  onDeleteDepartment,
  onSaveMember,
  onCreateDirectMember,
  onOpenMemberInviteModal,
  onToggleMemberSuspended,
  onSaveStamp,
  onDeleteStamp,
}: AdminPanelViewProps) {
  const [tab, setTab] = useState<AdminTab>(isFullAdmin ? initialTab || 'members' : 'members');
  const [purgingDemo, setPurgingDemo] = useState(false);
  const [confirmAction, setConfirmAction] = useState<ConfirmCleanupAction | null>(null);
  const [executingConfirm, setExecutingConfirm] = useState(false);

  useEffect(() => {
    if (!isFullAdmin) {
      setTab('members');
    } else if (initialTab) {
      setTab(initialTab);
    }
  }, [isFullAdmin, initialTab]);
  const [adminNotes, setAdminNotes] = useState<Record<string, string>>({});
  const [copiedCodeMemberId, setCopiedCodeMemberId] = useState<string | null>(null);

  // Direct Member Account Provisioning Form (with auto-generated random temporary password)
  const [memberName, setMemberName] = useState('');
  const [memberTitle, setMemberTitle] = useState('');
  const [memberEmployeeNo, setMemberEmployeeNo] = useState('');
  const [memberDeptId, setMemberDeptId] = useState(departments[0]?.id || 'dept-ops');
  const [memberRole, setMemberRole] = useState<UserRole>('employee');
  const [memberVisibility, setMemberVisibility] = useState<EnvelopeVisibilityScope>('own');
  const [memberCanManage, setMemberCanManage] = useState(false);
  const [memberPhone, setMemberPhone] = useState('+9665');
  const [memberEmail, setMemberEmail] = useState('');
  const [creatingMember, setCreatingMember] = useState(false);
  const [memberFormError, setMemberFormError] = useState<string | null>(null);

  // New Department Form
  const [deptName, setDeptName] = useState('');
  const [deptCode, setDeptCode] = useState('');
  const [deptManager, setDeptManager] = useState('');

  // New Stamp Form
  const [stampName, setStampName] = useState('');
  const [stampSubtitle, setStampSubtitle] = useState('شركة آفاق الأعمال · رسمي');
  const [stampColor, setStampColor] = useState('#0F766E');
  const [stampDeptId, setStampDeptId] = useState<string>('all');
  const [stampAllowedRoles, setStampAllowedRoles] = useState<UserRole[]>([
    'admin',
    'manager',
    'supervisor',
  ]);
  const [stampCustomImage, setStampCustomImage] = useState<string | null>(null);

  const pendingRequests = signatureRequests.filter((r) => r.status === 'pending');

  const metaByMemberId = useMemo(() => {
    const map = new Map<string, MemberAdminInviteMeta>();
    for (const meta of adminInviteMeta) {
      map.set(meta.memberId, meta);
    }
    return map;
  }, [adminInviteMeta]);

  const handleCreateMember = async (e: React.FormEvent) => {
    e.preventDefault();
    setMemberFormError(null);
    if (!memberName.trim()) {
      setMemberFormError('يرجى إدخال الاسم الكامل للعضو.');
      return;
    }
    const digitsOnly = memberPhone.replace(/\D/g, '');
    if (digitsOnly.length < 9) {
      setMemberFormError('يرجى إدخال رقم جوال صحيح (9 أرقام على الأقل) لإرسال كلمة المرور عبر واتساب.');
      return;
    }
    const cleanEmail = memberEmail.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setMemberFormError('يرجى إدخال بريد إلكتروني صحيح لإنشاء حساب الدخول للموظف.');
      return;
    }

    const dept = departments.find((d) => d.id === memberDeptId) || departments[0];
    setCreatingMember(true);
    try {
      await onCreateDirectMember({
        name: memberName.trim(),
        roleTitle: memberTitle.trim() || getRoleLabel(memberRole),
        employeeNumber: memberEmployeeNo.trim() || undefined,
        departmentId: dept?.id || 'dept-ops',
        departmentName: dept?.name || 'العمليات وتقنية المعلومات',
        role: isFullAdmin ? memberRole : memberRole === 'admin' ? 'manager' : memberRole,
        envelopeVisibility: isFullAdmin
          ? memberVisibility
          : memberVisibility === 'all'
          ? 'department'
          : memberVisibility,
        canManageMembers: isFullAdmin ? memberCanManage : false,
        phone: memberPhone.trim(),
        email: cleanEmail,
      });
      setMemberName('');
      setMemberTitle('');
      setMemberEmployeeNo('');
      setMemberPhone('+9665');
      setMemberEmail('');
      setMemberRole('employee');
      setMemberVisibility('own');
      setMemberCanManage(false);
    } catch (err) {
      setMemberFormError(
        err instanceof Error ? err.message : 'تعذر إنشاء حساب العضو. يرجى التحقق من البريد الإلكتروني.'
      );
    } finally {
      setCreatingMember(false);
    }
  };

  const handleCopyCode = async (memberId: string, code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCodeMemberId(memberId);
      setTimeout(
        () => setCopiedCodeMemberId((prev) => (prev === memberId ? null : prev)),
        2000
      );
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleCreateDepartment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deptName.trim() || !deptCode.trim()) return;
    const now = new Date().toISOString();
    await onSaveDepartment(
      {
        id: `dept-${Date.now()}`,
        orgId: ORG_ID,
        name: deptName.trim(),
        code: deptCode.trim().toUpperCase(),
        managerName: deptManager.trim() || undefined,
        createdAt: now,
        updatedAt: now,
      },
      true
    );
    setDeptName('');
    setDeptCode('');
    setDeptManager('');
  };

  const handleToggleStampRole = (role: UserRole) => {
    setStampAllowedRoles((prev) =>
      prev.includes(role) ? prev.filter((r) => r !== role) : [...prev, role]
    );
  };

  const handleStampFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setStampCustomImage(String(reader.result));
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleCreateStamp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stampName.trim()) return;
    const dept = departments.find((d) => d.id === stampDeptId);
    const now = new Date().toISOString();
    const imageUrl =
      stampCustomImage || makeOfficialStampSvgDataUrl(stampName.trim(), stampSubtitle.trim(), stampColor);
    await onSaveStamp(
      {
        id: `stamp-${Date.now()}`,
        orgId: ORG_ID,
        name: stampName.trim(),
        departmentId: stampDeptId === 'all' ? 'all' : dept?.id || 'all',
        departmentName: stampDeptId === 'all' ? 'عام (جميع الإدارات)' : dept?.name || 'عام',
        imageUrl,
        allowedRoles: stampAllowedRoles.length > 0 ? stampAllowedRoles : ['admin'],
        allowedMemberIds: [],
        createdAt: now,
        updatedAt: now,
      },
      true
    );
    setStampName('');
    setStampCustomImage(null);
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-[1360px] mx-auto space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
            {isFullAdmin ? 'لوحة تحكم الأعضاء والإدارات' : 'إدارة الأعضاء وإضافة الحسابات'}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            {isFullAdmin
              ? 'إنشاء حسابات الموظفين بكلمة مرور مؤقتة عشوائية عبر واتساب، اعتماد التوقيعات الثابتة، وتفويض صلاحية إضافة الأعضاء.'
              : 'مفوّض من مدير النظام لإنشاء حسابات الموظفين وإرسال كلمات المرور المؤقتة عبر واتساب.'}
          </p>
        </div>
        <div className="text-xs text-slate-500 flex items-center gap-2">
          <Shield className="h-4 w-4 text-[#0F766E]" />
          <span>{isFullAdmin ? `المسؤول: ${adminName}` : `مفوّض الإدارة: ${adminName}`}</span>
        </div>
      </div>

      {/* Prominent Pending Signature Approval Alert Banner (Full Admin) */}
      {isFullAdmin && pendingRequests.length > 0 && tab !== 'requests' && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-amber-950">
            <Clock className="h-4 w-4 text-amber-700 shrink-0" />
            <span>
              يوجد <span className="font-bold">{pendingRequests.length}</span> طلب اعتماد توقيع
              ثابت مرفوع من الموظفين بانتظار موافقتك.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setTab('requests')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
          >
            <Check className="h-3.5 w-3.5" />
            <span>مراجعة واعتماد التواقيع الآن</span>
          </button>
        </div>
      )}

      {/* Tabs */}
      {isFullAdmin && (
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-200/70 w-fit max-w-full overflow-x-auto">
          {(
            [
              { id: 'members', label: 'الأعضاء والحسابات', icon: Users, count: directory.length },
              {
                id: 'permissions',
                label: 'التحكم بالصلاحيات',
                icon: SlidersHorizontal,
                count: directory.length,
              },
              {
                id: 'requests',
                label: 'طلبات اعتماد التوقيع',
                icon: Lock,
                count: pendingRequests.length,
              },
              { id: 'departments', label: 'الإدارات', icon: Building2, count: departments.length },
              { id: 'stamps', label: 'الأختام الرسمية', icon: Stamp, count: stamps.length },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const highlightPending = t.id === 'requests' && pendingRequests.length > 0;
            return (
              <button
                key={t.id}
                type="button"
                data-testid={`admin-tab-${t.id}`}
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  tab === t.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : highlightPending
                    ? 'text-amber-800 bg-amber-100/70 hover:bg-amber-100'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{t.label}</span>
                <span
                  className={`font-mono text-[11px] tabular-nums ${
                    highlightPending ? 'text-amber-800 font-bold' : 'text-slate-500'
                  }`}
                >
                  {t.count}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* TAB 1: Signature Approval & Change Requests */}
      {isFullAdmin && tab === 'requests' && (
        <section className="space-y-4">
          {signatureRequests.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-2">
              <CheckCircle2 className="h-8 w-8 text-emerald-500 mx-auto" />
              <div className="text-sm font-bold text-slate-900">لا توجد طلبات توقيع معلّقة</div>
              <p className="text-xs text-slate-500">
                عندما يرفع أي موظف توقيعه الثابت عند التفعيل أو يطلب تغييره سيظهر هنا للمراجعة والاعتماد.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {signatureRequests.map((req) => (
                <div
                  key={req.id}
                  className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-sm font-bold text-slate-900">{req.userName}</div>
                      <div className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5">
                        <span>{req.departmentName || 'الإدارة'}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {req.requestType === 'initial' ? 'تسجيل توقيع لأول مرة' : 'طلب تغيير توقيع'}
                        </span>
                      </div>
                    </div>
                    <span
                      className={`text-xs font-bold ${
                        req.status === 'pending'
                          ? 'text-amber-700'
                          : req.status === 'approved'
                          ? 'text-emerald-700'
                          : 'text-rose-700'
                      }`}
                    >
                      {req.status === 'pending'
                        ? 'بانتظار القرار'
                        : req.status === 'approved'
                        ? 'تم الاعتماد'
                        : 'مرفوض'}
                    </span>
                  </div>

                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-center">
                    <img
                      src={req.proposedSignatureUrl}
                      alt={`التوقيع المقترح من ${req.userName}`}
                      className="max-h-24 mx-auto object-contain"
                    />
                  </div>

                  {req.reason && (
                    <div className="text-xs text-slate-700 bg-slate-50 rounded-lg px-3 py-2 border border-slate-200">
                      <span className="font-semibold text-slate-900">السبب: </span>
                      {req.reason}
                    </div>
                  )}

                  {req.status === 'pending' ? (
                    <div className="space-y-2.5 pt-1">
                      <input
                        type="text"
                        aria-label={`ملاحظة مدير النظام لطلب ${req.userName}`}
                        value={adminNotes[req.id] || ''}
                        onChange={(e) =>
                          setAdminNotes((prev) => ({ ...prev, [req.id]: e.target.value }))
                        }
                        placeholder="ملاحظة الاعتماد أو سبب الرفض (اختياري)..."
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#0F766E] focus:outline-none"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            onReviewSignatureRequest(
                              req,
                              'approved',
                              adminNotes[req.id] || 'تم اعتماد التوقيع الثابت وتفعيله.'
                            )
                          }
                          className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0F766E] hover:bg-[#0D5C56] px-3 py-2 text-xs font-semibold text-white cursor-pointer"
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>اعتماد وتفعيل التوقيع</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onReviewSignatureRequest(
                              req,
                              'rejected',
                              adminNotes[req.id] || 'يرجى إعادة رفع توقيع واضح مطابق للهوية.'
                            )
                          }
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 px-3 py-2 text-xs font-semibold text-rose-700 cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                          <span>رفض</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="text-[11px] text-slate-500 flex items-center justify-between pt-2 border-t border-slate-100">
                      <span>تمت المراجعة بواسطة {req.reviewedBy || adminName}</span>
                      <span className="font-mono tabular-nums">
                        {formatArabicDateTime(req.updatedAt)}
                      </span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* TAB 2: Direct Member Account Provisioning, Temp Password & RBAC */}
      {tab === 'members' && (
        <div className="space-y-6">
          {/* Direct Account Creation Card */}
          <form
            onSubmit={handleCreateMember}
            className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <UserPlus className="h-4 w-4 text-[#0F766E]" />
                  <span>إنشاء حساب عضو جديد وتوليد كلمة مرور مؤقتة</span>
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  يُنشئ النظام الحساب فوراً مع كلمة مرور عشوائية تُرسل للعضو عبر واتساب، ويُجبر على تغييرها عند أول تسجيل دخول.
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 bg-slate-100 rounded-lg px-2.5 py-1">
                <KeyRound className="h-3.5 w-3.5 text-[#0F766E]" />
                <span>التسجيل مغلق — عبر الإدارة والمفوّضين فقط</span>
              </span>
            </div>

            {memberFormError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                {memberFormError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
              <div className="space-y-1 lg:col-span-2">
                <label htmlFor="new-member-name" className="block text-[11px] font-semibold text-slate-600">
                  الاسم الكامل <span className="text-rose-600">*</span>
                </label>
                <input
                  id="new-member-name"
                  type="text"
                  required
                  value={memberName}
                  onChange={(e) => setMemberName(e.target.value)}
                  placeholder="مثال: عبدالعزيز بن فهد القحطاني"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-[#0F766E] focus:outline-none"
                />
              </div>

              <div className="space-y-1 lg:col-span-2">
                <label htmlFor="new-member-title" className="block text-[11px] font-semibold text-slate-600">
                  المسمى الوظيفي
                </label>
                <input
                  id="new-member-title"
                  type="text"
                  value={memberTitle}
                  onChange={(e) => setMemberTitle(e.target.value)}
                  placeholder="مثال: مشرف عمليات المشتريات"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-[#0F766E] focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="new-member-dept" className="block text-[11px] font-semibold text-slate-600">
                  الإدارة
                </label>
                <select
                  id="new-member-dept"
                  value={memberDeptId}
                  onChange={(e) => setMemberDeptId(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs focus:border-[#0F766E] focus:outline-none"
                >
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.code})
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label htmlFor="new-member-role" className="block text-[11px] font-semibold text-slate-600">
                  الصلاحية
                </label>
                <select
                  id="new-member-role"
                  value={memberRole}
                  onChange={(e) => {
                    const nextRole = e.target.value as UserRole;
                    setMemberRole(nextRole);
                    setMemberVisibility(getDefaultEnvelopeVisibility(nextRole));
                  }}
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs focus:border-[#0F766E] focus:outline-none"
                >
                  <option value="employee">موظف</option>
                  <option value="supervisor">مشرف</option>
                  <option value="manager">مدير إدارة</option>
                </select>
              </div>

              <div className="space-y-1 lg:col-span-2">
                <label htmlFor="new-member-phone" className="block text-[11px] font-semibold text-slate-600">
                  رقم الجوال (واتساب) <span className="text-rose-600">*</span>
                </label>
                <input
                  id="new-member-phone"
                  type="tel"
                  dir="ltr"
                  required
                  value={memberPhone}
                  onChange={(e) => setMemberPhone(e.target.value)}
                  placeholder="+9665XXXXXXXX"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs font-mono focus:border-[#0F766E] focus:outline-none"
                />
              </div>

              <div className="space-y-1 lg:col-span-2">
                <label htmlFor="new-member-email" className="block text-[11px] font-semibold text-slate-600">
                  البريد الإلكتروني (للدخول) <span className="text-rose-600">*</span>
                </label>
                <input
                  id="new-member-email"
                  type="email"
                  dir="ltr"
                  required
                  value={memberEmail}
                  onChange={(e) => setMemberEmail(e.target.value)}
                  placeholder="name@company.com"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-[#0F766E] focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="new-member-empno" className="block text-[11px] font-semibold text-slate-600">
                  الرقم الوظيفي
                </label>
                <input
                  id="new-member-empno"
                  type="text"
                  dir="ltr"
                  value={memberEmployeeNo}
                  onChange={(e) => setMemberEmployeeNo(e.target.value)}
                  placeholder="EMP-1088"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs font-mono focus:border-[#0F766E] focus:outline-none"
                />
              </div>

              <div className="flex items-end">
                <button
                  type="submit"
                  disabled={creatingMember}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0F766E] hover:bg-[#0D5C56] disabled:opacity-50 px-3 py-2 text-xs font-semibold text-white cursor-pointer"
                >
                  <UserPlus className="h-3.5 w-3.5 shrink-0" />
                  <span>{creatingMember ? 'جاري الإنشاء...' : 'إنشاء الحساب'}</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-slate-100">
              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                  <span className="font-semibold text-slate-600">نطاق رؤية المعاملات:</span>
                  <select
                    aria-label="نطاق رؤية المعاملات للعضو الجديد"
                    value={memberVisibility}
                    onChange={(e) => setMemberVisibility(e.target.value as EnvelopeVisibilityScope)}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-[#0F766E] focus:outline-none"
                  >
                    <option value="own">معاملاته فقط (الافتراضي للموظف)</option>
                    <option value="department">معاملات إدارته فقط</option>
                    {isFullAdmin && <option value="all">جميع معاملات المنشأة</option>}
                  </select>
                </label>

                {isFullAdmin && (
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={memberCanManage}
                      onChange={(e) => setMemberCanManage(e.target.checked)}
                      className="h-3.5 w-3.5 accent-[#0F766E]"
                    />
                    <span>منح صلاحية إضافة أعضاء جدد</span>
                  </label>
                )}
              </div>
            </div>
          </form>

          {/* Optional 1-click Demo Members Cleanup Strip (Full Admin Only) */}
          {isFullAdmin && demoMembersCount > 0 && onPurgeDemoMembers && (
            <div className="rounded-xl border border-rose-200 bg-rose-50/70 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-rose-900">
                يوجد <strong className="font-mono tabular-nums">{demoMembersCount}</strong> أعضاء
                تجريبيين افتراضيين في الدليل. يمكنك حذفهم جميعاً دفعة واحدة أو حذف كل عضو بشكل فردي.
              </div>
              <button
                type="button"
                data-testid="purge-demo-members-btn"
                onClick={() => setConfirmAction({ type: 'purge_demo_members' })}
                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer whitespace-nowrap"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>حذف الأعضاء التجريبيين ({demoMembersCount})</span>
              </button>
            </div>
          )}

          {/* Full-width Members Directory Table */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
                    <th className="py-3 px-4">العضو</th>
                    <th className="py-3 px-3">الإدارة</th>
                    <th className="py-3 px-3">الصلاحية والتفويض</th>
                    <th className="py-3 px-3">حالة الحساب وكلمة المرور</th>
                    <th className="py-3 px-3">التوقيع الثابت</th>
                    <th className="py-3 px-4 text-left">إجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {directory.map((m) => {
                    const meta = metaByMemberId.get(m.memberId);
                    const acctStatus = m.accountStatus || 'active';
                    const isSelf = m.uid === adminUid || m.memberId === adminUid;
                    const emailDisplay = meta?.email || m.email || '';
                    const pendingTempPassword = m.mustChangePassword ? meta?.tempPassword : undefined;
                    return (
                      <tr
                        key={m.memberId}
                        data-testid={`admin-member-row-${m.name}`}
                        className={`hover:bg-slate-50/70 ${
                          acctStatus === 'suspended' ? 'opacity-65 bg-rose-50/20' : ''
                        }`}
                      >
                        <td className="py-3 px-4">
                          <div className="font-bold text-slate-900">{m.name}</div>
                          <div className="text-[11px] text-slate-500">{m.roleTitle}</div>
                          {(m.employeeNumber || emailDisplay) && (
                            <div className="text-[10px] text-slate-400 font-mono mt-0.5 truncate max-w-[190px]">
                              {m.employeeNumber ? `#${m.employeeNumber}` : ''}
                              {m.employeeNumber && emailDisplay ? ' · ' : ''}
                              {emailDisplay}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          {isFullAdmin ? (
                            <select
                              aria-label={`إدارة ${m.name}`}
                              value={m.departmentId}
                              onChange={(e) => {
                                const dept = departments.find((d) => d.id === e.target.value);
                                if (dept) {
                                  onSaveMember(
                                    { ...m, departmentId: dept.id, departmentName: dept.name },
                                    false
                                  );
                                }
                              }}
                              className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] max-w-[150px]"
                            >
                              {departments.map((d) => (
                                <option key={d.id} value={d.id}>
                                  {d.name}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="text-[11px] text-slate-700">{m.departmentName}</span>
                          )}
                        </td>
                        <td className="py-3 px-3 space-y-1.5">
                          {isFullAdmin ? (
                            <>
                              <select
                                aria-label={`صلاحية ${m.name}`}
                                value={m.role}
                                onChange={(e) =>
                                  onSaveMember({ ...m, role: e.target.value as UserRole }, false)
                                }
                                className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold"
                              >
                                <option value="employee">{getRoleLabel('employee')}</option>
                                <option value="supervisor">{getRoleLabel('supervisor')}</option>
                                <option value="manager">{getRoleLabel('manager')}</option>
                                <option value="admin">{getRoleLabel('admin')}</option>
                              </select>
                              {m.role !== 'admin' && (
                                <label className="flex items-center gap-1.5 text-[10px] text-slate-600 cursor-pointer whitespace-nowrap">
                                  <input
                                    type="checkbox"
                                    aria-label={`منح ${m.name} صلاحية إضافة الأعضاء`}
                                    checked={Boolean(m.canManageMembers)}
                                    onChange={(e) =>
                                      onSaveMember(
                                        { ...m, canManageMembers: e.target.checked },
                                        false
                                      )
                                    }
                                    className="h-3 w-3 accent-[#0F766E]"
                                  />
                                  <span>صلاحية إضافة أعضاء</span>
                                </label>
                              )}
                            </>
                          ) : (
                            <span className="text-[11px] font-semibold text-slate-800">
                              {getRoleLabel(m.role)}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          {acctStatus === 'suspended' ? (
                            <span className="text-[11px] font-bold text-rose-700">موقوف مؤقتاً</span>
                          ) : m.mustChangePassword ? (
                            <div className="space-y-1">
                              <div className="text-[11px] font-semibold text-amber-700">
                                بانتظار تغيير كلمة المرور
                              </div>
                              {pendingTempPassword && (
                                <button
                                  type="button"
                                  onClick={() => handleCopyCode(m.memberId, pendingTempPassword)}
                                  title="نسخ كلمة المرور المؤقتة"
                                  className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 px-1.5 py-0.5 text-[11px] font-mono font-bold text-slate-800 cursor-pointer"
                                >
                                  <span className="text-[10px] font-sans font-normal text-slate-500">
                                    مؤقتة:
                                  </span>
                                  <span dir="ltr">{pendingTempPassword}</span>
                                  {copiedCodeMemberId === m.memberId ? (
                                    <Check className="h-3 w-3 text-emerald-600" />
                                  ) : (
                                    <Copy className="h-3 w-3 text-slate-400" />
                                  )}
                                </button>
                              )}
                            </div>
                          ) : (
                            <span className="text-[11px] font-semibold text-emerald-700">نشط</span>
                          )}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          {m.signatureStatus === 'approved' ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                              <Lock className="h-3 w-3" /> معتمد
                            </span>
                          ) : m.signatureStatus === 'pending_approval' ? (
                            isFullAdmin ? (
                              <button
                                type="button"
                                onClick={() => setTab('requests')}
                                className="inline-flex items-center gap-1 text-amber-700 hover:text-amber-900 font-semibold underline cursor-pointer"
                              >
                                <Clock className="h-3 w-3" /> بانتظار الاعتماد (اعتماد الآن)
                              </button>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-amber-700 font-semibold">
                                <Clock className="h-3 w-3" /> بانتظار الاعتماد
                              </span>
                            )
                          ) : (
                            <span className="text-slate-400">غير مسجل</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-left whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onOpenMemberInviteModal(m)}
                              className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-800 cursor-pointer"
                            >
                              <MessageSquare className="h-3.5 w-3.5" />
                              <span>إرسال واتساب</span>
                            </button>
                            {isFullAdmin && !isSelf && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => onToggleMemberSuspended(m)}
                                  title={acctStatus === 'suspended' ? 'إعادة تفعيل الحساب' : 'إيقاف الحساب مؤقتاً'}
                                  aria-label={
                                    acctStatus === 'suspended'
                                      ? `إعادة تفعيل حساب ${m.name}`
                                      : `إيقاف حساب ${m.name}`
                                  }
                                  className={`p-1.5 rounded-md border cursor-pointer ${
                                    acctStatus === 'suspended'
                                      ? 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                                      : 'border-slate-200 text-slate-500 hover:text-amber-700 hover:border-amber-200 hover:bg-amber-50'
                                  }`}
                                >
                                  {acctStatus === 'suspended' ? (
                                    <UserCheck className="h-3.5 w-3.5" />
                                  ) : (
                                    <Ban className="h-3.5 w-3.5" />
                                  )}
                                </button>
                                {onDeleteMember && (
                                  <button
                                    type="button"
                                    data-testid={`delete-member-${m.memberId}`}
                                    onClick={() => setConfirmAction({ type: 'delete_member', member: m })}
                                    title="حذف العضو نهائياً"
                                    aria-label={`حذف العضو ${m.name}`}
                                    className="p-1.5 rounded-md border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB: Full Permissions Control Matrix (Full Admin Only) */}
      {isFullAdmin && tab === 'permissions' && (
        <div className="space-y-6">
          {/* Role Visibility Summary Strip */}
          <section className="grid grid-cols-1 md:grid-cols-3 gap-px bg-slate-200 border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-4 bg-white">
              <div className="text-xs font-bold text-slate-900">موظف (الافتراضي)</div>
              <div className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                يرى <strong>معاملاته فقط</strong> (التي أنشأها أو التي يكون فيها موقّعاً أو نسخة اطلاع
                أو مفوّضاً عنها).
              </div>
            </div>
            <div className="p-4 bg-white">
              <div className="text-xs font-bold text-slate-900">مشرف / مدير إدارة</div>
              <div className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                يرى <strong>معاملات إدارته فقط</strong> مع إمكانية إدارة القوالب ومسارات الاعتماد.
              </div>
            </div>
            <div className="p-4 bg-white">
              <div className="text-xs font-bold text-[#0F766E]">مدير النظام</div>
              <div className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                يرى <strong>جميع معاملات المنشأة</strong> ويملك تحكماً كاملاً بالصلاحيات وتخصيص
                نطاق الرؤية وحذف المعاملات التجريبية.
              </div>
            </div>
          </section>

          {/* Per-Member Permissions Matrix */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <SlidersHorizontal className="h-4 w-4 text-[#0F766E]" />
                  <span>مصفوفة التحكم بصلاحيات الأعضاء ونطاق رؤية المعاملات</span>
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  تُطبَّق جميع التعديلات فوراً على مستوى قاعدة البيانات والواجهة لكل عضو.
                </p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table
                data-testid="admin-permissions-table"
                className="w-full text-right border-collapse text-xs"
              >
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
                    <th className="py-3 px-4">العضو والإدارة</th>
                    <th className="py-3 px-3">الدور الوظيفي</th>
                    <th className="py-3 px-3">نطاق رؤية المعاملات</th>
                    <th className="py-3 px-2 text-center">إنشاء معاملات</th>
                    <th className="py-3 px-2 text-center">إدارة القوالب</th>
                    <th className="py-3 px-2 text-center">مسارات الاعتماد</th>
                    <th className="py-3 px-2 text-center">إضافة أعضاء</th>
                    <th className="py-3 px-4 text-left">الأمان وكلمة المرور</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {directory.map((m) => {
                    const perms = getEffectiveUserPermissions(m);
                    const isSelf = m.uid === adminUid || m.memberId === adminUid;
                    const isMemberAdmin = m.role === 'admin';
                    return (
                      <tr
                        key={m.memberId}
                        data-testid={`perm-row-${m.name}`}
                        className="hover:bg-slate-50/70"
                      >
                        <td className="py-3 px-4">
                          <div className="font-bold text-slate-900">{m.name}</div>
                          <div className="text-[11px] text-slate-500">{m.departmentName}</div>
                        </td>
                        <td className="py-3 px-3">
                          <select
                            aria-label={`دور ${m.name}`}
                            disabled={isSelf}
                            value={m.role}
                            onChange={(e) => {
                              const nextRole = e.target.value as UserRole;
                              const nextLeader =
                                nextRole === 'admin' ||
                                nextRole === 'manager' ||
                                nextRole === 'supervisor';
                              onSaveMember(
                                {
                                  ...m,
                                  role: nextRole,
                                  envelopeVisibility: getDefaultEnvelopeVisibility(nextRole),
                                  canManageTemplates: nextLeader,
                                  canManageWorkflows: nextLeader,
                                  canManageMembers: nextRole === 'admin' ? true : m.canManageMembers,
                                },
                                false
                              );
                            }}
                            className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold disabled:opacity-60"
                          >
                            <option value="employee">{getRoleLabel('employee')}</option>
                            <option value="supervisor">{getRoleLabel('supervisor')}</option>
                            <option value="manager">{getRoleLabel('manager')}</option>
                            <option value="admin">{getRoleLabel('admin')}</option>
                          </select>
                        </td>
                        <td className="py-3 px-3">
                          <select
                            aria-label={`نطاق رؤية معاملات ${m.name}`}
                            disabled={isMemberAdmin}
                            value={perms.envelopeVisibility}
                            onChange={(e) =>
                              onSaveMember(
                                {
                                  ...m,
                                  envelopeVisibility: e.target.value as EnvelopeVisibilityScope,
                                },
                                false
                              )
                            }
                            className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium disabled:bg-slate-50 disabled:text-slate-500"
                          >
                            <option value="own">{getEnvelopeVisibilityLabel('own')}</option>
                            <option value="department">
                              {getEnvelopeVisibilityLabel('department')}
                            </option>
                            <option value="all">{getEnvelopeVisibilityLabel('all')}</option>
                          </select>
                        </td>
                        <td className="py-3 px-2 text-center">
                          <input
                            type="checkbox"
                            aria-label={`سماح ${m.name} بإنشاء المعاملات`}
                            disabled={isMemberAdmin}
                            checked={perms.canCreateEnvelopes}
                            onChange={(e) =>
                              onSaveMember({ ...m, canCreateEnvelopes: e.target.checked }, false)
                            }
                            className="h-4 w-4 accent-[#0F766E] cursor-pointer disabled:opacity-60"
                          />
                        </td>
                        <td className="py-3 px-2 text-center">
                          <input
                            type="checkbox"
                            aria-label={`سماح ${m.name} بإدارة القوالب`}
                            disabled={isMemberAdmin}
                            checked={perms.canManageTemplates}
                            onChange={(e) =>
                              onSaveMember({ ...m, canManageTemplates: e.target.checked }, false)
                            }
                            className="h-4 w-4 accent-[#0F766E] cursor-pointer disabled:opacity-60"
                          />
                        </td>
                        <td className="py-3 px-2 text-center">
                          <input
                            type="checkbox"
                            aria-label={`سماح ${m.name} بإدارة مسارات الاعتماد`}
                            disabled={isMemberAdmin}
                            checked={perms.canManageWorkflows}
                            onChange={(e) =>
                              onSaveMember({ ...m, canManageWorkflows: e.target.checked }, false)
                            }
                            className="h-4 w-4 accent-[#0F766E] cursor-pointer disabled:opacity-60"
                          />
                        </td>
                        <td className="py-3 px-2 text-center">
                          <input
                            type="checkbox"
                            aria-label={`سماح ${m.name} بإضافة الأعضاء`}
                            disabled={isMemberAdmin}
                            checked={perms.canManageMembers}
                            onChange={(e) =>
                              onSaveMember({ ...m, canManageMembers: e.target.checked }, false)
                            }
                            className="h-4 w-4 accent-[#0F766E] cursor-pointer disabled:opacity-60"
                          />
                        </td>
                        <td className="py-3 px-4 text-left whitespace-nowrap">
                          {isSelf ? (
                            <span className="text-[11px] text-slate-400">حسابك الحالي</span>
                          ) : m.mustChangePassword ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700">
                              <KeyRound className="h-3.5 w-3.5" />
                              مُلزم بالتغيير عند الدخول
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                onSaveMember({ ...m, mustChangePassword: true }, false)
                              }
                              className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 hover:bg-amber-100 px-2.5 py-1 text-[11px] font-semibold text-amber-800 cursor-pointer"
                            >
                              <RotateCcw className="h-3 w-3" />
                              <span>إلزام بتغيير كلمة المرور</span>
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* Production Readiness: Admin Data Cleanup & Reset Tools */}
          {(onPurgeDemoTransactions || onPurgeAllEnvelopes || onPurgeDemoMembers || onClearWhatsAppLogs) && (
            <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  تنظيف وإدارة بيانات المنصة قبل التشغيل الفعلي
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  احذف البيانات التجريبية أو نظّف المعاملات والأعضاء التجريبيين وسجل الواتساب بضغطة زر.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {/* Transactions Cleanup */}
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 flex flex-col justify-between gap-3">
                  <div>
                    <div className="text-xs font-bold text-slate-900">المعاملات والملفات</div>
                    <div className="text-[11px] text-slate-500 mt-1">
                      الإجمالي الحالي: <strong className="font-mono text-slate-800">{totalEnvelopesCount}</strong>
                      {demoEnvelopesCount > 0 ? ` (منها ${demoEnvelopesCount} تجريبية)` : ' · لا توجد معاملات تجريبية'}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {demoEnvelopesCount > 0 && onPurgeDemoTransactions && (
                      <button
                        type="button"
                        disabled={purgingDemo}
                        onClick={async () => {
                          setPurgingDemo(true);
                          try {
                            await onPurgeDemoTransactions();
                          } finally {
                            setPurgingDemo(false);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-50 px-3 py-1.5 text-[11px] font-semibold text-white cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>
                          {purgingDemo
                            ? 'جاري الحذف...'
                            : `حذف المعاملات التجريبية (${demoEnvelopesCount})`}
                        </span>
                      </button>
                    )}
                    {totalEnvelopesCount > 0 && onPurgeAllEnvelopes && (
                      <button
                        type="button"
                        onClick={() => setConfirmAction({ type: 'purge_all_envelopes' })}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white hover:bg-rose-50 px-3 py-1.5 text-[11px] font-semibold text-rose-700 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>حذف جميع المعاملات ({totalEnvelopesCount})</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Demo Members Cleanup */}
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 flex flex-col justify-between gap-3">
                  <div>
                    <div className="text-xs font-bold text-slate-900">الأعضاء التجريبيون</div>
                    <div className="text-[11px] text-slate-500 mt-1">
                      {demoMembersCount > 0
                        ? `يوجد ${demoMembersCount} أعضاء تجريبيين في الدليل.`
                        : 'لا يوجد أعضاء تجريبيون افتراضيون حالياً.'}
                    </div>
                  </div>
                  {demoMembersCount > 0 && onPurgeDemoMembers && (
                    <button
                      type="button"
                      onClick={() => setConfirmAction({ type: 'purge_demo_members' })}
                      className="w-fit inline-flex items-center gap-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 px-3 py-1.5 text-[11px] font-semibold text-white cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>حذف الأعضاء التجريبيين ({demoMembersCount})</span>
                    </button>
                  )}
                </div>

                {/* WhatsApp Logs Cleanup */}
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 flex flex-col justify-between gap-3">
                  <div>
                    <div className="text-xs font-bold text-slate-900">سجل إشعارات الواتساب</div>
                    <div className="text-[11px] text-slate-500 mt-1">
                      عدد السجلات الحالية: <strong className="font-mono text-slate-800">{whatsappLogsCount}</strong>
                    </div>
                  </div>
                  {whatsappLogsCount > 0 && onClearWhatsAppLogs && (
                    <button
                      type="button"
                      onClick={() => setConfirmAction({ type: 'clear_whatsapp_logs' })}
                      className="w-fit inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white hover:bg-rose-50 px-3 py-1.5 text-[11px] font-semibold text-rose-700 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>مسح سجل الواتساب ({whatsappLogsCount})</span>
                    </button>
                  )}
                </div>
              </div>
            </section>
          )}
        </div>
      )}

      {/* TAB 3: Departments */}
      {isFullAdmin && tab === 'departments' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form
            onSubmit={handleCreateDepartment}
            className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 h-fit"
          >
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Plus className="h-4 w-4 text-[#0F766E]" />
              <span>إضافة إدارة جديدة</span>
            </h2>
            <input
              type="text"
              required
              value={deptName}
              onChange={(e) => setDeptName(e.target.value)}
              placeholder="اسم الإدارة (مثال: إدارة المشاريع)"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-[#0F766E] focus:outline-none"
            />
            <input
              type="text"
              required
              dir="ltr"
              value={deptCode}
              onChange={(e) => setDeptCode(e.target.value)}
              placeholder="الرمز (مثال: PMO)"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs font-mono focus:border-[#0F766E] focus:outline-none"
            />
            <input
              type="text"
              value={deptManager}
              onChange={(e) => setDeptManager(e.target.value)}
              placeholder="مدير الإدارة (اختياري)"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-[#0F766E] focus:outline-none"
            />
            <button
              type="submit"
              className="w-full rounded-lg bg-[#0F766E] hover:bg-[#0D5C56] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
            >
              حفظ الإدارة
            </button>
          </form>

          <div className="lg:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {departments.map((d) => {
              const memberCount = directory.filter((m) => m.departmentId === d.id).length;
              return (
                <div
                  key={d.id}
                  className="bg-white border border-slate-200 rounded-xl p-5 flex items-start justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-sm text-slate-900">{d.name}</span>
                      <span className="font-mono text-[11px] text-[#0F766E] font-semibold">
                        {d.code}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500">
                      {d.managerName ? `المدير: ${d.managerName}` : 'بدون مدير محدد'} ·{' '}
                      <span className="font-mono tabular-nums">{memberCount}</span> أعضاء
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteDepartment(d.id)}
                    aria-label={`حذف إدارة ${d.name}`}
                    className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 4: Official Corporate Stamps & RBAC */}
      {isFullAdmin && tab === 'stamps' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form
            onSubmit={handleCreateStamp}
            className="bg-white border border-slate-200 rounded-xl p-5 space-y-3.5 h-fit"
          >
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Stamp className="h-4 w-4 text-[#0F766E]" />
              <span>إنشاء ختم رسمي جديد</span>
            </h2>
            <input
              type="text"
              required
              value={stampName}
              onChange={(e) => setStampName(e.target.value)}
              placeholder="اسم الختم (مثال: ختم إدارة المشتريات)"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-[#0F766E] focus:outline-none"
            />
            <input
              type="text"
              value={stampSubtitle}
              onChange={(e) => setStampSubtitle(e.target.value)}
              placeholder="النص الفرعي داخل الختم"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-[#0F766E] focus:outline-none"
            />
            <div className="space-y-1">
              <label className="block text-[11px] font-semibold text-slate-600">
                الإدارة المصرح لها بالختم
              </label>
              <select
                value={stampDeptId}
                onChange={(e) => setStampDeptId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
              >
                <option value="all">عام (جميع الإدارات)</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-slate-600">الأدوار المسموح لها</div>
              <div className="flex flex-wrap gap-2.5">
                {(['admin', 'manager', 'supervisor', 'employee'] as UserRole[]).map((r) => (
                  <label
                    key={r}
                    className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={stampAllowedRoles.includes(r)}
                      onChange={() => handleToggleStampRole(r)}
                      className="accent-[#0F766E]"
                    />
                    <span>{getRoleLabel(r)}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                {['#0F766E', '#1D4ED8', '#7E22CE', '#BE123C'].map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setStampColor(c)}
                    style={{ backgroundColor: c }}
                    aria-label={`لون الختم ${c}`}
                    className={`w-5 h-5 rounded-full cursor-pointer ${
                      stampColor === c ? 'ring-2 ring-offset-2 ring-slate-900' : ''
                    }`}
                  />
                ))}
              </div>
              <label className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0F766E] hover:underline cursor-pointer">
                <Upload className="h-3.5 w-3.5" />
                <span>أو رفع صورة PNG</span>
                <input
                  type="file"
                  accept="image/png,image/svg+xml,image/webp"
                  onChange={handleStampFileUpload}
                  className="sr-only"
                />
              </label>
            </div>

            <button
              type="submit"
              className="w-full rounded-lg bg-[#0F766E] hover:bg-[#0D5C56] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
            >
              إضافة الختم الرسمي
            </button>
          </form>

          <div className="lg:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {stamps.map((st) => (
              <div
                key={st.id}
                className="bg-white border border-slate-200 rounded-xl p-5 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-bold text-slate-900">{st.name}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {st.departmentName || 'عام'} · الصلاحية:{' '}
                      {st.allowedRoles.map(getRoleLabel).join('، ')}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteStamp(st.id)}
                    aria-label={`حذف ${st.name}`}
                    className="p-1.5 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 flex items-center justify-center">
                  <img src={st.imageUrl} alt={st.name} className="max-h-20 object-contain" />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Admin Deletion Confirmation Modal */}
      {confirmAction && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-confirm-delete-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <div className="w-full max-w-md rounded-xl bg-white border border-slate-200 p-6 space-y-4">
            <h3 id="admin-confirm-delete-title" className="text-base font-bold text-slate-900">
              {confirmAction.type === 'delete_member'
                ? 'تأكيد حذف العضو نهائياً'
                : confirmAction.type === 'purge_demo_members'
                ? 'تأكيد حذف الأعضاء التجريبيين'
                : confirmAction.type === 'purge_all_envelopes'
                ? 'تأكيد حذف جميع المعاملات'
                : 'تأكيد مسح سجل إشعارات الواتساب'}
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              {confirmAction.type === 'delete_member' ? (
                <>
                  هل أنت متأكد من حذف العضو «<strong>{confirmAction.member.name}</strong>» من دليل
                  المنشأة؟ سيتم إزالة بياناته وحظر دخوله للمنصة فوراً. إذا كنت ترغب في إيقافه
                  مؤقتاً فقط وإعادة تفعيله لاحقاً بنفس البريد، استخدم زر الإيقاف المؤقت بدلاً من
                  الحذف.
                </>
              ) : confirmAction.type === 'purge_demo_members' ? (
                <>
                  سيتم حذف جميع الأعضاء التجريبيين الافتراضيين ({demoMembersCount}) من دليل المنشأة
                  مع الإبقاء على حسابك وجميع الموظفين الحقيقيين الذين أضفتهم.
                </>
              ) : confirmAction.type === 'purge_all_envelopes' ? (
                <>
                  سيتم حذف جميع المعاملات الحالية ({totalEnvelopesCount}) مع صفحاتها وروابط التحقق
                  الخاصة بها نهائياً ولا يمكن التراجع عن هذا الإجراء.
                </>
              ) : (
                <>
                  سيتم مسح جميع سجلات إشعارات الواتساب ({whatsappLogsCount}) نهائياً من قاعدة
                  البيانات.
                </>
              )}
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={executingConfirm}
                onClick={() => setConfirmAction(null)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                data-testid="admin-confirm-delete-submit"
                disabled={executingConfirm}
                onClick={async () => {
                  setExecutingConfirm(true);
                  try {
                    if (confirmAction.type === 'delete_member' && onDeleteMember) {
                      await onDeleteMember(confirmAction.member);
                    } else if (confirmAction.type === 'purge_demo_members' && onPurgeDemoMembers) {
                      await onPurgeDemoMembers();
                    } else if (confirmAction.type === 'purge_all_envelopes' && onPurgeAllEnvelopes) {
                      await onPurgeAllEnvelopes();
                    } else if (confirmAction.type === 'clear_whatsapp_logs' && onClearWhatsAppLogs) {
                      await onClearWhatsAppLogs();
                    }
                    setConfirmAction(null);
                  } finally {
                    setExecutingConfirm(false);
                  }
                }}
                className="rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                {executingConfirm ? 'جاري التنفيذ...' : 'تأكيد الحذف النهائي'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
