import {
  CheckCircle2,
  Clock,
  Download,
  FilePlus2,
  MessageSquare,
  PenTool,
  RotateCcw,
  Send,
  StickyNote,
  X,
  XCircle,
} from 'lucide-react';
import type { AuditEvent, Envelope } from '../types';
import { formatArabicDateTime } from '../utils/workflow';

interface AuditTimelineListProps {
  events: AuditEvent[];
}

function eventIcon(type: AuditEvent['type']) {
  switch (type) {
    case 'signed':
      return PenTool;
    case 'completed':
      return CheckCircle2;
    case 'whatsapp_sent':
      return MessageSquare;
    case 'note_added':
    case 'acknowledged':
      return StickyNote;
    case 'dispatched':
    case 'resubmitted':
      return Send;
    case 'returned':
      return RotateCcw;
    case 'rejected':
      return XCircle;
    case 'created':
    default:
      return FilePlus2;
  }
}

function channelLabel(channel?: AuditEvent['channel']): string {
  if (channel === 'whatsapp_web') return 'واتساب ويب';
  if (channel === 'whatsapp_api') return 'WhatsApp API';
  return 'منصة وثّق';
}

export function AuditTimelineList({ events }: AuditTimelineListProps) {
  const ordered = [...events].sort(
    (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
  );

  if (ordered.length === 0) {
    return (
      <div className="py-10 text-center text-xs text-slate-500">
        لا توجد أحداث مسجلة بعد على هذه المعاملة.
      </div>
    );
  }

  return (
    <ol className="relative border-r border-slate-200 mr-3 space-y-5">
      {ordered.map((ev) => {
        const Icon = eventIcon(ev.type);
        const isCompletion = ev.type === 'completed' || ev.type === 'signed';
        const isAlert = ev.type === 'returned' || ev.type === 'rejected';
        return (
          <li key={ev.id} className="pr-6 relative">
            <span
              className={`absolute -right-[13px] top-0.5 flex h-6 w-6 items-center justify-center rounded-full border bg-white ${
                isAlert
                  ? 'border-rose-300 text-rose-700'
                  : isCompletion
                  ? 'border-emerald-300 text-emerald-700'
                  : 'border-slate-300 text-slate-600'
              }`}
            >
              <Icon className="h-3 w-3" />
            </span>

            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                <span className="font-semibold text-slate-900">{ev.actorName}</span>
                {ev.actorRole && (
                  <>
                    <span className="text-slate-300" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-slate-500">{ev.actorRole}</span>
                  </>
                )}
              </div>

              <p className="text-xs leading-relaxed text-slate-700">{ev.details}</p>

              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-500">
                <Clock className="h-3 w-3 shrink-0" />
                <span className="font-mono tabular-nums whitespace-nowrap">
                  {formatArabicDateTime(ev.timestamp)}
                </span>
                <span aria-hidden="true">·</span>
                <span className="whitespace-nowrap">{channelLabel(ev.channel)}</span>
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

interface AuditTimelineDrawerProps {
  envelope: Envelope | null;
  onClose: () => void;
  onExportPdf: (envelope: Envelope) => void;
  exporting: boolean;
}

export function AuditTimelineDrawer({
  envelope,
  onClose,
  onExportPdf,
  exporting,
}: AuditTimelineDrawerProps) {
  if (!envelope) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="audit-drawer-title"
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/40"
    >
      <div className="w-full max-w-md bg-white h-full border-r border-slate-200 shadow-2xl flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <div className="min-w-0">
            <h3 id="audit-drawer-title" className="text-base font-bold text-slate-900 truncate">
              تسلسل الأحداث وتاريخ التوقيع
            </h3>
            <div className="flex items-center gap-2 text-xs text-slate-500 mt-0.5">
              <span className="font-mono tabular-nums">{envelope.referenceNumber}</span>
              <span aria-hidden="true">·</span>
              <span className="truncate">{envelope.title}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق سجل الأحداث"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Signer Timestamp Summary */}
        <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 space-y-2.5">
          <div className="text-xs font-semibold text-slate-700">حالة تسلسل التوقيعات</div>
          <div className="space-y-2">
            {envelope.signers.map((s) => (
              <div
                key={s.id}
                className="flex items-center justify-between gap-3 text-xs py-1.5 border-b border-slate-200/70 last:border-b-0"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    style={{ backgroundColor: s.color }}
                    className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-[11px] font-mono font-bold text-white"
                  >
                    {s.role === 'signer' ? s.order : 'ع'}
                  </span>
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 truncate">{s.name}</div>
                    <div className="text-[11px] text-slate-500 truncate">
                      {s.roleTitle}
                      {s.signedByDelegateName ? ` · بالتفويض: ${s.signedByDelegateName}` : ''}
                    </div>
                  </div>
                </div>
                <div className="text-left shrink-0">
                  {s.signedAt ? (
                    <div className="text-emerald-700 font-medium">
                      <div>تم التوقيع</div>
                      <div className="font-mono text-[10px] tabular-nums text-slate-500">
                        {formatArabicDateTime(s.signedAt)}
                      </div>
                    </div>
                  ) : s.role === 'cc' ? (
                    <span className="text-slate-500">
                      {s.status === 'acknowledged' ? 'تم الاطلاع' : 'للاطلاع'}
                    </span>
                  ) : (
                    <span className={s.status === 'active' ? 'text-amber-700 font-medium' : 'text-slate-400'}>
                      {s.status === 'active' ? 'دوره الحالي' : 'بانتظار الدور'}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Chronological Event List */}
        <div className="flex-1 overflow-y-auto px-5 py-5">
          <AuditTimelineList events={envelope.events} />
        </div>

        <div className="p-4 border-t border-slate-200 bg-slate-50">
          <button
            type="button"
            onClick={() => onExportPdf(envelope)}
            disabled={exporting}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#0F766E] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#0D5C56] disabled:opacity-50 cursor-pointer"
          >
            <Download className="h-4 w-4" />
            <span>
              {exporting
                ? 'جاري تجهيز ملف PDF وشهادة التدقيق...'
                : 'تحميل المستند الموقّع (PDF) + رمز QR'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
