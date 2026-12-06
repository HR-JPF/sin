import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogOut,
  ShieldCheck,
} from 'lucide-react';
import type { UserProfile } from '../types';
import { getRoleLabel, validateNewPassword } from '../utils/workflow';

interface ForcePasswordChangeViewProps {
  currentUser: UserProfile;
  authMode: 'firebase' | 'demo';
  tempPasswordHint?: string;
  onChangePassword: (newPassword: string, currentPassword?: string) => Promise<void>;
  onLogout: () => void;
}

export function ForcePasswordChangeView({
  currentUser,
  authMode,
  tempPasswordHint,
  onChangePassword,
  onLogout,
}: ForcePasswordChangeViewProps) {
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [needsReauth, setNeedsReauth] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hasMinLen = newPassword.length >= 8;
  const hasLetterAndDigit = /[A-Za-z]/.test(newPassword) && /\d/.test(newPassword);
  const matchesConfirm = newPassword.length > 0 && newPassword === confirmPassword;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const validation = validateNewPassword(
      newPassword,
      confirmPassword,
      currentPassword || tempPasswordHint
    );
    if (!validation.valid) {
      setError(validation.error || 'كلمة المرور غير صالحة.');
      return;
    }

    if (needsReauth && !currentPassword.trim()) {
      setError('يرجى إدخال كلمة المرور المؤقتة الحالية لتأكيد الهوية قبل التغيير.');
      return;
    }

    setSubmitting(true);
    try {
      await onChangePassword(newPassword, currentPassword.trim() || undefined);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/requires-recent-login') {
        setNeedsReauth(true);
        setError('انتهت مهلة الجلسة الأمنية. يرجى إدخال كلمة المرور المؤقتة الحالية ثم إعادة المحاولة.');
      } else {
        setError(
          err instanceof Error ? err.message : 'تعذر تحديث كلمة المرور. يرجى المحاولة مرة أخرى.'
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div dir="rtl" className="min-h-screen bg-[#F8FAFC] flex flex-col">
      {/* Top Bar */}
      <header className="bg-white border-b border-slate-200 px-4 sm:px-8 min-h-16 py-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#0F766E] text-white font-bold text-base">
            و
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold text-slate-900 truncate">
              وثّق · تأمين الحساب عند أول دخول
            </div>
            <div className="text-[11px] text-slate-500 truncate">
              شركة آفاق الأعمال المتقدمة
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 cursor-pointer shrink-0 whitespace-nowrap"
        >
          <LogOut className="h-3.5 w-3.5" />
          <span>تسجيل الخروج</span>
        </button>
      </header>

      <main className="flex-1 flex items-center justify-center p-4 sm:p-8">
        <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 overflow-hidden shadow-sm">
          {/* Dark Corporate Header */}
          <div className="bg-slate-950 text-white px-6 py-5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-300">
                <Lock className="h-3.5 w-3.5" />
                <span>خطوة إجبارية قبل الدخول</span>
              </span>
              <ShieldCheck className="h-5 w-5 text-[#14B8A6]" />
            </div>
            <h1 className="text-lg font-bold leading-snug">
              مرحباً أ. {currentUser.name}
            </h1>
            <p className="text-xs text-slate-300 leading-relaxed">
              {currentUser.departmentName} · {currentUser.roleTitle || getRoleLabel(currentUser.role)} · الصلاحية:{' '}
              <span className="text-white font-semibold">{getRoleLabel(currentUser.role)}</span>
            </p>
            {authMode === 'demo' && (
              <div className="text-[11px] text-emerald-300 pt-1">
                وضع المعاينة التفاعلية — بعد تغيير كلمة المرور ستدخل مباشرة لإضافة توقيعك الثابت.
              </div>
            )}
          </div>

          <form onSubmit={handleSubmit} className="p-6 space-y-4">
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-900 leading-relaxed flex items-start gap-2.5">
              <KeyRound className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
              <div>
                تم إنشاء حسابك بكلمة مرور مؤقتة من إدارة النظام. لحماية معاملاتك وتواقيعك الرسمية،
                يجب تعيين <span className="font-bold">كلمة مرور شخصية جديدة</span> قبل فتح المنصة.
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 flex items-start gap-2"
              >
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {needsReauth && (
              <div className="space-y-1">
                <label
                  htmlFor="force-current-password"
                  className="block text-xs font-semibold text-slate-700"
                >
                  كلمة المرور المؤقتة الحالية
                </label>
                <input
                  id="force-current-password"
                  type="password"
                  dir="ltr"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="أدخل كلمة المرور المؤقتة التي وصلتك عبر واتساب"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-mono focus:border-[#0F766E] focus:outline-none"
                />
              </div>
            )}

            <div className="space-y-1">
              <label
                htmlFor="force-new-password"
                className="block text-xs font-semibold text-slate-700"
              >
                كلمة المرور الجديدة *
              </label>
              <div className="relative">
                <input
                  id="force-new-password"
                  type={showNew ? 'text' : 'password'}
                  dir="ltr"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="8 خانات على الأقل (أحرف وأرقام)"
                  className="w-full rounded-lg border border-slate-300 bg-white pl-10 pr-3.5 py-2.5 text-sm focus:border-[#0F766E] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowNew((v) => !v)}
                  aria-label={showNew ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  {showNew ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="force-confirm-password"
                className="block text-xs font-semibold text-slate-700"
              >
                تأكيد كلمة المرور الجديدة *
              </label>
              <div className="relative">
                <input
                  id="force-confirm-password"
                  type={showConfirm ? 'text' : 'password'}
                  dir="ltr"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="أعد كتابة كلمة المرور الجديدة"
                  className="w-full rounded-lg border border-slate-300 bg-white pl-10 pr-3.5 py-2.5 text-sm focus:border-[#0F766E] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirm((v) => !v)}
                  aria-label={showConfirm ? 'إخفاء التأكيد' : 'إظهار التأكيد'}
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {/* Live Password Policy Checklist */}
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 space-y-1.5 text-[11px]">
              <div className={`flex items-center gap-1.5 ${hasMinLen ? 'text-emerald-700 font-semibold' : 'text-slate-500'}`}>
                <CheckCircle2 className={`h-3.5 w-3.5 shrink-0 ${hasMinLen ? 'text-emerald-600' : 'text-slate-300'}`} />
                <span>8 خانات على الأقل</span>
              </div>
              <div className={`flex items-center gap-1.5 ${hasLetterAndDigit ? 'text-emerald-700 font-semibold' : 'text-slate-500'}`}>
                <CheckCircle2 className={`h-3.5 w-3.5 shrink-0 ${hasLetterAndDigit ? 'text-emerald-600' : 'text-slate-300'}`} />
                <span>تحتوي على أحرف إنجليزية وأرقام معاً</span>
              </div>
              <div className={`flex items-center gap-1.5 ${matchesConfirm ? 'text-emerald-700 font-semibold' : 'text-slate-500'}`}>
                <CheckCircle2 className={`h-3.5 w-3.5 shrink-0 ${matchesConfirm ? 'text-emerald-600' : 'text-slate-300'}`} />
                <span>تطابق كلمتي المرور</span>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full flex items-center justify-center gap-2 rounded-lg bg-[#0F766E] hover:bg-[#0D5C56] disabled:opacity-50 px-4 py-3 text-sm font-semibold text-white transition-colors cursor-pointer"
            >
              <Lock className="h-4 w-4" />
              <span>{submitting ? 'جاري حفظ كلمة المرور...' : 'حفظ كلمة المرور والدخول للمنصة'}</span>
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}
