import React, { useState } from 'react';
import { Lock, PencilLine, Plus, RotateCcw, Save, Trash2, X } from 'lucide-react';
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
  const [newFieldLabel, setNewFieldLabel] = useState('');
  const [error, setError] = useState<string | null>(null);

  if (!template) return null;

  const isTabularTemplate = template.layoutType === 'tabular';

  const updateField = (key: string, patch: Partial<TemplateVariable>) => {
    setFields((prev) =>
      prev.map((f) => {
        if (f.key !== key) return f;
        const next = { ...f, ...patch };
        if (patch.locked === true) {
          next.required = false;
        }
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
          setError(
            `يجب الإبقاء على ${minOpts === 2 ? 'خيارين على الأقل' : 'خيار واحد على الأقل'} في حقل «${f.label}».`
          );
          return f;
        }
        const nextDefault = f.defaultValue === optionToRemove ? nextOpts[0] || '' : f.defaultValue;
        return { ...f, options: nextOpts, defaultValue: nextDefault };
      })
    );
  };

  const handleAddCustomField = () => {
    const cleanLabel = newFieldLabel.trim();
    if (!cleanLabel) return;
    if (fields.length >= 25) {
      setError('الحد الأقصى لعدد الخانات في القالب الواحد هو 25 خانة.');
      return;
    }
    const usedKeys = new Set(fields.map((f) => f.key));
    const baseKey = cleanLabel.replace(/\s+/g, '_').replace(/[^\u0600-\u06FFa-zA-Z0-9_]/g, '') || 'حقل_جديد';
    let key = baseKey;
    let idx = 2;
    while (usedKeys.has(key)) {
      key = `${baseKey}_${idx++}`;
    }
    setFields((prev) => [
      ...prev,
      {
        key,
        label: cleanLabel,
        defaultValue: '',
        inputType: 'text',
        filledBy: 'creator',
        required: false,
        locked: false,
      },
    ]);
    setNewFieldLabel('');
    setError(null);
  };

  const handleRemoveField = (key: string) => {
    setFields((prev) => prev.filter((f) => f.key !== key));
    setError(null);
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
      if (!f.label.trim()) {
        setError('يرجى إدخال اسم واضح لكل خانة في النموذج.');
        return;
      }
      if (!f.locked && f.inputType === 'select' && (!f.options || f.options.length === 0)) {
        setError(`يرجى إضافة خيار واحد على الأقل للقائمة المنسدلة في حقل «${f.label}».`);
        return;
      }
      if (f.locked && !f.defaultValue.trim()) {
        setError(`يرجى كتابة القيمة الثابتة للخانة المقفلة «${f.label}».`);
        return;
      }
    }

    // For non-tabular custom/sheet templates, keep sections in sync if new fields were added
    let updatedSections = template.sections;
    if (!isTabularTemplate) {
      const existingSectionText = template.sections.map((s) => s.body).join('\n');
      const newlyAddedFields = fields.filter((f) => !existingSectionText.includes(`{{${f.key}}}`));
      if (newlyAddedFields.length > 0) {
        const extraBody = newlyAddedFields.map((f) => `${f.label}: {{${f.key}}}`).join('\n');
        updatedSections = [
          ...template.sections,
          { heading: 'حقول إضافية', body: extraBody },
        ];
      }
    }

    onSaveTemplate({
      ...template,
      variables: fields,
      sections: updatedSections,
      updatedAt: new Date().toISOString(),
    });
    onClose();
  };

  const lockedCount = fields.filter((f) => f.locked).length;
  const requiredCount = fields.filter((f) => !f.locked && f.required).length;
  const optionalCount = fields.filter((f) => !f.locked && !f.required).length;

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
              تخصيص خانات وخيارات القالب
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {template.title} · حدد لكل خانة هل هي قابلة للتعديل أم ثابتة، وهل هي إلزامية أم اختيارية.
            </p>
            <div className="flex flex-wrap items-center gap-3 mt-1.5 text-[11px] font-medium">
              <span className="text-[#0F766E]">إلزامي: {requiredCount}</span>
              <span className="text-slate-500">اختياري: {optionalCount}</span>
              <span className="text-amber-700">ثابت (مقفل): {lockedCount}</span>
            </div>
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
              const isLocked = Boolean(field.locked);
              const showOptionsEditor =
                !isLocked && (field.inputType === 'select' || field.inputType === 'yes_no');

              return (
                <div
                  key={field.key}
                  className={`rounded-lg border p-4 space-y-3 ${
                    isLocked
                      ? 'border-amber-200 bg-amber-50/30'
                      : 'border-slate-200 bg-slate-50/50'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200/80">
                    <div className="flex-1 min-w-[180px] space-y-0.5">
                      <input
                        type="text"
                        aria-label={`اسم خانة ${field.label}`}
                        value={field.label}
                        onChange={(e) => updateField(field.key, { label: e.target.value })}
                        className="w-full max-w-xs rounded border border-transparent hover:border-slate-300 focus:border-[#0F766E] focus:bg-white bg-transparent px-1.5 py-0.5 text-sm font-bold text-slate-900 focus:outline-none"
                      />
                      <div className="text-[11px] text-slate-500 px-1.5">
                        {field.sectionId ? SECTION_LABELS[field.sectionId] || '' : 'خانة نموذج'}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {/* Editable vs Fixed Toggle */}
                      <div
                        role="group"
                        aria-label={`حالة التعديل لحقل ${field.label}`}
                        className="inline-flex rounded-md border border-slate-200 bg-white p-0.5 text-[11px] font-semibold"
                      >
                        <button
                          type="button"
                          onClick={() => updateField(field.key, { locked: false })}
                          className={`inline-flex items-center gap-1 rounded px-2 py-1 cursor-pointer transition-colors ${
                            !isLocked
                              ? 'bg-[#0F766E] text-white'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          <PencilLine className="h-3 w-3" />
                          <span>قابلة للتعديل</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => updateField(field.key, { locked: true })}
                          className={`inline-flex items-center gap-1 rounded px-2 py-1 cursor-pointer transition-colors ${
                            isLocked
                              ? 'bg-amber-600 text-white'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          <Lock className="h-3 w-3" />
                          <span>ثابتة</span>
                        </button>
                      </div>

                      {/* Required vs Optional Toggle (for editable fields) */}
                      {!isLocked && (
                        <div
                          role="group"
                          aria-label={`إلزامية حقل ${field.label}`}
                          className="inline-flex rounded-md border border-slate-200 bg-white p-0.5 text-[11px] font-semibold"
                        >
                          <button
                            type="button"
                            onClick={() => updateField(field.key, { required: true })}
                            className={`rounded px-2 py-1 cursor-pointer transition-colors ${
                              field.required
                                ? 'bg-slate-900 text-white'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            إلزامي
                          </button>
                          <button
                            type="button"
                            onClick={() => updateField(field.key, { required: false })}
                            className={`rounded px-2 py-1 cursor-pointer transition-colors ${
                              !field.required
                                ? 'bg-slate-200 text-slate-900'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            اختياري
                          </button>
                        </div>
                      )}

                      {!isTabularTemplate && (
                        <button
                          type="button"
                          onClick={() => handleRemoveField(field.key)}
                          aria-label={`حذف خانة ${field.label}`}
                          title="حذف الخانة"
                          className="p-1.5 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {isLocked ? (
                    <div className="space-y-1">
                      <label
                        htmlFor={`field-default-${field.key}`}
                        className="block text-[11px] font-semibold text-amber-800"
                      >
                        القيمة الثابتة في النموذج (تظهر تلقائياً ولا يمكن للموظف تعديلها)
                      </label>
                      <input
                        id={`field-default-${field.key}`}
                        type="text"
                        value={field.defaultValue}
                        onChange={(e) => updateField(field.key, { defaultValue: e.target.value })}
                        placeholder="أدخل القيمة الثابتة مثل: مالي أو اسم المدير المعتمد..."
                        className="w-full rounded-md border border-amber-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#0F766E] focus:outline-none"
                      />
                    </div>
                  ) : (
                    <>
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
                            الطرف المسؤول عن تعبئة الخانة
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
                            القيمة الافتراضية عند فتح طلب جديد (قابلة للتعديل من الموظف)
                          </label>
                          {field.inputType === 'select' ? (
                            <select
                              id={`field-default-${field.key}`}
                              value={field.defaultValue}
                              onChange={(e) =>
                                updateField(field.key, { defaultValue: e.target.value })
                              }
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
                              onChange={(e) =>
                                updateField(field.key, { defaultValue: e.target.value })
                              }
                              placeholder="تُترك فارغة للكتابة عند إنشاء كل طلب..."
                              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#0F766E] focus:outline-none"
                            />
                          )}
                        </div>
                      )}
                    </>
                  )}
                </div>
              );
            })}

            {/* Add new custom field (for non-tabular templates) */}
            {!isTabularTemplate && fields.length < 25 && (
              <div className="rounded-lg border border-dashed border-slate-300 bg-white p-3.5 flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  aria-label="اسم خانة جديدة لإضافتها للقالب"
                  value={newFieldLabel}
                  onChange={(e) => setNewFieldLabel(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddCustomField();
                    }
                  }}
                  placeholder="أضف خانة جديدة للنموذج (مثال: رقم مركز التكلفة أو ملاحظات اختيارية)..."
                  className="flex-1 min-w-[200px] rounded-md border border-slate-300 px-3 py-1.5 text-xs text-slate-900 focus:border-[#0F766E] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleAddCustomField}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#0F766E] bg-[#0F766E]/5 px-3 py-1.5 text-xs font-semibold text-[#0F766E] hover:bg-[#0F766E] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>إضافة خانة</span>
                </button>
              </div>
            )}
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

