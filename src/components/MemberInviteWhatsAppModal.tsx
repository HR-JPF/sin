import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  Eye,
  Globe,
  KeyRound,
  Mail,
  MessageSquare,
  Send,
  X,
} from 'lucide-react';
import type { DirectoryMember, MemberAdminInviteMeta } from '../types';
import {
  buildMemberCredentialsWhatsApp,
  getEffectiveAppBaseUrl,
  getRoleLabel,
  getSavedPublicAppUrl,
  isDevPreviewOrigin,
  savePublicAppUrl,
} from '../utils/workflow';

interface MemberInviteWhatsAppModalProps {
  isOpen: boolean;
  member: DirectoryMember | null;
  adminMeta: MemberAdminInviteMeta | null;
  authMode: 'firebase' | 'demo';
  onClose: () => void;
  onSendPasswordResetEmail: (email: string) => Promise<void>;
  onPreviewFirstLogin?: (member: DirectoryMember, tempPassword?: string) => void;
}

export function MemberInviteWhatsAppModal({
  isOpen,
  member,
  adminMeta,
  authMode,
  onClose,
  onSendPasswordResetEmail,
  onPreviewFirstLogin,
}: MemberInviteWhatsAppModalProps) {
  const [phoneInput, setPhoneInput] = useState('');
  const [copiedField, setCopiedField] = useState<'email' | 'password' | 'link' | 'msg' | null>(null);
  const [publicUrlInput, setPublicUrlInput] = useState('');
  const [effectiveBaseUrl, setEffectiveBaseUrl] = useState(() => getEffectiveAppBaseUrl());
  const [urlNotice, setUrlNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [resetSending, setResetSending] = useState(false);
  const [resetFeedback, setResetFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(
    null
  );

  useEffect(() => {
    if (!isOpen || !member) return;
    setPhoneInput(adminMeta?.phone || member.phone || '+9665');
    setCopiedField(null);
    setPublicUrlInput(getSavedPublicAppUrl());
    setEffectiveBaseUrl(getEffectiveAppBaseUrl());
    setUrlNotice(null);
    setResetFeedback(null);
  }, [isOpen, member, adminMeta]);

  const memberEmail = adminMeta?.email || member?.email || '';
  const tempPassword =
    member?.mustChangePassword !== false ? adminMeta?.tempPassword || '' : '';
  const usingDevPreviewUrl = isDevPreviewOrigin(effectiveBaseUrl);

  const waPayload = useMemo(() => {
    if (!member) return null;
    return buildMemberCredentialsWhatsApp({
      memberName: member.name,
      role: member.role,
      departmentName: member.departmentName,
      phone: phoneInput,
      email: memberEmail || 'البريد المسجّل لدى الإدارة',
      tempPassword: tempPassword || undefined,
      mustChangePassword: Boolean(member.mustChangePassword && tempPassword),
      loginUrl: effectiveBaseUrl,
    });
  }, [member, phoneInput, memberEmail, tempPassword, effectiveBaseUrl]);

  if (!isOpen || !member) return null;

  const copyText = async (
    value: string,
    key: 'email' | 'password' | 'link' | 'msg'
  ) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(key);
      setTimeout(() => setCopiedField((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      // Ignore clipboard restriction
    }
  };

  const handleSavePublicUrl = () => {
    const trimmed = publicUrlInput.trim();
    if (!trimmed) {
      savePublicAppUrl('');
      setEffectiveBaseUrl(getEffectiveAppBaseUrl());
      setUrlNotice({ kind: 'ok', text: 'تمت العودة إلى رابط المتصفح الحالي.' });
      return;
    }
    const saved = savePublicAppUrl(trimmed);
    if (!saved) {
      setUrlNotice({
        kind: 'err',
        text: 'يرجى إدخال رابط صحيح يبدأ بـ https:// (مثال: رابط Deploy العام).',
      });
      return;
    }
    if (isDevPreviewOrigin(saved)) {
      setUrlNotice({
        kind: 'err',
        text: 'هذا رابط تطوير مؤقت (ais-dev) ولن يفتح لدى الموظفين. الصق الرابط العام بعد النشر (Deploy).',
      });
      return;
    }
    setPublicUrlInput(saved);
    setEffectiveBaseUrl(saved);
    setUrlNotice({ kind: 'ok', text: 'تم حفظ رابط المنصة العام وتحديث رسالة الواتساب فوراً.' });
  };

  const handleSendReset = async () => {
    if (!memberEmail) {
      setResetFeedback({ kind: 'err', text: 'لا يوجد بريد إلكتروني مسجّل لهذا العضو.' });
      return;
    }
    setResetSending(true);
    setResetFeedback(null);
    try {
      await onSendPasswordResetEmail(memberEmail);
      setResetFeedback({
        kind: 'ok',
        text: `تم إرسال رابط تعيين كلمة مرور جديدة إلى ${memberEmail}.`,
      });
    } catch (err) {
      setResetFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'تعذر إرسال رابط إعادة التعيين.',
      });
    } finally {
      setResetSending(false);
    }
  };

  return (
    <div
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-labelledby="member-credentials-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 overflow-y-auto"
    >
      <div className="w-full max-w-xl rounded-2xl bg-white border border-slate-200 overflow-hidden my-auto">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-6 py-4 border-b border-slate-200 bg-slate-50/70">
          <div>
            <h2
              id="member-credentials-modal-title"
              className="text-base font-bold text-slate-900 flex items-center gap-2"
            >
              <MessageSquare className="h-4 w-4 text-emerald-700" />
              <span>إرسال بيانات الدخول عبر واتساب</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {member.name} · {member.departmentName} · {getRoleLabel(member.role)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق النافذة"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-6 space-y-4 max-h-[78vh] overflow-y-auto">
          {/* Credentials Card: Email + Random Temporary Password */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                <KeyRound className="h-4 w-4 text-[#0F766E]" />
                <span>بيانات الدخول المُنشأة للحساب</span>
              </div>
              <span
                className={`text-[11px] font-semibold ${
                  member.mustChangePassword ? 'text-amber-700' : 'text-emerald-700'
                }`}
              >
                {member.mustChangePassword
                  ? 'سيُجبر الموظف على تغيير كلمة المرور عند أول دخول'
                  : 'تم تغيير كلمة المرور من قِبل الموظف'}
              </span>
            </div>

            {/* Email row */}
            <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-3.5 py-2.5">
              <div className="min-w-0">
                <div className="text-[11px] text-slate-500 flex items-center gap-1">
                  <Mail className="h-3 w-3" />
                  <span>البريد الإلكتروني للدخول</span>
                </div>
                <div dir="ltr" className="text-xs font-mono font-semibold text-slate-900 truncate mt-0.5">
                  {memberEmail || 'غير محدد'}
                </div>
              </div>
              {memberEmail && (
                <button
                  type="button"
                  onClick={() => copyText(memberEmail, 'email')}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer shrink-0"
                >
                  {copiedField === 'email' ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>{copiedField === 'email' ? 'نُسخ' : 'نسخ'}</span>
                </button>
              )}
            </div>

            {/* Temporary Password row (only while mustChangePassword is true) */}
            {tempPassword ? (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-white px-3.5 py-3">
                <div>
                  <div className="text-[11px] text-slate-500">كلمة المرور المؤقتة العشوائية</div>
                  <div
                    dir="ltr"
                    data-testid="credentials-modal-temp-password"
                    className="mt-0.5 text-xl font-mono font-bold tracking-[0.2em] text-slate-900 tabular-nums"
                  >
                    {tempPassword}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => copyText(tempPassword, 'password')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700 cursor-pointer shrink-0"
                >
                  {copiedField === 'password' ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                      <span>تم النسخ</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>نسخ كلمة المرور</span>
                    </>
                  )}
                </button>
              </div>
            ) : (
              <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-3 flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-slate-600">
                  تم تأمين الحساب بكلمة مرور خاصة بالموظف. إذا نسيها يمكنك إرسال رابط إعادة تعيين لبريده.
                </div>
                {memberEmail && (
                  <button
                    type="button"
                    disabled={resetSending}
                    onClick={handleSendReset}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 disabled:opacity-50 px-3 py-1.5 text-xs font-semibold text-slate-800 cursor-pointer"
                  >
                    <Send className="h-3.5 w-3.5 text-[#0F766E]" />
                    <span>{resetSending ? 'جاري الإرسال...' : 'إرسال إعادة تعيين للبريد'}</span>
                  </button>
                )}
              </div>
            )}

            {resetFeedback && (
              <div
                className={`text-[11px] font-medium ${
                  resetFeedback.kind === 'ok' ? 'text-emerald-700' : 'text-rose-700'
                }`}
              >
                {resetFeedback.text}
              </div>
            )}
          </div>

          {/* Public Platform URL setting (shows warning if ais-dev) */}
          <div
            className={`rounded-xl border p-3.5 space-y-2 ${
              usingDevPreviewUrl
                ? 'border-amber-300 bg-amber-50/80'
                : 'border-slate-200 bg-slate-50/70'
            }`}
          >
            <div className="flex items-start gap-2">
              {usingDevPreviewUrl ? (
                <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
              ) : (
                <Globe className="h-4 w-4 text-[#0F766E] shrink-0 mt-0.5" />
              )}
              <div className="text-xs leading-relaxed">
                <div className="font-bold text-slate-900">
                  {usingDevPreviewUrl
                    ? 'تنبيه: الرابط الحالي هو رابط المعاينة (ais-dev)'
                    : 'رابط المنصة العام المرفق في الرسالة'}
                </div>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  {usingDevPreviewUrl
                    ? 'الصق الرابط المنشور (بعد Deploy) هنا لفتحه مباشرة على جوال الموظف.'
                    : 'يدخل الموظف مباشرة على هذا الرابط بالبريد الإلكتروني وكلمة المرور المؤقتة.'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="url"
                dir="ltr"
                value={publicUrlInput}
                onChange={(e) => setPublicUrlInput(e.target.value)}
                placeholder={effectiveBaseUrl}
                className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-mono text-slate-800 focus:border-[#0F766E] focus:outline-none"
              />
              <button
                type="button"
                onClick={handleSavePublicUrl}
                className="rounded-lg bg-slate-900 hover:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer shrink-0"
              >
                تحديث الرابط
              </button>
            </div>

            {urlNotice && (
              <div
                className={`text-[11px] font-medium ${
                  urlNotice.kind === 'ok' ? 'text-emerald-700' : 'text-rose-700'
                }`}
              >
                {urlNotice.text}
              </div>
            )}
          </div>

          {/* Recipient WhatsApp Phone */}
          <div className="space-y-1">
            <label htmlFor="cred-wa-phone" className="block text-xs font-semibold text-slate-700">
              رقم جوال الموظف على واتساب
            </label>
            <input
              id="cred-wa-phone"
              type="tel"
              dir="ltr"
              value={phoneInput}
              onChange={(e) => setPhoneInput(e.target.value)}
              placeholder="+9665XXXXXXXX"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-900 focus:border-[#0F766E] focus:outline-none"
            />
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
        </div>

        {/* Footer Actions */}
        {waPayload && (
          <div className="px-6 py-4 border-t border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2.5">
            {authMode === 'demo' && member.mustChangePassword && onPreviewFirstLogin ? (
              <button
                type="button"
                onClick={() => onPreviewFirstLogin(member, tempPassword)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 px-3.5 py-2.5 text-xs font-semibold text-slate-800 cursor-pointer"
              >
                <Eye className="h-3.5 w-3.5 text-[#0F766E]" />
                <span>معاينة شاشة أول دخول للموظف</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-300 bg-white hover:bg-slate-100 px-4 py-2.5 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                إغلاق
              </button>
            )}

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
