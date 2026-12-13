import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import {
  buildFinancialCommitmentPrintHtml,
  buildInitialTemplateVariables,
  buildMemberCredentialsWhatsApp,
  buildMemberInviteWhatsApp,
  buildPdfExportFilename,
  buildShortInviteUrl,
  buildSignatureCaptionText,
  buildSystemNotificationForTurn,
  buildTabularDefaultFields,
  buildTemplatePage,
  buildVerificationRecord,
  buildWhatsAppNotification,
  buildWorkflowSignersAndFields,
  canDeleteEnvelope,
  canDeleteMember,
  canDownloadEnvelopePdf,
  canSignerSignNow,
  canUserEditEnvelopeLayout,
  canUserEditSignaturePlacements,
  canUserManageMembers,
  canUserPreviewAsAnySigner,
  canUserSignWithFixedSignature,
  canUserUseStamp,
  canUserViewEnvelope,
  clampFieldGeometry,
  computeCanvasAutoFitZoom,
  computeEnvelopeAccessIndex,
  computeEnvelopeProgress,
  computeMissingEnvelopeAccessIndex,
  computeSlaStatus,
  escapeHtml,
  extractFinancialCommitmentViewModel,
  extractPhoneLast4,
  extractTemplateVariables,
  FINANCIAL_COMMITMENT_DEFAULT_PLACEMENTS,
  formatArabicDateTime,
  formatGregorianDate,
  generateActivationCode,
  generateInviteToken,
  generateTemporaryPassword,
  getActiveSigner,
  getDefaultEnvelopeVisibility,
  getEffectiveUserPermissions,
  getRoleCapabilities,
  getRoleLabel,
  getSignerFieldCompletion,
  getSignerFormFieldCompletion,
  getTemplateFieldsForRole,
  hashInviteVerificationCode,
  interpolateTemplateText,
  isDevPreviewOrigin,
  isFinancialCommitmentPage,
  isFinancialCommitmentTemplate,
  isInviteValid,
  isTabularEnvelopePage,
  isVerificationRecordStale,
  moveSignerInSequence,
  moveWorkflowStep,
  normalizeChallengeInput,
  normalizeFinancialCommitmentText,
  normalizePersonName,
  normalizePublicBaseUrl,
  normalizeTemplateToOfficialLayout,
  normalizeWhatsAppPhone,
  normalizeWorkflowSteps,
  OFFICIAL_FINANCIAL_COMMITMENT_TITLE,
  OFFICIAL_TARMEEM_LOGO_URL,
  parseGoogleSheetCsvToTemplate,
  reorderSignersById,
  resizeFieldFromHandle,
  resolveEffectiveSigner,
  resolveFinancialCommitmentFieldRect,
  resolveSignerRecipientUids,
  resolveTabularSignerName,
  resolveUserAssignedSigners,
  sanitizeFirestorePayload,
  shouldShowPaperlessRequestView,
  stripTemplatePlaceholder,
  syncFinancialCommitmentFieldsForSigners,
  syncSignerTurnStatuses,
  validateCreatorRequiredFieldsBeforeDispatch,
  validateNewPassword,
  verifyInviteChallenge,
} from './workflow.ts';
import { DEFAULT_FINANCIAL_COMMITMENT_TEMPLATE } from '../data/seedData.ts';
import type { DirectoryMember, Envelope, OfficialStamp, Signer, TemplateVariable } from '../types.ts';

function makeSigner(overrides: Partial<Signer> & { id: string; name: string }): Signer {
  return {
    roleTitle: 'مدير',
    department: 'الإدارة',
    phone: '+966500000000',
    role: 'signer',
    order: 1,
    color: '#0F766E',
    status: 'waiting',
    ...overrides,
  };
}

test('sequential ordering: moving & reordering preserves 1..N for signers and keeps CC at order 0', () => {
  const initial: Signer[] = [
    makeSigner({ id: 's1', name: 'الأول', order: 1 }),
    makeSigner({ id: 's2', name: 'الثاني', order: 2 }),
    makeSigner({ id: 's3', name: 'الثالث', order: 3 }),
    makeSigner({ id: 'cc1', name: 'للاطلاع', role: 'cc', order: 0 }),
  ];

  const movedUp = moveSignerInSequence(initial, 's3', 'up');
  assert.deepEqual(
    movedUp.map((s) => ({ id: s.id, order: s.order })),
    [
      { id: 's1', order: 1 },
      { id: 's3', order: 2 },
      { id: 's2', order: 3 },
      { id: 'cc1', order: 0 },
    ]
  );

  const reordered = reorderSignersById(movedUp, 's2', 's1');
  assert.deepEqual(
    reordered.map((s) => ({ id: s.id, order: s.order })),
    [
      { id: 's2', order: 1 },
      { id: 's1', order: 2 },
      { id: 's3', order: 3 },
      { id: 'cc1', order: 0 },
    ]
  );
});

test('sequential enforcement blocks signer #2 until signer #1 signs, and advances automatically', () => {
  const signers = syncSignerTurnStatuses(
    [
      makeSigner({ id: 's1', name: 'خالد', order: 1 }),
      makeSigner({ id: 's2', name: 'سارة', order: 2 }),
      makeSigner({ id: 'cc1', name: 'نورة', role: 'cc', order: 0 }),
    ],
    true,
    'in_progress'
  );

  assert.equal(signers[0].status, 'active');
  assert.equal(signers[1].status, 'waiting');
  assert.equal(signers[2].status, 'active');

  const check1 = canSignerSignNow({ signers, enforceSequence: true, status: 'in_progress' }, 's1');
  const check2 = canSignerSignNow({ signers, enforceSequence: true, status: 'in_progress' }, 's2');
  const checkCC = canSignerSignNow({ signers, enforceSequence: true, status: 'in_progress' }, 'cc1');

  assert.equal(check1.allowed, true);
  assert.equal(check2.allowed, false);
  assert.equal(check2.blockingSigner?.id, 's1');
  assert.equal(checkCC.allowed, false);

  const afterFirstSigned = syncSignerTurnStatuses(
    signers.map((s) => (s.id === 's1' ? { ...s, status: 'signed' as const } : s)),
    true,
    'in_progress'
  );

  assert.equal(getActiveSigner({ signers: afterFirstSigned, enforceSequence: true })?.id, 's2');
  assert.equal(
    canSignerSignNow({ signers: afterFirstSigned, enforceSequence: true, status: 'in_progress' }, 's2').allowed,
    true
  );
});

test('returned and rejected envelopes block signing', () => {
  const signers = [makeSigner({ id: 's1', name: 'خالد', order: 1, status: 'active' })];
  assert.equal(canSignerSignNow({ signers, enforceSequence: true, status: 'returned' }, 's1').allowed, false);
  assert.equal(canSignerSignNow({ signers, enforceSequence: true, status: 'rejected' }, 's1').allowed, false);
});

test('multi-field completion gate requires ALL assigned fields (signature + stamp + date) before finalizing turn', () => {
  const fields = [
    {
      id: 'f1',
      signerId: 's1',
      type: 'signature' as const,
      page: 1,
      x: 10,
      y: 70,
      width: 24,
      height: 9,
      label: 'توقيع',
      required: true,
      value: 'data:image/png;base64,AAA',
    },
    {
      id: 'f2',
      signerId: 's1',
      type: 'stamp' as const,
      page: 1,
      x: 40,
      y: 70,
      width: 18,
      height: 8,
      label: 'ختم',
      required: false,
      value: undefined,
    },
    {
      id: 'f3',
      signerId: 's1',
      type: 'date' as const,
      page: 1,
      x: 65,
      y: 70,
      width: 15,
      height: 5,
      label: 'التاريخ',
      required: false,
      value: undefined,
    },
  ];

  // After placing ONLY signature, turn MUST NOT be ready to finalize (2 fields remaining!)
  const partial = getSignerFieldCompletion({ fields }, 's1');
  assert.equal(partial.totalFields, 3);
  assert.equal(partial.completedFields, 1);
  assert.equal(partial.allCompleted, false);
  assert.equal(partial.canFinalizeTurn, false);
  assert.equal(partial.remainingFields.length, 2);

  // After placing stamp + date too, all fields are complete and finalize unlocks
  const allFilled = fields.map((f) => ({ ...f, value: f.value || 'filled' }));
  const ready = getSignerFieldCompletion({ fields: allFilled }, 's1');
  assert.equal(ready.completedFields, 3);
  assert.equal(ready.allCompleted, true);
  assert.equal(ready.canFinalizeTurn, true);
});

test('fixed signature approval gate blocks unregistered or pending employees until admin approves', () => {
  assert.equal(
    canUserSignWithFixedSignature({ signatureStatus: 'unregistered' }).ready,
    false
  );
  assert.equal(
    canUserSignWithFixedSignature({ signatureStatus: 'pending_approval' }).ready,
    false
  );
  assert.equal(
    canUserSignWithFixedSignature({
      signatureStatus: 'approved',
      approvedSignatureUrl: 'data:image/png;base64,XYZ',
    }).ready,
    true
  );
});

test('out-of-office delegation resolves active delegate within date window and ignores expired delegation', () => {
  const directory: DirectoryMember[] = [
    {
      memberId: 'm-ceo',
      orgId: 'afaq-corp',
      name: 'فهد الدوسري',
      roleTitle: 'الرئيس التنفيذي',
      departmentId: 'dept-exec',
      departmentName: 'الإدارة العليا',
      role: 'manager',
      signatureStatus: 'approved',
      approvedSignatureUrl: 'data:image/svg+xml,ceo',
      delegationActive: true,
      delegateMemberId: 'm-fin',
      delegateName: 'سارة العتيبي',
      delegationStart: '2026-11-20',
      delegationEnd: '2026-11-30',
      updatedAt: '2026-11-20T00:00:00.000Z',
    },
    {
      memberId: 'm-fin',
      orgId: 'afaq-corp',
      name: 'سارة العتيبي',
      roleTitle: 'المدير المالي',
      departmentId: 'dept-fin',
      departmentName: 'الإدارة المالية',
      role: 'manager',
      signatureStatus: 'approved',
      approvedSignatureUrl: 'data:image/svg+xml,fin',
      updatedAt: '2026-11-20T00:00:00.000Z',
    },
  ];

  const signer = makeSigner({ id: 'sig-3', memberId: 'm-ceo', name: 'فهد الدوسري' });

  const duringVacation = resolveEffectiveSigner(signer, directory, '2026-11-26T10:00:00.000Z');
  assert.equal(duringVacation.isDelegated, true);
  assert.equal(duringVacation.effectiveMember?.memberId, 'm-fin');
  assert.equal(duringVacation.delegationLabel, 'بالتفويض عن فهد الدوسري');

  const afterVacation = resolveEffectiveSigner(signer, directory, '2026-12-05T10:00:00.000Z');
  assert.equal(afterVacation.isDelegated, false);
  assert.equal(afterVacation.effectiveMember?.memberId, 'm-ceo');
});

test('official stamp RBAC allows authorized department/role/admin and blocks unauthorized employees', () => {
  const financeStamp: OfficialStamp = {
    id: 'st-fin',
    orgId: 'afaq-corp',
    name: 'ختم الإدارة المالية المعتمد',
    departmentId: 'dept-fin',
    departmentName: 'الإدارة المالية',
    imageUrl: 'data:image/svg+xml,stamp',
    allowedRoles: ['manager'],
    allowedMemberIds: [],
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
  };

  assert.equal(
    canUserUseStamp(financeStamp, { uid: 'u1', role: 'admin', departmentId: 'dept-it' }),
    true
  );
  assert.equal(
    canUserUseStamp(financeStamp, { uid: 'u2', role: 'manager', departmentId: 'dept-fin' }),
    true
  );
  assert.equal(
    canUserUseStamp(financeStamp, { uid: 'u3', role: 'manager', departmentId: 'dept-hr' }),
    false
  );
  assert.equal(
    canUserUseStamp(financeStamp, { uid: 'u4', role: 'employee', departmentId: 'dept-fin' }),
    false
  );
});

test('envelope deletion guard lets System Admin delete any status while non-admins can only delete their own drafts', () => {
  assert.equal(
    canDeleteEnvelope({ status: 'draft', createdByUid: 'u1' }, { uid: 'u1', role: 'employee' }),
    true
  );
  assert.equal(
    canDeleteEnvelope({ status: 'draft', createdByUid: 'u1' }, { uid: 'u2', role: 'employee' }),
    false
  );
  assert.equal(
    canDeleteEnvelope({ status: 'in_progress', createdByUid: 'u1' }, { uid: 'u1', role: 'employee' }),
    false
  );
  assert.equal(
    canDeleteEnvelope({ status: 'completed', createdByUid: 'u1' }, { uid: 'u1', role: 'manager' }),
    false
  );
  assert.equal(
    canDeleteEnvelope({ status: 'draft', createdByUid: 'u1' }, { uid: 'adm', role: 'admin' }),
    true
  );
  assert.equal(
    canDeleteEnvelope({ status: 'in_progress', createdByUid: 'u1' }, { uid: 'adm', role: 'admin' }),
    true
  );
  assert.equal(
    canDeleteEnvelope({ status: 'completed', createdByUid: 'u1' }, { uid: 'adm', role: 'admin' }),
    true
  );
});

test('SLA status calculation distinguishes on_track, at_risk (<25% remaining), and overdue', () => {
  const createdAt = '2026-11-25T00:00:00.000Z';
  const dueAt = '2026-11-27T00:00:00.000Z'; // 48h window

  const onTrack = computeSlaStatus(
    { status: 'in_progress', slaHours: 48, dueAt, createdAt },
    new Date('2026-11-25T12:00:00.000Z').getTime()
  );
  assert.equal(onTrack.state, 'on_track');

  const atRisk = computeSlaStatus(
    { status: 'in_progress', slaHours: 48, dueAt, createdAt },
    new Date('2026-11-26T16:00:00.000Z').getTime() // 8h left out of 48h = 16.6%
  );
  assert.equal(atRisk.state, 'at_risk');

  const overdue = computeSlaStatus(
    { status: 'in_progress', slaHours: 48, dueAt, createdAt },
    new Date('2026-11-27T05:00:00.000Z').getTime()
  );
  assert.equal(overdue.state, 'overdue');
});

test('field geometry clamping and 8-handle resizing keep coordinates strictly within page bounds', () => {
  const clamped = clampFieldGeometry({ x: -10, y: 98, width: 90, height: 2 });
  assert.equal(clamped.width, 70);
  assert.equal(clamped.height, 3.5);
  assert.equal(clamped.x, 0);
  assert.equal(clamped.y, 96.5);

  const initial = { x: 20, y: 30, width: 20, height: 10 };
  const resizedSE = resizeFieldFromHandle(initial, 'se', 15, 5);
  assert.deepEqual(resizedSE, { x: 20, y: 30, width: 35, height: 15 });

  const resizedNW = resizeFieldFromHandle(initial, 'nw', -5, -4);
  assert.deepEqual(resizedNW, { x: 15, y: 26, width: 25, height: 14 });
});

test('WhatsApp phone normalization and public QR verification record omit PII', () => {
  assert.equal(normalizeWhatsAppPhone('+٩٦٦ ٥٠-١٢٣-٤٥٦٧'), '966501234567');

  const payload = buildWhatsAppNotification({
    recipientName: 'سارة العتيبي',
    phone: '+966 55 222 3344',
    documentTitle: 'أمر شراء رقم 418',
    referenceNumber: 'PO-2026-0418',
    role: 'signer',
    sequenceOrder: 2,
    totalSigners: 3,
    isSlaReminder: true,
  });
  assert.ok(payload.waWebUrl.startsWith('https://wa.me/966552223344?text='));
  assert.ok(payload.message.includes('SLA'));

  const mockEnvelope = {
    id: 'env-1',
    referenceNumber: 'PO-1',
    verificationCode: 'WTHQ-TEST1234',
    title: 'أمر شراء',
    sourceType: 'template',
    fileName: 'a.docx',
    pages: [],
    status: 'completed',
    enforceSequence: true,
    createdBy: 'أحمد',
    createdAt: '2026-11-25T00:00:00.000Z',
    updatedAt: '2026-11-26T00:00:00.000Z',
    signers: [
      makeSigner({
        id: 's1',
        name: 'خالد',
        phone: '+966501112233',
        email: 'secret@company.com',
        status: 'signed',
      }),
    ],
    fields: [],
    notes: [],
    events: [],
  } as Envelope;

  const ver = buildVerificationRecord(mockEnvelope);
  assert.equal(ver.verificationCode, 'WTHQ-TEST1234');
  assert.equal('phone' in ver.signersSummary[0], false);
  assert.equal('email' in ver.signersSummary[0], false);
});

test('Word template interpolation and envelope progress', () => {
  const text = 'المورد {{اسم_المورد}} بقيمة {{ القيمة }}';
  assert.deepEqual(extractTemplateVariables(text), ['اسم_المورد', 'القيمة']);
  assert.equal(
    interpolateTemplateText(text, { اسم_المورد: 'المدار', القيمة: '50,000 ر.س' }),
    'المورد المدار بقيمة 50,000 ر.س'
  );

  const progress = computeEnvelopeProgress({
    signers: [
      makeSigner({ id: '1', name: 'أ', status: 'signed' }),
      makeSigner({ id: '2', name: 'ب', status: 'active' }),
      makeSigner({ id: '3', name: 'ج', role: 'cc', status: 'active' }),
    ],
  });
  assert.deepEqual(progress, { signedCount: 1, totalSigners: 2, ccCount: 1, percent: 50 });
});

test('tabular template role ownership partitions creator, signer_2 (Finance), and signer_3 (CEO) fields', () => {
  const vars = DEFAULT_FINANCIAL_COMMITMENT_TEMPLATE.variables;
  const creatorFields = getTemplateFieldsForRole(vars, 'creator');
  const signer1Fields = getTemplateFieldsForRole(vars, 'signer', 1);
  const signer2Fields = getTemplateFieldsForRole(vars, 'signer', 2);
  const signer3Fields = getTemplateFieldsForRole(vars, 'signer', 3);

  assert.deepEqual(
    creatorFields.map((f) => f.key),
    ['الإدارة', 'نوع_الإلتزام', 'المبلغ', 'اسم_الجهة', 'المبررات']
  );
  assert.equal(signer1Fields.length, 0);
  assert.deepEqual(
    signer2Fields.map((f) => f.key),
    ['مدرج_بالموازنة', 'توصيات_المدير_المالي']
  );
  assert.deepEqual(
    signer3Fields.map((f) => f.key),
    ['قرار_الرئيس_التنفيذي', 'ملاحظات_الرئيس_التنفيذي']
  );

  // Initial variables populate creator defaults while keeping approver-only fields blank
  const initial = buildInitialTemplateVariables(DEFAULT_FINANCIAL_COMMITMENT_TEMPLATE);
  assert.equal(initial['الإدارة'], 'إدارة المشتريات');
  assert.equal(initial['مدرج_بالموازنة'], '');
  assert.equal(initial['قرار_الرئيس_التنفيذي'], '');
});

test('tabular completion gate blocks Signer #2 finalization until required budget Yes/No AND canvas fields are completed', () => {
  const vars = DEFAULT_FINANCIAL_COMMITMENT_TEMPLATE.variables;
  const financeCanvasFields = [
    {
      id: 'f-sig-2',
      signerId: 's2',
      type: 'signature' as const,
      page: 1,
      x: 53,
      y: 62.3,
      width: 31,
      height: 6.3,
      label: 'توقيع المدير المالي',
      required: true,
      value: 'data:image/svg+xml,salman',
    },
    {
      id: 'f-dt-2',
      signerId: 's2',
      type: 'date' as const,
      page: 1,
      x: 11,
      y: 63.1,
      width: 26,
      height: 4.7,
      label: 'تاريخ اعتماد المدير المالي',
      required: true,
      value: '2026/12/01',
    },
  ];

  // Missing required budget Yes/No -> MUST block turn finalization even if signature & date are stamped
  const formOnly = getSignerFormFieldCompletion(vars, {}, 2);
  assert.equal(formOnly.allRequiredFormFieldsCompleted, false);
  assert.equal(formOnly.missingRequiredFormFields.length, 1);
  assert.equal(formOnly.missingRequiredFormFields[0].key, 'مدرج_بالموازنة');

  const blocked = getSignerFieldCompletion(
    { fields: financeCanvasFields, templateVariables: { مدرج_بالموازنة: '' } },
    's2',
    vars,
    2
  );
  assert.equal(blocked.canFinalizeTurn, false);
  assert.equal(blocked.missingFormFields.length, 1);

  // Once Finance chooses "نعم", canFinalizeTurn unlocks
  const unlocked = getSignerFieldCompletion(
    { fields: financeCanvasFields, templateVariables: { مدرج_بالموازنة: 'نعم' } },
    's2',
    vars,
    2
  );
  assert.equal(unlocked.canFinalizeTurn, true);
  assert.equal(unlocked.missingFormFields.length, 0);
});

test('tabular default field placement maps all 6 signature/date cells to signers #1, #2, #3 and syncs live names', () => {
  const signers: Signer[] = [
    makeSigner({ id: 'sig-1', name: 'خالد المنصور', order: 1 }),
    makeSigner({ id: 'sig-2', name: 'سلمان رده المالكي', order: 2 }),
    makeSigner({ id: 'sig-3', name: 'د. عبدالله بن علي آل دربه', order: 3 }),
  ];

  const placements = DEFAULT_FINANCIAL_COMMITMENT_TEMPLATE.tabularConfig!.defaultFieldPlacements;
  const generated = buildTabularDefaultFields(placements, signers, 'test');

  assert.equal(generated.length, 6);
  assert.equal(generated.filter((f) => f.signerId === 'sig-1').length, 2);
  assert.equal(generated.filter((f) => f.signerId === 'sig-2').length, 2);
  assert.equal(generated.filter((f) => f.signerId === 'sig-3').length, 2);

  // Live signer name sync overrides fallback when signer changes
  assert.equal(resolveTabularSignerName(signers, 2, 'افتراضي'), 'سلمان رده المالكي');
  const replacedSigners = signers.map((s) => (s.order === 2 ? { ...s, name: 'سارة العتيبي' } : s));
  assert.equal(resolveTabularSignerName(replacedSigners, 2, 'سلمان رده المالكي'), 'سارة العتيبي');
  assert.equal(resolveTabularSignerName([], 3, 'د. عبدالله بن علي آل دربه'), 'د. عبدالله بن علي آل دربه');
});

test('supervisor role (مشرف) labels, capabilities, and official stamp RBAC work correctly', () => {
  assert.equal(getRoleLabel('supervisor'), 'مشرف');
  assert.equal(getRoleLabel('manager'), 'مدير إدارة');
  assert.equal(getRoleLabel('admin'), 'مدير نظام');
  assert.equal(getRoleLabel('employee'), 'موظف');

  const supCaps = getRoleCapabilities('supervisor');
  assert.equal(supCaps.canTrackDepartment, true);
  assert.equal(supCaps.canManageWorkflows, true);
  assert.equal(supCaps.canSendSlaReminders, true);
  assert.equal(supCaps.canManageMembers, false);
  assert.equal(supCaps.canApproveSignatures, false);

  const empCaps = getRoleCapabilities('employee');
  assert.equal(empCaps.canTrackDepartment, false);
  assert.equal(empCaps.canManageWorkflows, false);

  const deptStamp: OfficialStamp = {
    id: 'st-proc',
    orgId: 'afaq-corp',
    name: 'ختم متابعة المشتريات',
    departmentId: 'dept-proc',
    departmentName: 'إدارة المشتريات',
    imageUrl: 'data:image/svg+xml,stamp',
    allowedRoles: ['manager', 'supervisor'],
    allowedMemberIds: [],
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
  };
  assert.equal(
    canUserUseStamp(deptStamp, { uid: 'u-sup', role: 'supervisor', departmentId: 'dept-proc' }),
    true
  );
  assert.equal(
    canUserUseStamp(deptStamp, { uid: 'u-sup2', role: 'supervisor', departmentId: 'dept-fin' }),
    false
  );
});

test('member invite challenge hashing supports random 4-char codes, phone last-4, Arabic digits, and rejects wrong codes', async () => {
  const token = generateInviteToken();
  assert.match(token, /^[A-Za-z0-9]{10}$/);

  assert.equal(normalizePublicBaseUrl('sign.company.sa/'), 'https://sign.company.sa');
  assert.equal(normalizePublicBaseUrl('https://wathiq.run.app///'), 'https://wathiq.run.app');
  assert.equal(normalizePublicBaseUrl('not-a-domain'), null);
  assert.equal(
    isDevPreviewOrigin('https://ais-dev-bpvorx2verz5ja3f7vdjqb-513301536125.europe-west1.run.app'),
    true
  );
  assert.equal(isDevPreviewOrigin('https://sign.company.sa'), false);
  assert.equal(buildShortInviteUrl('Ab12Cd34Ef', 'https://sign.company.sa/'), 'https://sign.company.sa/?i=Ab12Cd34Ef');

  const code = generateActivationCode(4);
  assert.equal(code.length, 4);
  assert.match(code, /^[A-Z2-9]{4}$/);

  assert.equal(extractPhoneLast4('+966 55 123 4567'), '4567');
  assert.equal(extractPhoneLast4('٠٥٥١٢٣٩٨٧٦'), '9876');
  assert.equal(normalizeChallengeInput(' w7-k٤ '), 'W7K4');

  const demoToken = 'INV-DEMO2026YASR';
  const expectedHash = await hashInviteVerificationCode(demoToken, 'W7K4');
  assert.equal(expectedHash.length, 64);
  const referenceSha256 = createHash('sha256').update(`${demoToken}:W7K4`).digest('hex');
  assert.equal(expectedHash, referenceSha256);

  assert.equal(await verifyInviteChallenge(demoToken, 'w7k4', expectedHash), true);
  assert.equal(await verifyInviteChallenge(demoToken, 'W7K٤', expectedHash), true);
  assert.equal(await verifyInviteChallenge(demoToken, 'XXXX', expectedHash), false);
  assert.equal(await verifyInviteChallenge(demoToken, 'W7K', expectedHash), false);

  const phoneHash = await hashInviteVerificationCode(token, '4567');
  assert.equal(await verifyInviteChallenge(token, '٤٥٦٧', phoneHash), true);
  assert.equal(await verifyInviteChallenge(token, '4568', phoneHash), false);
});

test('invite validity checks enforce pending status and 72h expiration window', () => {
  const now = new Date('2026-12-01T12:00:00.000Z').getTime();
  assert.equal(isInviteValid(null, now).valid, false);
  assert.equal(
    isInviteValid({ status: 'pending', expiresAt: '2026-12-04T12:00:00.000Z' }, now).valid,
    true
  );
  assert.equal(
    isInviteValid({ status: 'pending', expiresAt: '2026-11-30T12:00:00.000Z' }, now).valid,
    false
  );
  assert.equal(
    isInviteValid({ status: 'accepted', expiresAt: '2026-12-04T12:00:00.000Z' }, now).valid,
    false
  );
  assert.equal(
    isInviteValid({ status: 'revoked', expiresAt: '2026-12-04T12:00:00.000Z' }, now).valid,
    false
  );
});

test('WhatsApp member invite payload respects code inclusion toggle and phone_last4 mode', () => {
  const withCode = buildMemberInviteWhatsApp({
    memberName: 'ياسر الغامدي',
    role: 'supervisor',
    departmentName: 'الإدارة المالية',
    phone: '+966 55 888 7766',
    inviteUrl: 'https://wathiq.example/?invite=INV-DEMO2026YASR',
    verificationMode: 'random_code',
    plainVerificationCode: 'W7K4',
    includeCodeInMessage: true,
  });
  assert.equal(withCode.digits, '966558887766');
  assert.ok(withCode.waWebUrl.startsWith('https://wa.me/966558887766?text='));
  assert.ok(withCode.message.includes('مشرف'));
  assert.ok(withCode.message.includes('W7K4'));
  assert.ok(withCode.message.includes('INV-DEMO2026YASR'));

  const withoutCode = buildMemberInviteWhatsApp({
    memberName: 'ياسر الغامدي',
    role: 'employee',
    departmentName: 'الإدارة المالية',
    phone: '+966 55 888 7766',
    inviteUrl: 'https://wathiq.example/?invite=INV-DEMO2026YASR',
    verificationMode: 'random_code',
    plainVerificationCode: 'W7K4',
    includeCodeInMessage: false,
  });
  assert.equal(withoutCode.message.includes('W7K4'), false);

  const phoneLast4 = buildMemberInviteWhatsApp({
    memberName: 'ياسر الغامدي',
    role: 'employee',
    departmentName: 'الإدارة المالية',
    phone: '+966 55 888 7766',
    inviteUrl: 'https://wathiq.example/?invite=INV-DEMO2026YASR',
    verificationMode: 'phone_last4',
    includeCodeInMessage: true,
  });
  assert.ok(phoneLast4.message.includes('آخر 4 أرقام'));
});

test('direct account provisioning: temporary password generator, password policy, delegated member management, and WhatsApp credentials', () => {
  // 1. Temporary password generator produces readable 8+ char passwords containing upper, lower, and digit
  for (let i = 0; i < 15; i += 1) {
    const pwd = generateTemporaryPassword(8);
    assert.equal(pwd.length, 8);
    assert.match(pwd, /[A-Z]/);
    assert.match(pwd, /[a-z]/);
    assert.match(pwd, /\d/);
    assert.equal(/[O0I1l]/.test(pwd), false);
  }

  // 2. Mandatory password change policy validation
  assert.equal(validateNewPassword('abc123', 'abc123').valid, false); // too short
  assert.equal(validateNewPassword('abcdefgh', 'abcdefgh').valid, false); // no digit
  assert.equal(validateNewPassword('12345678', '12345678').valid, false); // no letter
  assert.equal(validateNewPassword('Secure2026', 'Mismatch2026').valid, false); // mismatch
  assert.equal(validateNewPassword('Wt7kP4mN', 'Wt7kP4mN', 'Wt7kP4mN').valid, false); // same as temp password
  assert.equal(validateNewPassword('MyNewPass2026', 'MyNewPass2026', 'Wt7kP4mN').valid, true);

  // 3. Delegated member management RBAC (Admin OR explicitly granted active member only)
  assert.equal(canUserManageMembers(null), false);
  assert.equal(canUserManageMembers({ role: 'admin', accountStatus: 'active' }), true);
  assert.equal(
    canUserManageMembers({ role: 'supervisor', canManageMembers: true, accountStatus: 'active' }),
    true
  );
  assert.equal(
    canUserManageMembers({ role: 'supervisor', canManageMembers: true, accountStatus: 'suspended' }),
    false
  );
  assert.equal(
    canUserManageMembers({ role: 'supervisor', canManageMembers: false, accountStatus: 'active' }),
    false
  );
  assert.equal(
    canUserManageMembers({ role: 'employee', canManageMembers: false, accountStatus: 'active' }),
    false
  );

  // 4. WhatsApp credentials message includes Email, random temp password, login URL, and mandatory change notice
  const credWa = buildMemberCredentialsWhatsApp({
    memberName: 'ياسر الغامدي',
    role: 'employee',
    departmentName: 'الإدارة المالية',
    phone: '+966 55 888 7766',
    email: 'yasser@afaq-corp.sa',
    tempPassword: 'Wt7kP4mN',
    mustChangePassword: true,
    loginUrl: 'https://sign.afaq-corp.sa',
  });
  assert.equal(credWa.digits, '966558887766');
  assert.ok(credWa.waWebUrl.startsWith('https://wa.me/966558887766?text='));
  assert.ok(credWa.message.includes('yasser@afaq-corp.sa'));
  assert.ok(credWa.message.includes('Wt7kP4mN'));
  assert.ok(credWa.message.includes('https://sign.afaq-corp.sa'));
  assert.ok(credWa.message.includes('تغيير كلمة المرور'));
});

test('RBAC permissions defaults, envelope access index, and strict visibility scoping (own / department / all)', () => {
  // 1. Default visibility by role
  assert.equal(getDefaultEnvelopeVisibility('employee'), 'own');
  assert.equal(getDefaultEnvelopeVisibility('supervisor'), 'department');
  assert.equal(getDefaultEnvelopeVisibility('manager'), 'department');
  assert.equal(getDefaultEnvelopeVisibility('admin'), 'all');

  // 2. Effective permissions resolution with explicit overrides & suspended lock
  const empPerms = getEffectiveUserPermissions({ role: 'employee', accountStatus: 'active' });
  assert.equal(empPerms.envelopeVisibility, 'own');
  assert.equal(empPerms.canCreateEnvelopes, true);
  assert.equal(empPerms.canManageTemplates, false);
  assert.equal(empPerms.canManageWorkflows, false);
  assert.equal(empPerms.canManagePermissions, false);

  const customEmpPerms = getEffectiveUserPermissions({
    role: 'employee',
    accountStatus: 'active',
    envelopeVisibility: 'department',
    canCreateEnvelopes: false,
    canManageTemplates: true,
  });
  assert.equal(customEmpPerms.envelopeVisibility, 'department');
  assert.equal(customEmpPerms.canCreateEnvelopes, false);
  assert.equal(customEmpPerms.canManageTemplates, true);

  const suspendedPerms = getEffectiveUserPermissions({ role: 'admin', accountStatus: 'suspended' });
  assert.equal(suspendedPerms.canCreateEnvelopes, false);
  assert.equal(suspendedPerms.canManagePermissions, false);

  // 3. Access index computation includes creator, signers, active delegate, and involved departments
  const mockDirectory: DirectoryMember[] = [
    {
      memberId: 'mem-fin',
      uid: 'uid-fin',
      orgId: 'afaq-corp',
      name: 'المدير المالي',
      roleTitle: 'المدير المالي',
      departmentId: 'dept-fin',
      departmentName: 'الإدارة المالية',
      role: 'manager',
      signatureStatus: 'approved',
      delegationActive: true,
      delegateMemberId: 'mem-del',
      delegateName: 'نائب المدير المالي',
      updatedAt: '2026-12-01T00:00:00.000Z',
    },
    {
      memberId: 'mem-del',
      uid: 'uid-del',
      orgId: 'afaq-corp',
      name: 'نائب المدير المالي',
      roleTitle: 'مشرف مالي',
      departmentId: 'dept-fin',
      departmentName: 'الإدارة المالية',
      role: 'supervisor',
      signatureStatus: 'approved',
      updatedAt: '2026-12-01T00:00:00.000Z',
    },
    {
      memberId: 'mem-hr-emp',
      uid: 'uid-hr-emp',
      orgId: 'afaq-corp',
      name: 'موظف موارد',
      roleTitle: 'أخصائي',
      departmentId: 'dept-hr',
      departmentName: 'الموارد البشرية',
      role: 'employee',
      signatureStatus: 'approved',
      updatedAt: '2026-12-01T00:00:00.000Z',
    },
  ];

  const finEnvelope = {
    createdByUid: 'uid-creator',
    signers: [
      makeSigner({
        id: 's1',
        memberId: 'mem-fin',
        name: 'المدير المالي',
        department: 'الإدارة المالية',
      }),
    ],
  };

  const accessIdx = computeEnvelopeAccessIndex(finEnvelope, mockDirectory, 'dept-proc');
  assert.ok(accessIdx.participantUids.includes('uid-creator'));
  assert.ok(accessIdx.participantUids.includes('uid-fin'));
  assert.ok(accessIdx.participantUids.includes('uid-del'));
  assert.ok(accessIdx.departmentIds.includes('dept-proc'));
  assert.ok(accessIdx.departmentIds.includes('dept-fin'));

  const indexedEnvelope = { ...finEnvelope, ...accessIdx };

  // 4. Visibility checks: unrelated HR employee ('own') CANNOT see Finance/Procurement envelope
  assert.equal(
    canUserViewEnvelope(
      indexedEnvelope,
      {
        uid: 'uid-hr-emp',
        role: 'employee',
        departmentId: 'dept-hr',
        departmentName: 'الموارد البشرية',
        accountStatus: 'active',
        envelopeVisibility: 'own',
      },
      mockDirectory
    ),
    false
  );

  // Active delegate CAN see it even with 'own' visibility
  assert.equal(
    canUserViewEnvelope(
      indexedEnvelope,
      {
        uid: 'uid-del',
        role: 'employee',
        departmentId: 'dept-other',
        departmentName: 'أخرى',
        accountStatus: 'active',
        envelopeVisibility: 'own',
      },
      mockDirectory
    ),
    true
  );

  // Procurement manager ('department') CAN see it, HR manager ('department') CANNOT
  assert.equal(
    canUserViewEnvelope(
      indexedEnvelope,
      {
        uid: 'uid-proc-mgr',
        role: 'manager',
        departmentId: 'dept-proc',
        departmentName: 'إدارة المشتريات',
        accountStatus: 'active',
        envelopeVisibility: 'department',
      },
      mockDirectory
    ),
    true
  );
  assert.equal(
    canUserViewEnvelope(
      indexedEnvelope,
      {
        uid: 'uid-hr-mgr',
        role: 'manager',
        departmentId: 'dept-hr',
        departmentName: 'الموارد البشرية',
        accountStatus: 'active',
        envelopeVisibility: 'department',
      },
      mockDirectory
    ),
    false
  );

  // System Admin ('all') ALWAYS sees all org envelopes
  assert.equal(
    canUserViewEnvelope(
      indexedEnvelope,
      {
        uid: 'uid-admin',
        role: 'admin',
        departmentId: 'dept-ops',
        departmentName: 'العمليات',
        accountStatus: 'active',
      },
      mockDirectory
    ),
    true
  );
});

test('member deletion guard lets System Admin delete any other member while blocking self-deletion and non-admins', () => {
  const adminUser = { uid: 'uid-admin', role: 'admin' as const, accountStatus: 'active' as const };
  const delegatedMgr = { uid: 'uid-mgr', role: 'manager' as const, accountStatus: 'active' as const };
  const employee = { uid: 'uid-emp', role: 'employee' as const, accountStatus: 'active' as const };

  assert.equal(canDeleteMember({ memberId: 'mem-1', uid: 'uid-emp' }, adminUser), true);
  assert.equal(canDeleteMember({ memberId: 'mem-seed-only' }, adminUser), true);
  assert.equal(canDeleteMember({ memberId: 'uid-admin', uid: 'uid-admin' }, adminUser), false);
  assert.equal(canDeleteMember({ memberId: 'mem-x', uid: 'uid-admin' }, adminUser), false);
  assert.equal(canDeleteMember({ memberId: 'mem-1', uid: 'uid-emp' }, delegatedMgr), false);
  assert.equal(canDeleteMember({ memberId: 'mem-1', uid: 'uid-mgr' }, employee), false);
  assert.equal(canDeleteMember({ memberId: 'mem-1' }, null), false);
});

test('all sequential signers (Omar, Abdulrahman, Ali) are indexed and can view the transaction while waiting for their turn, including name fallback and backfill detection', () => {
  const dir: DirectoryMember[] = [
    {
      memberId: 'uid-omar',
      uid: 'uid-omar',
      orgId: 'afaq-corp',
      name: 'عمر',
      roleTitle: 'موظف',
      departmentId: 'dept-ops',
      departmentName: 'العمليات',
      role: 'employee',
      signatureStatus: 'approved',
      updatedAt: '2026-12-06T00:00:00.000Z',
    },
    {
      memberId: 'uid-abdulrahman',
      uid: 'uid-abdulrahman',
      orgId: 'afaq-corp',
      name: 'عبدالرحمن',
      roleTitle: 'مشرف',
      departmentId: 'dept-hr',
      departmentName: 'الموارد البشرية',
      role: 'supervisor',
      signatureStatus: 'approved',
      updatedAt: '2026-12-06T00:00:00.000Z',
    },
    {
      memberId: 'uid-ali',
      uid: 'uid-ali',
      orgId: 'afaq-corp',
      name: 'علي',
      roleTitle: 'مدير',
      departmentId: 'dept-fin',
      departmentName: 'المالية',
      role: 'employee',
      signatureStatus: 'approved',
      updatedAt: '2026-12-06T00:00:00.000Z',
    },
  ];

  // Test Arabic name normalization
  assert.equal(normalizePersonName('أحمد  السالم'), normalizePersonName('احمد السالم'));
  assert.equal(normalizePersonName('نورة'), normalizePersonName('نوره'));

  // Simulate DOC-2026-6438 created by Admin with 3 signers (one matched via name fallback without memberId)
  const docEnv = {
    createdByUid: 'uid-admin',
    signers: [
      makeSigner({ id: 's-1', memberId: 'uid-omar', name: 'عمر', order: 1, status: 'active' }),
      makeSigner({ id: 's-2', memberId: 'uid-abdulrahman', name: 'عبدالرحمن', order: 2, status: 'waiting' }),
      makeSigner({ id: 's-3', memberId: undefined, name: 'علي', order: 3, status: 'waiting' }),
    ],
    participantUids: ['uid-admin'], // Simulate legacy/incomplete Firestore doc missing signers
    departmentIds: [],
  };

  // Backfill detector catches all 3 missing signers immediately
  const missing = computeMissingEnvelopeAccessIndex(docEnv, dir);
  assert.equal(missing.needsSync, true);
  assert.ok(missing.participantUids.includes('uid-admin'));
  assert.ok(missing.participantUids.includes('uid-omar'));
  assert.ok(missing.participantUids.includes('uid-abdulrahman'));
  assert.ok(missing.participantUids.includes('uid-ali'));

  // After syncing, needsSync becomes false (zero redundant Firestore writes)
  const syncedEnv = {
    ...docEnv,
    participantUids: missing.participantUids,
    departmentIds: missing.departmentIds,
  };
  assert.equal(computeMissingEnvelopeAccessIndex(syncedEnv, dir).needsSync, false);

  // All 3 signers (even #2 and #3 who are waiting for their turn) can view the transaction with 'own' visibility
  for (const uid of ['uid-omar', 'uid-abdulrahman', 'uid-ali']) {
    assert.equal(
      canUserViewEnvelope(
        syncedEnv,
        {
          uid,
          role: 'employee',
          departmentId: 'dept-unrelated',
          departmentName: 'أخرى',
          accountStatus: 'active',
          envelopeVisibility: 'own',
        },
        dir
      ),
      true
    );
  }

  // An unrelated employee still CANNOT see the transaction
  assert.equal(
    canUserViewEnvelope(
      syncedEnv,
      {
        uid: 'uid-stranger',
        role: 'employee',
        departmentId: 'dept-unrelated',
        departmentName: 'أخرى',
        accountStatus: 'active',
        envelopeVisibility: 'own',
      },
      dir
    ),
    false
  );
});

test('sanitizeFirestorePayload recursively strips nested undefined in fields/signers while preserving sentinels', () => {
  class MockServerTimestamp {
    readonly _methodName = 'serverTimestamp';
  }
  const sentinel = new MockServerTimestamp();
  const rawPayload = {
    id: 'env-6453',
    returnReason: undefined,
    updatedAt: sentinel,
    fields: [
      {
        id: 'fld-1',
        value: 'data:image/png;base64,AAA',
        signedAt: '2026-12-08T05:13:28.000Z',
        appliedByName: 'علي زين',
        onBehalfOfName: undefined,
        stampName: undefined,
      },
    ],
    signers: [
      {
        id: 'sig-1',
        name: 'علي زين',
        status: 'signed',
        signatureDataUrl: undefined,
      },
    ],
  };

  const clean = sanitizeFirestorePayload(rawPayload);
  assert.equal('returnReason' in clean, false);
  assert.equal(clean.updatedAt, sentinel);

  const cleanFields = clean.fields as Array<Record<string, unknown>>;
  assert.equal(cleanFields.length, 1);
  assert.equal('onBehalfOfName' in cleanFields[0], false);
  assert.equal('stampName' in cleanFields[0], false);
  assert.equal(cleanFields[0].appliedByName, 'علي زين');

  const cleanSigners = clean.signers as Array<Record<string, unknown>>;
  assert.equal('signatureDataUrl' in cleanSigners[0], false);
  assert.equal(cleanSigners[0].status, 'signed');
});

test('completed VerificationRecord matches Firestore schema and stale QR records are detected', () => {
  const completedEnv = {
    id: 'env-6453',
    orgId: 'afaq-corp',
    referenceNumber: 'DOC-2026-6453',
    verificationCode: 'WTHQ-N87YKKNN',
    title: 'توقيع',
    sourceType: 'image',
    fileName: 'توقيع.jpeg',
    pages: [],
    status: 'completed',
    enforceSequence: true,
    createdBy: 'saleh noor',
    createdAt: '2026-12-08T05:12:20.000Z',
    updatedAt: '2026-12-08T05:13:31.000Z',
    signers: [
      makeSigner({
        id: 'sig-1',
        name: 'علي زين',
        roleTitle: 'مدير الاداره',
        department: 'الموارد البشرية',
        order: 1,
        status: 'signed',
        signedAt: '2026-12-08T05:13:31.000Z',
      }),
    ],
    fields: [],
    notes: [],
    events: [
      {
        id: 'ev-complete',
        type: 'completed',
        actorName: 'منصة وثّق',
        timestamp: '2026-12-08T05:13:31.000Z',
        details: 'اكتملت جميع التوقيعات',
        channel: 'platform',
      },
    ],
  } as Envelope;

  const expected = buildVerificationRecord(completedEnv);
  const allowedKeys = new Set([
    'verificationCode',
    'referenceNumber',
    'title',
    'status',
    'organizationName',
    'signersSummary',
    'completedAt',
    'updatedAt',
  ]);
  for (const key of Object.keys(expected)) {
    assert.ok(allowedKeys.has(key), `Unexpected key in VerificationRecord: ${key}`);
  }
  assert.equal(expected.status, 'completed');
  assert.equal(expected.completedAt, '2026-12-08T05:13:31.000Z');
  assert.equal(expected.signersSummary[0].status, 'signed');
  assert.equal(expected.signersSummary[0].signedAt, '2026-12-08T05:13:31.000Z');

  // Stale cloud record stuck at in_progress / active must be detected
  const staleCloud = {
    ...expected,
    status: 'in_progress' as const,
    completedAt: undefined,
    signersSummary: [
      {
        ...expected.signersSummary[0],
        status: 'active' as const,
        signedAt: undefined,
      },
    ],
  };
  assert.equal(isVerificationRecordStale(staleCloud, expected), true);
  assert.equal(isVerificationRecordStale(null, expected), true);
  assert.equal(isVerificationRecordStale(expected, expected), false);
});

test('Gregorian DD/MM/YYYY date formatting and customizable signature captions', () => {
  const sampleDate = new Date(2026, 11, 8, 8, 13, 28); // Dec 8, 2026 08:13:28 local
  const iso = sampleDate.toISOString();

  assert.equal(formatGregorianDate(sampleDate), '08/12/2026');
  const fullFormatted = formatArabicDateTime(iso);
  assert.equal(fullFormatted, '08/12/2026 · 08:13:28');
  assert.equal(/ديسمبر|يناير|فبراير/.test(fullFormatted), false);

  // Hidden caption returns null
  assert.equal(
    buildSignatureCaptionText({
      settings: { enabled: false, showName: true, showDate: true, showTime: true },
      signerName: 'علي زين',
      signedAt: iso,
    }),
    null
  );

  // Custom: Name + Role + Gregorian Date only (no time)
  assert.equal(
    buildSignatureCaptionText({
      settings: {
        enabled: true,
        showName: true,
        showRoleTitle: true,
        showDate: true,
        showTime: false,
      },
      signerName: 'علي زين',
      roleTitle: 'مدير الإدارة',
      signedAt: iso,
    }),
    'علي زين · مدير الإدارة · 08/12/2026'
  );

  // Custom: Date only
  assert.equal(
    buildSignatureCaptionText({
      settings: { enabled: true, showName: false, showDate: true, showTime: false },
      signerName: 'علي زين',
      signedAt: iso,
    }),
    '08/12/2026'
  );
});

test('workflow step editing: reordering, normalization, custom placement, and caption inheritance', () => {
  const initialSteps = normalizeWorkflowSteps([
    {
      order: 1,
      memberId: 'm-1',
      name: 'عمر',
      roleTitle: 'مدير',
      departmentName: 'المشتريات',
      role: 'signer',
      defaultPage: 2,
      defaultX: 68,
      defaultY: 74,
      captionSettings: {
        enabled: true,
        showName: true,
        showRoleTitle: false,
        showDate: true,
        showTime: false,
      },
    },
    {
      order: 2,
      memberId: 'm-2',
      name: 'علي زين',
      roleTitle: 'مدير الإدارة',
      departmentName: 'الموارد البشرية',
      role: 'signer',
      includeStamp: true,
      includeDate: true,
      defaultPage: 1,
      defaultX: 12,
      defaultY: 80,
      captionSettings: {
        enabled: false,
        showName: false,
        showDate: false,
        showTime: false,
      },
    },
    {
      order: 0,
      memberId: 'm-3',
      name: 'سارة',
      roleTitle: 'منسق',
      departmentName: 'العمليات',
      role: 'cc',
      includeStamp: true,
    },
  ]);

  assert.equal(initialSteps[2].order, 0);
  assert.equal(initialSteps[2].includeStamp, false);

  // Move step index 1 (علي زين) up to index 0
  const reordered = moveWorkflowStep(initialSteps, 1, 'up');
  assert.equal(reordered[0].memberId, 'm-2');
  assert.equal(reordered[0].order, 1);
  assert.equal(reordered[1].memberId, 'm-1');
  assert.equal(reordered[1].order, 2);

  // Applying edited workflow builds signers & fields with exact custom positions and captionSettings
  const built = buildWorkflowSignersAndFields(
    { enforceSequence: true, steps: reordered },
    [],
    { idPrefix: 'test' }
  );
  assert.equal(built.signers.length, 3);
  assert.equal(built.signers[0].name, 'علي زين');
  assert.equal(built.signers[0].order, 1);

  const aliSig = built.fields.find((f) => f.signerId === built.signers[0].id && f.type === 'signature');
  assert.ok(aliSig);
  assert.equal(aliSig.x, 12);
  assert.equal(aliSig.y, 80);
  assert.equal(aliSig.captionSettings?.enabled, false);

  const omarSig = built.fields.find((f) => f.signerId === built.signers[1].id && f.type === 'signature');
  assert.ok(omarSig);
  assert.equal(omarSig.page, 2);
  assert.equal(omarSig.x, 68);
  assert.equal(omarSig.y, 74);
  assert.equal(omarSig.captionSettings?.showTime, false);
});

test('role-preview switcher is restricted strictly to System Admin, and Prepare mode respects Admin/draft creator rules', () => {
  const admin = { uid: 'uid-admin', role: 'admin' as const, accountStatus: 'active' as const };
  const suspendedAdmin = {
    uid: 'uid-admin-s',
    role: 'admin' as const,
    accountStatus: 'suspended' as const,
  };
  const employeeOmar = {
    uid: 'uid-omar',
    role: 'employee' as const,
    accountStatus: 'active' as const,
  };
  const supervisor = {
    uid: 'uid-sup',
    role: 'supervisor' as const,
    accountStatus: 'active' as const,
  };
  const manager = { uid: 'uid-mgr', role: 'manager' as const, accountStatus: 'active' as const };

  // Role-preview («المعاينة بدور:») — Admin only
  assert.equal(canUserPreviewAsAnySigner(admin), true);
  assert.equal(canUserPreviewAsAnySigner(suspendedAdmin), false);
  assert.equal(canUserPreviewAsAnySigner(employeeOmar), false);
  assert.equal(canUserPreviewAsAnySigner(supervisor), false);
  assert.equal(canUserPreviewAsAnySigner(manager), false);
  assert.equal(canUserPreviewAsAnySigner(null), false);

  // Prepare / layout editing («إعداد المواضع والتسلسل»)
  assert.equal(
    canUserEditEnvelopeLayout({ status: 'in_progress', createdByUid: 'uid-omar' }, admin),
    true
  );
  assert.equal(
    canUserEditEnvelopeLayout({ status: 'completed', createdByUid: 'uid-omar' }, admin),
    true
  );
  assert.equal(
    canUserEditEnvelopeLayout({ status: 'draft', createdByUid: 'uid-omar' }, employeeOmar),
    true
  );
  assert.equal(
    canUserEditEnvelopeLayout({ status: 'returned', createdByUid: 'uid-omar' }, employeeOmar),
    true
  );
  assert.equal(
    canUserEditEnvelopeLayout({ status: 'in_progress', createdByUid: 'uid-omar' }, employeeOmar),
    false
  );
  assert.equal(
    canUserEditEnvelopeLayout({ status: 'completed', createdByUid: 'uid-omar' }, employeeOmar),
    false
  );
  assert.equal(
    canUserEditEnvelopeLayout({ status: 'draft', createdByUid: 'uid-admin' }, employeeOmar),
    false
  );
  assert.equal(
    canUserEditEnvelopeLayout({ status: 'in_progress', createdByUid: 'uid-admin' }, manager),
    false
  );

  // Active placement editing («الموضع والحجم» / drag / resize / add signer):
  // 1. Dispatched / approved envelopes ('in_progress' | 'completed' | 'rejected') — ONLY System Admin in prepare mode
  assert.equal(
    canUserEditSignaturePlacements({ status: 'in_progress', createdByUid: 'uid-omar' }, admin, 'prepare'),
    true
  );
  assert.equal(
    canUserEditSignaturePlacements({ status: 'completed', createdByUid: 'uid-omar' }, admin, 'prepare'),
    true
  );
  assert.equal(
    canUserEditSignaturePlacements({ status: 'in_progress', createdByUid: 'uid-omar' }, admin, 'sign'),
    false
  );
  // Request creator CANNOT edit placements after envelope is dispatched/approved
  assert.equal(
    canUserEditSignaturePlacements({ status: 'in_progress', createdByUid: 'uid-omar' }, employeeOmar, 'prepare'),
    false
  );
  assert.equal(
    canUserEditSignaturePlacements({ status: 'completed', createdByUid: 'uid-omar' }, employeeOmar, 'prepare'),
    false
  );
  assert.equal(
    canUserEditSignaturePlacements({ status: 'rejected', createdByUid: 'uid-omar' }, employeeOmar, 'prepare'),
    false
  );
  // 2. Draft / returned envelopes — ONLY System Admin or Request Creator in prepare mode
  assert.equal(
    canUserEditSignaturePlacements({ status: 'draft', createdByUid: 'uid-omar' }, employeeOmar, 'prepare'),
    true
  );
  assert.equal(
    canUserEditSignaturePlacements({ status: 'returned', createdByUid: 'uid-omar' }, employeeOmar, 'prepare'),
    true
  );
  assert.equal(
    canUserEditSignaturePlacements({ status: 'draft', createdByUid: 'uid-omar' }, employeeOmar, 'sign'),
    false
  );
  // Non-creator signers / supervisors / managers NEVER edit placements even in draft
  assert.equal(
    canUserEditSignaturePlacements({ status: 'draft', createdByUid: 'uid-admin' }, employeeOmar, 'prepare'),
    false
  );
  assert.equal(
    canUserEditSignaturePlacements({ status: 'in_progress', createdByUid: 'uid-admin' }, supervisor, 'prepare'),
    false
  );
  assert.equal(
    canUserEditSignaturePlacements({ status: 'in_progress', createdByUid: 'uid-admin' }, manager, 'sign'),
    false
  );
});

test('resolveUserAssignedSigners locks non-admins (e.g., Omar) strictly to their own or delegated roles', () => {
  const dir: DirectoryMember[] = [
    {
      memberId: 'mem-omar',
      uid: 'uid-omar',
      orgId: 'afaq-corp',
      name: 'عمر',
      roleTitle: 'موظف',
      departmentId: 'dept-ops',
      departmentName: 'العمليات',
      role: 'employee',
      signatureStatus: 'approved',
      updatedAt: '2026-12-06T00:00:00.000Z',
    },
    {
      memberId: 'mem-abdulrahman',
      uid: 'uid-abdulrahman',
      orgId: 'afaq-corp',
      name: 'عبدالرحمن',
      roleTitle: 'مشرف',
      departmentId: 'dept-hr',
      departmentName: 'الموارد البشرية',
      role: 'supervisor',
      signatureStatus: 'approved',
      delegationActive: true,
      delegateMemberId: 'mem-omar',
      delegationStart: '2026-12-01',
      delegationEnd: '2026-12-10',
      updatedAt: '2026-12-06T00:00:00.000Z',
    },
    {
      memberId: 'mem-ali',
      uid: 'uid-ali',
      orgId: 'afaq-corp',
      name: 'علي',
      roleTitle: 'مدير',
      departmentId: 'dept-fin',
      departmentName: 'المالية',
      role: 'employee',
      signatureStatus: 'approved',
      updatedAt: '2026-12-06T00:00:00.000Z',
    },
  ];

  const env = {
    signers: [
      makeSigner({ id: 's-1', memberId: 'mem-omar', name: 'عمر', order: 1, status: 'signed' }),
      makeSigner({
        id: 's-2',
        memberId: 'mem-abdulrahman',
        name: 'عبدالرحمن',
        order: 2,
        status: 'active',
      }),
      makeSigner({ id: 's-3', memberId: undefined, name: 'علي', order: 3, status: 'waiting' }),
    ],
  };

  // Within delegation window (2026-12-08): Omar gets his own role AND Abdulrahman's active delegated role (never Ali)
  const omarWithDelegation = resolveUserAssignedSigners(
    env,
    { uid: 'uid-omar', name: 'عمر', accountStatus: 'active' },
    dir,
    '2026-12-08T10:00:00.000Z'
  );
  assert.deepEqual(
    omarWithDelegation.allowedSigners.map((s) => s.id),
    ['s-1', 's-2']
  );
  // Active delegated turn is preferred as primarySigner over already-signed own role
  assert.equal(omarWithDelegation.primarySigner?.id, 's-2');

  // After delegation expires (2026-12-15): Omar is locked strictly to his own role ONLY
  const omarNoDelegation = resolveUserAssignedSigners(
    env,
    { uid: 'uid-omar', name: 'عمر', accountStatus: 'active' },
    dir,
    '2026-12-15T10:00:00.000Z'
  );
  assert.deepEqual(
    omarNoDelegation.allowedSigners.map((s) => s.id),
    ['s-1']
  );
  assert.equal(omarNoDelegation.primarySigner?.id, 's-1');

  // Name fallback when memberId is missing: Ali is locked strictly to s-3
  const aliAssigned = resolveUserAssignedSigners(
    env,
    { uid: 'uid-ali', name: 'علي', accountStatus: 'active' },
    dir,
    '2026-12-08T10:00:00.000Z'
  );
  assert.deepEqual(
    aliAssigned.allowedSigners.map((s) => s.id),
    ['s-3']
  );
  assert.equal(aliAssigned.primarySigner?.id, 's-3');

  // Unrelated department manager monitoring the envelope gets NO acting signer (read-only follow-up)
  const viewerAssigned = resolveUserAssignedSigners(
    env,
    { uid: 'uid-viewer', name: 'خالد', accountStatus: 'active' },
    dir,
    '2026-12-08T10:00:00.000Z'
  );
  assert.equal(viewerAssigned.allowedSigners.length, 0);
  assert.equal(viewerAssigned.primarySigner, null);
});

test('resolveSignerRecipientUids and buildSystemNotificationForTurn deliver automatic turn handoff notifications including active delegates', () => {
  const dir: DirectoryMember[] = [
    {
      memberId: 'mem-abd',
      uid: 'uid-abd',
      orgId: 'afaq-corp',
      name: 'عبدالرحمن',
      roleTitle: 'مشرف',
      departmentId: 'dept-ops',
      departmentName: 'العمليات',
      role: 'supervisor',
      signatureStatus: 'approved',
      phone: '+966501112233',
      delegationActive: true,
      delegateMemberId: 'mem-ali',
      delegateName: 'علي',
      delegationStart: '2026-12-01',
      delegationEnd: '2026-12-10',
      updatedAt: '2026-12-08T00:00:00.000Z',
    },
    {
      memberId: 'mem-ali',
      uid: 'uid-ali',
      orgId: 'afaq-corp',
      name: 'علي',
      roleTitle: 'مدير',
      departmentId: 'dept-fin',
      departmentName: 'المالية',
      role: 'manager',
      signatureStatus: 'approved',
      phone: '+966559998877',
      updatedAt: '2026-12-08T00:00:00.000Z',
    },
  ];

  const nextSigner = makeSigner({
    id: 'sig-2',
    memberId: 'mem-abd',
    name: 'عبدالرحمن',
    order: 2,
    status: 'active',
  });

  // During active delegation: both signer and active delegate receive UIDs
  const duringDelegation = resolveSignerRecipientUids(nextSigner, dir, '2026-12-08T09:00:00.000Z');
  assert.deepEqual(
    duringDelegation.map((r) => ({ uid: r.uid, isDelegate: r.isDelegate })),
    [
      { uid: 'uid-abd', isDelegate: false },
      { uid: 'uid-ali', isDelegate: true },
    ]
  );

  // After delegation expires: only primary signer receives notification
  const afterDelegation = resolveSignerRecipientUids(nextSigner, dir, '2026-12-15T09:00:00.000Z');
  assert.deepEqual(
    afterDelegation.map((r) => r.uid),
    ['uid-abd']
  );

  const envStub = {
    id: 'env-7001',
    referenceNumber: 'DOC-2026-7001',
    title: 'طلب موافقة على التزام مالي',
    verificationCode: 'WTHQ-7001TEST',
  };

  const turnNotif = buildSystemNotificationForTurn({
    orgId: 'afaq-corp',
    envelope: envStub,
    recipientUid: 'uid-abd',
    recipientName: 'عبدالرحمن',
    kind: 'turn_ready',
    actorName: 'عمر',
    createdByUid: 'uid-omar',
    signerOrder: 2,
    isInitialDispatch: false,
    idSuffix: 'test-1',
    nowIso: '2026-12-08T10:00:00.000Z',
  });

  assert.equal(turnNotif.id, 'notif-test-1');
  assert.equal(turnNotif.read, false);
  assert.equal(turnNotif.recipientUid, 'uid-abd');
  assert.ok(turnNotif.title.includes('DOC-2026-7001'));
  assert.ok(turnNotif.body.includes('توجد لديك معاملة قابلة للتوقيع الآن'));
  assert.ok(turnNotif.body.includes('عمر'));
  assert.ok(turnNotif.body.includes('#2'));

  const completedNotif = buildSystemNotificationForTurn({
    orgId: 'afaq-corp',
    envelope: envStub,
    recipientUid: 'uid-creator',
    recipientName: 'منشئ الطلب',
    kind: 'envelope_completed',
    actorName: 'علي',
    createdByUid: 'uid-ali',
    idSuffix: 'test-2',
  });
  assert.equal(completedNotif.kind, 'envelope_completed');
  assert.ok(completedNotif.body.includes('WTHQ-7001TEST'));
});

test('parseGoogleSheetCsvToTemplate adapts the attached financial commitment Google Sheet CSV into editable, fixed (locked), and optional fields', () => {
  const attachedCsv = [
    ',,,,,,,,,,,,,,,,,,,,',
    'نموذج طلب الموافقة على إلتزام مالي,,,,,,,,,,,,,,,,,,,,',
    'بيانات الجهة ,,,,,,,,,,,,,,,,,,,,',
    'الإدارة,,,,,,,,,,,,,,,,,,,,',
    'نوع الإلتزام,,,مالى ,,,,,,,,,,,, ,,,,,',
    'المبلغ,,,,,,,,,,,,,,,,,,,,',
    'اسم الجهة,,,,,,,,,,,,,,,,,,,,',
    'المبررات,,,,,,,,,,,,,,,,,,,,',
    'مدير القسم,,,,,,,,,,,,,,,,,,,,',
    'التوقيع,,,,,,,التاريخ,,,,,,,,,,,,,',
    'المدير المالي ( الأداء المالى ) ,,,,,,,,,,,,,,,,,,,,-',
    'توصيات,,, هل البند مدرجة بالموزانة التقديرية       نعم                        لا          ,,,,,,,,,,,,,,,,,',
    'الإسم,,,سلمان رده المالكي,,,,,,,,,,,,,,,,,',
    'التوقيع,,,,,,,التاريخ,,,,,,,,,,,,,',
    ' الرئيس التنفيذي ,,,,,,,,,,,,,,,,,,,,',
    'القرار,,,,,,,,,,,,,,,,,,,,',
    'الإسم,,,د. عبدالله بن علي آل دربه,,,,,,,,,,,,,,,,,',
    'التوقيع,,,,,,,التاريخ,,,,,,,,,,,,,',
    'الأصل :       ,,الإدارة المالية,,,,,,,,,,,,,,,,,,',
    'صورة :       ,,صاحب الطلب,,,,,,,,,,,,,,,,,,',
  ].join('\r\n');

  const tpl = parseGoogleSheetCsvToTemplate(attachedCsv, 'إلتزام مالي.csv');
  assert.equal(tpl.title, 'نموذج طلب الموافقة على إلتزام مالي');
  assert.equal(tpl.sourceType, 'custom');
  assert.ok(tpl.variables.length >= 8 && tpl.variables.length <= 25);

  // Editable creator fields
  const deptField = tpl.variables.find((v) => v.label === 'الإدارة');
  assert.equal(deptField?.inputType, 'department_select');
  assert.equal(deptField?.locked, false);
  assert.equal(deptField?.required, true);

  const amountField = tpl.variables.find((v) => v.label === 'المبلغ');
  assert.equal(amountField?.inputType, 'number');
  assert.equal(amountField?.locked, false);
  assert.equal(amountField?.required, true);

  // Fixed pre-filled fields (locked = true)
  const typeField = tpl.variables.find((v) => v.label === 'نوع الإلتزام');
  assert.equal(typeField?.locked, true);
  assert.equal(typeField?.defaultValue, 'مالى');

  const finMgrName = tpl.variables.find((v) => v.defaultValue === 'سلمان رده المالكي');
  assert.equal(finMgrName?.locked, true);
  assert.equal(finMgrName?.filledBy, 'signer_2');

  const ceoName = tpl.variables.find((v) => v.defaultValue === 'د. عبدالله بن علي آل دربه');
  assert.equal(ceoName?.locked, true);
  assert.equal(ceoName?.filledBy, 'signer_3');

  // Yes/No budget choice + optional recommendations textarea
  const budgetYesNo = tpl.variables.find((v) => v.inputType === 'yes_no');
  assert.ok(budgetYesNo);
  assert.deepEqual(budgetYesNo?.options, ['نعم', 'لا']);
  assert.equal(budgetYesNo?.filledBy, 'signer_2');
  assert.equal(budgetYesNo?.required, true);

  const recOptional = tpl.variables.find((v) => v.label === 'توصيات');
  assert.equal(recOptional?.inputType, 'textarea');
  assert.equal(recOptional?.required, false);
  assert.equal(recOptional?.locked, false);

  // CEO decision select field
  const decisionField = tpl.variables.find((v) => v.label === 'القرار');
  assert.equal(decisionField?.inputType, 'select');
  assert.equal(decisionField?.filledBy, 'signer_3');

  // Distribution footer captured
  assert.ok(tpl.footerNote?.includes('الإدارة المالية'));
  assert.ok(tpl.footerNote?.includes('صاحب الطلب'));
});

test('locked and optional template fields preserve fixed values and never block signer turn completion', () => {
  const vars: TemplateVariable[] = [
    {
      key: 'fixed_type',
      label: 'نوع الالتزام',
      defaultValue: 'مالي',
      inputType: 'text',
      filledBy: 'signer_2',
      required: true, // even if required was true, locked skips missing validation
      locked: true,
    },
    {
      key: 'optional_note',
      label: 'ملاحظات إضافية',
      defaultValue: '',
      inputType: 'textarea',
      filledBy: 'signer_2',
      required: false,
      locked: false,
    },
    {
      key: 'budget_check',
      label: 'مدرج بالميزانية',
      defaultValue: '',
      inputType: 'yes_no',
      options: ['نعم', 'لا'],
      filledBy: 'signer_2',
      required: true,
      locked: false,
    },
  ];

  // Missing only the required editable field (`budget_check`), NOT the locked or optional fields
  const checkBefore = getSignerFormFieldCompletion(vars, {}, 2);
  assert.equal(checkBefore.totalRequiredFormFields, 1);
  assert.equal(checkBefore.missingRequiredFormFields.length, 1);
  assert.equal(checkBefore.missingRequiredFormFields[0].key, 'budget_check');

  // Once budget_check is filled, completion passes even with optional_note left empty
  const checkAfter = getSignerFormFieldCompletion(vars, { budget_check: 'نعم' }, 2);
  assert.equal(checkAfter.allRequiredFormFieldsCompleted, true);

  // buildInitialTemplateVariables & buildTemplatePage always preserve locked defaultValue
  const tpl = {
    ...DEFAULT_FINANCIAL_COMMITMENT_TEMPLATE,
    variables: vars,
    sections: [{ heading: 'اختبار', body: 'النوع: {{fixed_type}} | الميزانية: {{budget_check}}' }],
  };
  const initVals = buildInitialTemplateVariables(tpl);
  assert.equal(initVals.fixed_type, 'مالي');

  const rendered = buildTemplatePage(tpl, { fixed_type: 'محاولة تغيير', budget_check: 'نعم' });
  assert.ok(rendered.templateSnapshot.paragraphs[0].body.includes('مالي'));
  assert.equal(rendered.templateSnapshot.paragraphs[0].body.includes('محاولة تغيير'), false);
});

test('Google Sheet CSV templates emit tabular layoutType (financial_commitment and sheet_grid) with structured tabularConfig', () => {
  const finCsv = [
    'نموذج طلب الموافقة على إلتزام مالي,,,',
    'الإدارة,,,',
    'نوع الإلتزام,مالى,,',
    'المبلغ,,,',
    'اسم الجهة,,,',
    'المبررات,,,',
    'المدير المالي,,,',
    'الإسم,سلمان رده المالكي,,',
    'الرئيس التنفيذي,,,',
    'الإسم,د. عبدالله بن علي آل دربه,,',
    'الأصل :,الإدارة المالية,,',
    'صورة :,صاحب الطلب,,',
  ].join('\n');

  const finTpl = parseGoogleSheetCsvToTemplate(finCsv, 'التزام.csv');
  assert.equal(finTpl.layoutType, 'tabular');
  assert.equal(finTpl.tabularConfig?.formKind, 'financial_commitment');
  assert.equal(finTpl.tabularConfig?.defaultSignersMeta[1]?.defaultName, 'سلمان رده المالكي');
  assert.equal(finTpl.tabularConfig?.defaultSignersMeta[2]?.defaultName, 'د. عبدالله بن علي آل دربه');
  assert.equal(finTpl.tabularConfig?.originalCopyLabel, 'الإدارة المالية');
  assert.equal(finTpl.tabularConfig?.ccCopyLabel, 'صاحب الطلب');
  assert.equal(finTpl.tabularConfig?.defaultFieldPlacements.length, 6);

  const customCsv = [
    'نموذج طلب عهدة مشروع,,,',
    'بيانات المشروع,,,',
    'اسم المشروع,,,',
    'رمز المشروع,PRJ-2026,,',
    'المبلغ المطلوب,,,',
    'اعتماد مدير الإدارة,,,',
    'التوقيع,,التاريخ,',
  ].join('\n');

  const customTpl = parseGoogleSheetCsvToTemplate(customCsv, 'عهدة.csv');
  assert.equal(customTpl.layoutType, 'tabular');
  assert.equal(customTpl.tabularConfig?.formKind, 'sheet_grid');
  assert.ok((customTpl.tabularConfig?.defaultFieldPlacements.length ?? 0) >= 2);
});

test('paperless request view, completion-gated PDF download, and dual PDF filenames behave strictly as specified', () => {
  const pendingSheetEnv = {
    status: 'in_progress' as const,
    referenceNumber: 'DOC-2026-9901',
    title: 'طلب إلتزام مالي',
    templateLayoutType: 'tabular' as const,
  };
  const completedSheetEnv = {
    ...pendingSheetEnv,
    status: 'completed' as const,
  };
  const regularDocEnv = {
    status: 'in_progress' as const,
    referenceNumber: 'DOC-2026-9902',
    title: 'عقد خدمات',
  };

  // Paperless view shows during review/signing of incomplete tabular sheet ONLY
  assert.equal(shouldShowPaperlessRequestView(pendingSheetEnv, 'sign', true), true);
  assert.equal(shouldShowPaperlessRequestView(pendingSheetEnv, 'prepare', true), false);
  assert.equal(shouldShowPaperlessRequestView(completedSheetEnv, 'sign', true), false);
  assert.equal(shouldShowPaperlessRequestView(regularDocEnv, 'sign', false), false);

  // PDF download is locked for tabular sheets until status === 'completed'
  const lockedGate = canDownloadEnvelopePdf(pendingSheetEnv, true);
  assert.equal(lockedGate.allowed, false);
  assert.ok(lockedGate.reason && lockedGate.reason.includes('اكتمال'));

  const unlockedGate = canDownloadEnvelopePdf(completedSheetEnv, true);
  assert.equal(unlockedGate.allowed, true);

  const regularGate = canDownloadEnvelopePdf(regularDocEnv, false);
  assert.equal(regularGate.allowed, true);

  // Dual PDF export filenames are distinct and carry the reference number
  const cleanName = buildPdfExportFilename(completedSheetEnv, 'clean_signed');
  const fullName = buildPdfExportFilename(completedSheetEnv, 'full_with_report');
  assert.ok(cleanName.startsWith('DOC-2026-9901-'));
  assert.ok(fullName.startsWith('DOC-2026-9901-'));
  assert.ok(cleanName.endsWith('.pdf'));
  assert.ok(fullName.endsWith('.pdf'));
  assert.notEqual(cleanName, fullName);
});

test('Tarmeem Financial Commitment 4-column placements and legacy coordinate remapping align accurately', () => {
  assert.equal(FINANCIAL_COMMITMENT_DEFAULT_PLACEMENTS.length, 6);

  // Legacy saved signer #2 signature (x=53, y=62.3) transparently remaps to new 4-column box (x=52.2, y=57.1)
  const remappedSig = resolveFinancialCommitmentFieldRect(
    { x: 53, y: 62.3, width: 31, height: 6.3, type: 'signature' },
    true
  );
  assert.equal(remappedSig.x, 52.2);
  assert.equal(remappedSig.y, 57.1);
  assert.equal(remappedSig.width, 21.3);
  assert.equal(remappedSig.height, 3.9);

  // Legacy saved signer #3 date (x=11, y=82.6) remaps to new leftmost date cell (x=7.6, y=76.0)
  const remappedDate = resolveFinancialCommitmentFieldRect(
    { x: 11, y: 82.6, width: 26, height: 4.7, type: 'date' },
    true
  );
  assert.equal(remappedDate.x, 7.6);
  assert.equal(remappedDate.y, 76.0);

  // Custom manually positioned field by Admin is NEVER overwritten
  const customField = resolveFinancialCommitmentFieldRect(
    { x: 25, y: 50, width: 20, height: 5, type: 'signature' },
    true
  );
  assert.deepEqual(customField, { x: 25, y: 50, width: 20, height: 5 });

  // Newly generated tabular signature fields default captions to disabled (name & date live in dedicated cells)
  const signers: Signer[] = [
    makeSigner({ id: 's1', name: 'عمر', order: 1 }),
    makeSigner({ id: 's2', name: 'سلمان رده المالكي', order: 2 }),
    makeSigner({ id: 's3', name: 'د. عبدالله بن علي آل دربه', order: 3 }),
  ];
  const generated = buildTabularDefaultFields(FINANCIAL_COMMITMENT_DEFAULT_PLACEMENTS, signers, 'tarmeem');
  const sigFields = generated.filter((f) => f.type === 'signature');
  assert.equal(sigFields.length, 3);
  assert.ok(sigFields.every((f) => f.captionSettings?.enabled === false));
});

test('legacy SHT-326 template and DOC-2026-6810 page auto-upgrade to official Tarmeem tabular layout', () => {
  const legacySht326 = {
    id: 'tpl-legacy-sht-326',
    title: 'نموذج طلب الموافقة على إلتزام مالي',
    category: 'نماذج Google Sheets المستوردة',
    description: 'قالب مستورد سابقاً قبل محرك الجداول',
    refCode: 'SHT-326',
    companyName: 'شركة آفاق الأعمال المتقدمة المحدودة',
    updatedAt: '2026-01-01T00:00:00Z',
    sourceType: 'custom' as const,
    variables: [
      { key: 'الإدارة', label: 'الإدارة', defaultValue: '', filledBy: 'creator' as const, required: true, locked: false },
      { key: 'نوع_الإلتزام', label: 'نوع الإلتزام', defaultValue: 'مالي', filledBy: 'creator' as const, required: false, locked: true },
      { key: 'المبلغ', label: 'المبلغ', defaultValue: '', filledBy: 'creator' as const, required: true, locked: false },
      { key: 'اسم_الجهة', label: 'اسم الجهة', defaultValue: '', filledBy: 'creator' as const, required: true, locked: false },
      { key: 'المبررات', label: 'المبررات', defaultValue: '', filledBy: 'creator' as const, required: true, locked: false },
      { key: 'الإسم_2', label: 'الإسم', defaultValue: 'سلمان رده المالكي', filledBy: 'signer_2' as const, required: false, locked: true },
      { key: 'الإسم_3', label: 'الإسم', defaultValue: 'د. عبدالله بن علي آل دربه', filledBy: 'signer_3' as const, required: false, locked: true },
    ],
    sections: [
      { heading: 'بيانات الجهة', body: 'الإدارة: {{الإدارة}}' },
      { heading: 'المدير المالي ( الأداء المالى )', body: 'الإسم: {{الإسم_2}}' },
      { heading: 'الرئيس التنفيذي', body: 'الإسم: {{الإسم_3}}' },
    ],
    footerNote: 'الأصل: الإدارة المالية  |  صورة: صاحب الطلب',
  };

  assert.equal(isFinancialCommitmentTemplate(legacySht326), true);

  const upgraded = normalizeTemplateToOfficialLayout(legacySht326);
  assert.equal(upgraded.layoutType, 'tabular');
  assert.equal(upgraded.companyName, 'ترميم للتنمية');
  assert.equal(upgraded.tabularConfig?.formKind, 'financial_commitment');
  assert.equal(upgraded.tabularConfig?.originalCopyLabel, 'الإدارة المالية');
  assert.equal(upgraded.tabularConfig?.ccCopyLabel, 'صاحب الطلب');
  assert.equal(upgraded.tabularConfig?.defaultFieldPlacements.length, 6);

  // buildTemplatePage also transparently upgrades legacy template snapshots
  const builtPage = buildTemplatePage(legacySht326, { الإدارة: 'المشاريع' });
  assert.equal(builtPage.templateSnapshot.layoutType, 'tabular');
  assert.equal(builtPage.templateSnapshot.tabularConfig?.formKind, 'financial_commitment');

  // Legacy DOC-2026-6810 page saved WITHOUT layoutType or tabularConfig is still detected
  const legacyDoc6810Page = {
    pageNumber: 1,
    width: 794,
    height: 1123,
    templateSnapshot: {
      title: 'نموذج طلب الموافقة على إلتزام مالي',
      refCode: 'SHT-326',
      companyName: 'شركة آفاق الأعمال المتقدمة المحدودة',
      dateLabel: '09/12/2026',
      paragraphs: [
        { heading: 'بيانات الجهة', body: 'الإدارة: {{الإدارة}}' },
        { heading: 'المدير المالي ( الأداء المالى )', body: 'الإسم: سلمان رده المالكي' },
        { heading: 'الرئيس التنفيذي', body: 'الإسم: د. عبدالله بن علي آل دربه' },
      ],
      footerNote: 'الأصل: الإدارة المالية | صورة: صاحب الطلب',
    },
  };

  assert.equal(isFinancialCommitmentPage(legacyDoc6810Page, 'نموذج طلب الموافقة على إلتزام مالي'), true);
  assert.equal(isTabularEnvelopePage(legacyDoc6810Page, null, 'نموذج طلب الموافقة على إلتزام مالي'), true);
});

test('DOC-2026-6810 generic bottom signature boxes for 2 signers snap into Tarmeem table rows 1 & 2', () => {
  const twoSigners: Signer[] = [
    makeSigner({ id: 'sig-ali', name: 'علي زين', order: 1 }),
    makeSigner({ id: 'sig-omar', name: 'عمر جنيدي', order: 2 }),
  ];

  // Legacy App.tsx generic bottom boxes (x=62, y=74 and x=14, y=74, w=24, h=9)
  const aliRect = resolveFinancialCommitmentFieldRect(
    { signerId: 'sig-ali', type: 'signature', x: 62, y: 74, width: 24, height: 9 },
    true,
    twoSigners
  );
  assert.equal(aliRect.x, 52.2);
  assert.equal(aliRect.y, 39.8);
  assert.equal(aliRect.width, 21.3);
  assert.equal(aliRect.height, 3.9);

  const omarRect = resolveFinancialCommitmentFieldRect(
    { signerId: 'sig-omar', type: 'signature', x: 14, y: 74, width: 24, height: 9 },
    true,
    twoSigners
  );
  assert.equal(omarRect.x, 52.2);
  assert.equal(omarRect.y, 57.1);
  assert.equal(omarRect.width, 21.3);
  assert.equal(omarRect.height, 3.9);

  // Intentional custom admin move (e.g. x=30, y=50, w=20, h=4.5) is preserved untouched
  const customRect = resolveFinancialCommitmentFieldRect(
    { signerId: 'sig-ali', type: 'signature', x: 30, y: 50, width: 20, height: 4.5 },
    true,
    twoSigners
  );
  assert.deepEqual(customRect, { x: 30, y: 50, width: 20, height: 4.5 });
});

test('syncFinancialCommitmentFieldsForSigners keeps 2-signer and reordered signature+date boxes aligned in table rows', () => {
  const twoSigners: Signer[] = [
    makeSigner({ id: 'sig-ali', name: 'علي زين', order: 1 }),
    makeSigner({ id: 'sig-omar', name: 'عمر جنيدي', order: 2 }),
  ];

  const synced = syncFinancialCommitmentFieldsForSigners(twoSigners, [], 'sync-test');
  assert.equal(synced.length, 4);

  const aliSig = synced.find((f) => f.signerId === 'sig-ali' && f.type === 'signature');
  const aliDate = synced.find((f) => f.signerId === 'sig-ali' && f.type === 'date');
  const omarSig = synced.find((f) => f.signerId === 'sig-omar' && f.type === 'signature');
  const omarDate = synced.find((f) => f.signerId === 'sig-omar' && f.type === 'date');

  assert.equal(aliSig?.y, 39.8);
  assert.equal(aliDate?.y, 40.0);
  assert.equal(omarSig?.y, 57.1);
  assert.equal(omarDate?.y, 57.3);

  // Swap order: Omar becomes #1, Ali becomes #2 -> their table rows swap automatically
  const swappedSigners: Signer[] = [
    makeSigner({ id: 'sig-omar', name: 'عمر جنيدي', order: 1 }),
    makeSigner({ id: 'sig-ali', name: 'علي زين', order: 2 }),
  ];
  const afterSwap = syncFinancialCommitmentFieldsForSigners(swappedSigners, synced, 'sync-test-2');
  assert.equal(afterSwap.find((f) => f.signerId === 'sig-omar' && f.type === 'signature')?.y, 39.8);
  assert.equal(afterSwap.find((f) => f.signerId === 'sig-ali' && f.type === 'signature')?.y, 57.1);
});

test('validateCreatorRequiredFieldsBeforeDispatch blocks empty/placeholder core fields and stripTemplatePlaceholder yields blank white', () => {
  const vars = DEFAULT_FINANCIAL_COMMITMENT_TEMPLATE.variables;

  // Unfilled or raw {{...}} placeholder values must block dispatch
  const badCheck = validateCreatorRequiredFieldsBeforeDispatch(vars, {
    الإدارة: '{{الإدارة}}',
    المبلغ: '',
    اسم_الجهة: '   ',
    المبررات: '{{المبررات}}',
  });
  assert.equal(badCheck.valid, false);
  assert.ok(badCheck.missingFields.length >= 4);

  // Filling core creator fields passes even when optional / later-stage fields are blank
  const goodCheck = validateCreatorRequiredFieldsBeforeDispatch(vars, {
    الإدارة: 'إدارة المشاريع',
    المبلغ: '15000',
    اسم_الجهة: 'مؤسسة البناء الحديث',
    المبررات: 'ترميم مبنى مستفيدين وفق خطة الربع الأول',
  });
  assert.equal(goodCheck.valid, true);
  assert.equal(goodCheck.missingFields.length, 0);

  // stripTemplatePlaceholder removes raw {{...}} and lone dashes
  assert.equal(stripTemplatePlaceholder('{{الإدارة}}'), '');
  assert.equal(stripTemplatePlaceholder('—'), '');
  assert.equal(stripTemplatePlaceholder('  إدارة المشاريع  '), 'إدارة المشاريع');
});

test('normalizeFinancialCommitmentText fixes legacy Arabic spelling while keeping normal prose intact', () => {
  assert.equal(
    normalizeFinancialCommitmentText('نموذج طلب الموافقة على إلتزام مالى'),
    OFFICIAL_FINANCIAL_COMMITMENT_TITLE
  );
  assert.equal(normalizeFinancialCommitmentText('نوع الإلتزام'), 'نوع الالتزام');
  assert.equal(normalizeFinancialCommitmentText('مالى'), 'مالي');
  assert.equal(
    normalizeFinancialCommitmentText('المدير المالي ( الأداء المالى )'),
    'المدير المالي ( الأداء المالي )'
  );
  assert.equal(
    normalizeFinancialCommitmentText('هل البند مدرجة بالموزانة التقديرية'),
    'هل البند مدرج بالموازنة التقديرية'
  );
  assert.equal(normalizeFinancialCommitmentText('الإسم'), 'الاسم');
  assert.equal(normalizeFinancialCommitmentText('إدارة المشاريع'), 'إدارة المشاريع');
});

test('computeCanvasAutoFitZoom scales A4 canvas smoothly for mobile, tablet, and desktop widths', () => {
  // Mobile 390px viewport with 32px horizontal padding -> ~0.45 zoom
  const mobileZoom = computeCanvasAutoFitZoom(390, 794, 32);
  assert.ok(mobileZoom >= 0.44 && mobileZoom <= 0.46, `Expected ~0.45, got ${mobileZoom}`);

  // Desktop 1200px viewport -> capped at 1.0 (never enlarges past 100%)
  assert.equal(computeCanvasAutoFitZoom(1200, 794, 32), 1);

  // Zero or invalid width returns safe fallback 0.68
  assert.equal(computeCanvasAutoFitZoom(0, 794, 32), 0.68);
  assert.equal(computeCanvasAutoFitZoom(-100, 794, 32), 0.68);

  // Extremely narrow container clamps to minZoom (0.32)
  assert.equal(computeCanvasAutoFitZoom(200, 794, 32), 0.32);
});

test('extractFinancialCommitmentViewModel supports populated legacy data, signer resolution, and blank mode', () => {
  const signers: Signer[] = [
    makeSigner({ id: 's1', name: 'خالد المنصور', order: 1, status: 'signed' }),
    makeSigner({ id: 's2', name: 'سلمان رده المالكي', order: 2, status: 'signed' }),
    makeSigner({ id: 's3', name: 'د. عبدالله بن علي آل دربه', order: 3, status: 'waiting' }),
  ];

  const vm = extractFinancialCommitmentViewModel({
    referenceNumber: 'DOC-2026-6810',
    page: {
      templateSnapshot: {
        title: 'نموذج طلب الموافقة على إلتزام مالى',
        refCode: 'SHT-326',
        companyName: 'ترميم للتنمية',
        dateLabel: '09/12/2026',
        paragraphs: [],
        footerNote: '',
      },
    },
    templateVariables: {
      الإدارة: 'إدارة المشاريع',
      نوع_الإلتزام: 'مالى',
      المبلغ: '45,000',
      اسم_الجهة: 'مؤسسة البناء الحديث',
      المبررات: 'تأهيل منزل مستفيد وفق خطة الربع الأول',
      مدرج_بالموازنة: 'نعم',
      توصيات_المدير_المالي: 'البند متوفر ضمن الموازنة المعتمدة',
      قرار_الرئيس_التنفيذي: 'موافق',
    },
    signers,
    fields: [
      {
        id: 'f1',
        signerId: 's1',
        type: 'signature',
        page: 1,
        x: 52.2,
        y: 39.8,
        width: 21.3,
        height: 3.9,
        label: 'توقيع مدير القسم',
        required: true,
        value: 'data:image/png;base64,SIG1',
      },
      {
        id: 'f2',
        signerId: 's1',
        type: 'date',
        page: 1,
        x: 7.6,
        y: 40.0,
        width: 21.3,
        height: 3.4,
        label: 'التاريخ',
        required: true,
        value: '09/12/2026',
      },
    ],
  });

  assert.equal(vm.refNumber, 'DOC-2026-6810');
  assert.equal(vm.title, OFFICIAL_FINANCIAL_COMMITMENT_TITLE);
  assert.equal(vm.commitmentType, 'مالي');
  assert.equal(vm.department, 'إدارة المشاريع');
  assert.equal(vm.amountDisplay, '45,000 ريال سعودي');
  assert.equal(vm.inBudget, 'نعم');
  assert.equal(vm.deptManagerName, 'خالد المنصور');
  assert.equal(vm.slots[1].signerName, 'خالد المنصور');
  assert.equal(vm.slots[1].signatureImageUrl, 'data:image/png;base64,SIG1');
  assert.equal(vm.slots[1].signedDate, '09/12/2026');
  assert.equal(vm.financeManagerName, 'سلمان رده المالكي');
  assert.equal(vm.ceoName, 'د. عبدالله بن علي آل دربه');

  // Blank mode omits reference number, dynamic values, budget checkmarks, and signatures
  const blankVm = extractFinancialCommitmentViewModel({
    referenceNumber: 'DOC-2026-6810',
    templateVariables: {
      الإدارة: 'إدارة المشاريع',
      المبلغ: '45,000',
      مدرج_بالموازنة: 'نعم',
    },
    signers,
    blank: true,
  });

  assert.equal(blankVm.refNumber, '');
  assert.equal(blankVm.department, '');
  assert.equal(blankVm.commitmentType, 'مالي');
  assert.equal(blankVm.amountDisplay, '');
  assert.equal(blankVm.inBudget, '');
  assert.equal(blankVm.deptManagerName, '');
  assert.equal(blankVm.slots[1].signatureImageUrl, undefined);
  assert.equal(blankVm.financeManagerName, 'سلمان رده المالكي');
  assert.equal(blankVm.ceoName, 'د. عبدالله بن علي آل دربه');
});

test('buildFinancialCommitmentPrintHtml escapes untrusted text, keeps pure white Excel colors, and embeds ref & signatures', () => {
  assert.equal(escapeHtml('<script>alert("x")</script>'), '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');

  const populatedVm = extractFinancialCommitmentViewModel({
    referenceNumber: 'DOC-2026-7744',
    templateVariables: {
      الإدارة: 'إدارة <script>alert(1)</script>',
      المبلغ: '12,500 ر.س',
      مدرج_بالموازنة: 'نعم',
    },
    signers: [makeSigner({ id: 's1', name: 'علي زين', order: 1, status: 'signed' })],
    fields: [
      {
        id: 'f-sig',
        signerId: 's1',
        type: 'signature',
        page: 1,
        x: 52.2,
        y: 39.8,
        width: 21.3,
        height: 3.9,
        label: 'توقيع',
        required: true,
        value: 'data:image/png;base64,TESTSIG',
      },
      {
        id: 'f-dt',
        signerId: 's1',
        type: 'date',
        page: 1,
        x: 7.6,
        y: 40.0,
        width: 21.3,
        height: 3.4,
        label: 'التاريخ',
        required: true,
        value: '09/12/2026',
      },
    ],
  });

  const html = buildFinancialCommitmentPrintHtml(populatedVm, { logoSrc: OFFICIAL_TARMEEM_LOGO_URL });
  assert.ok(html.includes('DOC-2026-7744'));
  assert.ok(html.includes('رقم الطلب:'));
  assert.ok(html.includes('#BDD6EE'));
  assert.ok(html.includes('#FFFFFF') || html.includes('#ffffff'));
  assert.ok(html.includes('هل البند مدرج بالموازنة التقديرية'));
  assert.ok(html.includes('المدير المالي ( الأداء المالي )'));
  assert.ok(html.includes('data:image/png;base64,TESTSIG'));
  assert.ok(html.includes('09/12/2026'));
  assert.equal(html.includes('<script>alert(1)</script>'), false);
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));

  // Blank print omits رقم الطلب completely
  const blankVm = extractFinancialCommitmentViewModel({ referenceNumber: 'DOC-2026-7744', blank: true });
  const blankHtml = buildFinancialCommitmentPrintHtml(blankVm);
  assert.equal(blankHtml.includes('DOC-2026-7744'), false);
  assert.equal(blankHtml.includes('رقم الطلب:'), false);
});



