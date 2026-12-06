import React, { useState } from 'react';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogIn,
  Mail,
  QrCode,
  ShieldCheck,
} from 'lucide-react';

interface LoginViewProps {
  onGoogleSignIn: () => void;
  onEmailSignIn: (email: string, password: string) => Promise<void>;
  onForgotPassword: (email: string) => Promise<void>;
  onOpenInviteToken: (token: string) => void;
  onEnterDemoMode: (role: 'admin' | 'supervisor' | 'employee') => void;
  signingIn: boolean;
  errorMessage: string | null;
}

export function LoginView({
  onGoogleSignIn,
  onEmailSignIn,
  onForgotPassword,
  onOpenInviteToken,
  onEnterDemoMode,
  signingIn,
  errorMessage,
}: LoginViewProps) {
  const [mode, setMode] = useState<'login' | 'forgot'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [resetEmail, setResetEmail] = useState('');
  const [resetSending, setResetSending] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);

  const [showInviteBox, setShowInviteBox] = useState(false);
  const [inviteInput, setInviteInput] = useState('');

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) return;
    await onEmailSignIn(email.trim(), password);
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetError(null);
    setResetSent(false);
    const target = resetEmail.trim();
    if (!target || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(target)) {
      setResetError('يرجى إدخال بريد إلكتروني صحيح لاستلام رابط إعادة التعيين.');
      return;
    }
    setResetSending(true);
    try {
      await onForgotPassword(target);
      setResetSent(true);
    } catch (err) {
      setResetError(
        err instanceof Error
          ? err.message
          : 'تعذر إرسال رابط إعادة التعيين حالياً. يرجى التأكد من صحة البريد والمحاولة مجدداً.'
      );
    } finally {
      setResetSending(false);
    }
  };

  const handleInviteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = inviteInput.trim();
    if (!raw) return;
    let extracted = raw;
    try {
      if (raw.includes('invite=')) {
        const parsed = new URL(raw.startsWith('http') ? raw : `https://example.com/${raw}`);
        const param = parsed.searchParams.get('invite');
        if (param) extracted = param;
      }
    } catch {
      const m = raw.match(/invite=([A-Za-z0-9_-]+)/);
      if (m) extracted = m[1];
    }
    onOpenInviteToken(extracted);
  };

  return (
    <div dir="rtl" className="min-h-screen bg-[#F8FAFC] flex flex-col-reverse lg:flex-row">
      {/* Right Panel (RTL Start): Clean Corporate Brand & Value Proposition */}
      <div className="lg:w-[45%] bg-slate-950 text-white p-6 sm:p-8 lg:p-14 flex flex-col justify-between">
        <div className="space-y-6 lg:space-y-8">
          <div className="hidden lg:flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#0F766E] text-white font-bold text-xl">
              و
            </div>
            <div>
              <div className="text-xl font-bold tracking-tight">وثّق</div>
              <div className="text-xs text-slate-400">منصة التوقيع الإلكتروني المؤسسي</div>
            </div>
          </div>

          <div className="space-y-3 lg:space-y-4 lg:pt-4">
            <h1 className="text-xl sm:text-2xl lg:text-3xl font-bold leading-snug tracking-tight text-white">
              اعتمادات وتوقيعات موثّقة بتسلسل إداري منضبط
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed max-w-md">
              نظام متكامل لشركتك لإدارة الأعضاء عبر دعوات واتساب الهجينة، التوقيعات الثابتة
              المعتمدة، الأختام الرسمية حسب الصلاحية، ومسارات الاعتماد مع تحقق فوري عبر رمز QR.
            </p>
          </div>

          <div className="grid gap-4 pt-2 max-w-md">
            <div className="flex items-start gap-3 border-t border-slate-800 pt-4">
              <Lock className="h-5 w-5 text-teal-400 shrink-0 mt-0.5" />
              <div>
                <div className="text-sm font-semibold text-white">دخول مرن بأي بريد إلكتروني أو Google</div>
                <div className="text-xs text-slate-400 mt-0.5">
                  يدعم بريد الشركات الرسمي (Outlook أو نطاق الشركة) أو Gmail مع استعادة كلمة المرور عبر البريد.
                </div>
              </div>
            </div>
            <div className="flex items-start gap-3 border-t border-slate-800 pt-4">
              <Building2 className="h-5 w-5 text-teal-400 shrink-0 mt-0.5" />
              <div>
                <div className="text-sm font-semibold text-white">تفعيل فوري للموظفين والمشرفين</div>
                <div className="text-xs text-slate-400 mt-0.5">
                  تنظيم الصلاحيات (موظف، مشرف، مدير إدارة، مدير نظام) وربط التوقيع الثابت بموافقة الإدارة.
                </div>
              </div>
            </div>
            <div className="flex items-start gap-3 border-t border-slate-800 pt-4">
              <QrCode className="h-5 w-5 text-teal-400 shrink-0 mt-0.5" />
              <div>
                <div className="text-sm font-semibold text-white">تحقق QR ومراقبة مهل SLA</div>
                <div className="text-xs text-slate-400 mt-0.5">
                  شهادة تحقق إلكترونية برمز QR لكل مستند وتنبيهات واتساب فورية للمعاملات المتأخرة.
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="pt-8 text-xs text-slate-500 flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-teal-500" />
          <span>شركة آفاق الأعمال المتقدمة المحدودة · مصادقة سحابية آمنة</span>
        </div>
      </div>

      {/* Left Panel: Sign-in / Forgot Password Card (Shown first on Mobile) */}
      <div className="flex-1 flex flex-col items-center justify-center p-5 sm:p-8 lg:p-12">
        <div className="w-full max-w-md space-y-5">
          {/* Mobile Brand Header */}
          <div className="flex lg:hidden items-center justify-center gap-2.5 pt-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0F766E] text-white font-bold text-lg">
              و
            </div>
            <div>
              <div className="text-lg font-bold tracking-tight text-slate-900">وثّق</div>
              <div className="text-[11px] text-slate-500">منصة التوقيع الإلكتروني المؤسسي</div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-5">
            {mode === 'forgot' ? (
              <div className="space-y-4">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setResetError(null);
                    setResetSent(false);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  <ArrowRight className="h-3.5 w-3.5" />
                  <span>العودة لتسجيل الدخول</span>
                </button>

                <div className="space-y-1">
                  <h2 className="text-xl font-bold text-slate-900">استعادة كلمة المرور</h2>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    أدخل بريدك الإلكتروني المسجّل (سواء كان بريد الشركة أو بريدك الشخصي) وسنرسل لك
                    رابطاً فورياً لتعيين كلمة مرور جديدة.
                  </p>
                </div>

                {resetError && (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 leading-relaxed">
                    {resetError}
                  </div>
                )}

                {resetSent ? (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 space-y-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-emerald-900">
                      <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                      <span>تم إرسال رابط إعادة تعيين كلمة المرور</span>
                    </div>
                    <p className="text-xs text-emerald-800 leading-relaxed">
                      تحقّق من صندوق الوارد (أو البريد غير المرغوب فيه) للعنوان{' '}
                      <strong dir="ltr">{resetEmail}</strong> واتبع الرابط لتعيين كلمة مرور جديدة.
                    </p>
                  </div>
                ) : (
                  <form onSubmit={handleForgotSubmit} className="space-y-3.5">
                    <div className="space-y-1">
                      <label htmlFor="reset-email" className="block text-xs font-semibold text-slate-700">
                        البريد الإلكتروني المسجّل
                      </label>
                      <div className="relative">
                        <Mail className="h-4 w-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="reset-email"
                          type="email"
                          dir="ltr"
                          required
                          autoFocus
                          value={resetEmail}
                          onChange={(e) => setResetEmail(e.target.value)}
                          placeholder="name@company.com"
                          className="w-full rounded-lg border border-slate-300 pr-9 pl-3 py-2.5 text-xs text-slate-900 focus:border-[#0F766E] focus:outline-none"
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={resetSending}
                      className="w-full rounded-lg bg-[#0F766E] hover:bg-[#0D5C56] disabled:opacity-60 text-white px-4 py-2.5 text-xs font-semibold cursor-pointer"
                    >
                      {resetSending ? 'جاري إرسال الرابط...' : 'إرسال رابط إعادة التعيين عبر البريد'}
                    </button>
                  </form>
                )}
              </div>
            ) : (
              <>
                <div className="space-y-1">
                  <h2 className="text-xl font-bold text-slate-900">تسجيل الدخول إلى المنصة</h2>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    ادخل ببريد الشركة أو بريدك الإلكتروني وكلمة المرور، أو باستخدام حساب Google لمزامنة
                    ملفاتك بين الكمبيوتر والجوال.
                  </p>
                </div>

                {errorMessage && (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 leading-relaxed">
                    {errorMessage}
                  </div>
                )}

                {/* Email & Password Form (Corporate or Personal Email) */}
                <form onSubmit={handleEmailSubmit} className="space-y-3">
                  <div className="space-y-1">
                    <label htmlFor="login-email" className="block text-xs font-semibold text-slate-700">
                      البريد الإلكتروني (شركة أو شخصي)
                    </label>
                    <div className="relative">
                      <Mail className="h-4 w-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="login-email"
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
                    <div className="flex items-center justify-between">
                      <label htmlFor="login-password" className="block text-xs font-semibold text-slate-700">
                        كلمة المرور
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setResetEmail(email);
                          setMode('forgot');
                        }}
                        className="text-[11px] font-semibold text-[#0F766E] hover:underline cursor-pointer"
                      >
                        نسيت كلمة المرور؟
                      </button>
                    </div>
                    <div className="relative">
                      <Lock className="h-4 w-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="login-password"
                        type={showPassword ? 'text' : 'password'}
                        dir="ltr"
                        required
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

                  <button
                    type="submit"
                    disabled={signingIn}
                    className="w-full flex items-center justify-center gap-2 rounded-lg bg-[#0F766E] hover:bg-[#0D5C56] disabled:opacity-60 text-white px-4 py-2.5 text-sm font-semibold transition-colors cursor-pointer"
                  >
                    <LogIn className="h-4 w-4" />
                    <span>{signingIn ? 'جاري تسجيل الدخول...' : 'تسجيل الدخول بالبريد وكلمة المرور'}</span>
                  </button>
                </form>

                <div className="relative">
                  <div className="absolute inset-0 flex items-center">
                    <div className="w-full border-t border-slate-200" />
                  </div>
                  <div className="relative flex justify-center text-[11px]">
                    <span className="bg-white px-3 text-slate-400">أو</span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={onGoogleSignIn}
                  disabled={signingIn}
                  className="w-full flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-60 text-slate-800 px-4 py-2.5 text-xs font-semibold transition-colors cursor-pointer"
                >
                  <LogIn className="h-4 w-4 text-[#0F766E]" />
                  <span>تسجيل الدخول بحساب Google</span>
                </button>

                {/* Manual Invite Token Disclosure */}
                <div className="pt-1 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setShowInviteBox((v) => !v)}
                    className="w-full flex items-center justify-center gap-1.5 text-xs font-semibold text-[#0F766E] hover:underline py-1 cursor-pointer"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    <span>لدي رابط أو رمز دعوة لتفعيل عضوية جديدة</span>
                  </button>
                  {showInviteBox && (
                    <form onSubmit={handleInviteSubmit} className="mt-2.5 flex items-center gap-2">
                      <input
                        type="text"
                        dir="ltr"
                        value={inviteInput}
                        onChange={(e) => setInviteInput(e.target.value)}
                        placeholder="INV-XXXXXXXXXXXXXX"
                        className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono text-slate-900 focus:border-[#0F766E] focus:outline-none"
                      />
                      <button
                        type="submit"
                        className="rounded-lg bg-slate-900 hover:bg-slate-800 px-3 py-2 text-xs font-semibold text-white cursor-pointer shrink-0"
                      >
                        فتح
                      </button>
                    </form>
                  )}
                </div>

                {/* Local Demo Preview Options */}
                <div className="pt-2 border-t border-slate-200 space-y-2.5">
                  <div className="text-[11px] text-slate-400 text-center">
                    أو معاينة المنصة محلياً حسب الصلاحية
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => onEnterDemoMode('admin')}
                      className="flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 px-2 py-2 text-[11px] font-semibold text-slate-800 transition-colors cursor-pointer"
                    >
                      <Eye className="h-3 w-3 text-[#0F766E] shrink-0" />
                      <span>مدير نظام</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onEnterDemoMode('supervisor')}
                      className="flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 px-2 py-2 text-[11px] font-semibold text-slate-800 transition-colors cursor-pointer"
                    >
                      <Eye className="h-3 w-3 text-amber-600 shrink-0" />
                      <span>مشرف</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onEnterDemoMode('employee')}
                      className="flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 px-2 py-2 text-[11px] font-semibold text-slate-800 transition-colors cursor-pointer"
                    >
                      <Eye className="h-3 w-3 text-slate-600 shrink-0" />
                      <span>موظف</span>
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
