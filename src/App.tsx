import { useEffect, useMemo, useRef, useState } from 'react';
import { Bell, CheckCircle2, Menu } from 'lucide-react';
import {
  EmailAuthProvider,
  onAuthStateChanged,
  reauthenticateWithCredential,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
} from 'firebase/auth';
import { auth, googleProvider, testConnection, ORG_ID } from './firebase';
import type {
  ApprovalWorkflow,
  Department,
  DirectoryMember,
  DocumentPage,
  DocumentSourceType,
  Envelope,
  EnvelopeVisibilityScope,
  MemberAdminInviteMeta,
  OfficialStamp,
  PdfExportVariant,
  SignatureChangeRequest,
  SignatureField,
  Signer,
  SystemNotification,
  UserProfile,
  UserRole,
  WhatsAppLog,
  WhatsAppServerStatus,
  WordTemplate,
} from './types';
import {
  DEFAULT_FINANCIAL_COMMITMENT_TEMPLATE,
  INITIAL_APPROVAL_WORKFLOWS,
  INITIAL_DEMO_USER,
  INITIAL_DEPARTMENTS,
  INITIAL_DIRECTORY,
  INITIAL_STAMPS,
  INITIAL_TEMPLATES,
} from './data/seedData';
import {
  buildInitialTemplateVariables,
  buildSystemNotificationForTurn,
  buildTabularDefaultFields,
  buildTemplatePage,
  buildVerificationRecord,
  buildWhatsAppNotification,
  buildWorkflowSignersAndFields,
  canDeleteMember,
  canUserEditEnvelopeLayout,
  canUserManageMembers,
  canUserViewEnvelope,
  computeEnvelopeAccessIndex,
  computeMissingEnvelopeAccessIndex,
  FINANCIAL_COMMITMENT_DEFAULT_PLACEMENTS,
  generateTemporaryPassword,
  generateVerificationCode,
  getDefaultEnvelopeVisibility,
  getEffectiveAppBaseUrl,
  getEffectiveUserPermissions,
  getSignerColor,
  isFinancialCommitmentTitle,
  normalizeTemplateToOfficialLayout,
  resolveSignerRecipientUids,
  syncSignerTurnStatuses,
} from './utils/workflow';
import {
  exportBlankFinancialCommitmentPdf,
  exportSignedEnvelopePdf,
  printFinancialCommitmentEnvelope,
} from './utils/documentRender';
import {
  bootstrapSignedInUser,
  cleanupSeededDemoMembersCloud,
  cleanupSeededDemoTransactionsCloud,
  clearWhatsAppLogsCloud,
  completeMandatoryPasswordChangeCloud,
  createSystemNotificationCloud,
  deleteDepartmentCloud,
  deleteDirectoryMemberCloud,
  deleteEnvelopeCloud,
  deleteNotificationCloud,
  deleteStampCloud,
  deleteTemplateCloud,
  deleteWhatsAppLogCloud,
  deleteWorkflowCloud,
  loadEnvelopePagesCloud,
  markAllNotificationsReadCloud,
  markNotificationReadCloud,
  provisionDirectMemberAccountCloud,
  recordOwnPasswordChangedCloud,
  reviewSignatureRequestCloud,
  saveDepartmentCloud,
  saveDirectoryMemberCloud,
  saveEnvelopeCloud,
  saveStampCloud,
  saveTemplateCloud,
  saveWhatsAppLogCloud,
  saveWorkflowCloud,
  SEEDED_DEMO_ENVELOPE_IDS,
  SEEDED_DEMO_MEMBER_IDS,
  SEEDED_DEMO_WA_LOG_IDS,
  submitSignatureRequestCloud,
  subscribeOrgWorkspace,
  syncEnvelopeAccessIndexCloud,
  syncVerificationRecordCloud,
  updateDelegationCloud,
  updateOwnPhoneCloud,
} from './services/firestoreService';
import { Sidebar, type NavTab } from './components/Sidebar';
import { DashboardView } from './components/DashboardView';
import { StudioView } from './components/StudioView';
import { TemplatesView } from './components/TemplatesView';
import { WhatsAppView } from './components/WhatsAppView';
import { NotificationsView } from './components/NotificationsView';
import { NewEnvelopeModal } from './components/NewEnvelopeModal';
import { AuditTimelineDrawer } from './components/AuditTimelineDrawer';
import { WhatsAppDispatchModal } from './components/WhatsAppDispatchModal';
import { LoginView } from './components/LoginView';
import { QrVerifyView } from './components/QrVerifyView';
import { ProfileSignatureView } from './components/ProfileSignatureView';
import { AdminPanelView } from './components/AdminPanelView';
import { WorkflowsView } from './components/WorkflowsView';
import { ForcePasswordChangeView } from './components/ForcePasswordChangeView';
import { MemberInviteWhatsAppModal } from './components/MemberInviteWhatsAppModal';

function mapAuthErrorToArabic(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code)
      : '';
  const msg = err instanceof Error ? err.message : '';
  const combined = `${code} ${msg}`;

  if (combined.includes('operation-not-allowed')) {
    return 'تسجيل الدخول بالبريد وكلمة المرور غير مفعّل بعد في Firebase. يرجى تفعيله من لوحة Firebase Console ← Authentication ← Sign-in method ← Email/Password.';
  }
  if (
    combined.includes('invalid-credential') ||
    combined.includes('wrong-password') ||
    combined.includes('user-not-found') ||
    combined.includes('invalid-login-credentials')
  ) {
    return 'البريد الإلكتروني أو كلمة المرور غير صحيحة. يمكنك الضغط على «نسيت كلمة المرور؟» لإعادة تعيينها عبر البريد.';
  }
  if (combined.includes('email-already-in-use')) {
    return 'هذا البريد الإلكتروني مسجّل مسبقاً في المنصة. سجّل الدخول به مباشرة أو استخدم «نسيت كلمة المرور؟».';
  }
  if (combined.includes('weak-password')) {
    return 'كلمة المرور ضعيفة. يرجى اختيار كلمة مرور من 8 أحرف أو أرقام على الأقل.';
  }
  if (combined.includes('requires-recent-login')) {
    return 'انتهت مهلة الجلسة الأمنية. يرجى إدخال كلمة المرور المؤقتة الحالية ثم المحاولة مجدداً.';
  }
  if (combined.includes('too-many-requests')) {
    return 'تم إيقاف المحاولات مؤقتاً لكثرة الطلبات. يرجى الانتظار بضع دقائق ثم المحاولة مجدداً.';
  }
  if (combined.includes('popup-closed-by-user')) {
    return 'تم إغلاق نافذة تسجيل الدخول قبل إتمام المصادقة.';
  }
  if (combined.includes('popup-blocked')) {
    return 'حظر المتصفح نافذة تسجيل الدخول المنبثقة. يرجى السماح بالنوافذ المنبثقة ثم المحاولة مجدداً.';
  }
  return 'تعذر إتمام المصادقة في هذا المتصفح. تأكد من صحة البيانات أو افتح الرابط في Chrome أو Safari مباشرة.';
}

export default function App() {
  // Public QR verification route (?verify=CODE)
  const [verifyCode, setVerifyCode] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('verify');
  });

  // Auth state
  const [authReady, setAuthReady] = useState(false);
  const [authMode, setAuthMode] = useState<'none' | 'firebase' | 'demo'>('none');
  const authModeRef = useRef<'none' | 'firebase' | 'demo'>('none');
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [hasPasswordProvider, setHasPasswordProvider] = useState(false);
  const [demoTempPasswordHint, setDemoTempPasswordHint] = useState<string | undefined>(undefined);

  // Navigation & UI state
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [adminInitialTab, setAdminInitialTab] = useState<
    'requests' | 'members' | 'permissions' | 'departments' | 'stamps'
  >('members');
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeEnvelopeId, setActiveEnvelopeId] = useState<string>('');
  const [studioInitialMode, setStudioInitialMode] = useState<'prepare' | 'sign'>('prepare');
  const [showNewModal, setShowNewModal] = useState(false);
  const [auditEnvelope, setAuditEnvelope] = useState<Envelope | null>(null);
  const [waModalTarget, setWaModalTarget] = useState<{
    envelope: Envelope;
    signerId?: string | null;
  } | null>(null);
  const [inviteModalMemberId, setInviteModalMemberId] = useState<string | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);

  // Workspace Data State (Production starts clean with zero demo transactions; Demo Mode populates seed data explicitly)
  const [departments, setDepartments] = useState<Department[]>(INITIAL_DEPARTMENTS);
  const [directory, setDirectory] = useState<DirectoryMember[]>([]);
  const [adminInviteMeta, setAdminInviteMeta] = useState<MemberAdminInviteMeta[]>([]);
  const [stamps, setStamps] = useState<OfficialStamp[]>([]);
  const [signatureRequests, setSignatureRequests] = useState<SignatureChangeRequest[]>([]);
  const [workflows, setWorkflows] = useState<ApprovalWorkflow[]>([]);
  const [envelopes, setEnvelopes] = useState<Envelope[]>([]);
  const [templates, setTemplates] = useState<WordTemplate[]>([]);
  const [whatsappLogs, setWhatsappLogs] = useState<WhatsAppLog[]>([]);
  const [notifications, setNotifications] = useState<SystemNotification[]>([]);
  const [pagesCache, setPagesCache] = useState<Record<string, DocumentPage[]>>({});
  const pagesCacheRef = useRef<Record<string, DocumentPage[]>>({});
  const [loadingPagesId, setLoadingPagesId] = useState<string | null>(null);

  const [serverWhatsAppStatus, setServerWhatsAppStatus] = useState<WhatsAppServerStatus>({
    cloudApiConfigured: false,
    webhookConfigured: false,
    whatsappWebAvailable: true,
  });

  useEffect(() => {
    authModeRef.current = authMode;
  }, [authMode]);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((curr) => (curr === msg ? null : curr));
    }, 5000);
  };

  // Check WhatsApp server status & test Firestore connectivity once
  useEffect(() => {
    testConnection().catch(() => {});
    fetch('/api/whatsapp/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && typeof data.whatsappWebAvailable === 'boolean') {
          setServerWhatsAppStatus(data);
        }
      })
      .catch(() => {});
  }, []);

  // Listen to Firebase Auth state (plus dev-only localhost ?autostart=1 preview mode)
  useEffect(() => {
    const isDevLocalAutostart =
      import.meta.env.DEV &&
      typeof window !== 'undefined' &&
      (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') &&
      new URLSearchParams(window.location.search).get('autostart') === '1';

    if (isDevLocalAutostart) {
      authModeRef.current = 'demo';
      setAuthMode('demo');
      setCurrentUser(INITIAL_DEMO_USER);
      setDirectory(INITIAL_DIRECTORY);
      setStamps(INITIAL_STAMPS);
      setWorkflows(INITIAL_APPROVAL_WORKFLOWS);
      setTemplates(INITIAL_TEMPLATES);
      const demoVars: Record<string, string> = {
        الإدارة: 'إدارة المشاريع',
        نوع_الإلتزام: 'مالي',
        المبلغ: '45,000',
        اسم_الجهة: 'مؤسسة البناء الحديث',
        المبررات: 'تأهيل وترميم منزل مستفيد وفق خطة الربع الأول المعتمدة',
        مدرج_بالموازنة: 'نعم',
        توصيات_المدير_المالي: 'البند مدرج بالموازنة التقديرية المعتمدة للعام المالي.',
        قرار_الرئيس_التنفيذي: 'موافق',
        ملاحظات_الرئيس_التنفيذي: 'يُعتمد الصرف وفق الأنظمة المتبعة.',
      };
      const demoPage = buildTemplatePage(DEFAULT_FINANCIAL_COMMITMENT_TEMPLATE, demoVars);
      const demoSigners: Signer[] = [
        {
          id: 'demo-sig-1',
          memberId: 'mem-1',
          name: 'خالد المنصور',
          roleTitle: 'مدير القسم',
          department: 'إدارة المشاريع',
          phone: '+966500000001',
          role: 'signer',
          order: 1,
          color: '#0F766E',
          status: 'signed',
          signedAt: '2026-12-09T09:15:00.000Z',
        },
        {
          id: 'demo-sig-2',
          memberId: 'mem-2',
          name: 'سلمان رده المالكي',
          roleTitle: 'المدير المالي (الأداء المالي)',
          department: 'الإدارة المالية',
          phone: '+966500000002',
          role: 'signer',
          order: 2,
          color: '#1D4ED8',
          status: 'signed',
          signedAt: '2026-12-09T10:20:00.000Z',
        },
        {
          id: 'demo-sig-3',
          memberId: 'mem-3',
          name: 'د. عبدالله بن علي آل دربه',
          roleTitle: 'الرئيس التنفيذي',
          department: 'الإدارة العليا',
          phone: '+966500000003',
          role: 'signer',
          order: 3,
          color: '#7C3AED',
          status: 'signed',
          signedAt: '2026-12-09T11:05:00.000Z',
        },
      ];
      const placements = DEFAULT_FINANCIAL_COMMITMENT_TEMPLATE.tabularConfig?.defaultFieldPlacements || [];
      const demoFields = buildTabularDefaultFields(placements, demoSigners, 'demo-fc').map((f) => ({
        ...f,
        value: f.type === 'date' ? '09/12/2026' : INITIAL_DEMO_USER.approvedSignatureUrl,
        signedAt: '2026-12-09T11:05:00.000Z',
      }));
      const completedDemoEnv: Envelope = {
        id: 'env-demo-fc-completed',
        orgId: INITIAL_DEMO_USER.orgId,
        referenceNumber: 'DOC-2026-6810',
        verificationCode: 'WTHQ-DEMO6810',
        title: DEFAULT_FINANCIAL_COMMITMENT_TEMPLATE.title,
        sourceType: 'template',
        fileName: 'نموذج-التزام-مالي.pdf',
        templateId: DEFAULT_FINANCIAL_COMMITMENT_TEMPLATE.id,
        templateVariables: demoVars,
        pages: [demoPage],
        status: 'completed',
        enforceSequence: true,
        createdBy: INITIAL_DEMO_USER.name,
        createdByUid: INITIAL_DEMO_USER.uid,
        createdAt: '2026-12-09T08:30:00.000Z',
        updatedAt: '2026-12-09T11:05:00.000Z',
        signers: demoSigners,
        fields: demoFields,
        notes: [],
        events: [
          {
            id: 'ev-demo-1',
            type: 'created',
            actorName: INITIAL_DEMO_USER.name,
            timestamp: '2026-12-09T08:30:00.000Z',
            details: 'تم إنشاء نموذج طلب الموافقة على التزام مالي',
            channel: 'platform',
          },
          {
            id: 'ev-demo-2',
            type: 'completed',
            actorName: 'منصة وثّق',
            timestamp: '2026-12-09T11:05:00.000Z',
            details: 'اكتملت جميع التوقيعات المعتمدة',
            channel: 'platform',
          },
        ],
      };
      setEnvelopes([completedDemoEnv]);
      setPagesCache({ [completedDemoEnv.id]: [demoPage] });
      setActiveEnvelopeId(completedDemoEnv.id);
      setAuthReady(true);
      return;
    }

    const unsubAuth = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        if (authModeRef.current !== 'demo') {
          setAuthMode('none');
          setCurrentUser(null);
          setHasPasswordProvider(false);
          setEnvelopes([]);
          setWhatsappLogs([]);
          setNotifications([]);
        }
        setAuthReady(true);
        return;
      }

      try {
        const isPasswordAccount = fbUser.providerData.some((p) => p.providerId === 'password');
        setHasPasswordProvider(isPasswordAccount);

        const profile = await bootstrapSignedInUser(fbUser);
        if (profile.accountStatus === 'suspended') {
          await signOut(auth);
          setAuthMode('none');
          setCurrentUser(null);
          setAuthError('تم إيقاف حسابك مؤقتاً من قِبل مدير النظام. يرجى التواصل مع الإدارة.');
          setAuthReady(true);
          return;
        }

        setCurrentUser(profile);
        setAuthMode('firebase');
        setAuthError(null);
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg === 'UNAUTHORIZED_UNREGISTERED_ACCOUNT') {
          await signOut(auth).catch(() => {});
          setAuthMode('none');
          setCurrentUser(null);
          setAuthError(
            'عذراً، هذا الحساب غير مسجّل في منصة وثّق. إنشاء الحسابات مقتصر على مدير النظام أو من يمنحه صلاحية إضافة الأعضاء فقط.'
          );
        } else {
          console.error('Auth bootstrap failed:', err);
          setAuthError('تعذر تحميل ملفك من قاعدة البيانات السحابية. يرجى المحاولة مجدداً.');
        }
      } finally {
        setAuthReady(true);
      }
    });

    return () => {
      unsubAuth();
    };
  }, []);

  // Subscribe to live RBAC-scoped Firestore collections (re-subscribes cleanly if Admin updates role/visibility)
  useEffect(() => {
    if (authMode !== 'firebase' || !currentUser) return;

    const unsub = subscribeOrgWorkspace(
      currentUser,
      {
        onUserProfile: async (u) => {
          if (u.accountStatus === 'suspended') {
            await signOut(auth);
            setAuthMode('none');
            setCurrentUser(null);
            setAuthError('تم إيقاف حسابك مؤقتاً من قِبل مدير النظام. يرجى التواصل مع الإدارة.');
            return;
          }
          setCurrentUser(u);
        },
        onDepartments: (items) => setDepartments(items),
        onDirectory: (items) => setDirectory(items),
        onStamps: (items) => setStamps(items),
        onSignatureRequests: (items) => setSignatureRequests(items),
        onWorkflows: (items) => setWorkflows(items),
        onTemplates: (items) => setTemplates(items.map(normalizeTemplateToOfficialLayout)),
        onEnvelopes: (items) => {
          setEnvelopes((prev) => {
            const prevPagesMap = new Map(
              prev.filter((e) => e.pages.length > 0).map((e) => [e.id, e.pages])
            );
            return items.map((env) => ({
              ...env,
              pages: prevPagesMap.get(env.id) || pagesCacheRef.current[env.id] || env.pages,
            }));
          });
        },
        onWhatsappLogs: (items) => setWhatsappLogs(items),
        onNotifications: (items) => setNotifications(items),
        onAdminInviteMeta: (items) => setAdminInviteMeta(items),
      },
      { isPasswordUser: hasPasswordProvider }
    );

    return () => {
      unsub();
    };
  }, [
    authMode,
    currentUser?.uid,
    currentUser?.role,
    currentUser?.envelopeVisibility,
    currentUser?.departmentId,
    currentUser?.canManageMembers,
    hasPasswordProvider,
  ]);

  // One-time-per-session backfill of participantUids/departmentIds on existing Firestore envelopes
  // (ensures transactions created on earlier builds or before member UID linking immediately reach all signers)
  const syncedAccessKeysRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (authMode !== 'firebase' || !currentUser || directory.length === 0 || envelopes.length === 0) {
      return;
    }
    const isAdminUser = currentUser.role === 'admin';
    for (const env of envelopes) {
      const canBackfill =
        isAdminUser ||
        (env.createdByUid === currentUser.uid &&
          (env.status === 'draft' || env.status === 'in_progress' || env.status === 'returned'));
      if (!canBackfill) continue;
      const diff = computeMissingEnvelopeAccessIndex(env, directory);
      if (!diff.needsSync) continue;
      const syncKey = `${env.id}:${diff.participantUids.join(',')}:${diff.departmentIds.join(',')}`;
      if (syncedAccessKeysRef.current.has(syncKey)) continue;
      syncedAccessKeysRef.current.add(syncKey);
      void syncEnvelopeAccessIndexCloud(env.id, diff.participantUids, diff.departmentIds);
    }
  }, [authMode, currentUser, directory, envelopes]);

  // Strict RBAC transaction visibility scoping (applies in both Firebase & Demo mode)
  const visibleEnvelopes = useMemo(() => {
    if (!currentUser) return [];
    return envelopes.filter((env) => canUserViewEnvelope(env, currentUser, directory));
  }, [envelopes, currentUser, directory]);

  // Load pages subcollection lazily for the active cloud envelope (supports Desktop & Mobile)
  const resolvedActiveEnvelope = useMemo(
    () => visibleEnvelopes.find((e) => e.id === activeEnvelopeId) || visibleEnvelopes[0] || null,
    [visibleEnvelopes, activeEnvelopeId]
  );

  useEffect(() => {
    if (authMode !== 'firebase' || !resolvedActiveEnvelope) return;
    const targetId = resolvedActiveEnvelope.id;
    if (resolvedActiveEnvelope.pages.length > 0) return;

    const cached = pagesCacheRef.current[targetId];
    if (cached && cached.length > 0) {
      setEnvelopes((prev) => prev.map((e) => (e.id === targetId ? { ...e, pages: cached } : e)));
      return;
    }

    let cancelled = false;
    setLoadingPagesId(targetId);

    loadEnvelopePagesCloud(targetId)
      .then((loadedPages) => {
        if (cancelled) return;
        let finalPages = loadedPages;
        if (finalPages.length === 0 && resolvedActiveEnvelope.templateId) {
          const tpl = templates.find((t) => t.id === resolvedActiveEnvelope.templateId);
          if (tpl) {
            finalPages = [buildTemplatePage(tpl, resolvedActiveEnvelope.templateVariables || {})];
          }
        }
        if (finalPages.length > 0) {
          pagesCacheRef.current = { ...pagesCacheRef.current, [targetId]: finalPages };
          setPagesCache((prev) => ({ ...prev, [targetId]: finalPages }));
          setEnvelopes((prev) =>
            prev.map((e) => (e.id === targetId ? { ...e, pages: finalPages } : e))
          );
        }
      })
      .catch((err) => console.error('Failed loading envelope pages:', err))
      .finally(() => {
        if (!cancelled) {
          setLoadingPagesId((curr) => (curr === targetId ? null : curr));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [authMode, resolvedActiveEnvelope?.id, resolvedActiveEnvelope?.pages.length, templates]);


  const handleGoogleSignIn = async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(mapAuthErrorToArabic(err));
    } finally {
      setSigningIn(false);
    }
  };

  const handleEmailSignIn = async (email: string, password: string) => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithEmailAndPassword(auth, email, password);
    } catch (err) {
      setAuthError(mapAuthErrorToArabic(err));
    } finally {
      setSigningIn(false);
    }
  };

  const handleForgotPassword = async (email: string) => {
    try {
      auth.languageCode = 'ar';
      await sendPasswordResetEmail(auth, email);
    } catch (err) {
      throw new Error(mapAuthErrorToArabic(err));
    }
  };

  const handleLogout = async () => {
    if (authMode === 'firebase') {
      await signOut(auth);
    }
    setAuthMode('none');
    setCurrentUser(null);
    setDemoTempPasswordHint(undefined);
    setToastMessage(null);
    setActiveTab('dashboard');
  };

  // Mandatory first-login password change handler
  const handleCompleteMandatoryPasswordChange = async (
    newPassword: string,
    currentPassword?: string
  ) => {
    if (!currentUser) return;
    const nowIso = new Date().toISOString();

    if (authMode === 'firebase') {
      const fbUser = auth.currentUser;
      if (!fbUser) {
        throw new Error('انتهت جلسة تسجيل الدخول. يرجى تسجيل الدخول مرة أخرى.');
      }
      if (currentPassword && fbUser.email) {
        const credential = EmailAuthProvider.credential(fbUser.email, currentPassword);
        await reauthenticateWithCredential(fbUser, credential);
      }
      await updatePassword(fbUser, newPassword);
      await completeMandatoryPasswordChangeCloud(currentUser);
      setCurrentUser((prev) =>
        prev
          ? { ...prev, mustChangePassword: false, passwordChangedAt: nowIso, updatedAt: nowIso }
          : prev
      );
    } else {
      setCurrentUser((prev) =>
        prev
          ? { ...prev, mustChangePassword: false, passwordChangedAt: nowIso, updatedAt: nowIso }
          : prev
      );
      setDirectory((prev) =>
        prev.map((m) =>
          m.memberId === currentUser.uid || m.uid === currentUser.uid
            ? { ...m, mustChangePassword: false, updatedAt: nowIso }
            : m
        )
      );
      setAdminInviteMeta((prev) =>
        prev.map((meta) =>
          meta.memberId === currentUser.uid
            ? { ...meta, status: 'accepted', tempPassword: undefined, updatedAt: nowIso }
            : meta
        )
      );
      setDemoTempPasswordHint(undefined);
    }

    if (currentUser.signatureStatus === 'unregistered') {
      setActiveTab('profile');
      showToast('تم تغيير كلمة المرور بنجاح. يمكنك الآن إضافة توقيعك الثابت لاعتماده.');
    } else {
      showToast('تم تغيير كلمة المرور وتأمين حسابك بنجاح.');
    }
  };

  // Public QR Verification Route (accessible with or without login)
  const localVerifyEnvelope = useMemo(() => {
    if (!verifyCode) return null;
    return envelopes.find((e) => e.verificationCode === verifyCode) || null;
  }, [verifyCode, envelopes]);

  const localVerifyFallback = useMemo(
    () => (localVerifyEnvelope ? buildVerificationRecord(localVerifyEnvelope) : null),
    [localVerifyEnvelope]
  );

  if (verifyCode) {
    return (
      <QrVerifyView
        code={verifyCode}
        localFallbackRecord={localVerifyFallback}
        onSyncStaleRecord={
          authMode === 'firebase' && localVerifyEnvelope
            ? () => syncVerificationRecordCloud(localVerifyEnvelope)
            : undefined
        }
        onExitVerify={() => {
          setVerifyCode(null);
          const url = new URL(window.location.href);
          url.searchParams.delete('verify');
          window.history.replaceState({}, '', url.toString());
        }}
      />
    );
  }

  // Loading auth state
  if (!authReady) {
    return (
      <div
        dir="rtl"
        className="min-h-screen bg-[#F8FAFC] flex items-center justify-center text-sm text-slate-500"
      >
        جاري تهيئة منصة وثّق...
      </div>
    );
  }

  // Unauthenticated -> Show LoginView (Closed Registration: no public signup or demo bypass)
  if (!currentUser || authMode === 'none') {
    return (
      <LoginView
        onGoogleSignIn={handleGoogleSignIn}
        onEmailSignIn={handleEmailSignIn}
        onForgotPassword={handleForgotPassword}
        signingIn={signingIn}
        errorMessage={authError}
      />
    );
  }

  // Mandatory First-Login Password Change Gate (blocks all app access until changed)
  if (currentUser.mustChangePassword) {
    return (
      <ForcePasswordChangeView
        currentUser={currentUser}
        authMode={authMode}
        tempPasswordHint={demoTempPasswordHint}
        onChangePassword={handleCompleteMandatoryPasswordChange}
        onLogout={handleLogout}
      />
    );
  }

  const activeEnvelope = resolvedActiveEnvelope;

  const handleOpenStudio = (envelopeId: string, initialMode: 'prepare' | 'sign' = 'prepare') => {
    const targetEnv = envelopes.find((e) => e.id === envelopeId);
    const safeMode =
      initialMode === 'prepare' && targetEnv && canUserEditEnvelopeLayout(targetEnv, currentUser)
        ? 'prepare'
        : 'sign';
    setActiveEnvelopeId(envelopeId);
    setStudioInitialMode(safeMode);
    setActiveTab('studio');
  };

  const handleCreateEnvelope = async (payload: {
    title: string;
    sourceType: DocumentSourceType;
    fileName: string;
    pages: DocumentPage[];
    templateId?: string;
    templateVariables?: Record<string, string>;
    slaHours: number;
    workflowId?: string;
  }) => {
    const now = new Date().toISOString();
    const id = `env-${Date.now()}`;
    const refNum = `DOC-${new Date().getFullYear()}-${String(
      Math.floor(1000 + Math.random() * 9000)
    )}`;
    const verificationCode = generateVerificationCode('WTHQ');

    let signers: Signer[] = [];
    let fields: SignatureField[] = [];
    let enforceSequence = true;

    const rawChosenTemplate = payload.templateId
      ? templates.find((t) => t.id === payload.templateId)
      : undefined;
    const chosenTemplate = rawChosenTemplate
      ? normalizeTemplateToOfficialLayout(rawChosenTemplate)
      : undefined;
    const isFinancialCommitment = Boolean(
      chosenTemplate?.tabularConfig?.formKind === 'financial_commitment' ||
        isFinancialCommitmentTitle(payload.title)
    );
    const tabularPlacements =
      chosenTemplate?.tabularConfig?.defaultFieldPlacements ||
      (isFinancialCommitment ? FINANCIAL_COMMITMENT_DEFAULT_PLACEMENTS : undefined);

    const chosenWf = payload.workflowId
      ? workflows.find((w) => w.id === payload.workflowId)
      : undefined;

    if (chosenWf) {
      enforceSequence = chosenWf.enforceSequence;
      const built = buildWorkflowSignersAndFields(chosenWf, directory, {
        idPrefix: `${Date.now()}`,
        skipDefaultFields: Boolean(tabularPlacements),
      });
      signers = built.signers;
      fields = built.fields;
    } else {
      const m1 = directory[1] || directory[0];
      const m2 = directory[2] || directory[0];
      const s1Id = `sig-${Date.now()}-1`;
      const s2Id = `sig-${Date.now()}-2`;
      if (m1) {
        signers.push({
          id: s1Id,
          memberId: m1.memberId,
          name: m1.name,
          roleTitle: m1.roleTitle,
          department: m1.departmentName,
          phone: m1.phone || '+966501112233',
          role: 'signer',
          order: 1,
          color: getSignerColor(0),
          status: 'waiting',
        });
        fields.push({
          id: `fld-${Date.now()}-1`,
          signerId: s1Id,
          type: 'signature',
          page: 1,
          x: 62,
          y: 74,
          width: 24,
          height: 9,
          label: `توقيع ${m1.name}`,
          required: true,
        });
      }
      if (m2 && m2.memberId !== m1?.memberId) {
        signers.push({
          id: s2Id,
          memberId: m2.memberId,
          name: m2.name,
          roleTitle: m2.roleTitle,
          department: m2.departmentName,
          phone: m2.phone || '+966552223344',
          role: 'signer',
          order: 2,
          color: getSignerColor(1),
          status: 'waiting',
        });
        fields.push({
          id: `fld-${Date.now()}-2`,
          signerId: s2Id,
          type: 'signature',
          page: 1,
          x: 14,
          y: 74,
          width: 24,
          height: 9,
          label: `توقيع ${m2.name}`,
          required: true,
        });
      }
    }

    const syncedSigners = syncSignerTurnStatuses(signers, enforceSequence, 'draft');
    if (tabularPlacements && tabularPlacements.length > 0) {
      fields = buildTabularDefaultFields(tabularPlacements, syncedSigners, `fld-tab-${Date.now()}`);
    }

    const accessIndex = computeEnvelopeAccessIndex(
      { createdByUid: currentUser.uid, signers: syncedSigners },
      directory,
      currentUser.departmentId
    );

    const created: Envelope = {
      id,
      orgId: ORG_ID,
      referenceNumber: refNum,
      verificationCode,
      title: payload.title,
      sourceType: payload.sourceType,
      fileName: payload.fileName,
      templateId: payload.templateId,
      templateVariables: payload.templateVariables,
      pages: payload.pages,
      status: 'draft',
      enforceSequence,
      slaHours: payload.slaHours,
      createdByUid: currentUser.uid,
      createdBy: currentUser.name,
      createdAt: now,
      updatedAt: now,
      departmentIds: accessIndex.departmentIds,
      participantUids: accessIndex.participantUids,
      signers: syncedSigners,
      fields,
      notes: [],
      events: [
        {
          id: `ev-${Date.now()}`,
          type: 'created',
          actorName: currentUser.name,
          actorRole: currentUser.roleTitle || 'منشئ المعاملة',
          timestamp: now,
          details: chosenWf
            ? `إنشاء معاملة جديدة وتطبيق مسار «${chosenWf.name}» (مهلة SLA: ${payload.slaHours} ساعة).`
            : `إنشاء معاملة جديدة (${payload.fileName}) بمهلة SLA: ${payload.slaHours} ساعة.`,
          channel: 'platform',
        },
      ],
    };

    setEnvelopes((prev) => [created, ...prev]);
    pagesCacheRef.current = { ...pagesCacheRef.current, [created.id]: created.pages };
    setPagesCache((prev) => ({ ...prev, [created.id]: created.pages }));
    setActiveEnvelopeId(created.id);
    setStudioInitialMode('prepare');
    setActiveTab('studio');

    if (authMode === 'firebase') {
      await saveEnvelopeCloud(created, true, true, directory, currentUser.departmentId);
    }
  };

  const handleUseTemplate = (rawTemplate: WordTemplate) => {
    const template = normalizeTemplateToOfficialLayout(rawTemplate);
    const defaults = buildInitialTemplateVariables(template);
    handleCreateEnvelope({
      title: template.title,
      sourceType: 'template',
      fileName: `${template.refCode}.docx`,
      pages: [buildTemplatePage(template, defaults)],
      templateId: template.id,
      templateVariables: defaults,
      slaHours: 48,
      workflowId: template.defaultWorkflowId,
    });
  };

  const handleUpdateEnvelope = async (updated: Envelope) => {
    const prevEnv = envelopes.find((e) => e.id === updated.id);
    const accessIndex = computeEnvelopeAccessIndex(updated, directory, currentUser.departmentId);
    const enrichedUpdated: Envelope = {
      ...updated,
      participantUids:
        directory.length > 0
          ? accessIndex.participantUids
          : Array.from(
              new Set([...(updated.participantUids || []), ...accessIndex.participantUids])
            ).slice(0, 25),
      departmentIds:
        directory.length > 0
          ? accessIndex.departmentIds
          : Array.from(
              new Set([...(updated.departmentIds || []), ...accessIndex.departmentIds])
            ).slice(0, 12),
    };
    const pagesChanged = Boolean(
      enrichedUpdated.pages.length > 0 &&
        (enrichedUpdated.status === 'draft' || enrichedUpdated.status === 'returned') &&
        (!prevEnv ||
          prevEnv.fileName !== enrichedUpdated.fileName ||
          prevEnv.pages !== enrichedUpdated.pages)
    );
    if (pagesChanged) {
      pagesCacheRef.current = {
        ...pagesCacheRef.current,
        [enrichedUpdated.id]: enrichedUpdated.pages,
      };
      setPagesCache((prev) => ({ ...prev, [enrichedUpdated.id]: enrichedUpdated.pages }));
    }
    setEnvelopes((prev) => prev.map((e) => (e.id === enrichedUpdated.id ? enrichedUpdated : e)));
    if (auditEnvelope?.id === enrichedUpdated.id) {
      setAuditEnvelope(enrichedUpdated);
    }
    if (authMode === 'firebase') {
      try {
        await saveEnvelopeCloud(
          enrichedUpdated,
          false,
          pagesChanged,
          directory,
          currentUser.departmentId
        );
      } catch (err) {
        console.error('Failed to save envelope update to Firestore:', err);
        if (prevEnv) {
          setEnvelopes((prev) => prev.map((e) => (e.id === prevEnv.id ? prevEnv : e)));
          if (auditEnvelope?.id === prevEnv.id) {
            setAuditEnvelope(prevEnv);
          }
        }
        showToast('تعذر حفظ تحديث المعاملة في السحابة. يرجى المحاولة مرة أخرى.');
      }
    }
  };

  const handleDeleteDraft = async (env: Envelope) => {
    setEnvelopes((prev) => prev.filter((e) => e.id !== env.id));
    if (activeEnvelopeId === env.id) {
      setActiveTab('dashboard');
    }
    if (authMode === 'firebase') {
      await deleteEnvelopeCloud(env, currentUser.role === 'admin');
    }
    showToast(`تم حذف المعاملة «${env.title}» نهائياً.`);
  };

  const handleBulkDeleteEnvelopes = async (targets: Envelope[]) => {
    if (targets.length === 0) return;
    const idSet = new Set(targets.map((e) => e.id));
    if (authMode === 'firebase') {
      for (const env of targets) {
        await deleteEnvelopeCloud(env, currentUser.role === 'admin');
      }
    }
    setEnvelopes((prev) => prev.filter((e) => !idSet.has(e.id)));
    if (activeEnvelopeId && idSet.has(activeEnvelopeId)) {
      setActiveTab('dashboard');
    }
    showToast(`تم حذف ${targets.length} معاملات نهائياً.`);
  };

  const handlePurgeDemoTransactions = async () => {
    const demoIdSet = new Set<string>(SEEDED_DEMO_ENVELOPE_IDS);
    const demoWaSet = new Set<string>(SEEDED_DEMO_WA_LOG_IDS);
    if (authMode === 'firebase') {
      await cleanupSeededDemoTransactionsCloud();
    }
    setEnvelopes((prev) => prev.filter((e) => !demoIdSet.has(e.id)));
    setWhatsappLogs((prev) => prev.filter((l) => !demoWaSet.has(l.id)));
    showToast('تم حذف جميع المعاملات التجريبية الافتراضية بنجاح.');
  };

  const handlePurgeAllEnvelopes = async () => {
    await handleBulkDeleteEnvelopes(envelopes);
  };

  const handleDeleteMember = async (member: DirectoryMember) => {
    if (!canDeleteMember(member, currentUser)) return;
    if (authMode === 'firebase') {
      await deleteDirectoryMemberCloud(member, currentUser.uid);
    }
    setDirectory((prev) => prev.filter((m) => m.memberId !== member.memberId));
    setAdminInviteMeta((prev) => prev.filter((m) => m.memberId !== member.memberId));
    setSignatureRequests((prev) =>
      prev.filter((r) => r.userId !== member.memberId && (!member.uid || r.userId !== member.uid))
    );
    showToast(`تم حذف العضو «${member.name}» نهائياً ومنع دخوله للمنصة.`);
  };

  const handlePurgeDemoMembers = async () => {
    const demoMemberSet = new Set<string>(SEEDED_DEMO_MEMBER_IDS);
    if (authMode === 'firebase') {
      await cleanupSeededDemoMembersCloud(currentUser.uid);
    }
    setDirectory((prev) =>
      prev.filter((m) => !demoMemberSet.has(m.memberId) || m.uid === currentUser.uid || m.memberId === currentUser.uid)
    );
    setAdminInviteMeta((prev) => prev.filter((m) => !demoMemberSet.has(m.memberId)));
    setSignatureRequests((prev) => prev.filter((r) => !demoMemberSet.has(r.userId)));
    showToast('تم حذف جميع الأعضاء التجريبيين الافتراضيين بنجاح.');
  };

  const handleDeleteTemplate = async (templateId: string) => {
    if (authMode === 'firebase') {
      await deleteTemplateCloud(templateId);
    }
    setTemplates((prev) => prev.filter((t) => t.id !== templateId));
    showToast('تم حذف القالب نهائياً.');
  };

  const handleDeleteWhatsAppLog = async (logId: string) => {
    if (authMode === 'firebase') {
      await deleteWhatsAppLogCloud(logId);
    }
    setWhatsappLogs((prev) => prev.filter((l) => l.id !== logId));
    showToast('تم حذف سجل إشعار الواتساب.');
  };

  const handleClearWhatsAppLogs = async () => {
    const ids = whatsappLogs.map((l) => l.id);
    if (authMode === 'firebase' && ids.length > 0) {
      await clearWhatsAppLogsCloud(ids);
    }
    setWhatsappLogs([]);
    showToast('تم مسح سجل إشعارات الواتساب بالكامل.');
  };

  const handleUpdateOwnPhone = async (phone: string) => {
    const cleanPhone = phone.trim();
    const nowIso = new Date().toISOString();
    if (authMode === 'firebase') {
      await updateOwnPhoneCloud(currentUser.uid, cleanPhone);
    }
    setCurrentUser((prev) => (prev ? { ...prev, phone: cleanPhone, updatedAt: nowIso } : prev));
    setDirectory((prev) =>
      prev.map((m) =>
        m.uid === currentUser.uid || m.memberId === currentUser.uid
          ? { ...m, phone: cleanPhone, updatedAt: nowIso }
          : m
      )
    );
    showToast('تم تحديث رقم الجوال بنجاح.');
  };

  const handleVoluntaryChangePassword = async (
    currentPasswordInput: string,
    newPasswordInput: string
  ) => {
    const nowIso = new Date().toISOString();
    if (authMode === 'firebase') {
      const fbUser = auth.currentUser;
      if (!fbUser || !fbUser.email) {
        throw new Error('انتهت جلسة تسجيل الدخول. يرجى تسجيل الدخول مرة أخرى.');
      }
      try {
        const credential = EmailAuthProvider.credential(fbUser.email, currentPasswordInput);
        await reauthenticateWithCredential(fbUser, credential);
        await updatePassword(fbUser, newPasswordInput);
        await recordOwnPasswordChangedCloud(currentUser);
      } catch (err) {
        throw new Error(mapAuthErrorToArabic(err));
      }
    }
    setCurrentUser((prev) =>
      prev
        ? { ...prev, mustChangePassword: false, passwordChangedAt: nowIso, updatedAt: nowIso }
        : prev
    );
    showToast('تم تغيير كلمة المرور بنجاح.');
  };

  const handleLogWhatsAppDispatched = async (
    envelopeId: string,
    log: WhatsAppLog,
    auditDetails: string,
    channel: 'whatsapp_web' | 'whatsapp_api'
  ) => {
    setWhatsappLogs((prev) => [log, ...prev]);
    let targetUpdated: Envelope | null = null;
    setEnvelopes((prev) =>
      prev.map((env) => {
        if (env.id !== envelopeId) return env;
        const nextEnv: Envelope = {
          ...env,
          updatedAt: log.timestamp,
          events: [
            ...env.events,
            {
              id: `ev-wa-${Date.now()}`,
              type: 'whatsapp_sent',
              actorName: 'نظام الإشعارات',
              actorRole: channel === 'whatsapp_web' ? 'واتساب ويب' : 'WhatsApp API',
              timestamp: log.timestamp,
              details: auditDetails,
              channel,
            },
          ],
        };
        targetUpdated = nextEnv;
        return nextEnv;
      })
    );

    if (authMode === 'firebase') {
      await saveWhatsAppLogCloud(log, currentUser.uid);
      if (targetUpdated) {
        await saveEnvelopeCloud(targetUpdated, false, false, directory, currentUser.departmentId);
      }
    }
  };

  const handleMarkNotificationRead = async (notificationId: string) => {
    const nowIso = new Date().toISOString();
    setNotifications((prev) =>
      prev.map((n) => (n.id === notificationId ? { ...n, read: true, readAt: nowIso } : n))
    );
    if (authMode === 'firebase') {
      await markNotificationReadCloud(notificationId);
    }
  };

  const handleMarkAllNotificationsRead = async () => {
    const unreadIds = notifications.filter((n) => !n.read).map((n) => n.id);
    if (unreadIds.length === 0) return;
    const nowIso = new Date().toISOString();
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true, readAt: n.readAt || nowIso })));
    if (authMode === 'firebase') {
      await markAllNotificationsReadCloud(unreadIds);
    }
  };

  const handleDeleteNotification = async (notificationId: string) => {
    setNotifications((prev) => prev.filter((n) => n.id !== notificationId));
    if (authMode === 'firebase') {
      await deleteNotificationCloud(notificationId);
    }
  };

  /**
   * Automatically dispatches BOTH an in-app System Notification AND a WhatsApp notification
   * immediately when a signer finalizes their turn (or when an envelope is dispatched).
   * - If WhatsApp Cloud API / Webhook is configured on the server: sends silently via `/api/whatsapp/send`.
   * - Otherwise: saves the prepared WhatsApp notification in logs + immediately opens 1-click WhatsApp Web modal.
   */
  const handleAutoNotifyNextTurn = async (
    updatedEnvelope: Envelope,
    nextSigner: Signer,
    actorName: string,
    isInitialDispatch = false
  ) => {
    const nowIso = new Date().toISOString();

    // 1. In-app System Notification(s) for nextSigner (and active delegate if any)
    const recipients = resolveSignerRecipientUids(nextSigner, directory, nowIso);
    for (let idx = 0; idx < recipients.length; idx++) {
      const rec = recipients[idx];
      const notif = buildSystemNotificationForTurn({
        orgId: ORG_ID,
        envelope: updatedEnvelope,
        recipientUid: rec.uid,
        recipientName: rec.name,
        kind: 'turn_ready',
        actorName,
        createdByUid: currentUser.uid,
        signerOrder: nextSigner.order,
        isInitialDispatch,
        idSuffix: `${Date.now()}-${idx}-${Math.floor(Math.random() * 900 + 100)}`,
        nowIso,
      });

      if (authMode === 'firebase') {
        void createSystemNotificationCloud(notif, currentUser.uid);
      }
      if (rec.uid === currentUser.uid || authMode === 'demo') {
        setNotifications((prev) =>
          prev.some((n) => n.id === notif.id) ? prev : [notif, ...prev]
        );
      }
    }

    // 2. Automatic WhatsApp Notification for nextSigner (or active delegate)
    const activeRecipient = recipients.find((r) => r.isDelegate) || recipients[0];
    const adminMetaPhone = nextSigner.memberId
      ? adminInviteMeta.find((m) => m.memberId === nextSigner.memberId)?.phone
      : undefined;
    const bestPhone = activeRecipient?.phone || adminMetaPhone || nextSigner.phone || '';
    const totalSigners = updatedEnvelope.signers.filter((s) => s.role === 'signer').length;
    const baseUrl = getEffectiveAppBaseUrl();
    const { message, waWebUrl } = buildWhatsAppNotification({
      recipientName: activeRecipient?.name || nextSigner.name,
      phone: bestPhone,
      documentTitle: updatedEnvelope.title,
      referenceNumber: updatedEnvelope.referenceNumber,
      role: nextSigner.role,
      sequenceOrder: nextSigner.order,
      totalSigners,
      noteText: isInitialDispatch
        ? `توجد لديك معاملة قابلة للتوقيع الآن مرسلة من ${actorName}.`
        : `توجد لديك معاملة قابلة للتوقيع الآن بعد اعتماد ${actorName}.`,
      signingUrl: baseUrl,
    });

    const canSendAutomatically =
      serverWhatsAppStatus.cloudApiConfigured || serverWhatsAppStatus.webhookConfigured;

    if (canSendAutomatically && bestPhone.trim()) {
      const mode = serverWhatsAppStatus.cloudApiConfigured ? 'cloud_api' : 'webhook';
      const channel = mode === 'cloud_api' ? 'whatsapp_api' : 'webhook';
      try {
        const idToken = auth.currentUser ? await auth.currentUser.getIdToken() : null;
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (idToken) headers.Authorization = `Bearer ${idToken}`;
        const res = await fetch('/api/whatsapp/send', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            phone: bestPhone,
            message,
            mode,
            recipientName: activeRecipient?.name || nextSigner.name,
            envelopeTitle: updatedEnvelope.title,
            referenceNumber: updatedEnvelope.referenceNumber,
          }),
        });
        const data = await res.json().catch(() => ({}));
        const delivered = Boolean(res.ok && data.delivered);

        const waLog: WhatsAppLog = {
          id: `wa-auto-${Date.now()}`,
          orgId: ORG_ID,
          envelopeId: updatedEnvelope.id,
          envelopeTitle: updatedEnvelope.title,
          recipientName: activeRecipient?.name || nextSigner.name,
          phone: bestPhone,
          channel,
          status: delivered ? 'sent' : 'preview_ready',
          message,
          waWebUrl: data.waWebUrl || waWebUrl,
          createdByUid: currentUser.uid,
          timestamp: nowIso,
        };
        await handleLogWhatsAppDispatched(
          updatedEnvelope.id,
          waLog,
          delivered
            ? `إرسال إشعار واتساب تلقائي فوري إلى ${waLog.recipientName} بتوفر المعاملة للتوقيع.`
            : `تجهيز إشعار واتساب تلقائي إلى ${waLog.recipientName} بتوفر المعاملة للتوقيع.`,
          delivered ? 'whatsapp_api' : 'whatsapp_web'
        );

        if (delivered) {
          showToast(
            `تم إرسال إشعار النظام والواتساب تلقائياً إلى ${waLog.recipientName} (${updatedEnvelope.referenceNumber}).`
          );
          return;
        }
      } catch (err) {
        console.warn('Automatic server WhatsApp dispatch failed, falling back to WhatsApp Web:', err);
      }
    }

    // Fallback when WhatsApp Business API / Webhook is not configured on server:
    // Record automatic notification in WhatsApp log & surface 1-click WhatsApp Web launch modal
    const fallbackLog: WhatsAppLog = {
      id: `wa-auto-${Date.now()}`,
      orgId: ORG_ID,
      envelopeId: updatedEnvelope.id,
      envelopeTitle: updatedEnvelope.title,
      recipientName: activeRecipient?.name || nextSigner.name,
      phone: bestPhone,
      channel: 'whatsapp_web',
      status: 'preview_ready',
      message,
      waWebUrl,
      createdByUid: currentUser.uid,
      timestamp: nowIso,
    };
    void handleLogWhatsAppDispatched(
      updatedEnvelope.id,
      fallbackLog,
      `إرسال إشعار النظام تلقائياً وتجهيز رسالة الواتساب إلى ${fallbackLog.recipientName}.`,
      'whatsapp_web'
    );
    showToast(
      `تم إرسال إشعار النظام تلقائياً إلى ${fallbackLog.recipientName} وتجهيز رسالة الواتساب.`
    );
    setWaModalTarget({ envelope: updatedEnvelope, signerId: nextSigner.id });
  };

  /**
   * Sends automatic in-app System Notification to the envelope creator when all signatures
   * complete, or when a signer returns or rejects the transaction.
   */
  const handleNotifyEnvelopeEvent = async (
    updatedEnvelope: Envelope,
    kind: 'envelope_completed' | 'envelope_returned' | 'envelope_rejected',
    actorName: string,
    reason?: string
  ) => {
    const targetUid = updatedEnvelope.createdByUid;
    if (!targetUid) return;
    const nowIso = new Date().toISOString();
    const notif = buildSystemNotificationForTurn({
      orgId: ORG_ID,
      envelope: updatedEnvelope,
      recipientUid: targetUid,
      recipientName: updatedEnvelope.createdBy || 'منشئ المعاملة',
      kind,
      actorName,
      createdByUid: currentUser.uid,
      reason,
      idSuffix: `${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
      nowIso,
    });

    if (authMode === 'firebase') {
      void createSystemNotificationCloud(notif, currentUser.uid);
    }
    if (targetUid === currentUser.uid || authMode === 'demo') {
      setNotifications((prev) =>
        prev.some((n) => n.id === notif.id) ? prev : [notif, ...prev]
      );
    }
    if (kind === 'envelope_completed') {
      showToast(`اكتملت جميع التوقيعات على «${updatedEnvelope.title}» وتم إشعار منشئ المعاملة.`);
    }
  };

  const handleSubmitSignatureRequest = async (
    requestType: 'initial' | 'change',
    proposedSignatureUrl: string,
    reason: string
  ) => {
    if (authMode === 'firebase') {
      await submitSignatureRequestCloud(currentUser, requestType, proposedSignatureUrl, reason);
      return;
    }

    const now = new Date().toISOString();
    const newReq: SignatureChangeRequest = {
      id: `sigreq-${Date.now()}`,
      orgId: ORG_ID,
      userId: currentUser.uid,
      userName: currentUser.name,
      departmentName: currentUser.departmentName,
      requestType,
      proposedSignatureUrl,
      reason,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    };
    setSignatureRequests((prev) => [newReq, ...prev]);
    const nextSigStatus =
      currentUser.signatureStatus === 'approved' ? 'approved' : 'pending_approval';
    setCurrentUser((prev) =>
      prev
        ? {
            ...prev,
            pendingSignatureUrl: proposedSignatureUrl,
            signatureStatus: nextSigStatus,
            updatedAt: now,
          }
        : prev
    );
    setDirectory((prev) =>
      prev.map((m) =>
        m.memberId === currentUser.uid || m.uid === currentUser.uid
          ? { ...m, signatureStatus: nextSigStatus, updatedAt: now }
          : m
      )
    );
  };

  const handleReviewSignatureRequest = async (
    req: SignatureChangeRequest,
    decision: 'approved' | 'rejected',
    adminNote: string
  ) => {
    if (authMode === 'firebase') {
      await reviewSignatureRequestCloud(req, decision, currentUser.name, adminNote);
      return;
    }

    const now = new Date().toISOString();
    setSignatureRequests((prev) =>
      prev.map((r) =>
        r.id === req.id
          ? { ...r, status: decision, adminNote, reviewedBy: currentUser.name, updatedAt: now }
          : r
      )
    );

    if (decision === 'approved') {
      setDirectory((prev) =>
        prev.map((m) =>
          m.memberId === req.userId || m.uid === req.userId
            ? {
                ...m,
                signatureStatus: 'approved',
                approvedSignatureUrl: req.proposedSignatureUrl,
                updatedAt: now,
              }
            : m
        )
      );
      if (currentUser.uid === req.userId) {
        setCurrentUser((prev) =>
          prev
            ? {
                ...prev,
                signatureStatus: 'approved',
                approvedSignatureUrl: req.proposedSignatureUrl,
                updatedAt: now,
              }
            : prev
        );
      }
    } else if (req.requestType === 'initial') {
      setDirectory((prev) =>
        prev.map((m) =>
          m.memberId === req.userId || m.uid === req.userId
            ? { ...m, signatureStatus: 'unregistered', updatedAt: now }
            : m
        )
      );
    }
  };

  const handleUpdateDelegation = async (delegation: {
    delegationActive: boolean;
    delegateUid?: string;
    delegateName?: string;
    delegationStart?: string;
    delegationEnd?: string;
  }) => {
    if (authMode === 'firebase') {
      await updateDelegationCloud(currentUser.uid, delegation);
      return;
    }

    const now = new Date().toISOString();
    setCurrentUser((prev) => (prev ? { ...prev, ...delegation, updatedAt: now } : prev));
    setDirectory((prev) =>
      prev.map((m) =>
        m.memberId === currentUser.uid || m.uid === currentUser.uid
          ? {
              ...m,
              delegationActive: delegation.delegationActive,
              delegateMemberId: delegation.delegateUid,
              delegateName: delegation.delegateName,
              delegationStart: delegation.delegationStart,
              delegationEnd: delegation.delegationEnd,
              updatedAt: now,
            }
          : m
      )
    );
  };

  const handleSaveDepartment = async (dept: Department, isNew: boolean) => {
    if (authMode === 'firebase') {
      await saveDepartmentCloud(dept, isNew);
      return;
    }
    setDepartments((prev) =>
      isNew ? [...prev, dept] : prev.map((d) => (d.id === dept.id ? dept : d))
    );
  };

  const handleDeleteDepartment = async (deptId: string) => {
    if (authMode === 'firebase') {
      await deleteDepartmentCloud(deptId);
      return;
    }
    setDepartments((prev) => prev.filter((d) => d.id !== deptId));
  };

  const handleSaveMember = async (member: DirectoryMember, isNew: boolean) => {
    if (authMode === 'firebase') {
      await saveDirectoryMemberCloud(member, isNew);
      return;
    }
    setDirectory((prev) =>
      isNew ? [member, ...prev] : prev.map((m) => (m.memberId === member.memberId ? member : m))
    );
  };

  const handleCreateDirectMember = async (payload: {
    name: string;
    roleTitle: string;
    employeeNumber?: string;
    departmentId: string;
    departmentName: string;
    role: UserRole;
    envelopeVisibility?: EnvelopeVisibilityScope;
    canManageMembers?: boolean;
    phone: string;
    email: string;
  }) => {
    const isCreatorAdmin = currentUser.role === 'admin';
    const assignedRole =
      !isCreatorAdmin && payload.role === 'admin' ? 'manager' : payload.role;
    const assignedCanManage = isCreatorAdmin ? Boolean(payload.canManageMembers) : false;
    const assignedVisibility =
      assignedRole === 'admin'
        ? 'all'
        : !isCreatorAdmin && payload.envelopeVisibility === 'all'
        ? 'department'
        : payload.envelopeVisibility || getDefaultEnvelopeVisibility(assignedRole);

    if (authMode === 'firebase') {
      try {
        const { member, adminMeta } = await provisionDirectMemberAccountCloud({
          creator: currentUser,
          name: payload.name,
          roleTitle: payload.roleTitle,
          employeeNumber: payload.employeeNumber,
          departmentId: payload.departmentId,
          departmentName: payload.departmentName,
          role: assignedRole,
          envelopeVisibility: assignedVisibility,
          canManageMembers: assignedCanManage,
          phone: payload.phone,
          email: payload.email,
        });
        setDirectory((prev) => [member, ...prev.filter((m) => m.memberId !== member.memberId)]);
        setAdminInviteMeta((prev) => [
          adminMeta,
          ...prev.filter((m) => m.memberId !== adminMeta.memberId),
        ]);
        setInviteModalMemberId(member.memberId);
        return;
      } catch (err) {
        throw new Error(mapAuthErrorToArabic(err));
      }
    }

    // Demo mode direct provisioning with random 8-char temporary password
    const now = new Date().toISOString();
    const newId = `mem-${Date.now()}`;
    const tempPassword = generateTemporaryPassword(8);
    const cleanEmail = payload.email.trim().toLowerCase();
    const isLeaderRole =
      assignedRole === 'admin' || assignedRole === 'manager' || assignedRole === 'supervisor';

    const newMember: DirectoryMember = {
      memberId: newId,
      uid: newId,
      orgId: ORG_ID,
      name: payload.name,
      roleTitle: payload.roleTitle,
      employeeNumber: payload.employeeNumber,
      departmentId: payload.departmentId,
      departmentName: payload.departmentName,
      role: assignedRole,
      envelopeVisibility: assignedVisibility,
      canCreateEnvelopes: true,
      canManageTemplates: isLeaderRole,
      canManageWorkflows: isLeaderRole,
      canManageMembers: assignedCanManage,
      accountStatus: 'active',
      mustChangePassword: true,
      signatureStatus: 'unregistered',
      phone: payload.phone,
      email: cleanEmail,
      updatedAt: now,
    };
    const newAdminMeta: MemberAdminInviteMeta = {
      memberId: newId,
      orgId: ORG_ID,
      phone: payload.phone,
      email: cleanEmail,
      tempPassword,
      status: 'pending',
      updatedAt: now,
    };

    setDirectory((prev) => [newMember, ...prev]);
    setAdminInviteMeta((prev) => [newAdminMeta, ...prev]);
    setInviteModalMemberId(newId);
  };

  const handlePreviewFirstLoginDemo = (member: DirectoryMember, tempPassword?: string) => {
    if (authMode !== 'demo') return;
    const meta = adminInviteMeta.find((m) => m.memberId === member.memberId);
    const now = new Date().toISOString();
    setInviteModalMemberId(null);
    setDemoTempPasswordHint(tempPassword || meta?.tempPassword);
    setCurrentUser({
      uid: member.uid || member.memberId,
      orgId: ORG_ID,
      name: member.name,
      email: meta?.email || member.email || `${member.memberId}@afaq-corp.sa`,
      phone: meta?.phone || member.phone,
      roleTitle: member.roleTitle,
      employeeNumber: member.employeeNumber,
      departmentId: member.departmentId,
      departmentName: member.departmentName,
      role: member.role,
      canManageMembers: Boolean(member.canManageMembers),
      accountStatus: 'active',
      mustChangePassword: true,
      signatureStatus: member.signatureStatus || 'unregistered',
      approvedSignatureUrl: member.approvedSignatureUrl,
      delegationActive: false,
      createdAt: now,
      updatedAt: now,
    });
  };

  const handleToggleMemberSuspended = async (member: DirectoryMember) => {
    const nextStatus = (member.accountStatus || 'active') === 'suspended' ? 'active' : 'suspended';
    await handleSaveMember({ ...member, accountStatus: nextStatus }, false);
  };

  const handleSaveStamp = async (stamp: OfficialStamp, isNew: boolean) => {
    if (authMode === 'firebase') {
      await saveStampCloud(stamp, isNew);
      return;
    }
    setStamps((prev) =>
      isNew ? [stamp, ...prev] : prev.map((s) => (s.id === stamp.id ? stamp : s))
    );
  };

  const handleDeleteStamp = async (stampId: string) => {
    if (authMode === 'firebase') {
      await deleteStampCloud(stampId);
      return;
    }
    setStamps((prev) => prev.filter((s) => s.id !== stampId));
  };

  const handleSaveWorkflow = async (wf: ApprovalWorkflow, isNew: boolean) => {
    try {
      if (authMode === 'firebase') {
        await saveWorkflowCloud(wf, isNew);
      } else {
        setWorkflows((prev) =>
          isNew ? [wf, ...prev] : prev.map((w) => (w.id === wf.id ? wf : w))
        );
      }
      showToast(isNew ? `تم إنشاء مسار الاعتماد «${wf.name}».` : `تم حفظ تعديلات مسار «${wf.name}» بنجاح.`);
    } catch (err) {
      console.error('Failed to save workflow:', err);
      showToast('تعذر حفظ مسار الاعتماد. يرجى المحاولة مرة أخرى.');
    }
  };

  const handleDeleteWorkflow = async (wfId: string) => {
    if (authMode === 'firebase') {
      await deleteWorkflowCloud(wfId);
      return;
    }
    setWorkflows((prev) => prev.filter((w) => w.id !== wfId));
  };

  const handleExportPdf = async (env: Envelope, variant: PdfExportVariant = 'full_with_report') => {
    setExportingPdf(true);
    try {
      let envToExport = env;
      if (env.pages.length === 0 && authMode === 'firebase') {
        const cached = pagesCacheRef.current[env.id];
        const loaded = cached?.length ? cached : await loadEnvelopePagesCloud(env.id);
        if (loaded.length > 0) {
          pagesCacheRef.current = { ...pagesCacheRef.current, [env.id]: loaded };
          setPagesCache((prev) => ({ ...prev, [env.id]: loaded }));
          envToExport = { ...env, pages: loaded };
        }
      }
      await exportSignedEnvelopePdf(envToExport, variant);
      if (variant === 'clean_signed') {
        showToast(`تم تحميل ملف المستند بالتوقيعات فقط (المرجع: ${env.referenceNumber}).`);
      } else if (variant === 'both') {
        showToast(`تم تحميل الملفين بنجاح: المستند بالتوقيعات فقط + النسخة الكاملة مع التقرير.`);
      } else {
        showToast(`تم تحميل النسخة الكاملة مع تقرير الاعتماد ورمز QR (${env.referenceNumber}).`);
      }
    } finally {
      setExportingPdf(false);
    }
  };

  const handlePrintVectorEnvelope = async (env: Envelope) => {
    try {
      let envToPrint = env;
      if (env.pages.length === 0 && authMode === 'firebase') {
        const cached = pagesCacheRef.current[env.id];
        const loaded = cached?.length ? cached : await loadEnvelopePagesCloud(env.id);
        if (loaded.length > 0) {
          pagesCacheRef.current = { ...pagesCacheRef.current, [env.id]: loaded };
          setPagesCache((prev) => ({ ...prev, [env.id]: loaded }));
          envToPrint = { ...env, pages: loaded };
        }
      }
      await printFinancialCommitmentEnvelope(envToPrint);
    } catch {
      showToast('تعذر تجهيز نافذة الطباعة النصية حالياً.');
    }
  };

  const handleDownloadBlankForm = async (env: Envelope) => {
    setExportingPdf(true);
    try {
      await exportBlankFinancialCommitmentPdf({ page: env.pages[0] });
      showToast('تم تحميل نسخة فارغة من نموذج الالتزام المالي جاهزة للطباعة اليدوية.');
    } catch {
      showToast('تعذر تجهيز النسخة الفارغة للطباعة اليدوية.');
    } finally {
      setExportingPdf(false);
    }
  };

  const openVerifyScreen = (code: string) => {
    setVerifyCode(code);
    const url = new URL(window.location.href);
    url.searchParams.set('verify', code);
    window.history.replaceState({}, '', url.toString());
  };

  const inviteModalMember = inviteModalMemberId
    ? directory.find((m) => m.memberId === inviteModalMemberId) || null
    : null;
  const inviteModalAdminMeta = inviteModalMemberId
    ? adminInviteMeta.find((m) => m.memberId === inviteModalMemberId) || null
    : null;

  // Full-viewport Studio View
  if (activeTab === 'studio' && activeEnvelope) {
    const isLoadingActivePages =
      authMode === 'firebase' &&
      activeEnvelope.pages.length === 0 &&
      (loadingPagesId === activeEnvelope.id || !pagesCache[activeEnvelope.id]);
    return (
      <>
        <StudioView
          key={`${activeEnvelope.id}-${studioInitialMode}`}
          envelope={activeEnvelope}
          loadingPages={isLoadingActivePages}
          templates={templates}
          departments={departments}
          directory={directory}
          stamps={stamps}
          workflows={workflows}
          currentUser={currentUser}
          initialMode={studioInitialMode}
          onBack={() => setActiveTab('dashboard')}
          onGoToProfile={() => setActiveTab('profile')}
          onUpdateEnvelope={handleUpdateEnvelope}
          onDeleteDraft={handleDeleteDraft}
          onOpenWhatsApp={(env, signerId) => setWaModalTarget({ envelope: env, signerId })}
          onAutoNotifyNextTurn={handleAutoNotifyNextTurn}
          onNotifyEnvelopeEvent={handleNotifyEnvelopeEvent}
          onOpenVerify={openVerifyScreen}
          onExportPdf={handleExportPdf}
          onPrintVector={handlePrintVectorEnvelope}
          onDownloadBlankForm={handleDownloadBlankForm}
          exportingPdf={exportingPdf}
        />

        {toastMessage && (
          <div className="fixed bottom-4 left-4 right-4 sm:right-auto sm:max-w-md z-50 pointer-events-none">
            <div
              role="status"
              className="rounded-xl border border-emerald-200 bg-emerald-50 shadow-lg px-4 py-3 text-xs font-semibold text-emerald-900 flex items-center gap-2 pointer-events-auto"
            >
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
              <span>{toastMessage}</span>
            </div>
          </div>
        )}

        <WhatsAppDispatchModal
          envelope={waModalTarget?.envelope || null}
          initialSignerId={waModalTarget?.signerId}
          serverStatus={serverWhatsAppStatus}
          onClose={() => setWaModalTarget(null)}
          onLogDispatched={handleLogWhatsAppDispatched}
        />
      </>
    );
  }

  const effectivePerms = getEffectiveUserPermissions(currentUser);
  const demoIdSet = new Set<string>(SEEDED_DEMO_ENVELOPE_IDS);
  const demoEnvelopesCount = envelopes.filter((e) => demoIdSet.has(e.id)).length;
  const demoMemberIdSet = new Set<string>(SEEDED_DEMO_MEMBER_IDS);
  const demoMembersCount = directory.filter(
    (m) => demoMemberIdSet.has(m.memberId) && m.uid !== currentUser.uid && m.memberId !== currentUser.uid
  ).length;

  return (
    <div className="min-h-screen flex bg-[#F6F8FA] text-slate-900">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={(nextTab) => {
          if (nextTab === 'studio' && activeEnvelope) {
            const canPrep =
              canUserEditEnvelopeLayout(activeEnvelope, currentUser) &&
              (activeEnvelope.status === 'draft' || activeEnvelope.status === 'returned');
            setStudioInitialMode(canPrep ? 'prepare' : 'sign');
          }
          setActiveTab(nextTab);
        }}
        onNewEnvelope={() => setShowNewModal(true)}
        currentUser={currentUser}
        authMode={authMode}
        onLogout={handleLogout}
        counts={{
          inProgress: visibleEnvelopes.filter((e) => e.status === 'in_progress').length,
          unreadNotifications: notifications.filter((n) => !n.read).length,
          templates: templates.length,
          whatsappLogs: whatsappLogs.length,
          workflows: workflows.length,
          pendingSignatureRequests: signatureRequests.filter((r) => r.status === 'pending').length,
        }}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 flex flex-col min-w-0">
        {/* Compact mobile top bar */}
        <header className="lg:hidden h-14 bg-white border-b border-slate-200 px-4 flex items-center justify-between sticky top-0 z-30">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="فتح القائمة الجانبية"
            className="p-2 rounded-lg text-slate-700 hover:bg-slate-100"
          >
            <Menu className="h-5 w-5" />
          </button>
          <span className="text-base font-bold text-slate-900">وثّق</span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setActiveTab('notifications')}
              aria-label="إشعارات النظام"
              className="relative p-2 rounded-lg text-slate-700 hover:bg-slate-100"
            >
              <Bell className="h-5 w-5" />
              {notifications.some((n) => !n.read) && (
                <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-amber-500" />
              )}
            </button>
            {effectivePerms.canCreateEnvelopes && (
              <button
                type="button"
                onClick={() => setShowNewModal(true)}
                className="rounded-lg bg-[#0F766E] px-3 py-1.5 text-xs font-semibold text-white"
              >
                جديد
              </button>
            )}
          </div>
        </header>

        <main className="flex-1">
          {toastMessage && (
            <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 pt-4">
              <div
                role="status"
                className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-900 flex items-center gap-2"
              >
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                <span>{toastMessage}</span>
              </div>
            </div>
          )}

          {activeTab === 'dashboard' && (
            <DashboardView
              envelopes={visibleEnvelopes}
              currentUser={currentUser}
              canCreateEnvelopes={effectivePerms.canCreateEnvelopes}
              pendingSignatureCount={
                signatureRequests.filter((r) => r.status === 'pending').length
              }
              onOpenSignatureApprovals={() => {
                setAdminInitialTab('requests');
                setActiveTab('admin');
              }}
              onCreateNew={() => setShowNewModal(true)}
              onOpenStudio={handleOpenStudio}
              onOpenAudit={(env) => setAuditEnvelope(env)}
              onOpenWhatsApp={(env, signerId) => setWaModalTarget({ envelope: env, signerId })}
              onDeleteDraft={handleDeleteDraft}
              onBulkDeleteEnvelopes={
                currentUser.role === 'admin' ? handleBulkDeleteEnvelopes : undefined
              }
              onOpenVerify={openVerifyScreen}
              onExportPdf={handleExportPdf}
              onPrintVector={handlePrintVectorEnvelope}
              onDownloadBlankForm={handleDownloadBlankForm}
              exportingPdf={exportingPdf}
            />
          )}

          {activeTab === 'notifications' && (
            <NotificationsView
              notifications={notifications}
              onOpenEnvelope={handleOpenStudio}
              onMarkRead={handleMarkNotificationRead}
              onMarkAllRead={handleMarkAllNotificationsRead}
              onDeleteNotification={handleDeleteNotification}
            />
          )}

          {activeTab === 'workflows' && (
            <WorkflowsView
              workflows={workflows}
              departments={departments}
              directory={directory}
              currentUserId={currentUser.uid}
              isAdmin={effectivePerms.canManageWorkflows}
              onSaveWorkflow={handleSaveWorkflow}
              onDeleteWorkflow={handleDeleteWorkflow}
            />
          )}

          {activeTab === 'templates' && (
            <TemplatesView
              templates={templates}
              isFullAdmin={currentUser.role === 'admin'}
              canManageTemplates={effectivePerms.canManageTemplates}
              canCreateEnvelopes={effectivePerms.canCreateEnvelopes}
              onUseTemplate={handleUseTemplate}
              onAddTemplate={async (tpl) => {
                setTemplates((prev) => [tpl, ...prev]);
                if (authMode === 'firebase') {
                  await saveTemplateCloud(tpl, currentUser.uid);
                }
              }}
              onUpdateTemplate={async (updatedTpl) => {
                setTemplates((prev) =>
                  prev.map((t) => (t.id === updatedTpl.id ? updatedTpl : t))
                );
                if (authMode === 'firebase') {
                  await saveTemplateCloud(updatedTpl, currentUser.uid);
                }
              }}
              onDeleteTemplate={handleDeleteTemplate}
            />
          )}

          {activeTab === 'whatsapp' && (
            <WhatsAppView
              envelopes={visibleEnvelopes}
              logs={whatsappLogs}
              serverStatus={serverWhatsAppStatus}
              isFullAdmin={currentUser.role === 'admin'}
              onOpenDispatch={(env, signerId) => setWaModalTarget({ envelope: env, signerId })}
              onDeleteLog={currentUser.role === 'admin' ? handleDeleteWhatsAppLog : undefined}
              onClearLogs={currentUser.role === 'admin' ? handleClearWhatsAppLogs : undefined}
            />
          )}

          {activeTab === 'profile' && (
            <ProfileSignatureView
              currentUser={currentUser}
              authMode={authMode}
              hasPasswordProvider={hasPasswordProvider}
              directory={directory}
              myRequests={signatureRequests.filter((r) => r.userId === currentUser.uid)}
              onSubmitSignatureRequest={handleSubmitSignatureRequest}
              onUpdateDelegation={handleUpdateDelegation}
              onUpdatePhone={handleUpdateOwnPhone}
              onChangePassword={handleVoluntaryChangePassword}
            />
          )}

          {activeTab === 'admin' && canUserManageMembers(currentUser) && (
            <AdminPanelView
              adminUid={currentUser.uid}
              adminName={currentUser.name}
              isFullAdmin={currentUser.role === 'admin'}
              initialTab={adminInitialTab}
              departments={departments}
              directory={directory}
              adminInviteMeta={adminInviteMeta}
              stamps={stamps}
              signatureRequests={signatureRequests}
              demoEnvelopesCount={demoEnvelopesCount}
              totalEnvelopesCount={envelopes.length}
              demoMembersCount={demoMembersCount}
              whatsappLogsCount={whatsappLogs.length}
              onPurgeDemoTransactions={handlePurgeDemoTransactions}
              onPurgeAllEnvelopes={handlePurgeAllEnvelopes}
              onPurgeDemoMembers={handlePurgeDemoMembers}
              onClearWhatsAppLogs={handleClearWhatsAppLogs}
              onDeleteMember={handleDeleteMember}
              onReviewSignatureRequest={handleReviewSignatureRequest}
              onSaveDepartment={handleSaveDepartment}
              onDeleteDepartment={handleDeleteDepartment}
              onSaveMember={handleSaveMember}
              onCreateDirectMember={handleCreateDirectMember}
              onOpenMemberInviteModal={(m) => setInviteModalMemberId(m.memberId)}
              onToggleMemberSuspended={handleToggleMemberSuspended}
              onSaveStamp={handleSaveStamp}
              onDeleteStamp={handleDeleteStamp}
            />
          )}
        </main>
      </div>

      {/* Modals & Drawers */}
      <NewEnvelopeModal
        isOpen={showNewModal}
        templates={templates}
        workflows={workflows}
        onClose={() => setShowNewModal(false)}
        onCreateEnvelope={handleCreateEnvelope}
      />

      <AuditTimelineDrawer
        envelope={auditEnvelope}
        onClose={() => setAuditEnvelope(null)}
        onExportPdf={handleExportPdf}
        exporting={exportingPdf}
      />

      <WhatsAppDispatchModal
        envelope={waModalTarget?.envelope || null}
        initialSignerId={waModalTarget?.signerId}
        serverStatus={serverWhatsAppStatus}
        onClose={() => setWaModalTarget(null)}
        onLogDispatched={handleLogWhatsAppDispatched}
      />

      <MemberInviteWhatsAppModal
        isOpen={Boolean(inviteModalMember)}
        member={inviteModalMember}
        adminMeta={inviteModalAdminMeta}
        authMode={authMode}
        onClose={() => setInviteModalMemberId(null)}
        onSendPasswordResetEmail={handleForgotPassword}
        onPreviewFirstLogin={handlePreviewFirstLoginDemo}
      />
    </div>
  );
}
