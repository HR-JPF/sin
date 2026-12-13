import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  AlignCenterHorizontal,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Building2,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ClipboardList,
  Clock,
  Eye,
  FileUp,
  GitBranch,
  GripVertical,
  Lock,
  Maximize2,
  MessageSquare,
  PenTool,
  Plus,
  QrCode,
  RotateCcw,
  Send,
  ShieldAlert,
  Sliders,
  Stamp,
  StickyNote,
  Trash2,
  Type,
  UserCheck,
  UserPlus,
  X,
  XCircle,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  ApprovalWorkflow,
  Department,
  DirectoryMember,
  DocumentNote,
  Envelope,
  FieldType,
  NoteType,
  OfficialStamp,
  PdfExportVariant,
  SignatureCaptionSettings,
  SignatureField,
  Signer,
  SignerRole,
  UserProfile,
  WordTemplate,
} from '../types';
import {
  buildSignatureCaptionText,
  buildTabularDefaultFields,
  buildTemplatePage,
  buildWorkflowSignersAndFields,
  canDeleteEnvelope,
  canDownloadEnvelopePdf,
  canSignerSignNow,
  canUserEditEnvelopeLayout,
  canUserEditSignaturePlacements,
  canUserPreviewAsAnySigner,
  canUserSignWithFixedSignature,
  canUserUseStamp,
  clampFieldGeometry,
  computeCanvasAutoFitZoom,
  computeSlaStatus,
  FINANCIAL_COMMITMENT_DEFAULT_PLACEMENTS,
  formatArabicDateTime,
  formatGregorianDate,
  getActiveSigner,
  getSignerColor,
  getSignerFieldCompletion,
  getTemplateFieldsForRole,
  isFinancialCommitmentPage,
  isFinancialCommitmentTemplate,
  isTabularEnvelopePage,
  moveSignerInSequence,
  normalizeSignerOrders,
  normalizeTemplateToOfficialLayout,
  reorderSignersById,
  resolveEffectiveSigner,
  resolveSignatureCaptionSettings,
  resolveUserAssignedSigners,
  shouldShowPaperlessRequestView,
  syncFinancialCommitmentFieldsForSigners,
  syncSignerTurnStatuses,
  validateCreatorRequiredFieldsBeforeDispatch,
} from '../utils/workflow';
import { DEFAULT_FINANCIAL_COMMITMENT_TEMPLATE } from '../data/seedData';
import {
  parseDocxFileToPages,
  parseImageFileToPages,
  parsePdfFileToPages,
} from '../utils/documentRender';
import { DocumentCanvas } from './DocumentCanvas';
import { DynamicFormFieldInput } from './DynamicFormFieldInput';
import { PdfDownloadMenu } from './PdfDownloadMenu';
import { SheetRequestApprovalView } from './SheetRequestApprovalView';
import { SignaturePadModal } from './SignaturePadModal';
import { AuditTimelineList } from './AuditTimelineDrawer';

interface StudioViewProps {
  envelope: Envelope;
  loadingPages?: boolean;
  templates: WordTemplate[];
  departments: Department[];
  directory: DirectoryMember[];
  stamps: OfficialStamp[];
  workflows: ApprovalWorkflow[];
  currentUser: UserProfile;
  initialMode: 'prepare' | 'sign';
  onBack: () => void;
  onGoToProfile: () => void;
  onUpdateEnvelope: (updated: Envelope) => void;
  onDeleteDraft: (envelope: Envelope) => void;
  onOpenWhatsApp: (envelope: Envelope, signerId?: string) => void;
  onAutoNotifyNextTurn?: (
    envelope: Envelope,
    nextSigner: Signer,
    actorName: string,
    isInitialDispatch?: boolean
  ) => void;
  onNotifyEnvelopeEvent?: (
    envelope: Envelope,
    kind: 'envelope_completed' | 'envelope_returned' | 'envelope_rejected',
    actorName: string,
    reason?: string
  ) => void;
  onOpenVerify: (verificationCode: string) => void;
  onExportPdf: (envelope: Envelope, variant: PdfExportVariant) => void;
  onPrintVector?: (envelope: Envelope) => void;
  onDownloadBlankForm?: (envelope: Envelope) => void;
  exportingPdf: boolean;
}

const SIZE_PRESETS = [
  { id: 'sm', label: 'صغير', width: 16, height: 6 },
  { id: 'md', label: 'متوسط', width: 24, height: 9 },
  { id: 'lg', label: 'كبير', width: 34, height: 13 },
] as const;

export function StudioView({
  envelope,
  loadingPages = false,
  templates,
  departments,
  directory,
  stamps,
  workflows,
  currentUser,
  initialMode,
  onBack,
  onGoToProfile,
  onUpdateEnvelope,
  onDeleteDraft,
  onOpenWhatsApp,
  onAutoNotifyNextTurn,
  onNotifyEnvelopeEvent,
  onOpenVerify,
  onExportPdf,
  onPrintVector,
  onDownloadBlankForm,
  exportingPdf,
}: StudioViewProps) {
  const canPreviewRoles = canUserPreviewAsAnySigner(currentUser);
  const canEditLayout = canUserEditEnvelopeLayout(envelope, currentUser);

  const [mode, setMode] = useState<'prepare' | 'sign'>(() =>
    canEditLayout ? initialMode : 'sign'
  );
  const canEditPlacements = canUserEditSignaturePlacements(envelope, currentUser, mode);

  useEffect(() => {
    if (!canEditLayout && mode === 'prepare') {
      setMode('sign');
    }
  }, [canEditLayout, mode]);
  const [mobilePane, setMobilePane] = useState<'canvas' | 'signers' | 'inspector'>('canvas');
  const [currentPageNum, setCurrentPageNum] = useState(1);
  const canvasViewportRef = useRef<HTMLDivElement | null>(null);
  const [autoFit, setAutoFit] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 1024 : false
  );
  const [zoom, setZoom] = useState(() => {
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      return computeCanvasAutoFitZoom(window.innerWidth, 794, window.innerWidth < 640 ? 16 : 32);
    }
    return 0.68;
  });
  const [selectedSignerId, setSelectedSignerId] = useState<string>(
    envelope.signers.find((s) => s.role === 'signer')?.id || envelope.signers[0]?.id || ''
  );
  const [selectedFieldId, setSelectedFieldId] = useState<string | null>(
    envelope.fields[0]?.id || null
  );
  const [inspectorTab, setInspectorTab] = useState<'properties' | 'notes' | 'timeline'>(() =>
    canEditLayout && initialMode === 'prepare' ? 'properties' : 'notes'
  );

  // Add signer panel: Directory vs External vs Ready Workflow
  const [showAddSigner, setShowAddSigner] = useState(false);
  const [addSignerSource, setAddSignerSource] = useState<'directory' | 'external'>('directory');
  const [deptFilterId, setDeptFilterId] = useState<string>('all');
  const [selectedMemberId, setSelectedMemberId] = useState<string>(directory[0]?.memberId || '');
  const [newSignerName, setNewSignerName] = useState('');
  const [newSignerRoleTitle, setNewSignerRoleTitle] = useState('');
  const [newSignerPhone, setNewSignerPhone] = useState('+9665');
  const [newSignerRole, setNewSignerRole] = useState<SignerRole>('signer');
  const [draggedSignerId, setDraggedSignerId] = useState<string | null>(null);
  const [showWorkflowPicker, setShowWorkflowPicker] = useState(false);

  useEffect(() => {
    if (!canEditPlacements) {
      if (inspectorTab === 'properties') {
        setInspectorTab('notes');
      }
      setShowAddSigner(false);
      setShowWorkflowPicker(false);
    }
  }, [canEditPlacements, inspectorTab]);

  // Notes composer state
  const [noteType, setNoteType] = useState<NoteType>('file_note');
  const [noteContent, setNoteContent] = useState('');

  // Signing room state
  const activeTurnSigner = useMemo(() => getActiveSigner(envelope), [envelope]);
  const userAssigned = useMemo(
    () => resolveUserAssignedSigners(envelope, currentUser, directory),
    [envelope, currentUser, directory]
  );
  const allowedSignerIdSet = useMemo(
    () => new Set(userAssigned.allowedSigners.map((s) => s.id)),
    [userAssigned.allowedSigners]
  );
  const [actingSignerId, setActingSignerId] = useState<string>(() =>
    canPreviewRoles
      ? activeTurnSigner?.id || envelope.signers[0]?.id || ''
      : userAssigned.primarySigner?.id || ''
  );
  const [padTargetField, setPadTargetField] = useState<SignatureField | null>(null);
  const [sheetExternalSignModal, setSheetExternalSignModal] = useState(false);
  const [stampTargetField, setStampTargetField] = useState<SignatureField | null>(null);
  const [signingAlert, setSigningAlert] = useState<{
    message: string;
    showProfileLink?: boolean;
  } | null>(null);

  // Return / Reject modal state
  const [returnModalOpen, setReturnModalOpen] = useState(false);
  const [returnAction, setReturnAction] = useState<'returned' | 'rejected'>('returned');
  const [returnReasonText, setReturnReasonText] = useState('');

  // Delete draft confirmation modal
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [replacingFile, setReplacingFile] = useState(false);
  const [signerFormExpanded, setSignerFormExpanded] = useState(true);

  const [dispatchError, setDispatchError] = useState<string | null>(null);

  const currentPage =
    envelope.pages.find((p) => p.pageNumber === currentPageNum) || envelope.pages[0];

  const selectedField = useMemo(
    () => envelope.fields.find((f) => f.id === selectedFieldId) || null,
    [envelope.fields, selectedFieldId]
  );

  const linkedTemplate = useMemo(() => {
    const found = templates.find((t) => t.id === envelope.templateId) || null;
    return found ? normalizeTemplateToOfficialLayout(found) : null;
  }, [templates, envelope.templateId]);

  const isFinancialCommitment = useMemo(
    () =>
      isFinancialCommitmentPage(currentPage, envelope.title) ||
      isFinancialCommitmentTemplate(linkedTemplate),
    [currentPage, envelope.title, linkedTemplate]
  );

  const isTabularTemplate = useMemo(
    () => isTabularEnvelopePage(currentPage, linkedTemplate, envelope.title),
    [currentPage, linkedTemplate, envelope.title]
  );

  const paperlessRequestMode = shouldShowPaperlessRequestView(envelope, mode, isTabularTemplate);
  const pdfDownloadGate = canDownloadEnvelopePdf(envelope, isTabularTemplate);

  // Automatic responsive A4 fit scaling on mobile and narrow viewports (via ResizeObserver)
  useEffect(() => {
    if (!autoFit || paperlessRequestMode) return;
    const viewportEl = canvasViewportRef.current;
    if (!viewportEl) return;
    const pageW = currentPage?.width || 794;

    const recalc = () => {
      const width = viewportEl.clientWidth;
      if (width <= 0) return;
      const horizontalPad = width < 640 ? 16 : 32;
      setZoom(computeCanvasAutoFitZoom(width, pageW, horizontalPad));
    };

    recalc();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(recalc);
    ro.observe(viewportEl);
    return () => ro.disconnect();
  }, [autoFit, paperlessRequestMode, currentPage?.width, mobilePane]);

  const activeTemplateVariablesDef = useMemo(() => {
    if (linkedTemplate?.variables && linkedTemplate.variables.length > 0) {
      return linkedTemplate.variables;
    }
    if (
      currentPage?.templateSnapshot?.fieldDefinitions &&
      currentPage.templateSnapshot.fieldDefinitions.length > 0
    ) {
      return currentPage.templateSnapshot.fieldDefinitions;
    }
    if (isFinancialCommitment) {
      return DEFAULT_FINANCIAL_COMMITMENT_TEMPLATE.variables;
    }
    return [];
  }, [linkedTemplate, currentPage, isFinancialCommitment]);

  const creatorFormFields = useMemo(
    () => getTemplateFieldsForRole(activeTemplateVariablesDef, 'creator'),
    [activeTemplateVariablesDef]
  );

  const actingSigner = useMemo(() => {
    if (canPreviewRoles) {
      return (
        envelope.signers.find((s) => s.id === actingSignerId) ||
        activeTurnSigner ||
        envelope.signers[0] ||
        null
      );
    }
    return (
      userAssigned.allowedSigners.find((s) => s.id === actingSignerId) ||
      userAssigned.primarySigner ||
      null
    );
  }, [canPreviewRoles, envelope.signers, actingSignerId, activeTurnSigner, userAssigned]);

  const activeSignerFormFields = useMemo(() => {
    if (!actingSigner || actingSigner.role !== 'signer') return [];
    return getTemplateFieldsForRole(activeTemplateVariablesDef, 'signer', actingSigner.order);
  }, [activeTemplateVariablesDef, actingSigner]);

  const signPermission = useMemo(() => {
    if (!actingSigner) {
      return {
        allowed: false,
        reason: 'أنت تشاهد هذه المعاملة للمتابعة فقط ولست طرفاً موقّعاً عليها.',
      };
    }
    if (!canPreviewRoles && !allowedSignerIdSet.has(actingSigner.id)) {
      return {
        allowed: false,
        reason: 'لا تملك صلاحية التوقيع بدور هذا الطرف.',
      };
    }
    return canSignerSignNow(envelope, actingSigner.id);
  }, [envelope, actingSigner, canPreviewRoles, allowedSignerIdSet]);

  const effectiveDelegation = useMemo(() => {
    if (!actingSigner) return { isDelegated: false };
    return resolveEffectiveSigner(actingSigner, directory);
  }, [actingSigner, directory]);

  const actingCompletion = useMemo(() => {
    if (!actingSigner) {
      return {
        totalFields: 0,
        completedFields: 0,
        remainingFields: [],
        missingFormFields: [],
        allCompleted: false,
        canFinalizeTurn: false,
      };
    }
    return getSignerFieldCompletion(
      envelope,
      actingSigner.id,
      activeTemplateVariablesDef,
      actingSigner.order
    );
  }, [envelope, actingSigner, activeTemplateVariablesDef]);

  const slaStatus = useMemo(() => computeSlaStatus(envelope), [envelope]);
  const deletable = canDeleteEnvelope(envelope, currentUser);

  const filteredDirectory = useMemo(() => {
    if (deptFilterId === 'all') return directory;
    return directory.filter((m) => m.departmentId === deptFilterId);
  }, [directory, deptFilterId]);

  // Authorized stamps for the acting signer (or delegate)
  const authorizedStamps = useMemo(() => {
    if (!actingSigner) return [];
    const eff = effectiveDelegation.effectiveMember;
    if (eff) {
      return stamps.filter((st) => canUserUseStamp(st, eff));
    }
    if (!actingSigner.isExternal) {
      return stamps.filter((st) => canUserUseStamp(st, currentUser));
    }
    return [];
  }, [actingSigner, effectiveDelegation.effectiveMember, stamps, currentUser]);

  const mutateEnvelope = (patch: Partial<Envelope>) => {
    onUpdateEnvelope({
      ...envelope,
      ...patch,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleToggleSequence = (enforce: boolean) => {
    if (!canEditPlacements) return;
    const synced = syncSignerTurnStatuses(envelope.signers, enforce, envelope.status);
    mutateEnvelope({ enforceSequence: enforce, signers: synced });
  };

  const handleMoveSigner = (signerId: string, dir: 'up' | 'down') => {
    if (!canEditPlacements) return;
    const moved = moveSignerInSequence(envelope.signers, signerId, dir);
    const synced = syncSignerTurnStatuses(moved, envelope.enforceSequence, envelope.status);
    if (isFinancialCommitment) {
      const syncedFields = syncFinancialCommitmentFieldsForSigners(synced, envelope.fields);
      mutateEnvelope({ signers: synced, fields: syncedFields });
    } else {
      mutateEnvelope({ signers: synced });
    }
  };

  const handleDropSigner = (targetId: string) => {
    if (!canEditPlacements) return;
    if (!draggedSignerId || draggedSignerId === targetId) return;
    const reordered = reorderSignersById(envelope.signers, draggedSignerId, targetId);
    const synced = syncSignerTurnStatuses(reordered, envelope.enforceSequence, envelope.status);
    if (isFinancialCommitment) {
      const syncedFields = syncFinancialCommitmentFieldsForSigners(synced, envelope.fields);
      mutateEnvelope({ signers: synced, fields: syncedFields });
    } else {
      mutateEnvelope({ signers: synced });
    }
    setDraggedSignerId(null);
  };

  const handleAddSigner = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditPlacements) return;
    let nextSigner: Signer;

    if (addSignerSource === 'directory') {
      const member =
        filteredDirectory.find((m) => m.memberId === selectedMemberId) || filteredDirectory[0];
      if (!member) return;
      nextSigner = {
        id: `sig-${Date.now()}`,
        memberId: member.memberId,
        isExternal: false,
        name: member.name,
        roleTitle: member.roleTitle,
        department: member.departmentName,
        phone: member.phone || '+966500000000',
        role: newSignerRole,
        order: 0,
        color: getSignerColor(envelope.signers.length),
        status: 'waiting',
      };
    } else {
      if (!newSignerName.trim()) return;
      nextSigner = {
        id: `sig-${Date.now()}`,
        isExternal: true,
        name: newSignerName.trim(),
        roleTitle:
          newSignerRoleTitle.trim() || (newSignerRole === 'cc' ? 'طرف خارجي للاطلاع' : 'طرف خارجي موقّع'),
        department: 'طرف خارجي',
        phone: newSignerPhone.trim() || '+966500000000',
        role: newSignerRole,
        order: 0,
        color: getSignerColor(envelope.signers.length),
        status: 'waiting',
      };
    }

    const combined = normalizeSignerOrders([...envelope.signers, nextSigner]);
    const synced = syncSignerTurnStatuses(combined, envelope.enforceSequence, envelope.status);
    if (isFinancialCommitment) {
      const syncedFields = syncFinancialCommitmentFieldsForSigners(synced, envelope.fields);
      mutateEnvelope({ signers: synced, fields: syncedFields });
    } else {
      mutateEnvelope({ signers: synced });
    }
    if (newSignerRole === 'signer') {
      setSelectedSignerId(nextSigner.id);
    }
    setNewSignerName('');
    setNewSignerRoleTitle('');
    setNewSignerPhone('+9665');
    setShowAddSigner(false);
  };

  const handleApplyWorkflow = (wf: ApprovalWorkflow) => {
    if (!canEditPlacements) return;
    const tabularPlacements =
      linkedTemplate?.tabularConfig?.defaultFieldPlacements ||
      currentPage?.templateSnapshot?.tabularConfig?.defaultFieldPlacements ||
      (isFinancialCommitment ? FINANCIAL_COMMITMENT_DEFAULT_PLACEMENTS : undefined);

    const built = buildWorkflowSignersAndFields(wf, directory, {
      idPrefix: `wf-${Date.now()}`,
      skipDefaultFields: Boolean(tabularPlacements),
    });

    const synced = syncSignerTurnStatuses(built.signers, wf.enforceSequence, envelope.status);
    let newFields = built.fields;
    if (tabularPlacements && tabularPlacements.length > 0) {
      newFields = buildTabularDefaultFields(tabularPlacements, synced, `fld-tab-${Date.now()}`);
    }
    mutateEnvelope({
      enforceSequence: wf.enforceSequence,
      signers: synced,
      fields: newFields,
    });
    setSelectedSignerId(synced[0]?.id || '');
    setSelectedFieldId(newFields[0]?.id || null);
    setShowWorkflowPicker(false);
  };

  const handleDeleteSigner = (signerId: string) => {
    if (!canEditPlacements) return;
    const remaining = envelope.signers.filter((s) => s.id !== signerId);
    const synced = syncSignerTurnStatuses(remaining, envelope.enforceSequence, envelope.status);
    const remainingFields = envelope.fields.filter((f) => f.signerId !== signerId);
    const finalFields = isFinancialCommitment
      ? syncFinancialCommitmentFieldsForSigners(synced, remainingFields)
      : remainingFields;
    mutateEnvelope({ signers: synced, fields: finalFields });
    if (selectedSignerId === signerId) {
      setSelectedSignerId(synced[0]?.id || '');
    }
  };

  const handleAddField = (type: FieldType) => {
    if (!canEditPlacements) return;
    const targetSigner =
      envelope.signers.find((s) => s.id === selectedSignerId && s.role === 'signer') ||
      envelope.signers.find((s) => s.role === 'signer');
    if (!targetSigner) return;

    const defaultsByType: Record<FieldType, { w: number; h: number; label: string }> = {
      signature: { w: 24, h: 9, label: `توقيع ${targetSigner.name}` },
      stamp: { w: 18, h: 9, label: `ختم ${targetSigner.department}` },
      initials: { w: 12, h: 6, label: 'الأحرف الأولى' },
      date: { w: 16, h: 4.5, label: 'تاريخ التوقيع' },
      text: { w: 24, h: 5.5, label: 'حقل نصي / ملاحظة' },
    };

    const def = defaultsByType[type];
    const existingOnPage = envelope.fields.filter((f) => f.page === currentPageNum).length;
    const offset = (existingOnPage % 5) * 4;

    const newField: SignatureField = clampFieldGeometry({
      id: `fld-${Date.now()}`,
      signerId: targetSigner.id,
      type,
      page: currentPageNum,
      x: 14 + offset,
      y: 62 + (offset % 14),
      width: def.w,
      height: def.h,
      label: def.label,
      required: true,
    });

    mutateEnvelope({ fields: [...envelope.fields, newField] });
    setSelectedFieldId(newField.id);
    setInspectorTab('properties');
    setMobilePane('canvas');
  };

  const handleUpdateField = (fieldId: string, patch: Partial<SignatureField>) => {
    if (!canEditPlacements) return;
    const updatedFields = envelope.fields.map((f) =>
      f.id === fieldId ? clampFieldGeometry({ ...f, ...patch }) : f
    );
    mutateEnvelope({ fields: updatedFields });
  };

  const handleDeleteField = (fieldId: string) => {
    if (!canEditPlacements) return;
    mutateEnvelope({ fields: envelope.fields.filter((f) => f.id !== fieldId) });
    if (selectedFieldId === fieldId) setSelectedFieldId(null);
  };

  const handleReplaceDocumentFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!canEditPlacements) return;
    const file = e.target.files?.[0];
    if (!file) return;
    setReplacingFile(true);
    try {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.pdf')) {
        const pages = await parsePdfFileToPages(file);
        mutateEnvelope({ sourceType: 'pdf', fileName: file.name, pages, templateId: undefined });
        setCurrentPageNum(1);
      } else if (lower.endsWith('.docx')) {
        const { pages } = await parseDocxFileToPages(file);
        mutateEnvelope({ sourceType: 'docx', fileName: file.name, pages, templateId: undefined });
        setCurrentPageNum(1);
      } else if (file.type.startsWith('image/')) {
        const pages = await parseImageFileToPages(file);
        mutateEnvelope({ sourceType: 'image', fileName: file.name, pages, templateId: undefined });
        setCurrentPageNum(1);
      }
    } finally {
      setReplacingFile(false);
      e.target.value = '';
    }
  };

  const handleTemplateVariableChange = (key: string, val: string) => {
    const varDef = activeTemplateVariablesDef.find((v) => v.key === key);
    if (varDef?.locked) return;
    setDispatchError(null);
    const nextVars = { ...(envelope.templateVariables || {}), [key]: val };
    if (isTabularTemplate || envelope.status === 'in_progress') {
      // Tabular sheets read live envelope.templateVariables directly without mutating pages subcollection
      mutateEnvelope({ templateVariables: nextVars });
      return;
    }
    if (!linkedTemplate) {
      mutateEnvelope({ templateVariables: nextVars });
      return;
    }
    const updatedPage = buildTemplatePage(linkedTemplate, nextVars);
    mutateEnvelope({ templateVariables: nextVars, pages: [updatedPage] });
  };

  const handleAddNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteContent.trim()) return;
    const now = new Date().toISOString();
    const newNote: DocumentNote = {
      id: `note-${Date.now()}`,
      type: noteType,
      authorName: mode === 'sign' && actingSigner ? actingSigner.name : currentUser.name,
      content: noteContent.trim(),
      createdAt: now,
      page: currentPageNum,
      acknowledgedBy: [],
    };
    mutateEnvelope({
      notes: [newNote, ...envelope.notes],
      events: [
        ...envelope.events,
        {
          id: `ev-${Date.now()}`,
          type: 'note_added',
          actorName: newNote.authorName,
          actorRole: noteType === 'fyi_note' ? 'ملاحظة للاطلاع' : 'ملاحظة على الملف',
          timestamp: now,
          details: `${noteType === 'fyi_note' ? 'أضاف ملاحظة للاطلاع: ' : 'أضاف ملاحظة على الملف: '}${newNote.content}`,
          channel: 'platform',
        },
      ],
    });
    setNoteContent('');
  };

  const handleAcknowledgeNote = (noteId: string) => {
    const actor = actingSigner || (canPreviewRoles ? envelope.signers[0] : null);
    if (!actor) return;
    const now = new Date().toISOString();
    const updatedNotes = envelope.notes.map((n) => {
      if (n.id !== noteId) return n;
      if (n.acknowledgedBy.some((a) => a.signerId === actor.id)) return n;
      return {
        ...n,
        acknowledgedBy: [...n.acknowledgedBy, { signerId: actor.id, name: actor.name, at: now }],
      };
    });
    const updatedSigners = envelope.signers.map((s) =>
      s.id === actor.id && s.role === 'cc' ? { ...s, status: 'acknowledged' as const } : s
    );
    mutateEnvelope({
      notes: updatedNotes,
      signers: updatedSigners,
      events: [
        ...envelope.events,
        {
          id: `ev-${Date.now()}`,
          type: 'acknowledged',
          actorName: actor.name,
          actorRole: actor.roleTitle,
          timestamp: now,
          details: 'أكّد الاطلاع والمراجعة على الملاحظة والمستند.',
          channel: 'platform',
        },
      ],
    });
  };

  const handleDispatchOrResubmitEnvelope = () => {
    if (!canEditLayout) return;

    if (isTabularTemplate && creatorFormFields.length > 0) {
      const validation = validateCreatorRequiredFieldsBeforeDispatch(
        activeTemplateVariablesDef,
        envelope.templateVariables || {}
      );
      if (!validation.valid) {
        const missingLabels = validation.missingFields.map((f) => f.label).join('، ');
        setDispatchError(
          `يرجى تعبئة الحقول الأساسية المطلوبة قبل إرسال المعاملة للتوقيع: ${missingLabels}.`
        );
        setMode('prepare');
        setMobilePane('signers');
        return;
      }
    }
    setDispatchError(null);

    const now = new Date().toISOString();
    const isResubmit = envelope.status === 'returned';
    const resetSigners = isResubmit
      ? envelope.signers.map((s) =>
          s.status === 'signed' ? s : { ...s, status: 'waiting' as const }
        )
      : envelope.signers;
    const syncedSigners = syncSignerTurnStatuses(
      resetSigners,
      envelope.enforceSequence,
      'in_progress'
    );
    const firstSigner = syncedSigners.find((s) => s.role === 'signer' && s.status !== 'signed');
    const dueAt = envelope.slaHours
      ? new Date(Date.now() + envelope.slaHours * 3600 * 1000).toISOString()
      : envelope.dueAt;

    const updated: Envelope = {
      ...envelope,
      status: 'in_progress',
      returnReason: undefined,
      dueAt,
      signers: syncedSigners,
      updatedAt: now,
      events: [
        ...envelope.events,
        {
          id: `ev-${Date.now()}`,
          type: isResubmit ? 'resubmitted' : 'dispatched',
          actorName: currentUser.name,
          actorRole: 'منشئ المعاملة',
          timestamp: now,
          details: isResubmit
            ? `إعادة إرسال المعاملة بعد استيفاء التعديلات المطلوبة وتفعيل دور الطرف #${firstSigner?.order || 1} (${firstSigner?.name || ''}).`
            : firstSigner
            ? `إرسال المعاملة للتوقيع ${
                envelope.enforceSequence ? 'المتسلسل' : 'المتوازي'
              } وتفعيل دور الطرف #${firstSigner.order} (${firstSigner.name}).`
            : 'إرسال المعاملة للمراجعة والتوقيع.',
          channel: 'platform',
        },
      ],
    };
    onUpdateEnvelope(updated);
    if (firstSigner) {
      if (canPreviewRoles || allowedSignerIdSet.has(firstSigner.id)) {
        setActingSignerId(firstSigner.id);
      }
      if (onAutoNotifyNextTurn) {
        onAutoNotifyNextTurn(updated, firstSigner, currentUser.name, true);
      } else {
        onOpenWhatsApp(updated, firstSigner.id);
      }
    }
    setMode('sign');
  };

  /**
   * Applies a single field value ONLY (Signature / Official Stamp / Date / Text)
   * WITHOUT auto-completing the signer's turn!
   */
  const applyFieldValue = (
    field: SignatureField,
    value: string,
    extra?: { appliedByName?: string; onBehalfOfName?: string; stampName?: string }
  ) => {
    const now = new Date().toISOString();
    const updatedFields = envelope.fields.map((f) => {
      if (f.id !== field.id) return f;
      const nextField: SignatureField = {
        ...f,
        value,
        signedAt: now,
      };
      const resolvedAppliedBy = extra?.appliedByName || actingSigner?.name;
      if (resolvedAppliedBy) {
        nextField.appliedByName = resolvedAppliedBy;
      }
      if (extra?.onBehalfOfName) {
        nextField.onBehalfOfName = extra.onBehalfOfName;
      } else {
        delete nextField.onBehalfOfName;
      }
      if (extra?.stampName) {
        nextField.stampName = extra.stampName;
      } else {
        delete nextField.stampName;
      }
      return nextField;
    });
    mutateEnvelope({ fields: updatedFields });
    setSigningAlert(null);
  };

  /**
   * Smart field click handler in Sign Mode:
   * - Internal employee signature: 1-click locked approved fixed signature (or blocks if pending/unregistered)
   * - External guest signature: opens SignaturePadModal
   * - Official Stamp: opens Authorized Official Stamp Picker filtered by department/role RBAC
   * - Date: 1-click auto-fills today's date
   * - Initials / Text: opens modal input
   */
  const handleClickFieldInSignMode = (field: SignatureField) => {
    if (!actingSigner || !signPermission.allowed) return;
    setSigningAlert(null);

    if (field.type === 'signature') {
      if (actingSigner.isExternal) {
        setPadTargetField(field);
        return;
      }
      const effMember = effectiveDelegation.effectiveMember;
      const check = canUserSignWithFixedSignature(effMember);
      if (!check.ready || !effMember?.approvedSignatureUrl) {
        setSigningAlert({
          message:
            check.reason ||
            'توقيعك الثابت غير معتمد بعد من مدير النظام. لا يمكن التوقيع قبل اعتماد التوقيع الثابت.',
          showProfileLink: true,
        });
        return;
      }
      applyFieldValue(field, effMember.approvedSignatureUrl, {
        appliedByName: effMember.name,
        onBehalfOfName: effectiveDelegation.isDelegated ? actingSigner.name : undefined,
      });
      return;
    }

    if (field.type === 'stamp') {
      setStampTargetField(field);
      return;
    }

    if (field.type === 'date') {
      const today = formatGregorianDate(new Date());
      applyFieldValue(field, today, {
        appliedByName: effectiveDelegation.effectiveMember?.name || actingSigner.name,
        onBehalfOfName: effectiveDelegation.isDelegated ? actingSigner.name : undefined,
      });
      return;
    }

    // initials / text
    setPadTargetField(field);
  };

  const commitSignerTurnFinalization = (
    finalFields: SignatureField[],
    fallbackSignatureUrl?: string
  ) => {
    if (!actingSigner || !signPermission.allowed) return;
    const now = new Date().toISOString();
    const eff = effectiveDelegation.effectiveMember;
    const isDelegated = Boolean(effectiveDelegation.isDelegated && eff);

    const signerSigField = finalFields.find(
      (f) => f.signerId === actingSigner.id && f.type === 'signature' && f.value
    );

    let nextSigners = envelope.signers.map((s) => {
      if (s.id !== actingSigner.id) return s;
      const resolvedSigUrl = signerSigField?.value || fallbackSignatureUrl || s.signatureDataUrl;
      return {
        ...s,
        status: 'signed' as const,
        signedAt: now,
        ...(resolvedSigUrl ? { signatureDataUrl: resolvedSigUrl } : {}),
        ...(isDelegated && eff
          ? {
              signedByDelegateMemberId: eff.memberId,
              signedByDelegateName: eff.name,
              onBehalfOfName: actingSigner.name,
            }
          : {}),
      };
    });

    const allSignersCompleted = nextSigners
      .filter((s) => s.role === 'signer')
      .every((s) => s.status === 'signed');

    const nextStatus = allSignersCompleted ? 'completed' : 'in_progress';
    nextSigners = syncSignerTurnStatuses(nextSigners, envelope.enforceSequence, nextStatus);
    const nextUp = nextSigners.find((s) => s.role === 'signer' && s.status === 'active');

    const actorDisplay = isDelegated && eff ? `${eff.name} (بالتفويض عن ${actingSigner.name})` : actingSigner.name;

    const newEvents = [
      ...envelope.events,
      {
        id: `ev-${Date.now()}`,
        type: 'signed' as const,
        actorName: actorDisplay,
        actorRole: `${actingSigner.roleTitle} · الطرف #${actingSigner.order}`,
        timestamp: now,
        details: nextUp
          ? `اعتمد جميع حقوله (${actingCompletion.totalFields} حقول) وأنهى دوره؛ انتقل الدور تلقائياً إلى الطرف #${nextUp.order} (${nextUp.name}).`
          : `اعتمد جميع حقوله (${actingCompletion.totalFields} حقول) وأنهى التوقيع بنجاح.`,
        channel: 'platform' as const,
      },
    ];

    if (allSignersCompleted) {
      newEvents.push({
        id: `ev-${Date.now() + 1}`,
        type: 'completed' as const,
        actorName: 'منصة وثّق',
        timestamp: now,
        details: `اكتملت جميع التوقيعات وفق التسلسل المحدد وتم تجهيز ملف PDF الرسمي وتوثيقه برمز QR (${envelope.verificationCode}).`,
        channel: 'platform' as const,
      });
    }

    const updatedEnv: Envelope = {
      ...envelope,
      fields: finalFields,
      status: nextStatus,
      signers: nextSigners,
      events: newEvents,
      updatedAt: now,
    };

    onUpdateEnvelope(updatedEnv);
    if (nextUp) {
      if (canPreviewRoles || allowedSignerIdSet.has(nextUp.id)) {
        setActingSignerId(nextUp.id);
      }
      if (onAutoNotifyNextTurn) {
        onAutoNotifyNextTurn(updatedEnv, nextUp, actorDisplay, false);
      } else {
        onOpenWhatsApp(updatedEnv, nextUp.id);
      }
    } else if (allSignersCompleted) {
      onNotifyEnvelopeEvent?.(updatedEnv, 'envelope_completed', actorDisplay);
    }
  };

  /**
   * Explicit Turn Confirmation:
   * Only runs when the signer clicks "اعتماد التوقيع وإنهاء دوري" after completing ALL assigned fields.
   */
  const handleFinalizeSignerTurn = () => {
    if (!actingSigner || !signPermission.allowed || !actingCompletion.canFinalizeTurn) return;
    commitSignerTurnFinalization(envelope.fields);
  };

  /**
   * Paperless 1-Click Sheet Approval:
   * Validates required stage form fields + fixed approved signature (or opens signature pad for external signer),
   * automatically stamps signature & Gregorian date into the official sheet boxes, and advances/completes the turn.
   */
  const handleQuickApproveSheetTurn = (externalSignatureUrl?: string) => {
    if (!actingSigner || !signPermission.allowed) return;
    setSigningAlert(null);

    if (actingCompletion.missingFormFields.length > 0) {
      setSigningAlert({
        message: `يرجى استكمال الحقول الإلزامية قبل الاعتماد: ${actingCompletion.missingFormFields
          .map((f) => f.label)
          .join('، ')}.`,
      });
      return;
    }

    let sigUrl = externalSignatureUrl;
    let appliedByName = effectiveDelegation.effectiveMember?.name || actingSigner.name;

    if (actingSigner.isExternal) {
      if (!sigUrl) {
        setSheetExternalSignModal(true);
        return;
      }
    } else {
      const effMember = effectiveDelegation.effectiveMember;
      const check = canUserSignWithFixedSignature(effMember);
      if (!check.ready || !effMember?.approvedSignatureUrl) {
        setSigningAlert({
          message:
            check.reason ||
            'توقيعك الثابت غير معتمد بعد من مدير النظام. لا يمكن اعتماد الطلب قبل اعتماد التوقيع الثابت.',
          showProfileLink: true,
        });
        return;
      }
      sigUrl = effMember.approvedSignatureUrl;
      appliedByName = effMember.name;
    }

    const now = new Date().toISOString();
    const todayStr = formatGregorianDate(new Date());
    const onBehalf = effectiveDelegation.isDelegated ? actingSigner.name : undefined;

    const stampedFields = envelope.fields.map((f) => {
      if (f.signerId !== actingSigner.id) return f;
      if (f.type === 'signature' && sigUrl) {
        return {
          ...f,
          value: sigUrl,
          signedAt: now,
          appliedByName,
          ...(onBehalf ? { onBehalfOfName: onBehalf } : {}),
        };
      }
      if (f.type === 'date') {
        return {
          ...f,
          value: todayStr,
          signedAt: now,
          appliedByName,
          ...(onBehalf ? { onBehalfOfName: onBehalf } : {}),
        };
      }
      return f;
    });

    commitSignerTurnFinalization(stampedFields, sigUrl);
  };

  /**
   * Handles Return for Revision (`returned`) or Permanent Rejection (`rejected`) with mandatory reason.
   */
  const handleConfirmReturnOrReject = (e: React.FormEvent) => {
    e.preventDefault();
    if (!actingSigner || !signPermission.allowed || !returnReasonText.trim()) return;
    const now = new Date().toISOString();
    const isReject = returnAction === 'rejected';
    const syncedSigners = syncSignerTurnStatuses(
      envelope.signers,
      envelope.enforceSequence,
      returnAction
    );

    const updatedEnv: Envelope = {
      ...envelope,
      status: returnAction,
      returnReason: returnReasonText.trim(),
      signers: syncedSigners,
      updatedAt: now,
      events: [
        ...envelope.events,
        {
          id: `ev-${Date.now()}`,
          type: returnAction,
          actorName: actingSigner.name,
          actorRole: `${actingSigner.roleTitle} · الطرف #${actingSigner.order}`,
          timestamp: now,
          details: isReject
            ? `رفض المعاملة نهائياً. السبب: ${returnReasonText.trim()}`
            : `أرجع المعاملة إلى المنشئ للتعديل. سبب الإرجاع: ${returnReasonText.trim()}`,
          channel: 'platform',
        },
      ],
    };

    onUpdateEnvelope(updatedEnv);
    onNotifyEnvelopeEvent?.(
      updatedEnv,
      isReject ? 'envelope_rejected' : 'envelope_returned',
      actingSigner.name,
      returnReasonText.trim()
    );
    setReturnModalOpen(false);
    setReturnReasonText('');
  };

  const signersOnly = envelope.signers.filter((s) => s.role === 'signer');
  const ccOnly = envelope.signers.filter((s) => s.role === 'cc');

  return (
    <div className="flex flex-col h-[100dvh] bg-[#F6F8FA] overflow-hidden">
      {/* Studio Top Bar (Responsive: 2 compact rows on mobile, single row on desktop) */}
      <header className="bg-white border-b border-slate-200 px-3 py-2 lg:h-16 lg:py-0 lg:px-6 flex flex-wrap lg:flex-nowrap items-center justify-between gap-2 lg:gap-3 shrink-0">
        <div className="flex items-center gap-2 lg:gap-3 min-w-0 flex-1 lg:flex-initial">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer shrink-0"
          >
            <ArrowRight className="h-3.5 w-3.5" />
            <span>المعاملات</span>
          </button>

          <div className="min-w-0 flex-1">
            {canEditPlacements ? (
              <input
                type="text"
                aria-label="عنوان المعاملة"
                value={envelope.title}
                onChange={(e) => mutateEnvelope({ title: e.target.value })}
                className="w-full max-w-[320px] text-xs sm:text-sm font-bold text-slate-900 bg-transparent border border-transparent hover:border-slate-200 focus:border-[#0F766E] focus:bg-white rounded px-1 py-0.5 focus:outline-none truncate"
              />
            ) : (
              <h1 className="w-full max-w-[320px] text-xs sm:text-sm font-bold text-slate-900 px-1 py-0.5 truncate">
                {envelope.title}
              </h1>
            )}
            <div className="flex items-center gap-1.5 px-1 text-[10px] sm:text-[11px] text-slate-500 truncate">
              <span className="font-mono tabular-nums">{envelope.referenceNumber}</span>
              {slaStatus.state !== 'none' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span
                    className={`font-mono tabular-nums truncate ${
                      slaStatus.state === 'overdue'
                        ? 'text-rose-700 font-bold'
                        : slaStatus.state === 'at_risk'
                        ? 'text-amber-700 font-semibold'
                        : 'text-slate-500'
                    }`}
                  >
                    {slaStatus.label}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Right Primary Actions (stays on Row 1 on mobile next to title, moves to end on desktop) */}
        <div className="flex items-center gap-1.5 lg:gap-2 shrink-0 lg:order-3">
          <button
            type="button"
            onClick={() => onOpenVerify(envelope.verificationCode)}
            aria-label="التحقق الإلكتروني برمز QR"
            title="عرض صفحة التحقق الإلكتروني برمز QR"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white p-1.5 lg:px-2.5 lg:py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            <QrCode className="h-3.5 w-3.5 text-[#0F766E]" />
            <span className="hidden xl:inline">التحقق QR</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenWhatsApp(envelope, activeTurnSigner?.id)}
            aria-label="إرسال إشعار واتساب"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white p-1.5 lg:px-2.5 lg:py-2 text-xs font-semibold text-slate-700 hover:bg-emerald-50 hover:text-emerald-800 hover:border-emerald-300 cursor-pointer whitespace-nowrap"
          >
            <MessageSquare className="h-3.5 w-3.5" />
            <span className="hidden md:inline">واتساب</span>
          </button>

          <PdfDownloadMenu
            locked={!pdfDownloadGate.allowed}
            lockedReason={pdfDownloadGate.reason}
            exporting={exportingPdf}
            prominent={envelope.status === 'completed'}
            onSelectVariant={(variant) => onExportPdf(envelope, variant)}
            onPrintVector={
              isFinancialCommitment && onPrintVector ? () => onPrintVector(envelope) : undefined
            }
            onDownloadBlank={
              isFinancialCommitment && onDownloadBlankForm
                ? () => onDownloadBlankForm(envelope)
                : undefined
            }
          />

          {deletable && (
            <button
              type="button"
              onClick={() => setConfirmDeleteOpen(true)}
              aria-label="حذف المسودة"
              title="حذف المسودة"
              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50/70 p-1.5 lg:px-2.5 lg:py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer whitespace-nowrap"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">حذف المسودة</span>
            </button>
          )}

          {canEditLayout && (envelope.status === 'draft' || envelope.status === 'returned') && (
            <button
              type="button"
              onClick={handleDispatchOrResubmitEnvelope}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] px-2.5 lg:px-3.5 py-1.5 lg:py-2 text-xs font-semibold text-white hover:bg-[#0D5C56] cursor-pointer whitespace-nowrap"
            >
              <Send className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">
                {envelope.status === 'returned' ? 'إعادة الإرسال للتوقيع' : 'إرسال للتوقيع'}
              </span>
              <span className="sm:hidden">إرسال</span>
            </button>
          )}
        </div>

        {/* Center Segmented Switch: Prepare vs Sign (Prepare only shown when user can edit layout) */}
        {canEditLayout ? (
          <div className="w-full lg:w-auto grid grid-cols-2 lg:flex items-center gap-1 p-1 rounded-lg bg-slate-100 shrink-0 lg:order-2">
            <button
              type="button"
              onClick={() => setMode('prepare')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-md px-2.5 sm:px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                mode === 'prepare'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Sliders className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">إعداد المواضع والتسلسل</span>
              <span className="sm:hidden">إعداد المواضع</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('sign');
                setMobilePane('canvas');
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-md px-2.5 sm:px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                mode === 'sign'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <PenTool className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">
                {canPreviewRoles ? 'تنفيذ التوقيع والمعاينة' : 'تنفيذ التوقيع'}
              </span>
              <span className="sm:hidden">تنفيذ التوقيع</span>
            </button>
          </div>
        ) : (
          <div className="hidden lg:inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700 shrink-0 lg:order-2">
            <PenTool className="h-3.5 w-3.5 text-[#0F766E]" />
            <span>{envelope.status === 'completed' ? 'عرض المستند الموقّع' : 'غرفة التوقيع'}</span>
          </div>
        )}
      </header>

      {/* Mobile Pane Switcher (Allows switching cleanly between Document, Signers, and Inspector on phones) */}
      <nav
        aria-label="أقسام الاستوديو على الجوال"
        className="lg:hidden grid grid-cols-3 bg-white border-b border-slate-200 text-xs font-semibold shrink-0"
      >
        <button
          type="button"
          onClick={() => setMobilePane('canvas')}
          className={`py-2.5 border-b-2 transition-colors cursor-pointer ${
            mobilePane === 'canvas'
              ? 'border-[#0F766E] text-[#0F766E] bg-teal-50/40'
              : 'border-transparent text-slate-600'
          }`}
        >
          المستند والتوقيع
        </button>
        <button
          type="button"
          onClick={() => setMobilePane('signers')}
          className={`py-2.5 border-b-2 transition-colors cursor-pointer ${
            mobilePane === 'signers'
              ? 'border-[#0F766E] text-[#0F766E] bg-teal-50/40'
              : 'border-transparent text-slate-600'
          }`}
        >
          الموقّعون ({signersOnly.length})
        </button>
        <button
          type="button"
          onClick={() => setMobilePane('inspector')}
          className={`py-2.5 border-b-2 transition-colors cursor-pointer ${
            mobilePane === 'inspector'
              ? 'border-[#0F766E] text-[#0F766E] bg-teal-50/40'
              : 'border-transparent text-slate-600'
          }`}
        >
          {canEditPlacements ? `الخصائص (${envelope.notes.length})` : `الملاحظات (${envelope.notes.length})`}
        </button>
      </nav>

      {/* Returned / Rejected Envelope Notice Banner */}
      {envelope.status === 'returned' && (
        <div className="px-4 lg:px-6 py-2 bg-orange-50 border-b border-orange-200 flex flex-wrap items-center justify-between gap-2 text-xs text-orange-900 shrink-0">
          <div className="flex items-center gap-2">
            <RotateCcw className="h-4 w-4 text-orange-600 shrink-0" />
            <span>
              <strong>تم إرجاع هذه المعاملة للتعديل:</strong> {envelope.returnReason || 'يرجى مراجعة المستند وإعادة الإرسال.'}
            </span>
          </div>
          {canEditLayout && (
            <button
              type="button"
              onClick={handleDispatchOrResubmitEnvelope}
              className="rounded-md bg-orange-600 hover:bg-orange-700 text-white px-3 py-1 text-xs font-semibold cursor-pointer"
            >
              إعادة الإرسال بعد التعديل
            </button>
          )}
        </div>
      )}

      {envelope.status === 'rejected' && (
        <div className="px-4 lg:px-6 py-2 bg-rose-50 border-b border-rose-200 flex items-center gap-2 text-xs text-rose-900 shrink-0">
          <XCircle className="h-4 w-4 text-rose-600 shrink-0" />
          <span>
            <strong>معاملة مرفوضة ومغلقة:</strong> {envelope.returnReason || 'تم رفض المعاملة من أحد الموقّعين.'}
          </span>
        </div>
      )}

      {dispatchError && (
        <div
          role="alert"
          data-testid="dispatch-validation-alert"
          className="px-4 lg:px-6 py-2.5 bg-rose-50 border-b border-rose-200 flex items-center justify-between gap-3 text-xs text-rose-900 shrink-0"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0" />
            <span className="font-semibold">{dispatchError}</span>
          </div>
          <button
            type="button"
            onClick={() => setDispatchError(null)}
            aria-label="إغلاق تنبيه الإرسال"
            className="p-1 rounded text-rose-500 hover:bg-rose-100 hover:text-rose-800 cursor-pointer shrink-0"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Main 3-Pane Studio Workspace (Tabbed on mobile, 3 side-by-side panes on desktop) */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
        {/* RIGHT PANE (RTL Start): Signer Sequence & Field Palette */}
        <aside
          className={`${
            mobilePane === 'signers' ? 'flex flex-1' : 'hidden'
          } lg:flex lg:flex-none w-full lg:w-[304px] xl:w-[324px] bg-white lg:border-l border-slate-200 flex-col overflow-y-auto shrink-0`}
        >
          {/* Sequential Signing Order Section */}
          <div className="p-4 border-b border-slate-200 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-bold text-slate-900">
                {canEditPlacements ? '1. ترتيب تسلسل التوقيعات' : 'تسلسل الموقّعين المعتمد'}
              </h2>
              {canEditPlacements ? (
                <div className="flex items-center gap-2">
                  {workflows.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowWorkflowPicker((v) => !v);
                        setShowAddSigner(false);
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-[#0F766E] cursor-pointer"
                    >
                      <GitBranch className="h-3.5 w-3.5" />
                      <span>مسار جاهز</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setShowAddSigner((v) => !v);
                      setShowWorkflowPicker(false);
                    }}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F766E] hover:underline cursor-pointer"
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    <span>إضافة طرف</span>
                  </button>
                </div>
              ) : (
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-500">
                  <Lock className="h-3 w-3 shrink-0" />
                  <span>مقفل</span>
                </span>
              )}
            </div>

            {/* Ready-made Departmental Workflow Picker */}
            {canEditPlacements && showWorkflowPicker && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
                <div className="text-[11px] font-bold text-slate-800">
                  تطبيق مسار اعتماد جاهز للإدارة
                </div>
                {workflows.map((wf) => (
                  <button
                    key={wf.id}
                    type="button"
                    onClick={() => handleApplyWorkflow(wf)}
                    className="w-full text-right rounded-md border border-slate-200 bg-white hover:border-[#0F766E] p-2.5 text-xs transition-colors cursor-pointer"
                  >
                    <div className="font-bold text-slate-900">{wf.name}</div>
                    <div className="text-[10px] text-slate-500 mt-0.5">
                      {wf.departmentName || 'عام'} · {wf.steps.length} خطوات
                    </div>
                  </button>
                ))}
              </div>
            )}

            {/* Sequential vs Parallel Switch (editable only in Prepare mode by Admin/Creator) */}
            {canEditPlacements ? (
              <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100 text-[11px]">
                <button
                  type="button"
                  onClick={() => handleToggleSequence(true)}
                  className={`rounded py-1 font-semibold transition-colors cursor-pointer ${
                    envelope.enforceSequence
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  توقيع متسلسل (1←2)
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleSequence(false)}
                  className={`rounded py-1 font-semibold transition-colors cursor-pointer ${
                    !envelope.enforceSequence
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  توقيع متوازي
                </button>
              </div>
            ) : (
              <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px]">
                <span className="text-slate-500">آلية التوقيع:</span>
                <span className="font-semibold text-slate-800">
                  {envelope.enforceSequence ? 'توقيع متسلسل (1←2)' : 'توقيع متوازي'}
                </span>
              </div>
            )}

            {/* Add Signer Form: Directory (by Department) OR External Guest */}
            {canEditPlacements && showAddSigner && (
              <form
                onSubmit={handleAddSigner}
                className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2.5"
              >
                <div className="grid grid-cols-2 gap-1 p-0.5 rounded-md bg-slate-200/70 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setAddSignerSource('directory')}
                    className={`rounded py-1 font-semibold cursor-pointer ${
                      addSignerSource === 'directory'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600'
                    }`}
                  >
                    الإدارات والموظفين
                  </button>
                  <button
                    type="button"
                    onClick={() => setAddSignerSource('external')}
                    className={`rounded py-1 font-semibold cursor-pointer ${
                      addSignerSource === 'external'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600'
                    }`}
                  >
                    طرف خارجي
                  </button>
                </div>

                {addSignerSource === 'directory' ? (
                  <>
                    <div className="space-y-1">
                      <label className="text-[10px] font-semibold text-slate-600 flex items-center gap-1">
                        <Building2 className="h-3 w-3" />
                        <span>تصفية حسب الإدارة</span>
                      </label>
                      <select
                        value={deptFilterId}
                        onChange={(e) => {
                          setDeptFilterId(e.target.value);
                          const nextList =
                            e.target.value === 'all'
                              ? directory
                              : directory.filter((m) => m.departmentId === e.target.value);
                          if (nextList[0]) setSelectedMemberId(nextList[0].memberId);
                        }}
                        className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                      >
                        <option value="all">جميع الإدارات ({directory.length})</option>
                        {departments.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name} ({d.code})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[10px] font-semibold text-slate-600">
                        اختر الموظف من القائمة
                      </label>
                      <select
                        value={selectedMemberId}
                        onChange={(e) => setSelectedMemberId(e.target.value)}
                        className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                      >
                        {filteredDirectory.map((m) => (
                          <option key={m.memberId} value={m.memberId}>
                            {m.name} — {m.roleTitle} (
                            {m.signatureStatus === 'approved' ? 'توقيع معتمد' : 'غير معتمد'})
                          </option>
                        ))}
                      </select>
                    </div>
                  </>
                ) : (
                  <>
                    <input
                      type="text"
                      required
                      aria-label="اسم الطرف الخارجي"
                      value={newSignerName}
                      onChange={(e) => setNewSignerName(e.target.value)}
                      placeholder="اسم الطرف الخارجي (مثال: وليد السالم)"
                      className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#0F766E] focus:outline-none"
                    />
                    <input
                      type="text"
                      aria-label="الجهة أو الصفة"
                      value={newSignerRoleTitle}
                      onChange={(e) => setNewSignerRoleTitle(e.target.value)}
                      placeholder="الجهة / المسمى (مثال: ممثل المورد)"
                      className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#0F766E] focus:outline-none"
                    />
                    <input
                      type="tel"
                      dir="ltr"
                      aria-label="رقم الواتساب للطرف الخارجي"
                      value={newSignerPhone}
                      onChange={(e) => setNewSignerPhone(e.target.value)}
                      placeholder="+9665XXXXXXXX"
                      className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono text-slate-900 focus:border-[#0F766E] focus:outline-none"
                    />
                  </>
                )}

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setNewSignerRole('signer')}
                    className={`rounded-md border py-1.5 text-[11px] font-semibold cursor-pointer ${
                      newSignerRole === 'signer'
                        ? 'border-[#0F766E] bg-[#0F766E]/10 text-[#0F766E]'
                        : 'border-slate-200 bg-white text-slate-600'
                    }`}
                  >
                    موقّع (ضمن التسلسل)
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewSignerRole('cc')}
                    className={`rounded-md border py-1.5 text-[11px] font-semibold cursor-pointer ${
                      newSignerRole === 'cc'
                        ? 'border-[#0F766E] bg-[#0F766E]/10 text-[#0F766E]'
                        : 'border-slate-200 bg-white text-slate-600'
                    }`}
                  >
                    للاطلاع فقط (CC)
                  </button>
                </div>

                <div className="flex justify-end gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowAddSigner(false)}
                    className="rounded px-2.5 py-1 text-[11px] text-slate-600 hover:bg-slate-200 cursor-pointer"
                  >
                    إلغاء
                  </button>
                  <button
                    type="submit"
                    className="rounded bg-[#0F766E] px-3 py-1 text-[11px] font-semibold text-white hover:bg-[#0D5C56] cursor-pointer"
                  >
                    إضافة للتسلسل
                  </button>
                </div>
              </form>
            )}

            {/* Ordered Signers List */}
            <div className="space-y-2" data-testid="signers-sequence-list">
              {signersOnly.map((signer, idx) => {
                const isSelected =
                  mode === 'sign'
                    ? actingSigner?.id === signer.id
                    : selectedSignerId === signer.id;
                const delInfo = resolveEffectiveSigner(signer, directory);
                const comp = getSignerFieldCompletion(
                  envelope,
                  signer.id,
                  activeTemplateVariablesDef,
                  signer.order
                );

                return (
                  <div
                    key={signer.id}
                    draggable={mode === 'prepare'}
                    onDragStart={() => setDraggedSignerId(signer.id)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => handleDropSigner(signer.id)}
                    className={`rounded-lg border p-2.5 transition-colors ${
                      isSelected
                        ? 'border-slate-900 bg-slate-50'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (mode === 'prepare') {
                            setSelectedSignerId(signer.id);
                          } else if (canPreviewRoles || allowedSignerIdSet.has(signer.id)) {
                            setSelectedSignerId(signer.id);
                            setActingSignerId(signer.id);
                            setSigningAlert(null);
                          }
                        }}
                        className={`flex items-start gap-2 text-right min-w-0 flex-1 ${
                          mode === 'prepare' || canPreviewRoles || allowedSignerIdSet.has(signer.id)
                            ? 'cursor-pointer'
                            : 'cursor-default'
                        }`}
                      >
                        <span
                          style={{ backgroundColor: signer.color }}
                          className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded text-[11px] font-mono font-bold text-white"
                        >
                          {signer.order}
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-900 truncate">
                            {signer.name}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate">
                            {signer.roleTitle} · {signer.department}
                          </div>
                          {delInfo.isDelegated && delInfo.effectiveMember && (
                            <div className="mt-0.5 text-[10px] font-semibold text-[#0F766E] flex items-center gap-1">
                              <UserCheck className="h-3 w-3 shrink-0" />
                              <span>مفوّض: {delInfo.effectiveMember.name}</span>
                            </div>
                          )}
                          <div className="mt-1 flex items-center gap-1.5 text-[10px] text-slate-500">
                            <span
                              className={
                                signer.status === 'signed'
                                  ? 'text-emerald-700 font-semibold'
                                  : signer.status === 'active'
                                  ? 'text-amber-700 font-semibold'
                                  : 'text-slate-400'
                              }
                            >
                              {signer.status === 'signed'
                                ? 'تم التوقيع'
                                : signer.status === 'active'
                                ? 'دوره الحالي'
                                : 'بانتظار الدور'}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {comp.completedFields}/{comp.totalFields} حقول
                            </span>
                          </div>
                        </div>
                      </button>

                      {/* Reorder & Remove Controls */}
                      <div className="flex flex-col items-center gap-0.5 shrink-0">
                        {mode === 'prepare' && (
                          <div className="flex items-center gap-0.5">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => handleMoveSigner(signer.id, 'up')}
                              aria-label={`تقديم ${signer.name} في التسلسل`}
                              className="p-1 rounded text-slate-400 hover:text-slate-800 hover:bg-slate-200 disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowUp className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === signersOnly.length - 1}
                              onClick={() => handleMoveSigner(signer.id, 'down')}
                              aria-label={`تأخير ${signer.name} في التسلسل`}
                              className="p-1 rounded text-slate-400 hover:text-slate-800 hover:bg-slate-200 disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowDown className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteSigner(signer.id)}
                              aria-label={`إزالة ${signer.name}`}
                              className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        )}
                        {mode === 'prepare' && (
                          <GripVertical className="h-3.5 w-3.5 text-slate-300 cursor-grab" />
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}

              {/* CC Reviewers */}
              {ccOnly.length > 0 && (
                <div className="pt-2 space-y-1.5">
                  <div className="text-[11px] font-semibold text-slate-500">
                    أطراف للاطلاع والمراجعة (CC)
                  </div>
                  {ccOnly.map((cc) => (
                    <div
                      key={cc.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-2 text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          if (mode === 'sign' && (canPreviewRoles || allowedSignerIdSet.has(cc.id))) {
                            setActingSignerId(cc.id);
                            setSigningAlert(null);
                          }
                        }}
                        className={`flex items-center gap-2 text-right min-w-0 ${
                          mode === 'sign' && (canPreviewRoles || allowedSignerIdSet.has(cc.id))
                            ? 'cursor-pointer'
                            : 'cursor-default'
                        }`}
                      >
                        <Eye className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-800 truncate">{cc.name}</div>
                          <div className="text-[10px] text-slate-500">
                            {cc.status === 'acknowledged' ? 'تم الاطلاع' : 'للاطلاع فقط'}
                          </div>
                        </div>
                      </button>
                      {mode === 'prepare' && (
                        <button
                          type="button"
                          onClick={() => handleDeleteSigner(cc.id)}
                          aria-label={`حذف ${cc.name}`}
                          className="p-1 rounded text-slate-400 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Field Insertion Palette (Prepare Mode) */}
          {mode === 'prepare' && (
            <div className="p-4 border-b border-slate-200 space-y-3">
              <div>
                <h2 className="text-xs font-bold text-slate-900">2. إدراج حقول التوقيع والختم</h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  اختر موقّعاً من القائمة أعلاه ثم أضف الحقل واسحبه للمكان والحجم المطلوبين.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { type: 'signature', label: 'توقيع ثابت', icon: PenTool },
                    { type: 'stamp', label: 'ختم رسمي', icon: Stamp },
                    { type: 'date', label: 'تاريخ التوقيع', icon: Calendar },
                    { type: 'initials', label: 'الأحرف الأولى', icon: Type },
                    { type: 'text', label: 'حقل نصي', icon: StickyNote },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.type}
                      type="button"
                      onClick={() => handleAddField(item.type)}
                      className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:border-[#0F766E] hover:text-[#0F766E] hover:bg-[#0F766E]/5 transition-colors cursor-pointer"
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Template Dynamic Form Fields Editor (Creator-owned fields in Prepare Mode) */}
          {creatorFormFields.length > 0 && mode === 'prepare' && (
            <div className="p-4 space-y-3" data-testid="prepare-template-fields">
              <div>
                <h2 className="text-xs font-bold text-slate-900">
                  {isTabularTemplate ? '3. بيانات الجهة ومقدم الطلب' : '3. بيانات قالب وورد الجاهز'}
                </h2>
                {isTabularTemplate && (
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    حقول المعتمدين (الموازنة التقديرية وقرار الرئيس التنفيذي) تظهر وتُعبأ تلقائياً أثناء دور كل موقّع.
                  </p>
                )}
              </div>
              <div className="space-y-3">
                {creatorFormFields.map((v) => (
                  <DynamicFormFieldInput
                    key={v.key}
                    variable={v}
                    value={envelope.templateVariables?.[v.key] ?? v.defaultValue}
                    onChange={(val) => handleTemplateVariableChange(v.key, val)}
                    departments={departments}
                    idPrefix="prepare-var"
                  />
                ))}
              </div>
            </div>
          )}
        </aside>

        {/* CENTER PANE: Interactive Document Canvas */}
        <section
          className={`${
            mobilePane === 'canvas' ? 'flex' : 'hidden'
          } lg:flex flex-1 flex-col min-w-0 min-h-0 bg-[#E9EEF4] overflow-hidden`}
        >
          {/* Canvas / Request Controls Toolbar */}
          <div className="min-h-11 py-1.5 bg-white/95 border-b border-slate-200 px-3 sm:px-4 flex flex-wrap items-center justify-between gap-2 shrink-0">
            {paperlessRequestMode ? (
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                <ClipboardList className="h-4 w-4 text-[#0F766E] shrink-0" />
                <span>عرض بيانات الطلب للاعتماد (ملف PDF يجهز بعد اكتمال التوقيعات)</span>
              </div>
            ) : (
              <>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={currentPageNum <= 1}
                    onClick={() => setCurrentPageNum((p) => Math.max(1, p - 1))}
                    aria-label="الصفحة السابقة"
                    className="p-1 rounded border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-35 cursor-pointer"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                  <span className="text-[11px] sm:text-xs font-mono tabular-nums text-slate-700 whitespace-nowrap">
                    {currentPageNum} / {Math.max(1, envelope.pages.length)}
                  </span>
                  <button
                    type="button"
                    disabled={currentPageNum >= envelope.pages.length}
                    onClick={() => setCurrentPageNum((p) => Math.min(envelope.pages.length, p + 1))}
                    aria-label="الصفحة التالية"
                    className="p-1 rounded border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-35 cursor-pointer"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setAutoFit(false);
                      setZoom((z) => Math.max(0.32, Math.round((z - 0.08) * 100) / 100));
                    }}
                    aria-label="تصغير العرض"
                    className="p-1.5 rounded border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
                  >
                    <ZoomOut className="h-3.5 w-3.5" />
                  </button>
                  <span
                    data-testid="canvas-zoom-percent"
                    className="w-10 text-center font-mono text-[11px] sm:text-xs tabular-nums text-slate-700"
                  >
                    {Math.round(zoom * 100)}%
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setAutoFit(false);
                      setZoom((z) => Math.min(1.4, Math.round((z + 0.08) * 100) / 100));
                    }}
                    aria-label="تكبير العرض"
                    className="p-1.5 rounded border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
                  >
                    <ZoomIn className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    data-testid="canvas-autofit-toggle"
                    aria-pressed={autoFit}
                    onClick={() => setAutoFit((prev) => !prev)}
                    title="تصغير تلقائي لملاءمة عرض الشاشة"
                    className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      autoFit
                        ? 'border-[#0F766E] bg-teal-50 text-[#0F766E]'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <Maximize2 className="h-3 w-3 shrink-0" />
                    <span className="hidden sm:inline">ملاءمة</span>
                  </button>
                </div>
              </>
            )}

            {mode === 'prepare' ? (
              <label className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap">
                <FileUp className="h-3.5 w-3.5 text-[#0F766E]" />
                <span>{replacingFile ? 'جاري التحميل...' : 'استبدال الملف'}</span>
                <input
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg,.webp,.docx"
                  onChange={handleReplaceDocumentFile}
                  className="sr-only"
                />
              </label>
            ) : canPreviewRoles ? (
              <div className="flex items-center gap-2">
                <label
                  htmlFor="acting-signer-select"
                  className="text-[11px] text-slate-500 hidden sm:inline"
                >
                  المعاينة بدور:
                </label>
                <select
                  id="acting-signer-select"
                  value={actingSigner?.id || ''}
                  onChange={(e) => {
                    setActingSignerId(e.target.value);
                    setSigningAlert(null);
                  }}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-900 focus:border-[#0F766E] focus:outline-none"
                >
                  {envelope.signers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.role === 'signer' ? `#${s.order} · ${s.name}` : `للاطلاع · ${s.name}`}
                    </option>
                  ))}
                </select>
              </div>
            ) : userAssigned.allowedSigners.length > 1 ? (
              <div className="flex items-center gap-2">
                <label
                  htmlFor="acting-signer-select"
                  className="text-[11px] text-slate-500 hidden sm:inline"
                >
                  التوقيع بصفتك:
                </label>
                <select
                  id="acting-signer-select"
                  value={actingSigner?.id || ''}
                  onChange={(e) => {
                    setActingSignerId(e.target.value);
                    setSigningAlert(null);
                  }}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-900 focus:border-[#0F766E] focus:outline-none"
                >
                  {userAssigned.allowedSigners.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.role === 'signer' ? `#${s.order} · ${s.name}` : `للاطلاع · ${s.name}`}
                    </option>
                  ))}
                </select>
              </div>
            ) : actingSigner ? (
              <div
                data-testid="locked-signer-identity"
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-800 whitespace-nowrap"
              >
                <span className="text-[11px] font-medium text-slate-500">صفتك:</span>
                <span>
                  {actingSigner.role === 'signer'
                    ? `#${actingSigner.order} · ${actingSigner.name}`
                    : `للاطلاع · ${actingSigner.name}`}
                </span>
              </div>
            ) : (
              <div
                data-testid="readonly-viewer-badge"
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-600 whitespace-nowrap"
              >
                <Eye className="h-3.5 w-3.5 text-slate-500" />
                <span>وضع المتابعة فقط</span>
              </div>
            )}
          </div>

          {/* Signing Mode Multi-Field Progress & Explicit Finalization Banner */}
          {mode === 'sign' && !actingSigner && (
            <div className="px-4 py-3 bg-white border-b border-slate-200 text-xs shrink-0">
              {envelope.status === 'completed' ? (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-emerald-800 font-semibold">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                    <span>
                      اكتملت جميع التوقيعات على هذا المستند وأصبح جاهزاً للتحميل (نسخة التوقيعات فقط أو النسخة الكاملة مع التقرير).
                    </span>
                  </div>
                  <PdfDownloadMenu
                    prominent
                    label="تحميل الملف الجاهز (PDF)"
                    exporting={exportingPdf}
                    onSelectVariant={(variant) => onExportPdf(envelope, variant)}
                    onPrintVector={
                      isFinancialCommitment && onPrintVector
                        ? () => onPrintVector(envelope)
                        : undefined
                    }
                    onDownloadBlank={
                      isFinancialCommitment && onDownloadBlankForm
                        ? () => onDownloadBlankForm(envelope)
                        : undefined
                    }
                  />
                </div>
              ) : (
                <div className="flex items-center gap-2 text-slate-700 font-medium">
                  <Eye className="h-4 w-4 shrink-0 text-slate-500" />
                  <span>
                    {activeTurnSigner
                      ? `بانتظار توقيع الطرف #${activeTurnSigner.order} (${activeTurnSigner.name}) — عرض للمتابعة فقط.`
                      : 'أنت تشاهد هذه المعاملة للمتابعة فقط.'}
                  </span>
                </div>
              )}
            </div>
          )}

          {mode === 'sign' && actingSigner && (!paperlessRequestMode || envelope.status === 'completed' || !signPermission.allowed) && (
            <div className="px-4 py-3 bg-white border-b border-slate-200 space-y-2 text-xs shrink-0">
              {envelope.status === 'completed' ? (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-emerald-800 font-semibold">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                    <span>
                      اكتملت جميع التوقيعات على هذا المستند وأصبح جاهزاً للتحميل (نسخة التوقيعات فقط أو النسخة الكاملة مع التقرير).
                    </span>
                  </div>
                  <PdfDownloadMenu
                    prominent
                    label="تحميل الملف الجاهز (PDF)"
                    exporting={exportingPdf}
                    onSelectVariant={(variant) => onExportPdf(envelope, variant)}
                    onPrintVector={
                      isFinancialCommitment && onPrintVector
                        ? () => onPrintVector(envelope)
                        : undefined
                    }
                    onDownloadBlank={
                      isFinancialCommitment && onDownloadBlankForm
                        ? () => onDownloadBlankForm(envelope)
                        : undefined
                    }
                  />
                </div>
              ) : actingSigner.role === 'cc' ? (
                <div className="flex items-center justify-between w-full gap-3">
                  <span className="text-slate-700 font-medium">
                    أنت تشاهد المستند بصفتك طرفاً للاطلاع والمراجعة ({actingSigner.name}).
                  </span>
                  {actingSigner.status !== 'acknowledged' && envelope.notes[0] && (
                    <button
                      type="button"
                      onClick={() => handleAcknowledgeNote(envelope.notes[0].id)}
                      className="rounded-md bg-[#0F766E] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0D5C56] cursor-pointer"
                    >
                      تأكيد الاطلاع على المستند
                    </button>
                  )}
                </div>
              ) : signPermission.allowed ? (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5 min-w-0">
                    <div className="text-slate-900 font-semibold flex flex-wrap items-center gap-2">
                      <span className="text-[#0F766E]">
                        دور الطرف #{actingSigner.order} ({actingSigner.name})
                      </span>
                      {effectiveDelegation.isDelegated && effectiveDelegation.effectiveMember && (
                        <span className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-0.5">
                          بالتفويض: {effectiveDelegation.effectiveMember.name}
                        </span>
                      )}
                      <span className="font-mono text-[11px] tabular-nums text-slate-600">
                        · تمت تعبئة {actingCompletion.completedFields} من {actingCompletion.totalFields} حقول
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {actingCompletion.canFinalizeTurn
                        ? 'أكملت جميع الحقول المطلوبة لقسمك. اضغط «اعتماد التوقيع وإنهاء دوري» لنقل المعاملة للطرف التالي.'
                        : (() => {
                            const missingLabels = [
                              ...actingCompletion.missingFormFields.map((f) => f.label),
                              ...actingCompletion.remainingFields.map((f) => f.label),
                            ];
                            return `المتبقي قبل الاعتماد: ${missingLabels.join('، ')}.`;
                          })()}
                    </div>
                  </div>

                  <div className="hidden sm:flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setReturnAction('returned');
                        setReturnModalOpen(true);
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer whitespace-nowrap"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>إرجاع / رفض</span>
                    </button>

                    <button
                      type="button"
                      disabled={!actingCompletion.canFinalizeTurn}
                      onClick={handleFinalizeSignerTurn}
                      className="inline-flex items-center gap-1.5 rounded-md bg-[#0F766E] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0D5C56] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>اعتماد التوقيع وإنهاء دوري</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-2 text-amber-800 font-medium">
                  <Lock className="h-4 w-4 shrink-0 text-amber-600" />
                  <span>{signPermission.reason}</span>
                </div>
              )}

              {signingAlert && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-rose-800">
                  <span className="flex items-center gap-1.5 font-medium">
                    <ShieldAlert className="h-4 w-4 shrink-0" />
                    {signingAlert.message}
                  </span>
                  {signingAlert.showProfileLink && (
                    <button
                      type="button"
                      onClick={onGoToProfile}
                      className="font-bold text-rose-900 underline cursor-pointer"
                    >
                      الانتقال إلى «ملفي وتوقيعي»
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Role-Aware Approver Form Panel in Sign Mode (shown on canvas mode only; paperless sheet view embeds it directly) */}
          {mode === 'sign' &&
            !paperlessRequestMode &&
            actingSigner &&
            actingSigner.role === 'signer' &&
            envelope.status !== 'completed' &&
            signPermission.allowed &&
            activeSignerFormFields.length > 0 && (
              <div
                data-testid="signer-section-form-panel"
                className="bg-teal-50/45 border-b border-teal-200/80 px-3 sm:px-4 py-2.5 shrink-0"
              >
                <button
                  type="button"
                  onClick={() => setSignerFormExpanded((prev) => !prev)}
                  className="w-full flex items-center justify-between gap-2 text-right cursor-pointer"
                >
                  <div className="flex items-center gap-2 text-xs font-bold text-[#0F766E]">
                    <ClipboardList className="h-4 w-4 shrink-0" />
                    <span>حقول قسمك المطلوب تعبئتها ({actingSigner.name})</span>
                    {actingCompletion.missingFormFields.length > 0 ? (
                      <span className="text-[11px] font-semibold text-amber-800">
                        · {actingCompletion.missingFormFields.length} مطلوب
                      </span>
                    ) : (
                      <span className="text-[11px] font-semibold text-emerald-700">· مكتمل</span>
                    )}
                  </div>
                  {signerFormExpanded ? (
                    <ChevronUp className="h-4 w-4 text-slate-500 shrink-0" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-slate-500 shrink-0" />
                  )}
                </button>

                {signerFormExpanded && (
                  <div className="mt-2.5 grid grid-cols-1 md:grid-cols-2 gap-3 max-h-[34vh] overflow-y-auto pt-1">
                    {activeSignerFormFields.map((fieldDef) => (
                      <DynamicFormFieldInput
                        key={fieldDef.key}
                        variable={fieldDef}
                        value={envelope.templateVariables?.[fieldDef.key] ?? ''}
                        onChange={(val) => handleTemplateVariableChange(fieldDef.key, val)}
                        departments={departments}
                        idPrefix="sign-var"
                      />
                    ))}
                  </div>
                )}
              </div>
            )}

          {/* Document Canvas OR Paperless Sheet Approval Container */}
          <div ref={canvasViewportRef} className="flex-1 overflow-auto min-h-0">
            {loadingPages ? (
              <div className="h-full min-h-[320px] flex flex-col items-center justify-center gap-2 p-6 text-center text-slate-600">
                <div className="h-7 w-7 rounded-full border-2 border-[#0F766E] border-t-transparent animate-spin" />
                <div className="text-xs font-semibold">جاري تحميل صفحات المستند من السحابة...</div>
              </div>
            ) : paperlessRequestMode ? (
              <SheetRequestApprovalView
                envelope={envelope}
                variablesDef={activeTemplateVariablesDef}
                departments={departments}
                actingSigner={actingSigner}
                activeSignerFormFields={activeSignerFormFields}
                signPermission={signPermission}
                effectiveDelegation={effectiveDelegation}
                missingRequiredFormFields={actingCompletion.missingFormFields}
                signingAlert={signingAlert}
                onChangeVariable={handleTemplateVariableChange}
                onQuickApproveAndSign={() => handleQuickApproveSheetTurn()}
                onOpenReturnOrReject={() => {
                  setReturnAction('returned');
                  setReturnModalOpen(true);
                }}
                onGoToProfile={onGoToProfile}
              />
            ) : currentPage ? (
              <DocumentCanvas
                page={currentPage}
                envelopeTitle={envelope.title}
                referenceNumber={envelope.referenceNumber}
                templateVariables={envelope.templateVariables}
                fields={envelope.fields}
                signers={envelope.signers}
                zoom={zoom}
                mode={mode}
                canEdit={canEditPlacements}
                selectedFieldId={canEditPlacements ? selectedFieldId : null}
                activeSignerId={signPermission.allowed ? actingSigner?.id : null}
                onSelectField={(id) => {
                  if (!canEditPlacements) return;
                  setSelectedFieldId(id);
                  if (id) setInspectorTab('properties');
                }}
                onUpdateField={handleUpdateField}
                onDeleteField={canEditPlacements ? handleDeleteField : undefined}
                onClickFieldToSign={handleClickFieldInSignMode}
              />
            ) : (
              <div className="h-full min-h-[280px] flex flex-col items-center justify-center gap-2 p-6 text-center text-slate-500 text-xs">
                <div>لا توجد صفحات معروضة لهذا المستند حالياً.</div>
              </div>
            )}
          </div>

          {/* Sticky Mobile Bottom Signing Action Bar (Canvas mode only) */}
          {mode === 'sign' &&
            !paperlessRequestMode &&
            actingSigner &&
            actingSigner.role === 'signer' &&
            envelope.status !== 'completed' &&
            signPermission.allowed && (
              <div className="sm:hidden bg-white border-t border-slate-200 px-3 py-2.5 flex items-center gap-2 shrink-0 shadow-[0_-2px_10px_rgba(15,23,42,0.06)]">
                <button
                  type="button"
                  onClick={() => {
                    setReturnAction('returned');
                    setReturnModalOpen(true);
                  }}
                  className="inline-flex items-center justify-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-semibold text-rose-700 cursor-pointer shrink-0"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>إرجاع</span>
                </button>

                <button
                  type="button"
                  disabled={!actingCompletion.canFinalizeTurn}
                  onClick={handleFinalizeSignerTurn}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0F766E] px-3 py-2.5 text-xs font-bold text-white hover:bg-[#0D5C56] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                >
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>
                    اعتماد التوقيع وإنهاء دوري ({actingCompletion.completedFields}/
                    {actingCompletion.totalFields})
                  </span>
                </button>
              </div>
            )}
        </section>

        {/* LEFT PANE (RTL End): Precision Size/Position Inspector, Notes, & Audit Timeline */}
        <aside
          className={`${
            mobilePane === 'inspector' ? 'flex flex-1' : 'hidden'
          } lg:flex lg:flex-none w-full lg:w-[310px] xl:w-[330px] bg-white lg:border-r border-slate-200 flex-col overflow-hidden shrink-0`}
        >
          <div
            className={`grid ${
              canEditPlacements ? 'grid-cols-3' : 'grid-cols-2'
            } border-b border-slate-200 bg-slate-50/70 text-xs font-semibold`}
          >
            {canEditPlacements && (
              <button
                type="button"
                onClick={() => setInspectorTab('properties')}
                className={`py-3 border-b-2 transition-colors cursor-pointer ${
                  inspectorTab === 'properties'
                    ? 'border-[#0F766E] text-[#0F766E] bg-white'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                الموضع والحجم
              </button>
            )}
            <button
              type="button"
              onClick={() => setInspectorTab('notes')}
              className={`py-3 border-b-2 transition-colors cursor-pointer ${
                inspectorTab === 'notes'
                  ? 'border-[#0F766E] text-[#0F766E] bg-white'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              الملاحظات ({envelope.notes.length})
            </button>
            <button
              type="button"
              onClick={() => setInspectorTab('timeline')}
              className={`py-3 border-b-2 transition-colors cursor-pointer ${
                inspectorTab === 'timeline'
                  ? 'border-[#0F766E] text-[#0F766E] bg-white'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              الأحداث ({envelope.events.length})
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4">
            {/* TAB 1: Exact Position & Size Controls (ONLY for Admin or Draft Creator in Prepare mode) */}
            {canEditPlacements &&
              inspectorTab === 'properties' &&
              (selectedField ? (
                <div className="space-y-5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold text-slate-900">التحكم بمكان وحجم التوقيع</h3>
                    {!selectedField.value && (
                      <button
                        type="button"
                        onClick={() => handleDeleteField(selectedField.id)}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-600 hover:underline cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" />
                        <span>حذف الحقل</span>
                      </button>
                    )}
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="insp-signer"
                      className="block text-[11px] font-semibold text-slate-600"
                    >
                      الموقّع المسؤول عن هذا الحقل
                    </label>
                    <select
                      id="insp-signer"
                      value={selectedField.signerId}
                      onChange={(e) =>
                        handleUpdateField(selectedField.id, { signerId: e.target.value })
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium text-slate-900 focus:border-[#0F766E] focus:outline-none"
                    >
                      {signersOnly.map((s) => (
                        <option key={s.id} value={s.id}>
                          #{s.order} — {s.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="insp-label"
                      className="block text-[11px] font-semibold text-slate-600"
                    >
                      تسمية الحقل
                    </label>
                    <input
                      id="insp-label"
                      type="text"
                      value={selectedField.label}
                      onChange={(e) =>
                        handleUpdateField(selectedField.id, { label: e.target.value })
                      }
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#0F766E] focus:outline-none"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="text-[11px] font-semibold text-slate-600">
                      أحجام سريعة لحقل التوقيع
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {SIZE_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() =>
                            handleUpdateField(selectedField.id, {
                              width: preset.width,
                              height: preset.height,
                            })
                          }
                          className="rounded-md border border-slate-200 bg-slate-50 py-1.5 text-xs font-semibold text-slate-700 hover:border-[#0F766E] hover:text-[#0F766E] cursor-pointer"
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-3 pt-2 border-t border-slate-200">
                    <div className="text-[11px] font-bold text-slate-800">الأبعاد (الحجم)</div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <label htmlFor="insp-width" className="text-slate-600">
                          العرض (%)
                        </label>
                        <span className="font-mono tabular-nums text-slate-900 font-semibold">
                          {Math.round(selectedField.width)}% (
                          {Math.round((selectedField.width / 100) * (currentPage?.width || 794))}px)
                        </span>
                      </div>
                      <input
                        id="insp-width"
                        type="range"
                        min={8}
                        max={65}
                        step={1}
                        value={Math.round(selectedField.width)}
                        onChange={(e) =>
                          handleUpdateField(selectedField.id, { width: Number(e.target.value) })
                        }
                        className="w-full accent-[#0F766E] cursor-pointer"
                      />
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <label htmlFor="insp-height" className="text-slate-600">
                          الارتفاع (%)
                        </label>
                        <span className="font-mono tabular-nums text-slate-900 font-semibold">
                          {Math.round(selectedField.height)}% (
                          {Math.round((selectedField.height / 100) * (currentPage?.height || 1123))}
                          px)
                        </span>
                      </div>
                      <input
                        id="insp-height"
                        type="range"
                        min={4}
                        max={30}
                        step={0.5}
                        value={selectedField.height}
                        onChange={(e) =>
                          handleUpdateField(selectedField.id, { height: Number(e.target.value) })
                        }
                        className="w-full accent-[#0F766E] cursor-pointer"
                      />
                    </div>
                  </div>

                  <div className="space-y-3 pt-2 border-t border-slate-200">
                    <div className="text-[11px] font-bold text-slate-800">الموضع على الصفحة</div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div className="space-y-1">
                        <label htmlFor="insp-x" className="block text-[11px] text-slate-600">
                          المحور الأفقي X (%)
                        </label>
                        <input
                          id="insp-x"
                          type="number"
                          min={0}
                          max={92}
                          step={1}
                          value={Math.round(selectedField.x)}
                          onChange={(e) =>
                            handleUpdateField(selectedField.id, { x: Number(e.target.value) })
                          }
                          className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-mono tabular-nums text-slate-900 focus:border-[#0F766E] focus:outline-none"
                        />
                      </div>
                      <div className="space-y-1">
                        <label htmlFor="insp-y" className="block text-[11px] text-slate-600">
                          المحور العمودي Y (%)
                        </label>
                        <input
                          id="insp-y"
                          type="number"
                          min={0}
                          max={96}
                          step={1}
                          value={Math.round(selectedField.y)}
                          onChange={(e) =>
                            handleUpdateField(selectedField.id, { y: Number(e.target.value) })
                          }
                          className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-mono tabular-nums text-slate-900 focus:border-[#0F766E] focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="text-[11px] text-slate-600">محاذاة سريعة</div>
                      <div className="grid grid-cols-3 gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            handleUpdateField(selectedField.id, {
                              x: 100 - selectedField.width - 6,
                            })
                          }
                          className="inline-flex items-center justify-center gap-1 rounded border border-slate-200 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          <AlignRight className="h-3.5 w-3.5" />
                          <span>يمين</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleUpdateField(selectedField.id, {
                              x: (100 - selectedField.width) / 2,
                            })
                          }
                          className="inline-flex items-center justify-center gap-1 rounded border border-slate-200 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          <AlignCenterHorizontal className="h-3.5 w-3.5" />
                          <span>وسط</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleUpdateField(selectedField.id, { x: 6 })}
                          className="inline-flex items-center justify-center gap-1 rounded border border-slate-200 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          <AlignLeft className="h-3.5 w-3.5" />
                          <span>يسار</span>
                        </button>
                      </div>
                    </div>
                  </div>

                  {(selectedField.type === 'signature' || selectedField.type === 'stamp') &&
                    (() => {
                      const resolvedCap = resolveSignatureCaptionSettings(
                        selectedField.captionSettings
                      );
                      const ownerSigner = envelope.signers.find(
                        (s) => s.id === selectedField.signerId
                      );
                      const updateCaption = (patch: Partial<SignatureCaptionSettings>) => {
                        const nextCap = resolveSignatureCaptionSettings({
                          ...resolvedCap,
                          ...patch,
                        });
                        handleUpdateField(selectedField.id, { captionSettings: nextCap });
                      };
                      const applyCaptionToAll = () => {
                        const updatedFields = envelope.fields.map((f) =>
                          f.type === 'signature' || f.type === 'stamp'
                            ? { ...f, captionSettings: resolvedCap }
                            : f
                        );
                        mutateEnvelope({ fields: updatedFields });
                      };
                      const previewText = buildSignatureCaptionText({
                        settings: resolvedCap,
                        signerName:
                          selectedField.appliedByName || ownerSigner?.name || 'اسم الموقّع',
                        roleTitle: ownerSigner?.roleTitle,
                        onBehalfOfName: selectedField.onBehalfOfName,
                        signedAt: selectedField.signedAt || new Date().toISOString(),
                      });

                      return (
                        <div className="space-y-2.5 pt-2 border-t border-slate-200">
                          <div className="flex items-center justify-between gap-2">
                            <div className="text-[11px] font-bold text-slate-800">
                              النص أسفل التوقيع
                            </div>
                            <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={resolvedCap.enabled}
                                onChange={(e) => updateCaption({ enabled: e.target.checked })}
                                className="accent-[#0F766E]"
                              />
                              <span>{resolvedCap.enabled ? 'إظهار' : 'إخفاء'}</span>
                            </label>
                          </div>

                          {resolvedCap.enabled && (
                            <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-700">
                              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={resolvedCap.showName}
                                  onChange={(e) => updateCaption({ showName: e.target.checked })}
                                  className="accent-[#0F766E]"
                                />
                                <span>الاسم</span>
                              </label>
                              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={Boolean(resolvedCap.showRoleTitle)}
                                  onChange={(e) =>
                                    updateCaption({ showRoleTitle: e.target.checked })
                                  }
                                  className="accent-[#0F766E]"
                                />
                                <span>المسمى الوظيفي</span>
                              </label>
                              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={resolvedCap.showDate}
                                  onChange={(e) => updateCaption({ showDate: e.target.checked })}
                                  className="accent-[#0F766E]"
                                />
                                <span>التاريخ (ميلادي)</span>
                              </label>
                              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={resolvedCap.showTime}
                                  onChange={(e) => updateCaption({ showTime: e.target.checked })}
                                  className="accent-[#0F766E]"
                                />
                                <span>الوقت</span>
                              </label>
                            </div>
                          )}

                          <div className="rounded-md bg-slate-50 border border-slate-200 px-2.5 py-1.5 text-[10px] text-slate-600 truncate">
                            {previewText || 'مخفي — سيظهر التوقيع فقط بدون نص أسفله'}
                          </div>

                          <button
                            type="button"
                            onClick={applyCaptionToAll}
                            className="w-full rounded-md border border-slate-200 bg-white hover:border-[#0F766E] hover:text-[#0F766E] py-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer"
                          >
                            تطبيق هذا الإعداد على جميع التوقيعات بالمستند
                          </button>
                        </div>
                      );
                    })()}
                </div>
              ) : (
                <div className="py-12 text-center space-y-2">
                  <Sliders className="h-8 w-8 text-slate-300 mx-auto" />
                  <div className="text-xs font-semibold text-slate-700">
                    اختر حقل توقيع من المستند
                  </div>
                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    اضغط على أي مربع توقيع على المستند أو أدرج حقلاً جديداً للتحكم الدقيق بمكانه
                    وأبعاده.
                  </p>
                </div>
              ))}

            {/* TAB 2: Notes */}
            {inspectorTab === 'notes' && (
              <div className="space-y-4">
                <form
                  onSubmit={handleAddNote}
                  className="space-y-2.5 pb-4 border-b border-slate-200"
                >
                  <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setNoteType('file_note')}
                      className={`rounded py-1.5 font-semibold cursor-pointer ${
                        noteType === 'file_note'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600'
                      }`}
                    >
                      ملاحظة على الملف
                    </button>
                    <button
                      type="button"
                      onClick={() => setNoteType('fyi_note')}
                      className={`rounded py-1.5 font-semibold cursor-pointer ${
                        noteType === 'fyi_note'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600'
                      }`}
                    >
                      ملاحظة للاطلاع
                    </button>
                  </div>

                  <textarea
                    rows={3}
                    aria-label="نص الملاحظة"
                    value={noteContent}
                    onChange={(e) => setNoteContent(e.target.value)}
                    placeholder={
                      noteType === 'fyi_note'
                        ? 'اكتب ملاحظة للاطلاع والمراجعة...'
                        : 'اكتب ملاحظة توضيحية على الملف...'
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-[#0F766E] focus:outline-none"
                  />

                  <button
                    type="submit"
                    disabled={!noteContent.trim()}
                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0F766E] py-2 text-xs font-semibold text-white hover:bg-[#0D5C56] disabled:opacity-45 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>
                      {noteType === 'fyi_note' ? 'إضافة ملاحظة للاطلاع' : 'إضافة ملاحظة على الملف'}
                    </span>
                  </button>
                </form>

                {envelope.notes.length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-500">
                    لا توجد ملاحظات مضافة على هذا المستند بعد.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {envelope.notes.map((note) => (
                      <div
                        key={note.id}
                        className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span
                            className={`font-bold ${
                              note.type === 'fyi_note' ? 'text-amber-800' : 'text-[#0F766E]'
                            }`}
                          >
                            {note.type === 'fyi_note' ? 'ملاحظة للاطلاع' : 'ملاحظة على الملف'}
                          </span>
                          <span className="font-mono text-[10px] tabular-nums text-slate-500">
                            {formatArabicDateTime(note.createdAt)}
                          </span>
                        </div>
                        <p className="text-xs leading-relaxed text-slate-800">{note.content}</p>
                        <div className="flex items-center justify-between pt-1 text-[11px] text-slate-500">
                          <span>بواسطة: {note.authorName}</span>
                          {note.type === 'fyi_note' && (
                            <button
                              type="button"
                              onClick={() => handleAcknowledgeNote(note.id)}
                              className="font-semibold text-[#0F766E] hover:underline cursor-pointer"
                            >
                              {note.acknowledgedBy.length > 0
                                ? `تم الاطلاع (${note.acknowledgedBy.length})`
                                : 'تأكيد الاطلاع'}
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* TAB 3: Live Audit Timeline */}
            {inspectorTab === 'timeline' && (
              <div className="space-y-3">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                  <Clock className="h-3.5 w-3.5 text-[#0F766E]" />
                  <span>تسلسل الأحداث بالتاريخ والوقت</span>
                </div>
                <AuditTimelineList events={envelope.events} />
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* Signature / Text Pad Modal (Used for External Guest Signatures & Initials/Text Fields) */}
      <SignaturePadModal
        isOpen={Boolean(padTargetField) || sheetExternalSignModal}
        signerName={actingSigner?.name || ''}
        fieldLabel={padTargetField?.label || 'التوقيع الإلكتروني لاعتماد الطلب'}
        fieldType={padTargetField?.type || 'signature'}
        onClose={() => {
          setPadTargetField(null);
          setSheetExternalSignModal(false);
        }}
        onConfirm={(val) => {
          if (sheetExternalSignModal) {
            setSheetExternalSignModal(false);
            handleQuickApproveSheetTurn(val);
            return;
          }
          if (padTargetField) {
            applyFieldValue(padTargetField, val, {
              appliedByName: effectiveDelegation.effectiveMember?.name || actingSigner?.name,
              onBehalfOfName: effectiveDelegation.isDelegated ? actingSigner?.name : undefined,
            });
          }
          setPadTargetField(null);
        }}
      />

      {/* Authorized Official Stamp Picker Modal */}
      {stampTargetField && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="stamp-picker-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <div className="w-full max-w-lg rounded-xl bg-white border border-slate-200 shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <div>
                <h3 id="stamp-picker-title" className="text-base font-bold text-slate-900">
                  اختيار الختم الرسمي المصرح به
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  تظهر فقط الأختام المرتبطة بصلاحية إدارتك ودورك الوظيفي ({actingSigner?.name}).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setStampTargetField(null)}
                aria-label="إغلاق نافذة الأختام"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-5 space-y-3 max-h-[65vh] overflow-y-auto">
              {authorizedStamps.length === 0 ? (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>
                    لا توجد أختام رسمية مصرح بها لصلاحية هذا الموقّع حالياً. يرجى مراجعة مدير النظام
                    لتخصيص صلاحية الختم للإدارة.
                  </span>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {authorizedStamps.map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => {
                        applyFieldValue(stampTargetField, st.imageUrl, {
                          appliedByName:
                            effectiveDelegation.effectiveMember?.name || actingSigner?.name,
                          onBehalfOfName: effectiveDelegation.isDelegated
                            ? actingSigner?.name
                            : undefined,
                          stampName: st.name,
                        });
                        setStampTargetField(null);
                      }}
                      className="rounded-xl border border-slate-200 hover:border-[#0F766E] hover:bg-teal-50/40 p-4 text-right space-y-2.5 transition-colors cursor-pointer"
                    >
                      <div className="bg-white rounded-lg border border-slate-100 p-2 flex items-center justify-center">
                        <img src={st.imageUrl} alt={st.name} className="max-h-16 object-contain" />
                      </div>
                      <div>
                        <div className="text-xs font-bold text-slate-900">{st.name}</div>
                        <div className="text-[11px] text-slate-500">{st.departmentName || 'عام'}</div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Return for Revision / Reject Modal */}
      {returnModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="return-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <div className="w-full max-w-md rounded-xl bg-white border border-slate-200 shadow-xl p-6 space-y-4">
            <h3 id="return-modal-title" className="text-base font-bold text-slate-900">
              إرجاع المعاملة للتعديل أو رفضها
            </h3>

            <form onSubmit={handleConfirmReturnOrReject} className="space-y-4">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setReturnAction('returned')}
                  className={`rounded-lg border p-3 text-xs font-semibold cursor-pointer ${
                    returnAction === 'returned'
                      ? 'border-orange-500 bg-orange-50 text-orange-900'
                      : 'border-slate-200 text-slate-600'
                  }`}
                >
                  إرجاع للمنشئ للتعديل
                </button>
                <button
                  type="button"
                  onClick={() => setReturnAction('rejected')}
                  className={`rounded-lg border p-3 text-xs font-semibold cursor-pointer ${
                    returnAction === 'rejected'
                      ? 'border-rose-500 bg-rose-50 text-rose-900'
                      : 'border-slate-200 text-slate-600'
                  }`}
                >
                  رفض المعاملة نهائياً
                </button>
              </div>

              <div className="space-y-1">
                <label htmlFor="return-reason-input" className="block text-xs font-semibold text-slate-700">
                  سبب الإجراء (إلزامي ويُحفظ في سجل الأحداث)
                </label>
                <textarea
                  id="return-reason-input"
                  required
                  rows={3}
                  value={returnReasonText}
                  onChange={(e) => setReturnReasonText(e.target.value)}
                  placeholder={
                    returnAction === 'returned'
                      ? 'مثال: يرجى تعديل قيمة الضريبة في البند الثاني وإعادة الإرسال...'
                      : 'مثال: تم إلغاء الطلب لعدم مطابقة شروط الميزانية...'
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-[#0F766E] focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setReturnModalOpen(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={!returnReasonText.trim()}
                  className={`rounded-lg px-4 py-2 text-xs font-semibold text-white disabled:opacity-45 cursor-pointer ${
                    returnAction === 'rejected'
                      ? 'bg-rose-600 hover:bg-rose-700'
                      : 'bg-orange-600 hover:bg-orange-700'
                  }`}
                >
                  {returnAction === 'rejected' ? 'تأكيد الرفض النهائي' : 'تأكيد الإرجاع للتعديل'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Draft Confirmation Modal */}
      {confirmDeleteOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="studio-delete-draft-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <div className="w-full max-w-md rounded-xl bg-white border border-slate-200 p-6 space-y-4">
            <h3 id="studio-delete-draft-title" className="text-base font-bold text-slate-900">
              حذف المسودة
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              هل أنت متأكد من حذف المسودة «<strong>{envelope.title}</strong>» نهائياً؟
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteOpen(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmDeleteOpen(false);
                  onDeleteDraft(envelope);
                }}
                className="rounded-lg bg-rose-600 hover:bg-rose-700 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                حذف المسودة
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
