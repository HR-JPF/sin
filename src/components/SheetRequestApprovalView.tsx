import {
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileCheck2,
  Lock,
  PenTool,
  RotateCcw,
  ShieldAlert,
  UserCheck,
} from 'lucide-react';
import type {
  Department,
  DirectoryMember,
  Envelope,
  Signer,
  TemplateVariable,
} from '../types';
import {
  canUserSignWithFixedSignature,
  formatArabicDateTime,
  stripTemplatePlaceholder,
} from '../utils/workflow';
import { DynamicFormFieldInput } from './DynamicFormFieldInput';

interface SheetRequestApprovalViewProps {
  envelope: Envelope;
  variablesDef: TemplateVariable[];
  departments: Department[];
  actingSigner: Signer | null;
  activeSignerFormFields: TemplateVariable[];
  signPermission: { allowed: boolean; reason?: string; blockingSigner?: Signer };
  effectiveDelegation: {
    originalMember?: DirectoryMember;
    effectiveMember?: DirectoryMember;
    isDelegated: boolean;
    delegationLabel?: string;
  };
  missingRequiredFormFields: TemplateVariable[];
  signingAlert: { message: string; showProfileLink?: boolean } | null;
  onChangeVariable: (key: string, value: string) => void;
  onQuickApproveAndSign: () => void;
  onOpenReturnOrReject: () => void;
  onGoToProfile: () => void;
}

function getStageSectionTitle(owner: TemplateVariable['filledBy'], sectionId?: string): string {
  if (sectionId === 'entity_info' || !owner || owner === 'creator') {
    return 'بيانات الطلب والجهة (مُدخلة من صاحب الطلب)';
  }
  if (sectionId === 'dept_manager' || owner === 'signer_1') {
    return 'بيانات المرحلة الأولى (مدير القسم)';
  }
  if (sectionId === 'financial_manager' || owner === 'signer_2') {
    return 'مراجعة وتوصيات المدير المالي (الأداء المالي)';
  }
  if (sectionId === 'ceo' || owner === 'signer_3') {
    return 'قرار وتوجيه الرئيس التنفيذي';
  }
  return 'بيانات إضافية للطلب';
}

export function SheetRequestApprovalView({
  envelope,
  variablesDef,
  departments,
  actingSigner,
  activeSignerFormFields,
  signPermission,
  effectiveDelegation,
  missingRequiredFormFields,
  signingAlert,
  onChangeVariable,
  onQuickApproveAndSign,
  onOpenReturnOrReject,
  onGoToProfile,
}: SheetRequestApprovalViewProps) {
  const values = envelope.templateVariables || {};
  const signersOnly = envelope.signers
    .filter((s) => s.role === 'signer')
    .sort((a, b) => a.order - b.order);

  const activeFieldKeySet = new Set(activeSignerFormFields.map((f) => f.key));

  // Group all written/read-only variables (excluding editable ones currently shown in the active signer's form)
  const groupedSections: Array<{ id: string; title: string; items: TemplateVariable[] }> = [];
  const sectionMap = new Map<string, { id: string; title: string; items: TemplateVariable[] }>();

  for (const v of variablesDef) {
    // Skip fields that belong to the acting signer's editable section right now (they appear in the action card below)
    if (signPermission.allowed && activeFieldKeySet.has(v.key) && !v.locked) {
      continue;
    }
    // Skip future signer empty fields so reviewers only see what has actually been written so far
    const rawVal = stripTemplatePlaceholder(values[v.key] ?? v.defaultValue ?? '');
    const owner = v.filledBy || 'creator';
    if (owner !== 'creator' && owner !== 'any' && !v.locked && !rawVal) {
      continue;
    }

    const bucketId = v.sectionId || owner;
    let bucket = sectionMap.get(bucketId);
    if (!bucket) {
      bucket = {
        id: bucketId,
        title: getStageSectionTitle(v.filledBy, v.sectionId),
        items: [],
      };
      sectionMap.set(bucketId, bucket);
      groupedSections.push(bucket);
    }
    bucket.items.push(v);
  }

  const signatureReadyCheck = actingSigner
    ? actingSigner.isExternal
      ? { ready: true }
      : canUserSignWithFixedSignature(effectiveDelegation.effectiveMember)
    : { ready: false };

  const canSubmitApproval =
    signPermission.allowed && missingRequiredFormFields.length === 0;

  return (
    <div
      data-testid="sheet-paperless-approval-view"
      className="max-w-3xl mx-auto px-3 sm:px-6 py-5 sm:py-7 space-y-5 text-right"
    >
      {/* Executive Request Summary Header */}
      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-xs">
        <div className="h-1.5 w-full bg-[#0F766E]" />
        <div className="p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#0F766E]">
                <ClipboardCheck className="h-3.5 w-3.5" />
                <span>طلب مراجعة واعتماد إلكتروني</span>
              </div>
              <h2 className="text-lg sm:text-xl font-bold text-slate-900 leading-snug">
                {envelope.title}
              </h2>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span className="font-mono tabular-nums font-semibold text-slate-700">
                  {envelope.referenceNumber}
                </span>
                <span aria-hidden="true">·</span>
                <span>مقدم الطلب: {envelope.createdBy}</span>
              </div>
            </div>

            <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2 text-[11px] text-amber-900 flex items-center gap-2">
              <Lock className="h-3.5 w-3.5 text-amber-700 shrink-0" />
              <span>ملف PDF الرسمي يجهز ويُفتح تحميله بعد اكتمال جميع التوقيعات</span>
            </div>
          </div>

          {/* Sequential Approval Progress Tracker */}
          <div className="pt-3 border-t border-slate-100">
            <div className="text-[11px] font-bold text-slate-600 mb-2.5">مسار الموافقات والتوقيعات</div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {signersOnly.map((s) => {
                const isDone = s.status === 'signed';
                const isActive = s.status === 'active';
                return (
                  <div
                    key={s.id}
                    className={`rounded-xl border px-3 py-2.5 text-xs ${
                      isDone
                        ? 'border-emerald-200 bg-emerald-50/60'
                        : isActive
                        ? 'border-[#0F766E] bg-teal-50/50 ring-1 ring-[#0F766E]/20'
                        : 'border-slate-200 bg-slate-50/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-900 truncate">
                        #{s.order} · {s.name}
                      </span>
                      {isDone ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                      ) : isActive ? (
                        <Clock className="h-4 w-4 text-[#0F766E] shrink-0" />
                      ) : (
                        <span className="h-2 w-2 rounded-full bg-slate-300 shrink-0" />
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5 truncate">{s.roleTitle}</div>
                    <div
                      className={`mt-1.5 text-[10.5px] font-semibold ${
                        isDone
                          ? 'text-emerald-700'
                          : isActive
                          ? 'text-[#0F766E]'
                          : 'text-slate-400'
                      }`}
                    >
                      {isDone && s.signedAt
                        ? `تم الاعتماد · ${formatArabicDateTime(s.signedAt)}`
                        : isActive
                        ? 'الدور الحالي للاعتماد'
                        : 'بانتظار الدور'}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Written Request Details (Clean Structured Sections — No Raw Paper Layout) */}
      {groupedSections.map((section) => (
        <section
          key={section.id}
          className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-xs"
        >
          <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
            <h3 className="text-xs sm:text-sm font-bold text-slate-900">{section.title}</h3>
            <span className="text-[10.5px] text-slate-500 font-medium">تفاصيل الطلب</span>
          </div>
          <div className="divide-y divide-slate-100">
            {section.items.map((v) => {
              const rawVal = stripTemplatePlaceholder(values[v.key] ?? v.defaultValue ?? '');
              const displayVal = rawVal
                ? v.suffix && !rawVal.includes(v.suffix) && !rawVal.includes('ر.س')
                  ? `${rawVal} ${v.suffix}`
                  : rawVal
                : '—';

              return (
                <div
                  key={v.key}
                  className="px-5 py-3.5 grid grid-cols-1 sm:grid-cols-[190px_1fr] gap-1.5 sm:gap-4 items-start"
                >
                  <div className="text-xs font-bold text-slate-600 flex items-center gap-1.5">
                    <span>{v.label}</span>
                    {v.locked && (
                      <span
                        title="بيان ثابت من القالب"
                        className="inline-flex items-center gap-0.5 text-[10px] font-medium text-slate-400"
                      >
                        <Lock className="h-3 w-3" />
                      </span>
                    )}
                  </div>
                  <div className="text-xs sm:text-sm text-slate-900 font-medium whitespace-pre-wrap leading-relaxed">
                    {v.inputType === 'yes_no' && rawVal ? (
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-0.5 text-xs font-bold ${
                          rawVal === 'نعم'
                            ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                            : 'bg-rose-50 text-rose-800 border border-rose-200'
                        }`}
                      >
                        {rawVal}
                      </span>
                    ) : (
                      displayVal
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ))}

      {/* Active Signer's Stage Form & One-Click Approval Card */}
      {actingSigner && actingSigner.role === 'signer' && signPermission.allowed && (
        <section
          data-testid="sheet-signer-action-card"
          className="rounded-2xl border-2 border-[#0F766E]/30 bg-white overflow-hidden shadow-sm"
        >
          <div className="px-5 py-3.5 bg-teal-50/70 border-b border-teal-200/70 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <PenTool className="h-4 w-4 text-[#0F766E] shrink-0" />
              <div>
                <h3 className="text-xs sm:text-sm font-bold text-slate-900">
                  إجراءك المطلوب: الطرف #{actingSigner.order} — {actingSigner.name}
                </h3>
                <p className="text-[11px] text-slate-600">
                  راجع البيانات أعلاه{activeSignerFormFields.length > 0 ? ' وأكمل حقول مرحلتك' : ''} ثم اضغط اعتماد ليتم إدراج توقيعك المعتمد وتاريخ اليوم تلقائياً في النموذج الرسمي.
                </p>
              </div>
            </div>
            {effectiveDelegation.isDelegated && effectiveDelegation.effectiveMember && (
              <span className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-900">
                <UserCheck className="h-3.5 w-3.5" />
                <span>بالتفويض: {effectiveDelegation.effectiveMember.name}</span>
              </span>
            )}
          </div>

          <div className="p-5 space-y-4">
            {activeSignerFormFields.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {activeSignerFormFields.map((fieldDef) => (
                  <div
                    key={fieldDef.key}
                    className={fieldDef.inputType === 'textarea' ? 'md:col-span-2' : ''}
                  >
                    <DynamicFormFieldInput
                      variable={fieldDef}
                      value={envelope.templateVariables?.[fieldDef.key] ?? fieldDef.defaultValue}
                      onChange={(val) => onChangeVariable(fieldDef.key, val)}
                      departments={departments}
                      idPrefix="sheet-approve-var"
                    />
                  </div>
                ))}
              </div>
            )}

            {/* Fixed signature status hint */}
            {!actingSigner.isExternal && !signatureReadyCheck.ready && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-rose-900">
                <span className="flex items-center gap-2 font-medium">
                  <ShieldAlert className="h-4 w-4 text-rose-600 shrink-0" />
                  <span>
                    {signatureReadyCheck.reason ||
                      'توقيعك الثابت غير معتمد بعد من مدير النظام. يرجى رفعه واعتماده أولاً.'}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={onGoToProfile}
                  className="font-bold text-rose-900 underline cursor-pointer"
                >
                  الانتقال إلى «ملفي وتوقيعي»
                </button>
              </div>
            )}

            {signingAlert && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-rose-900">
                <span className="flex items-center gap-2 font-medium">
                  <ShieldAlert className="h-4 w-4 text-rose-600 shrink-0" />
                  <span>{signingAlert.message}</span>
                </span>
                {signingAlert.showProfileLink && (
                  <button
                    type="button"
                    onClick={onGoToProfile}
                    className="font-bold text-rose-900 underline cursor-pointer"
                  >
                    الانتقال إلى «ملفي وتوقيعي»
                  </button>
                )}
              </div>
            )}

            {missingRequiredFormFields.length > 0 && (
              <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3.5 py-2 text-[11px] text-amber-900">
                يرجى استكمال الحقول الإلزامية قبل الاعتماد:{' '}
                <strong>{missingRequiredFormFields.map((f) => f.label).join('، ')}</strong>
              </div>
            )}

            <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                <FileCheck2 className="h-3.5 w-3.5 text-[#0F766E] shrink-0" />
                <span>
                  سيُدرج توقيعك الثابت المعتمد وتاريخ الاعتماد تلقائياً داخل النموذج النهائي دون حاجة لضبط الورقة.
                </span>
              </div>

              <div className="flex items-center gap-2 mr-auto">
                <button
                  type="button"
                  onClick={onOpenReturnOrReject}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 px-3.5 py-2 text-xs font-semibold text-rose-700 cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>إرجاع / رفض</span>
                </button>
                <button
                  type="button"
                  data-testid="sheet-quick-approve-btn"
                  disabled={!canSubmitApproval}
                  onClick={onQuickApproveAndSign}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] hover:bg-[#0D5C56] disabled:opacity-45 disabled:cursor-not-allowed px-4 py-2 text-xs font-bold text-white cursor-pointer shadow-xs"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>اعتماد الطلب والتوقيع</span>
                </button>
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
