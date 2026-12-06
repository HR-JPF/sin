import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Eraser,
  Lock,
  PenTool,
  Send,
  ShieldAlert,
  Upload,
  UserCheck,
} from 'lucide-react';
import type { DirectoryMember, SignatureChangeRequest, UserProfile } from '../types';
import { formatArabicDateTime, getRoleCapabilities, getRoleLabel } from '../utils/workflow';

interface ProfileSignatureViewProps {
  currentUser: UserProfile;
  directory: DirectoryMember[];
  myRequests: SignatureChangeRequest[];
  onSubmitSignatureRequest: (
    requestType: 'initial' | 'change',
    proposedSignatureUrl: string,
    reason: string
  ) => Promise<void> | void;
  onUpdateDelegation: (delegation: {
    delegationActive: boolean;
    delegateUid?: string;
    delegateName?: string;
    delegationStart?: string;
    delegationEnd?: string;
  }) => Promise<void> | void;
}

export function ProfileSignatureView({
  currentUser,
  directory,
  myRequests,
  onSubmitSignatureRequest,
  onUpdateDelegation,
}: ProfileSignatureViewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [showRequestForm, setShowRequestForm] = useState(
    currentUser.signatureStatus === 'unregistered'
  );
  const [captureTab, setCaptureTab] = useState<'draw' | 'upload'>('draw');
  const [inkColor, setInkColor] = useState('#0F172A');
  const [drawing, setDrawing] = useState(false);
  const [hasStroke, setHasStroke] = useState(false);
  const [uploadedUrl, setUploadedUrl] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Out-of-office delegation state
  const [delegationActive, setDelegationActive] = useState(Boolean(currentUser.delegationActive));
  const [delegateId, setDelegateId] = useState(currentUser.delegateUid || '');
  const [delegationStart, setDelegationStart] = useState(
    currentUser.delegationStart || new Date().toISOString().slice(0, 10)
  );
  const [delegationEnd, setDelegationEnd] = useState(
    currentUser.delegationEnd ||
      new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString().slice(0, 10)
  );
  const [savingDelegation, setSavingDelegation] = useState(false);

  const colleagues = directory.filter(
    (m) => m.memberId !== currentUser.uid && m.uid !== currentUser.uid
  );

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

  const handlePointerUp = () => {
    setDrawing(false);
  };

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    ctx?.clearRect(0, 0, canvas.width, canvas.height);
    setHasStroke(false);
  };

  const handleUploadImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setUploadedUrl(String(reader.result));
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSubmitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    let dataUrl = '';
    if (captureTab === 'draw') {
      if (!hasStroke || !canvasRef.current) {
        setFeedback('يرجى رسم التوقيع داخل المربع أولاً أو رفع صورة التوقيع.');
        return;
      }
      dataUrl = canvasRef.current.toDataURL('image/png');
    } else {
      if (!uploadedUrl) {
        setFeedback('يرجى اختيار صورة التوقيع الممسوح ضوئياً (PNG/JPG).');
        return;
      }
      dataUrl = uploadedUrl;
    }

    const requestType: 'initial' | 'change' =
      currentUser.signatureStatus === 'approved' ? 'change' : 'initial';

    if (requestType === 'change' && !reason.trim()) {
      setFeedback('يرجى كتابة سبب طلب تغيير التوقيع الثابت ليراجعه مدير النظام.');
      return;
    }

    setSubmitting(true);
    try {
      await onSubmitSignatureRequest(
        requestType,
        dataUrl,
        reason.trim() || 'اعتماد التوقيع الثابت لأول مرة'
      );
      setShowRequestForm(false);
      setReason('');
      setUploadedUrl(null);
      clearCanvas();
      setFeedback('تم إرسال طلب اعتماد التوقيع إلى مدير النظام بنجاح.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveDelegation = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingDelegation(true);
    try {
      const selectedColleague = colleagues.find(
        (c) => c.memberId === delegateId || c.uid === delegateId
      );
      await onUpdateDelegation({
        delegationActive,
        delegateUid: delegationActive ? selectedColleague?.memberId || delegateId : '',
        delegateName: delegationActive ? selectedColleague?.name || '' : '',
        delegationStart: delegationActive ? delegationStart : '',
        delegationEnd: delegationActive ? delegationEnd : '',
      });
      setFeedback(
        delegationActive
          ? `تم تفعيل التفويض المؤقت لصالح أ. ${selectedColleague?.name || ''}.`
          : 'تم إيقاف التفويض المؤقت بنجاح.'
      );
    } finally {
      setSavingDelegation(false);
    }
  };

  const hasPendingChange = myRequests.some((r) => r.status === 'pending');

  return (
    <div className="p-6 lg:p-8 max-w-[1100px] mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">ملفي وتوقيعي الثابت</h1>
        <p className="text-sm text-slate-500 mt-1">
          يُرفع التوقيع الثابت مرة واحدة ويُقفل بعد موافقة مدير النظام. لا يمكن تغييره لاحقاً إلا بطلب
          اعتماد رسمي.
        </p>
      </div>

      {feedback && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-900">
          {feedback}
        </div>
      )}

      {/* Employee Profile Summary Strip */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-px bg-slate-200 border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-5 bg-white">
          <div className="text-xs text-slate-500">الاسم والمسمى</div>
          <div className="mt-1 text-base font-bold text-slate-900">{currentUser.name}</div>
          <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-1.5">
            <span>{currentUser.roleTitle || 'موظف'}</span>
            {currentUser.employeeNumber && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-[11px] text-slate-600">
                  #{currentUser.employeeNumber}
                </span>
              </>
            )}
          </div>
        </div>
        <div className="p-5 bg-white">
          <div className="text-xs text-slate-500">الإدارة والصلاحية</div>
          <div className="mt-1 text-base font-bold text-slate-900">{currentUser.departmentName}</div>
          <div className="text-xs font-semibold text-[#0F766E] mt-0.5">
            {getRoleLabel(currentUser.role)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1 leading-relaxed">
            {getRoleCapabilities(currentUser.role).summary}
          </div>
        </div>
        <div className="p-5 bg-white">
          <div className="text-xs text-slate-500">حالة التوقيع الثابت</div>
          <div className="mt-1.5 flex items-center gap-2 text-sm font-bold">
            {currentUser.signatureStatus === 'approved' ? (
              <span className="inline-flex items-center gap-1.5 text-emerald-700">
                <Lock className="h-4 w-4" />
                معتمد ومُقفل وجاهز للاستخدام
              </span>
            ) : currentUser.signatureStatus === 'pending_approval' ? (
              <span className="inline-flex items-center gap-1.5 text-amber-700">
                <Clock className="h-4 w-4" />
                بانتظار موافقة مدير النظام
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-rose-700">
                <ShieldAlert className="h-4 w-4" />
                غير مسجل بعد
              </span>
            )}
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Fixed Locked Signature Card */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <PenTool className="h-4 w-4 text-[#0F766E]" />
                <span>التوقيع الإلكتروني الثابت</span>
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                يُدرج هذا التوقيع تلقائياً بنقرة واحدة عند حلول دورك في أي معاملة.
              </p>
            </div>
            {currentUser.signatureStatus === 'approved' && !showRequestForm && (
              <button
                type="button"
                disabled={hasPendingChange}
                onClick={() => setShowRequestForm(true)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer shrink-0"
              >
                {hasPendingChange ? 'طلب تغيير قيد المراجعة' : 'طلب تغيير التوقيع'}
              </button>
            )}
          </div>

          {/* Current Approved Signature Display */}
          {currentUser.signatureStatus === 'approved' && currentUser.approvedSignatureUrl && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-5 text-center space-y-3">
              <img
                src={currentUser.approvedSignatureUrl}
                alt="توقيعك الثابت المعتمد"
                className="max-h-24 mx-auto object-contain"
              />
              <div className="flex items-center justify-center gap-1.5 text-xs font-semibold text-emerald-800">
                <Lock className="h-3.5 w-3.5" />
                <span>توقيع ثابت معتمد ومُقفل من مدير النظام</span>
              </div>
            </div>
          )}

          {/* Pending Initial Approval Notice */}
          {currentUser.signatureStatus === 'pending_approval' && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold text-amber-900">
                <Clock className="h-4 w-4 text-amber-700" />
                <span>توقيعك قيد المراجعة لدى مدير النظام</span>
              </div>
              <p className="text-xs text-amber-800 leading-relaxed">
                لا يُفعّل التوقيع للاستخدام على المستندات إلا بعد موافقة مدير النظام في «لوحة تحكم
                الأعضاء».
              </p>
              {currentUser.pendingSignatureUrl && (
                <div className="bg-white rounded-lg border border-amber-200 p-3">
                  <img
                    src={currentUser.pendingSignatureUrl}
                    alt="التوقيع المرسل للاعتماد"
                    className="max-h-20 mx-auto object-contain"
                  />
                </div>
              )}
            </div>
          )}

          {/* Upload / Draw Initial or Change Request Form */}
          {(showRequestForm || currentUser.signatureStatus === 'unregistered') && (
            <form onSubmit={handleSubmitRequest} className="space-y-4 pt-2 border-t border-slate-200">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-900">
                  {currentUser.signatureStatus === 'approved'
                    ? 'تقديم طلب تغيير التوقيع الثابت'
                    : 'رفع أو رسم توقيعك الثابت لأول مرة'}
                </span>
                {currentUser.signatureStatus === 'approved' && (
                  <button
                    type="button"
                    onClick={() => setShowRequestForm(false)}
                    className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    إلغاء
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100 text-xs">
                <button
                  type="button"
                  onClick={() => setCaptureTab('draw')}
                  className={`rounded-md py-1.5 font-semibold cursor-pointer ${
                    captureTab === 'draw' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  رسم التوقيع
                </button>
                <button
                  type="button"
                  onClick={() => setCaptureTab('upload')}
                  className={`rounded-md py-1.5 font-semibold cursor-pointer ${
                    captureTab === 'upload' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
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
                      width={520}
                      height={170}
                      onPointerDown={handlePointerDown}
                      onPointerMove={handlePointerMove}
                      onPointerUp={handlePointerUp}
                      onPointerCancel={handlePointerUp}
                      className="w-full h-40 touch-none cursor-crosshair bg-white"
                    />
                  </div>
                </div>
              ) : (
                <label className="flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 py-7 px-4 text-center hover:border-[#0F766E] cursor-pointer">
                  <Upload className="h-6 w-6 text-[#0F766E]" />
                  <span className="text-xs font-semibold text-slate-700">
                    اختر صورة توقيع بخلفية شفافة أو بيضاء (PNG / JPG)
                  </span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleUploadImage}
                    className="sr-only"
                  />
                  {uploadedUrl && (
                    <img
                      src={uploadedUrl}
                      alt="معاينة التوقيع المرفوع"
                      className="max-h-20 mt-2 object-contain"
                    />
                  )}
                </label>
              )}

              <div className="space-y-1">
                <label htmlFor="sig-change-reason" className="block text-xs font-semibold text-slate-700">
                  {currentUser.signatureStatus === 'approved'
                    ? 'سبب طلب تغيير التوقيع (إلزامي)'
                    : 'ملاحظة لمدير النظام (اختياري)'}
                </label>
                <input
                  id="sig-change-reason"
                  type="text"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="مثال: تحديث التوقيع الرسمي المعتمد لدى الغرفة التجارية"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-[#0F766E] focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#0F766E] hover:bg-[#0D5C56] disabled:opacity-50 px-4 py-2.5 text-xs font-semibold text-white cursor-pointer"
              >
                <Send className="h-3.5 w-3.5" />
                <span>
                  {submitting
                    ? 'جاري إرسال الطلب...'
                    : currentUser.signatureStatus === 'approved'
                    ? 'إرسال طلب تغيير التوقيع لمدير النظام'
                    : 'إرسال التوقيع للاعتماد من مدير النظام'}
                </span>
              </button>
            </form>
          )}
        </section>

        {/* Out-of-Office Delegation Card */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <UserCheck className="h-4 w-4 text-[#0F766E]" />
              <span>التفويض والإنابة المؤقتة عند الإجازات</span>
            </h2>
            <p className="text-xs text-slate-500 mt-1 leading-relaxed">
              عند تفعيل التفويض، يمكن للزميل المفوّض التوقيع بالنيابة عنك بتوقيعه المعتمد، ويُسجّل في
              شهادة المعاملة عبارة «بالتفويض عن {currentUser.name}».
            </p>
          </div>

          <form onSubmit={handleSaveDelegation} className="space-y-4">
            <label className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 cursor-pointer">
              <div>
                <div className="text-xs font-bold text-slate-900">تفعيل وضع الإنابة والتفويض</div>
                <div className="text-[11px] text-slate-500">
                  توجيه أدوارك في المعاملات إلى الموظف المفوّض خلال فترة الإجازة
                </div>
              </div>
              <input
                type="checkbox"
                checked={delegationActive}
                onChange={(e) => setDelegationActive(e.target.checked)}
                className="h-4 w-4 accent-[#0F766E]"
              />
            </label>

            {delegationActive && (
              <div className="space-y-3">
                <div className="space-y-1">
                  <label htmlFor="delegate-select" className="block text-xs font-semibold text-slate-700">
                    اختيار الموظف المفوّض من الدليل
                  </label>
                  <select
                    id="delegate-select"
                    required
                    value={delegateId}
                    onChange={(e) => setDelegateId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#0F766E] focus:outline-none"
                  >
                    <option value="">اختر زميلاً...</option>
                    {colleagues.map((c) => (
                      <option key={c.memberId} value={c.memberId}>
                        {c.name} — {c.roleTitle} ({c.departmentName})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label htmlFor="del-start" className="block text-xs font-semibold text-slate-700">
                      من تاريخ
                    </label>
                    <input
                      id="del-start"
                      type="date"
                      value={delegationStart}
                      onChange={(e) => setDelegationStart(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono text-slate-900 focus:border-[#0F766E] focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="del-end" className="block text-xs font-semibold text-slate-700">
                      إلى تاريخ
                    </label>
                    <input
                      id="del-end"
                      type="date"
                      value={delegationEnd}
                      onChange={(e) => setDelegationEnd(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono text-slate-900 focus:border-[#0F766E] focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={savingDelegation || (delegationActive && !delegateId)}
              className="w-full rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 px-4 py-2.5 text-xs font-semibold text-white cursor-pointer"
            >
              {savingDelegation ? 'جاري حفظ الإعدادات...' : 'حفظ إعدادات التفويض'}
            </button>
          </form>

          {/* My Signature Requests History */}
          {myRequests.length > 0 && (
            <div className="pt-4 border-t border-slate-200 space-y-2.5">
              <div className="text-xs font-bold text-slate-900">سجل طلبات التوقيع الخاصة بك</div>
              <div className="space-y-2">
                {myRequests.map((req) => (
                  <div
                    key={req.id}
                    className="rounded-lg border border-slate-200 p-3 text-xs flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900">
                        {req.requestType === 'initial' ? 'اعتماد توقيع أولي' : 'طلب تغيير توقيع'}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate mt-0.5">
                        {req.reason || '—'}
                      </div>
                      {req.adminNote && (
                        <div className="text-[11px] text-[#0F766E] mt-0.5">
                          رد الإدارة: {req.adminNote}
                        </div>
                      )}
                    </div>
                    <div className="text-left shrink-0">
                      <span
                        className={`font-semibold ${
                          req.status === 'approved'
                            ? 'text-emerald-700'
                            : req.status === 'rejected'
                            ? 'text-rose-700'
                            : 'text-amber-700'
                        }`}
                      >
                        {req.status === 'approved'
                          ? 'معتمد'
                          : req.status === 'rejected'
                          ? 'مرفوض'
                          : 'قيد المراجعة'}
                      </span>
                      <div className="font-mono text-[10px] text-slate-400">
                        {formatArabicDateTime(req.createdAt)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
