import React, { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Eye,
  EyeOff,
  GitBranch,
  MapPin,
  Pencil,
  Plus,
  SlidersHorizontal,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type {
  ApprovalWorkflow,
  ApprovalWorkflowStep,
  Department,
  DirectoryMember,
  SignatureCaptionSettings,
  SignerRole,
} from '../types';
import { ORG_ID } from '../data/seedData';
import {
  buildSignatureCaptionText,
  DEFAULT_SIGNATURE_CAPTION_SETTINGS,
  moveWorkflowStep,
  normalizeWorkflowSteps,
  resolveSignatureCaptionSettings,
} from '../utils/workflow';

interface WorkflowsViewProps {
  workflows: ApprovalWorkflow[];
  departments: Department[];
  directory: DirectoryMember[];
  currentUserId: string;
  isAdmin: boolean;
  onSaveWorkflow: (wf: ApprovalWorkflow, isNew: boolean) => Promise<void> | void;
  onDeleteWorkflow: (wfId: string) => Promise<void> | void;
}

const PLACEMENT_PRESETS = [
  { id: 'auto', label: 'تلقائي', x: undefined, y: undefined },
  { id: 'bottom_right', label: 'أسفل اليمين', x: 68, y: 74 },
  { id: 'bottom_center', label: 'أسفل الوسط', x: 38, y: 74 },
  { id: 'bottom_left', label: 'أسفل اليسار', x: 8, y: 74 },
] as const;

function summarizeCaptionSettings(settings?: SignatureCaptionSettings): string {
  const cfg = resolveSignatureCaptionSettings(settings);
  if (!cfg.enabled) return 'أسفل التوقيع: مخفي';
  const labels: string[] = [];
  if (cfg.showName) labels.push('الاسم');
  if (cfg.showRoleTitle) labels.push('المسمى');
  if (cfg.showDate) labels.push('التاريخ');
  if (cfg.showTime) labels.push('الوقت');
  return labels.length > 0 ? `أسفل التوقيع: ${labels.join(' · ')}` : 'أسفل التوقيع: مخفي';
}

export function WorkflowsView({
  workflows,
  departments,
  directory,
  currentUserId,
  isAdmin,
  onSaveWorkflow,
  onDeleteWorkflow,
}: WorkflowsViewProps) {
  const [editingWorkflow, setEditingWorkflow] = useState<ApprovalWorkflow | null>(null);
  const [name, setName] = useState('');
  const [departmentId, setDepartmentId] = useState(departments[0]?.id || 'dept-proc');
  const [description, setDescription] = useState('');
  const [enforceSequence, setEnforceSequence] = useState(true);
  const [steps, setSteps] = useState<ApprovalWorkflowStep[]>([]);
  const [captionSettings, setCaptionSettings] = useState<SignatureCaptionSettings>({
    ...DEFAULT_SIGNATURE_CAPTION_SETTINGS,
  });
  const [expandedStepIdx, setExpandedStepIdx] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  // Step picker
  const [selectedMemberId, setSelectedMemberId] = useState(directory[0]?.memberId || '');
  const [stepRole, setStepRole] = useState<SignerRole>('signer');
  const [includeStamp, setIncludeStamp] = useState(false);
  const [includeDate, setIncludeDate] = useState(false);

  useEffect(() => {
    if (!selectedMemberId && directory[0]?.memberId) {
      setSelectedMemberId(directory[0].memberId);
    }
  }, [directory, selectedMemberId]);

  const resetForm = () => {
    setEditingWorkflow(null);
    setName('');
    setDepartmentId(departments[0]?.id || 'dept-proc');
    setDescription('');
    setEnforceSequence(true);
    setSteps([]);
    setCaptionSettings({ ...DEFAULT_SIGNATURE_CAPTION_SETTINGS });
    setExpandedStepIdx(null);
    setIncludeStamp(false);
    setIncludeDate(false);
  };

  const handleStartEdit = (wf: ApprovalWorkflow) => {
    setEditingWorkflow(wf);
    setName(wf.name);
    setDepartmentId(wf.departmentId || departments[0]?.id || 'dept-proc');
    setDescription(wf.description || '');
    setEnforceSequence(wf.enforceSequence);
    setSteps(wf.steps.map((s) => ({ ...s })));
    const firstCaption = wf.steps.find((s) => s.role === 'signer' && s.captionSettings)?.captionSettings;
    setCaptionSettings(resolveSignatureCaptionSettings(firstCaption));
    setExpandedStepIdx(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleAddStep = () => {
    const m = directory.find((d) => d.memberId === selectedMemberId);
    if (!m) return;
    setSteps((prev) =>
      normalizeWorkflowSteps([
        ...prev,
        {
          order: 1,
          memberId: m.memberId,
          name: m.name,
          roleTitle: m.roleTitle,
          departmentName: m.departmentName,
          role: stepRole,
          includeStamp: stepRole === 'signer' ? includeStamp : false,
          includeDate: stepRole === 'signer' ? includeDate : false,
          ...(stepRole === 'signer' ? { captionSettings: { ...captionSettings } } : {}),
        },
      ])
    );
    setIncludeStamp(false);
    setIncludeDate(false);
  };

  const handleRemoveStep = (idx: number) => {
    setSteps((prev) => normalizeWorkflowSteps(prev.filter((_, i) => i !== idx)));
    if (expandedStepIdx === idx) setExpandedStepIdx(null);
    else if (expandedStepIdx !== null && expandedStepIdx > idx) {
      setExpandedStepIdx(expandedStepIdx - 1);
    }
  };

  const handleMoveStep = (idx: number, dir: 'up' | 'down') => {
    const target = dir === 'up' ? idx - 1 : idx + 1;
    if (target < 0 || target >= steps.length) return;
    setSteps((prev) => moveWorkflowStep(prev, idx, dir));
    if (expandedStepIdx === idx) setExpandedStepIdx(target);
    else if (expandedStepIdx === target) setExpandedStepIdx(idx);
  };

  const handleUpdateStep = (idx: number, patch: Partial<ApprovalWorkflowStep>) => {
    setSteps((prev) =>
      normalizeWorkflowSteps(
        prev.map((step, i) => {
          if (i !== idx) return step;
          const updated = { ...step, ...patch };
          if (patch.memberId) {
            const mem = directory.find((d) => d.memberId === patch.memberId);
            if (mem) {
              updated.name = mem.name;
              updated.roleTitle = mem.roleTitle;
              updated.departmentName = mem.departmentName;
            }
          }
          return updated;
        })
      )
    );
  };

  const handleSubmitWorkflow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || steps.length === 0 || saving) return;
    setSaving(true);
    try {
      const dept = departments.find((d) => d.id === departmentId);
      const now = new Date().toISOString();
      const normalizedCaption = resolveSignatureCaptionSettings(captionSettings);
      const finalSteps = normalizeWorkflowSteps(steps).map((s) => ({
        ...s,
        ...(s.role === 'signer' ? { captionSettings: normalizedCaption } : {}),
      }));

      if (editingWorkflow) {
        await onSaveWorkflow(
          {
            ...editingWorkflow,
            name: name.trim(),
            departmentId: dept?.id,
            departmentName: dept?.name,
            description: description.trim() || undefined,
            enforceSequence,
            steps: finalSteps,
            updatedAt: now,
          },
          false
        );
      } else {
        await onSaveWorkflow(
          {
            id: `wf-${Date.now()}`,
            orgId: ORG_ID,
            name: name.trim(),
            departmentId: dept?.id,
            departmentName: dept?.name,
            description: description.trim() || undefined,
            enforceSequence,
            steps: finalSteps,
            createdByUid: currentUserId,
            createdAt: now,
            updatedAt: now,
          },
          true
        );
      }
      resetForm();
    } finally {
      setSaving(false);
    }
  };

  const captionPreview = buildSignatureCaptionText({
    settings: captionSettings,
    signerName: steps.find((s) => s.role === 'signer')?.name || 'علي زين',
    roleTitle: steps.find((s) => s.role === 'signer')?.roleTitle || 'مدير الإدارة',
    signedAt: '2026-12-08T08:13:28.000Z',
  });

  return (
    <div className="p-6 lg:p-8 max-w-[1320px] mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          مسارات الاعتماد الجاهزة للإدارات
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          أنشئ وعدّل تسلسلات التوقيع المتكررة لكل إدارة مع تحديد ترتيب الموقّعين، مواضع التوقيع، وما
          يُكتب أسفل كل توقيع لتطبيقها بنقرة واحدة داخل استوديو التوقيع.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Create / Edit Workflow Builder */}
        <form
          onSubmit={handleSubmitWorkflow}
          className={`bg-white border rounded-xl p-5 space-y-4 h-fit ${
            editingWorkflow ? 'border-[#0F766E] ring-2 ring-[#0F766E]/15' : 'border-slate-200'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              {editingWorkflow ? (
                <Pencil className="h-4 w-4 text-[#0F766E]" />
              ) : (
                <GitBranch className="h-4 w-4 text-[#0F766E]" />
              )}
              <span>{editingWorkflow ? 'تعديل مسار الاعتماد' : 'بناء مسار اعتماد جديد'}</span>
            </h2>
            {editingWorkflow && (
              <button
                type="button"
                onClick={resetForm}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                <X className="h-3 w-3" />
                <span>إلغاء</span>
              </button>
            )}
          </div>

          <div className="space-y-2.5">
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="اسم المسار (مثال: مسار اعتماد العقود القانونية)"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-[#0F766E] focus:outline-none"
            />
            <select
              value={departmentId}
              onChange={(e) => setDepartmentId(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs focus:border-[#0F766E] focus:outline-none"
            >
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="وصف مختصر للمسار..."
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-[#0F766E] focus:outline-none"
            />
            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={enforceSequence}
                onChange={(e) => setEnforceSequence(e.target.checked)}
                className="accent-[#0F766E]"
              />
              <span>إلزام التوقيع بالترتيب المتسلسل (1 ← 2 ← 3)</span>
            </label>
          </div>

          {/* Step Picker & Editable Steps List */}
          <div className="border-t border-slate-200 pt-3 space-y-2.5">
            <div className="text-xs font-bold text-slate-800">خطوات التوقيع والاعتماد</div>
            <select
              value={selectedMemberId}
              onChange={(e) => setSelectedMemberId(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
            >
              {directory.map((m) => (
                <option key={m.memberId} value={m.memberId}>
                  {m.name} — {m.departmentName}
                </option>
              ))}
            </select>

            <div className="grid grid-cols-2 gap-2">
              <select
                value={stepRole}
                onChange={(e) => setStepRole(e.target.value as SignerRole)}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="signer">موقّع</option>
                <option value="cc">للاطلاع (CC)</option>
              </select>
              <button
                type="button"
                onClick={handleAddStep}
                className="inline-flex items-center justify-center gap-1 rounded-lg border border-[#0F766E] text-[#0F766E] hover:bg-[#0F766E]/5 px-3 py-1.5 text-xs font-semibold cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>إدراج خطوة</span>
              </button>
            </div>

            {stepRole === 'signer' && (
              <div className="flex items-center gap-4 text-[11px] text-slate-600">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeStamp}
                    onChange={(e) => setIncludeStamp(e.target.checked)}
                    className="accent-[#0F766E]"
                  />
                  <span>إدراج حقل ختم</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeDate}
                    onChange={(e) => setIncludeDate(e.target.checked)}
                    className="accent-[#0F766E]"
                  />
                  <span>إدراج حقل تاريخ</span>
                </label>
              </div>
            )}

            {steps.length > 0 && (
              <div className="space-y-2 pt-2">
                {steps.map((s, idx) => {
                  const isExpanded = expandedStepIdx === idx;
                  const hasCustomPos =
                    typeof s.defaultX === 'number' ||
                    typeof s.defaultY === 'number' ||
                    typeof s.defaultPage === 'number';
                  return (
                    <div
                      key={`${s.memberId}-${idx}`}
                      className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono font-bold text-[#0F766E]">
                              {s.role === 'signer' ? `#${s.order}` : 'CC'}
                            </span>
                            <span className="font-semibold text-slate-900 truncate">{s.name}</span>
                          </div>
                          <div className="text-[10px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-1">
                            <span>{s.roleTitle}</span>
                            {s.includeStamp ? <span>· ختم</span> : null}
                            {s.includeDate ? <span>· تاريخ</span> : null}
                            {hasCustomPos ? (
                              <span className="text-[#0F766E] font-mono">
                                · ص{s.defaultPage || 1} ({Math.round(s.defaultX ?? 0)}%,
                                {Math.round(s.defaultY ?? 70)}%)
                              </span>
                            ) : null}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleMoveStep(idx, 'up')}
                            disabled={idx === 0}
                            aria-label={`نقل ${s.name} للأعلى`}
                            className="p-1 rounded border border-slate-200 bg-white text-slate-600 hover:text-slate-900 disabled:opacity-35 cursor-pointer"
                          >
                            <ArrowUp className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMoveStep(idx, 'down')}
                            disabled={idx === steps.length - 1}
                            aria-label={`نقل ${s.name} للأسفل`}
                            className="p-1 rounded border border-slate-200 bg-white text-slate-600 hover:text-slate-900 disabled:opacity-35 cursor-pointer"
                          >
                            <ArrowDown className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setExpandedStepIdx(isExpanded ? null : idx)}
                            aria-label={`تخصيص خطوة ${s.name}`}
                            className={`p-1 rounded border cursor-pointer ${
                              isExpanded
                                ? 'border-[#0F766E] bg-[#0F766E] text-white'
                                : 'border-slate-200 bg-white text-slate-600 hover:text-[#0F766E]'
                            }`}
                          >
                            <SlidersHorizontal className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveStep(idx)}
                            aria-label={`حذف خطوة ${s.name}`}
                            className="p-1 rounded border border-slate-200 bg-white text-slate-400 hover:text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="border-t border-slate-200 pt-2.5 space-y-2.5 bg-white rounded-md p-2.5">
                          <div className="grid grid-cols-1 gap-2">
                            <label className="block space-y-1">
                              <span className="text-[10px] font-semibold text-slate-600">
                                تغيير العضو الموقّع
                              </span>
                              <select
                                value={s.memberId}
                                onChange={(e) => handleUpdateStep(idx, { memberId: e.target.value })}
                                className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-[11px]"
                              >
                                {directory.map((m) => (
                                  <option key={m.memberId} value={m.memberId}>
                                    {m.name} — {m.departmentName}
                                  </option>
                                ))}
                              </select>
                            </label>

                            <div className="flex flex-wrap items-center gap-3">
                              <select
                                value={s.role}
                                onChange={(e) =>
                                  handleUpdateStep(idx, { role: e.target.value as SignerRole })
                                }
                                className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px]"
                              >
                                <option value="signer">موقّع</option>
                                <option value="cc">للاطلاع (CC)</option>
                              </select>

                              {s.role === 'signer' && (
                                <>
                                  <label className="inline-flex items-center gap-1 text-[11px] text-slate-700 cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={Boolean(s.includeStamp)}
                                      onChange={(e) =>
                                        handleUpdateStep(idx, { includeStamp: e.target.checked })
                                      }
                                      className="accent-[#0F766E]"
                                    />
                                    <span>ختم</span>
                                  </label>
                                  <label className="inline-flex items-center gap-1 text-[11px] text-slate-700 cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={Boolean(s.includeDate)}
                                      onChange={(e) =>
                                        handleUpdateStep(idx, { includeDate: e.target.checked })
                                      }
                                      className="accent-[#0F766E]"
                                    />
                                    <span>تاريخ</span>
                                  </label>
                                </>
                              )}
                            </div>
                          </div>

                          {s.role === 'signer' && (
                            <div className="space-y-2 pt-2 border-t border-slate-100">
                              <div className="text-[10px] font-bold text-slate-700 flex items-center gap-1">
                                <MapPin className="h-3 w-3 text-[#0F766E]" />
                                <span>موضع التوقيع الافتراضي على الصفحة</span>
                              </div>
                              <div className="grid grid-cols-2 gap-1.5">
                                {PLACEMENT_PRESETS.map((preset) => {
                                  const active =
                                    preset.id === 'auto'
                                      ? s.defaultX === undefined && s.defaultY === undefined
                                      : s.defaultX === preset.x && s.defaultY === preset.y;
                                  return (
                                    <button
                                      key={preset.id}
                                      type="button"
                                      onClick={() =>
                                        handleUpdateStep(idx, {
                                          defaultX: preset.x,
                                          defaultY: preset.y,
                                          ...(preset.id === 'auto'
                                            ? {
                                                defaultPage: undefined,
                                                defaultWidth: undefined,
                                                defaultHeight: undefined,
                                              }
                                            : {}),
                                        })
                                      }
                                      className={`rounded border px-2 py-1 text-[10px] font-semibold cursor-pointer ${
                                        active
                                          ? 'border-[#0F766E] bg-[#0F766E]/10 text-[#0F766E]'
                                          : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                                      }`}
                                    >
                                      {preset.label}
                                    </button>
                                  );
                                })}
                              </div>
                              <div className="grid grid-cols-3 gap-1.5">
                                <label className="block space-y-0.5">
                                  <span className="text-[10px] text-slate-500">الصفحة</span>
                                  <input
                                    type="number"
                                    min={1}
                                    max={25}
                                    value={s.defaultPage ?? 1}
                                    onChange={(e) =>
                                      handleUpdateStep(idx, {
                                        defaultPage: Math.max(1, Number(e.target.value) || 1),
                                      })
                                    }
                                    className="w-full rounded border border-slate-200 px-1.5 py-1 text-[11px] font-mono tabular-nums"
                                  />
                                </label>
                                <label className="block space-y-0.5">
                                  <span className="text-[10px] text-slate-500">أفقي X (%)</span>
                                  <input
                                    type="number"
                                    min={0}
                                    max={92}
                                    placeholder="تلقائي"
                                    value={s.defaultX ?? ''}
                                    onChange={(e) =>
                                      handleUpdateStep(idx, {
                                        defaultX:
                                          e.target.value === ''
                                            ? undefined
                                            : Math.max(0, Math.min(92, Number(e.target.value))),
                                      })
                                    }
                                    className="w-full rounded border border-slate-200 px-1.5 py-1 text-[11px] font-mono tabular-nums"
                                  />
                                </label>
                                <label className="block space-y-0.5">
                                  <span className="text-[10px] text-slate-500">عمودي Y (%)</span>
                                  <input
                                    type="number"
                                    min={0}
                                    max={96}
                                    placeholder="70"
                                    value={s.defaultY ?? ''}
                                    onChange={(e) =>
                                      handleUpdateStep(idx, {
                                        defaultY:
                                          e.target.value === ''
                                            ? undefined
                                            : Math.max(0, Math.min(96, Number(e.target.value))),
                                      })
                                    }
                                    className="w-full rounded border border-slate-200 px-1.5 py-1 text-[11px] font-mono tabular-nums"
                                  />
                                </label>
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Signature Caption Settings for this Workflow */}
          <div className="border-t border-slate-200 pt-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                {captionSettings.enabled ? (
                  <Eye className="h-3.5 w-3.5 text-[#0F766E]" />
                ) : (
                  <EyeOff className="h-3.5 w-3.5 text-slate-400" />
                )}
                <span>النص أسفل التوقيع</span>
              </div>
              <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={captionSettings.enabled}
                  onChange={(e) =>
                    setCaptionSettings((prev) => ({ ...prev, enabled: e.target.checked }))
                  }
                  className="accent-[#0F766E]"
                />
                <span>{captionSettings.enabled ? 'مُظهر' : 'مخفي'}</span>
              </label>
            </div>

            {captionSettings.enabled && (
              <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-700">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={captionSettings.showName}
                    onChange={(e) =>
                      setCaptionSettings((prev) => ({ ...prev, showName: e.target.checked }))
                    }
                    className="accent-[#0F766E]"
                  />
                  <span>الاسم</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(captionSettings.showRoleTitle)}
                    onChange={(e) =>
                      setCaptionSettings((prev) => ({ ...prev, showRoleTitle: e.target.checked }))
                    }
                    className="accent-[#0F766E]"
                  />
                  <span>المسمى الوظيفي</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={captionSettings.showDate}
                    onChange={(e) =>
                      setCaptionSettings((prev) => ({ ...prev, showDate: e.target.checked }))
                    }
                    className="accent-[#0F766E]"
                  />
                  <span>التاريخ (يوم/شهر/سنة)</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={captionSettings.showTime}
                    onChange={(e) =>
                      setCaptionSettings((prev) => ({ ...prev, showTime: e.target.checked }))
                    }
                    className="accent-[#0F766E]"
                  />
                  <span>الوقت</span>
                </label>
              </div>
            )}

            <div className="rounded-lg bg-slate-50 border border-slate-200 px-2.5 py-2 text-[11px]">
              <div className="text-[10px] text-slate-400 mb-0.5">معاينة أسفل التوقيع:</div>
              <div className="text-slate-700 font-medium truncate">
                {captionPreview || 'مخفي (سيظهر التوقيع فقط بدون نص أسفله)'}
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={!name.trim() || steps.length === 0 || saving}
            className="w-full rounded-lg bg-[#0F766E] hover:bg-[#0D5C56] disabled:opacity-45 px-4 py-2.5 text-xs font-semibold text-white cursor-pointer"
          >
            {saving
              ? 'جاري الحفظ...'
              : editingWorkflow
              ? 'حفظ تعديلات المسار'
              : 'حفظ مسار الاعتماد'}
          </button>
        </form>

        {/* Existing Workflows List */}
        <div className="lg:col-span-2 space-y-4">
          {workflows.map((wf) => {
            const isBeingEdited = editingWorkflow?.id === wf.id;
            const wfCaption = wf.steps.find((s) => s.role === 'signer' && s.captionSettings)?.captionSettings;
            return (
              <div
                key={wf.id}
                className={`bg-white border rounded-xl p-5 space-y-4 ${
                  isBeingEdited ? 'border-[#0F766E] ring-2 ring-[#0F766E]/15' : 'border-slate-200'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-bold text-slate-900">{wf.name}</h3>
                    </div>
                    <div className="text-xs text-slate-500 mt-1 flex flex-wrap items-center gap-1.5">
                      <span>{wf.departmentName || 'عام'}</span>
                      <span aria-hidden="true">·</span>
                      <span>{wf.enforceSequence ? 'توقيع متسلسل' : 'توقيع متوازي'}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{wf.steps.length} أطراف</span>
                      <span aria-hidden="true">·</span>
                      <span>{summarizeCaptionSettings(wfCaption)}</span>
                    </div>
                    {wf.description && (
                      <p className="text-xs text-slate-600 mt-2">{wf.description}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleStartEdit(wf)}
                      aria-label={`تعديل مسار ${wf.name}`}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:border-[#0F766E] hover:text-[#0F766E] cursor-pointer"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      <span>تعديل</span>
                    </button>
                    {(isAdmin || wf.createdByUid === currentUserId) && (
                      <button
                        type="button"
                        onClick={() => {
                          if (isBeingEdited) resetForm();
                          onDeleteWorkflow(wf.id);
                        }}
                        aria-label={`حذف مسار ${wf.name}`}
                        className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {wf.steps.map((s, idx) => (
                    <div key={`${wf.id}-${idx}`} className="flex items-center gap-2">
                      <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
                        <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                          <span className="font-mono text-[#0F766E]">
                            {s.role === 'signer' ? `#${s.order}` : 'CC'}
                          </span>
                          <span>{s.name}</span>
                        </div>
                        <div className="text-[10px] text-slate-500 mt-0.5">
                          {s.roleTitle}
                          {s.includeStamp ? ' · ختم' : ''}
                          {s.includeDate ? ' · تاريخ' : ''}
                          {typeof s.defaultX === 'number' || typeof s.defaultY === 'number'
                            ? ` · موضع (${Math.round(s.defaultX ?? 0)}%, ${Math.round(s.defaultY ?? 70)}%)`
                            : ''}
                        </div>
                      </div>
                      {idx < wf.steps.length - 1 && (
                        <ArrowLeft className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                      )}
                    </div>
                  ))}
                </div>
              </div>
            );
          })}

          {workflows.length === 0 && (
            <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-2">
              <Users className="h-8 w-8 text-slate-300 mx-auto" />
              <div className="text-sm font-semibold text-slate-700">لا توجد مسارات اعتماد بعد</div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
