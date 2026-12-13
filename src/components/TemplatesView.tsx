import React, { useMemo, useState } from 'react';
import {
  Download,
  FileSpreadsheet,
  FileText,
  FileUp,
  Plus,
  Search,
  SlidersHorizontal,
  Table2,
  Trash2,
  X,
  ArrowLeft,
} from 'lucide-react';
import type { WordTemplate } from '../types';
import {
  exportBlankFinancialCommitmentPdf,
  parseDocxFileToPages,
} from '../utils/documentRender';
import {
  extractTemplateVariables,
  isFinancialCommitmentTemplate,
  parseGoogleSheetCsvToTemplate,
} from '../utils/workflow';
import { TemplateFieldsEditorModal } from './TemplateFieldsEditorModal';

interface TemplatesViewProps {
  templates: WordTemplate[];
  isFullAdmin?: boolean;
  canManageTemplates?: boolean;
  canCreateEnvelopes?: boolean;
  onUseTemplate: (template: WordTemplate) => void;
  onAddTemplate: (template: WordTemplate) => void;
  onUpdateTemplate: (template: WordTemplate) => void;
  onDeleteTemplate: (templateId: string) => void;
}

export function TemplatesView({
  templates,
  isFullAdmin = false,
  canManageTemplates = true,
  canCreateEnvelopes = true,
  onUseTemplate,
  onAddTemplate,
  onUpdateTemplate,
  onDeleteTemplate,
}: TemplatesViewProps) {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('الكل');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<WordTemplate | null>(null);
  const [confirmDeleteTpl, setConfirmDeleteTpl] = useState<WordTemplate | null>(null);
  const [uploadingDocx, setUploadingDocx] = useState(false);
  const [importingSheet, setImportingSheet] = useState(false);
  const [downloadingBlankId, setDownloadingBlankId] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const handleDownloadBlankForm = async (tpl: WordTemplate) => {
    setDownloadingBlankId(tpl.id);
    try {
      await exportBlankFinancialCommitmentPdf({ template: tpl });
    } catch {
      setUploadError('تعذر تجهيز النسخة الفارغة للطباعة اليدوية حالياً.');
    } finally {
      setDownloadingBlankId(null);
    }
  };

  // Create template form state
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('المالية والمشتريات');
  const [description, setDescription] = useState('');
  const [refCode, setRefCode] = useState('FRM-CORP-099');
  const [bodyText, setBodyText] = useState(
    'بموجب هذا المستند تعتمد شركة آفاق الأعمال المتقدمة طلب {{موضوع_المعاملة}} لصالح {{الجهة_المستفيدة}} بتاريخ {{التاريخ}} وبقيمة {{القيمة}}.'
  );

  const categories = useMemo(() => {
    const set = new Set<string>(['الكل']);
    templates.forEach((t) => set.add(t.category));
    return Array.from(set);
  }, [templates]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return templates.filter((tpl) => {
      if (categoryFilter !== 'الكل' && tpl.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        tpl.title.toLowerCase().includes(q) ||
        tpl.description.toLowerCase().includes(q) ||
        tpl.refCode.toLowerCase().includes(q)
      );
    });
  }, [templates, search, categoryFilter]);

  const detectedVars = useMemo(() => extractTemplateVariables(bodyText), [bodyText]);

  const handleImportDocxTemplate = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingDocx(true);
    setUploadError(null);
    try {
      const { extractedSections } = await parseDocxFileToPages(file);
      const joined = extractedSections.map((s) => `${s.heading || ''} ${s.body}`).join('\n');
      const vars = extractTemplateVariables(joined);

      const newTpl: WordTemplate = {
        id: `tpl-docx-${Date.now()}`,
        title: file.name.replace(/\.docx$/i, ''),
        category: 'نماذج وورد مستوردة',
        description: `قالب مستورد من ملف وورد (${file.name}) جاهز لإضافة التوقيعات وإعادة الاستخدام.`,
        refCode: `DOCX-${Math.floor(100 + Math.random() * 900)}`,
        companyName: 'شركة آفاق الأعمال المتقدمة المحدودة',
        updatedAt: new Date().toISOString(),
        sourceType: 'docx',
        variables: vars.map((k) => ({ key: k, label: k.replace(/_/g, ' '), defaultValue: '' })),
        sections: extractedSections,
        footerNote: `قالب مستورد من ${file.name} — منصة وثّق`,
      };
      onAddTemplate(newTpl);
    } catch {
      setUploadError('تعذر قراءة ملف وورد. يرجى التأكد من أن الملف بصيغة .docx صالحة.');
    } finally {
      setUploadingDocx(false);
      e.target.value = '';
    }
  };

  const handleImportCsvSheetTemplate = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportingSheet(true);
    setUploadError(null);
    try {
      const csvText = await file.text();
      if (!csvText.trim()) {
        setUploadError('الملف فارغ. يرجى تصدير نموذج Google Sheet بصيغة CSV ثم رفعه هنا.');
        return;
      }
      const newTpl = parseGoogleSheetCsvToTemplate(csvText, file.name);
      onAddTemplate(newTpl);
      setEditingTemplate(newTpl);
    } catch {
      setUploadError('تعذر قراءة ملف Google Sheet (CSV). يرجى التأكد من حفظ الشيت بصيغة CSV بترميز UTF-8.');
    } finally {
      setImportingSheet(false);
      e.target.value = '';
    }
  };

  const handleCreateCustomTemplate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !bodyText.trim()) return;

    const paragraphs = bodyText
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean)
      .map((p, idx) => ({
        heading: idx === 0 ? 'مضمون الوثيقة' : `البند ${idx + 1}`,
        body: p,
      }));

    const newTpl: WordTemplate = {
      id: `tpl-custom-${Date.now()}`,
      title: title.trim(),
      category: category.trim() || 'نماذج عامة',
      description: description.trim() || 'نموذج شركة مخصص جاهز للاستخدام المباشر في دورة التوقيعات.',
      refCode: refCode.trim() || 'FRM-001',
      companyName: 'شركة آفاق الأعمال المتقدمة المحدودة',
      updatedAt: new Date().toISOString(),
      sourceType: 'custom',
      variables: detectedVars.map((key) => ({
        key,
        label: key.replace(/_/g, ' '),
        defaultValue: '',
      })),
      sections: paragraphs,
      footerNote: 'وثيقة داخلية معتمدة — منصة وثّق للتوقيع الإلكتروني',
    };

    onAddTemplate(newTpl);
    setShowCreateModal(false);
    setTitle('');
    setDescription('');
  };

  return (
    <div className="p-6 lg:p-8 max-w-[1360px] mx-auto space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            قوالب وورد الجاهزة للشركة
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            عرّف نماذج وورد أو استورد نماذج Google Sheets (CSV) وحدد لكل خانة هل هي قابلة للتعديل أم ثابتة أم اختيارية.
          </p>
        </div>

        {canManageTemplates && (
          <div className="flex flex-wrap items-center gap-2.5">
            <label className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap">
              <FileSpreadsheet className="h-4 w-4 text-emerald-700" />
              <span>
                {importingSheet ? 'جاري تحويل الشيت...' : 'استيراد شيت (Google Sheet / CSV)'}
              </span>
              <input
                type="file"
                accept=".csv,text/csv,text/plain"
                onChange={handleImportCsvSheetTemplate}
                className="sr-only"
              />
            </label>
            <label className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap">
              <FileUp className="h-4 w-4 text-[#0F766E]" />
              <span>{uploadingDocx ? 'جاري استيراد ملف وورد...' : 'استيراد ملف Word (.docx)'}</span>
              <input
                type="file"
                accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                onChange={handleImportDocxTemplate}
                className="sr-only"
              />
            </label>
            <button
              type="button"
              onClick={() => setShowCreateModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0D5C56] cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              <span>تعريف قالب جديد</span>
            </button>
          </div>
        )}
      </div>

      {uploadError && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
          {uploadError}
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-200/60">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                categoryFilter === cat
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="h-4 w-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            aria-label="بحث في القوالب الجاهزة"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ابحث في قوالب وورد..."
            className="w-full rounded-lg border border-slate-200 bg-white pr-9 pl-3 py-2 text-xs text-slate-900 focus:border-[#0F766E] focus:outline-none"
          />
        </div>
      </div>

      {/* Template Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
        {filtered.map((tpl) => (
          <article
            key={tpl.id}
            className="flex flex-col justify-between bg-white border border-slate-200 rounded-xl p-5 hover:border-slate-300 transition-colors"
          >
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-1.5">
                  <span>{tpl.category}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{tpl.refCode}</span>
                  {tpl.layoutType === 'tabular' && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-[#0F766E] font-semibold inline-flex items-center gap-1">
                        <Table2 className="h-3 w-3" />
                        نموذج جدولي رسمي
                      </span>
                    </>
                  )}
                </div>
                {(isFullAdmin || (canManageTemplates && tpl.sourceType !== 'builtin')) && (
                  <button
                    type="button"
                    data-testid={`delete-template-${tpl.id}`}
                    onClick={() => setConfirmDeleteTpl(tpl)}
                    title="حذف القالب نهائياً"
                    aria-label={`حذف قالب ${tpl.title}`}
                    className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <h2 className="text-base font-bold text-slate-900 leading-snug">{tpl.title}</h2>
              <p className="text-xs leading-relaxed text-slate-600">{tpl.description}</p>

              {tpl.variables.length > 0 && (
                <div className="pt-2 border-t border-slate-100 space-y-1 text-[11px] text-slate-500">
                  <div>
                    الخانات ({tpl.variables.length}):{' '}
                    <span className="text-slate-700 font-medium">
                      {tpl.variables.map((v) => v.label).join(' · ')}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[10px] font-medium">
                    <span className="text-[#0F766E]">
                      إلزامي: {tpl.variables.filter((v) => !v.locked && v.required).length}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="text-slate-500">
                      اختياري: {tpl.variables.filter((v) => !v.locked && !v.required).length}
                    </span>
                    {tpl.variables.some((v) => v.locked) && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-amber-700">
                          ثابت: {tpl.variables.filter((v) => v.locked).length}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="mt-5 pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-slate-500 inline-flex items-center gap-1">
                {tpl.layoutType === 'tabular' ? (
                  <>
                    <Table2 className="h-3.5 w-3.5 text-[#0F766E]" />
                    <span>3 مراحل اعتماد</span>
                  </>
                ) : (
                  <>
                    <FileText className="h-3.5 w-3.5" />
                    <span>{tpl.sections.length} بنود</span>
                  </>
                )}
              </span>

              <div className="flex flex-wrap items-center gap-2">
                {isFinancialCommitmentTemplate(tpl) && (
                  <button
                    type="button"
                    disabled={downloadingBlankId === tpl.id}
                    data-testid={`download-blank-template-${tpl.id}`}
                    onClick={() => handleDownloadBlankForm(tpl)}
                    title="تحميل نسخة PDF فارغة للطباعة اليدوية"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:border-slate-400 hover:bg-slate-50 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5 text-slate-600" />
                    <span>
                      {downloadingBlankId === tpl.id ? 'جاري التجهيز...' : 'نسخة فارغة للطباعة'}
                    </span>
                  </button>
                )}

                {canManageTemplates && (
                  <button
                    type="button"
                    data-testid={`edit-template-fields-${tpl.id}`}
                    onClick={() => setEditingTemplate(tpl)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:border-[#0F766E] hover:text-[#0F766E] cursor-pointer whitespace-nowrap"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    <span>تعديل الخانات والخيارات</span>
                  </button>
                )}

                {canCreateEnvelopes && (
                  <button
                    type="button"
                    data-testid={`use-template-${tpl.id}`}
                    onClick={() => onUseTemplate(tpl)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0D5C56] cursor-pointer whitespace-nowrap"
                  >
                    <span>استخدام القالب</span>
                    <ArrowLeft className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          </article>
        ))}
      </div>

      {/* Create Custom Word Template Modal */}
      {showCreateModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-tpl-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <div className="w-full max-w-xl rounded-xl bg-white border border-slate-200 shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <h3 id="create-tpl-title" className="text-base font-bold text-slate-900">
                تعريف قالب وورد جاهز جديد
              </h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                aria-label="إغلاق نافذة إنشاء القالب"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreateCustomTemplate} className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1">
                  <label htmlFor="tpl-title" className="block text-xs font-semibold text-slate-700">
                    عنوان النموذج
                  </label>
                  <input
                    id="tpl-title"
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="مثال: نموذج اعتماد سلفة مالية"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0F766E] focus:outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="tpl-category" className="block text-xs font-semibold text-slate-700">
                    الإدارة / التصنيف
                  </label>
                  <input
                    id="tpl-category"
                    type="text"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0F766E] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1">
                  <label htmlFor="tpl-ref" className="block text-xs font-semibold text-slate-700">
                    الرمز المرجعي للقالب
                  </label>
                  <input
                    id="tpl-ref"
                    type="text"
                    value={refCode}
                    onChange={(e) => setRefCode(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:border-[#0F766E] focus:outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="tpl-desc" className="block text-xs font-semibold text-slate-700">
                    وصف مختصر
                  </label>
                  <input
                    id="tpl-desc"
                    type="text"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="متى يُستخدم هذا النموذج..."
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0F766E] focus:outline-none"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="tpl-body" className="block text-xs font-semibold text-slate-700">
                  نص النموذج (استخدم {'{{اسم_الحقل}}'} لإنشاء متغيرات قابلة للتعبئة)
                </label>
                <textarea
                  id="tpl-body"
                  required
                  rows={6}
                  value={bodyText}
                  onChange={(e) => setBodyText(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-xs leading-relaxed text-slate-900 focus:border-[#0F766E] focus:outline-none"
                />
                {detectedVars.length > 0 && (
                  <div className="text-[11px] text-[#0F766E]">
                    المتغيرات المكتشفة تلقائياً: {detectedVars.join(' · ')}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0D5C56] cursor-pointer"
                >
                  حفظ القالب في المكتبة
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Customize Template Fields & Options Modal */}
      {editingTemplate && (
        <TemplateFieldsEditorModal
          template={editingTemplate}
          onClose={() => setEditingTemplate(null)}
          onSaveTemplate={(updated) => {
            onUpdateTemplate(updated);
            setEditingTemplate(null);
          }}
        />
      )}
      {/* Delete Template Confirmation Modal */}
      {confirmDeleteTpl && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-tpl-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <div className="w-full max-w-md rounded-xl bg-white border border-slate-200 p-6 space-y-4">
            <h3 id="delete-tpl-title" className="text-base font-bold text-slate-900">
              تأكيد حذف القالب
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              هل أنت متأكد من حذف القالب «<strong>{confirmDeleteTpl.title}</strong>» نهائياً؟ لن
              تتأثر المعاملات السابقة التي أُنشئت منه.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteTpl(null)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                data-testid="confirm-delete-template-btn"
                onClick={() => {
                  onDeleteTemplate(confirmDeleteTpl.id);
                  setConfirmDeleteTpl(null);
                }}
                className="rounded-lg bg-rose-600 hover:bg-rose-700 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                حذف القالب نهائياً
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
