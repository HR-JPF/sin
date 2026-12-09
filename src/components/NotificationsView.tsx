import { useMemo, useState } from 'react';
import {
  Bell,
  Check,
  CheckCheck,
  CheckCircle2,
  ExternalLink,
  PenTool,
  RotateCcw,
  Trash2,
  XCircle,
} from 'lucide-react';
import type { SystemNotification } from '../types';
import { formatArabicDateTime } from '../utils/workflow';

interface NotificationsViewProps {
  notifications: SystemNotification[];
  onOpenEnvelope: (envelopeId: string, mode: 'prepare' | 'sign') => void;
  onMarkRead: (notificationId: string) => void;
  onMarkAllRead: () => void;
  onDeleteNotification: (notificationId: string) => void;
}

export function NotificationsView({
  notifications,
  onOpenEnvelope,
  onMarkRead,
  onMarkAllRead,
  onDeleteNotification,
}: NotificationsViewProps) {
  const [filter, setFilter] = useState<'all' | 'unread'>('all');

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const visibleList = useMemo(
    () => (filter === 'unread' ? notifications.filter((n) => !n.read) : notifications),
    [notifications, filter]
  );

  const renderKindMeta = (kind: SystemNotification['kind']) => {
    switch (kind) {
      case 'turn_ready':
        return {
          icon: PenTool,
          bg: 'bg-[#0F766E]/10 text-[#0F766E]',
          label: 'دور توقيع جديد',
          cta: 'فتح المعاملة للتوقيع',
          openMode: 'sign' as const,
        };
      case 'envelope_completed':
        return {
          icon: CheckCircle2,
          bg: 'bg-emerald-50 text-emerald-700',
          label: 'اكتملت المعاملة',
          cta: 'عرض المعاملة الموقّعة',
          openMode: 'sign' as const,
        };
      case 'envelope_returned':
        return {
          icon: RotateCcw,
          bg: 'bg-amber-50 text-amber-700',
          label: 'مُرجَعة للتعديل',
          cta: 'مراجعة وتعديل المعاملة',
          openMode: 'prepare' as const,
        };
      case 'envelope_rejected':
      default:
        return {
          icon: XCircle,
          bg: 'bg-rose-50 text-rose-700',
          label: 'معاملة مرفوضة',
          cta: 'عرض تفاصيل الرفض',
          openMode: 'sign' as const,
        };
    }
  };

  return (
    <div className="p-6 lg:p-8 max-w-[1080px] mx-auto space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            إشعارات النظام
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            تنبيهات تلقائية فورية تصل فور اعتماد الطرف السابق وتحويل دور التوقيع إليك أو عند اكتمال المعاملات.
          </p>
        </div>

        {unreadCount > 0 && (
          <button
            type="button"
            onClick={onMarkAllRead}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            <CheckCheck className="h-4 w-4 text-[#0F766E]" />
            <span>تحديد الكل كمقروء ({unreadCount})</span>
          </button>
        )}
      </div>

      {/* Filter bar */}
      <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-200/60 w-fit">
        <button
          type="button"
          onClick={() => setFilter('all')}
          className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
            filter === 'all'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          الكل ({notifications.length})
        </button>
        <button
          type="button"
          onClick={() => setFilter('unread')}
          className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
            filter === 'unread'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          غير مقروءة ({unreadCount})
        </button>
      </div>

      {/* Notifications List */}
      {visibleList.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-12 text-center space-y-2.5">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-400">
            <Bell className="h-6 w-6" />
          </div>
          <h2 className="text-sm font-bold text-slate-800">
            {filter === 'unread' ? 'لا توجد إشعارات غير مقروءة' : 'لا توجد إشعارات نظام حالياً'}
          </h2>
          <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
            سيصلك إشعار تلقائي هنا (إلى جانب تنبيه الواتساب) فور اعتماد الموقّع السابق وتحويل أي معاملة بانتظار توقيعك.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {visibleList.map((notif) => {
            const meta = renderKindMeta(notif.kind);
            const Icon = meta.icon;
            return (
              <article
                key={notif.id}
                className={`rounded-xl border p-4 sm:p-5 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                  notif.read
                    ? 'border-slate-200 bg-white'
                    : 'border-[#0F766E]/35 bg-[#0F766E]/[0.03]'
                }`}
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  <div
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${meta.bg}`}
                  >
                    <Icon className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {!notif.read && (
                        <span
                          aria-label="إشعار جديد غير مقروء"
                          className="h-2 w-2 rounded-full bg-[#0F766E] shrink-0"
                        />
                      )}
                      <h2 className="text-sm font-bold text-slate-900">{notif.title}</h2>
                      <span className="text-[11px] font-medium text-slate-500">
                        · {meta.label}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">{notif.body}</p>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400 pt-0.5">
                      <span className="font-mono tabular-nums text-slate-500">
                        {notif.referenceNumber}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>بواسطة: {notif.actorName}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {formatArabicDateTime(notif.createdAt)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                  <button
                    type="button"
                    onClick={() => {
                      if (!notif.read) onMarkRead(notif.id);
                      onOpenEnvelope(notif.envelopeId, meta.openMode);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0D5C56] cursor-pointer whitespace-nowrap"
                  >
                    <span>{meta.cta}</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </button>

                  {!notif.read && (
                    <button
                      type="button"
                      onClick={() => onMarkRead(notif.id)}
                      aria-label={`تحديد إشعار ${notif.referenceNumber} كمقروء`}
                      title="تحديد كمقروء"
                      className="p-2 rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-[#0F766E] hover:border-[#0F766E] cursor-pointer"
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onDeleteNotification(notif.id)}
                    aria-label={`حذف إشعار ${notif.referenceNumber}`}
                    title="حذف الإشعار"
                    className="p-2 rounded-lg border border-slate-200 bg-white text-slate-400 hover:text-rose-600 hover:border-rose-200 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
