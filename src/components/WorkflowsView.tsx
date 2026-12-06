import React, { useState } from 'react';
import { ArrowLeft, GitBranch, Plus, Trash2, Users } from 'lucide-react';
import type {
  ApprovalWorkflow,
  ApprovalWorkflowStep,
  Department,
  DirectoryMember,
  SignerRole,
} from '../types';
import { ORG_ID } from '../data/seedData';

interface WorkflowsViewProps {
  workflows: ApprovalWorkflow[];
  departments: Department[];
  directory: DirectoryMember[];
  currentUserId: string;
  isAdmin: boolean;
  onSaveWorkflow: (wf: ApprovalWorkflow, isNew: boolean) => Promise<void> | void;
  onDeleteWorkflow: (wfId: string) => Promise<void> | void;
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
  const [name, setName] = useState('');
  const [departmentId, setDepartmentId] = useState(departments[0]?.id || 'dept-proc');
  const [description, setDescription] = useState('');
  const [enforceSequence, setEnforceSequence] = useState(true);
  const [steps, setSteps] = useState<ApprovalWorkflowStep[]>([]);

  // Step picker
  const [selectedMemberId, setSelectedMemberId] = useState(directory[0]?.memberId || '');
  const [stepRole, setStepRole] = useState<SignerRole>('signer');
  const [includeStamp, setIncludeStamp] = useState(false);
  const [includeDate, setIncludeDate] = useState(false);

  const handleAddStep = () => {
    const m = directory.find((d) => d.memberId === selectedMemberId);
    if (!m) return;
    const signerCount = steps.filter((s) => s.role === 'signer').length;
    setSteps((prev) => [
      ...prev,
      {
        order: stepRole === 'signer' ? signerCount + 1 : 0,
        memberId: m.memberId,
        name: m.name,
        roleTitle: m.roleTitle,
        departmentName: m.departmentName,
        role: stepRole,
        includeStamp: stepRole === 'signer' ? includeStamp : false,
        includeDate: stepRole === 'signer' ? includeDate : false,
      },
    ]);
    setIncludeStamp(false);
    setIncludeDate(false);
  };

  const handleRemoveStep = (idx: number) => {
    setSteps((prev) => {
      const next = prev.filter((_, i) => i !== idx);
      let order = 1;
      return next.map((s) => (s.role === 'signer' ? { ...s, order: order++ } : { ...s, order: 0 }));
    });
  };

  const handleCreateWorkflow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || steps.length === 0) return;
    const dept = departments.find((d) => d.id === departmentId);
    const now = new Date().toISOString();
    await onSaveWorkflow(
      {
        id: `wf-${Date.now()}`,
        orgId: ORG_ID,
        name: name.trim(),
        departmentId: dept?.id,
        departmentName: dept?.name,
        description: description.trim() || undefined,
        enforceSequence,
        steps,
        createdByUid: currentUserId,
        createdAt: now,
        updatedAt: now,
      },
      true
    );
    setName('');
    setDescription('');
    setSteps([]);
  };

  return (
    <div className="p-6 lg:p-8 max-w-[1320px] mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          مسارات الاعتماد الجاهزة للإدارات
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          أنشئ تسلسلات توقيع متكررة لكل إدارة لتطبيقها بنقرة واحدة داخل استوديو التوقيع (متاحة لمدير النظام، المشرفين، ومدراء الإدارات).
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Create Workflow Builder */}
        <form
          onSubmit={handleCreateWorkflow}
          className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 h-fit"
        >
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <GitBranch className="h-4 w-4 text-[#0F766E]" />
            <span>بناء مسار اعتماد جديد</span>
          </h2>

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

          <div className="border-t border-slate-200 pt-3 space-y-2.5">
            <div className="text-xs font-bold text-slate-800">إضافة خطوة في المسار</div>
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
              <div className="space-y-1.5 pt-2">
                {steps.map((s, idx) => (
                  <div
                    key={`${s.memberId}-${idx}`}
                    className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-mono font-bold text-[#0F766E]">
                        {s.role === 'signer' ? `#${s.order}` : 'CC'}
                      </span>{' '}
                      <span className="font-semibold text-slate-900">{s.name}</span>
                      <span className="text-[11px] text-slate-500">
                        {s.includeStamp ? ' · ختم' : ''}
                        {s.includeDate ? ' · تاريخ' : ''}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveStep(idx)}
                      className="text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={!name.trim() || steps.length === 0}
            className="w-full rounded-lg bg-[#0F766E] hover:bg-[#0D5C56] disabled:opacity-45 px-4 py-2.5 text-xs font-semibold text-white cursor-pointer"
          >
            حفظ مسار الاعتماد
          </button>
        </form>

        {/* Existing Workflows List */}
        <div className="lg:col-span-2 space-y-4">
          {workflows.map((wf) => (
            <div
              key={wf.id}
              className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-bold text-slate-900">{wf.name}</h3>
                  </div>
                  <div className="text-xs text-slate-500 mt-1 flex items-center gap-1.5">
                    <span>{wf.departmentName || 'عام'}</span>
                    <span aria-hidden="true">·</span>
                    <span>{wf.enforceSequence ? 'توقيع متسلسل' : 'توقيع متوازي'}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{wf.steps.length} أطراف</span>
                  </div>
                  {wf.description && (
                    <p className="text-xs text-slate-600 mt-2">{wf.description}</p>
                  )}
                </div>
                {(isAdmin || wf.createdByUid === currentUserId) && (
                  <button
                    type="button"
                    onClick={() => onDeleteWorkflow(wf.id)}
                    aria-label={`حذف مسار ${wf.name}`}
                    className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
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
                      </div>
                    </div>
                    {idx < wf.steps.length - 1 && (
                      <ArrowLeft className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))}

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
