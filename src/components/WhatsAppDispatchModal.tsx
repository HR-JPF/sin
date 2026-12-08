import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  MessageSquare,
  Send,
  Server,
  X,
} from 'lucide-react';
import type { Envelope, Signer, WhatsAppLog, WhatsAppServerStatus } from '../types';
import { auth } from '../firebase';
import { buildWhatsAppNotification, getEffectiveAppBaseUrl } from '../utils/workflow';

interface WhatsAppDispatchModalProps {
  envelope: Envelope | null;
  initialSignerId?: string | null;
  serverStatus: WhatsAppServerStatus;
  onClose: () => void;
  onLogDispatched: (
    envelopeId: string,
    log: WhatsAppLog,
    auditDetails: string,
    channel: 'whatsapp_web' | 'whatsapp_api'
  ) => void;
}

export function WhatsAppDispatchModal({
  envelope,
  initialSignerId,
  serverStatus,
  onClose,
  onLogDispatched,
}: WhatsAppDispatchModalProps) {
  const [selectedSignerId, setSelectedSignerId] = useState<string>('');
  const [customMessage, setCustomMessage] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [sendingApi, setSendingApi] = useState(false);
  const [apiFeedback, setApiFeedback] = useState<{
    kind: 'success' | 'info' | 'error';
    text: string;
    payloadPreview?: Record<string, unknown>;
  } | null>(null);

  useEffect(() => {
    if (!envelope) return;
    const defaultSigner =
      envelope.signers.find((s) => s.id === initialSignerId) ||
      envelope.signers.find((s) => s.role === 'signer' && s.status === 'active') ||
      envelope.signers[0];
    setSelectedSignerId(defaultSigner?.id || '');
    setApiFeedback(null);
  }, [envelope, initialSignerId]);

  const selectedSigner: Signer | undefined = envelope?.signers.find(
    (s) => s.id === selectedSignerId
  );

  useEffect(() => {
    if (!envelope || !selectedSigner) return;
    const totalSigners = envelope.signers.filter((s) => s.role === 'signer').length;
    const latestNote = envelope.notes[0]?.content;
    const signingUrl = `${getEffectiveAppBaseUrl()}/?envelope=${encodeURIComponent(
      envelope.id
    )}&signer=${encodeURIComponent(selectedSigner.id)}`;
    const built = buildWhatsAppNotification({
      recipientName: selectedSigner.name,
      phone: selectedSigner.phone,
      documentTitle: envelope.title,
      referenceNumber: envelope.referenceNumber,
      role: selectedSigner.role,
      sequenceOrder: selectedSigner.order,
      totalSigners,
      noteText: latestNote,
      signingUrl,
    });
    setCustomMessage(built.message);
    setApiFeedback(null);
  }, [envelope, selectedSigner]);

  if (!envelope) return null;

  const builtPreview = selectedSigner
    ? buildWhatsAppNotification({
        recipientName: selectedSigner.name,
        phone: selectedSigner.phone,
        documentTitle: envelope.title,
        referenceNumber: envelope.referenceNumber,
        role: selectedSigner.role,
        sequenceOrder: selectedSigner.order,
        totalSigners: envelope.signers.filter((s) => s.role === 'signer').length,
      })
    : null;

  const directWaUrl = builtPreview?.digits
    ? `https://wa.me/${builtPreview.digits}?text=${encodeURIComponent(customMessage)}`
    : `https://wa.me/?text=${encodeURIComponent(customMessage)}`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(customMessage);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard restriction
    }
  };

  const handleRecordWebClick = () => {
    if (!selectedSigner) return;
    const now = new Date().toISOString();
    onLogDispatched(
      envelope.id,
      {
        id: `wa-${Date.now()}`,
        envelopeId: envelope.id,
        envelopeTitle: envelope.title,
        recipientName: selectedSigner.name,
        phone: selectedSigner.phone,
        channel: 'whatsapp_web',
        status: 'opened_web',
        message: customMessage,
        waWebUrl: directWaUrl,
        timestamp: now,
      },
      `إرسال إشعار عبر واتساب ويب إلى ${selectedSigner.name} (${selectedSigner.phone}).`,
      'whatsapp_web'
    );
  };

  const handleSendViaApi = async (channel: 'cloud_api' | 'webhook') => {
    if (!selectedSigner) return;
    setSendingApi(true);
    setApiFeedback(null);
    try {
      const idToken = await auth.currentUser?.getIdToken().catch(() => null);
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (idToken) {
        headers.Authorization = `Bearer ${idToken}`;
      }
      const response = await fetch('/api/whatsapp/send', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          envelopeId: envelope.id,
          envelopeTitle: envelope.title,
          recipientName: selectedSigner.name,
          phone: selectedSigner.phone,
          message: customMessage,
          signingUrl: `${getEffectiveAppBaseUrl()}/?envelope=${encodeURIComponent(envelope.id)}`,
          channel,
        }),
      });
      const data = await response.json();
      const now = data.timestamp || new Date().toISOString();

      if (!response.ok) {
        setApiFeedback({
          kind: 'error',
          text: data.error || 'تعذر إرسال الإشعار عبر واجهة البرمجة.',
        });
        return;
      }

      if (data.delivered) {
        setApiFeedback({
          kind: 'success',
          text: `تم إرسال إشعار الواتساب فعلياً عبر ${
            channel === 'cloud_api' ? 'Meta Cloud API' : 'Webhook الشركة'
          }.`,
        });
        onLogDispatched(
          envelope.id,
          {
            id: `wa-${Date.now()}`,
            envelopeId: envelope.id,
            envelopeTitle: envelope.title,
            recipientName: selectedSigner.name,
            phone: selectedSigner.phone,
            channel: channel === 'cloud_api' ? 'whatsapp_api' : 'webhook',
            status: 'sent',
            message: customMessage,
            waWebUrl: data.waWebUrl || directWaUrl,
            timestamp: now,
          },
          `تم تسليم إشعار WhatsApp API إلى ${selectedSigner.name} (${selectedSigner.phone}).`,
          'whatsapp_api'
        );
      } else {
        setApiFeedback({
          kind: 'info',
          text:
            data.message ||
            'تم تجهيز حزمة API بنجاح. لإرسال تلقائي مباشر أضف مفاتيح WhatsApp Cloud API في إعدادات الخادم، أو استخدم زر واتساب ويب الآن.',
          payloadPreview: data.payloadPreview,
        });
        onLogDispatched(
          envelope.id,
          {
            id: `wa-${Date.now()}`,
            envelopeId: envelope.id,
            envelopeTitle: envelope.title,
            recipientName: selectedSigner.name,
            phone: selectedSigner.phone,
            channel: 'whatsapp_api',
            status: 'preview_ready',
            message: customMessage,
            waWebUrl: data.waWebUrl || directWaUrl,
            timestamp: now,
          },
          `تجهيز إشعار WhatsApp API للمستلم ${selectedSigner.name} (${selectedSigner.phone}).`,
          'whatsapp_api'
        );
      }
    } catch {
      setApiFeedback({
        kind: 'error',
        text: 'حدث خطأ أثناء الاتصال بخادم إشعارات الواتساب.',
      });
    } finally {
      setSendingApi(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="wa-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
    >
      <div className="w-full max-w-xl rounded-xl bg-white border border-slate-200 shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <div className="flex items-center gap-2.5">
            <MessageSquare className="h-5 w-5 text-[#0F766E]" />
            <div>
              <h3 id="wa-modal-title" className="text-base font-bold text-slate-900">
                إرسال إشعار واتساب (ويب أو API)
              </h3>
              <p className="text-xs text-slate-500 truncate max-w-md">{envelope.title}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق نافذة إشعار الواتساب"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
          {/* Recipient Selector */}
          <div className="space-y-1.5">
            <label htmlFor="wa-recipient-select" className="block text-xs font-semibold text-slate-700">
              اختر الطرف المستلم من تسلسل المعاملة
            </label>
            <select
              id="wa-recipient-select"
              value={selectedSignerId}
              onChange={(e) => setSelectedSignerId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0F766E] focus:outline-none"
            >
              {envelope.signers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.role === 'signer' ? `الطرف #${s.order}` : 'للاطلاع'} — {s.name} ({s.phone || 'بدون رقم'})
                </option>
              ))}
            </select>
          </div>

          {/* Editable Arabic WhatsApp Message */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="wa-message-box" className="text-xs font-semibold text-slate-700">
                نص رسالة الإشعار
              </label>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-[#0F766E] cursor-pointer"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copied ? 'تم النسخ' : 'نسخ النص'}</span>
              </button>
            </div>
            <textarea
              id="wa-message-box"
              rows={7}
              value={customMessage}
              onChange={(e) => setCustomMessage(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-xs leading-relaxed text-slate-800 focus:border-[#0F766E] focus:outline-none"
            />
          </div>

          {/* API Connection Notice */}
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Server className="h-4 w-4 text-slate-500 shrink-0" />
              <span>
                حالة ربط الخادم:{' '}
                <strong className="text-slate-900">
                  {serverStatus.cloudApiConfigured
                    ? 'WhatsApp Cloud API متصل وجاهز'
                    : serverStatus.webhookConfigured
                    ? 'Webhook الشركة مفعّل'
                    : 'واتساب ويب فوري جاهز · Cloud API بانتظار متغيرات البيئة'}
                </strong>
              </span>
            </div>
          </div>

          {apiFeedback && (
            <div
              className={`rounded-lg border px-3.5 py-2.5 text-xs space-y-2 ${
                apiFeedback.kind === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : apiFeedback.kind === 'error'
                  ? 'border-rose-200 bg-rose-50 text-rose-900'
                  : 'border-amber-200 bg-amber-50 text-amber-950'
              }`}
            >
              <p className="font-medium leading-relaxed">{apiFeedback.text}</p>
              {apiFeedback.payloadPreview && (
                <pre
                  dir="ltr"
                  className="rounded bg-slate-900 text-slate-100 p-2.5 text-[11px] font-mono overflow-x-auto"
                >
                  {JSON.stringify(apiFeedback.payloadPreview, null, 2)}
                </pre>
              )}
            </div>
          )}
        </div>

        {/* Action Buttons: WhatsApp Web + WhatsApp API */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 px-5 py-4 border-t border-slate-200 bg-slate-50">
          <a
            href={directWaUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={handleRecordWebClick}
            className="inline-flex items-center gap-2 rounded-lg bg-[#16A34A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#15803D] transition-colors whitespace-nowrap"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>فتح وإرسال عبر واتساب ويب</span>
          </a>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={sendingApi || !selectedSigner}
              onClick={() => handleSendViaApi('cloud_api')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0D5C56] disabled:opacity-45 cursor-pointer whitespace-nowrap"
            >
              <Send className="h-3.5 w-3.5" />
              <span>{sendingApi ? 'جاري الإرسال...' : 'إرسال عبر WhatsApp API'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
