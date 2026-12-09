import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Download, FileCheck2, FileStack, FileText, Lock } from 'lucide-react';
import type { PdfExportVariant } from '../types';

interface PdfDownloadMenuProps {
  disabled?: boolean;
  locked?: boolean;
  lockedReason?: string;
  exporting?: boolean;
  prominent?: boolean;
  compact?: boolean;
  label?: string;
  onSelectVariant: (variant: PdfExportVariant) => void;
}

export function PdfDownloadMenu({
  disabled = false,
  locked = false,
  lockedReason = 'يُفتح زر تحميل PDF فور اكتمال جميع التوقيعات.',
  exporting = false,
  prominent = false,
  compact = false,
  label,
  onSelectVariant,
}: PdfDownloadMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  if (locked) {
    return (
      <button
        type="button"
        disabled
        data-testid="pdf-download-locked-btn"
        title={lockedReason}
        aria-label={lockedReason}
        className={`inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed whitespace-nowrap ${
          compact ? 'p-1.5 text-[11px]' : 'p-1.5 lg:px-2.5 lg:py-2 text-xs font-semibold'
        }`}
      >
        <Lock className="h-3.5 w-3.5 shrink-0" />
        {!compact && <span className="hidden md:inline">التحميل مقفل</span>}
      </button>
    );
  }

  const isDisabled = disabled || exporting;

  const buttonClasses = prominent
    ? 'inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] hover:bg-[#0D5C56] text-white px-3 py-2 text-xs font-semibold disabled:opacity-50 cursor-pointer whitespace-nowrap shadow-xs'
    : compact
    ? 'inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 px-2 py-1.5 text-[11px] font-semibold text-emerald-800 disabled:opacity-50 cursor-pointer whitespace-nowrap'
    : 'inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 p-1.5 lg:px-2.5 lg:py-2 text-xs font-semibold text-slate-700 disabled:opacity-50 cursor-pointer whitespace-nowrap';

  return (
    <div ref={rootRef} className="relative inline-block text-right">
      <button
        type="button"
        disabled={isDisabled}
        data-testid="pdf-download-menu-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="خيارات تحميل ملف PDF"
        title="تحميل ملف PDF (المستند بالتوقيعات فقط أو مع التقرير)"
        onClick={() => setOpen((v) => !v)}
        className={buttonClasses}
      >
        <Download className="h-3.5 w-3.5 shrink-0" />
        <span className={compact ? '' : 'hidden md:inline'}>
          {exporting ? 'جاري التصدير...' : label || (compact ? 'تحميل' : 'تحميل PDF')}
        </span>
        <ChevronDown className="h-3 w-3 shrink-0 opacity-75" />
      </button>

      {open && !isDisabled && (
        <div
          role="menu"
          data-testid="pdf-download-menu-dropdown"
          className="absolute left-0 mt-1.5 w-72 rounded-xl border border-slate-200 bg-white shadow-lg py-1.5 z-50 text-right"
        >
          <div className="px-3 py-1.5 border-b border-slate-100">
            <div className="text-[11px] font-bold text-slate-900">اختر نسخة التحميل (PDF)</div>
            <div className="text-[10px] text-slate-500">
              نسخة نظيفة بالتوقيعات ورقم المرجع أو نسخة شاملة للتقرير
            </div>
          </div>

          <button
            type="button"
            role="menuitem"
            data-testid="download-clean-signed-pdf"
            onClick={() => {
              setOpen(false);
              onSelectVariant('clean_signed');
            }}
            className="w-full px-3 py-2.5 text-right hover:bg-slate-50 flex items-start gap-2.5 transition-colors cursor-pointer"
          >
            <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-[#0F766E]">
              <FileText className="h-4 w-4" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-xs font-bold text-slate-900">
                1. المستند بالتوقيعات فقط
              </span>
              <span className="block text-[10.5px] text-slate-500 leading-snug mt-0.5">
                الورقة / النموذج مع التوقيعات ورقم المرجع فقط بدون صفحات التقرير
              </span>
            </span>
          </button>

          <button
            type="button"
            role="menuitem"
            data-testid="download-full-report-pdf"
            onClick={() => {
              setOpen(false);
              onSelectVariant('full_with_report');
            }}
            className="w-full px-3 py-2.5 text-right hover:bg-slate-50 flex items-start gap-2.5 transition-colors cursor-pointer"
          >
            <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
              <FileCheck2 className="h-4 w-4" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-xs font-bold text-slate-900">
                2. النسخة الكاملة مع التقرير
              </span>
              <span className="block text-[10.5px] text-slate-500 leading-snug mt-0.5">
                المستند + شهادة وتقرير الاعتماد الكامل وسجل الأحداث ورمز QR
              </span>
            </span>
          </button>

          <div className="my-1 border-t border-slate-100" />

          <button
            type="button"
            role="menuitem"
            data-testid="download-both-pdfs"
            onClick={() => {
              setOpen(false);
              onSelectVariant('both');
            }}
            className="w-full px-3 py-2 text-right hover:bg-teal-50/70 flex items-center gap-2.5 transition-colors cursor-pointer"
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#0F766E] text-white">
              <FileStack className="h-4 w-4" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-xs font-bold text-[#0F766E]">
                تحميل الملفين معاً (ملفين منفصلين)
              </span>
              <span className="block text-[10px] text-slate-500">
                ملف النموذج بالتوقيعات + ملف النسخة الشاملة للتقرير
              </span>
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
