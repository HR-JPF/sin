export type EnvelopeStatus = 'draft' | 'in_progress' | 'returned' | 'rejected' | 'completed';

export type SignerRole = 'signer' | 'cc';

export type SignerStatus = 'waiting' | 'active' | 'signed' | 'acknowledged';

export type FieldType = 'signature' | 'stamp' | 'initials' | 'date' | 'text';

export type DocumentSourceType = 'pdf' | 'image' | 'template' | 'docx';

export type NoteType = 'file_note' | 'fyi_note';

export type UserRole = 'admin' | 'manager' | 'supervisor' | 'employee';

export type EnvelopeVisibilityScope = 'own' | 'department' | 'all';

export type MemberAccountStatus = 'invited' | 'active' | 'suspended';

export type InviteVerificationMode = 'random_code' | 'phone_last4';

export type SignatureApprovalStatus = 'unregistered' | 'pending_approval' | 'approved';

export type SlaState = 'on_track' | 'at_risk' | 'overdue' | 'none';

export type AuditEventType =
  | 'created'
  | 'fields_updated'
  | 'dispatched'
  | 'whatsapp_sent'
  | 'note_added'
  | 'viewed'
  | 'signed'
  | 'acknowledged'
  | 'returned'
  | 'rejected'
  | 'resubmitted'
  | 'completed';

export type ResizeHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

export interface Department {
  id: string;
  orgId: string;
  name: string;
  code: string;
  managerName?: string;
  description?: string;
  createdAt: string;
  updatedAt: string;
}

export interface UserProfile {
  uid: string;
  orgId: string;
  name: string;
  email?: string;
  phone?: string;
  roleTitle?: string;
  employeeNumber?: string;
  departmentId: string;
  departmentName: string;
  role: UserRole;
  envelopeVisibility?: EnvelopeVisibilityScope;
  canCreateEnvelopes?: boolean;
  canManageTemplates?: boolean;
  canManageWorkflows?: boolean;
  canManageMembers?: boolean;
  accountStatus?: MemberAccountStatus;
  mustChangePassword?: boolean;
  passwordChangedAt?: string;
  inviteToken?: string;
  signatureDeclarationAcceptedAt?: string;
  signatureStatus: SignatureApprovalStatus;
  approvedSignatureUrl?: string;
  pendingSignatureUrl?: string;
  delegationActive?: boolean;
  delegateUid?: string;
  delegateName?: string;
  delegationStart?: string;
  delegationEnd?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DirectoryMember {
  memberId: string;
  orgId: string;
  uid?: string;
  name: string;
  roleTitle: string;
  employeeNumber?: string;
  departmentId: string;
  departmentName: string;
  role: UserRole;
  envelopeVisibility?: EnvelopeVisibilityScope;
  canCreateEnvelopes?: boolean;
  canManageTemplates?: boolean;
  canManageWorkflows?: boolean;
  canManageMembers?: boolean;
  accountStatus?: MemberAccountStatus;
  mustChangePassword?: boolean;
  signatureStatus: SignatureApprovalStatus;
  approvedSignatureUrl?: string;
  delegationActive?: boolean;
  delegateMemberId?: string;
  delegateName?: string;
  delegationStart?: string;
  delegationEnd?: string;
  phone?: string; // admin/local convenience only; never written to Firestore /directory
  email?: string; // admin/local convenience only; never written to Firestore /directory
  updatedAt: string;
}

export interface MemberInvitation {
  token: string;
  orgId: string;
  memberId: string;
  memberName: string;
  roleTitle: string;
  departmentId: string;
  departmentName: string;
  role: UserRole;
  verificationMode: InviteVerificationMode;
  verificationHash: string;
  status: 'pending' | 'accepted' | 'revoked';
  expiresAt: string;
  usedByUid?: string;
  createdByUid: string;
  createdAt: string;
  updatedAt: string;
}

export interface MemberAdminInviteMeta {
  memberId: string;
  orgId: string;
  phone?: string;
  email?: string;
  tempPassword?: string;
  inviteToken?: string;
  verificationMode?: InviteVerificationMode;
  plainVerificationCode?: string;
  expiresAt?: string;
  status: 'pending' | 'accepted' | 'revoked';
  updatedAt: string;
}

export interface OfficialStamp {
  id: string;
  orgId: string;
  name: string;
  departmentId?: string;
  departmentName?: string;
  imageUrl: string;
  allowedRoles: UserRole[];
  allowedMemberIds?: string[];
  createdAt: string;
  updatedAt: string;
}

export interface SignatureChangeRequest {
  id: string;
  orgId: string;
  userId: string;
  userName: string;
  departmentName?: string;
  requestType: 'initial' | 'change';
  proposedSignatureUrl: string;
  reason?: string;
  status: 'pending' | 'approved' | 'rejected';
  adminNote?: string;
  reviewedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SignatureCaptionSettings {
  enabled: boolean;
  showName: boolean;
  showRoleTitle?: boolean;
  showDate: boolean;
  showTime: boolean;
}

export interface ApprovalWorkflowStep {
  order: number;
  memberId: string;
  name: string;
  roleTitle: string;
  departmentName: string;
  role: SignerRole;
  includeStamp?: boolean;
  includeDate?: boolean;
  defaultPage?: number;
  defaultX?: number;
  defaultY?: number;
  defaultWidth?: number;
  defaultHeight?: number;
  captionSettings?: SignatureCaptionSettings;
}

export interface ApprovalWorkflow {
  id: string;
  orgId: string;
  name: string;
  departmentId?: string;
  departmentName?: string;
  description?: string;
  enforceSequence: boolean;
  steps: ApprovalWorkflowStep[];
  createdByUid: string;
  createdAt: string;
  updatedAt: string;
}

export interface VerificationSignerSummary {
  order: number;
  name: string;
  roleTitle: string;
  department: string;
  role: SignerRole;
  status: SignerStatus;
  signedAt?: string;
  onBehalfOfName?: string;
  signedByDelegateName?: string;
}

export interface VerificationRecord {
  verificationCode: string;
  referenceNumber: string;
  title: string;
  status: EnvelopeStatus;
  organizationName: string;
  signersSummary: VerificationSignerSummary[];
  completedAt?: string;
  updatedAt: string;
}

export type TemplateFieldInputType =
  | 'text'
  | 'textarea'
  | 'number'
  | 'select'
  | 'yes_no'
  | 'department_select';

export type TemplateFieldOwner = 'creator' | 'signer_1' | 'signer_2' | 'signer_3' | 'any';

export type TemplateLayoutType = 'editorial' | 'tabular';

export type TabularSectionId = 'entity_info' | 'dept_manager' | 'financial_manager' | 'ceo';

export interface TabularFieldPlacement {
  signerOrder: number;
  type: FieldType;
  x: number;
  y: number;
  width: number;
  height: number;
  label: string;
}

export interface TabularTemplateConfig {
  formKind: 'financial_commitment' | 'sheet_grid';
  originalCopyLabel: string;
  ccCopyLabel: string;
  defaultSignersMeta: Array<{
    order: number;
    sectionTitle: string;
    defaultName: string;
    roleTitle: string;
  }>;
  defaultFieldPlacements: TabularFieldPlacement[];
}

export type PdfExportVariant = 'clean_signed' | 'full_with_report' | 'both';

export interface DocumentPage {
  pageNumber: number;
  width: number; // intrinsic px reference (e.g. 794 for A4 @ 96dpi)
  height: number; // intrinsic px reference (e.g. 1123 for A4 @ 96dpi)
  imageUrl?: string; // rasterized PDF page or uploaded image data URL
  templateSnapshot?: {
    title: string;
    refCode: string;
    companyName: string;
    dateLabel: string;
    paragraphs: Array<{ heading?: string; body: string }>;
    footerNote?: string;
    layoutType?: TemplateLayoutType;
    tabularConfig?: TabularTemplateConfig;
    fieldDefinitions?: TemplateVariable[];
  };
}

export interface Signer {
  id: string;
  memberId?: string;
  isExternal?: boolean;
  name: string;
  roleTitle: string;
  department: string;
  phone: string;
  email?: string;
  role: SignerRole;
  order: number; // 1..N for signers, 0 for cc
  color: string;
  status: SignerStatus;
  signedAt?: string;
  signatureDataUrl?: string;
  signedByDelegateMemberId?: string;
  signedByDelegateName?: string;
  onBehalfOfName?: string;
}

export interface SignatureField {
  id: string;
  signerId: string;
  type: FieldType;
  page: number; // 1-indexed
  x: number; // percentage 0..100 from left of document
  y: number; // percentage 0..100 from top of document
  width: number; // percentage 8..70 of page width
  height: number; // percentage 3.5..35 of page height
  label: string;
  required: boolean;
  value?: string; // data URL for signature/stamp, or text/date string
  signedAt?: string;
  appliedByName?: string;
  onBehalfOfName?: string;
  stampName?: string;
  captionSettings?: SignatureCaptionSettings;
}

export interface DocumentNote {
  id: string;
  type: NoteType;
  authorName: string;
  content: string;
  createdAt: string;
  page?: number;
  acknowledgedBy: Array<{
    signerId: string;
    name: string;
    at: string;
  }>;
}

export interface AuditEvent {
  id: string;
  type: AuditEventType;
  actorName: string;
  actorRole?: string;
  timestamp: string;
  details: string;
  channel?: 'platform' | 'whatsapp_web' | 'whatsapp_api';
}

export interface Envelope {
  id: string;
  orgId?: string;
  referenceNumber: string;
  verificationCode: string;
  title: string;
  sourceType: DocumentSourceType;
  fileName: string;
  templateId?: string;
  templateVariables?: Record<string, string>;
  pages: DocumentPage[];
  status: EnvelopeStatus;
  enforceSequence: boolean;
  slaHours?: number;
  dueAt?: string;
  returnReason?: string;
  createdByUid?: string;
  createdBy: string;
  departmentIds?: string[];
  participantUids?: string[];
  createdAt: string;
  updatedAt: string;
  signers: Signer[];
  fields: SignatureField[];
  notes: DocumentNote[];
  events: AuditEvent[];
}

export interface TemplateVariable {
  key: string;
  label: string;
  defaultValue: string;
  inputType?: TemplateFieldInputType;
  options?: string[];
  filledBy?: TemplateFieldOwner;
  required?: boolean;
  locked?: boolean;
  sectionId?: TabularSectionId;
  placeholder?: string;
  suffix?: string;
}

export interface TemplateSection {
  heading?: string;
  body: string;
}

export interface WordTemplate {
  id: string;
  orgId?: string;
  title: string;
  category: string;
  description: string;
  refCode: string;
  companyName: string;
  updatedAt: string;
  sourceType: 'builtin' | 'custom' | 'docx';
  layoutType?: TemplateLayoutType;
  defaultWorkflowId?: string;
  tabularConfig?: TabularTemplateConfig;
  variables: TemplateVariable[];
  sections: TemplateSection[];
  footerNote?: string;
  createdByUid?: string;
}

export interface WhatsAppLog {
  id: string;
  orgId?: string;
  envelopeId: string;
  envelopeTitle: string;
  recipientName: string;
  phone: string;
  channel: 'whatsapp_web' | 'whatsapp_api' | 'webhook';
  status: 'sent' | 'opened_web' | 'preview_ready' | 'failed';
  message: string;
  waWebUrl: string;
  createdByUid?: string;
  timestamp: string;
}

export interface WhatsAppServerStatus {
  cloudApiConfigured: boolean;
  webhookConfigured: boolean;
  whatsappWebAvailable: boolean;
}

export type SystemNotificationKind =
  | 'turn_ready'
  | 'envelope_completed'
  | 'envelope_returned'
  | 'envelope_rejected';

export interface SystemNotification {
  id: string;
  orgId: string;
  recipientUid: string;
  recipientName: string;
  envelopeId: string;
  referenceNumber: string;
  envelopeTitle: string;
  title: string;
  body: string;
  kind: SystemNotificationKind;
  actorName: string;
  read: boolean;
  readAt?: string;
  createdByUid: string;
  createdAt: string;
}
