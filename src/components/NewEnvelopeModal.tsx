import React, { useState } from 'react';
import { Clock, FileImage, FileText, FileUp, GitBranch, LayoutTemplate, Upload, X } from 'lucide-react';
import type { ApprovalWorkflow, DocumentPage, DocumentSourceType, WordTemplate } from '../types';
import {
  parseDocxFileToPages,
  parseImageFileToPages,
  parsePdfFileToPages,
} from '../utils/documentRender';
import { buildInitialTemplateVariables, buildTemplatePage } from '../utils/workflow';

interface NewEnvelopeModalProps {
  isOpen: boolean;
  templates: WordTemplate[];
  workflows: ApprovalWorkflow[];
  onClose: () => void;
  onCreateEnvelope: (payload: {
    title: string;
    sourceType: DocumentSourceType;
    fileName: string;
    pages: DocumentPage[];
    templateId?: string;
    templateVariables?: Record<string, string>;
    slaHours: number;
    workflowId?: string;
  }) => void;
}

export function NewEnvelopeModal({
  isOpen,
  templates,
  workflows,
  onClose,
  onCreateEnvelope,
}: NewEnvelopeModalProps) {
  const [sourceTab, setSourceTab] = useState<'upload' | 'template'>('upload');
  const [title, setTitle] = useState('');
  const [selectedTemplateId, setSelectedTemplateId] = useState(templates[0]?.id || '');
  const [slaHours, setSlaHours] = useState<number>(48);
  const [selectedWorkflowId, setSelectedWorkflowId] = useState<string>('');
  const [loadingFile, setLoadingFile] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [uploadedFile, setUploadedFile] = useState<{
    fileName: string;
    sourceType: DocumentSourceType;
    pages: DocumentPage[];
  } | null>(null);

  if (!isOpen) return null;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLoadingFile(true);
    setError(null);

    try {
      const lower = file.name.toLowerCase();
      let pages: DocumentPage[] = [];
      let sourceType: DocumentSourceType = 'pdf';

      if (lower.endsWith('.pdf') || file.type === 'application/pdf') {
        pages = await parsePdfFileToPages(file);
        sourceType = 'pdf';
      } else if (
        lower.endsWith('.png') ||
        lower.endsWith('.jpg') ||
        lower.endsWith('.jpeg') ||
        lower.endsWith('.webp') ||
        file.type.startsWith('image/')
      ) {
        pages = await parseImageFileToPages(file);
        sourceType = 'image';
      } else if (lower.endsWith('.docx')) {
        const res = await parseDocxFileToPages(file);
        pages = res.pages;
        sourceType = 'docx';
      } else {
        setError('الصيغة غير مدعومة. يرجى رفع ملف PDF أو صورة (PNG/JPG) أو مستند Word (.docx).');
        setLoadingFile(false);
        return;
      }

      if (pages.length === 0) {
        setError('لم يتم العثور على صفحات قابلة للعرض في هذا الملف.');
      } else {
        setUploadedFile({ fileName: file.name, sourceType, pages });
        if (!title.trim()) {
          setTitle(file.name.replace(/\.(pdf|png|jpe?g|webp|docx)$/i, ''));
        }
      }
    } catch {
      setError('حدث خطأ أثناء معالجة الملف. يرجى التحقق من سلامة الملف والمحاولة مجدداً.');
    } finally {
      setLoadingFile(false);
      e.target.value = '';
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (sourceTab === 'upload') {
      if (!uploadedFile) {
        setError('يرجى رفع ملف PDF أو صورة أو مستند Word أولاً.');
        return;
      }
      onCreateEnvelope({
        title: title.trim() || uploadedFile.fileName,
        sourceType: uploadedFile.sourceType,
        fileName: uploadedFile.fileName,
        pages: uploadedFile.pages,
        slaHours,
        workflowId: selectedWorkflowId || undefined,
      });
    } else {
      const tpl = templates.find((t) => t.id === selectedTemplateId) || templates[0];
      if (!tpl) return;
      const defaults = buildInitialTemplateVariables(tpl);
      onCreateEnvelope({
        title: title.trim() || tpl.title,
        sourceType: 'template',
        fileName: `${tpl.refCode}.docx`,
        pages: [buildTemplatePage(tpl, defaults)],
        templateId: tpl.id,
        templateVariables: defaults,
        slaHours,
        workflowId: selectedWorkflowId || tpl.defaultWorkflowId || undefined,
      });
    }

    setTitle('');
    setUploadedFile(null);
    setSelectedWorkflowId('');
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-envelope-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
    >
      <div className="w-full max-w-xl rounded-xl bg-white border border-slate-200 shadow-xl overflow-hidden max-h-[92vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 shrink-0">
          <div>
            <h3 id="new-envelope-title" className="text-base font-bold text-slate-900">
              بدء معاملة توقيع جديدة
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              ارفع ملف PDF أو صورة أو مستند Word، أو اختر من قوالب الشركة الجاهزة.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق نافذة معاملة جديدة"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100">
            <button
              type="button"
              onClick={() => {
                setSourceTab('upload');
                setError(null);
              }}
              className={`flex items-center justify-center gap-2 rounded-md py-2 text-xs font-semibold transition-colors cursor-pointer ${
                sourceTab === 'upload'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Upload className="h-3.5 w-3.5" />
              <span>رفع ملف (PDF / صورة / Word)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSourceTab('template');
                setError(null);
                const currTpl = templates.find((t) => t.id === selectedTemplateId) || templates[0];
                if (currTpl?.defaultWorkflowId && !selectedWorkflowId) {
                  setSelectedWorkflowId(currTpl.defaultWorkflowId);
                }
              }}
              className={`flex items-center justify-center gap-2 rounded-md py-2 text-xs font-semibold transition-colors cursor-pointer ${
                sourceTab === 'template'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <LayoutTemplate className="h-3.5 w-3.5" />
              <span>قوالب وورد الجاهزة ({templates.length})</span>
            </button>
          </div>

          <div className="space-y-1">
            <label htmlFor="new-env-title" className="block text-xs font-semibold text-slate-700">
              عنوان المعاملة
            </label>
            <input
              id="new-env-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="مثال: اعتماد أمر شراء أجهزة الخوادم"
              className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-[#0F766E] focus:outline-none"
            />
          </div>

          {/* SLA Duration & Optional Ready-Made Workflow */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label
                htmlFor="new-env-sla"
                className="flex items-center gap-1.5 text-xs font-semibold text-slate-700"
              >
                <Clock className="h-3.5 w-3.5 text-[#0F766E]" />
                <span>مهلة الإنجاز (SLA)</span>
              </label>
              <select
                id="new-env-sla"
                value={slaHours}
                onChange={(e) => setSlaHours(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#0F766E] focus:outline-none"
              >
                <option value={24}>24 ساعة (عاجل)</option>
                <option value={48}>48 ساعة (قياسي)</option>
                <option value={72}>72 ساعة (3 أيام)</option>
                <option value={168}>أسبوع عمل (7 أيام)</option>
              </select>
            </div>
            <div className="space-y-1">
              <label
                htmlFor="new-env-wf"
                className="flex items-center gap-1.5 text-xs font-semibold text-slate-700"
              >
                <GitBranch className="h-3.5 w-3.5 text-[#0F766E]" />
                <span>مسار اعتماد جاهز (اختياري)</span>
              </label>
              <select
                id="new-env-wf"
                value={selectedWorkflowId}
                onChange={(e) => setSelectedWorkflowId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#0F766E] focus:outline-none"
              >
                <option value="">إعداد الموقّعين يدوياً في الاستوديو</option>
                {workflows.map((wf) => (
                  <option key={wf.id} value={wf.id}>
                    {wf.name} ({wf.steps.length} أطراف)
                  </option>
                ))}
              </select>
            </div>
          </div>

          {sourceTab === 'upload' ? (
            <div className="space-y-3">
              <label className="flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/70 py-7 px-5 text-center hover:border-[#0F766E] transition-colors cursor-pointer">
                <FileUp className="h-7 w-7 text-[#0F766E]" />
                <div className="text-sm font-semibold text-slate-800">
                  {loadingFile ? 'جاري قراءة وتجهيز صفحات الملف...' : 'اسحب الملف هنا أو اضغط للاختيار'}
                </div>
                <div className="text-xs text-slate-500 flex items-center gap-2">
                  <span>PDF</span>
                  <span aria-hidden="true">·</span>
                  <span>صور PNG / JPG</span>
                  <span aria-hidden="true">·</span>
                  <span>مستندات Word (.docx)</span>
                </div>
                <input
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg,.webp,.docx,application/pdf,image/*"
                  onChange={handleFileChange}
                  className="sr-only"
                />
              </label>

              {uploadedFile && (
                <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50/60 px-3.5 py-2.5 text-xs">
                  <div className="flex items-center gap-2 text-emerald-900 font-medium min-w-0">
                    {uploadedFile.sourceType === 'image' ? (
                      <FileImage className="h-4 w-4 shrink-0" />
                    ) : (
                      <FileText className="h-4 w-4 shrink-0" />
                    )}
                    <span className="truncate">{uploadedFile.fileName}</span>
                  </div>
                  <span className="font-mono text-emerald-700 shrink-0 tabular-nums">
                    {uploadedFile.pages.length} صفحة جاهزة
                  </span>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-2 max-h-52 overflow-y-auto pl-1">
              {templates.map((tpl) => {
                const selected = tpl.id === selectedTemplateId;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => {
                      setSelectedTemplateId(tpl.id);
                      if (!title.trim()) setTitle(tpl.title);
                      if (tpl.defaultWorkflowId) {
                        setSelectedWorkflowId(tpl.defaultWorkflowId);
                      }
                    }}
                    className={`w-full text-right rounded-lg border p-3 transition-colors cursor-pointer ${
                      selected
                        ? 'border-[#0F766E] bg-[#0F766E]/5'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-900">{tpl.title}</span>
                      <span className="font-mono text-[11px] text-slate-500">{tpl.refCode}</span>
                    </div>
                    <p className="text-xs text-slate-500 mt-1 line-clamp-2">{tpl.description}</p>
                    {tpl.layoutType === 'tabular' && (
                      <div className="mt-1.5 text-[11px] font-medium text-[#0F766E]">
                        نموذج جدولي رسمي · يرتبط تلقائياً بمسار اعتماد الالتزام المالي
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={loadingFile}
              className="rounded-lg bg-[#0F766E] px-5 py-2 text-xs font-semibold text-white hover:bg-[#0D5C56] disabled:opacity-50 cursor-pointer"
            >
              فتح في استوديو التوقيع
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
