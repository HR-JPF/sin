import { Check, Lock } from 'lucide-react';
import type { Department, TemplateVariable } from '../types';

interface DynamicFormFieldInputProps {
  variable: TemplateVariable;
  value: string;
  departments: Department[];
  idPrefix: string;
  disabled?: boolean;
  onChange: (value: string) => void;
}

export function DynamicFormFieldInput({
  variable,
  value,
  departments,
  idPrefix,
  disabled = false,
  onChange,
}: DynamicFormFieldInputProps) {
  const inputType = variable.inputType || 'text';
  const inputId = `${idPrefix}-${variable.key}`;
  const isLocked = Boolean(variable.locked);
  const isMissingRequired = Boolean(
    !isLocked && variable.required && (!value || value.trim().length === 0)
  );

  if (isLocked) {
    const fixedVal = variable.defaultValue || value || '—';
    return (
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          <span className="block text-[11px] font-semibold text-slate-700">{variable.label}</span>
          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-500">
            <Lock className="h-3 w-3" />
            <span>ثابت — غير قابل للتعديل</span>
          </span>
        </div>
        <div
          id={inputId}
          aria-readonly="true"
          className="w-full rounded-md border border-slate-200 bg-slate-100/90 px-2.5 py-1.5 text-xs font-medium text-slate-700 select-text"
        >
          {fixedVal}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={inputId} className="block text-[11px] font-semibold text-slate-700">
          {variable.label}
          {variable.required && <span className="text-rose-600 mr-1">*</span>}
        </label>
        {isMissingRequired ? (
          <span className="text-[10px] font-medium text-amber-700">مطلوب</span>
        ) : !variable.required ? (
          <span className="text-[10px] font-medium text-slate-400">اختياري</span>
        ) : null}
      </div>

      {inputType === 'department_select' ? (
        <select
          id={inputId}
          disabled={disabled}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#0F766E] focus:outline-none disabled:opacity-60"
        >
          <option value="">— اختر الإدارة —</option>
          {departments.map((d) => (
            <option key={d.id} value={d.name}>
              {d.name} ({d.code})
            </option>
          ))}
          {value && !departments.some((d) => d.name === value) && (
            <option value={value}>{value}</option>
          )}
        </select>
      ) : inputType === 'select' ? (
        <select
          id={inputId}
          disabled={disabled}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#0F766E] focus:outline-none disabled:opacity-60"
        >
          <option value="">— اختر {variable.label} —</option>
          {(variable.options || []).map((opt) => (
            <option key={opt} value={opt}>
              {opt}
            </option>
          ))}
          {value && !(variable.options || []).includes(value) && (
            <option value={value}>{value}</option>
          )}
        </select>
      ) : inputType === 'yes_no' ? (
        <div
          id={inputId}
          role="radiogroup"
          aria-label={variable.label}
          className="grid grid-cols-2 gap-1.5"
        >
          {(variable.options && variable.options.length >= 2
            ? variable.options.slice(0, 2)
            : ['نعم', 'لا']
          ).map((opt) => {
            const active = value === opt;
            const isNegative = opt === 'لا';
            return (
              <button
                key={opt}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={disabled}
                onClick={() => onChange(opt)}
                className={`inline-flex items-center justify-center gap-1.5 rounded-md border py-2 px-3 text-xs font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                  active
                    ? isNegative
                      ? 'border-rose-600 bg-rose-600 text-white'
                      : 'border-[#0F766E] bg-[#0F766E] text-white'
                    : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400'
                }`}
              >
                {active && <Check className="h-3.5 w-3.5 shrink-0" />}
                <span>{opt}</span>
              </button>
            );
          })}
        </div>
      ) : inputType === 'textarea' ? (
        <textarea
          id={inputId}
          rows={3}
          disabled={disabled}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={variable.placeholder || `اكتب ${variable.label}...`}
          className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs leading-relaxed text-slate-900 focus:border-[#0F766E] focus:outline-none disabled:opacity-60"
        />
      ) : inputType === 'number' ? (
        <div className="relative flex items-center">
          <input
            id={inputId}
            type="text"
            inputMode="decimal"
            disabled={disabled}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={variable.placeholder || '0.00'}
            className={`w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono tabular-nums text-slate-900 focus:border-[#0F766E] focus:outline-none disabled:opacity-60 ${
              variable.suffix ? 'pl-20' : ''
            }`}
          />
          {variable.suffix && (
            <span className="absolute left-2.5 text-[10px] font-medium text-slate-500 pointer-events-none">
              {variable.suffix}
            </span>
          )}
        </div>
      ) : (
        <input
          id={inputId}
          type="text"
          disabled={disabled}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={variable.placeholder || `اكتب ${variable.label}...`}
          className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#0F766E] focus:outline-none disabled:opacity-60"
        />
      )}
    </div>
  );
}
