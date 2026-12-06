import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Eraser,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogIn,
  Mail,
  PenTool,
  ShieldCheck,
  Smartphone,
  Upload,
} from 'lucide-react';
import type { MemberInvitation } from '../types';
import {
  getRoleLabel,
  isInviteValid,
  verifyInviteChallenge,
} from '../utils/workflow';

interface InviteOnboardingViewProps {
  token: string;
  invite: MemberInvitation | null;
  loading: boolean;
  isDemoMode: boolean;
  initialEmail?: string;
  initialPhone?: string;
  onCompleteEmailOnboarding: (payload: {
    email: string;
    password: string;
    name: string;
    phone: string;
    employeeNumber: string;
    proposedSignatureUrl: string;
    declarationAcceptedAt: string;
  }) => Promise<void>;
  onCompleteGoogleOnboarding: (payload: {
    name: string;
    phone: string;
    employeeNumber: string;
    proposedSignatureUrl: string;
    declarationAcceptedAt: string;
  }) => Promise<void>;
  onExitToLogin: () => void;
}

const MAX_CHALLENGE_ATTEMPTS = 5;

export function InviteOnboardingView({
  token,
  invite,
  loading,
  isDemoMode,
  initialEmail,
  initialPhone,
  onCompleteEmailOnboarding,
  onCompleteGoogleOnboarding,
  onExitToLogin,
}: InviteOnboardingViewProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);

  // Step 1: Challenge verification
  const [challengeInput, setChallengeInput] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [step1Error, setStep1Error] = useState<string | null>(null);

  // Step 2: Account credentials (any corporate/personal email + password OR Google)
  const [authMethod, setAuthMethod] = useState<'email' | 'google'>('email');
  const [email, setEmail] = useState(initialEmail || '');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [step2Error, setStep2Error] = useState<string | null>(null);

  // Step 3: Profile completion + fixed signature + declaration
  const [fullName, setFullName] = useState(invite?.memberName || '');
  const [phone, setPhone] = useState(initialPhone || '+9665');
  const [employeeNumber, setEmployeeNumber] = useState('');
  const [captureTab, setCaptureTab] = useState<'draw' | 'upload'>('draw');
  const [inkColor, setInkColor] = useState('#0F172A');
  const [drawing, setDrawing] = useState(false);
  const [hasStroke, setHasStroke] = useState(false);
  const [uploadedSigUrl, setUploadedSigUrl] = useState<string | null>(null);
  const [declarationAccepted, setDeclarationAccepted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Sync name, email & phone once invite loads
  React.useEffect(() => {
    if (invite?.memberName && !fullName) {
      setFullName(invite.memberName);
    }
    if (initialEmail && !email) {
      setEmail(initialEmail);
    }
    if (initialPhone && phone === '+9665') {
      setPhone(initialPhone);
    }
  }, [invite?.memberName, initialEmail, initialPhone]);

  const validity = isInviteValid(invite);

  // Pointer signature canvas handlers
  const getPos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const { x, y } = getPos(e);
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    setDrawing(true);
    setHasStroke(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing) return;
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const { x, y } = getPos(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const handlePointerUp = () => setDrawing(false);

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
    setHasStroke(false);
  };

  const handleUploadSig = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setUploadedSigUrl(String(reader.result));
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleVerifyStep1 = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invite) return;
    if (failedAttempts >= MAX_CHALLENGE_ATTEMPTS) return;

    setStep1Error(null);
    setVerifying(true);
    try {
      const ok = await verifyInviteChallenge(invite.token, challengeInput, invite.verificationHash);
      if (!ok) {
        const nextAttempts = failedAttempts + 1;
        setFailedAttempts(nextAttempts);
        if (nextAttempts >= MAX_CHALLENGE_ATTEMPTS) {
          setStep1Error(
            'تجاوزت الحد الأقصى لمحاولات التحقق الخاطئة. يرجى التواصل مع مدير النظام لتجديد رابط الدعوة.'
          );
        } else {
          setStep1Error(
            invite.verificationMode === 'phone_last4'
              ? `الأرقام الأربعة المدخلة غير مطابقة لرقم الجوال المسجّل (المتبقي ${MAX_CHALLENGE_ATTEMPTS - nextAttempts} محاولات).`
              : `رمز التفعيل غير صحيح (المتبقي ${MAX_CHALLENGE_ATTEMPTS - nextAttempts} محاولات).`
          );
        }
        return;
      }
      setStep(2);
    } finally {
      setVerifying(false);
    }
  };

  const handleContinueEmailStep2 = (e: React.FormEvent) => {
    e.preventDefault();
    setStep2Error(null);
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setStep2Error('يرجى إدخال بريد إلكتروني صحيح (بريد الشركة أو بريدك الشخصي).');
      return;
    }
    if (password.length < 8) {
      setStep2Error('يجب أن تتكون كلمة المرور من 8 أحرف أو أرقام على الأقل.');
      return;
    }
    if (password !== confirmPassword) {
      setStep2Error('كلمتا المرور غير متطابقتين. يرجى التأكد وإعادة المحاولة.');
      return;
    }
    setAuthMethod('email');
    setStep(3);
  };

  const handleChooseGoogleStep2 = () => {
    setStep2Error(null);
    setAuthMethod('google');
    setStep(3);
  };

  const handleFinalizeStep3 = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    if (!fullName.trim()) {
      setSubmitError('يرجى إدخال الاسم الكامل.');
      return;
    }
    if (!employeeNumber.trim()) {
      setSubmitError('يرجى إدخال الرقم الوظيفي أو رقم الهوية لإتمام التفعيل.');
      return;
    }

    let sigDataUrl = '';
    if (captureTab === 'draw') {
      if (!hasStroke || !canvasRef.current) {
        setSubmitError('يرجى رسم توقيعك الثابت داخل المربع أولاً أو رفع صورة التوقيع.');
        return;
      }
      sigDataUrl = canvasRef.current.toDataURL('image/png');
    } else {
      if (!uploadedSigUrl) {
        setSubmitError('يرجى اختيار صورة التوقيع الثابت (PNG / JPG).');
        return;
      }
      sigDataUrl = uploadedSigUrl;
    }

    if (!declarationAccepted) {
      setSubmitError('يجب الموافقة على إقرار اعتماد التوقيع الإلكتروني قبل إتمام التفعيل.');
      return;
    }

    setSubmitting(true);
    const declarationAcceptedAt = new Date().toISOString();
    try {
      if (authMethod === 'email') {
        await onCompleteEmailOnboarding({
          email: email.trim(),
          password,
          name: fullName.trim(),
          phone: phone.trim(),
          employeeNumber: employeeNumber.trim(),
          proposedSignatureUrl: sigDataUrl,
          declarationAcceptedAt,
        });
      } else {
        await onCompleteGoogleOnboarding({
          name: fullName.trim(),
          phone: phone.trim(),
          employeeNumber: employeeNumber.trim(),
          proposedSignatureUrl: sigDataUrl,
          declarationAcceptedAt,
        });
      }
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : 'حدث خطأ أثناء تفعيل العضوية. يرجى التحقق من البيانات والمحاولة مجدداً.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div dir="rtl" className="min-h-screen bg-[#F8FAFC] flex flex-col">
      {/* Top Bar */}
      <header className="bg-white border-b border-slate-200 px-4 sm:px-6 min-h-16 py-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-xl bg-[#0F766E] text-white font-bold text-base sm:text-lg">
            و
          </div>
          <div className="min-w-0">
            <div className="text-sm sm:text-base font-bold text-slate-900 truncate">
              وثّق · تفعيل العضوية
            </div>
            <div className="text-[10px] sm:text-[11px] text-slate-500 truncate">
              شركة آفاق الأعمال المتقدمة
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onExitToLogin}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-slate-700 cursor-pointer shrink-0 whitespace-nowrap"
        >
          <ArrowRight className="h-3.5 w-3.5 shrink-0" />
          <span className="hidden sm:inline">العودة لتسجيل الدخول</span>
          <span className="sm:hidden">تسجيل الدخول</span>
        </button>
      </header>

      <main className="flex-1 flex items-center justify-center p-4 sm:p-8">
        <div className="w-full max-w-lg space-y-5">
          {loading ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-sm text-slate-500">
              جاري التحقق من رابط الدعوة ({token})...
            </div>
          ) : !invite || !validity.valid ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-4">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
                <AlertTriangle className="h-6 w-6" />
              </div>
              <div className="space-y-1">
                <h1 className="text-lg font-bold text-slate-900">تعذر فتح رابط الدعوة</h1>
                <p className="text-xs text-slate-600 leading-relaxed max-w-sm mx-auto">
                  {validity.reason || 'رابط الدعوة غير صالح أو منتهي الصلاحية.'}
                </p>
              </div>
              <button
                type="button"
                onClick={onExitToLogin}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#0F766E] hover:bg-[#0D5C56] px-5 py-2.5 text-xs font-semibold text-white cursor-pointer"
              >
                <span>الانتقال إلى صفحة تسجيل الدخول</span>
              </button>
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
              {/* Invited Member Context Banner */}
              <div className="bg-slate-950 text-white px-6 py-5 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-xs text-teal-400 font-semibold">
                      دعوة انضمام رسمية{isDemoMode ? ' (وضع المعاينة)' : ''}
                    </div>
                    <h1 className="text-lg font-bold mt-0.5">أهلاً بك أ. {invite.memberName}</h1>
                    <div className="text-xs text-slate-300 mt-1">
                      {invite.departmentName} · {invite.roleTitle || getRoleLabel(invite.role)} ·
                      الصلاحية: <strong className="text-white">{getRoleLabel(invite.role)}</strong>
                    </div>
                  </div>
                  <ShieldCheck className="h-6 w-6 text-teal-400 shrink-0" />
                </div>

                {/* 3-Step Indicator */}
                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-800 text-[11px]">
                  {(
                    [
                      { num: 1, label: '1. التحقق' },
                      { num: 2, label: '2. بيانات الدخول' },
                      { num: 3, label: '3. البيانات والتوقيع' },
                    ] as const
                  ).map((s) => (
                    <div
                      key={s.num}
                      className={`rounded-lg px-2.5 py-1.5 text-center font-semibold ${
                        step === s.num
                          ? 'bg-[#0F766E] text-white'
                          : step > s.num
                          ? 'bg-emerald-950/70 text-emerald-300'
                          : 'bg-slate-900 text-slate-400'
                      }`}
                    >
                      {step > s.num ? '✓ ' : ''}
                      {s.label}
                    </div>
                  ))}
                </div>
              </div>

              <div className="p-6">
                {/* STEP 1: Identity Challenge */}
                {step === 1 && (
                  <form onSubmit={handleVerifyStep1} className="space-y-4">
                    <div className="flex items-start gap-3 rounded-xl bg-slate-50 border border-slate-200 p-4">
                      {invite.verificationMode === 'phone_last4' ? (
                        <Smartphone className="h-5 w-5 text-[#0F766E] shrink-0 mt-0.5" />
                      ) : (
                        <KeyRound className="h-5 w-5 text-[#0F766E] shrink-0 mt-0.5" />
                      )}
                      <div className="space-y-1">
                        <div className="text-xs font-bold text-slate-900">
                          {invite.verificationMode === 'phone_last4'
                            ? 'التحقق عبر آخر 4 أرقام من جوالك'
                            : 'التحقق عبر رمز التفعيل (4 خانات)'}
                        </div>
                        <p className="text-xs text-slate-600 leading-relaxed">
                          {invite.verificationMode === 'phone_last4'
                            ? 'أدخل آخر 4 أرقام من رقم الجوال المسجّل لدى الإدارة لفتح خطوات تفعيل حسابك.'
                            : 'أدخل رمز التفعيل العشوائي المكوّن من 4 أرقام أو أحرف الذي وصلك من مدير النظام.'}
                        </p>
                      </div>
                    </div>

                    {step1Error && (
                      <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
                        {step1Error}
                      </div>
                    )}

                    <div className="space-y-1.5">
                      <label
                        htmlFor="invite-challenge-input"
                        className="block text-xs font-semibold text-slate-700"
                      >
                        {invite.verificationMode === 'phone_last4'
                          ? 'آخر 4 أرقام من الجوال'
                          : 'رمز التفعيل (4 خانات)'}
                      </label>
                      <input
                        id="invite-challenge-input"
                        type="text"
                        dir="ltr"
                        required
                        autoFocus
                        maxLength={8}
                        disabled={failedAttempts >= MAX_CHALLENGE_ATTEMPTS}
                        value={challengeInput}
                        onChange={(e) => setChallengeInput(e.target.value)}
                        placeholder={invite.verificationMode === 'phone_last4' ? '7766' : 'W7K4'}
                        className="w-full rounded-xl border border-slate-300 px-4 py-3 text-center text-xl font-mono font-bold tracking-[0.4em] uppercase text-slate-900 focus:border-[#0F766E] focus:outline-none disabled:bg-slate-100"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={verifying || failedAttempts >= MAX_CHALLENGE_ATTEMPTS}
                      className="w-full rounded-lg bg-[#0F766E] hover:bg-[#0D5C56] disabled:opacity-50 px-4 py-3 text-sm font-semibold text-white cursor-pointer"
                    >
                      {verifying ? 'جاري التحقق...' : 'التحقق والمتابعة'}
                    </button>
                  </form>
                )}

                {/* STEP 2: Create Credentials (Corporate/Personal Email + Password OR Google) */}
                {step === 2 && (
                  <div className="space-y-5">
                    <div className="space-y-1">
                      <h2 className="text-base font-bold text-slate-900">إنشاء بيانات تسجيل الدخول</h2>
                      <p className="text-xs text-slate-500 leading-relaxed">
                        يمكنك استخدام <strong>أي بريد إلكتروني</strong> (بريد الشركة الرسمي أو
                        Outlook أو Yahoo أو Gmail) مع كلمة مرور خاصة بك، أو التفعيل المباشر بحساب
                        Google.
                      </p>
                    </div>

                    {step2Error && (
                      <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
                        {step2Error}
                      </div>
                    )}

                    <form onSubmit={handleContinueEmailStep2} className="space-y-3.5">
                      <div className="space-y-1">
                        <label
                          htmlFor="onboard-email"
                          className="block text-xs font-semibold text-slate-700"
                        >
                          البريد الإلكتروني (شركة أو شخصي)
                        </label>
                        <div className="relative">
                          <Mail className="h-4 w-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            id="onboard-email"
                            type="email"
                            dir="ltr"
                            required
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            placeholder="name@company.com"
                            className="w-full rounded-lg border border-slate-300 pr-9 pl-3 py-2.5 text-xs text-slate-900 focus:border-[#0F766E] focus:outline-none"
                          />
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label
                          htmlFor="onboard-password"
                          className="block text-xs font-semibold text-slate-700"
                        >
                          كلمة المرور الجديدة (8 أحرف على الأقل)
                        </label>
                        <div className="relative">
                          <Lock className="h-4 w-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            id="onboard-password"
                            type={showPassword ? 'text' : 'password'}
                            dir="ltr"
                            required
                            minLength={8}
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder="••••••••"
                            className="w-full rounded-lg border border-slate-300 pr-9 pl-9 py-2.5 text-xs text-slate-900 focus:border-[#0F766E] focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((v) => !v)}
                            aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                            className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                          >
                            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                          </button>
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label
                          htmlFor="onboard-confirm-password"
                          className="block text-xs font-semibold text-slate-700"
                        >
                          تأكيد كلمة المرور
                        </label>
                        <input
                          id="onboard-confirm-password"
                          type={showPassword ? 'text' : 'password'}
                          dir="ltr"
                          required
                          minLength={8}
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          placeholder="••••••••"
                          className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-xs text-slate-900 focus:border-[#0F766E] focus:outline-none"
                        />
                      </div>

                      <button
                        type="submit"
                        className="w-full rounded-lg bg-[#0F766E] hover:bg-[#0D5C56] px-4 py-2.5 text-xs font-semibold text-white cursor-pointer"
                      >
                        المتابعة بالبريد الإلكتروني وكلمة المرور
                      </button>
                    </form>

                    <div className="relative py-1">
                      <div className="absolute inset-0 flex items-center">
                        <div className="w-full border-t border-slate-200" />
                      </div>
                      <div className="relative flex justify-center text-[11px]">
                        <span className="bg-white px-3 text-slate-400">أو</span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleChooseGoogleStep2}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-4 py-2.5 text-xs font-semibold text-slate-800 cursor-pointer"
                    >
                      <LogIn className="h-4 w-4 text-[#0F766E]" />
                      <span>التفعيل باستخدام حساب Google</span>
                    </button>
                  </div>
                )}

                {/* STEP 3: Required Profile Details + Fixed Signature + Declaration */}
                {step === 3 && (
                  <form onSubmit={handleFinalizeStep3} className="space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h2 className="text-base font-bold text-slate-900">
                          إكمال البيانات والتوقيع الثابت
                        </h2>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          طريقة الدخول المختارة:{' '}
                          <strong className="text-slate-800">
                            {authMethod === 'email' ? email : 'حساب Google'}
                          </strong>
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setStep(2)}
                        className="text-xs font-semibold text-[#0F766E] hover:underline cursor-pointer"
                      >
                        تغيير
                      </button>
                    </div>

                    {submitError && (
                      <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 leading-relaxed">
                        {submitError}
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1 sm:col-span-2">
                        <label htmlFor="onboard-name" className="block text-xs font-semibold text-slate-700">
                          الاسم الكامل
                        </label>
                        <input
                          id="onboard-name"
                          type="text"
                          required
                          value={fullName}
                          onChange={(e) => setFullName(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-[#0F766E] focus:outline-none"
                        />
                      </div>

                      <div className="space-y-1">
                        <label htmlFor="onboard-empno" className="block text-xs font-semibold text-slate-700">
                          الرقم الوظيفي / الهوية <span className="text-rose-600">*</span>
                        </label>
                        <input
                          id="onboard-empno"
                          type="text"
                          dir="ltr"
                          required
                          value={employeeNumber}
                          onChange={(e) => setEmployeeNumber(e.target.value)}
                          placeholder="EMP-2045"
                          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono text-slate-900 focus:border-[#0F766E] focus:outline-none"
                        />
                      </div>

                      <div className="space-y-1">
                        <label htmlFor="onboard-phone" className="block text-xs font-semibold text-slate-700">
                          رقم الجوال
                        </label>
                        <input
                          id="onboard-phone"
                          type="tel"
                          dir="ltr"
                          required
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          placeholder="+9665XXXXXXXX"
                          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono text-slate-900 focus:border-[#0F766E] focus:outline-none"
                        />
                      </div>
                    </div>

                    {/* Signature Draw / Upload */}
                    <div className="space-y-2.5 pt-2 border-t border-slate-200">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                          <PenTool className="h-3.5 w-3.5 text-[#0F766E]" />
                          <span>التوقيع الثابت المعتمد (يُرسل لموافقة مدير النظام)</span>
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100 text-xs">
                        <button
                          type="button"
                          onClick={() => setCaptureTab('draw')}
                          className={`rounded-md py-1.5 font-semibold cursor-pointer ${
                            captureTab === 'draw'
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-600'
                          }`}
                        >
                          رسم التوقيع
                        </button>
                        <button
                          type="button"
                          onClick={() => setCaptureTab('upload')}
                          className={`rounded-md py-1.5 font-semibold cursor-pointer ${
                            captureTab === 'upload'
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-600'
                          }`}
                        >
                          رفع صورة توقيع
                        </button>
                      </div>

                      {captureTab === 'draw' ? (
                        <div className="space-y-2">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              {['#0F172A', '#0F766E', '#1D4ED8'].map((c) => (
                                <button
                                  key={c}
                                  type="button"
                                  onClick={() => setInkColor(c)}
                                  style={{ backgroundColor: c }}
                                  aria-label={`لون الحبر ${c}`}
                                  className={`w-5 h-5 rounded-full cursor-pointer ${
                                    inkColor === c ? 'ring-2 ring-offset-2 ring-slate-900' : ''
                                  }`}
                                />
                              ))}
                            </div>
                            <button
                              type="button"
                              onClick={clearCanvas}
                              className="inline-flex items-center gap-1 text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
                            >
                              <Eraser className="h-3.5 w-3.5" />
                              <span>مسح</span>
                            </button>
                          </div>
                          <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 overflow-hidden">
                            <canvas
                              ref={canvasRef}
                              data-testid="onboarding-signature-canvas"
                              width={520}
                              height={160}
                              onPointerDown={handlePointerDown}
                              onPointerMove={handlePointerMove}
                              onPointerUp={handlePointerUp}
                              onPointerCancel={handlePointerUp}
                              className="w-full h-36 touch-none cursor-crosshair bg-white"
                            />
                          </div>
                        </div>
                      ) : (
                        <label className="flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 py-6 px-4 text-center hover:border-[#0F766E] cursor-pointer">
                          <Upload className="h-5 w-5 text-[#0F766E]" />
                          <span className="text-xs font-semibold text-slate-700">
                            اختر صورة توقيع بخلفية بيضاء أو شفافة (PNG / JPG)
                          </span>
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            onChange={handleUploadSig}
                            className="sr-only"
                          />
                          {uploadedSigUrl && (
                            <img
                              src={uploadedSigUrl}
                              alt="معاينة التوقيع المرفوع"
                              className="max-h-20 mt-2 object-contain"
                            />
                          )}
                        </label>
                      )}
                    </div>

                    {/* Mandatory Legal Declaration */}
                    <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={declarationAccepted}
                        onChange={(e) => setDeclarationAccepted(e.target.checked)}
                        className="mt-0.5 h-4 w-4 accent-[#0F766E] shrink-0"
                      />
                      <span className="text-[11px] text-slate-700 leading-relaxed">
                        أقرّ بأن التوقيع الإلكتروني المرفق هو توقيعي المعتمد، وأتحمّل كامل المسؤولية
                        النظامية عن جميع المستندات التي أوقّعها عبر منصة وثّق، وأعلم أنه لن يُفعّل
                        للاستخدام إلا بعد موافقة مدير النظام.
                      </span>
                    </label>

                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#0F766E] hover:bg-[#0D5C56] disabled:opacity-50 px-4 py-3 text-sm font-semibold text-white cursor-pointer"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      <span>
                        {submitting
                          ? 'جاري تفعيل العضوية وإرسال التوقيع...'
                          : 'إتمام التفعيل وإرسال التوقيع للاعتماد'}
                      </span>
                    </button>
                  </form>
                )}
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
