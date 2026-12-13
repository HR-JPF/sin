import type {
  ApprovalWorkflow,
  ApprovalWorkflowStep,
  DirectoryMember,
  DocumentPage,
  Envelope,
  EnvelopeVisibilityScope,
  InviteVerificationMode,
  MemberInvitation,
  OfficialStamp,
  ResizeHandle,
  SignatureCaptionSettings,
  SignatureField,
  Signer,
  SlaState,
  SystemNotification,
  SystemNotificationKind,
  TabularFieldPlacement,
  TabularTemplateConfig,
  TemplateFieldInputType,
  TemplateFieldOwner,
  TemplateVariable,
  UserProfile,
  UserRole,
  VerificationRecord,
  WordTemplate,
} from '../types';

export const SIGNER_PALETTE = [
  '#0F766E', // Deep Executive Teal
  '#1D4ED8', // Corporate Cobalt
  '#B45309', // Warm Ochre
  '#7E22CE', // Royal Plum
  '#BE123C', // Crimson Seal
  '#334155', // Slate Ink
] as const;

export const FIELD_LIMITS = {
  minWidth: 8,
  maxWidth: 70,
  minHeight: 3.5,
  maxHeight: 35,
} as const;

export function getSignerColor(index: number): string {
  return SIGNER_PALETTE[index % SIGNER_PALETTE.length];
}

/**
 * Generates a compact, URL-safe QR verification code (valid Firestore doc ID).
 */
export function generateVerificationCode(prefix = 'WTHQ'): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 8; i++) {
    suffix += chars[Math.floor(Math.random() * chars.length)];
  }
  return `${prefix}-${suffix}`;
}

/**
 * Builds a zero-PII public VerificationRecord from an Envelope.
 */
export function buildVerificationRecord(
  envelope: Envelope,
  organizationName = 'شركة آفاق الأعمال المتقدمة المحدودة'
): VerificationRecord {
  const completedEvent = envelope.events.find((e) => e.type === 'completed');
  return {
    verificationCode: envelope.verificationCode || generateVerificationCode(),
    referenceNumber: envelope.referenceNumber,
    title: envelope.title,
    status: envelope.status,
    organizationName,
    signersSummary: envelope.signers.map((s) => ({
      order: s.order,
      name: s.name,
      roleTitle: s.roleTitle,
      department: s.department,
      role: s.role,
      status: s.status,
      ...(s.signedAt ? { signedAt: s.signedAt } : {}),
      ...(s.onBehalfOfName ? { onBehalfOfName: s.onBehalfOfName } : {}),
      ...(s.signedByDelegateName ? { signedByDelegateName: s.signedByDelegateName } : {}),
    })),
    ...(completedEvent ? { completedAt: completedEvent.timestamp } : {}),
    updatedAt: envelope.updatedAt,
  };
}

/**
 * Re-indexes sequential order (1..N) for actual signers while keeping CC reviewers
 * cleanly after signers with order = 0.
 */
export function normalizeSignerOrders(signers: Signer[]): Signer[] {
  const actualSigners = signers.filter((s) => s.role === 'signer');
  const ccReviewers = signers.filter((s) => s.role === 'cc');

  const indexedSigners = actualSigners.map((s, idx) => ({
    ...s,
    order: idx + 1,
  }));

  const indexedCC = ccReviewers.map((s) => ({
    ...s,
    order: 0,
  }));

  return [...indexedSigners, ...indexedCC];
}

/**
 * Moves a signer up or down within the signing sequence.
 */
export function moveSignerInSequence(
  signers: Signer[],
  signerId: string,
  direction: 'up' | 'down'
): Signer[] {
  const actualSigners = signers.filter((s) => s.role === 'signer');
  const ccReviewers = signers.filter((s) => s.role === 'cc');
  const currentIndex = actualSigners.findIndex((s) => s.id === signerId);
  if (currentIndex === -1) return signers;

  const targetIndex = direction === 'up' ? currentIndex - 1 : currentIndex + 1;
  if (targetIndex < 0 || targetIndex >= actualSigners.length) return signers;

  const copy = [...actualSigners];
  const [moved] = copy.splice(currentIndex, 1);
  copy.splice(targetIndex, 0, moved);

  return normalizeSignerOrders([...copy, ...ccReviewers]);
}

/**
 * Reorders signers by drag-and-drop indices within the signer list.
 */
export function reorderSignersById(
  signers: Signer[],
  draggedId: string,
  targetId: string
): Signer[] {
  if (draggedId === targetId) return signers;
  const actualSigners = signers.filter((s) => s.role === 'signer');
  const ccReviewers = signers.filter((s) => s.role === 'cc');

  const fromIdx = actualSigners.findIndex((s) => s.id === draggedId);
  const toIdx = actualSigners.findIndex((s) => s.id === targetId);
  if (fromIdx === -1 || toIdx === -1) return signers;

  const copy = [...actualSigners];
  const [moved] = copy.splice(fromIdx, 1);
  copy.splice(toIdx, 0, moved);

  return normalizeSignerOrders([...copy, ...ccReviewers]);
}

/**
 * Computes the next active signer in sequence (lowest order not yet signed).
 */
export function getActiveSigner(
  envelope: Pick<Envelope, 'signers' | 'enforceSequence'>
): Signer | null {
  const orderedSigners = envelope.signers
    .filter((s) => s.role === 'signer')
    .sort((a, b) => a.order - b.order);

  return orderedSigners.find((s) => s.status !== 'signed') ?? null;
}

/**
 * Synchronizes signer statuses (`active` vs `waiting`) based on sequential mode and envelope status.
 */
export function syncSignerTurnStatuses(
  signers: Signer[],
  enforceSequence: boolean,
  envelopeStatus: Envelope['status']
): Signer[] {
  const normalized = normalizeSignerOrders(signers);
  if (envelopeStatus === 'draft' || envelopeStatus === 'returned' || envelopeStatus === 'rejected') {
    return normalized.map((s) => ({
      ...s,
      status: s.status === 'signed' ? 'signed' : 'waiting',
    }));
  }

  let foundFirstPending = false;
  return normalized.map((s) => {
    if (s.role === 'cc') {
      return {
        ...s,
        status: s.status === 'acknowledged' ? 'acknowledged' : 'active',
      };
    }
    if (s.status === 'signed') return s;
    if (!enforceSequence) {
      return { ...s, status: 'active' };
    }
    if (!foundFirstPending) {
      foundFirstPending = true;
      return { ...s, status: 'active' };
    }
    return { ...s, status: 'waiting' };
  });
}

/**
 * Enforces sequential turn rules: returns whether the signer is allowed to sign right now.
 */
export function canSignerSignNow(
  envelope: Pick<Envelope, 'signers' | 'enforceSequence' | 'status'>,
  signerId: string
): { allowed: boolean; reason?: string; blockingSigner?: Signer } {
  const signer = envelope.signers.find((s) => s.id === signerId);
  if (!signer) return { allowed: false, reason: 'الموقّع غير موجود في هذه المعاملة.' };
  if (signer.role === 'cc') {
    return { allowed: false, reason: 'هذا الطرف مضاف للاطلاع فقط ولا يتطلب توقيعاً.' };
  }
  if (signer.status === 'signed') {
    return { allowed: false, reason: 'تم إتمام التوقيع لهذا الطرف مسبقاً.' };
  }
  if (envelope.status === 'draft') {
    return { allowed: false, reason: 'يرجى إرسال المعاملة أولاً لبدء دورة التوقيع.' };
  }
  if (envelope.status === 'returned') {
    return { allowed: false, reason: 'المعاملة مُرجَعة للتعديل بانتظار إعادة الإرسال من المنشئ.' };
  }
  if (envelope.status === 'rejected') {
    return { allowed: false, reason: 'تم رفض هذه المعاملة وإغلاقها نهائياً.' };
  }
  if (envelope.status === 'completed') {
    return { allowed: false, reason: 'اكتملت هذه المعاملة مسبقاً.' };
  }
  if (!envelope.enforceSequence) {
    return { allowed: true };
  }

  const active = getActiveSigner(envelope);
  if (active && active.id !== signer.id) {
    return {
      allowed: false,
      reason: `بانتظار توقيع الطرف رقم ${active.order} (${active.name}) أولاً وفق التسلسل المحدد.`,
      blockingSigner: active,
    };
  }
  return { allowed: true };
}

/**
 * Filters template variables assigned to a specific stage (creator vs. sequential signer #1..#3).
 */
export function getTemplateFieldsForRole(
  variables: TemplateVariable[] | undefined,
  role: 'creator' | 'signer',
  signerOrder?: number
): TemplateVariable[] {
  if (!variables || variables.length === 0) return [];
  if (role === 'creator') {
    return variables.filter((v) => {
      const owner = v.filledBy || 'creator';
      return owner === 'creator' || owner === 'any';
    });
  }
  if (!signerOrder || signerOrder < 1) return [];
  const targetOwner = `signer_${signerOrder}`;
  return variables.filter((v) => v.filledBy === targetOwner || v.filledBy === 'any');
}

/**
 * Evaluates completion of structured template form fields assigned to a specific signer turn.
 */
export function getSignerFormFieldCompletion(
  variables: TemplateVariable[] | undefined,
  values: Record<string, string> | undefined,
  signerOrder: number
): {
  assignedFormFields: TemplateVariable[];
  totalRequiredFormFields: number;
  completedRequiredFormFields: number;
  missingRequiredFormFields: TemplateVariable[];
  allRequiredFormFieldsCompleted: boolean;
} {
  const assignedFormFields = getTemplateFieldsForRole(variables, 'signer', signerOrder);
  const requiredFields = assignedFormFields.filter((v) => Boolean(v.required) && !v.locked);
  const missing = requiredFields.filter((v) => {
    const val = values?.[v.key];
    return !val || val.trim().length === 0;
  });

  return {
    assignedFormFields,
    totalRequiredFormFields: requiredFields.length,
    completedRequiredFormFields: requiredFields.length - missing.length,
    missingRequiredFormFields: missing,
    allRequiredFormFieldsCompleted: missing.length === 0,
  };
}

/**
 * Multi-Field Signing Completion Gate (Fixes multi-field bug & enforces signer form fields):
 * Checks ALL canvas fields assigned to a signer (signature, stamp, date, initials, text)
 * AND any required structured template form fields assigned to that signer's order.
 */
export function getSignerFieldCompletion(
  envelope: Pick<Envelope, 'fields' | 'templateVariables'>,
  signerId: string,
  templateVariablesDef?: TemplateVariable[],
  signerOrder?: number
): {
  totalFields: number;
  completedFields: number;
  remainingFields: SignatureField[];
  missingFormFields: TemplateVariable[];
  allCompleted: boolean;
  canFinalizeTurn: boolean;
} {
  const assigned = envelope.fields.filter((f) => f.signerId === signerId);
  const completed = assigned.filter((f) => Boolean(f.value && f.value.trim().length > 0));
  const remaining = assigned.filter((f) => !f.value || f.value.trim().length === 0);

  const formCheck =
    templateVariablesDef && signerOrder
      ? getSignerFormFieldCompletion(templateVariablesDef, envelope.templateVariables, signerOrder)
      : {
          totalRequiredFormFields: 0,
          completedRequiredFormFields: 0,
          missingRequiredFormFields: [] as TemplateVariable[],
          allRequiredFormFieldsCompleted: true,
        };

  const totalCombined = assigned.length + formCheck.totalRequiredFormFields;
  const completedCombined = completed.length + formCheck.completedRequiredFormFields;
  const allDone = remaining.length === 0 && formCheck.allRequiredFormFieldsCompleted;

  return {
    totalFields: totalCombined,
    completedFields: completedCombined,
    remainingFields: remaining,
    missingFormFields: formCheck.missingRequiredFormFields,
    allCompleted: totalCombined > 0 && allDone,
    canFinalizeTurn: totalCombined === 0 ? true : allDone,
  };
}

/**
 * Checks whether an employee has an admin-approved fixed signature ready to use.
 */
export function canUserSignWithFixedSignature(
  member: Pick<DirectoryMember, 'signatureStatus' | 'approvedSignatureUrl'> | Pick<UserProfile, 'signatureStatus' | 'approvedSignatureUrl'> | null | undefined
): { ready: boolean; reason?: string } {
  if (!member) {
    return { ready: false, reason: 'لم يتم العثور على ملف الموظف.' };
  }
  if (member.signatureStatus === 'approved' && member.approvedSignatureUrl) {
    return { ready: true };
  }
  if (member.signatureStatus === 'pending_approval') {
    return {
      ready: false,
      reason: 'توقيعك الثابت قيد المراجعة لدى مدير النظام ولا يمكن استخدامه قبل الاعتماد.',
    };
  }
  return {
    ready: false,
    reason: 'يرجى رفع توقيعك الثابت أولاً من صفحة «ملفي وتوقيعي» وانتظار موافقة مدير النظام.',
  };
}

/**
 * Resolves out-of-office delegation for a signer against the directory and current timestamp.
 */
export function resolveEffectiveSigner(
  signer: Signer,
  directory: DirectoryMember[],
  nowIso: string = new Date().toISOString()
): {
  originalMember?: DirectoryMember;
  effectiveMember?: DirectoryMember;
  isDelegated: boolean;
  delegationLabel?: string;
} {
  if (!signer.memberId) {
    return { isDelegated: false };
  }
  const original = directory.find(
    (m) => m.memberId === signer.memberId || m.uid === signer.memberId
  );
  if (!original) {
    return { isDelegated: false };
  }
  if (!original.delegationActive || !original.delegateMemberId) {
    return { originalMember: original, effectiveMember: original, isDelegated: false };
  }

  const nowMs = new Date(nowIso).getTime();
  const startMs = original.delegationStart ? new Date(original.delegationStart).getTime() : -Infinity;
  // Make end date inclusive to end of day if YYYY-MM-DD format
  const endMs = original.delegationEnd
    ? original.delegationEnd.length === 10
      ? new Date(`${original.delegationEnd}T23:59:59.999Z`).getTime()
      : new Date(original.delegationEnd).getTime()
    : Infinity;

  if (nowMs < startMs || nowMs > endMs) {
    return { originalMember: original, effectiveMember: original, isDelegated: false };
  }

  const delegate = directory.find(
    (m) => m.memberId === original.delegateMemberId || m.uid === original.delegateMemberId
  );
  if (!delegate) {
    return { originalMember: original, effectiveMember: original, isDelegated: false };
  }

  return {
    originalMember: original,
    effectiveMember: delegate,
    isDelegated: true,
    delegationLabel: `بالتفويض عن ${original.name}`,
  };
}

/**
 * Evaluates whether a user/member is authorized to apply a given official corporate/department stamp.
 */
export function canUserUseStamp(
  stamp: OfficialStamp,
  user: Pick<UserProfile, 'uid' | 'role' | 'departmentId'> | Pick<DirectoryMember, 'memberId' | 'uid' | 'role' | 'departmentId'>
): boolean {
  if (user.role === 'admin') return true;
  const userIds = [
    'uid' in user ? user.uid : undefined,
    'memberId' in user ? user.memberId : undefined,
  ].filter(Boolean) as string[];

  if (stamp.allowedMemberIds && stamp.allowedMemberIds.length > 0) {
    if (userIds.some((id) => stamp.allowedMemberIds?.includes(id))) {
      return true;
    }
  }

  const roleMatches = stamp.allowedRoles.includes(user.role);
  if (!roleMatches) return false;

  // Company-wide stamp (no department restriction) OR matching department
  if (!stamp.departmentId || stamp.departmentId === 'all') {
    return true;
  }
  return stamp.departmentId === user.departmentId;
}

/**
 * Evaluates whether a user can delete an envelope.
 * System Admins can delete any envelope (including test/demo transactions);
 * non-admin users can only delete their own drafts.
 */
export function canDeleteEnvelope(
  envelope: Pick<Envelope, 'status' | 'createdByUid'>,
  user: Pick<UserProfile, 'uid' | 'role'> | null | undefined
): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  if (envelope.status !== 'draft') return false;
  return !envelope.createdByUid || envelope.createdByUid === user.uid;
}

/**
 * Computes SLA status (`on_track`, `at_risk`, `overdue`, `none`) and crisp Arabic time label.
 */
export function computeSlaStatus(
  envelope: Pick<Envelope, 'status' | 'slaHours' | 'dueAt' | 'createdAt'>,
  nowMs: number = Date.now()
): {
  state: SlaState;
  label: string;
  remainingHours: number | null;
} {
  if (envelope.status !== 'in_progress') {
    return { state: 'none', label: '', remainingHours: null };
  }

  let dueMs: number | null = null;
  if (envelope.dueAt) {
    const parsed = new Date(envelope.dueAt).getTime();
    if (!Number.isNaN(parsed)) dueMs = parsed;
  } else if (envelope.slaHours) {
    const startMs = new Date(envelope.createdAt).getTime();
    if (!Number.isNaN(startMs)) dueMs = startMs + envelope.slaHours * 3600 * 1000;
  }

  if (dueMs === null) {
    return { state: 'none', label: '', remainingHours: null };
  }

  const totalWindowMs = (envelope.slaHours || 48) * 3600 * 1000;
  const diffMs = dueMs - nowMs;
  const remainingHours = Math.round((diffMs / (3600 * 1000)) * 10) / 10;

  if (diffMs < 0) {
    const overdueHours = Math.max(1, Math.ceil(Math.abs(diffMs) / (3600 * 1000)));
    const label =
      overdueHours >= 24
        ? `متأخر بـ ${Math.floor(overdueHours / 24)} يوم`
        : `متأخر بـ ${overdueHours} ساعة`;
    return { state: 'overdue', label, remainingHours };
  }

  const ratio = diffMs / Math.max(1, totalWindowMs);
  const hrsLeft = Math.max(1, Math.ceil(diffMs / (3600 * 1000)));
  const timeText =
    hrsLeft >= 24
      ? `متبقي ${Math.floor(hrsLeft / 24)} يوم و ${hrsLeft % 24} س`
      : `متبقي ${hrsLeft} ساعة`;

  if (ratio <= 0.25) {
    return { state: 'at_risk', label: `قريب التأخير · ${timeText}`, remainingHours };
  }
  return { state: 'on_track', label: `ضمن المهلة · ${timeText}`, remainingHours };
}

/**
 * Clamps field position & size strictly inside document page boundaries (0..100%).
 */
export function clampFieldGeometry<
  T extends Pick<SignatureField, 'x' | 'y' | 'width' | 'height'>
>(field: T): T {
  const width = round2(
    Math.min(FIELD_LIMITS.maxWidth, Math.max(FIELD_LIMITS.minWidth, field.width))
  );
  const height = round2(
    Math.min(FIELD_LIMITS.maxHeight, Math.max(FIELD_LIMITS.minHeight, field.height))
  );
  const x = round2(Math.min(100 - width, Math.max(0, field.x)));
  const y = round2(Math.min(100 - height, Math.max(0, field.y)));

  return {
    ...field,
    x,
    y,
    width,
    height,
  };
}

/**
 * Computes updated field geometry when dragging any of the 8 resize handles.
 */
export function resizeFieldFromHandle<
  T extends Pick<SignatureField, 'x' | 'y' | 'width' | 'height'>
>(initial: T, handle: ResizeHandle, dxPct: number, dyPct: number): T {
  let { x, y, width, height } = initial;

  if (handle.includes('e')) {
    const maxW = Math.min(FIELD_LIMITS.maxWidth, 100 - x);
    width = Math.min(maxW, Math.max(FIELD_LIMITS.minWidth, initial.width + dxPct));
  }
  if (handle.includes('w')) {
    const rightEdge = initial.x + initial.width;
    const rawX = Math.max(0, Math.min(rightEdge - FIELD_LIMITS.minWidth, initial.x + dxPct));
    const clampedW = Math.min(FIELD_LIMITS.maxWidth, rightEdge - rawX);
    x = rightEdge - clampedW;
    width = clampedW;
  }
  if (handle.includes('s')) {
    const maxH = Math.min(FIELD_LIMITS.maxHeight, 100 - y);
    height = Math.min(maxH, Math.max(FIELD_LIMITS.minHeight, initial.height + dyPct));
  }
  if (handle.includes('n')) {
    const bottomEdge = initial.y + initial.height;
    const rawY = Math.max(0, Math.min(bottomEdge - FIELD_LIMITS.minHeight, initial.y + dyPct));
    const clampedH = Math.min(FIELD_LIMITS.maxHeight, bottomEdge - rawY);
    y = bottomEdge - clampedH;
    height = clampedH;
  }

  return clampFieldGeometry({ ...initial, x, y, width, height });
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Normalizes phone number (supports Arabic-Indic digits) into pure international digits for WhatsApp.
 */
export function normalizeWhatsAppPhone(raw: string): string {
  const arabicDigits = '٠١٢٣٤٥٦٧٨٩';
  const converted = raw.replace(/[٠-٩]/g, (ch) => String(arabicDigits.indexOf(ch)));
  let digits = converted.replace(/[^\d]/g, '');
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  return digits;
}

/**
 * Builds a complete Arabic WhatsApp message + direct WhatsApp Web URL.
 */
export function buildWhatsAppNotification(params: {
  recipientName: string;
  phone: string;
  documentTitle: string;
  referenceNumber: string;
  role: 'signer' | 'cc';
  sequenceOrder: number;
  totalSigners: number;
  noteText?: string;
  signingUrl?: string;
  isSlaReminder?: boolean;
}): { message: string; waWebUrl: string; digits: string } {
  const digits = normalizeWhatsAppPhone(params.phone);
  const roleLine =
    params.role === 'signer'
      ? `دوركم في تسلسل التوقيع: الطرف رقم (${params.sequenceOrder} من ${params.totalSigners}).`
      : `تمت إضافتكم للاطلاع والمراجعة على هذا المستند.`;

  const intro = params.isSlaReminder
    ? `تذكير عاجل بانتهاء المهلة الزمنية (SLA) لمراجعة وتوقيع المستند التالي عبر منصة وثّق:`
    : `يرجى التكرم بمراجعة ${params.role === 'signer' ? 'وتوقيع' : 'والاطلاع على'} المستند التالي عبر منصة وثّق:`;

  const lines = [
    `السلام عليكم أ. ${params.recipientName}،`,
    intro,
    `• المستند: ${params.documentTitle}`,
    `• الرقم المرجعي: ${params.referenceNumber}`,
    `• ${roleLine}`,
  ];

  if (params.noteText && params.noteText.trim()) {
    lines.push(`• ملاحظة مرفقة: ${params.noteText.trim()}`);
  }
  if (params.signingUrl && params.signingUrl.trim()) {
    lines.push(`رابط المستند المباشر: ${params.signingUrl.trim()}`);
  }
  lines.push(`مع التحية — منصة وثّق للتوقيع الإلكتروني`);

  const message = lines.join('\n');
  const waWebUrl = digits
    ? `https://wa.me/${digits}?text=${encodeURIComponent(message)}`
    : `https://wa.me/?text=${encodeURIComponent(message)}`;

  return { message, waWebUrl, digits };
}

/**
 * Interpolates {{variable}} placeholders in a Word template text.
 */
export function interpolateTemplateText(
  text: string,
  values: Record<string, string>
): string {
  return text.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_match, rawKey: string) => {
    const key = rawKey.trim();
    const val = values[key];
    return val !== undefined && val.trim() !== '' ? val : `{{${key}}}`;
  });
}

/**
 * Extracts unique {{variable}} keys from template sections.
 */
export function extractTemplateVariables(text: string): string[] {
  const keys = new Set<string>();
  const regex = /\{\{\s*([^}]+?)\s*\}\}/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    keys.add(match[1].trim());
  }
  return Array.from(keys);
}

/**
 * Builds initial variable values when creating a new envelope from a template:
 * Creator fields receive their defaultValue; signer-only fields stay empty until their turn.
 */
export function buildInitialTemplateVariables(template: WordTemplate): Record<string, string> {
  const defaults: Record<string, string> = {};
  for (const v of template.variables) {
    const owner = v.filledBy || 'creator';
    defaults[v.key] = v.locked || owner === 'creator' || owner === 'any' ? v.defaultValue : '';
  }
  return defaults;
}

/**
 * Resolves the live name of a signer by sequential order (1..3), falling back to the
 * template's configured default name when a signer slot is absent.
 */
export function resolveTabularSignerName(
  signers: Signer[] | undefined,
  order: number,
  fallbackName: string
): string {
  const match = signers?.find((s) => s.role === 'signer' && s.order === order);
  return match?.name?.trim() ? match.name : fallbackName;
}

/**
 * Official pixel-aligned signature & date field placements for the Tarmeem Financial Commitment
 * tabular sheet (4-column RTL signature rows: التوقيع | [sig] | التاريخ | [date]).
 */
export const FINANCIAL_COMMITMENT_DEFAULT_PLACEMENTS: TabularFieldPlacement[] = [
  { signerOrder: 1, type: 'signature', x: 52.2, y: 39.8, width: 21.3, height: 3.9, label: 'توقيع مدير القسم' },
  { signerOrder: 1, type: 'date', x: 7.6, y: 40.0, width: 26.7, height: 3.6, label: 'تاريخ اعتماد مدير القسم' },
  { signerOrder: 2, type: 'signature', x: 52.2, y: 57.1, width: 21.3, height: 3.9, label: 'توقيع المدير المالي' },
  { signerOrder: 2, type: 'date', x: 7.6, y: 57.3, width: 26.7, height: 3.6, label: 'تاريخ اعتماد المدير المالي' },
  { signerOrder: 3, type: 'signature', x: 52.2, y: 75.8, width: 21.3, height: 3.9, label: 'توقيع الرئيس التنفيذي' },
  { signerOrder: 3, type: 'date', x: 7.6, y: 76.0, width: 26.7, height: 3.6, label: 'تاريخ اعتماد الرئيس التنفيذي' },
];

const LEGACY_FIN_COMMITMENT_PRESETS: Array<{
  oldX: number;
  oldY: number;
  type: 'signature' | 'date';
  signerOrder: 1 | 2 | 3;
}> = [
  { oldX: 53, oldY: 41.2, type: 'signature', signerOrder: 1 },
  { oldX: 11, oldY: 42.1, type: 'date', signerOrder: 1 },
  { oldX: 53, oldY: 62.3, type: 'signature', signerOrder: 2 },
  { oldX: 11, oldY: 63.1, type: 'date', signerOrder: 2 },
  { oldX: 53, oldY: 81.8, type: 'signature', signerOrder: 3 },
  { oldX: 11, oldY: 82.6, type: 'date', signerOrder: 3 },
];

/**
 * Strips unresolved `{{variable}}` placeholders and lone dashes so unfilled form cells
 * render cleanly as blank white spaces matching the official company paper form.
 */
export function stripTemplatePlaceholder(value?: string | null): string {
  if (!value) return '';
  const cleaned = value.replace(/\{\{\s*[^}]+\s*\}\}/g, '').trim();
  if (cleaned === '-' || cleaned === '—' || cleaned === '–') return '';
  return cleaned;
}

/**
 * Clean edge-to-edge cropped official Tarmeem («ترميم للتنمية») company logo asset.
 */
export const OFFICIAL_TARMEEM_LOGO_URL = '/assets/aistudio/logo_efdf8fcb.jpg';

/**
 * Canonical linguistically corrected title for the official Tarmeem Financial Commitment form.
 */
export const OFFICIAL_FINANCIAL_COMMITMENT_TITLE = 'نموذج طلب الموافقة على التزام مالي';

/**
 * Corrects legacy Excel Arabic spelling typos («إلتزام»، «مالى»، «الموزانة»، «مدرجة»، «الإسم»)
 * while keeping all other user text intact.
 */
export function normalizeFinancialCommitmentText(raw?: string | null): string {
  if (!raw) return '';
  return raw
    .replace(/الإلتزام/g, 'الالتزام')
    .replace(/إلتزام/g, 'التزام')
    .replace(/المالى/g, 'المالي')
    .replace(/(^|\s)مالى(?=\s|$|[،.])/g, '$1مالي')
    .replace(/الموزانة/g, 'الموازنة')
    .replace(/البند\s+مدرجة/g, 'البند مدرج')
    .replace(/الإسم/g, 'الاسم');
}

/**
 * Computes an automatic fit-to-width zoom factor for A4 canvas pages on mobile and narrow panes.
 */
export function computeCanvasAutoFitZoom(
  containerWidthPx: number,
  pageWidthPx = 794,
  horizontalPaddingPx = 24
): number {
  if (!Number.isFinite(containerWidthPx) || containerWidthPx <= 0 || pageWidthPx <= 0) {
    return 0.68;
  }
  const available = Math.max(240, containerWidthPx - horizontalPaddingPx);
  const raw = available / pageWidthPx;
  const clamped = Math.max(0.32, Math.min(1, raw));
  return Math.round(clamped * 100) / 100;
}

/**
 * Matches titles belonging to the official Tarmeem Financial Commitment approval form
 * (supports both corrected «التزام مالي» and legacy «إلتزام مالي» / «مالى»).
 */
export function isFinancialCommitmentTitle(title?: string | null): boolean {
  if (!title) return false;
  return /(إلتزام|التزام)\s*(مالي|مالى)/i.test(title);
}

/**
 * Canonical check: determines whether a saved or freshly imported WordTemplate is the
 * official Tarmeem Financial Commitment form (including legacy saved sheets like SHT-326).
 */
export function isFinancialCommitmentTemplate(
  template?: Pick<WordTemplate, 'title' | 'layoutType' | 'tabularConfig' | 'sections'> | null
): boolean {
  if (!template) return false;
  if (template.tabularConfig?.formKind === 'financial_commitment') return true;
  if (isFinancialCommitmentTitle(template.title)) return true;
  const headings = (template.sections || []).map((s) => s.heading || '').join(' ');
  if (
    /بيانات الجهة/i.test(headings) &&
    /(المدير المالي|الأداء المال)/i.test(headings) &&
    /الرئيس التنفيذي/i.test(headings)
  ) {
    return true;
  }
  return false;
}

/**
 * Canonical check: determines whether an envelope DocumentPage represents the official Tarmeem
 * Financial Commitment form (transparently auto-detects legacy envelopes like DOC-2026-6810).
 */
export function isFinancialCommitmentPage(
  page?: Pick<DocumentPage, 'templateSnapshot' | 'imageUrl'> | null,
  envelopeTitle?: string
): boolean {
  if (!page || page.imageUrl || !page.templateSnapshot) return false;
  const snap = page.templateSnapshot;
  if (snap.tabularConfig?.formKind === 'sheet_grid') return false;
  if (snap.tabularConfig?.formKind === 'financial_commitment') return true;
  if (isFinancialCommitmentTitle(snap.title) || isFinancialCommitmentTitle(envelopeTitle)) {
    return true;
  }
  const headings = (snap.paragraphs || []).map((p) => p.heading || '').join(' ');
  if (
    /بيانات الجهة/i.test(headings) &&
    /(المدير المالي|الأداء المال)/i.test(headings) &&
    /الرئيس التنفيذي/i.test(headings)
  ) {
    return true;
  }
  return false;
}

/**
 * Canonical check: determines whether an envelope page uses a structured tabular sheet layout
 * (either explicit `layoutType: 'tabular'` OR auto-upgraded legacy Financial Commitment / SHT-* sheet).
 */
export function isTabularEnvelopePage(
  page?: Pick<DocumentPage, 'templateSnapshot' | 'imageUrl'> | null,
  linkedTemplate?: Pick<WordTemplate, 'title' | 'layoutType' | 'tabularConfig' | 'sections'> | null,
  envelopeTitle?: string
): boolean {
  if (page?.imageUrl) return false;
  if (page?.templateSnapshot?.layoutType === 'tabular') return true;
  if (linkedTemplate?.layoutType === 'tabular') return true;
  if (isFinancialCommitmentPage(page, envelopeTitle)) return true;
  if (isFinancialCommitmentTemplate(linkedTemplate)) return true;
  if (page?.templateSnapshot?.refCode?.startsWith('SHT-')) return true;
  return false;
}

/**
 * Auto-upgrades legacy saved Financial Commitment templates (such as SHT-326 imported prior
 * to the tabular layout engine) into the official Tarmeem («ترميم للتنمية») tabular config.
 */
export function normalizeTemplateToOfficialLayout(template: WordTemplate): WordTemplate {
  if (!isFinancialCommitmentTemplate(template)) {
    return template;
  }

  const finVar = template.variables.find(
    (v) =>
      (v.filledBy === 'signer_2' && /(الإسم|الاسم)/.test(v.label)) ||
      /سلمان\s*رده\s*المالكي/.test(v.defaultValue || '')
  );
  const ceoVar = template.variables.find(
    (v) =>
      (v.filledBy === 'signer_3' && /(الإسم|الاسم)/.test(v.label)) ||
      /عبدالله\s*بن\s*علي/.test(v.defaultValue || '')
  );

  const footerNote = template.footerNote || '';
  const origMatch = footerNote.match(/(?:الأصل|الاصل)\s*:\s*([^|·\n]+)/);
  const ccMatch = footerNote.match(/(?:صورة|نسخة)\s*:\s*([^|·\n]+)/);

  const normalizedVars: TemplateVariable[] = template.variables.map((v) => {
    const owner = v.filledBy || 'creator';
    const sectionId =
      v.sectionId ||
      (owner === 'creator'
        ? 'entity_info'
        : owner === 'signer_1'
        ? 'dept_manager'
        : owner === 'signer_2'
        ? 'financial_manager'
        : owner === 'signer_3'
        ? 'ceo'
        : undefined);
    const fixedLabel = normalizeFinancialCommitmentText(v.label);
    const fixedDefault =
      v.key === 'نوع_الإلتزام' || /نوع.*(إلتزام|التزام)/.test(v.label)
        ? normalizeFinancialCommitmentText(v.defaultValue)
        : v.defaultValue;
    return {
      ...v,
      label: fixedLabel,
      defaultValue: fixedDefault,
      ...(sectionId ? { sectionId } : {}),
    };
  });

  const existingCfg = template.tabularConfig;
  const tabularConfig: TabularTemplateConfig = {
    formKind: 'financial_commitment',
    originalCopyLabel:
      existingCfg?.originalCopyLabel || origMatch?.[1]?.trim() || 'الإدارة المالية',
    ccCopyLabel: existingCfg?.ccCopyLabel || ccMatch?.[1]?.trim() || 'صاحب الطلب',
    defaultSignersMeta:
      existingCfg?.defaultSignersMeta && existingCfg.defaultSignersMeta.length >= 3
        ? existingCfg.defaultSignersMeta.map((m) => ({
            ...m,
            sectionTitle: normalizeFinancialCommitmentText(m.sectionTitle),
            roleTitle: normalizeFinancialCommitmentText(m.roleTitle),
          }))
        : [
            {
              order: 1,
              sectionTitle: 'مدير القسم',
              defaultName: '',
              roleTitle: 'مدير القسم',
            },
            {
              order: 2,
              sectionTitle: 'المدير المالي ( الأداء المالي )',
              defaultName: finVar?.defaultValue?.trim() || 'سلمان رده المالكي',
              roleTitle: 'المدير المالي (الأداء المالي)',
            },
            {
              order: 3,
              sectionTitle: 'الرئيس التنفيذي',
              defaultName: ceoVar?.defaultValue?.trim() || 'د. عبدالله بن علي آل دربه',
              roleTitle: 'الرئيس التنفيذي',
            },
          ],
    defaultFieldPlacements: FINANCIAL_COMMITMENT_DEFAULT_PLACEMENTS,
  };

  const upgradedCompanyName =
    template.companyName && template.companyName.includes('ترميم')
      ? template.companyName
      : 'ترميم للتنمية';

  return {
    ...template,
    title: normalizeFinancialCommitmentText(template.title) || OFFICIAL_FINANCIAL_COMMITMENT_TITLE,
    companyName: upgradedCompanyName,
    layoutType: 'tabular',
    defaultWorkflowId: template.defaultWorkflowId || 'wf-financial-commitment',
    tabularConfig,
    variables: normalizedVars,
  };
}

export interface FinancialCommitmentSlotData {
  signerName: string;
  signatureImageUrl?: string;
  signedDate?: string;
}

export interface FinancialCommitmentViewModel {
  title: string;
  refNumber: string;
  department: string;
  commitmentType: string;
  amountDisplay: string;
  entityName: string;
  justifications: string;
  inBudget: 'نعم' | 'لا' | '';
  financeRecommendations: string;
  ceoDecision: string;
  ceoNotes: string;
  deptManagerName: string;
  financeManagerName: string;
  ceoName: string;
  origCopy: string;
  ccCopy: string;
  slots: Record<1 | 2 | 3, FinancialCommitmentSlotData>;
}

/**
 * Single source of truth for extracting normalized Financial Commitment form data
 * across live preview, Canvas/PDF generation, blank printable copies, and Vector Print HTML.
 */
export function extractFinancialCommitmentViewModel(params: {
  page?: Pick<DocumentPage, 'templateSnapshot'> | null;
  referenceNumber?: string;
  templateVariables?: Record<string, string>;
  signers?: Signer[];
  fields?: SignatureField[];
  blank?: boolean;
}): FinancialCommitmentViewModel {
  const {
    page,
    referenceNumber = '',
    templateVariables = {},
    signers = [],
    fields = [],
    blank = false,
  } = params;
  const snap = page?.templateSnapshot;
  const cfg = snap?.tabularConfig;

  const findVar = (primaryKey: string, fallbackPattern: RegExp): string => {
    if (blank) return '';
    const primaryClean = stripTemplatePlaceholder(templateVariables[primaryKey]);
    if (primaryClean !== '') {
      return primaryClean;
    }
    const matchedEntry = Object.entries(templateVariables).find(
      ([k, v]) => fallbackPattern.test(k) && stripTemplatePlaceholder(v) !== ''
    );
    if (matchedEntry) return stripTemplatePlaceholder(matchedEntry[1]);
    const defMatch = snap?.fieldDefinitions?.find(
      (f) => f.key === primaryKey || fallbackPattern.test(f.key) || fallbackPattern.test(f.label)
    );
    return stripTemplatePlaceholder(defMatch?.defaultValue);
  };

  const deptValue = findVar('الإدارة', /^(الإدارة|الادارة)$/).trim();
  const rawCommitmentType = findVar('نوع_الإلتزام', /نوع.*(إلتزام|التزام)/).trim();
  const commitmentType = normalizeFinancialCommitmentText(rawCommitmentType) || 'مالي';

  const rawAmount = findVar('المبلغ', /المبلغ/).trim();
  const amountDisplay = rawAmount
    ? rawAmount.includes('ريال') || rawAmount.includes('ر.س')
      ? rawAmount
      : `${rawAmount} ريال سعودي`
    : '';

  const entityName = findVar('اسم_الجهة', /اسم.*الجهة/).trim();
  const justifications = findVar('المبررات', /المبررات/).trim();
  const rawInBudget = findVar('مدرج_بالموازنة', /موازنة|الموزانة|البند/).trim();
  const inBudget: 'نعم' | 'لا' | '' =
    !blank && (rawInBudget === 'نعم' || rawInBudget === 'لا') ? rawInBudget : '';
  const financeRecommendations = findVar('توصيات_المدير_المالي', /^توصيات/).trim();
  const ceoDecision = findVar('قرار_الرئيس_التنفيذي', /القرار|قرار_الرئيس/).trim();
  const ceoNotes = findVar('ملاحظات_الرئيس_التنفيذي', /ملاحظات_الرئيس|توجيه/).trim();

  const defaultDeptName = cfg?.defaultSignersMeta.find((m) => m.order === 1)?.defaultName || '';
  const defaultFinanceName =
    cfg?.defaultSignersMeta.find((m) => m.order === 2)?.defaultName || 'سلمان رده المالكي';
  const defaultCeoName =
    cfg?.defaultSignersMeta.find((m) => m.order === 3)?.defaultName || 'د. عبدالله بن علي آل دربه';

  const deptManagerName = blank
    ? ''
    : resolveTabularSignerName(signers, 1, defaultDeptName === 'مدير القسم المختص' ? '' : defaultDeptName);
  const financeManagerName = blank
    ? defaultFinanceName
    : resolveTabularSignerName(signers, 2, defaultFinanceName);
  const ceoName = blank ? defaultCeoName : resolveTabularSignerName(signers, 3, defaultCeoName);

  const origCopy = (cfg?.originalCopyLabel || 'الإدارة المالية').replace(/^الأصل\s*:?\s*/, '');
  const ccCopy = (cfg?.ccCopyLabel || 'صاحب الطلب').replace(/^صورة\s*:?\s*/, '');

  const resolveSlot = (order: 1 | 2 | 3, fallbackName: string): FinancialCommitmentSlotData => {
    if (blank) {
      return { signerName: fallbackName };
    }
    const signer = signers.find((s) => s.role === 'signer' && s.order === order);
    if (!signer) {
      return { signerName: fallbackName };
    }
    const sigField = fields.find(
      (f) => f.signerId === signer.id && f.type === 'signature' && f.value?.startsWith('data:image/')
    );
    const dateField = fields.find(
      (f) => f.signerId === signer.id && f.type === 'date' && Boolean(f.value?.trim())
    );
    const signedDate =
      dateField?.value?.trim() ||
      (signer.status === 'signed' && signer.signedAt ? formatGregorianDate(signer.signedAt) : undefined);

    return {
      signerName: signer.name || fallbackName,
      signatureImageUrl: sigField?.value,
      signedDate,
    };
  };

  return {
    title: normalizeFinancialCommitmentText(snap?.title) || OFFICIAL_FINANCIAL_COMMITMENT_TITLE,
    refNumber: blank ? '' : referenceNumber.trim(),
    department: deptValue,
    commitmentType,
    amountDisplay,
    entityName,
    justifications,
    inBudget,
    financeRecommendations,
    ceoDecision,
    ceoNotes,
    deptManagerName,
    financeManagerName,
    ceoName,
    origCopy,
    ccCopy,
    slots: {
      1: resolveSlot(1, deptManagerName),
      2: resolveSlot(2, financeManagerName),
      3: resolveSlot(3, ceoName),
    },
  };
}

/**
 * Escapes untrusted strings safely for isolated print HTML generation.
 */
export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isSafeImageSrc(src?: string): boolean {
  if (!src) return false;
  return (
    src.startsWith('data:image/') ||
    src.startsWith('/') ||
    src.startsWith('https://') ||
    src.startsWith('http://')
  );
}

/**
 * Builds a complete, self-contained A4 RTL HTML document for direct vector printing /
 * crisp text-searchable PDF export matching the exact official white Excel layout.
 */
export function buildFinancialCommitmentPrintHtml(
  vm: FinancialCommitmentViewModel,
  options?: { logoSrc?: string }
): string {
  const logoSrc = isSafeImageSrc(options?.logoSrc)
    ? options!.logoSrc!
    : OFFICIAL_TARMEEM_LOGO_URL;

  const renderSigImg = (slot: FinancialCommitmentSlotData, alt: string) =>
    slot.signatureImageUrl && isSafeImageSrc(slot.signatureImageUrl)
      ? `<img class="sig-img" src="${escapeHtml(slot.signatureImageUrl)}" alt="${escapeHtml(alt)}" />`
      : '';

  const refBlock = vm.refNumber
    ? `<div class="ref-box"><span class="ref-lbl">رقم الطلب:</span> <span class="ref-val">${escapeHtml(vm.refNumber)}</span></div>`
    : '<div></div>';

  const yesMark = vm.inBudget === 'نعم' ? '✓' : '';
  const noMark = vm.inBudget === 'لا' ? '✓' : '';

  const recsHtml = vm.financeRecommendations
    ? `<div class="sub-note">${escapeHtml(vm.financeRecommendations)}</div>`
    : '';

  const decisionParts: string[] = [];
  if (vm.ceoDecision) {
    decisionParts.push(`<div class="dec-main">${escapeHtml(vm.ceoDecision)}</div>`);
  }
  if (vm.ceoNotes) {
    decisionParts.push(`<div class="dec-note">${escapeHtml(vm.ceoNotes)}</div>`);
  }

  return `<!doctype html>
<html dir="rtl" lang="ar">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(vm.title)}${vm.refNumber ? ` - ${escapeHtml(vm.refNumber)}` : ''}</title>
<style>
  @page { size: A4 portrait; margin: 0; }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    background: #ffffff;
    color: #000000;
    font-family: "IBM Plex Sans Arabic", "Tajawal", "Segoe UI", Tahoma, Arial, sans-serif;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .sheet {
    width: 210mm;
    min-height: 297mm;
    margin: 0 auto;
    padding: 6mm 14.3mm 12mm;
    background: #ffffff;
    direction: rtl;
  }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    height: 30mm;
    margin-bottom: 2.5mm;
  }
  .logo {
    display: block;
    max-height: 27mm;
    max-width: 44mm;
    width: auto;
    height: auto;
    object-fit: contain;
  }
  .ref-box {
    font-size: 11pt;
    color: #000000;
    text-align: left;
    direction: rtl;
    white-space: nowrap;
  }
  .ref-lbl { font-weight: 700; }
  .ref-val {
    font-family: "IBM Plex Mono", ui-monospace, monospace;
    font-variant-numeric: tabular-nums;
    font-weight: 600;
    direction: ltr;
    unicode-bidi: isolate;
  }
  table.official {
    width: 100%;
    border-collapse: collapse;
    table-layout: fixed;
    border: 2px solid #000000;
    background: #ffffff;
  }
  table.official col.c-lbl { width: 22.3%; }
  table.official col.c-sig { width: 25.8%; }
  table.official col.c-dlbl { width: 19.2%; }
  table.official col.c-date { width: 32.7%; }
  table.official th, table.official td {
    border: 1px solid #000000;
    background: #ffffff;
    color: #000000;
    text-align: center;
    vertical-align: middle;
    padding: 1.5mm 3mm;
    font-size: 11pt;
    font-weight: 500;
    overflow-wrap: anywhere;
  }
  tr.title-row td {
    background: #BDD6EE !important;
    font-size: 14pt;
    font-weight: 700;
    height: 9.8mm;
    border-bottom: 2px solid #000000;
  }
  tr.band-row td {
    background: #BDD6EE !important;
    font-size: 12pt;
    font-weight: 700;
    height: 8.8mm;
    border-top: 2px solid #000000;
    border-bottom: 2px solid #000000;
  }
  tr.r-sm th, tr.r-sm td { height: 9.4mm; }
  tr.r-just th, tr.r-just td { height: 15.5mm; }
  tr.r-reco th, tr.r-reco td { height: 19mm; }
  tr.r-dec th, tr.r-dec td { height: 23.2mm; }
  tr.r-sig th, tr.r-sig td { height: 13.4mm; }
  tr.r-sig-end th, tr.r-sig-end td { border-bottom: 2px solid #000000; }
  .val-multi {
    white-space: pre-wrap;
    line-height: 1.45;
    font-size: 10.5pt;
  }
  .reco-row {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 5mm;
    flex-wrap: wrap;
  }
  .choice {
    display: inline-flex;
    align-items: center;
    gap: 2mm;
  }
  .chk {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 6.8mm;
    height: 5.8mm;
    border: 1.5px solid #42719B;
    background: #ffffff;
    font-weight: 700;
    font-size: 11.5pt;
    line-height: 1;
  }
  .sub-note {
    margin-top: 1.5mm;
    font-size: 9.5pt;
    white-space: pre-wrap;
    line-height: 1.35;
  }
  .dec-main { font-size: 11.5pt; font-weight: 700; }
  .dec-note { margin-top: 1.2mm; font-size: 10pt; white-space: pre-wrap; line-height: 1.4; }
  .sig-cell { padding: 0.8mm 1.5mm !important; }
  .sig-img {
    display: block;
    margin: 0 auto;
    max-width: 100%;
    max-height: 11.5mm;
    width: auto;
    height: auto;
    object-fit: contain;
  }
  .date-val {
    font-family: "IBM Plex Mono", ui-monospace, monospace;
    font-variant-numeric: tabular-nums;
    font-weight: 600;
    font-size: 10pt;
    direction: ltr;
  }
  .copies {
    margin-top: 3.5mm;
    padding-right: 1.5mm;
    font-size: 10.5pt;
    line-height: 1.85;
  }
  .copy-row { display: flex; align-items: center; gap: 6mm; }
  .copy-lbl { font-weight: 700; min-width: 14mm; }
</style>
</head>
<body>
  <div class="sheet">
    <div class="head">
      <img class="logo" src="${escapeHtml(logoSrc)}" alt="ترميم للتنمية" />
      ${refBlock}
    </div>

    <table class="official">
      <colgroup>
        <col class="c-lbl" />
        <col class="c-sig" />
        <col class="c-dlbl" />
        <col class="c-date" />
      </colgroup>
      <tbody>
        <tr class="title-row"><td colspan="4">${escapeHtml(vm.title)}</td></tr>
        <tr class="band-row"><td colspan="4">بيانات الجهة</td></tr>
        <tr class="r-sm"><th scope="row">الإدارة</th><td colspan="3">${escapeHtml(vm.department)}</td></tr>
        <tr class="r-sm"><th scope="row">نوع الالتزام</th><td colspan="3">${escapeHtml(vm.commitmentType)}</td></tr>
        <tr class="r-sm"><th scope="row">المبلغ</th><td colspan="3">${escapeHtml(vm.amountDisplay)}</td></tr>
        <tr class="r-sm"><th scope="row">اسم الجهة</th><td colspan="3">${escapeHtml(vm.entityName)}</td></tr>
        <tr class="r-just"><th scope="row">المبررات</th><td colspan="3" class="val-multi">${escapeHtml(vm.justifications)}</td></tr>
        <tr class="r-sm"><th scope="row">مدير القسم</th><td colspan="3">${escapeHtml(vm.deptManagerName)}</td></tr>
        <tr class="r-sig r-sig-end">
          <th scope="row">التوقيع</th>
          <td class="sig-cell">${renderSigImg(vm.slots[1], 'توقيع مدير القسم')}</td>
          <th>التاريخ</th>
          <td class="date-val">${escapeHtml(vm.slots[1].signedDate || '')}</td>
        </tr>

        <tr class="band-row"><td colspan="4">المدير المالي ( الأداء المالي )</td></tr>
        <tr class="r-reco">
          <th scope="row">توصيات</th>
          <td colspan="3">
            <div class="reco-row">
              <span>هل البند مدرج بالموازنة التقديرية</span>
              <span class="choice"><span>نعم</span><span class="chk">${yesMark}</span></span>
              <span class="choice"><span>لا</span><span class="chk">${noMark}</span></span>
            </div>
            ${recsHtml}
          </td>
        </tr>
        <tr class="r-sm"><th scope="row">الاسم</th><td colspan="3">${escapeHtml(vm.financeManagerName)}</td></tr>
        <tr class="r-sig r-sig-end">
          <th scope="row">التوقيع</th>
          <td class="sig-cell">${renderSigImg(vm.slots[2], 'توقيع المدير المالي')}</td>
          <th>التاريخ</th>
          <td class="date-val">${escapeHtml(vm.slots[2].signedDate || '')}</td>
        </tr>

        <tr class="band-row"><td colspan="4">الرئيس التنفيذي</td></tr>
        <tr class="r-dec">
          <th scope="row">القرار</th>
          <td colspan="3">${decisionParts.join('')}</td>
        </tr>
        <tr class="r-sm"><th scope="row">الاسم</th><td colspan="3">${escapeHtml(vm.ceoName)}</td></tr>
        <tr class="r-sig">
          <th scope="row">التوقيع</th>
          <td class="sig-cell">${renderSigImg(vm.slots[3], 'توقيع الرئيس التنفيذي')}</td>
          <th>التاريخ</th>
          <td class="date-val">${escapeHtml(vm.slots[3].signedDate || '')}</td>
        </tr>
      </tbody>
    </table>

    <div class="copies">
      <div class="copy-row"><span class="copy-lbl">الأصل :</span><span>${escapeHtml(vm.origCopy)}</span></div>
      <div class="copy-row"><span class="copy-lbl">صورة :</span><span>${escapeHtml(vm.ccCopy)}</span></div>
    </div>
  </div>
</body>
</html>`;
}

/**
 * Transparently remaps legacy pre-redesign default coordinates AND generic bottom signature boxes
 * (e.g. DOC-2026-6810's x=62/14, y=74 boxes) on Financial Commitment envelopes into the exact
 * official 4-column company form cells while preserving intentional manual admin placements.
 */
export function resolveFinancialCommitmentFieldRect(
  field: Pick<SignatureField, 'x' | 'y' | 'width' | 'height' | 'type'> & { signerId?: string },
  isFinancialCommitment: boolean,
  signers?: Signer[]
): { x: number; y: number; width: number; height: number } {
  if (!isFinancialCommitment) {
    return { x: field.x, y: field.y, width: field.width, height: field.height };
  }

  // 1. Check previous tabular-v1 presets
  const matchedLegacy = LEGACY_FIN_COMMITMENT_PRESETS.find(
    (p) =>
      p.type === field.type &&
      Math.abs(field.x - p.oldX) < 0.6 &&
      Math.abs(field.y - p.oldY) < 0.6
  );
  if (matchedLegacy) {
    const target = FINANCIAL_COMMITMENT_DEFAULT_PLACEMENTS.find(
      (p) => p.signerOrder === matchedLegacy.signerOrder && p.type === matchedLegacy.type
    );
    if (target) {
      return { x: target.x, y: target.y, width: target.width, height: target.height };
    }
  }

  // 2. Check generic non-tabular bottom signature/date defaults (App.tsx & buildWorkflowSignersAndFields)
  if (signers && field.signerId) {
    const signer = signers.find((s) => s.id === field.signerId && s.role === 'signer');
    if (signer && signer.order >= 1 && signer.order <= 3) {
      const isGenericBottomSignature =
        field.type === 'signature' &&
        field.y >= 68 &&
        field.y <= 84 &&
        field.width >= 20 &&
        field.width <= 26 &&
        field.height >= 7.5 &&
        field.height <= 10.5;

      const isGenericBottomDate =
        field.type === 'date' &&
        field.y >= 78 &&
        field.y <= 95 &&
        field.width >= 10 &&
        field.width <= 18 &&
        field.height >= 4.2 &&
        field.height <= 5.5;

      if (isGenericBottomSignature || isGenericBottomDate) {
        const target = FINANCIAL_COMMITMENT_DEFAULT_PLACEMENTS.find(
          (p) => p.signerOrder === signer.order && p.type === field.type
        );
        if (target) {
          return { x: target.x, y: target.y, width: target.width, height: target.height };
        }
      }
    }
  }

  return { x: field.x, y: field.y, width: field.width, height: field.height };
}

/**
 * Checks whether a field's coordinates match any official, legacy, or generic auto-placed slot
 * (so reordering signers smoothly moves auto-placed fields to their new sequential row while
 * keeping intentional custom admin offsets untouched).
 */
function isAutoPlacedFinancialField(field: SignatureField): boolean {
  const matchesOfficial = FINANCIAL_COMMITMENT_DEFAULT_PLACEMENTS.some(
    (p) =>
      p.type === field.type &&
      Math.abs(field.x - p.x) < 1.0 &&
      Math.abs(field.y - p.y) < 1.0
  );
  if (matchesOfficial) return true;

  const matchesLegacy = LEGACY_FIN_COMMITMENT_PRESETS.some(
    (p) =>
      p.type === field.type &&
      Math.abs(field.x - p.oldX) < 1.0 &&
      Math.abs(field.y - p.oldY) < 1.0
  );
  if (matchesLegacy) return true;

  if (
    field.type === 'signature' &&
    field.y >= 68 &&
    field.y <= 84 &&
    field.width >= 20 &&
    field.width <= 26 &&
    field.height >= 7.5 &&
    field.height <= 10.5
  ) {
    return true;
  }

  if (
    field.type === 'date' &&
    field.y >= 78 &&
    field.y <= 95 &&
    field.width >= 10 &&
    field.width <= 18 &&
    field.height >= 4.2 &&
    field.height <= 5.5
  ) {
    return true;
  }

  return false;
}

/**
 * Synchronizes signature & date fields sequentially inside the official Tarmeem table rows
 * (#1 -> Row 1, #2 -> Row 2, #3 -> Row 3) whenever signers are added, reordered, or deleted.
 */
export function syncFinancialCommitmentFieldsForSigners(
  signers: Signer[],
  existingFields: SignatureField[],
  idPrefix = `fld-tab-${Date.now()}`
): SignatureField[] {
  const activeSigners = signers
    .filter((s) => s.role === 'signer')
    .sort((a, b) => a.order - b.order);
  const validSignerIds = new Set(activeSigners.map((s) => s.id));

  // Keep fields belonging to remaining signers and realign auto-placed slots to their current order
  const updatedExisting: SignatureField[] = existingFields
    .filter((f) => validSignerIds.has(f.signerId))
    .map((f) => {
      const signer = activeSigners.find((s) => s.id === f.signerId);
      if (!signer || signer.order < 1 || signer.order > 3) return f;
      if ((f.type === 'signature' || f.type === 'date') && isAutoPlacedFinancialField(f)) {
        const target = FINANCIAL_COMMITMENT_DEFAULT_PLACEMENTS.find(
          (p) => p.signerOrder === signer.order && p.type === f.type
        );
        if (target) {
          return clampFieldGeometry({
            ...f,
            page: 1,
            x: target.x,
            y: target.y,
            width: target.width,
            height: target.height,
            label: f.type === 'signature' ? `توقيع ${signer.name}` : target.label,
            ...(f.type === 'signature' && f.captionSettings === undefined
              ? {
                  captionSettings: {
                    enabled: false,
                    showName: false,
                    showRoleTitle: false,
                    showDate: false,
                    showTime: false,
                  },
                }
              : {}),
          });
        }
      }
      return f;
    });

  // Ensure every signer in slots #1..#3 has both their official signature and date field
  const result = [...updatedExisting];
  let seqIdx = 0;
  for (const signer of activeSigners) {
    if (signer.order < 1 || signer.order > 3) continue;
    const placementsForOrder = FINANCIAL_COMMITMENT_DEFAULT_PLACEMENTS.filter(
      (p) => p.signerOrder === signer.order
    );
    for (const p of placementsForOrder) {
      const alreadyExists = result.some(
        (f) => f.signerId === signer.id && f.type === p.type
      );
      if (!alreadyExists) {
        result.push(
          clampFieldGeometry({
            id: `${idPrefix}-${signer.order}-${p.type}-${seqIdx++}`,
            signerId: signer.id,
            type: p.type,
            page: 1,
            x: p.x,
            y: p.y,
            width: p.width,
            height: p.height,
            label: p.type === 'signature' ? `توقيع ${signer.name}` : p.label,
            required: true,
            ...(p.type === 'signature'
              ? {
                  captionSettings: {
                    enabled: false,
                    showName: false,
                    showRoleTitle: false,
                    showDate: false,
                    showTime: false,
                  },
                }
              : {}),
          })
        );
      }
    }
  }

  return result;
}

/**
 * Validates that all mandatory core fields owned by the request creator (`filledBy === 'creator'` or `'any'`)
 * are filled before allowing dispatch («إرسال للتوقيع»). Optional (`required === false`) and locked fields pass cleanly.
 */
export function validateCreatorRequiredFieldsBeforeDispatch(
  variables: TemplateVariable[] | undefined,
  values: Record<string, string> | undefined
): { valid: boolean; missingFields: TemplateVariable[] } {
  const creatorFields = getTemplateFieldsForRole(variables, 'creator');
  const requiredFields = creatorFields.filter((v) => !v.locked && v.required !== false);
  const missingFields = requiredFields.filter((v) => {
    const raw = values?.[v.key] ?? v.defaultValue ?? '';
    return stripTemplatePlaceholder(raw).length === 0;
  });
  return {
    valid: missingFields.length === 0,
    missingFields,
  };
}

/**
 * Generates pre-aligned signature & date fields positioned inside the official tabular sheet cells.
 */
export function buildTabularDefaultFields(
  placements: TabularFieldPlacement[],
  signers: Signer[],
  idPrefix = `fld-tab-${Date.now()}`
): SignatureField[] {
  const result: SignatureField[] = [];
  placements.forEach((p, idx) => {
    const signer = signers.find((s) => s.role === 'signer' && s.order === p.signerOrder);
    if (!signer) return;
    result.push(
      clampFieldGeometry({
        id: `${idPrefix}-${idx}`,
        signerId: signer.id,
        type: p.type,
        page: 1,
        x: p.x,
        y: p.y,
        width: p.width,
        height: p.height,
        label: p.type === 'signature' ? `توقيع ${signer.name}` : p.label,
        required: true,
        ...(p.type === 'signature'
          ? {
              captionSettings: {
                enabled: false,
                showName: false,
                showRoleTitle: false,
                showDate: false,
                showTime: false,
              },
            }
          : {}),
      })
    );
  });
  return result;
}

/**
 * Renders a WordTemplate + variable values into an A4 DocumentPage snapshot.
 */
export function buildTemplatePage(
  rawTemplate: WordTemplate,
  values: Record<string, string>
) {
  const template = normalizeTemplateToOfficialLayout(rawTemplate);
  const mergedValues: Record<string, string> = {};
  for (const v of template.variables) {
    const owner = v.filledBy || 'creator';
    if (v.locked) {
      mergedValues[v.key] = v.defaultValue;
    } else {
      mergedValues[v.key] =
        values[v.key] !== undefined
          ? values[v.key]
          : owner === 'creator' || owner === 'any'
          ? v.defaultValue
          : '';
    }
  }
  for (const [k, val] of Object.entries(values)) {
    const def = template.variables.find((v) => v.key === k);
    if (!def?.locked) {
      mergedValues[k] = val;
    }
  }

  return {
    pageNumber: 1,
    width: 794,
    height: 1123,
    templateSnapshot: {
      title: interpolateTemplateText(template.title, mergedValues),
      refCode: template.refCode,
      companyName: template.companyName,
      dateLabel: mergedValues['التاريخ'] || formatGregorianDate(new Date()),
      paragraphs: template.sections.map((sec) => ({
        heading: sec.heading ? interpolateTemplateText(sec.heading, mergedValues) : undefined,
        body: interpolateTemplateText(sec.body, mergedValues),
      })),
      footerNote: template.footerNote
        ? interpolateTemplateText(template.footerNote, mergedValues)
        : undefined,
      ...(template.layoutType ? { layoutType: template.layoutType } : {}),
      ...(template.tabularConfig ? { tabularConfig: template.tabularConfig } : {}),
      ...(template.layoutType === 'tabular' ? { fieldDefinitions: template.variables } : {}),
    },
  };
}

/**
 * Computes completion percentage and signed counts for an envelope.
 */
export function computeEnvelopeProgress(envelope: Pick<Envelope, 'signers'>): {
  signedCount: number;
  totalSigners: number;
  ccCount: number;
  percent: number;
} {
  const signers = envelope.signers.filter((s) => s.role === 'signer');
  const ccCount = envelope.signers.filter((s) => s.role === 'cc').length;
  const signedCount = signers.filter((s) => s.status === 'signed').length;
  const totalSigners = signers.length;
  const percent = totalSigners === 0 ? 0 : Math.round((signedCount / totalSigners) * 100);
  return { signedCount, totalSigners, ccCount, percent };
}

/**
 * Default caption configuration displayed underneath applied signatures/stamps.
 */
export const DEFAULT_SIGNATURE_CAPTION_SETTINGS: SignatureCaptionSettings = {
  enabled: true,
  showName: true,
  showRoleTitle: false,
  showDate: true,
  showTime: true,
};

export function resolveSignatureCaptionSettings(
  settings?: Partial<SignatureCaptionSettings>
): SignatureCaptionSettings {
  return {
    enabled: settings?.enabled ?? DEFAULT_SIGNATURE_CAPTION_SETTINGS.enabled,
    showName: settings?.showName ?? DEFAULT_SIGNATURE_CAPTION_SETTINGS.showName,
    showRoleTitle: settings?.showRoleTitle ?? DEFAULT_SIGNATURE_CAPTION_SETTINGS.showRoleTitle,
    showDate: settings?.showDate ?? DEFAULT_SIGNATURE_CAPTION_SETTINGS.showDate,
    showTime: settings?.showTime ?? DEFAULT_SIGNATURE_CAPTION_SETTINGS.showTime,
  };
}

/**
 * Formats a Date or ISO string strictly in Gregorian numeric DD/MM/YYYY format (يوم/شهر/سنة ميلادي).
 */
export function formatGregorianDate(isoOrDate: string | Date): string {
  try {
    const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
    if (Number.isNaN(d.getTime())) return typeof isoOrDate === 'string' ? isoOrDate : '';
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yyyy = d.getFullYear();
    return `${dd}/${mm}/${yyyy}`;
  } catch {
    return typeof isoOrDate === 'string' ? isoOrDate : '';
  }
}

/**
 * Formats a Date or ISO string in 24-hour HH:MM:SS format.
 */
export function formatTime24(isoOrDate: string | Date): string {
  try {
    const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
    if (Number.isNaN(d.getTime())) return '';
    const hh = String(d.getHours()).padStart(2, '0');
    const min = String(d.getMinutes()).padStart(2, '0');
    const sec = String(d.getSeconds()).padStart(2, '0');
    return `${hh}:${min}:${sec}`;
  } catch {
    return '';
  }
}

/**
 * Formats ISO timestamps consistently in Gregorian DD/MM/YYYY + 24h time with seconds.
 */
export function formatArabicDateTime(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return `${formatGregorianDate(d)} · ${formatTime24(d)}`;
  } catch {
    return iso;
  }
}

/**
 * Builds the customizable caption line displayed under a signature/stamp on both Canvas & PDF.
 * Returns `null` when captions are hidden or all caption parts are unchecked.
 */
export function buildSignatureCaptionText(params: {
  settings?: Partial<SignatureCaptionSettings>;
  signerName?: string;
  roleTitle?: string;
  onBehalfOfName?: string;
  signedAt?: string;
}): string | null {
  const cfg = resolveSignatureCaptionSettings(params.settings);
  if (!cfg.enabled) return null;

  const parts: string[] = [];
  if (cfg.showName) {
    const baseName = params.signerName?.trim() || '';
    if (params.onBehalfOfName?.trim()) {
      parts.push(
        baseName
          ? `${baseName} (بالتفويض عن ${params.onBehalfOfName.trim()})`
          : `بالتفويض عن ${params.onBehalfOfName.trim()}`
      );
    } else if (baseName) {
      parts.push(baseName);
    }
  }
  if (cfg.showRoleTitle && params.roleTitle?.trim()) {
    parts.push(params.roleTitle.trim());
  }
  if (cfg.showDate && params.signedAt) {
    const datePart = formatGregorianDate(params.signedAt);
    if (datePart) parts.push(datePart);
  }
  if (cfg.showTime && params.signedAt) {
    const timePart = formatTime24(params.signedAt);
    if (timePart) parts.push(timePart);
  }

  return parts.length > 0 ? parts.join(' · ') : null;
}

/**
 * Re-indexes workflow steps so signers are numbered 1..N sequentially and CC steps have order 0.
 */
export function normalizeWorkflowSteps(steps: ApprovalWorkflowStep[]): ApprovalWorkflowStep[] {
  let order = 1;
  return steps.map((s) =>
    s.role === 'signer'
      ? { ...s, order: order++ }
      : { ...s, order: 0, includeStamp: false, includeDate: false }
  );
}

/**
 * Moves a workflow step up or down in the list and re-normalizes signer numbering.
 */
export function moveWorkflowStep(
  steps: ApprovalWorkflowStep[],
  index: number,
  direction: 'up' | 'down'
): ApprovalWorkflowStep[] {
  const target = direction === 'up' ? index - 1 : index + 1;
  if (index < 0 || index >= steps.length || target < 0 || target >= steps.length) {
    return steps;
  }
  const copy = [...steps];
  const [moved] = copy.splice(index, 1);
  copy.splice(target, 0, moved);
  return normalizeWorkflowSteps(copy);
}

/**
 * Generates Signers and SignatureFields when applying a reusable ApprovalWorkflow to an Envelope,
 * honoring each step's custom placement coordinates and caption settings.
 */
export function buildWorkflowSignersAndFields(
  workflow: Pick<ApprovalWorkflow, 'steps' | 'enforceSequence'>,
  directory: DirectoryMember[],
  options?: {
    idPrefix?: string;
    skipDefaultFields?: boolean;
  }
): { signers: Signer[]; fields: SignatureField[] } {
  const prefix = options?.idPrefix || `wf-${Date.now()}`;
  const signers: Signer[] = [];
  const fields: SignatureField[] = [];
  const signerSteps = workflow.steps.filter((s) => s.role === 'signer');

  workflow.steps.forEach((step, idx) => {
    const member = directory.find((m) => m.memberId === step.memberId || m.uid === step.memberId);
    const sid = `sig-${prefix}-${idx}`;
    const resolvedName = member?.name || step.name;
    const resolvedDept = member?.departmentName || step.departmentName;

    signers.push({
      id: sid,
      memberId: step.memberId,
      isExternal: false,
      name: resolvedName,
      roleTitle: member?.roleTitle || step.roleTitle,
      department: resolvedDept,
      phone: member?.phone || '+966500000000',
      role: step.role,
      order: step.order,
      color: getSignerColor(idx),
      status: 'waiting',
    });

    if (step.role === 'signer' && !options?.skipDefaultFields) {
      const sIdx = signerSteps.findIndex((ss) => ss === step);
      const cols = Math.max(1, signerSteps.length);
      const autoColW = Math.min(24, Math.floor(84 / cols));
      const autoX = Math.max(6, 92 - (sIdx + 1) * (autoColW + 3));

      const sigPage =
        typeof step.defaultPage === 'number' && step.defaultPage >= 1
          ? Math.round(step.defaultPage)
          : 1;
      const sigX = typeof step.defaultX === 'number' ? step.defaultX : autoX;
      const sigY = typeof step.defaultY === 'number' ? step.defaultY : 70;
      const sigW = typeof step.defaultWidth === 'number' ? step.defaultWidth : autoColW;
      const sigH = typeof step.defaultHeight === 'number' ? step.defaultHeight : 9;

      fields.push(
        clampFieldGeometry({
          id: `fld-${prefix}-sig-${idx}`,
          signerId: sid,
          type: 'signature',
          page: sigPage,
          x: sigX,
          y: sigY,
          width: sigW,
          height: sigH,
          label: `توقيع ${resolvedName}`,
          required: true,
          ...(step.captionSettings
            ? { captionSettings: resolveSignatureCaptionSettings(step.captionSettings) }
            : {}),
        })
      );

      if (step.includeStamp) {
        fields.push(
          clampFieldGeometry({
            id: `fld-${prefix}-st-${idx}`,
            signerId: sid,
            type: 'stamp',
            page: sigPage,
            x: sigX,
            y: Math.min(90, sigY + sigH + 2),
            width: Math.min(18, sigW),
            height: 8,
            label: `ختم ${resolvedDept}`,
            required: true,
            ...(step.captionSettings
              ? { captionSettings: resolveSignatureCaptionSettings(step.captionSettings) }
              : {}),
          })
        );
      }

      if (step.includeDate) {
        fields.push(
          clampFieldGeometry({
            id: `fld-${prefix}-dt-${idx}`,
            signerId: sid,
            type: 'date',
            page: sigPage,
            x: sigX,
            y: Math.min(94, sigY + sigH + (step.includeStamp ? 11 : 2)),
            width: Math.min(16, sigW),
            height: 4.5,
            label: 'تاريخ التوقيع',
            required: true,
          })
        );
      }
    }
  });

  return { signers, fields };
}

/**
 * Human-readable Arabic label for all 4 RBAC roles (including Supervisor / مشرف).
 */
export function getRoleLabel(role: UserRole): string {
  switch (role) {
    case 'admin':
      return 'مدير نظام';
    case 'manager':
      return 'مدير إدارة';
    case 'supervisor':
      return 'مشرف';
    case 'employee':
    default:
      return 'موظف';
  }
}

/**
 * Evaluates explicit RBAC capabilities per role.
 */
export function getRoleCapabilities(role: UserRole): {
  canManageMembers: boolean;
  canApproveSignatures: boolean;
  canManageDepartments: boolean;
  canManageWorkflows: boolean;
  canTrackDepartment: boolean;
  canSendSlaReminders: boolean;
  summary: string;
} {
  switch (role) {
    case 'admin':
      return {
        canManageMembers: true,
        canApproveSignatures: true,
        canManageDepartments: true,
        canManageWorkflows: true,
        canTrackDepartment: true,
        canSendSlaReminders: true,
        summary: 'صلاحيات كاملة لإدارة الأعضاء، اعتماد التوقيعات الثابتة، الإدارات، والأختام الرسمية.',
      };
    case 'manager':
      return {
        canManageMembers: false,
        canApproveSignatures: false,
        canManageDepartments: false,
        canManageWorkflows: true,
        canTrackDepartment: true,
        canSendSlaReminders: true,
        summary: 'اعتماد المعاملات، استخدام أختام الإدارة الرسمية، وإدارة مسارات الاعتماد.',
      };
    case 'supervisor':
      return {
        canManageMembers: false,
        canApproveSignatures: false,
        canManageDepartments: false,
        canManageWorkflows: true,
        canTrackDepartment: true,
        canSendSlaReminders: true,
        summary: 'متابعة معاملات الإدارة، إرسال تذكيرات مهل SLA، وإعداد مسارات الاعتماد ومراجعة المسودات.',
      };
    case 'employee':
    default:
      return {
        canManageMembers: false,
        canApproveSignatures: false,
        canManageDepartments: false,
        canManageWorkflows: false,
        canTrackDepartment: false,
        canSendSlaReminders: false,
        summary: 'إنشاء المعاملات، التوقيع بالتوقيع الثابت المعتمد، وإضافة الملاحظات.',
      };
  }
}

/**
 * Normalizes a 4-char activation code or phone-last-4 input (supports Arabic-Indic numerals).
 */
export function normalizeChallengeInput(raw: string): string {
  const arabicDigits = '٠١٢٣٤٥٦٧٨٩';
  return raw
    .replace(/[٠-٩]/g, (ch) => String(arabicDigits.indexOf(ch)))
    .replace(/[\s\-_]+/g, '')
    .toUpperCase();
}

/**
 * Extracts the last 4 digits from a phone number (supports Arabic-Indic numerals).
 */
export function extractPhoneLast4(rawPhone: string): string {
  const digits = normalizeWhatsAppPhone(rawPhone);
  if (digits.length < 4) return '';
  return digits.slice(-4);
}

function randomCharsFromSet(alphabet: string, length: number): string {
  const bytes = new Uint8Array(length);
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let out = '';
  for (let i = 0; i < length; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

export const PUBLIC_APP_URL_STORAGE_KEY = 'wathiq_public_app_url';

/**
 * Normalizes a user-supplied public app base URL (origin + optional path, no trailing slash).
 * Returns null if invalid.
 */
export function normalizePublicBaseUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (!parsed.hostname || !parsed.hostname.includes('.')) {
      if (parsed.hostname !== 'localhost') return null;
    }
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    return `${parsed.origin}${cleanPath}`;
  } catch {
    return null;
  }
}

/**
 * Detects whether a URL is a private AI Studio development preview URL (ais-dev-*)
 * that blocks external users/phones with Google 403 or Safari cookie warnings.
 */
export function isDevPreviewOrigin(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host.startsWith('ais-dev-');
  } catch {
    return url.toLowerCase().includes('ais-dev-');
  }
}

/**
 * Reads the saved custom public app URL from localStorage if configured.
 */
export function getSavedPublicAppUrl(): string {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return '';
    const saved = window.localStorage.getItem(PUBLIC_APP_URL_STORAGE_KEY) || '';
    return normalizePublicBaseUrl(saved) || '';
  } catch {
    return '';
  }
}

/**
 * Persists or clears the custom public app URL in localStorage.
 */
export function savePublicAppUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    try {
      window.localStorage?.removeItem(PUBLIC_APP_URL_STORAGE_KEY);
    } catch {
      // ignore storage restrictions
    }
    return '';
  }
  const normalized = normalizePublicBaseUrl(trimmed);
  if (!normalized) return null;
  try {
    window.localStorage?.setItem(PUBLIC_APP_URL_STORAGE_KEY, normalized);
  } catch {
    // ignore storage restrictions
  }
  return normalized;
}

/**
 * Returns the effective base URL for WhatsApp invites, signing links, and QR codes.
 * Prefers the admin-configured public deployed URL over window.location.origin.
 */
export function getEffectiveAppBaseUrl(): string {
  const saved = getSavedPublicAppUrl();
  if (saved) return saved;
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin;
  }
  return 'https://wathiq.app';
}

/**
 * Builds a compact hybrid invite URL (`/?i=TOKEN`) using the effective public base URL.
 */
export function buildShortInviteUrl(token: string, baseUrl?: string): string {
  const base = (baseUrl ? normalizePublicBaseUrl(baseUrl) : null) || getEffectiveAppBaseUrl();
  return `${base}/?i=${encodeURIComponent(token)}`;
}

/**
 * Generates a compact, URL-safe, Firestore-ID-valid single-use member invitation token (10 chars).
 */
export function generateInviteToken(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  return randomCharsFromSet(alphabet, 10);
}

/**
 * Generates an unambiguous 4-character alphanumeric activation code shown in Admin Panel.
 */
export function generateActivationCode(length = 4): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return randomCharsFromSet(alphabet, length);
}

/**
 * Computes SHA-256 hex digest of `${token}:${normalizedCode}` using Web Crypto API.
 */
export async function hashInviteVerificationCode(token: string, rawCode: string): Promise<string> {
  const normalized = normalizeChallengeInput(rawCode);
  const input = `${token}:${normalized}`;
  const data = new TextEncoder().encode(input);
  const hashBuffer = await globalThis.crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Verifies user-supplied 4-character challenge code or last 4 phone digits against stored SHA-256 hash.
 */
export async function verifyInviteChallenge(
  token: string,
  inputCode: string,
  expectedHash: string
): Promise<boolean> {
  const normalized = normalizeChallengeInput(inputCode);
  if (normalized.length < 4) return false;
  const computed = await hashInviteVerificationCode(token, normalized);
  return computed === expectedHash;
}

/**
 * Validates whether a MemberInvitation is active, pending, and unexpired.
 */
export function isInviteValid(
  invite: Pick<MemberInvitation, 'status' | 'expiresAt'> | null | undefined,
  nowMs: number = Date.now()
): { valid: boolean; reason?: string } {
  if (!invite) {
    return { valid: false, reason: 'رابط الدعوة غير صالح أو غير موجود.' };
  }
  if (invite.status === 'accepted') {
    return {
      valid: false,
      reason: 'تم استخدام رابط الدعوة هذا مسبقاً لتفعيل الحساب. يمكنك تسجيل الدخول مباشرة بحسابك.',
    };
  }
  if (invite.status === 'revoked') {
    return {
      valid: false,
      reason: 'تم إلغاء رابط الدعوة هذا أو استبداله برابط أحدث من قِبل مدير النظام.',
    };
  }
  const expMs = new Date(invite.expiresAt).getTime();
  if (!Number.isNaN(expMs) && expMs < nowMs) {
    return {
      valid: false,
      reason: 'انتهت صلاحية رابط الدعوة. يرجى طلب تجديد الرابط من مدير النظام.',
    };
  }
  return { valid: true };
}

/**
 * Builds an Arabic WhatsApp onboarding invitation message + wa.me link for a newly registered member.
 */
export function buildMemberInviteWhatsApp(params: {
  memberName: string;
  role: UserRole;
  departmentName: string;
  phone: string;
  inviteUrl: string;
  verificationMode: InviteVerificationMode;
  plainVerificationCode?: string;
  includeCodeInMessage: boolean;
  organizationName?: string;
}): { message: string; waWebUrl: string; digits: string } {
  const digits = normalizeWhatsAppPhone(params.phone);
  const org = params.organizationName || 'شركة آفاق الأعمال المتقدمة المحدودة';
  const roleLabel = getRoleLabel(params.role);

  const lines = [
    `السلام عليكم أ. ${params.memberName}،`,
    `تم تسجيلك كعضو في منصة «وثّق» للتوقيع الإلكتروني التابعة لـ ${org}.`,
    `• الإدارة: ${params.departmentName}`,
    `• الصلاحية: ${roleLabel}`,
    ``,
    `لتفعيل حسابك (بأي بريد إلكتروني رسمي أو شخصي مع كلمة مرور، أو بحساب Google) ورفع توقيعك الثابت، افتح الرابط التالي:`,
    params.inviteUrl,
  ];

  if (params.verificationMode === 'phone_last4') {
    lines.push(`• التحقق عند الدخول: أدخل آخر 4 أرقام من رقم جوالك المسجل لدينا.`);
  } else if (params.includeCodeInMessage && params.plainVerificationCode) {
    lines.push(`• رمز التفعيل (4 خانات): ${params.plainVerificationCode}`);
  } else {
    lines.push(`• التحقق عند الدخول: سيطلب منك رمز التفعيل المكون من 4 خانات (تواصل مع مدير النظام لاستلامه).`);
  }

  lines.push(`ملاحظة: الرابط صالح للاستخدام مرة واحدة فقط خلال 72 ساعة.`);
  lines.push(`مع التحية — إدارة النظام في منصة وثّق`);

  const message = lines.join('\n');
  const waWebUrl = digits
    ? `https://wa.me/${digits}?text=${encodeURIComponent(message)}`
    : `https://wa.me/?text=${encodeURIComponent(message)}`;

  return { message, waWebUrl, digits };
}

/**
 * Generates a strong, readable random temporary password (guaranteed uppercase, lowercase, and digit)
 * using Web Crypto API, excluding visually ambiguous characters (0, O, 1, l, I).
 */
export function generateTemporaryPassword(length = 8): string {
  const safeLen = Math.max(8, Math.min(20, length));
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghjkmnpqrstuvwxyz';
  const digits = '23456789';
  const all = `${upper}${lower}${digits}`;

  const chars: string[] = [
    randomCharsFromSet(upper, 1),
    randomCharsFromSet(lower, 1),
    randomCharsFromSet(digits, 1),
    ...randomCharsFromSet(all, safeLen - 3).split(''),
  ];

  // Fisher-Yates shuffle with cryptographic randomness
  const randBytes = new Uint8Array(chars.length);
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.getRandomValues) {
    globalThis.crypto.getRandomValues(randBytes);
  } else {
    for (let i = 0; i < randBytes.length; i++) {
      randBytes[i] = Math.floor(Math.random() * 256);
    }
  }
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randBytes[i] % (i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }
  return chars.join('');
}

/**
 * Validates a new password chosen during the mandatory first-login password change gate.
 */
export function validateNewPassword(
  newPassword: string,
  confirmPassword: string,
  currentOrTempPassword?: string
): { valid: boolean; error?: string } {
  if (!newPassword || newPassword.length < 8) {
    return { valid: false, error: 'يجب أن تتكون كلمة المرور الجديدة من 8 خانات على الأقل.' };
  }
  if (!/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) {
    return {
      valid: false,
      error: 'يجب أن تحتوي كلمة المرور الجديدة على أحرف إنجليزية وأرقام معاً.',
    };
  }
  if (currentOrTempPassword && newPassword === currentOrTempPassword) {
    return {
      valid: false,
      error: 'يجب اختيار كلمة مرور جديدة مختلفة عن كلمة المرور المؤقتة.',
    };
  }
  if (newPassword !== confirmPassword) {
    return { valid: false, error: 'كلمتا المرور غير متطابقتين.' };
  }
  return { valid: true };
}

/**
 * Checks whether a user has authority to create/provision member accounts:
 * strictly System Admin OR an active member explicitly granted `canManageMembers`.
 */
export function canUserManageMembers(
  user: Pick<UserProfile, 'role' | 'canManageMembers' | 'accountStatus'> | null | undefined
): boolean {
  if (!user) return false;
  if (user.accountStatus === 'suspended') return false;
  return user.role === 'admin' || Boolean(user.canManageMembers);
}

/**
 * Builds an Arabic WhatsApp message delivering a newly provisioned member's login email,
 * random temporary password, and direct platform login URL.
 */
export function buildMemberCredentialsWhatsApp(params: {
  memberName: string;
  role: UserRole;
  departmentName: string;
  phone: string;
  email: string;
  tempPassword?: string;
  mustChangePassword?: boolean;
  loginUrl: string;
  organizationName?: string;
}): { message: string; waWebUrl: string; digits: string } {
  const digits = normalizeWhatsAppPhone(params.phone);
  const org = params.organizationName || 'شركة آفاق الأعمال المتقدمة المحدودة';
  const roleLabel = getRoleLabel(params.role);

  const lines = [
    `السلام عليكم أ. ${params.memberName}،`,
    `تم إنشاء حسابك الرسمي في منصة «وثّق» للتوقيع الإلكتروني التابعة لـ ${org}.`,
    `• الإدارة: ${params.departmentName}`,
    `• الصلاحية: ${roleLabel}`,
    ``,
    `بيانات الدخول الخاصة بك:`,
    `• رابط المنصة: ${params.loginUrl}`,
    `• البريد الإلكتروني: ${params.email}`,
  ];

  if (params.tempPassword && params.mustChangePassword !== false) {
    lines.push(`• كلمة المرور المؤقتة: ${params.tempPassword}`);
    lines.push(``);
    lines.push(`تنبيه أمني: عند أول دخول ستظهر لك شاشة إجبارية لتغيير كلمة المرور المؤقتة إلى كلمة مرور خاصة بك، وبعدها يمكنك رفع توقيعك الثابت لاعتماده.`);
  } else {
    lines.push(``);
    lines.push(`يمكنك تسجيل الدخول مباشرة ببريدك الإلكتروني وكلمة المرور الخاصة بك (أو استخدام خيار «نسيت كلمة المرور؟» عند الحاجة).`);
  }

  lines.push(`مع التحية — إدارة النظام في منصة وثّق`);

  const message = lines.join('\n');
  const waWebUrl = digits
    ? `https://wa.me/${digits}?text=${encodeURIComponent(message)}`
    : `https://wa.me/?text=${encodeURIComponent(message)}`;

  return { message, waWebUrl, digits };
}

/**
 * Default transaction visibility scope per role when no explicit per-member override is stored.
 */
export function getDefaultEnvelopeVisibility(role: UserRole): EnvelopeVisibilityScope {
  switch (role) {
    case 'admin':
      return 'all';
    case 'manager':
    case 'supervisor':
      return 'department';
    case 'employee':
    default:
      return 'own';
  }
}

export function getEnvelopeVisibilityLabel(scope: EnvelopeVisibilityScope): string {
  switch (scope) {
    case 'all':
      return 'جميع معاملات المنشأة';
    case 'department':
      return 'معاملات إدارته فقط';
    case 'own':
    default:
      return 'معاملاته فقط (مُنشئ أو موقّع)';
  }
}

/**
 * Resolves effective granular permissions for any UserProfile or DirectoryMember,
 * combining role defaults with Admin-assigned per-member overrides.
 */
export function getEffectiveUserPermissions(
  user:
    | Pick<
        UserProfile,
        | 'role'
        | 'accountStatus'
        | 'envelopeVisibility'
        | 'canCreateEnvelopes'
        | 'canManageTemplates'
        | 'canManageWorkflows'
        | 'canManageMembers'
      >
    | null
    | undefined
): {
  envelopeVisibility: EnvelopeVisibilityScope;
  canCreateEnvelopes: boolean;
  canManageTemplates: boolean;
  canManageWorkflows: boolean;
  canManageMembers: boolean;
  canDeleteAnyEnvelope: boolean;
  canManagePermissions: boolean;
} {
  if (!user || user.accountStatus === 'suspended') {
    return {
      envelopeVisibility: 'own',
      canCreateEnvelopes: false,
      canManageTemplates: false,
      canManageWorkflows: false,
      canManageMembers: false,
      canDeleteAnyEnvelope: false,
      canManagePermissions: false,
    };
  }

  const isAdmin = user.role === 'admin';
  const isLeader = isAdmin || user.role === 'manager' || user.role === 'supervisor';

  return {
    envelopeVisibility: isAdmin
      ? 'all'
      : user.envelopeVisibility || getDefaultEnvelopeVisibility(user.role),
    canCreateEnvelopes: isAdmin ? true : user.canCreateEnvelopes !== false,
    canManageTemplates: isAdmin
      ? true
      : typeof user.canManageTemplates === 'boolean'
      ? user.canManageTemplates
      : isLeader,
    canManageWorkflows: isAdmin
      ? true
      : typeof user.canManageWorkflows === 'boolean'
      ? user.canManageWorkflows
      : isLeader,
    canManageMembers: isAdmin ? true : Boolean(user.canManageMembers),
    canDeleteAnyEnvelope: isAdmin,
    canManagePermissions: isAdmin,
  };
}

/**
 * Normalizes Arabic & Latin display names for resilient fallback matching
 * (trims spaces, unifies Alef/Yeh/Teh Marbuta forms).
 */
export function normalizePersonName(name?: string | null): string {
  if (!name) return '';
  return name
    .trim()
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/\s+/g, ' ');
}

function findDirectoryMemberForSigner(
  signer: Pick<Signer, 'memberId' | 'name'>,
  directory: DirectoryMember[]
): DirectoryMember | undefined {
  if (signer.memberId) {
    const byId = directory.find(
      (m) => m.memberId === signer.memberId || m.uid === signer.memberId
    );
    if (byId) return byId;
  }
  const normName = normalizePersonName(signer.name);
  if (normName.length >= 2) {
    return directory.find((m) => normalizePersonName(m.name) === normName);
  }
  return undefined;
}

/**
 * Computes deduplicated `participantUids` and `departmentIds` arrays stored on every Firestore
 * Envelope so Firestore security rules can enforce strict `own` / `department` / `all` visibility
 * without composite indexes.
 */
export function computeEnvelopeAccessIndex(
  envelope: Pick<Envelope, 'createdByUid' | 'signers'>,
  directory: DirectoryMember[],
  creatorDepartmentId?: string
): { participantUids: string[]; departmentIds: string[] } {
  const uidSet = new Set<string>();
  const deptSet = new Set<string>();

  if (envelope.createdByUid) {
    uidSet.add(envelope.createdByUid);
    const creatorDir = directory.find(
      (m) => m.uid === envelope.createdByUid || m.memberId === envelope.createdByUid
    );
    if (creatorDir?.departmentId) deptSet.add(creatorDir.departmentId);
  }
  if (creatorDepartmentId) {
    deptSet.add(creatorDepartmentId);
  }

  for (const signer of envelope.signers || []) {
    if (signer.memberId) {
      uidSet.add(signer.memberId);
    }
    const dir = findDirectoryMemberForSigner(signer, directory);
    if (dir) {
      if (dir.memberId) uidSet.add(dir.memberId);
      if (dir.uid) uidSet.add(dir.uid);
      if (dir.departmentId) deptSet.add(dir.departmentId);
      if (dir.delegationActive && dir.delegateMemberId) {
        uidSet.add(dir.delegateMemberId);
        const delDir = directory.find(
          (m) => m.memberId === dir.delegateMemberId || m.uid === dir.delegateMemberId
        );
        if (delDir?.uid) uidSet.add(delDir.uid);
      }
    }
    if (signer.signedByDelegateMemberId) {
      uidSet.add(signer.signedByDelegateMemberId);
    }
    if (signer.department) {
      const matchedDeptMember = directory.find((m) => m.departmentName === signer.department);
      if (matchedDeptMember?.departmentId) deptSet.add(matchedDeptMember.departmentId);
    }
  }

  return {
    participantUids: Array.from(uidSet).slice(0, 25),
    departmentIds: Array.from(deptSet).slice(0, 12),
  };
}

/**
 * Checks whether an existing persisted envelope is missing any expected signer/creator UIDs
 * or department IDs in its Firestore access index (e.g., created on an older build or before
 * a member's UID was linked) and returns the merged arrays to backfill.
 */
export function computeMissingEnvelopeAccessIndex(
  envelope: Pick<Envelope, 'createdByUid' | 'signers' | 'participantUids' | 'departmentIds'>,
  directory: DirectoryMember[],
  creatorDepartmentId?: string
): { needsSync: boolean; participantUids: string[]; departmentIds: string[] } {
  const computed = computeEnvelopeAccessIndex(envelope, directory, creatorDepartmentId);
  const existingUids = new Set(envelope.participantUids || []);
  const existingDepts = new Set(envelope.departmentIds || []);

  const missingUid = computed.participantUids.some((uid) => !existingUids.has(uid));
  const missingDept = computed.departmentIds.some((dept) => !existingDepts.has(dept));

  const mergedUids = Array.from(
    new Set([...(envelope.participantUids || []), ...computed.participantUids])
  ).slice(0, 25);
  const mergedDepts = Array.from(
    new Set([...(envelope.departmentIds || []), ...computed.departmentIds])
  ).slice(0, 12);

  return {
    needsSync: missingUid || missingDept,
    participantUids: mergedUids,
    departmentIds: mergedDepts,
  };
}

/**
 * Evaluates whether a given user is permitted to view an envelope based on their
 * effective `envelopeVisibility` scope (`own`, `department`, or `all`).
 */
export function canUserViewEnvelope(
  envelope: Pick<Envelope, 'createdByUid' | 'signers' | 'participantUids' | 'departmentIds'>,
  user: Pick<
    UserProfile,
    'uid' | 'role' | 'departmentId' | 'departmentName' | 'accountStatus' | 'envelopeVisibility'
  > & { name?: string } | null | undefined,
  directory: DirectoryMember[] = []
): boolean {
  if (!user || user.accountStatus === 'suspended') return false;
  const perms = getEffectiveUserPermissions(user);
  if (perms.envelopeVisibility === 'all') return true;

  // Direct creator check
  if (envelope.createdByUid && envelope.createdByUid === user.uid) return true;

  // Direct participantUids index check
  if (envelope.participantUids?.includes(user.uid)) return true;

  // Signer / delegate match
  const userDirEntry = directory.find((m) => m.uid === user.uid || m.memberId === user.uid);
  const myIds = new Set<string>([user.uid]);
  if (userDirEntry?.memberId) myIds.add(userDirEntry.memberId);
  const myNormName = normalizePersonName(user.name || userDirEntry?.name);

  const isSignerOrDelegate = (envelope.signers || []).some((s) => {
    if (s.memberId && myIds.has(s.memberId)) return true;
    if (s.signedByDelegateMemberId && myIds.has(s.signedByDelegateMemberId)) return true;
    const signerDir = findDirectoryMemberForSigner(s, directory);
    if (signerDir) {
      if (signerDir.uid && myIds.has(signerDir.uid)) return true;
      if (signerDir.memberId && myIds.has(signerDir.memberId)) return true;
      if (
        signerDir.delegationActive &&
        signerDir.delegateMemberId &&
        myIds.has(signerDir.delegateMemberId)
      ) {
        return true;
      }
    }
    if (!s.memberId && myNormName.length >= 2 && normalizePersonName(s.name) === myNormName) {
      return true;
    }
    return false;
  });
  if (isSignerOrDelegate) return true;

  // Department visibility check
  if (perms.envelopeVisibility === 'department') {
    if (user.departmentId && envelope.departmentIds?.includes(user.departmentId)) return true;
    if (
      user.departmentName &&
      (envelope.signers || []).some((s) => s.department === user.departmentName)
    ) {
      return true;
    }
    if (envelope.createdByUid) {
      const creatorDir = directory.find(
        (m) => m.uid === envelope.createdByUid || m.memberId === envelope.createdByUid
      );
      if (creatorDir && creatorDir.departmentId === user.departmentId) return true;
    }
  }

  return false;
}

/**
 * Only a full System Admin can permanently delete a directory member, and never their own account.
 */
export function canDeleteMember(
  member: Pick<DirectoryMember, 'memberId' | 'uid'>,
  user: Pick<UserProfile, 'uid' | 'role' | 'accountStatus'> | null | undefined
): boolean {
  if (!user || user.accountStatus === 'suspended' || user.role !== 'admin') return false;
  if (member.memberId === user.uid) return false;
  if (member.uid && member.uid === user.uid) return false;
  return true;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function sanitizeValueDeep(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => sanitizeValueDeep(item));
  }
  if (isPlainRecord(value)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined) {
        out[k] = sanitizeValueDeep(v);
      }
    }
    return out;
  }
  // Preserve primitives and non-plain objects (e.g., Firestore FieldValue/serverTimestamp/Timestamp/Date)
  return value;
}

/**
 * Recursively strips `undefined` values from plain objects and arrays before writing to Firestore,
 * while preserving Firestore sentinel values (`serverTimestamp()`, `Timestamp`, `Date`, etc.).
 */
export function sanitizeFirestorePayload<T extends Record<string, unknown>>(
  obj: T
): Record<string, unknown> {
  return sanitizeValueDeep(obj) as Record<string, unknown>;
}

/**
 * Checks whether a cached/cloud public VerificationRecord is missing or out of date
 * relative to the authoritative VerificationRecord derived from the live envelope.
 */
export function isVerificationRecordStale(
  cloudRec: VerificationRecord | null | undefined,
  expectedRec: VerificationRecord
): boolean {
  if (!cloudRec) return true;
  if (cloudRec.status !== expectedRec.status) return true;
  if ((cloudRec.completedAt || '') !== (expectedRec.completedAt || '')) return true;
  if (cloudRec.title !== expectedRec.title) return true;
  if (cloudRec.signersSummary.length !== expectedRec.signersSummary.length) return true;

  for (let i = 0; i < expectedRec.signersSummary.length; i++) {
    const exp = expectedRec.signersSummary[i];
    const cur = cloudRec.signersSummary[i];
    if (!cur) return true;
    if (
      cur.status !== exp.status ||
      (cur.signedAt || '') !== (exp.signedAt || '') ||
      cur.name !== exp.name ||
      cur.order !== exp.order
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Only System Admins (مدير النظام) are allowed to preview/impersonate other signers' roles in Studio.
 */
export function canUserPreviewAsAnySigner(
  user: Pick<UserProfile, 'role' | 'accountStatus'> | null | undefined
): boolean {
  if (!user || user.accountStatus === 'suspended') return false;
  return user.role === 'admin';
}

/**
 * Determines whether a user can open/use Prepare mode («إعداد المواضع والتسلسل») on an envelope:
 * - System Admin: always allowed.
 * - Envelope creator: allowed only while the envelope is still editable ('draft' or 'returned').
 * - All other users (signers/viewers/employees): read-only/sign mode only.
 */
export function canUserEditEnvelopeLayout(
  envelope: Pick<Envelope, 'status' | 'createdByUid'>,
  user: Pick<UserProfile, 'uid' | 'role' | 'accountStatus'> | null | undefined
): boolean {
  if (!user || user.accountStatus === 'suspended') return false;
  if (user.role === 'admin') return true;
  if (
    envelope.createdByUid &&
    envelope.createdByUid === user.uid &&
    (envelope.status === 'draft' || envelope.status === 'returned')
  ) {
    return true;
  }
  return false;
}

/**
 * Determines whether a user can actively modify signature/field placements, sizes, labels,
 * captions, or signer sequence inside Studio:
 * - Requires active Prepare mode (`mode === 'prepare'`).
 * - Once an envelope is dispatched/approved (`in_progress`, `completed`, `rejected`),
 *   ONLY System Admin (`role === 'admin'`) can modify placements; all other users can only approve/sign.
 * - During `draft` or `returned`, only System Admin or the Request Creator (`منشئ الطلب`) can edit.
 */
export function canUserEditSignaturePlacements(
  envelope: Pick<Envelope, 'status' | 'createdByUid'>,
  user: Pick<UserProfile, 'uid' | 'role' | 'accountStatus'> | null | undefined,
  mode: 'prepare' | 'sign'
): boolean {
  if (mode !== 'prepare') return false;
  return canUserEditEnvelopeLayout(envelope, user);
}

/**
 * Resolves the exact signer/CC role(s) on an envelope that `currentUser` is authorized to act as:
 * 1. Direct identity match via `signer.memberId` / `directory` `uid`/`memberId`.
 * 2. Name fallback (when `signer.memberId` is missing) via normalized Arabic name.
 * 3. Active, in-window out-of-office delegation where `currentUser` is the authorized delegate.
 *
 * Non-admins must be locked strictly to `allowedSigners` and must never assume another employee's role.
 */
export function resolveUserAssignedSigners(
  envelope: Pick<Envelope, 'signers'>,
  currentUser: Pick<UserProfile, 'uid' | 'name' | 'accountStatus'> | null | undefined,
  directory: DirectoryMember[] = [],
  nowIso: string = new Date().toISOString()
): {
  primarySigner: Signer | null;
  allowedSigners: Signer[];
} {
  if (!currentUser || currentUser.accountStatus === 'suspended') {
    return { primarySigner: null, allowedSigners: [] };
  }

  const userDirEntry = directory.find(
    (m) => m.uid === currentUser.uid || m.memberId === currentUser.uid
  );
  const myIds = new Set<string>([currentUser.uid]);
  if (userDirEntry?.memberId) myIds.add(userDirEntry.memberId);
  if (userDirEntry?.uid) myIds.add(userDirEntry.uid);
  const myNormName = normalizePersonName(currentUser.name || userDirEntry?.name);

  const allowedSigners = (envelope.signers || []).filter((signer) => {
    // 1. Direct memberId match
    if (signer.memberId && myIds.has(signer.memberId)) {
      return true;
    }

    // 2. Directory lookup for signer (handles memberId <-> uid mapping)
    const signerDir = findDirectoryMemberForSigner(signer, directory);
    if (signerDir) {
      if (signerDir.uid && myIds.has(signerDir.uid)) return true;
      if (signerDir.memberId && myIds.has(signerDir.memberId)) return true;
    }

    // 3. Name fallback when memberId is not linked on the signer record
    if (
      !signer.memberId &&
      myNormName.length >= 2 &&
      normalizePersonName(signer.name) === myNormName
    ) {
      return true;
    }

    // 4. Active valid delegation where currentUser is the authorized delegate
    const delegation = resolveEffectiveSigner(signer, directory, nowIso);
    if (delegation.isDelegated && delegation.effectiveMember) {
      const eff = delegation.effectiveMember;
      if ((eff.uid && myIds.has(eff.uid)) || (eff.memberId && myIds.has(eff.memberId))) {
        return true;
      }
    }

    return false;
  });

  if (allowedSigners.length === 0) {
    return { primarySigner: null, allowedSigners: [] };
  }

  // Prefer the user's currently active signer turn, then any pending/signed signer role, then CC
  const primarySigner =
    allowedSigners.find((s) => s.role === 'signer' && s.status === 'active') ||
    allowedSigners.find((s) => s.role === 'signer' && s.status !== 'signed') ||
    allowedSigners.find((s) => s.role === 'signer') ||
    allowedSigners[0];

  return { primarySigner, allowedSigners };
}

/**
 * Resolves the real user UID(s) and contact details that should receive in-app and WhatsApp
 * notifications for a given signer (includes active delegate when out-of-office delegation is enabled).
 */
export function resolveSignerRecipientUids(
  signer: Signer,
  directory: DirectoryMember[],
  nowIso: string = new Date().toISOString()
): Array<{ uid: string; name: string; phone?: string; isDelegate: boolean }> {
  const recipients: Array<{ uid: string; name: string; phone?: string; isDelegate: boolean }> = [];
  const seen = new Set<string>();

  const primaryDir = findDirectoryMemberForSigner(signer, directory);
  const primaryUid = primaryDir?.uid || (signer.memberId && !signer.memberId.startsWith('mem-') ? signer.memberId : primaryDir?.memberId || signer.memberId);
  if (primaryUid && !seen.has(primaryUid)) {
    seen.add(primaryUid);
    recipients.push({
      uid: primaryUid,
      name: primaryDir?.name || signer.name,
      phone: primaryDir?.phone || signer.phone,
      isDelegate: false,
    });
  }

  const delegation = resolveEffectiveSigner(signer, directory, nowIso);
  if (delegation.isDelegated && delegation.effectiveMember) {
    const eff = delegation.effectiveMember;
    const delegateUid = eff.uid || eff.memberId;
    if (delegateUid && !seen.has(delegateUid)) {
      seen.add(delegateUid);
      recipients.push({
        uid: delegateUid,
        name: eff.name,
        phone: eff.phone,
        isDelegate: true,
      });
    }
  }

  return recipients;
}

/**
 * Builds a structured Arabic in-app SystemNotification payload for workflow transitions.
 */
export function buildSystemNotificationForTurn(params: {
  orgId: string;
  envelope: Pick<Envelope, 'id' | 'referenceNumber' | 'title' | 'verificationCode'>;
  recipientUid: string;
  recipientName: string;
  kind: SystemNotificationKind;
  actorName: string;
  createdByUid: string;
  signerOrder?: number;
  isInitialDispatch?: boolean;
  reason?: string;
  idSuffix?: string;
  nowIso?: string;
}): SystemNotification {
  const nowIso = params.nowIso || new Date().toISOString();
  const suffix = params.idSuffix || `${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  const id = `notif-${suffix}`.replace(/[^a-zA-Z0-9_-]/g, '');

  let title = '';
  let body = '';

  switch (params.kind) {
    case 'turn_ready':
      title = `معاملة بانتظار توقيعك — ${params.envelope.referenceNumber}`;
      body = params.isInitialDispatch
        ? `توجد لديك معاملة قابلة للتوقيع الآن («${params.envelope.title}») أرسلها ${params.actorName}${
            params.signerOrder ? ` · دورك في التسلسل: الطرف #${params.signerOrder}` : ''
          }.`
        : `توجد لديك معاملة قابلة للتوقيع الآن («${params.envelope.title}») بعد اعتماد ${params.actorName}${
            params.signerOrder ? ` · دورك في التسلسل: الطرف #${params.signerOrder}` : ''
          }.`;
      break;
    case 'envelope_completed':
      title = `اكتمل توقيع المعاملة — ${params.envelope.referenceNumber}`;
      body = `اكتملت جميع التوقيعات على «${params.envelope.title}» وتم توثيقها برمز QR (${params.envelope.verificationCode}).`;
      break;
    case 'envelope_returned':
      title = `أُرجعت معاملة للتعديل — ${params.envelope.referenceNumber}`;
      body = `أرجع ${params.actorName} معاملة «${params.envelope.title}» للتعديل.${
        params.reason?.trim() ? ` السبب: ${params.reason.trim()}` : ''
      }`;
      break;
    case 'envelope_rejected':
      title = `تم رفض المعاملة — ${params.envelope.referenceNumber}`;
      body = `رفض ${params.actorName} معاملة «${params.envelope.title}».${
        params.reason?.trim() ? ` السبب: ${params.reason.trim()}` : ''
      }`;
      break;
  }

  return {
    id: id.slice(0, 120),
    orgId: params.orgId,
    recipientUid: params.recipientUid,
    recipientName: params.recipientName,
    envelopeId: params.envelope.id,
    referenceNumber: params.envelope.referenceNumber,
    envelopeTitle: params.envelope.title,
    title: title.slice(0, 200),
    body: body.slice(0, 600),
    kind: params.kind,
    actorName: params.actorName.slice(0, 120),
    read: false,
    createdByUid: params.createdByUid,
    createdAt: nowIso,
  };
}

/**
 * RFC-4180 CSV parser supporting quoted fields, embedded commas, BOM removal, and CRLF/LF.
 */
function parseCsvRows(csvText: string): string[][] {
  const clean = csvText.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

function makeSafeVariableKey(label: string, usedKeys: Set<string>): string {
  const base = label
    .trim()
    .replace(/[:：؟?()（）/\\-]+/g, ' ')
    .replace(/\s+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 42);
  let candidate = base || 'حقل_نموذج';
  let idx = 2;
  while (usedKeys.has(candidate)) {
    candidate = `${base || 'حقل'}_${idx++}`;
  }
  usedKeys.add(candidate);
  return candidate;
}

function inferSheetFieldInputType(label: string): {
  inputType: TemplateFieldInputType;
  options?: string[];
  required: boolean;
  suffix?: string;
} {
  const norm = label.trim();
  if (/^(الإدارة|الادارة|القسم)$/i.test(norm)) {
    return { inputType: 'department_select', required: true };
  }
  if (/(مبلغ|القيمة|التكلفة|السعر|الرصيد|إجمالي|اجمالي)/i.test(norm)) {
    return { inputType: 'number', required: true, suffix: 'ريال سعودي' };
  }
  if (/(القرار|الاعتماد)/i.test(norm)) {
    return {
      inputType: 'select',
      options: ['موافق', 'موافق بشروط', 'غير موافق'],
      required: true,
    };
  }
  if (/(ملاحظات|توصيات|تفاصيل إضافية|مرفقات)/i.test(norm)) {
    return { inputType: 'textarea', required: false };
  }
  if (/(مبررات|السبب|الوصف|البيان|موضوع)/i.test(norm)) {
    return { inputType: 'textarea', required: true };
  }
  return { inputType: 'text', required: true };
}

/**
 * Converts an exported Google Sheet / Excel `.csv` file into a structured `WordTemplate`
 * with auto-classified editable, fixed (`locked`), required, and optional fields.
 */
export function parseGoogleSheetCsvToTemplate(
  csvText: string,
  fileName = 'نموذج-شيت.csv',
  companyName = 'شركة آفاق الأعمال المتقدمة المحدودة'
): WordTemplate {
  const rawRows = parseCsvRows(csvText);
  const nonEmptyRows = rawRows
    .map((cells) =>
      cells
        .map((c) => c.trim())
        .filter((c) => c.length > 0 && c !== '-' && c !== '—')
    )
    .filter((cells) => cells.length > 0);

  const fallbackTitle = fileName.replace(/\.(csv|xlsx?|tsv)$/i, '').trim() || 'نموذج مستورد من Google Sheets';
  let title = fallbackTitle;
  let startIndex = 0;

  if (nonEmptyRows.length > 0 && nonEmptyRows[0].length === 1 && nonEmptyRows[0][0].length >= 4) {
    title = nonEmptyRows[0][0];
    startIndex = 1;
  }

  const variables: TemplateVariable[] = [];
  const usedKeys = new Set<string>();
  const footerLines: string[] = [];
  const sectionsAccumulator: Array<{ heading: string; lines: string[] }> = [];

  let currentSectionTitle = 'بيانات النموذج';
  let currentOwner: TemplateFieldOwner = 'creator';
  let currentSectionBucket = { heading: currentSectionTitle, lines: [] as string[] };
  let signerStageCounter = 0;

  const flushSection = () => {
    if (currentSectionBucket.lines.length > 0) {
      sectionsAccumulator.push(currentSectionBucket);
    }
  };

  const startNewSection = (heading: string, owner: TemplateFieldOwner) => {
    flushSection();
    currentSectionTitle = heading;
    currentOwner = owner;
    currentSectionBucket = { heading, lines: [] };
  };

  for (let i = startIndex; i < nonEmptyRows.length; i++) {
    const cells = nonEmptyRows[i];
    const first = cells[0].replace(/[:：]+$/, '').trim();
    const rest = cells.slice(1).join(' ').replace(/\s+/g, ' ').trim();

    // Footer distribution notes (e.g., الأصل : الإدارة المالية / صورة : صاحب الطلب)
    if (/^(الأصل|الاصل|صورة|نسخة)(\s|$)/.test(first)) {
      footerLines.push(rest ? `${first}: ${rest}` : first);
      continue;
    }

    // Pure signature / date placeholder rows (handled as canvas signature boxes)
    if (
      cells.every((c) => /^(التوقيع|التاريخ|الختم|توقيع|تاريخ)$/.test(c.replace(/[:：]+$/, '').trim()))
    ) {
      continue;
    }

    // Detect stage / section headers
    const isSectionHeader =
      cells.length === 1 &&
      /(بيانات الجهة|بيانات الطلب|بيانات الموظف|مدير القسم|مدير الإدارة|المدير المالي|الأداء المال|الرئيس التنفيذي|اعتماد|المراجعة المالية)/i.test(
        first
      );

    if (isSectionHeader) {
      let nextOwner: TemplateFieldOwner = currentOwner;
      if (/(بيانات الجهة|بيانات الطلب|بيانات الموظف)/i.test(first)) {
        nextOwner = 'creator';
      } else if (/(مدير القسم|مدير الإدارة)/i.test(first)) {
        signerStageCounter = Math.max(signerStageCounter, 1);
        nextOwner = 'signer_1';
      } else if (/(المدير المالي|الأداء المال|المراجعة المالية)/i.test(first)) {
        signerStageCounter = Math.max(signerStageCounter, 2);
        nextOwner = 'signer_2';
      } else if (/(الرئيس التنفيذي|المدير العام)/i.test(first)) {
        signerStageCounter = Math.max(signerStageCounter, 3);
        nextOwner = 'signer_3';
      } else {
        signerStageCounter = Math.min(3, signerStageCounter + 1);
        nextOwner = (`signer_${signerStageCounter}` as TemplateFieldOwner);
      }
      startNewSection(first, nextOwner);
      continue;
    }

    // Skip if Firestore variable cap reached (25 variables max)
    if (variables.length >= 25) continue;

    // Detect Yes/No question embedded in second cell (e.g. "توصيات | هل البند مدرجة بالموزانة التقديرية نعم لا")
    if (rest && /نعم/.test(rest) && /لا/.test(rest)) {
      const cleanedQuestion = rest
        .replace(/(^|\s)(نعم|لا)(?=\s|$)/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      const qLabel = cleanedQuestion || first;
      const qKey = makeSafeVariableKey(qLabel, usedKeys);
      variables.push({
        key: qKey,
        label: qLabel,
        defaultValue: '',
        inputType: 'yes_no',
        options: ['نعم', 'لا'],
        filledBy: currentOwner,
        required: true,
        locked: false,
      });
      currentSectionBucket.lines.push(`${qLabel}: {{${qKey}}}`);

      if (first && first !== qLabel && variables.length < 25) {
        const noteKey = makeSafeVariableKey(first, usedKeys);
        variables.push({
          key: noteKey,
          label: first,
          defaultValue: '',
          inputType: 'textarea',
          filledBy: currentOwner,
          required: false,
          locked: false,
          placeholder: `أضف ${first} (اختياري)...`,
        });
        currentSectionBucket.lines.push(`${first}: {{${noteKey}}}`);
      }
      continue;
    }

    // Multi-cell row with pre-filled static value (e.g. "نوع الإلتزام | مالى" or "الإسم | سلمان رده المالكي")
    if (rest) {
      const labelWithCtx =
        /^(الإسم|الاسم)$/.test(first) && currentSectionTitle !== 'بيانات النموذج'
          ? `${first} (${currentSectionTitle.split('(')[0].trim()})`
          : first;
      const key = makeSafeVariableKey(labelWithCtx, usedKeys);
      variables.push({
        key,
        label: labelWithCtx,
        defaultValue: rest,
        inputType: 'text',
        filledBy: currentOwner,
        required: false,
        locked: true,
      });
      currentSectionBucket.lines.push(`${first}: {{${key}}}`);
      continue;
    }

    // Single-cell editable form field (e.g. "الإدارة", "المبلغ", "اسم الجهة", "المبررات", "القرار")
    const inferred = inferSheetFieldInputType(first);
    const key = makeSafeVariableKey(first, usedKeys);
    variables.push({
      key,
      label: first,
      defaultValue: '',
      inputType: inferred.inputType,
      ...(inferred.options ? { options: inferred.options } : {}),
      ...(inferred.suffix ? { suffix: inferred.suffix } : {}),
      filledBy: currentOwner,
      required: inferred.required,
      locked: false,
    });
    currentSectionBucket.lines.push(`${first}: {{${key}}}`);
  }

  flushSection();

  const sections =
    sectionsAccumulator.length > 0
      ? sectionsAccumulator.map((sec) => ({
          heading: sec.heading,
          body: sec.lines.join('\n'),
        }))
      : [
          {
            heading: 'محتوى النموذج',
            body:
              variables.length > 0
                ? variables.map((v) => `${v.label}: {{${v.key}}}`).join('\n')
                : title,
          },
        ];

  const isFinancialCommitmentSheet =
    /إلتزام مالي|التزام مالي/i.test(title) ||
    (sectionsAccumulator.some((s) => /بيانات الجهة/i.test(s.heading)) &&
      sectionsAccumulator.some((s) => /المدير المالي|الأداء المال/i.test(s.heading)) &&
      sectionsAccumulator.some((s) => /الرئيس التنفيذي/i.test(s.heading)));

  const originalLine =
    footerLines.find((l) => /^(الأصل|الاصل)/.test(l))?.replace(/^(الأصل|الاصل)\s*:?\s*/, '') ||
    'الإدارة المختصة';
  const copyLine =
    footerLines.find((l) => /^(صورة|نسخة)/.test(l))?.replace(/^(صورة|نسخة)\s*:?\s*/, '') ||
    'صاحب الطلب';

  const finManagerVar = variables.find(
    (v) => v.locked && v.filledBy === 'signer_2' && /الإسم|الاسم/.test(v.label)
  );
  const ceoVar = variables.find(
    (v) => v.locked && v.filledBy === 'signer_3' && /الإسم|الاسم/.test(v.label)
  );

  // If this CSV matches the Financial Commitment sheet structure, map variable keys so the
  // dedicated official 5-section tabular sheet renderer populates every box seamlessly.
  if (isFinancialCommitmentSheet) {
    for (const v of variables) {
      if (v.filledBy === 'creator') v.sectionId = 'entity_info';
      else if (v.filledBy === 'signer_1') v.sectionId = 'dept_manager';
      else if (v.filledBy === 'signer_2') v.sectionId = 'financial_manager';
      else if (v.filledBy === 'signer_3') v.sectionId = 'ceo';
    }
  }

  const tabularConfig: NonNullable<WordTemplate['tabularConfig']> = isFinancialCommitmentSheet
    ? {
        formKind: 'financial_commitment',
        originalCopyLabel: originalLine,
        ccCopyLabel: copyLine,
        defaultSignersMeta: [
          {
            order: 1,
            sectionTitle: 'مدير القسم',
            defaultName: 'مدير القسم المختص',
            roleTitle: 'مدير القسم',
          },
          {
            order: 2,
            sectionTitle: 'المدير المالي (الأداء المالي)',
            defaultName: finManagerVar?.defaultValue || 'سلمان رده المالكي',
            roleTitle: 'المدير المالي (الأداء المالي)',
          },
          {
            order: 3,
            sectionTitle: 'الرئيس التنفيذي',
            defaultName: ceoVar?.defaultValue || 'د. عبدالله بن علي آل دربه',
            roleTitle: 'الرئيس التنفيذي',
          },
        ],
        defaultFieldPlacements: FINANCIAL_COMMITMENT_DEFAULT_PLACEMENTS,
      }
    : {
        formKind: 'sheet_grid',
        originalCopyLabel: originalLine,
        ccCopyLabel: copyLine,
        defaultSignersMeta: [
          { order: 1, sectionTitle: 'المعتمد الأول', defaultName: 'المعتمد الأول', roleTitle: 'مدير القسم' },
          { order: 2, sectionTitle: 'المعتمد الثاني', defaultName: 'المعتمد الثاني', roleTitle: 'المدير المالي' },
          { order: 3, sectionTitle: 'الاعتماد النهائي', defaultName: 'الاعتماد النهائي', roleTitle: 'الرئيس التنفيذي' },
        ],
        defaultFieldPlacements: [
          { signerOrder: 1, type: 'signature', x: 66, y: 76.5, width: 25, height: 6.2, label: 'توقيع الطرف #1' },
          { signerOrder: 1, type: 'date', x: 68, y: 84.5, width: 21, height: 3.8, label: 'التاريخ #1' },
          { signerOrder: 2, type: 'signature', x: 37.5, y: 76.5, width: 25, height: 6.2, label: 'توقيع الطرف #2' },
          { signerOrder: 2, type: 'date', x: 39.5, y: 84.5, width: 21, height: 3.8, label: 'التاريخ #2' },
          { signerOrder: 3, type: 'signature', x: 9, y: 76.5, width: 25, height: 6.2, label: 'توقيع الطرف #3' },
          { signerOrder: 3, type: 'date', x: 11, y: 84.5, width: 21, height: 3.8, label: 'التاريخ #3' },
        ],
      };

  return {
    id: `tpl-sheet-${Date.now()}`,
    title: title.slice(0, 200),
    category: 'نماذج Google Sheets المستوردة',
    description: `نموذج جدولي مستورد من (${fileName}) بهيكل وتصميم الشيت المعتمد مع تصنيف الحقول القابلة للتعديل والثابتة والاختيارية.`,
    refCode: `SHT-${Math.floor(100 + Math.random() * 900)}`,
    companyName,
    updatedAt: new Date().toISOString(),
    sourceType: 'custom',
    layoutType: 'tabular',
    ...(isFinancialCommitmentSheet ? { defaultWorkflowId: 'wf-financial-commitment' } : {}),
    tabularConfig,
    variables,
    sections,
    footerNote:
      footerLines.length > 0
        ? footerLines.join('  |  ')
        : `الأصل: ${originalLine} · صورة: ${copyLine}`,
  };
}

/**
 * Determines whether a sheet/tabular envelope should display the paperless Request Approval
 * experience (hiding the raw sheet layout until all signatures complete).
 */
export function shouldShowPaperlessRequestView(
  envelope: Pick<Envelope, 'status'>,
  mode: 'prepare' | 'sign',
  isTabularTemplate: boolean
): boolean {
  return Boolean(isTabularTemplate && mode === 'sign' && envelope.status !== 'completed');
}

/**
 * Gates PDF downloading: for structured sheet/tabular templates, PDF export unlocks ONLY
 * once ALL required signatures are completed (`status === 'completed'`).
 */
export function canDownloadEnvelopePdf(
  envelope: Pick<Envelope, 'status'>,
  isTabularTemplate: boolean
): { allowed: boolean; reason?: string } {
  if (isTabularTemplate && envelope.status !== 'completed') {
    return {
      allowed: false,
      reason: 'يُفتح زر تحميل ملف PDF الجاهز تلقائياً فور اكتمال جميع التوقيعات المعتمدة.',
    };
  }
  return { allowed: true };
}

/**
 * Builds clean, distinct Arabic download filenames for the clean signed document vs. full report copy.
 */
export function buildPdfExportFilename(
  envelope: Pick<Envelope, 'referenceNumber' | 'title'>,
  variant: 'clean_signed' | 'full_with_report'
): string {
  const safeRef = (envelope.referenceNumber || 'DOC').replace(/[^\w\u0600-\u06FF-]+/g, '-');
  const safeTitle = (envelope.title || 'مستند')
    .trim()
    .slice(0, 28)
    .replace(/[\\/:*?"<>|]+/g, '')
    .replace(/\s+/g, '-');
  if (variant === 'clean_signed') {
    return `${safeRef}-${safeTitle}-المستند-بالتوقيعات.pdf`;
  }
  return `${safeRef}-${safeTitle}-مع-التقرير.pdf`;
}
