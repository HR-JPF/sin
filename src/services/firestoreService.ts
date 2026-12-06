import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import type { User as FirebaseUser } from 'firebase/auth';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  handleFirestoreError,
  OperationType,
  ORG_ID,
  ORG_NAME,
  provisionAuthUserWithSecondaryApp,
} from '../firebase';
import type {
  ApprovalWorkflow,
  Department,
  DirectoryMember,
  DocumentPage,
  Envelope,
  InviteVerificationMode,
  MemberAdminInviteMeta,
  MemberInvitation,
  OfficialStamp,
  SignatureChangeRequest,
  UserProfile,
  VerificationRecord,
  WhatsAppLog,
  WordTemplate,
} from '../types';
import {
  DEFAULT_FINANCIAL_COMMITMENT_TEMPLATE,
  DEFAULT_FINANCIAL_COMMITMENT_WORKFLOW,
  INITIAL_APPROVAL_WORKFLOWS,
  INITIAL_DEPARTMENTS,
  INITIAL_DIRECTORY,
  INITIAL_ENVELOPES,
  INITIAL_SIGNATURE_REQUESTS,
  INITIAL_STAMPS,
  INITIAL_TEMPLATES,
} from '../data/seedData';
import {
  buildVerificationRecord,
  canUserManageMembers,
  extractPhoneLast4,
  generateActivationCode,
  generateInviteToken,
  generateTemporaryPassword,
  hashInviteVerificationCode,
} from '../utils/workflow';

function tsToIso(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string') return val;
  if (val && typeof val === 'object' && 'seconds' in val) {
    return new Date((val as { seconds: number }).seconds * 1000).toISOString();
  }
  return new Date().toISOString();
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

/**
 * Ensures the signed-in Firebase user has a `/users/{uid}` profile and `/directory/{uid}` entry.
 * If they are the bootstrapped admin and the organization is empty, seeds baseline departments,
 * stamps, directory, templates, and approval workflows.
 */
export async function bootstrapSignedInUser(fbUser: FirebaseUser): Promise<UserProfile> {
  const uid = fbUser.uid;
  const email = fbUser.email || '';
  const isBootstrapped = email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();

  const userRef = doc(db, 'users', uid);
  let snap;
  try {
    snap = await getDoc(userRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `users/${uid}`);
  }

  let profile: UserProfile;
  if (snap.exists()) {
    const d = snap.data();
    profile = {
      uid: d.uid,
      orgId: d.orgId || ORG_ID,
      name: d.name || fbUser.displayName || 'موظف',
      email: d.email,
      phone: d.phone,
      roleTitle: d.roleTitle || 'عضو فريق',
      employeeNumber: d.employeeNumber,
      departmentId: d.departmentId || 'dept-ops',
      departmentName: d.departmentName || 'العمليات وتقنية المعلومات',
      role: isBootstrapped ? 'admin' : d.role || 'employee',
      canManageMembers: isBootstrapped ? true : Boolean(d.canManageMembers),
      accountStatus: d.accountStatus || 'active',
      mustChangePassword: Boolean(d.mustChangePassword),
      passwordChangedAt: d.passwordChangedAt,
      inviteToken: d.inviteToken,
      signatureDeclarationAcceptedAt: d.signatureDeclarationAcceptedAt,
      signatureStatus: d.signatureStatus || 'unregistered',
      approvedSignatureUrl: d.approvedSignatureUrl,
      pendingSignatureUrl: d.pendingSignatureUrl,
      delegationActive: Boolean(d.delegationActive),
      delegateUid: d.delegateUid,
      delegateName: d.delegateName,
      delegationStart: d.delegationStart,
      delegationEnd: d.delegationEnd,
      createdAt: tsToIso(d.createdAt),
      updatedAt: tsToIso(d.updatedAt),
    };
  } else {
    // STRICT CLOSED REGISTRATION: Only the bootstrapped system admin can auto-initialize their own account.
    // Every other account must be provisioned explicitly by Admin or a delegated member manager.
    if (!isBootstrapped) {
      throw new Error('UNAUTHORIZED_UNREGISTERED_ACCOUNT');
    }
    const defaultName = fbUser.displayName || 'مدير النظام';
    const newProfilePayload = stripUndefined({
      uid,
      orgId: ORG_ID,
      name: defaultName,
      email,
      roleTitle: 'مدير النظام',
      departmentId: 'dept-ops',
      departmentName: 'العمليات وتقنية المعلومات',
      role: 'admin',
      canManageMembers: true,
      accountStatus: 'active',
      mustChangePassword: false,
      signatureStatus: 'unregistered',
      delegationActive: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    try {
      await setDoc(userRef, newProfilePayload);
      const dirRef = doc(db, 'directory', uid);
      await setDoc(
        dirRef,
        stripUndefined({
          memberId: uid,
          orgId: ORG_ID,
          uid,
          name: defaultName,
          roleTitle: 'مدير النظام',
          departmentId: 'dept-ops',
          departmentName: 'العمليات وتقنية المعلومات',
          role: 'admin',
          canManageMembers: true,
          accountStatus: 'active',
          mustChangePassword: false,
          signatureStatus: 'unregistered',
          delegationActive: false,
          updatedAt: serverTimestamp(),
        })
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `users/${uid}`);
    }
    const nowIso = new Date().toISOString();
    profile = {
      uid,
      orgId: ORG_ID,
      name: defaultName,
      email,
      roleTitle: 'مدير النظام',
      departmentId: 'dept-ops',
      departmentName: 'العمليات وتقنية المعلومات',
      role: 'admin',
      canManageMembers: true,
      accountStatus: 'active',
      mustChangePassword: false,
      signatureStatus: 'unregistered',
      delegationActive: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  }

  // If admin and departments collection is empty, seed starter corporate data once;
  // otherwise ensure the Financial Commitment tabular template & workflow assets exist.
  if (profile.role === 'admin') {
    try {
      const deptSnap = await getDocs(
        query(collection(db, 'departments'), where('orgId', '==', ORG_ID))
      );
      if (deptSnap.empty) {
        await seedInitialCloudWorkspace(uid, profile.name);
      } else {
        await ensureFinancialCommitmentAssetsCloud(uid);
      }
    } catch (err) {
      console.warn('Skipping initial workspace check:', err);
    }
  }

  return profile;
}

async function ensureFinancialCommitmentAssetsCloud(adminUid: string): Promise<void> {
  const batch = writeBatch(db);
  let hasWrites = false;

  for (const memberId of ['mem-salman', 'mem-abdullah']) {
    const member = INITIAL_DIRECTORY.find((m) => m.memberId === memberId);
    if (!member) continue;
    const snap = await getDoc(doc(db, 'directory', memberId));
    if (!snap.exists()) {
      batch.set(
        doc(db, 'directory', member.memberId),
        stripUndefined({
          memberId: member.memberId,
          orgId: ORG_ID,
          name: member.name,
          roleTitle: member.roleTitle,
          departmentId: member.departmentId,
          departmentName: member.departmentName,
          role: member.role,
          signatureStatus: member.signatureStatus,
          approvedSignatureUrl: member.approvedSignatureUrl,
          delegationActive: Boolean(member.delegationActive),
          updatedAt: serverTimestamp(),
        })
      );
      hasWrites = true;
    }
  }

  const wf = DEFAULT_FINANCIAL_COMMITMENT_WORKFLOW;
  const wfSnap = await getDoc(doc(db, 'approvalWorkflows', wf.id));
  if (!wfSnap.exists()) {
    batch.set(
      doc(db, 'approvalWorkflows', wf.id),
      stripUndefined({
        id: wf.id,
        orgId: ORG_ID,
        name: wf.name,
        departmentId: wf.departmentId,
        departmentName: wf.departmentName,
        description: wf.description,
        enforceSequence: wf.enforceSequence,
        steps: wf.steps,
        createdByUid: adminUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    hasWrites = true;
  }

  const tpl = DEFAULT_FINANCIAL_COMMITMENT_TEMPLATE;
  const tplSnap = await getDoc(doc(db, 'templates', tpl.id));
  if (!tplSnap.exists()) {
    batch.set(
      doc(db, 'templates', tpl.id),
      stripUndefined({
        id: tpl.id,
        orgId: ORG_ID,
        title: tpl.title,
        category: tpl.category,
        description: tpl.description,
        refCode: tpl.refCode,
        companyName: tpl.companyName,
        sourceType: tpl.sourceType,
        layoutType: tpl.layoutType,
        defaultWorkflowId: tpl.defaultWorkflowId,
        tabularConfig: tpl.tabularConfig,
        variables: tpl.variables,
        sections: tpl.sections,
        footerNote: tpl.footerNote,
        createdByUid: adminUid,
        updatedAt: serverTimestamp(),
      })
    );
    hasWrites = true;
  }

  if (hasWrites) {
    await batch.commit();
  }
}

async function seedInitialCloudWorkspace(adminUid: string, adminName: string): Promise<void> {
  const batch = writeBatch(db);
  for (const d of INITIAL_DEPARTMENTS) {
    batch.set(
      doc(db, 'departments', d.id),
      stripUndefined({
        id: d.id,
        orgId: ORG_ID,
        name: d.name,
        code: d.code,
        managerName: d.managerName,
        description: d.description,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  }
  for (const m of INITIAL_DIRECTORY) {
    if (m.memberId === 'mem-admin') continue;
    batch.set(
      doc(db, 'directory', m.memberId),
      stripUndefined({
        memberId: m.memberId,
        orgId: ORG_ID,
        name: m.name,
        roleTitle: m.roleTitle,
        departmentId: m.departmentId,
        departmentName: m.departmentName,
        role: m.role,
        signatureStatus: m.signatureStatus,
        approvedSignatureUrl: m.approvedSignatureUrl,
        delegationActive: Boolean(m.delegationActive),
        updatedAt: serverTimestamp(),
      })
    );
  }
  for (const st of INITIAL_STAMPS) {
    batch.set(
      doc(db, 'stamps', st.id),
      stripUndefined({
        id: st.id,
        orgId: ORG_ID,
        name: st.name,
        departmentId: st.departmentId,
        departmentName: st.departmentName,
        imageUrl: st.imageUrl,
        allowedRoles: st.allowedRoles,
        allowedMemberIds: st.allowedMemberIds || [],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  }
  for (const tpl of INITIAL_TEMPLATES) {
    batch.set(
      doc(db, 'templates', tpl.id),
      stripUndefined({
        id: tpl.id,
        orgId: ORG_ID,
        title: tpl.title,
        category: tpl.category,
        description: tpl.description,
        refCode: tpl.refCode,
        companyName: tpl.companyName,
        sourceType: tpl.sourceType,
        layoutType: tpl.layoutType,
        defaultWorkflowId: tpl.defaultWorkflowId,
        tabularConfig: tpl.tabularConfig,
        variables: tpl.variables,
        sections: tpl.sections,
        footerNote: tpl.footerNote,
        createdByUid: adminUid,
        updatedAt: serverTimestamp(),
      })
    );
  }
  for (const wf of INITIAL_APPROVAL_WORKFLOWS) {
    batch.set(
      doc(db, 'approvalWorkflows', wf.id),
      stripUndefined({
        id: wf.id,
        orgId: ORG_ID,
        name: wf.name,
        departmentId: wf.departmentId,
        departmentName: wf.departmentName,
        description: wf.description,
        enforceSequence: wf.enforceSequence,
        steps: wf.steps,
        createdByUid: adminUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  }
  for (const sr of INITIAL_SIGNATURE_REQUESTS) {
    // Only seed pending demo request if admin creates it? Note rules require incoming().userId == request.auth.uid on create!
    // So skip seeding foreign user's signature request on cloud; real users submit their own.
    void sr;
  }
  await batch.commit();

  // Seed sample envelopes with pages subcollection + public verification record
  for (const env of INITIAL_ENVELOPES) {
    await saveEnvelopeCloud(
      { ...env, createdByUid: adminUid, createdBy: adminName },
      true
    );
  }
}

export async function saveEnvelopeCloud(
  envelope: Envelope,
  isNew: boolean,
  syncPages = false
): Promise<void> {
  const envRef = doc(db, 'envelopes', envelope.id);
  const payload = stripUndefined({
    id: envelope.id,
    orgId: ORG_ID,
    referenceNumber: envelope.referenceNumber,
    verificationCode: envelope.verificationCode,
    title: envelope.title,
    sourceType: envelope.sourceType,
    fileName: envelope.fileName,
    templateId: envelope.templateId,
    templateVariables: envelope.templateVariables,
    status: envelope.status,
    enforceSequence: envelope.enforceSequence,
    slaHours: envelope.slaHours,
    dueAt: envelope.dueAt,
    returnReason: envelope.returnReason,
    createdByUid: envelope.createdByUid,
    createdBy: envelope.createdBy,
    pageCount: Math.max(1, envelope.pages.length),
    signers: envelope.signers,
    fields: envelope.fields,
    notes: envelope.notes,
    events: envelope.events,
    ...(isNew ? { createdAt: serverTimestamp() } : {}),
    updatedAt: serverTimestamp(),
  });

  try {
    if (isNew) {
      await setDoc(envRef, payload);
    } else {
      await updateDoc(envRef, payload);
    }

    if ((isNew || syncPages) && envelope.pages.length > 0) {
      for (const page of envelope.pages) {
        const pageRef = doc(db, 'envelopes', envelope.id, 'pages', `page-${page.pageNumber}`);
        await setDoc(
          pageRef,
          stripUndefined({
            pageNumber: page.pageNumber,
            width: page.width,
            height: page.height,
            imageUrl: page.imageUrl,
            templateSnapshot: page.templateSnapshot,
          })
        );
      }
    }

    // Sync public zero-PII verification record
    const verRecord = buildVerificationRecord(envelope, ORG_NAME);
    const verRef = doc(db, 'verifications', verRecord.verificationCode);
    await setDoc(
      verRef,
      stripUndefined({
        ...verRecord,
        updatedAt: serverTimestamp(),
      })
    );
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, `envelopes/${envelope.id}`);
  }
}

export async function deleteDraftEnvelopeCloud(envelope: Envelope): Promise<void> {
  try {
    const pagesSnap = await getDocs(collection(db, 'envelopes', envelope.id, 'pages'));
    for (const p of pagesSnap.docs) {
      await deleteDoc(p.ref);
    }
    await deleteDoc(doc(db, 'envelopes', envelope.id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `envelopes/${envelope.id}`);
  }
}

export async function loadEnvelopePagesCloud(envelopeId: string): Promise<DocumentPage[]> {
  try {
    const snap = await getDocs(collection(db, 'envelopes', envelopeId, 'pages'));
    const pages: DocumentPage[] = snap.docs.map((d) => {
      const data = d.data();
      return {
        pageNumber: Number(data.pageNumber || 1),
        width: Number(data.width || 794),
        height: Number(data.height || 1123),
        imageUrl: data.imageUrl,
        templateSnapshot: data.templateSnapshot,
      };
    });
    return pages.sort((a, b) => a.pageNumber - b.pageNumber);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `envelopes/${envelopeId}/pages`);
  }
}

export async function fetchVerificationRecordCloud(code: string): Promise<VerificationRecord | null> {
  try {
    const snap = await getDoc(doc(db, 'verifications', code));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      verificationCode: d.verificationCode,
      referenceNumber: d.referenceNumber,
      title: d.title,
      status: d.status,
      organizationName: d.organizationName,
      signersSummary: Array.isArray(d.signersSummary) ? d.signersSummary : [],
      completedAt: d.completedAt,
      updatedAt: tsToIso(d.updatedAt),
    };
  } catch (err) {
    console.error('Verification fetch error:', err);
    return null;
  }
}

export async function submitSignatureRequestCloud(
  user: UserProfile,
  requestType: 'initial' | 'change',
  proposedSignatureUrl: string,
  reason: string
): Promise<SignatureChangeRequest> {
  const reqId = `sigreq-${Date.now()}`;
  const reqPayload = stripUndefined({
    id: reqId,
    orgId: ORG_ID,
    userId: user.uid,
    userName: user.name,
    departmentName: user.departmentName,
    requestType,
    proposedSignatureUrl,
    reason,
    status: 'pending',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await setDoc(doc(db, 'signatureRequests', reqId), reqPayload);
    const nextStatus = user.signatureStatus === 'approved' ? 'approved' : 'pending_approval';
    await updateDoc(doc(db, 'users', user.uid), {
      pendingSignatureUrl: proposedSignatureUrl,
      signatureStatus: nextStatus,
      updatedAt: serverTimestamp(),
    });
    if (nextStatus === 'pending_approval') {
      const dirRef = doc(db, 'directory', user.uid);
      const dirSnap = await getDoc(dirRef);
      if (dirSnap.exists() && dirSnap.data()?.signatureStatus === 'unregistered') {
        await updateDoc(dirRef, {
          signatureStatus: 'pending_approval',
          updatedAt: serverTimestamp(),
        }).catch(() => undefined);
      } else {
        const linkedSnap = await getDocs(
          query(collection(db, 'directory'), where('orgId', '==', ORG_ID), where('uid', '==', user.uid))
        );
        for (const d of linkedSnap.docs) {
          if (d.data()?.signatureStatus === 'unregistered') {
            await updateDoc(d.ref, {
              signatureStatus: 'pending_approval',
              updatedAt: serverTimestamp(),
            }).catch(() => undefined);
          }
        }
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `signatureRequests/${reqId}`);
  }

  const nowIso = new Date().toISOString();
  return {
    id: reqId,
    orgId: ORG_ID,
    userId: user.uid,
    userName: user.name,
    departmentName: user.departmentName,
    requestType,
    proposedSignatureUrl,
    reason,
    status: 'pending',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export async function reviewSignatureRequestCloud(
  req: SignatureChangeRequest,
  decision: 'approved' | 'rejected',
  adminName: string,
  adminNote: string
): Promise<void> {
  try {
    await updateDoc(doc(db, 'signatureRequests', req.id), {
      status: decision,
      adminNote,
      reviewedBy: adminName,
      updatedAt: serverTimestamp(),
    });

    if (decision === 'approved') {
      // Update user doc if exists
      const userRef = doc(db, 'users', req.userId);
      const userSnap = await getDoc(userRef);
      if (userSnap.exists()) {
        await updateDoc(userRef, {
          signatureStatus: 'approved',
          approvedSignatureUrl: req.proposedSignatureUrl,
          updatedAt: serverTimestamp(),
        });
      }
      // Update directory doc by direct ID or linked uid (invited members use mem-xxx doc IDs)
      const dirRef = doc(db, 'directory', req.userId);
      const dirSnap = await getDoc(dirRef);
      if (dirSnap.exists()) {
        await updateDoc(dirRef, {
          signatureStatus: 'approved',
          approvedSignatureUrl: req.proposedSignatureUrl,
          updatedAt: serverTimestamp(),
        });
      } else {
        const linkedDirSnap = await getDocs(
          query(collection(db, 'directory'), where('orgId', '==', ORG_ID), where('uid', '==', req.userId))
        );
        for (const d of linkedDirSnap.docs) {
          await updateDoc(d.ref, {
            signatureStatus: 'approved',
            approvedSignatureUrl: req.proposedSignatureUrl,
            updatedAt: serverTimestamp(),
          });
        }
      }
    } else if (req.requestType === 'initial') {
      const userRef = doc(db, 'users', req.userId);
      const userSnap = await getDoc(userRef);
      if (userSnap.exists()) {
        await updateDoc(userRef, {
          signatureStatus: 'unregistered',
          updatedAt: serverTimestamp(),
        });
      }
      const linkedDirSnap = await getDocs(
        query(collection(db, 'directory'), where('orgId', '==', ORG_ID), where('uid', '==', req.userId))
      );
      for (const d of linkedDirSnap.docs) {
        await updateDoc(d.ref, {
          signatureStatus: 'unregistered',
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `signatureRequests/${req.id}`);
  }
}

export async function updateDelegationCloud(
  uid: string,
  delegation: {
    delegationActive: boolean;
    delegateUid?: string;
    delegateName?: string;
    delegationStart?: string;
    delegationEnd?: string;
  }
): Promise<void> {
  try {
    await updateDoc(
      doc(db, 'users', uid),
      stripUndefined({
        delegationActive: delegation.delegationActive,
        delegateUid: delegation.delegateUid || '',
        delegateName: delegation.delegateName || '',
        delegationStart: delegation.delegationStart || '',
        delegationEnd: delegation.delegationEnd || '',
        updatedAt: serverTimestamp(),
      })
    );
    const dirRef = doc(db, 'directory', uid);
    const dirSnap = await getDoc(dirRef);
    const dirPayload = stripUndefined({
      delegationActive: delegation.delegationActive,
      delegateMemberId: delegation.delegateUid || '',
      delegateName: delegation.delegateName || '',
      delegationStart: delegation.delegationStart || '',
      delegationEnd: delegation.delegationEnd || '',
      updatedAt: serverTimestamp(),
    });
    if (dirSnap.exists()) {
      await updateDoc(dirRef, dirPayload);
    } else {
      const linkedDirSnap = await getDocs(
        query(collection(db, 'directory'), where('orgId', '==', ORG_ID), where('uid', '==', uid))
      );
      for (const d of linkedDirSnap.docs) {
        await updateDoc(d.ref, dirPayload);
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function saveDepartmentCloud(dept: Department, isNew: boolean): Promise<void> {
  try {
    const ref = doc(db, 'departments', dept.id);
    if (isNew) {
      await setDoc(
        ref,
        stripUndefined({
          id: dept.id,
          orgId: ORG_ID,
          name: dept.name,
          code: dept.code,
          managerName: dept.managerName,
          description: dept.description,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    } else {
      await updateDoc(
        ref,
        stripUndefined({
          name: dept.name,
          code: dept.code,
          managerName: dept.managerName,
          description: dept.description,
          updatedAt: serverTimestamp(),
        })
      );
    }
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, `departments/${dept.id}`);
  }
}

export async function deleteDepartmentCloud(deptId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'departments', deptId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `departments/${deptId}`);
  }
}

export async function saveDirectoryMemberCloud(member: DirectoryMember, isNew: boolean): Promise<void> {
  try {
    const ref = doc(db, 'directory', member.memberId);
    const payload = stripUndefined({
      memberId: member.memberId,
      orgId: ORG_ID,
      uid: member.uid,
      name: member.name,
      roleTitle: member.roleTitle,
      employeeNumber: member.employeeNumber,
      departmentId: member.departmentId,
      departmentName: member.departmentName,
      role: member.role,
      canManageMembers: Boolean(member.canManageMembers),
      accountStatus: member.accountStatus || 'active',
      mustChangePassword: member.mustChangePassword,
      signatureStatus: member.signatureStatus,
      approvedSignatureUrl: member.approvedSignatureUrl,
      delegationActive: Boolean(member.delegationActive),
      delegateMemberId: member.delegateMemberId,
      delegateName: member.delegateName,
      delegationStart: member.delegationStart,
      delegationEnd: member.delegationEnd,
      updatedAt: serverTimestamp(),
    });
    if (isNew) {
      await setDoc(ref, payload);
    } else {
      await updateDoc(ref, payload);
    }
    // Sync role/department/accountStatus/canManageMembers to users doc if linked
    if (member.uid) {
      const userSnap = await getDoc(doc(db, 'users', member.uid));
      if (userSnap.exists()) {
        await updateDoc(
          doc(db, 'users', member.uid),
          stripUndefined({
            role: member.role,
            canManageMembers: Boolean(member.canManageMembers),
            roleTitle: member.roleTitle,
            departmentId: member.departmentId,
            departmentName: member.departmentName,
            accountStatus: member.accountStatus || 'active',
            updatedAt: serverTimestamp(),
          })
        );
      }
      if (member.role === 'admin') {
        await setDoc(doc(db, 'admins', member.uid), {
          uid: member.uid,
          grantedAt: serverTimestamp(),
        });
      }
    }
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, `directory/${member.memberId}`);
  }
}

/**
 * Directly provisions a real Firebase Email/Password account using an isolated secondary Firebase App
 * (so the currently signed-in Admin/delegated manager is never logged out), generates a random
 * temporary password, writes `/users/{uid}`, `/directory/{uid}`, and `/memberInvitesAdmin/{uid}`
 * atomically, and enforces `mustChangePassword: true` on first sign-in.
 */
export async function provisionDirectMemberAccountCloud(params: {
  creator: UserProfile;
  name: string;
  roleTitle: string;
  employeeNumber?: string;
  departmentId: string;
  departmentName: string;
  role: DirectoryMember['role'];
  canManageMembers?: boolean;
  phone: string;
  email: string;
}): Promise<{
  member: DirectoryMember;
  adminMeta: MemberAdminInviteMeta;
  tempPassword: string;
}> {
  const email = params.email.trim().toLowerCase();
  const phone = params.phone.trim();
  const tempPassword = generateTemporaryPassword(8);
  const isCreatorAdmin = params.creator.role === 'admin';
  const assignedRole =
    !isCreatorAdmin && params.role === 'admin' ? 'manager' : params.role;
  const assignedCanManage = isCreatorAdmin ? Boolean(params.canManageMembers) : false;

  // Step 1: Create the actual Firebase Auth Email/Password user via secondary app
  const newUid = await provisionAuthUserWithSecondaryApp(email, tempPassword);

  const nowIso = new Date().toISOString();
  try {
    const batch = writeBatch(db);

    batch.set(
      doc(db, 'users', newUid),
      stripUndefined({
        uid: newUid,
        orgId: ORG_ID,
        name: params.name.trim(),
        email,
        phone,
        roleTitle: params.roleTitle.trim() || 'موظف',
        employeeNumber: params.employeeNumber?.trim() || undefined,
        departmentId: params.departmentId,
        departmentName: params.departmentName,
        role: assignedRole,
        canManageMembers: assignedCanManage,
        accountStatus: 'active',
        mustChangePassword: true,
        signatureStatus: 'unregistered',
        delegationActive: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    batch.set(
      doc(db, 'directory', newUid),
      stripUndefined({
        memberId: newUid,
        orgId: ORG_ID,
        uid: newUid,
        name: params.name.trim(),
        roleTitle: params.roleTitle.trim() || 'موظف',
        employeeNumber: params.employeeNumber?.trim() || undefined,
        departmentId: params.departmentId,
        departmentName: params.departmentName,
        role: assignedRole,
        canManageMembers: assignedCanManage,
        accountStatus: 'active',
        mustChangePassword: true,
        signatureStatus: 'unregistered',
        delegationActive: false,
        updatedAt: serverTimestamp(),
      })
    );

    batch.set(
      doc(db, 'memberInvitesAdmin', newUid),
      stripUndefined({
        memberId: newUid,
        orgId: ORG_ID,
        phone,
        email,
        tempPassword,
        status: 'pending',
        updatedAt: serverTimestamp(),
      })
    );

    if (isCreatorAdmin && assignedRole === 'admin') {
      batch.set(doc(db, 'admins', newUid), {
        uid: newUid,
        grantedAt: serverTimestamp(),
        grantedBy: params.creator.uid,
      });
    }

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `users/${newUid}`);
  }

  return {
    member: {
      memberId: newUid,
      orgId: ORG_ID,
      uid: newUid,
      name: params.name.trim(),
      roleTitle: params.roleTitle.trim() || 'موظف',
      employeeNumber: params.employeeNumber?.trim() || undefined,
      departmentId: params.departmentId,
      departmentName: params.departmentName,
      role: assignedRole,
      canManageMembers: assignedCanManage,
      accountStatus: 'active',
      mustChangePassword: true,
      signatureStatus: 'unregistered',
      phone,
      email,
      updatedAt: nowIso,
    },
    adminMeta: {
      memberId: newUid,
      orgId: ORG_ID,
      phone,
      email,
      tempPassword,
      status: 'pending',
      updatedAt: nowIso,
    },
    tempPassword,
  };
}

/**
 * Clears the mandatory `mustChangePassword` flag on both `/users/{uid}` and `/directory/{memberId}`
 * immediately after the employee succeeds in calling Firebase `updatePassword`.
 */
export async function completeMandatoryPasswordChangeCloud(user: UserProfile): Promise<string> {
  const nowIso = new Date().toISOString();
  try {
    await updateDoc(doc(db, 'users', user.uid), {
      mustChangePassword: false,
      passwordChangedAt: nowIso,
      updatedAt: serverTimestamp(),
    });
    const dirRef = doc(db, 'directory', user.uid);
    const dirSnap = await getDoc(dirRef);
    if (dirSnap.exists() && dirSnap.data()?.mustChangePassword === true) {
      await updateDoc(dirRef, {
        mustChangePassword: false,
        updatedAt: serverTimestamp(),
      }).catch(() => undefined);
    } else {
      const linkedSnap = await getDocs(
        query(collection(db, 'directory'), where('orgId', '==', ORG_ID), where('uid', '==', user.uid))
      );
      for (const d of linkedSnap.docs) {
        if (d.data()?.mustChangePassword === true) {
          await updateDoc(d.ref, {
            mustChangePassword: false,
            updatedAt: serverTimestamp(),
          }).catch(() => undefined);
        }
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}`);
  }
  return nowIso;
}

/**
 * Creates a pre-registered directory member (or regenerates an invite for an existing member)
 * with a single-use hashed invitation in `/invitations/{token}` (zero PII) and admin-only
 * metadata (phone, email, plaintext 4-char activation code) in `/memberInvitesAdmin/{memberId}`.
 */
export async function createOrRegenerateMemberInviteCloud(params: {
  member: DirectoryMember;
  isNewMember: boolean;
  phone: string;
  email?: string;
  verificationMode: InviteVerificationMode;
  adminUid: string;
  previousInviteToken?: string;
}): Promise<{ invite: MemberInvitation; adminMeta: MemberAdminInviteMeta }> {
  const token = generateInviteToken();
  const plainCode =
    params.verificationMode === 'phone_last4'
      ? extractPhoneLast4(params.phone)
      : generateActivationCode(4);

  if (plainCode.length < 4) {
    throw new Error('رقم الجوال يجب أن يحتوي على 4 أرقام على الأقل لاستخدام التحقق بآخر 4 أرقام.');
  }

  const verificationHash = await hashInviteVerificationCode(token, plainCode);
  const nowIso = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 72 * 3600 * 1000).toISOString();
  const inviteRole = params.member.role === 'admin' ? 'manager' : params.member.role;

  try {
    const batch = writeBatch(db);
    const dirRef = doc(db, 'directory', params.member.memberId);

    if (params.isNewMember) {
      batch.set(
        dirRef,
        stripUndefined({
          memberId: params.member.memberId,
          orgId: ORG_ID,
          name: params.member.name,
          roleTitle: params.member.roleTitle || 'موظف',
          employeeNumber: params.member.employeeNumber,
          departmentId: params.member.departmentId,
          departmentName: params.member.departmentName,
          role: inviteRole,
          accountStatus: 'invited',
          signatureStatus: 'unregistered',
          delegationActive: false,
          updatedAt: serverTimestamp(),
        })
      );
    } else {
      batch.update(
        dirRef,
        stripUndefined({
          name: params.member.name,
          roleTitle: params.member.roleTitle || 'موظف',
          departmentId: params.member.departmentId,
          departmentName: params.member.departmentName,
          role: params.member.role,
          accountStatus: params.member.uid ? params.member.accountStatus || 'active' : 'invited',
          updatedAt: serverTimestamp(),
        })
      );
    }

    if (params.previousInviteToken) {
      const prevSnap = await getDoc(doc(db, 'invitations', params.previousInviteToken));
      if (prevSnap.exists() && prevSnap.data().status === 'pending') {
        batch.update(doc(db, 'invitations', params.previousInviteToken), {
          status: 'revoked',
          updatedAt: serverTimestamp(),
        });
      }
    }

    batch.set(
      doc(db, 'invitations', token),
      stripUndefined({
        token,
        orgId: ORG_ID,
        memberId: params.member.memberId,
        memberName: params.member.name,
        roleTitle: params.member.roleTitle || 'موظف',
        departmentId: params.member.departmentId,
        departmentName: params.member.departmentName,
        role: inviteRole,
        verificationMode: params.verificationMode,
        verificationHash,
        status: 'pending',
        expiresAt,
        createdByUid: params.adminUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    batch.set(
      doc(db, 'memberInvitesAdmin', params.member.memberId),
      stripUndefined({
        memberId: params.member.memberId,
        orgId: ORG_ID,
        phone: params.phone.trim() || undefined,
        email: params.email?.trim() || undefined,
        inviteToken: token,
        verificationMode: params.verificationMode,
        plainVerificationCode: plainCode,
        expiresAt,
        status: 'pending',
        updatedAt: serverTimestamp(),
      })
    );

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `invitations/${token}`);
  }

  return {
    invite: {
      token,
      orgId: ORG_ID,
      memberId: params.member.memberId,
      memberName: params.member.name,
      roleTitle: params.member.roleTitle || 'موظف',
      departmentId: params.member.departmentId,
      departmentName: params.member.departmentName,
      role: inviteRole,
      verificationMode: params.verificationMode,
      verificationHash,
      status: 'pending',
      expiresAt,
      createdByUid: params.adminUid,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    adminMeta: {
      memberId: params.member.memberId,
      orgId: ORG_ID,
      phone: params.phone.trim() || undefined,
      email: params.email?.trim() || undefined,
      inviteToken: token,
      verificationMode: params.verificationMode,
      plainVerificationCode: plainCode,
      expiresAt,
      status: 'pending',
      updatedAt: nowIso,
    },
  };
}

/**
 * Fetches a single zero-PII invitation document by its secret token (works before sign-in).
 */
export async function fetchInvitationCloud(token: string): Promise<MemberInvitation | null> {
  try {
    const snap = await getDoc(doc(db, 'invitations', token));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      token: d.token,
      orgId: d.orgId,
      memberId: d.memberId,
      memberName: d.memberName,
      roleTitle: d.roleTitle,
      departmentId: d.departmentId,
      departmentName: d.departmentName,
      role: d.role,
      verificationMode: d.verificationMode,
      verificationHash: d.verificationHash,
      status: d.status,
      expiresAt: d.expiresAt,
      usedByUid: d.usedByUid,
      createdByUid: d.createdByUid,
      createdAt: tsToIso(d.createdAt),
      updatedAt: tsToIso(d.updatedAt),
    };
  } catch (err) {
    console.error('Failed fetching invitation:', err);
    return null;
  }
}

/**
 * Atomically redeems a single-use invitation in a single Firestore writeBatch:
 * 1) Creates `/users/{uid}` with inviteToken + invited role/department + pending_approval signature
 * 2) Claims `/directory/{memberId}` (links uid, sets accountStatus='active', employeeNumber)
 * 3) Marks `/invitations/{token}` as 'accepted' with usedByUid
 * 4) Creates initial `/signatureRequests/{reqId}` for Admin approval
 */
export async function acceptMemberInvitationCloud(params: {
  fbUser: FirebaseUser;
  invite: MemberInvitation;
  name: string;
  phone: string;
  employeeNumber: string;
  proposedSignatureUrl: string;
  declarationAcceptedAt: string;
}): Promise<UserProfile> {
  const uid = params.fbUser.uid;
  const email = params.fbUser.email || '';
  const reqId = `sigreq-${Date.now()}`;
  const nowIso = new Date().toISOString();

  try {
    const batch = writeBatch(db);

    batch.set(
      doc(db, 'users', uid),
      stripUndefined({
        uid,
        orgId: ORG_ID,
        name: params.name.trim(),
        email: email || undefined,
        phone: params.phone.trim() || undefined,
        roleTitle: params.invite.roleTitle || 'موظف',
        employeeNumber: params.employeeNumber.trim() || undefined,
        departmentId: params.invite.departmentId,
        departmentName: params.invite.departmentName,
        role: params.invite.role,
        accountStatus: 'active',
        inviteToken: params.invite.token,
        signatureDeclarationAcceptedAt: params.declarationAcceptedAt,
        signatureStatus: 'pending_approval',
        pendingSignatureUrl: params.proposedSignatureUrl,
        delegationActive: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    batch.update(
      doc(db, 'directory', params.invite.memberId),
      stripUndefined({
        uid,
        name: params.name.trim(),
        employeeNumber: params.employeeNumber.trim() || undefined,
        accountStatus: 'active',
        signatureStatus: 'pending_approval',
        updatedAt: serverTimestamp(),
      })
    );

    batch.update(doc(db, 'invitations', params.invite.token), {
      status: 'accepted',
      usedByUid: uid,
      updatedAt: serverTimestamp(),
    });

    batch.set(
      doc(db, 'signatureRequests', reqId),
      stripUndefined({
        id: reqId,
        orgId: ORG_ID,
        userId: uid,
        userName: params.name.trim(),
        departmentName: params.invite.departmentName,
        requestType: 'initial',
        proposedSignatureUrl: params.proposedSignatureUrl,
        reason: 'اعتماد التوقيع الثابت عند تفعيل العضوية',
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `users/${uid}`);
  }

  return {
    uid,
    orgId: ORG_ID,
    name: params.name.trim(),
    email,
    phone: params.phone.trim() || undefined,
    roleTitle: params.invite.roleTitle || 'موظف',
    employeeNumber: params.employeeNumber.trim() || undefined,
    departmentId: params.invite.departmentId,
    departmentName: params.invite.departmentName,
    role: params.invite.role,
    accountStatus: 'active',
    inviteToken: params.invite.token,
    signatureDeclarationAcceptedAt: params.declarationAcceptedAt,
    signatureStatus: 'pending_approval',
    pendingSignatureUrl: params.proposedSignatureUrl,
    delegationActive: false,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export async function saveStampCloud(stamp: OfficialStamp, isNew: boolean): Promise<void> {
  try {
    const ref = doc(db, 'stamps', stamp.id);
    if (isNew) {
      await setDoc(
        ref,
        stripUndefined({
          id: stamp.id,
          orgId: ORG_ID,
          name: stamp.name,
          departmentId: stamp.departmentId,
          departmentName: stamp.departmentName,
          imageUrl: stamp.imageUrl,
          allowedRoles: stamp.allowedRoles,
          allowedMemberIds: stamp.allowedMemberIds || [],
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    } else {
      await updateDoc(
        ref,
        stripUndefined({
          name: stamp.name,
          departmentId: stamp.departmentId,
          departmentName: stamp.departmentName,
          imageUrl: stamp.imageUrl,
          allowedRoles: stamp.allowedRoles,
          allowedMemberIds: stamp.allowedMemberIds || [],
          updatedAt: serverTimestamp(),
        })
      );
    }
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, `stamps/${stamp.id}`);
  }
}

export async function deleteStampCloud(stampId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'stamps', stampId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `stamps/${stampId}`);
  }
}

export async function saveWorkflowCloud(wf: ApprovalWorkflow, isNew: boolean): Promise<void> {
  try {
    const ref = doc(db, 'approvalWorkflows', wf.id);
    if (isNew) {
      await setDoc(
        ref,
        stripUndefined({
          id: wf.id,
          orgId: ORG_ID,
          name: wf.name,
          departmentId: wf.departmentId,
          departmentName: wf.departmentName,
          description: wf.description,
          enforceSequence: wf.enforceSequence,
          steps: wf.steps,
          createdByUid: wf.createdByUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    } else {
      await updateDoc(
        ref,
        stripUndefined({
          name: wf.name,
          departmentId: wf.departmentId,
          departmentName: wf.departmentName,
          description: wf.description,
          enforceSequence: wf.enforceSequence,
          steps: wf.steps,
          updatedAt: serverTimestamp(),
        })
      );
    }
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, `approvalWorkflows/${wf.id}`);
  }
}

export async function deleteWorkflowCloud(wfId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'approvalWorkflows', wfId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `approvalWorkflows/${wfId}`);
  }
}

export async function saveTemplateCloud(tpl: WordTemplate, uid: string): Promise<void> {
  try {
    await setDoc(
      doc(db, 'templates', tpl.id),
      stripUndefined({
        id: tpl.id,
        orgId: ORG_ID,
        title: tpl.title,
        category: tpl.category,
        description: tpl.description,
        refCode: tpl.refCode,
        companyName: tpl.companyName,
        sourceType: tpl.sourceType,
        layoutType: tpl.layoutType,
        defaultWorkflowId: tpl.defaultWorkflowId,
        tabularConfig: tpl.tabularConfig,
        variables: tpl.variables,
        sections: tpl.sections,
        footerNote: tpl.footerNote,
        createdByUid: tpl.createdByUid || uid,
        updatedAt: serverTimestamp(),
      })
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `templates/${tpl.id}`);
  }
}

export async function saveWhatsAppLogCloud(log: WhatsAppLog, uid: string): Promise<void> {
  try {
    await setDoc(
      doc(db, 'whatsappLogs', log.id),
      stripUndefined({
        id: log.id,
        orgId: ORG_ID,
        envelopeId: log.envelopeId,
        envelopeTitle: log.envelopeTitle,
        recipientName: log.recipientName,
        channel: log.channel,
        status: log.status,
        message: log.message,
        waWebUrl: log.waWebUrl,
        createdByUid: uid,
        timestamp: serverTimestamp(),
      })
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `whatsappLogs/${log.id}`);
  }
}

/**
 * Subscribes to live Firestore collections for an authenticated user.
 */
export function subscribeOrgWorkspace(
  currentUser: UserProfile,
  callbacks: {
    onUserProfile: (u: UserProfile) => void;
    onDepartments: (items: Department[]) => void;
    onDirectory: (items: DirectoryMember[]) => void;
    onStamps: (items: OfficialStamp[]) => void;
    onSignatureRequests: (items: SignatureChangeRequest[]) => void;
    onWorkflows: (items: ApprovalWorkflow[]) => void;
    onTemplates: (items: WordTemplate[]) => void;
    onEnvelopes: (items: Envelope[]) => void;
    onWhatsappLogs: (items: WhatsAppLog[]) => void;
    onAdminInviteMeta?: (items: MemberAdminInviteMeta[]) => void;
  }
): () => void {
  const unsubs: Unsubscribe[] = [];

  unsubs.push(
    onSnapshot(
      doc(db, 'users', currentUser.uid),
      (snap) => {
        if (!snap.exists()) return;
        const d = snap.data();
        callbacks.onUserProfile({
          ...currentUser,
          name: d.name || currentUser.name,
          phone: d.phone,
          roleTitle: d.roleTitle || currentUser.roleTitle,
          employeeNumber: d.employeeNumber,
          departmentId: d.departmentId || currentUser.departmentId,
          departmentName: d.departmentName || currentUser.departmentName,
          role: d.role || currentUser.role,
          canManageMembers: d.role === 'admin' ? true : Boolean(d.canManageMembers),
          accountStatus: d.accountStatus || 'active',
          mustChangePassword: Boolean(d.mustChangePassword),
          passwordChangedAt: d.passwordChangedAt,
          inviteToken: d.inviteToken,
          signatureDeclarationAcceptedAt: d.signatureDeclarationAcceptedAt,
          signatureStatus: d.signatureStatus || 'unregistered',
          approvedSignatureUrl: d.approvedSignatureUrl,
          pendingSignatureUrl: d.pendingSignatureUrl,
          delegationActive: Boolean(d.delegationActive),
          delegateUid: d.delegateUid,
          delegateName: d.delegateName,
          delegationStart: d.delegationStart,
          delegationEnd: d.delegationEnd,
          updatedAt: tsToIso(d.updatedAt),
        });
      },
      (err) => console.error('users listener error:', err)
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'departments'), where('orgId', '==', ORG_ID)),
      (snap) => {
        callbacks.onDepartments(
          snap.docs.map((docSnap) => {
            const d = docSnap.data();
            return {
              id: d.id,
              orgId: d.orgId,
              name: d.name,
              code: d.code,
              managerName: d.managerName,
              description: d.description,
              createdAt: tsToIso(d.createdAt),
              updatedAt: tsToIso(d.updatedAt),
            };
          })
        );
      },
      (err) => console.error('departments listener error:', err)
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'directory'), where('orgId', '==', ORG_ID)),
      (snap) => {
        callbacks.onDirectory(
          snap.docs.map((docSnap) => {
            const d = docSnap.data();
            return {
              memberId: d.memberId,
              orgId: d.orgId,
              uid: d.uid,
              name: d.name,
              roleTitle: d.roleTitle || 'موظف',
              employeeNumber: d.employeeNumber,
              departmentId: d.departmentId,
              departmentName: d.departmentName,
              role: d.role,
              canManageMembers: d.role === 'admin' ? true : Boolean(d.canManageMembers),
              accountStatus: d.accountStatus || 'active',
              mustChangePassword: Boolean(d.mustChangePassword),
              signatureStatus: d.signatureStatus,
              approvedSignatureUrl: d.approvedSignatureUrl,
              delegationActive: Boolean(d.delegationActive),
              delegateMemberId: d.delegateMemberId,
              delegateName: d.delegateName,
              delegationStart: d.delegationStart,
              delegationEnd: d.delegationEnd,
              updatedAt: tsToIso(d.updatedAt),
            };
          })
        );
      },
      (err) => console.error('directory listener error:', err)
    )
  );

  if (canUserManageMembers(currentUser) && callbacks.onAdminInviteMeta) {
    unsubs.push(
      onSnapshot(
        query(collection(db, 'memberInvitesAdmin'), where('orgId', '==', ORG_ID)),
        (snap) => {
          callbacks.onAdminInviteMeta?.(
            snap.docs.map((docSnap) => {
              const d = docSnap.data();
              return {
                memberId: d.memberId,
                orgId: d.orgId,
                phone: d.phone,
                email: d.email,
                tempPassword: d.tempPassword,
                inviteToken: d.inviteToken,
                verificationMode: d.verificationMode,
                plainVerificationCode: d.plainVerificationCode,
                expiresAt: d.expiresAt,
                status: d.status,
                updatedAt: tsToIso(d.updatedAt),
              } as MemberAdminInviteMeta;
            })
          );
        },
        (err) => console.error('memberInvitesAdmin listener error:', err)
      )
    );
  }

  unsubs.push(
    onSnapshot(
      query(collection(db, 'stamps'), where('orgId', '==', ORG_ID)),
      (snap) => {
        callbacks.onStamps(
          snap.docs.map((docSnap) => {
            const d = docSnap.data();
            return {
              id: d.id,
              orgId: d.orgId,
              name: d.name,
              departmentId: d.departmentId,
              departmentName: d.departmentName,
              imageUrl: d.imageUrl,
              allowedRoles: d.allowedRoles || ['admin'],
              allowedMemberIds: d.allowedMemberIds || [],
              createdAt: tsToIso(d.createdAt),
              updatedAt: tsToIso(d.updatedAt),
            };
          })
        );
      },
      (err) => console.error('stamps listener error:', err)
    )
  );

  const sigReqQuery =
    currentUser.role === 'admin'
      ? query(collection(db, 'signatureRequests'), where('orgId', '==', ORG_ID))
      : query(
          collection(db, 'signatureRequests'),
          where('orgId', '==', ORG_ID),
          where('userId', '==', currentUser.uid)
        );
  unsubs.push(
    onSnapshot(
      sigReqQuery,
      (snap) => {
        callbacks.onSignatureRequests(
          snap.docs
            .map((docSnap) => {
              const d = docSnap.data();
              return {
                id: d.id,
                orgId: d.orgId,
                userId: d.userId,
                userName: d.userName,
                departmentName: d.departmentName,
                requestType: d.requestType,
                proposedSignatureUrl: d.proposedSignatureUrl,
                reason: d.reason,
                status: d.status,
                adminNote: d.adminNote,
                reviewedBy: d.reviewedBy,
                createdAt: tsToIso(d.createdAt),
                updatedAt: tsToIso(d.updatedAt),
              } as SignatureChangeRequest;
            })
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        );
      },
      (err) => console.error('signatureRequests listener error:', err)
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'approvalWorkflows'), where('orgId', '==', ORG_ID)),
      (snap) => {
        callbacks.onWorkflows(
          snap.docs.map((docSnap) => {
            const d = docSnap.data();
            return {
              id: d.id,
              orgId: d.orgId,
              name: d.name,
              departmentId: d.departmentId,
              departmentName: d.departmentName,
              description: d.description,
              enforceSequence: Boolean(d.enforceSequence),
              steps: d.steps || [],
              createdByUid: d.createdByUid,
              createdAt: tsToIso(d.createdAt),
              updatedAt: tsToIso(d.updatedAt),
            };
          })
        );
      },
      (err) => console.error('approvalWorkflows listener error:', err)
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'templates'), where('orgId', '==', ORG_ID)),
      (snap) => {
        callbacks.onTemplates(
          snap.docs.map((docSnap) => {
            const d = docSnap.data();
            return {
              id: d.id,
              orgId: d.orgId,
              title: d.title,
              category: d.category,
              description: d.description || '',
              refCode: d.refCode,
              companyName: d.companyName || ORG_NAME,
              sourceType: d.sourceType || 'custom',
              layoutType: d.layoutType,
              defaultWorkflowId: d.defaultWorkflowId,
              tabularConfig: d.tabularConfig,
              variables: d.variables || [],
              sections: d.sections || [],
              footerNote: d.footerNote,
              createdByUid: d.createdByUid,
              updatedAt: tsToIso(d.updatedAt),
            };
          })
        );
      },
      (err) => console.error('templates listener error:', err)
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'envelopes'), where('orgId', '==', ORG_ID)),
      (snap) => {
        const list = snap.docs
          .map((docSnap) => {
            const d = docSnap.data();
            return {
              id: d.id,
              orgId: d.orgId,
              referenceNumber: d.referenceNumber,
              verificationCode: d.verificationCode,
              title: d.title,
              sourceType: d.sourceType,
              fileName: d.fileName || '',
              templateId: d.templateId,
              templateVariables: d.templateVariables,
              pages: [],
              status: d.status,
              enforceSequence: Boolean(d.enforceSequence),
              slaHours: d.slaHours,
              dueAt: d.dueAt,
              returnReason: d.returnReason,
              createdByUid: d.createdByUid,
              createdBy: d.createdBy || '',
              createdAt: tsToIso(d.createdAt),
              updatedAt: tsToIso(d.updatedAt),
              signers: d.signers || [],
              fields: d.fields || [],
              notes: d.notes || [],
              events: d.events || [],
            } as Envelope;
          })
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        callbacks.onEnvelopes(list);
      },
      (err) => console.error('envelopes listener error:', err)
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'whatsappLogs'), where('orgId', '==', ORG_ID)),
      (snap) => {
        callbacks.onWhatsappLogs(
          snap.docs
            .map((docSnap) => {
              const d = docSnap.data();
              return {
                id: d.id,
                orgId: d.orgId,
                envelopeId: d.envelopeId,
                envelopeTitle: d.envelopeTitle,
                recipientName: d.recipientName,
                phone: '',
                channel: d.channel,
                status: d.status,
                message: d.message || '',
                waWebUrl: d.waWebUrl || '',
                createdByUid: d.createdByUid,
                timestamp: tsToIso(d.timestamp),
              } as WhatsAppLog;
            })
            .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
        );
      },
      (err) => console.error('whatsappLogs listener error:', err)
    )
  );

  return () => {
    for (const u of unsubs) u();
  };
}
