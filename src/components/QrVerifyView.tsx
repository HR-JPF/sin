import { useEffect, useRef, useState } from 'react';
import { ArrowRight, CheckCircle2, Clock, QrCode, ShieldCheck, XCircle, RotateCcw } from 'lucide-react';
import type { VerificationRecord } from '../types';
import { fetchVerificationRecordCloud } from '../services/firestoreService';
import { generateVerificationQrDataUrl } from '../utils/documentRender';
import { formatArabicDateTime, isVerificationRecordStale } from '../utils/workflow';

interface QrVerifyViewProps {
  code: string;
  localFallbackRecord?: VerificationRecord | null;
  onSyncStaleRecord?: () => Promise<void> | void;
  onExitVerify: () => void;
}

export function QrVerifyView({
  code,
  localFallbackRecord,
  onSyncStaleRecord,
  onExitVerify,
}: QrVerifyViewProps) {
  const [record, setRecord] = useState<VerificationRecord | null>(localFallbackRecord || null);
  const [loading, setLoading] = useState(!localFallbackRecord);
  const [qrUrl, setQrUrl] = useState<string>('');
  const syncedOnceRef = useRef<string | null>(null);

  useEffect(() => {
    let mounted = true;
    generateVerificationQrDataUrl(code)
      .then((url) => {
        if (mounted) setQrUrl(url);
      })
      .catch(() => {});

    fetchVerificationRecordCloud(code)
      .then((cloudRec) => {
        if (!mounted) return;
        if (localFallbackRecord && isVerificationRecordStale(cloudRec, localFallbackRecord)) {
          setRecord(localFallbackRecord);
          if (onSyncStaleRecord && syncedOnceRef.current !== code) {
            syncedOnceRef.current = code;
            Promise.resolve(onSyncStaleRecord()).catch((err) =>
              console.warn('Auto-resync of verification record skipped:', err)
            );
          }
        } else if (cloudRec) {
          setRecord(cloudRec);
        } else if (localFallbackRecord) {
          setRecord(localFallbackRecord);
        }
        setLoading(false);
      })
      .catch(() => {
        if (mounted) {
          if (localFallbackRecord) setRecord(localFallbackRecord);
          setLoading(false);
        }
      });

    return () => {
      mounted = false;
    };
  }, [code, localFallbackRecord, onSyncStaleRecord]);

  const statusMeta = (status: VerificationRecord['status']) => {
    switch (status) {
      case 'completed':
        return { label: 'مستند موثّق ومكتمل التوقيعات', cls: 'text-emerald-700', icon: CheckCircle2 };
      case 'in_progress':
        return { label: 'قيد استكمال تسلسل التوقيعات', cls: 'text-amber-700', icon: Clock };
      case 'returned':
        return { label: 'مُرجَع للتعديل', cls: 'text-amber-700', icon: RotateCcw };
      case 'rejected':
        return { label: 'معاملة مرفوضة', cls: 'text-rose-700', icon: XCircle };
      default:
        return { label: 'مسودة غير معتمدة', cls: 'text-slate-600', icon: Clock };
    }
  };

  return (
    <div dir="rtl" className="min-h-screen bg-[#F8FAFC] py-10 px-4">
      <div className="max-w-2xl mx-auto space-y-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#0F766E] text-white font-bold text-lg">
              و
            </div>
            <div>
              <div className="text-base font-bold text-slate-900">بوابة التحقق الإلكتروني — وثّق</div>
              <div className="text-xs text-slate-500">التحقق الفوري من أصالة المستندات الموقّعة</div>
            </div>
          </div>
          <button
            type="button"
            onClick={onExitVerify}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <ArrowRight className="h-3.5 w-3.5" />
            <span>العودة للمنصة</span>
          </button>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {loading ? (
            <div className="p-12 text-center text-sm text-slate-500">
              جاري التحقق من السجل الرقمي للرمز <span className="font-mono">{code}</span>...
            </div>
          ) : !record ? (
            <div className="p-12 text-center space-y-3">
              <XCircle className="h-10 w-10 text-rose-500 mx-auto" />
              <h1 className="text-lg font-bold text-slate-900">تعذر العثور على سجل بهذا الرمز</h1>
              <p className="text-xs text-slate-500">
                رمز التحقق <span className="font-mono font-semibold text-slate-700">{code}</span> غير
                مسجل أو لم يُعتمد بعد في قاعدة البيانات.
              </p>
            </div>
          ) : (
            (() => {
              const meta = statusMeta(record.status);
              const StatusIcon = meta.icon;
              return (
                <>
                  <div className="p-6 border-b border-slate-200 flex flex-wrap items-start justify-between gap-4">
                    <div className="space-y-2 flex-1 min-w-[240px]">
                      <div className={`inline-flex items-center gap-1.5 text-xs font-bold ${meta.cls}`}>
                        <StatusIcon className="h-4 w-4" />
                        <span>{meta.label}</span>
                      </div>
                      <h1 className="text-xl font-bold text-slate-900">{record.title}</h1>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span>{record.organizationName}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{record.referenceNumber}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums text-[#0F766E] font-semibold">
                          {record.verificationCode}
                        </span>
                      </div>
                      {record.status === 'completed' && record.completedAt && (
                        <div className="text-[11px] font-mono tabular-nums text-emerald-700 font-medium">
                          تاريخ الاعتماد النهائي: {formatArabicDateTime(record.completedAt)}
                        </div>
                      )}
                    </div>
                    {qrUrl && (
                      <div className="p-2 bg-white border border-slate-200 rounded-lg shrink-0 text-center">
                        <img src={qrUrl} alt={`رمز QR للتحقق ${record.verificationCode}`} className="w-24 h-24" />
                      </div>
                    )}
                  </div>

                  <div className="p-6 space-y-4">
                    <div className="flex items-center justify-between">
                      <h2 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                        <ShieldCheck className="h-4 w-4 text-[#0F766E]" />
                        <span>سجل الموقّعين المعتمدين</span>
                      </h2>
                      <span className="text-[11px] font-mono tabular-nums text-slate-500">
                        آخر تحديث: {formatArabicDateTime(record.updatedAt)}
                      </span>
                    </div>

                    <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
                      {record.signersSummary.map((s, idx) => (
                        <div
                          key={`${s.name}-${idx}`}
                          className="p-3.5 bg-white flex flex-wrap items-center justify-between gap-2 text-xs"
                        >
                          <div>
                            <div className="font-semibold text-slate-900">
                              {s.role === 'signer' ? `#${s.order} · ` : 'للاطلاع · '}
                              {s.name}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              {s.roleTitle} · {s.department}
                              {s.signedByDelegateName ? (
                                <span className="text-[#0F766E] font-medium">
                                  {' '}
                                  · وقّع بالتفويض: {s.signedByDelegateName}
                                </span>
                              ) : null}
                            </div>
                          </div>
                          <div className="text-left">
                            {s.status === 'signed' ? (
                              <div className="text-emerald-700 font-semibold">
                                تم التوقيع
                                {s.signedAt && (
                                  <div className="font-mono text-[10px] tabular-nums text-slate-500 font-normal">
                                    {formatArabicDateTime(s.signedAt)}
                                  </div>
                                )}
                              </div>
                            ) : s.role === 'cc' ? (
                              <span className="text-slate-500">نسخة للاطلاع</span>
                            ) : (
                              <span className="text-amber-700">بانتظار التوقيع</span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="flex items-center gap-2 text-[11px] text-slate-500 pt-2">
                      <QrCode className="h-3.5 w-3.5 text-slate-400" />
                      <span>
                        هذا السجل محمي ولا يعرض أي بيانات تواصل شخصية (هواتف أو بريد إلكتروني) حرصاً
                        على خصوصية الموقّعين.
                      </span>
                    </div>
                  </div>
                </>
              );
            })()
          )}
        </div>
      </div>
    </div>
  );
}
