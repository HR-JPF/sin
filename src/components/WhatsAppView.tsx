import { ExternalLink, MessageSquare, Send, Server, Trash2 } from 'lucide-react';
import type { Envelope, WhatsAppLog, WhatsAppServerStatus } from '../types';
import { formatArabicDateTime, getActiveSigner } from '../utils/workflow';

interface WhatsAppViewProps {
  envelopes: Envelope[];
  logs: WhatsAppLog[];
  serverStatus: WhatsAppServerStatus;
  isFullAdmin?: boolean;
  onOpenDispatch: (envelope: Envelope, signerId?: string) => void;
  onDeleteLog?: (logId: string) => void;
  onClearLogs?: () => void;
}

function logStatusLabel(status: WhatsAppLog['status']): { text: string; className: string } {
  switch (status) {
    case 'sent':
      return { text: 'تم التسليم عبر API', className: 'text-emerald-700' };
    case 'opened_web':
      return { text: 'أُرسل عبر واتساب ويب', className: 'text-[#0F766E]' };
    case 'preview_ready':
      return { text: 'جاهز (بانتظار ربط API)', className: 'text-amber-700' };
    case 'failed':
    default:
      return { text: 'فشل الإرسال', className: 'text-rose-700' };
  }
}

export function WhatsAppView({
  envelopes,
  logs,
  serverStatus,
  isFullAdmin = false,
  onOpenDispatch,
  onDeleteLog,
  onClearLogs,
}: WhatsAppViewProps) {
  const pendingEnvelopes = envelopes.filter((e) => e.status === 'in_progress');

  return (
    <div className="p-6 lg:p-8 max-w-[1360px] mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          مركز إشعارات الواتساب (ويب و API)
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          أرسل تنبيهات التوقيع المتسلسل فوراً عبر واتساب ويب أو عبر ربط الخادم مع Meta WhatsApp Cloud API / Webhook.
        </p>
      </div>

      {/* Integration Channels Overview */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-px bg-slate-200 border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-5 bg-white space-y-1.5">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-900">
            <span>واتساب ويب المباشر (WhatsApp Web)</span>
            <span className="text-emerald-700">مفعّل فوراً</span>
          </div>
          <p className="text-xs leading-relaxed text-slate-600">
            يُنشئ رابطاً مباشراً برقم الموقّع ونص رسالة عربية شاملة دور التوقيع والملاحظات ورابط المستند دون الحاجة لأي إعدادات إضافية.
          </p>
        </div>

        <div className="p-5 bg-white space-y-1.5">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-900">
            <span className="inline-flex items-center gap-1.5">
              <Server className="h-3.5 w-3.5 text-slate-500" />
              Meta WhatsApp Cloud API
            </span>
            <span
              className={
                serverStatus.cloudApiConfigured ? 'text-emerald-700' : 'text-amber-700'
              }
            >
              {serverStatus.cloudApiConfigured ? 'متصل بالخادم' : 'بحاجة لمتغيرات البيئة'}
            </span>
          </div>
          <p className="text-xs leading-relaxed text-slate-600">
            يتم حفظ <span className="font-mono text-[11px]">WHATSAPP_ACCESS_TOKEN</span> و{' '}
            <span className="font-mono text-[11px]">WHATSAPP_PHONE_NUMBER_ID</span> بأمان في متغيرات الخادم فقط للإرسال التلقائي المباشر.
          </p>
        </div>

        <div className="p-5 bg-white space-y-1.5">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-900">
            <span>Webhook الإشعارات المؤسسي</span>
            <span
              className={
                serverStatus.webhookConfigured ? 'text-emerald-700' : 'text-slate-500'
              }
            >
              {serverStatus.webhookConfigured ? 'مفعّل' : 'اختياري'}
            </span>
          </div>
          <p className="text-xs leading-relaxed text-slate-600">
            يمكن ربط <span className="font-mono text-[11px]">WHATSAPP_WEBHOOK_URL</span> على الخادم لتمرير أحداث التوقيع إلى بوابة الواتساب الداخلية للشركة.
          </p>
        </div>
      </section>

      {/* Active Queue Requiring WhatsApp Reminder */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900">
            الأطراف التي حان دورها الآن في التسلسل
          </h2>
          <span className="text-xs text-slate-500 font-mono tabular-nums">
            {pendingEnvelopes.length} معاملات نشطة
          </span>
        </div>

        {pendingEnvelopes.length === 0 ? (
          <div className="px-5 py-8 text-center text-xs text-slate-500">
            لا توجد معاملات قيد التوقيع حالياً تتطلب إشعاراً.
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {pendingEnvelopes.map((env) => {
              const active = getActiveSigner(env);
              if (!active) return null;
              return (
                <div
                  key={env.id}
                  className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-4"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="text-sm font-semibold text-slate-900">{env.title}</div>
                    <div className="text-xs text-slate-500 flex flex-wrap items-center gap-2">
                      <span>الدور الحالي: الطرف #{active.order} ({active.name})</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums" dir="ltr">
                        {active.phone}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenDispatch(env, active.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0D5C56] cursor-pointer whitespace-nowrap"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>إرسال تذكير واتساب</span>
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Complete Notification History Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-900">سجل إشعارات الواتساب المرسلة</h2>
          <div className="flex items-center gap-3">
            <span className="text-xs text-slate-500 font-mono tabular-nums">{logs.length} سجل</span>
            {isFullAdmin && logs.length > 0 && onClearLogs && (
              <button
                type="button"
                onClick={onClearLogs}
                className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 hover:bg-rose-100 px-2.5 py-1 text-[11px] font-semibold text-rose-700 cursor-pointer"
              >
                <Trash2 className="h-3 w-3" />
                <span>مسح السجل</span>
              </button>
            )}
          </div>
        </div>

        {logs.length === 0 ? (
          <div className="px-5 py-12 text-center space-y-2">
            <MessageSquare className="h-8 w-8 text-slate-300 mx-auto" />
            <div className="text-xs text-slate-500">لم يتم إرسال إشعارات واتساب بعد.</div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                  <th className="py-3 px-5">المستلم والرقم</th>
                  <th className="py-3 px-4">المستند</th>
                  <th className="py-3 px-4">القناة</th>
                  <th className="py-3 px-4">الحالة</th>
                  <th className="py-3 px-4">التاريخ والوقت</th>
                  <th className="py-3 px-5 text-left">واتساب ويب</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {logs.map((log) => {
                  const st = logStatusLabel(log.status);
                  return (
                    <tr key={log.id} className="hover:bg-slate-50/80">
                      <td className="py-3 px-5 whitespace-nowrap">
                        <div className="font-semibold text-slate-900">{log.recipientName}</div>
                        <div className="font-mono text-[11px] text-slate-500 tabular-nums" dir="ltr">
                          {log.phone}
                        </div>
                      </td>
                      <td className="py-3 px-4 max-w-[260px] truncate text-slate-700">
                        {log.envelopeTitle}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap text-slate-600">
                        {log.channel === 'whatsapp_web'
                          ? 'واتساب ويب'
                          : log.channel === 'webhook'
                          ? 'Webhook'
                          : 'WhatsApp API'}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className={`font-semibold ${st.className}`}>{st.text}</span>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap font-mono text-[11px] tabular-nums text-slate-500">
                        {formatArabicDateTime(log.timestamp)}
                      </td>
                      <td className="py-3 px-5 text-left whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <a
                            href={log.waWebUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F766E] hover:underline"
                          >
                            <span>فتح المحادثة</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                          {isFullAdmin && onDeleteLog && (
                            <button
                              type="button"
                              onClick={() => onDeleteLog(log.id)}
                              title="حذف السجل"
                              aria-label={`حذف سجل واتساب ${log.recipientName}`}
                              className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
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
        )}
      </section>
    </div>
  );
}
