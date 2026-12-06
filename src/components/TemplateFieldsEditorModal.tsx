import React, { useState } from 'react';
import { Plus, RotateCcw, Save, Trash2, X } from 'lucide-react';
import type {
  TemplateFieldInputType,
  TemplateFieldOwner,
  TemplateVariable,
  WordTemplate,
} from '../types';
import { DEFAULT_FINANCIAL_COMMITMENT_TEMPLATE } from '../data/seedData';

interface TemplateFieldsEditorModalProps {
  template: WordTemplate | null;
  onClose: () => void;
  onSaveTemplate: (updated: WordTemplate) => void;
}

const INPUT_TYPE_LABELS: Array<{ value: TemplateFieldInputType; label: string }> = [
  { value: 'text', label: 'كتابة حرة (سطر واحد)' },
  { value: 'textarea', label: 'كتابة حرة (متعدد الأسطر)' },
  { value: 'number', label: 'رقم / مبلغ مالي' },
  { value: 'select', label: 'اختيار من قائمة منسدلة' },
  { value: 'yes_no', label: 'اختيار ثنائي (نعم / لا)' },
  { value: 'department_select', label: 'اختيار من إدارات الشركة' },
];

const OWNER_LABELS: Array<{ value: TemplateFieldOwner; label: string }> = [
  { value: 'creator', label: 'منشئ المعاملة (قبل الإرسال)' },
  { value: 'signer_1', label: 'الموقّع #1 — مدير القسم' },
  { value: 'signer_2', label: 'الموقّع #2 — المدير المالي' },
  { value: 'signer_3', label: 'الموقّع #3 — الرئيس التنفيذي' },
  { value: 'any', label: 'قابل للتعبئة من المنشئ أو المعتمد' },
];

const SECTION_LABELS: Record<string, string> = {
  entity_info: 'قسم بيانات الجهة',
  dept_manager: 'قسم مدير القسم',
  financial_manager: 'قسم المدير المالي',
  ceo: 'قسم الرئيس التنفيذي',
};

export function TemplateFieldsEditorModal({
  template,
  onClose,
  onSaveTemplate,
}: TemplateFieldsEditorModalProps) {
  const [fields, setFields] = useState<TemplateVariable[]>(() =>
    template ? template.variables.map((v) => ({ ...v, options: v.options ? [...v.options] : [] })) : []
  );
  const [newOptionByKey, setNewOptionByKey] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  if (!template) return null;

  const updateField = (key: string, patch: Partial<TemplateVariable>) => {
    setFields((prev) =>
      prev.map((f) => {
        if (f.key !== key) return f;
        const next = { ...f, ...patch };
        if (patch.inputType === 'yes_no' && (!next.options || next.options.length < 2)) {
          next.options = ['نعم', 'لا'];
        }
        if (patch.inputType === 'select' && (!next.options || next.options.length === 0)) {
          next.options = ['خيار 1', 'خيار 2'];
        }
        return next;
      })
    );
    setError(null);
  };

  const handleAddOption = (key: string) => {
    const raw = (newOptionByKey[key] || '').trim();
    if (!raw) return;
    setFields((prev) =>
      prev.map((f) => {
        if (f.key !== key) return f;
        const existing = f.options || [];
        if (existing.includes(raw)) return f;
        return { ...f, options: [...existing, raw] };
      })
    );
    setNewOptionByKey((prev) => ({ ...prev, [key]: '' }));
    setError(null);
  };

  const handleRemoveOption = (key: string, optionToRemove: string) => {
    setFields((prev) =>
      prev.map((f) => {
        if (f.key !== key) return f;
        const nextOpts = (f.options || []).filter((o) => o !== optionToRemove);
        const minOpts = f.inputType === 'yes_no' ? 2 : 1;
        if (nextOpts.length < minOpts) {
          setError(`يجب الإبقاء على ${minOpts === 2 ? 'خيارين على الأقل' : 'خيار واحد على الأقل'} في حقل «${f.label}».`);
          return f;
        }
        const nextDefault = f.defaultValue === optionToRemove ? nextOpts[0] || '' : f.defaultValue;
        return { ...f, options: nextOpts, defaultValue: nextDefault };
      })
    );
  };

  const handleResetDefaults = () => {
    if (template.id === DEFAULT_FINANCIAL_COMMITMENT_TEMPLATE.id) {
      setFields(
        DEFAULT_FINANCIAL_COMMITMENT_TEMPLATE.variables.map((v) => ({
          ...v,
          options: v.options ? [...v.options] : [],
        }))
      );
      setError(null);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    for (const f of fields) {
      if (f.inputType === 'select' && (!f.options || f.options.length === 0)) {
        setError(`يرجى إضافة خيار واحد على الأقل للقائمة المنسدلة في حقل «${f.label}».`);
        return;
      }
    }
    onSaveTemplate({
      ...template,
      variables: fields,
      updatedAt: new Date().toISOString(),
    });
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="tpl-fields-editor-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4"
    >
      <div className="w-full max-w-3xl max-h-[92vh] rounded-xl bg-white border border-slate-200 shadow-xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 shrink-0">
          <div>
            <h3 id="tpl-fields-editor-title" className="text-base font-bold text-slate-900">
              تخصيص حقول وخيارات القالب
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {template.title} · حدد لكل حقل نوع الإدخال (كتابة حرة أم اختيار)، خيارات القائمة، والطرف المسؤول عن تعبئته.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق محرر حقول القالب"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Fields List */}
        <form onSubmit={handleSubmit} className="flex-1 flex flex-col min-h-0">
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {error && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
                {error}
              </div>
            )}

            {fields.map((field) => {
              const showOptionsEditor =
                field.inputType === 'select' || field.inputType === 'yes_no';

              return (
                <div
                  key={field.key}
                  className="rounded-lg border border-slate-200 bg-slate-50/50 p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200/80">
                    <div>
                      <div className="text-sm font-bold text-slate-900">{field.label}</div>
                      <div className="text-[11px] text-slate-500">
                        {field.sectionId ? SECTION_LABELS[field.sectionId] || '' : 'حقل نموذج'}
                      </div>
                    </div>

                    <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(field.required)}
                        onChange={(e) => updateField(field.key, { required: e.target.checked })}
                        className="rounded border-slate-300 accent-[#0F766E] h-3.5 w-3.5"
                      />
                      <span>حقل إلزامي قبل الاعتماد</span>
                    </label>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label
                        htmlFor={`field-type-${field.key}`}
                        className="block text-[11px] font-semibold text-slate-600"
                      >
                        طريقة الإدخال (كتابة أم اختيار)
                      </label>
                      <select
                        id={`field-type-${field.key}`}
                        value={field.inputType || 'text'}
                        onChange={(e) =>
                          updateField(field.key, {
                            inputType: e.target.value as TemplateFieldInputType,
                          })
                        }
                        className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#0F766E] focus:outline-none"
                      >
                        {INPUT_TYPE_LABELS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label
                        htmlFor={`field-owner-${field.key}`}
                        className="block text-[11px] font-semibold text-slate-600"
                      >
                        الطرف المسؤول عن تعبئة الحقل
                      </label>
                      <select
                        id={`field-owner-${field.key}`}
                        value={field.filledBy || 'creator'}
                        onChange={(e) =>
                          updateField(field.key, {
                            filledBy: e.target.value as TemplateFieldOwner,
                          })
                        }
                        className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#0F766E] focus:outline-none"
                      >
                        {OWNER_LABELS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Selectable Options Editor */}
                  {showOptionsEditor && (
                    <div className="space-y-2 pt-1">
                      <div className="text-[11px] font-semibold text-slate-600">
                        خيارات القائمة المتاحة ({(field.options || []).length})
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {(field.options || []).map((opt) => (
                          <div
                            key={opt}
                            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800"
                          >
                            <span>{opt}</span>
                            {field.inputType === 'select' && (
                              <button
                                type="button"
                                aria-label={`حذف خيار ${opt} من ${field.label}`}
                                onClick={() => handleRemoveOption(field.key, opt)}
                                className="text-slate-400 hover:text-rose-600 cursor-pointer"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>

                      {field.inputType === 'select' && (
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            aria-label={`إضافة خيار جديد إلى ${field.label}`}
                            value={newOptionByKey[field.key] || ''}
                            onChange={(e) =>
                              setNewOptionByKey((prev) => ({
                                ...prev,
                                [field.key]: e.target.value,
                              }))
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleAddOption(field.key);
                              }
                            }}
                            placeholder="أضف خياراً جديداً (مثال: استثماري)..."
                            className="flex-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#0F766E] focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => handleAddOption(field.key)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[#0F766E] hover:text-[#0F766E] cursor-pointer whitespace-nowrap"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            <span>إضافة خيار</span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Default value for creator fields */}
                  {(field.filledBy === 'creator' || field.filledBy === 'any') && (
                    <div className="space-y-1">
                      <label
                        htmlFor={`field-default-${field.key}`}
                        className="block text-[11px] font-semibold text-slate-600"
                      >
                        القيمة الافتراضية عند فتح طلب جديد (اختياري)
                      </label>
                      {field.inputType === 'select' ? (
                        <select
                          id={`field-default-${field.key}`}
                          value={field.defaultValue}
                          onChange={(e) => updateField(field.key, { defaultValue: e.target.value })}
                          className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#0F766E] focus:outline-none"
                        >
                          <option value="">بدون قيمة افتراضية</option>
                          {(field.options || []).map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          id={`field-default-${field.key}`}
                          type="text"
                          value={field.defaultValue}
                          onChange={(e) => updateField(field.key, { defaultValue: e.target.value })}
                          placeholder="تُترك فارغة للكتابة عند إنشاء كل طلب..."
                          className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#0F766E] focus:outline-none"
                        />
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Footer Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-t border-slate-200 bg-slate-50/70 shrink-0">
            {template.id === DEFAULT_FINANCIAL_COMMITMENT_TEMPLATE.id ? (
              <button
                type="button"
                onClick={handleResetDefaults}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-50 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>استعادة الافتراضي</span>
              </button>
            ) : (
              <div />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0D5C56] cursor-pointer"
              >
                <Save className="h-3.5 w-3.5" />
                <span>حفظ تعديلات القالب</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
