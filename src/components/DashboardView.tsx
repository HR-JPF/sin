import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Clock,
  FileText,
  MessageSquare,
  PenTool,
  Plus,
  QrCode,
  Search,
  Settings2,
  StickyNote,
  Trash2,
} from 'lucide-react';
import type { Envelope, EnvelopeStatus, PdfExportVariant, UserProfile } from '../types';
import {
  canDeleteEnvelope,
  canUserEditEnvelopeLayout,
  computeEnvelopeProgress,
  computeSlaStatus,
  formatArabicDateTime,
  getActiveSigner,
  getEffectiveUserPermissions,
  getEnvelopeVisibilityLabel,
  isFinancialCommitmentTitle,
  normalizePersonName,
} from '../utils/workflow';
import { PdfDownloadMenu } from './PdfDownloadMenu';

interface DashboardViewProps {
  envelopes: Envelope[];
  currentUser: UserProfile;
  canCreateEnvelopes?: boolean;
  pendingSignatureCount?: number;
  onOpenSignatureApprovals?: () => void;
  onCreateNew: () => void;
  onOpenStudio: (envelopeId: string, initialMode?: 'prepare' | 'sign') => void;
  onOpenAudit: (envelope: Envelope) => void;
  onOpenWhatsApp: (envelope: Envelope, signerId?: string) => void;
  onDeleteDraft: (envelope: Envelope) => void;
  onBulkDeleteEnvelopes?: (envelopes: Envelope[]) => Promise<void> | void;
  onOpenVerify: (verificationCode: string) => void;
  onExportPdf?: (envelope: Envelope, variant: PdfExportVariant) => void;
  onPrintVector?: (envelope: Envelope) => void;
  onDownloadBlankForm?: (envelope: Envelope) => void;
  exportingPdf?: boolean;
}

function statusMeta(status: EnvelopeStatus): { label: string; colorClass: string } {
  switch (status) {
    case 'completed':
      return { label: 'مكتمل التوقيع', colorClass: 'text-emerald-700' };
    case 'in_progress':
      return { label: 'قيد التوقيع', colorClass: 'text-amber-700' };
    case 'returned':
      return { label: 'مُرجَع للتعديل', colorClass: 'text-orange-700' };
    case 'rejected':
      return { label: 'مرفوض', colorClass: 'text-rose-700' };
    case 'draft':
    default:
      return { label: 'مسودة', colorClass: 'text-slate-600' };
  }
}

function sourceTypeLabel(source: Envelope['sourceType']): string {
  switch (source) {
    case 'pdf':
      return 'ملف PDF';
    case 'image':
      return 'صورة مستند';
    case 'docx':
      return 'ملف Word';
    case 'template':
    default:
      return 'قالب وورد جاهز';
  }
}

function getMyTurnHint(
  env: Envelope,
  currentUser: UserProfile,
  activeSigner: ReturnType<typeof getActiveSigner>
): { label: string; colorClass: string } | null {
  if (env.status !== 'in_progress') return null;
  const myNormName = normalizePersonName(currentUser.name);
  const mySigner = env.signers.find(
    (s) =>
      s.memberId === currentUser.uid ||
      s.signedByDelegateMemberId === currentUser.uid ||
      (myNormName.length >= 2 && normalizePersonName(s.name) === myNormName)
  );
  if (!mySigner) return null;
  if (mySigner.role === 'cc') {
    return { label: 'طرف للاطلاع', colorClass: 'text-slate-500' };
  }
  if (mySigner.status === 'signed') {
    return { label: 'أتممت توقيعك ✓', colorClass: 'text-emerald-700 font-semibold' };
  }
  if (activeSigner && activeSigner.id === mySigner.id) {
    return { label: 'حان دورك للتوقيع', colorClass: 'text-[#0F766E] font-bold' };
  }
  if (!env.enforceSequence && mySigner.status === 'active') {
    return { label: 'متاح لتوقيعك الآن', colorClass: 'text-[#0F766E] font-bold' };
  }
  return {
    label: `دورك #${mySigner.order} · بانتظار الدور الحالي`,
    colorClass: 'text-amber-700 font-medium',
  };
}

export function DashboardView({
  envelopes,
  currentUser,
  canCreateEnvelopes = true,
  pendingSignatureCount = 0,
  onOpenSignatureApprovals,
  onCreateNew,
  onOpenStudio,
  onOpenAudit,
  onOpenWhatsApp,
  onDeleteDraft,
  onBulkDeleteEnvelopes,
  onOpenVerify,
  onExportPdf,
  onPrintVector,
  onDownloadBlankForm,
  exportingPdf = false,
}: DashboardViewProps) {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | EnvelopeStatus>('all');
  const [departmentOnly, setDepartmentOnly] = useState(false);
  const [confirmDeleteEnv, setConfirmDeleteEnv] = useState<Envelope | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);

  const isAdmin = currentUser.role === 'admin';
  const effectivePerms = useMemo(() => getEffectiveUserPermissions(currentUser), [currentUser]);
  const showDeptScopeToggle =
    effectivePerms.envelopeVisibility === 'all' && !isAdmin;

  const stats = useMemo(() => {
    const total = envelopes.length;
    const inProgress = envelopes.filter((e) => e.status === 'in_progress').length;
    const completed = envelopes.filter((e) => e.status === 'completed').length;
    const drafts = envelopes.filter((e) => e.status === 'draft').length;
    const slaAlerts = envelopes.filter((e) => {
      const s = computeSlaStatus(e).state;
      return s === 'overdue' || s === 'at_risk';
    }).length;
    return { total, inProgress, completed, drafts, slaAlerts };
  }, [envelopes]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return envelopes.filter((env) => {
      if (statusFilter !== 'all' && env.status !== statusFilter) return false;
      if (departmentOnly && currentUser.departmentName) {
        const inMyDept =
          env.createdByUid === currentUser.uid ||
          env.signers.some((s) => s.department === currentUser.departmentName);
        if (!inMyDept) return false;
      }
      if (!q) return true;
      return (
        env.title.toLowerCase().includes(q) ||
        env.referenceNumber.toLowerCase().includes(q) ||
        env.signers.some((s) => s.name.toLowerCase().includes(q))
      );
    });
  }, [envelopes, query, statusFilter, departmentOnly, currentUser.departmentName, currentUser.uid]);

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-[1360px] mx-auto space-y-5 sm:space-y-6">
      {/* Page Title & Quick Action */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
            المعاملات وملفات التوقيع
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            نطاق العرض:{' '}
            <span data-testid="dashboard-visibility-scope" className="font-semibold text-[#0F766E]">
              {effectivePerms.envelopeVisibility === 'department' && currentUser.departmentName
                ? `معاملات ${currentUser.departmentName} فقط`
                : getEnvelopeVisibilityLabel(effectivePerms.envelopeVisibility)}
            </span>
            {' · '}متابعة التوقيعات الثابتة، مهل الإنجاز (SLA)، والتحقق عبر QR.
          </p>
        </div>
        {canCreateEnvelopes && (
          <button
            type="button"
            onClick={onCreateNew}
            className="inline-flex items-center gap-2 rounded-lg bg-[#0F766E] px-4 py-2.5 text-xs sm:text-sm font-semibold text-white hover:bg-[#0D5C56] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>رفع ملف أو اختيار قالب</span>
          </button>
        )}
      </div>

      {/* Prominent Pending Signature Approval Alert Banner for Full Admin */}
      {currentUser.role === 'admin' && pendingSignatureCount > 0 && onOpenSignatureApprovals && (
        <div
          data-testid="dashboard-pending-signature-banner"
          className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3.5 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5 text-xs text-amber-950">
            <Clock className="h-4 w-4 text-amber-700 shrink-0" />
            <span>
              يوجد <span className="font-bold">{pendingSignatureCount}</span> طلب اعتماد توقيع ثابت
              بانتظار موافقتك.
            </span>
          </div>
          <button
            type="button"
            onClick={onOpenSignatureApprovals}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
          >
            <Check className="h-3.5 w-3.5" />
            <span>مراجعة واعتماد التواقيع الآن</span>
          </button>
        </div>
      )}

      {/* Single-elevation 4-Column KPI Strip */}
      <section
        aria-label="ملخص المعاملات"
        className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-slate-200 border border-slate-200 rounded-xl overflow-hidden"
      >
        <div className="p-4 sm:p-5 bg-white">
          <div className="text-xs font-medium text-slate-500">إجمالي المعاملات</div>
          <div className="mt-1.5 sm:mt-2 text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-900">
            {stats.total}
          </div>
          <div className="mt-1 text-[11px] sm:text-xs text-slate-500">ملفات PDF وصور وقوالب</div>
        </div>
        <div className="p-4 sm:p-5 bg-white">
          <div className="text-xs font-medium text-slate-500">قيد التوقيع المتسلسل</div>
          <div className="mt-1.5 sm:mt-2 text-xl sm:text-2xl font-bold font-mono tabular-nums text-amber-700">
            {stats.inProgress}
          </div>
          <div className="mt-1 text-[11px] sm:text-xs text-slate-500">
            {stats.slaAlerts > 0 ? `${stats.slaAlerts} بحاجة متابعة مهلة SLA` : 'جميعها ضمن المهلة'}
          </div>
        </div>
        <div className="p-4 sm:p-5 bg-white">
          <div className="text-xs font-medium text-slate-500">مكتملة ومعتمدة</div>
          <div className="mt-1.5 sm:mt-2 text-xl sm:text-2xl font-bold font-mono tabular-nums text-emerald-700">
            {stats.completed}
          </div>
          <div className="mt-1 text-[11px] sm:text-xs text-slate-500">موثّقة برمز QR وتصدير PDF</div>
        </div>
        <div className="p-4 sm:p-5 bg-white">
          <div className="text-xs font-medium text-slate-500">مسودات قيد الإعداد</div>
          <div className="mt-1.5 sm:mt-2 text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-700">
            {stats.drafts}
          </div>
          <div className="mt-1 text-[11px] sm:text-xs text-slate-500">قابلة للتعديل أو الحذف</div>
        </div>
      </section>

      {/* Filter Toolbar + High-Density Envelopes List/Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-5 py-3.5 sm:py-4 border-b border-slate-200">
          <div
            role="tablist"
            aria-label="تصفية حسب حالة المعاملة"
            className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 overflow-x-auto max-w-full"
          >
            {(
              [
                { id: 'all', label: 'الكل' },
                { id: 'in_progress', label: 'قيد التوقيع' },
                { id: 'returned', label: 'مُرجَع' },
                { id: 'completed', label: 'مكتمل' },
                { id: 'draft', label: 'مسودة' },
                { id: 'rejected', label: 'مرفوض' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                role="tab"
                aria-selected={statusFilter === tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  statusFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            {showDeptScopeToggle && (
              <button
                type="button"
                onClick={() => setDepartmentOnly((v) => !v)}
                className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  departmentOnly
                    ? 'border-[#0F766E] bg-[#0F766E]/10 text-[#0F766E]'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {departmentOnly
                  ? `معاملات ${currentUser.departmentName} فقط`
                  : `متابعة معاملات إدارتي (${currentUser.departmentName})`}
              </button>
            )}
            <div className="relative flex-1 sm:w-72">
              <Search className="h-4 w-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                aria-label="بحث في المعاملات أو أسماء الموقّعين"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="ابحث باسم الملف، المرجع، أو الموقّع..."
                className="w-full rounded-lg border border-slate-200 bg-slate-50 pr-9 pl-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-[#0F766E] focus:outline-none"
              />
            </div>
          </div>
        </div>

        {/* System Admin Bulk Delete Selection Bar */}
        {isAdmin && onBulkDeleteEnvelopes && selectedIds.length > 0 && (
          <div className="px-4 py-2.5 border-b border-rose-200 bg-rose-50/70 flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs font-semibold text-rose-900">
              تم تحديد <span className="font-mono tabular-nums">{selectedIds.length}</span> معاملة
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                إلغاء التحديد
              </button>
              <button
                type="button"
                data-testid="bulk-delete-envelopes-btn"
                onClick={() => setConfirmBulkDelete(true)}
                className="inline-flex items-center gap-1 rounded-md bg-rose-600 hover:bg-rose-700 px-3 py-1 text-[11px] font-semibold text-white cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>حذف المحدد ({selectedIds.length})</span>
              </button>
            </div>
          </div>
        )}

        {filtered.length === 0 ? (
          <div className="px-6 py-16 text-center space-y-3">
            <FileText className="h-10 w-10 text-slate-300 mx-auto" />
            <div className="text-sm font-semibold text-slate-800">
              لا توجد معاملات مطابقة لمعايير البحث
            </div>
            <p className="text-xs text-slate-500">
              {canCreateEnvelopes
                ? 'يمكنك إنشاء معاملة جديدة برفع ملف PDF أو صورة أو اختيار أحد قوالب وورد الجاهزة.'
                : 'ستظهر هنا أي معاملات يتم توجيهها لك للتوقيع أو للاطلاع فور إرسالها.'}
            </p>
            {canCreateEnvelopes && (
              <button
                type="button"
                onClick={onCreateNew}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0D5C56] cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>إنشاء معاملة جديدة</span>
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Mobile Card List (Full visibility of every document and signing button on phones) */}
            <div className="md:hidden divide-y divide-slate-200">
              {filtered.map((env) => {
                const st = statusMeta(env.status);
                const progress = computeEnvelopeProgress(env);
                const activeSigner = getActiveSigner(env);
                const myTurnHint = getMyTurnHint(env, currentUser, activeSigner);
                const sla = computeSlaStatus(env);
                const deletable = canDeleteEnvelope(env, currentUser);
                const canEditLayout = canUserEditEnvelopeLayout(env, currentUser);

                return (
                  <div
                    key={env.id}
                    data-testid={`mobile-envelope-card-${env.referenceNumber}`}
                    className="p-4 space-y-3 bg-white"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          onOpenStudio(
                            env.id,
                            canEditLayout &&
                              env.status !== 'in_progress' &&
                              env.status !== 'completed'
                              ? 'prepare'
                              : 'sign'
                          )
                        }
                        className="text-right min-w-0 flex-1 cursor-pointer"
                      >
                        <div className="text-sm font-bold text-slate-900 leading-snug">
                          {env.title}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                          <span className="font-mono tabular-nums">{env.referenceNumber}</span>
                          <span aria-hidden="true">·</span>
                          <span>{sourceTypeLabel(env.sourceType)}</span>
                          {env.notes.length > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="inline-flex items-center gap-1 text-slate-600">
                                <StickyNote className="h-3 w-3" />
                                {env.notes.length}
                              </span>
                            </>
                          )}
                        </div>
                      </button>

                      <div className="text-left shrink-0">
                        <div className={`text-xs font-bold ${st.colorClass}`}>{st.label}</div>
                        {sla.state !== 'none' && (
                          <div
                            className={`mt-0.5 inline-flex items-center gap-1 text-[10px] font-mono tabular-nums ${
                              sla.state === 'overdue'
                                ? 'text-rose-700 font-bold'
                                : sla.state === 'at_risk'
                                ? 'text-amber-700 font-semibold'
                                : 'text-slate-500'
                            }`}
                          >
                            {(sla.state === 'overdue' || sla.state === 'at_risk') && (
                              <AlertTriangle className="h-3 w-3 shrink-0" />
                            )}
                            <span>{sla.label}</span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Progress & Active Turn */}
                    <div className="rounded-lg bg-slate-50 border border-slate-100 p-2.5 space-y-2">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="text-slate-600 truncate">
                          {env.status === 'completed' ? (
                            <span className="text-emerald-700 font-semibold">اكتملت الدورة</span>
                          ) : env.status === 'draft' ? (
                            'مسودة لم تُرسل بعد'
                          ) : env.status === 'returned' ? (
                            <span className="text-orange-700 font-semibold">مُرجَعة للتعديل</span>
                          ) : env.status === 'rejected' ? (
                            <span className="text-rose-700 font-semibold">أُغلقت بالرفض</span>
                          ) : activeSigner ? (
                            <span>
                              الدور الحالي: <strong className="text-slate-900">#{activeSigner.order} · {activeSigner.name}</strong>
                            </span>
                          ) : (
                            '—'
                          )}
                        </span>
                        <span className="font-mono tabular-nums text-slate-600 shrink-0">
                          {progress.signedCount} / {progress.totalSigners}
                        </span>
                      </div>
                      {myTurnHint && (
                        <div className={`text-[11px] ${myTurnHint.colorClass}`}>
                          {myTurnHint.label}
                        </div>
                      )}
                      <div className="h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
                        <div
                          style={{ width: `${progress.percent}%` }}
                          className={`h-full rounded-full transition-all ${
                            env.status === 'completed'
                              ? 'bg-emerald-600'
                              : env.status === 'rejected'
                              ? 'bg-rose-600'
                              : 'bg-[#0F766E]'
                          }`}
                        />
                      </div>
                    </div>

                    {/* Prominent Mobile Action Row */}
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenStudio(env.id, 'sign')}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0F766E] px-3 py-2 text-xs font-semibold text-white hover:bg-[#0D5C56] cursor-pointer"
                      >
                        <PenTool className="h-3.5 w-3.5" />
                        <span>{env.status === 'completed' ? 'عرض المستند' : 'فتح وتوقيع'}</span>
                      </button>
                      {env.status === 'completed' && onExportPdf && (
                        <PdfDownloadMenu
                          compact
                          exporting={exportingPdf}
                          onSelectVariant={(variant) => onExportPdf(env, variant)}
                          onPrintVector={
                            isFinancialCommitmentTitle(env.title) && onPrintVector
                              ? () => onPrintVector(env)
                              : undefined
                          }
                          onDownloadBlank={
                            isFinancialCommitmentTitle(env.title) && onDownloadBlankForm
                              ? () => onDownloadBlankForm(env)
                              : undefined
                          }
                        />
                      )}
                      {canEditLayout && (
                        <button
                          type="button"
                          onClick={() => onOpenStudio(env.id, 'prepare')}
                          className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          <Settings2 className="h-3.5 w-3.5" />
                          <span>إعداد</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onOpenVerify(env.verificationCode)}
                        aria-label={`التحقق عبر رمز QR لمعاملة ${env.title}`}
                        className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:text-[#0F766E] cursor-pointer"
                      >
                        <QrCode className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenWhatsApp(env, activeSigner?.id)}
                        aria-label={`إرسال إشعار واتساب لمعاملة ${env.title}`}
                        className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:text-emerald-700 cursor-pointer"
                      >
                        <MessageSquare className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenAudit(env)}
                        aria-label={`عرض سجل الأحداث لمعاملة ${env.title}`}
                        className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:text-slate-900 cursor-pointer"
                      >
                        <Clock className="h-4 w-4" />
                      </button>
                      {deletable && (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteEnv(env)}
                          aria-label={`حذف معاملة ${env.title}`}
                          className="p-2 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop High-Density Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-right border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                  {isAdmin && onBulkDeleteEnvelopes && (
                    <th className="py-3 pr-3 pl-1 w-8">
                      <input
                        type="checkbox"
                        aria-label="تحديد جميع المعاملات المعروضة"
                        checked={
                          filtered.length > 0 &&
                          filtered.every((env) => selectedIds.includes(env.id))
                        }
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedIds(filtered.map((env) => env.id));
                          } else {
                            setSelectedIds([]);
                          }
                        }}
                        className="h-3.5 w-3.5 accent-rose-600 cursor-pointer"
                      />
                    </th>
                  )}
                  <th className="py-3 px-3">المستند والمرجع</th>
                  <th className="py-3 px-2.5">الحالة ومهلة SLA</th>
                  <th className="py-3 px-2.5">التسلسل</th>
                  <th className="py-3 px-2.5">الدور الحالي</th>
                  <th className="py-3 px-2.5 hidden 2xl:table-cell">آخر تحديث</th>
                  <th className="py-3 px-3 text-left">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {filtered.map((env) => {
                  const st = statusMeta(env.status);
                  const progress = computeEnvelopeProgress(env);
                  const activeSigner = getActiveSigner(env);
                  const myTurnHint = getMyTurnHint(env, currentUser, activeSigner);
                  const sla = computeSlaStatus(env);
                  const deletable = canDeleteEnvelope(env, currentUser);
                  const canEditLayout = canUserEditEnvelopeLayout(env, currentUser);
                  const isSelected = selectedIds.includes(env.id);

                  return (
                    <tr
                      key={env.id}
                      className={`hover:bg-slate-50/80 transition-colors ${
                        isSelected ? 'bg-rose-50/40' : ''
                      }`}
                    >
                      {isAdmin && onBulkDeleteEnvelopes && (
                        <td className="py-3.5 pr-3 pl-1 w-8">
                          <input
                            type="checkbox"
                            aria-label={`تحديد معاملة ${env.title}`}
                            checked={isSelected}
                            onChange={(e) => {
                              setSelectedIds((prev) =>
                                e.target.checked
                                  ? [...prev, env.id]
                                  : prev.filter((id) => id !== env.id)
                              );
                            }}
                            className="h-3.5 w-3.5 accent-rose-600 cursor-pointer"
                          />
                        </td>
                      )}
                      <td className="py-3.5 px-3 max-w-[240px]">
                        <button
                          type="button"
                          onClick={() =>
                            onOpenStudio(
                              env.id,
                              canEditLayout &&
                                env.status !== 'in_progress' &&
                                env.status !== 'completed'
                                ? 'prepare'
                                : 'sign'
                            )
                          }
                          className="text-right group cursor-pointer block w-full"
                        >
                          <div className="font-semibold text-slate-900 group-hover:text-[#0F766E] transition-colors truncate">
                            {env.title}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                            <span className="font-mono tabular-nums">{env.referenceNumber}</span>
                            <span aria-hidden="true">·</span>
                            <span>{sourceTypeLabel(env.sourceType)}</span>
                            <span aria-hidden="true">·</span>
                            <span>{env.enforceSequence ? 'متسلسل' : 'متوازي'}</span>
                            {env.notes.length > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-1 text-slate-600">
                                  <StickyNote className="h-3 w-3" />
                                  {env.notes.length}
                                </span>
                              </>
                            )}
                          </div>
                        </button>
                      </td>

                      <td className="py-3.5 px-3 whitespace-nowrap">
                        <div className={`font-semibold ${st.colorClass}`}>{st.label}</div>
                        {sla.state !== 'none' && (
                          <div
                            className={`mt-1 inline-flex items-center gap-1 text-[11px] font-mono tabular-nums ${
                              sla.state === 'overdue'
                                ? 'text-rose-700 font-bold'
                                : sla.state === 'at_risk'
                                ? 'text-amber-700 font-semibold'
                                : 'text-slate-500'
                            }`}
                          >
                            {(sla.state === 'overdue' || sla.state === 'at_risk') && (
                              <AlertTriangle className="h-3 w-3 shrink-0" />
                            )}
                            <span>{sla.label}</span>
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-3 w-[132px]">
                        <div className="flex items-center justify-between text-[11px] text-slate-600 mb-1.5 whitespace-nowrap gap-2">
                          <span className="font-mono tabular-nums">
                            {progress.signedCount} / {progress.totalSigners} موقّعين
                          </span>
                          {progress.ccCount > 0 && (
                            <span className="text-slate-400">+{progress.ccCount}</span>
                          )}
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                          <div
                            style={{ width: `${progress.percent}%` }}
                            className={`h-full rounded-full transition-all ${
                              env.status === 'completed'
                                ? 'bg-emerald-600'
                                : env.status === 'rejected'
                                ? 'bg-rose-600'
                                : 'bg-[#0F766E]'
                            }`}
                          />
                        </div>
                      </td>

                      <td className="py-3.5 px-3 whitespace-nowrap">
                        {env.status === 'completed' ? (
                          <span className="text-emerald-700 font-medium">اكتملت الدورة</span>
                        ) : env.status === 'draft' ? (
                          <span className="text-slate-500">لم تُرسل بعد</span>
                        ) : env.status === 'returned' ? (
                          <span className="text-orange-700 font-medium">بانتظار تعديل المنشئ</span>
                        ) : env.status === 'rejected' ? (
                          <span className="text-rose-700 font-medium">أُغلقت بالرفض</span>
                        ) : activeSigner ? (
                          <div>
                            <div className="font-medium text-slate-900">
                              #{activeSigner.order} · {activeSigner.name}
                            </div>
                            {myTurnHint ? (
                              <div className={`text-[11px] mt-0.5 ${myTurnHint.colorClass}`}>
                                {myTurnHint.label}
                              </div>
                            ) : (
                              <div className="text-[11px] text-slate-500">{activeSigner.roleTitle}</div>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>

                      <td className="py-3.5 px-2.5 whitespace-nowrap hidden 2xl:table-cell">
                        {(() => {
                          const [datePart, timePart] = formatArabicDateTime(env.updatedAt).split(' · ');
                          return (
                            <div className="font-mono text-[11px] tabular-nums text-slate-500 leading-tight">
                              <div>{datePart}</div>
                              {timePart && <div className="text-[10px] text-slate-400 mt-0.5">{timePart}</div>}
                            </div>
                          );
                        })()}
                      </td>

                      <td className="py-3.5 px-3 text-left whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {canEditLayout && (
                            <button
                              type="button"
                              onClick={() => onOpenStudio(env.id, 'prepare')}
                              title="إعداد المواضع والأحجام والتسلسل"
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 hover:border-slate-300 cursor-pointer"
                            >
                              <Settings2 className="h-3.5 w-3.5" />
                              <span>إعداد</span>
                            </button>
                          )}
                          {env.status === 'completed' && onExportPdf && (
                            <PdfDownloadMenu
                              compact
                              exporting={exportingPdf}
                              onSelectVariant={(variant) => onExportPdf(env, variant)}
                              onPrintVector={
                                isFinancialCommitmentTitle(env.title) && onPrintVector
                                  ? () => onPrintVector(env)
                                  : undefined
                              }
                              onDownloadBlank={
                                isFinancialCommitmentTitle(env.title) && onDownloadBlankForm
                                  ? () => onDownloadBlankForm(env)
                                  : undefined
                              }
                            />
                          )}
                          <button
                            type="button"
                            onClick={() => onOpenStudio(env.id, 'sign')}
                            title={isAdmin ? 'فتح غرفة التوقيع والمعاينة' : 'فتح غرفة التوقيع'}
                            className="inline-flex items-center gap-1 rounded-md bg-[#0F766E] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#0D5C56] cursor-pointer"
                          >
                            <PenTool className="h-3.5 w-3.5" />
                            <span>{env.status === 'completed' ? 'عرض' : 'توقيع'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenVerify(env.verificationCode)}
                            aria-label={`التحقق عبر رمز QR لمعاملة ${env.title}`}
                            title="صفحة التحقق الإلكتروني QR"
                            className="p-1.5 rounded-md border border-slate-200 text-slate-600 hover:text-[#0F766E] hover:border-[#0F766E] hover:bg-teal-50 cursor-pointer"
                          >
                            <QrCode className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenWhatsApp(env, activeSigner?.id)}
                            aria-label={`إرسال إشعار واتساب لمعاملة ${env.title}`}
                            title="إرسال إشعار أو تذكير عبر واتساب"
                            className="p-1.5 rounded-md border border-slate-200 text-slate-600 hover:text-emerald-700 hover:border-emerald-300 hover:bg-emerald-50 cursor-pointer"
                          >
                            <MessageSquare className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenAudit(env)}
                            aria-label={`عرض سجل الأحداث لمعاملة ${env.title}`}
                            title="سجل الأحداث وتاريخ التوقيع"
                            className="p-1.5 rounded-md border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
                          >
                            <Clock className="h-3.5 w-3.5" />
                          </button>
                          {deletable && (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteEnv(env)}
                              aria-label={`حذف معاملة ${env.title}`}
                              title={env.status === 'draft' ? 'حذف المسودة' : 'حذف المعاملة نهائياً'}
                              className="p-1.5 rounded-md border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
          </>
        )}
      </section>

      {/* Envelope / Draft Deletion Confirmation Modal */}
      {confirmDeleteEnv && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-draft-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <div className="w-full max-w-md rounded-xl bg-white border border-slate-200 p-6 space-y-4">
            <h3 id="delete-draft-title" className="text-base font-bold text-slate-900">
              {confirmDeleteEnv.status === 'draft' ? 'تأكيد حذف المسودة' : 'تأكيد حذف المعاملة نهائياً'}
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              هل أنت متأكد من حذف{' '}
              {confirmDeleteEnv.status === 'draft' ? 'المسودة' : 'المعاملة'} «
              <strong>{confirmDeleteEnv.title}</strong>»؟ سيتم حذف الملف والصفحات المرتبطة بها
              نهائياً من المنصة.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteEnv(null)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteDraft(confirmDeleteEnv);
                  setSelectedIds((prev) => prev.filter((id) => id !== confirmDeleteEnv.id));
                  setConfirmDeleteEnv(null);
                }}
                className="rounded-lg bg-rose-600 hover:bg-rose-700 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                {confirmDeleteEnv.status === 'draft' ? 'حذف المسودة نهائياً' : 'حذف المعاملة نهائياً'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bulk Envelopes Deletion Confirmation Modal (System Admin) */}
      {confirmBulkDelete && onBulkDeleteEnvelopes && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="bulk-delete-envelopes-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <div className="w-full max-w-md rounded-xl bg-white border border-slate-200 p-6 space-y-4">
            <h3 id="bulk-delete-envelopes-title" className="text-base font-bold text-slate-900">
              تأكيد حذف المعاملات المحددة ({selectedIds.length})
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              سيتم حذف <strong>{selectedIds.length}</strong> معاملات محددة مع جميع ملفاتها وصفحاتها
              ورموز التحقق المرتبطة بها نهائياً من المنصة.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={bulkDeleting}
                onClick={() => setConfirmBulkDelete(false)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                data-testid="confirm-bulk-delete-envelopes-btn"
                disabled={bulkDeleting}
                onClick={async () => {
                  setBulkDeleting(true);
                  try {
                    const targets = envelopes.filter((e) => selectedIds.includes(e.id));
                    await onBulkDeleteEnvelopes(targets);
                    setSelectedIds([]);
                    setConfirmBulkDelete(false);
                  } finally {
                    setBulkDeleting(false);
                  }
                }}
                className="rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                {bulkDeleting ? 'جاري الحذف...' : 'حذف المحدد نهائياً'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
