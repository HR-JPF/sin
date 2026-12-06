import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Eye,
  KeyRound,
  MessageSquare,
  RefreshCw,
  Smartphone,
  X,
} from 'lucide-react';
import type {
  DirectoryMember,
  InviteVerificationMode,
  MemberAdminInviteMeta,
} from '../types';
import {
  buildMemberInviteWhatsApp,
  formatArabicDateTime,
  getRoleLabel,
} from '../utils/workflow';

interface MemberInviteWhatsAppModalProps {
  isOpen: boolean;
  member: DirectoryMember | null;
  adminMeta: MemberAdminInviteMeta | null;
  regenerating: boolean;
  onClose: () => void;
  onRegenerateInvite: (
    member: DirectoryMember,
    mode: InviteVerificationMode,
    phone: string,
    email?: string
  ) => Promise<void> | void;
  onPreviewInvite: (token: string) => void;
}

export function MemberInviteWhatsAppModal({
  isOpen,
  member,
  adminMeta,
  regenerating,
  onClose,
  onRegenerateInvite,
  onPreviewInvite,
}: MemberInviteWhatsAppModalProps) {
  const [phoneInput, setPhoneInput] = useState('');
  const [includeCode, setIncludeCode] = useState(true);
  const [regenMode, setRegenMode] = useState<InviteVerificationMode>('random_code');
  const [copiedField, setCopiedField] = useState<'link' | 'code' | 'msg' | null>(null);
  const [regenError, setRegenError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || !member) return;
    setPhoneInput(adminMeta?.phone || member.phone || '+9665');
    setRegenMode(adminMeta?.verificationMode || 'random_code');
    setIncludeCode(true);
    setRegenError(null);
    setCopiedField(null);
  }, [isOpen, member, adminMeta]);

  const inviteUrl = useMemo(() => {
    if (!adminMeta?.inviteToken) return '';
    return `${window.location.origin}/?invite=${encodeURIComponent(adminMeta.inviteToken)}`;
  }, [adminMeta?.inviteToken]);

  const waPayload = useMemo(() => {
    if (!member || !adminMeta) return null;
    return buildMemberInviteWhatsApp({
      memberName: member.name,
      role: member.role,
      departmentName: member.departmentName,
      phone: phoneInput,
      inviteUrl,
      verificationMode: adminMeta.verificationMode,
      plainVerificationCode: adminMeta.plainVerificationCode,
      includeCodeInMessage: includeCode,
    });
  }, [member, adminMeta, phoneInput, inviteUrl, includeCode]);

  if (!isOpen || !member) return null;

  const copyText = async (value: string, key: 'link' | 'code' | 'msg') => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(key);
      setTimeout(() => setCopiedField((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      // Fallback ignored silently
    }
  };

  const handleRegenerate = async () => {
    setRegenError(null);
    try {
      await onRegenerateInvite(member, regenMode, phoneInput.trim(), adminMeta?.email);
    } catch (err) {
      setRegenError(
        err instanceof Error ? err.message : 'تعذر إنشاء أو تجديد رابط الدعوة. يرجى التحقق من رقم الجوال.'
      );
    }
  };

  return (
    <div
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-labelledby="member-invite-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 overflow-y-auto"
    >
      <div className="w-full max-w-xl rounded-2xl bg-white border border-slate-200 overflow-hidden my-auto">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-6 py-4 border-b border-slate-200 bg-slate-50/70">
          <div>
            <h2
              id="member-invite-modal-title"
              className="text-base font-bold text-slate-900 flex items-center gap-2"
            >
              <MessageSquare className="h-4 w-4 text-emerald-700" />
              <span>دعوة تفعيل العضوية عبر واتساب</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {member.name} · {member.departmentName} · {getRoleLabel(member.role)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق نافذة الدعوة"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[78vh] overflow-y-auto">
          {regenError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
              {regenError}
            </div>
          )}

          {!adminMeta ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-5 space-y-4">
              <div className="text-xs text-slate-700 leading-relaxed">
                لا يوجد رابط دعوة نشط حالياً لهذا العضو. أدخل رقم الجوال واختر طريقة التحقق ثم اضغط
                لإنشاء رابط هجين جديد صالح لمدة 72 ساعة.
              </div>
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-700">
                  رقم الجوال (واتساب)
                </label>
                <input
                  type="tel"
                  dir="ltr"
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  placeholder="+9665XXXXXXXX"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono focus:border-[#0F766E] focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setRegenMode('random_code')}
                  className={`rounded-lg border px-3 py-2 text-xs font-semibold cursor-pointer ${
                    regenMode === 'random_code'
                      ? 'border-[#0F766E] bg-[#0F766E]/10 text-[#0F766E]'
                      : 'border-slate-200 bg-white text-slate-600'
                  }`}
                >
                  كود عشوائي (4 خانات)
                </button>
                <button
                  type="button"
                  onClick={() => setRegenMode('phone_last4')}
                  className={`rounded-lg border px-3 py-2 text-xs font-semibold cursor-pointer ${
                    regenMode === 'phone_last4'
                      ? 'border-[#0F766E] bg-[#0F766E]/10 text-[#0F766E]'
                      : 'border-slate-200 bg-white text-slate-600'
                  }`}
                >
                  آخر 4 أرقام من الجوال
                </button>
              </div>
              <button
                type="button"
                disabled={regenerating}
                onClick={handleRegenerate}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#0F766E] hover:bg-[#0D5C56] disabled:opacity-50 px-4 py-2.5 text-xs font-semibold text-white cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${regenerating ? 'animate-spin' : ''}`} />
                <span>{regenerating ? 'جاري إنشاء الرابط...' : 'إنشاء رابط دعوة جديد'}</span>
              </button>
            </div>
          ) : (
            <>
              {/* Verification Code & Mode Card */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                    {adminMeta.verificationMode === 'random_code' ? (
                      <>
                        <KeyRound className="h-4 w-4 text-[#0F766E]" />
                        <span>رمز التفعيل العشوائي (4 خانات)</span>
                      </>
                    ) : (
                      <>
                        <Smartphone className="h-4 w-4 text-[#0F766E]" />
                        <span>التحقق عبر آخر 4 أرقام من الجوال</span>
                      </>
                    )}
                  </div>
                  <span className="text-[11px] font-mono tabular-nums text-slate-500">
                    صالح حتى: {formatArabicDateTime(adminMeta.expiresAt)}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3">
                  <div>
                    <div className="text-[11px] text-slate-500">
                      {adminMeta.verificationMode === 'random_code'
                        ? 'الرمز المطلوب عند فتح الرابط'
                        : 'آخر 4 أرقام من الجوال المسجّل'}
                    </div>
                    <div
                      dir="ltr"
                      data-testid="invite-modal-plain-code"
                      className="mt-0.5 text-2xl font-mono font-bold tracking-[0.35em] text-slate-900 tabular-nums"
                    >
                      {adminMeta.plainVerificationCode}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyText(adminMeta.plainVerificationCode, 'code')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
                  >
                    {copiedField === 'code' ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                        <span>تم النسخ</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>نسخ الرمز</span>
                      </>
                    )}
                  </button>
                </div>

                {adminMeta.verificationMode === 'random_code' && (
                  <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeCode}
                      onChange={(e) => setIncludeCode(e.target.checked)}
                      className="h-3.5 w-3.5 accent-[#0F766E]"
                    />
                    <span>تضمين رمز التفعيل (4 خانات) داخل نص رسالة الواتساب</span>
                  </label>
                )}
              </div>

              {/* Hybrid Link + Phone */}
              <div className="space-y-3">
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700">
                    رابط التفعيل الهجين (صالح لمرة واحدة فقط)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      dir="ltr"
                      value={inviteUrl}
                      className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-mono text-slate-700"
                    />
                    <button
                      type="button"
                      onClick={() => copyText(inviteUrl, 'link')}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 cursor-pointer shrink-0"
                    >
                      {copiedField === 'link' ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      <span>{copiedField === 'link' ? 'نُسخ' : 'نسخ'}</span>
                    </button>
                  </div>
                </div>

                <div className="space-y-1">
                  <label htmlFor="invite-wa-phone" className="block text-xs font-semibold text-slate-700">
                    رقم جوال المستلم على واتساب
                  </label>
                  <input
                    id="invite-wa-phone"
                    type="tel"
                    dir="ltr"
                    value={phoneInput}
                    onChange={(e) => setPhoneInput(e.target.value)}
                    placeholder="+9665XXXXXXXX"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-900 focus:border-[#0F766E] focus:outline-none"
                  />
                </div>
              </div>

              {/* WhatsApp Message Preview */}
              {waPayload && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-700">معاينة رسالة الواتساب</span>
                    <button
                      type="button"
                      onClick={() => copyText(waPayload.message, 'msg')}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0F766E] hover:underline cursor-pointer"
                    >
                      {copiedField === 'msg' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                      <span>{copiedField === 'msg' ? 'تم نسخ الرسالة' : 'نسخ نص الرسالة'}</span>
                    </button>
                  </div>
                  <pre className="whitespace-pre-wrap font-sans text-xs text-slate-700 bg-emerald-50/40 border border-emerald-200/80 rounded-xl p-3.5 leading-relaxed">
                    {waPayload.message}
                  </pre>
                </div>
              )}

              {/* Regenerate options */}
              <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-slate-500">عند التجديد:</span>
                  <select
                    aria-label="طريقة التحقق عند تجديد الرابط"
                    value={regenMode}
                    onChange={(e) => setRegenMode(e.target.value as InviteVerificationMode)}
                    className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700"
                  >
                    <option value="random_code">كود عشوائي (4 خانات)</option>
                    <option value="phone_last4">آخر 4 أرقام من الجوال</option>
                  </select>
                </div>
                <button
                  type="button"
                  disabled={regenerating}
                  onClick={handleRegenerate}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${regenerating ? 'animate-spin' : ''}`} />
                  <span>{regenerating ? 'جاري التجديد...' : 'تجديد الرابط والرمز'}</span>
                </button>
              </div>
            </>
          )}
        </div>

        {/* Footer Actions */}
        {adminMeta && waPayload && (
          <div className="px-6 py-4 border-t border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2.5">
            <button
              type="button"
              onClick={() => onPreviewInvite(adminMeta.inviteToken)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 px-3.5 py-2.5 text-xs font-semibold text-slate-800 cursor-pointer"
            >
              <Eye className="h-3.5 w-3.5 text-[#0F766E]" />
              <span>معاينة صفحة التفعيل</span>
            </button>

            <a
              href={waPayload.waWebUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-5 py-2.5 text-xs font-semibold text-white transition-colors"
            >
              <MessageSquare className="h-4 w-4" />
              <span>إرسال عبر واتساب ويب</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        )}
      </div>
    </div>
  );
}
