import { useEffect, useMemo, useRef, useState } from 'react';
import { Menu } from 'lucide-react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth';
import { auth, googleProvider, testConnection, ORG_ID } from './firebase';
import type {
  ApprovalWorkflow,
  Department,
  DirectoryMember,
  DocumentPage,
  DocumentSourceType,
  Envelope,
  InviteVerificationMode,
  MemberAdminInviteMeta,
  MemberInvitation,
  OfficialStamp,
  SignatureChangeRequest,
  SignatureField,
  Signer,
  UserProfile,
  UserRole,
  WhatsAppLog,
  WhatsAppServerStatus,
  WordTemplate,
} from './types';
import {
  INITIAL_ADMIN_INVITE_META,
  INITIAL_APPROVAL_WORKFLOWS,
  INITIAL_DEMO_SUPERVISOR_USER,
  INITIAL_DEMO_USER,
  INITIAL_DEPARTMENTS,
  INITIAL_DIRECTORY,
  INITIAL_ENVELOPES,
  INITIAL_INVITATIONS,
  INITIAL_SIGNATURE_REQUESTS,
  INITIAL_STAMPS,
  INITIAL_TEMPLATES,
  INITIAL_WHATSAPP_LOGS,
} from './data/seedData';
import {
  buildInitialTemplateVariables,
  buildTabularDefaultFields,
  buildTemplatePage,
  buildVerificationRecord,
  clampFieldGeometry,
  extractPhoneLast4,
  generateActivationCode,
  generateInviteToken,
  generateVerificationCode,
  getSignerColor,
  hashInviteVerificationCode,
  syncSignerTurnStatuses,
} from './utils/workflow';
import { exportSignedEnvelopePdf } from './utils/documentRender';
import {
  acceptMemberInvitationCloud,
  bootstrapSignedInUser,
  createOrRegenerateMemberInviteCloud,
  deleteDepartmentCloud,
  deleteDraftEnvelopeCloud,
  deleteStampCloud,
  deleteWorkflowCloud,
  fetchInvitationCloud,
  loadEnvelopePagesCloud,
  reviewSignatureRequestCloud,
  saveDepartmentCloud,
  saveDirectoryMemberCloud,
  saveEnvelopeCloud,
  saveStampCloud,
  saveTemplateCloud,
  saveWhatsAppLogCloud,
  saveWorkflowCloud,
  submitSignatureRequestCloud,
  subscribeOrgWorkspace,
  updateDelegationCloud,
} from './services/firestoreService';
import { Sidebar, type NavTab } from './components/Sidebar';
import { DashboardView } from './components/DashboardView';
import { StudioView } from './components/StudioView';
import { TemplatesView } from './components/TemplatesView';
import { WhatsAppView } from './components/WhatsAppView';
import { NewEnvelopeModal } from './components/NewEnvelopeModal';
import { AuditTimelineDrawer } from './components/AuditTimelineDrawer';
import { WhatsAppDispatchModal } from './components/WhatsAppDispatchModal';
import { LoginView } from './components/LoginView';
import { QrVerifyView } from './components/QrVerifyView';
import { ProfileSignatureView } from './components/ProfileSignatureView';
import { AdminPanelView } from './components/AdminPanelView';
import { WorkflowsView } from './components/WorkflowsView';
import { InviteOnboardingView } from './components/InviteOnboardingView';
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

  // Member hybrid onboarding invitation route (?invite=TOKEN)
  const [inviteToken, setInviteToken] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('invite');
  });
  const [loadedInvite, setLoadedInvite] = useState<MemberInvitation | null>(null);
  const [loadingInvite, setLoadingInvite] = useState(false);

  // Auth state
  const [authReady, setAuthReady] = useState(false);
  const [authMode, setAuthMode] = useState<'none' | 'firebase' | 'demo'>('none');
  const authModeRef = useRef<'none' | 'firebase' | 'demo'>('none');
  const onboardingInProgressRef = useRef(false);
  const [workspaceSessionNonce, setWorkspaceSessionNonce] = useState(0);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);

  // Navigation & UI state
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeEnvelopeId, setActiveEnvelopeId] = useState<string>(INITIAL_ENVELOPES[0]?.id || '');
  const [studioInitialMode, setStudioInitialMode] = useState<'prepare' | 'sign'>('prepare');
  const [showNewModal, setShowNewModal] = useState(false);
  const [auditEnvelope, setAuditEnvelope] = useState<Envelope | null>(null);
  const [waModalTarget, setWaModalTarget] = useState<{
    envelope: Envelope;
    signerId?: string | null;
  } | null>(null);
  const [inviteModalMemberId, setInviteModalMemberId] = useState<string | null>(null);
  const [regeneratingInvite, setRegeneratingInvite] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  // Workspace Data State
  const [departments, setDepartments] = useState<Department[]>(INITIAL_DEPARTMENTS);
  const [directory, setDirectory] = useState<DirectoryMember[]>(INITIAL_DIRECTORY);
  const [invitations, setInvitations] = useState<MemberInvitation[]>(INITIAL_INVITATIONS);
  const [adminInviteMeta, setAdminInviteMeta] = useState<MemberAdminInviteMeta[]>(
    INITIAL_ADMIN_INVITE_META
  );
  const [stamps, setStamps] = useState<OfficialStamp[]>(INITIAL_STAMPS);
  const [signatureRequests, setSignatureRequests] = useState<SignatureChangeRequest[]>(
    INITIAL_SIGNATURE_REQUESTS
  );
  const [workflows, setWorkflows] = useState<ApprovalWorkflow[]>(INITIAL_APPROVAL_WORKFLOWS);
  const [envelopes, setEnvelopes] = useState<Envelope[]>(INITIAL_ENVELOPES);
  const [templates, setTemplates] = useState<WordTemplate[]>(INITIAL_TEMPLATES);
  const [whatsappLogs, setWhatsappLogs] = useState<WhatsAppLog[]>(INITIAL_WHATSAPP_LOGS);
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

  // Load invitation document whenever ?invite=TOKEN is active
  useEffect(() => {
    if (!inviteToken) {
      setLoadedInvite(null);
      setLoadingInvite(false);
      return;
    }

    const localMatch = invitations.find((inv) => inv.token === inviteToken);
    if (localMatch) {
      setLoadedInvite(localMatch);
      setLoadingInvite(false);
      return;
    }

    let cancelled = false;
    setLoadingInvite(true);
    fetchInvitationCloud(inviteToken)
      .then((cloudInvite) => {
        if (!cancelled) {
          setLoadedInvite(cloudInvite);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingInvite(false);
      });

    return () => {
      cancelled = true;
    };
  }, [inviteToken, invitations]);

  // Listen to Firebase Auth state
  useEffect(() => {
    let workspaceUnsub: (() => void) | null = null;

    const unsubAuth = onAuthStateChanged(auth, async (fbUser) => {
      if (onboardingInProgressRef.current) {
        return;
      }

      if (workspaceUnsub) {
        workspaceUnsub();
        workspaceUnsub = null;
      }

      if (!fbUser) {
        if (authModeRef.current !== 'demo') {
          setAuthMode('none');
          setCurrentUser(null);
        }
        setAuthReady(true);
        return;
      }

      try {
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

        workspaceUnsub = subscribeOrgWorkspace(profile, {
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
          onTemplates: (items) => setTemplates(items),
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
          onAdminInviteMeta: (items) => setAdminInviteMeta(items),
        });
      } catch (err) {
        console.error('Auth bootstrap failed:', err);
        setAuthError('تعذر تحميل ملفك من قاعدة البيانات السحابية. يرجى المحاولة مجدداً.');
      } finally {
        setAuthReady(true);
      }
    });

    return () => {
      unsubAuth();
      if (workspaceUnsub) workspaceUnsub();
    };
  }, [workspaceSessionNonce]);

  // Load pages subcollection lazily for the active cloud envelope (supports Desktop & Mobile)
  const resolvedActiveEnvelope = useMemo(
    () => envelopes.find((e) => e.id === activeEnvelopeId) || envelopes[0] || null,
    [envelopes, activeEnvelopeId]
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

  const clearInviteUrlParam = () => {
    setInviteToken(null);
    const url = new URL(window.location.href);
    url.searchParams.delete('invite');
    window.history.replaceState({}, '', url.toString());
  };

  const openInviteScreen = (token: string) => {
    setInviteModalMemberId(null);
    setInviteToken(token);
    const url = new URL(window.location.href);
    url.searchParams.set('invite', token);
    window.history.replaceState({}, '', url.toString());
  };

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

  const handleEnterDemoMode = (role: 'admin' | 'supervisor' | 'employee') => {
    setAuthMode('demo');
    setAuthError(null);
    setDepartments(INITIAL_DEPARTMENTS);
    setDirectory(INITIAL_DIRECTORY);
    setInvitations(INITIAL_INVITATIONS);
    setAdminInviteMeta(INITIAL_ADMIN_INVITE_META);
    setStamps(INITIAL_STAMPS);
    setSignatureRequests(INITIAL_SIGNATURE_REQUESTS);
    setWorkflows(INITIAL_APPROVAL_WORKFLOWS);
    setTemplates(INITIAL_TEMPLATES);
    setEnvelopes(INITIAL_ENVELOPES);
    setWhatsappLogs(INITIAL_WHATSAPP_LOGS);

    if (role === 'admin') {
      setCurrentUser(INITIAL_DEMO_USER);
    } else if (role === 'supervisor') {
      setCurrentUser(INITIAL_DEMO_SUPERVISOR_USER);
    } else {
      const empDir = INITIAL_DIRECTORY.find((m) => m.memberId === 'mem-turki');
      setCurrentUser({
        uid: 'mem-turki',
        orgId: ORG_ID,
        name: empDir?.name || 'تركي الشمري',
        email: 'turki@afaq-corp.sa',
        phone: '+966531234567',
        roleTitle: empDir?.roleTitle || 'أخصائي عمليات ومشتريات',
        employeeNumber: empDir?.employeeNumber || 'EMP-1042',
        departmentId: empDir?.departmentId || 'dept-proc',
        departmentName: empDir?.departmentName || 'إدارة المشتريات',
        role: 'employee',
        accountStatus: 'active',
        signatureStatus: empDir?.signatureStatus || 'pending_approval',
        approvedSignatureUrl: empDir?.approvedSignatureUrl,
        delegationActive: false,
        createdAt: '2026-11-25T08:00:00.000Z',
        updatedAt: '2026-11-25T11:30:00.000Z',
      });
    }
    setActiveTab('dashboard');
  };

  const handleSwitchDemoRole = () => {
    if (authMode !== 'demo' || !currentUser) return;
    if (currentUser.role === 'admin') {
      const supDir = directory.find((m) => m.memberId === 'mem-faisal');
      setCurrentUser({
        ...INITIAL_DEMO_SUPERVISOR_USER,
        signatureStatus: supDir?.signatureStatus || 'approved',
        approvedSignatureUrl:
          supDir?.approvedSignatureUrl || INITIAL_DEMO_SUPERVISOR_USER.approvedSignatureUrl,
      });
      if (activeTab === 'admin') setActiveTab('dashboard');
    } else if (currentUser.role === 'supervisor') {
      const empDir = directory.find((m) => m.memberId === 'mem-turki');
      setCurrentUser({
        uid: 'mem-turki',
        orgId: ORG_ID,
        name: empDir?.name || 'تركي الشمري',
        email: 'turki@afaq-corp.sa',
        phone: '+966531234567',
        roleTitle: empDir?.roleTitle || 'أخصائي عمليات ومشتريات',
        employeeNumber: empDir?.employeeNumber || 'EMP-1042',
        departmentId: empDir?.departmentId || 'dept-proc',
        departmentName: empDir?.departmentName || 'إدارة المشتريات',
        role: 'employee',
        accountStatus: 'active',
        signatureStatus: empDir?.signatureStatus || 'pending_approval',
        approvedSignatureUrl: empDir?.approvedSignatureUrl,
        delegationActive: Boolean(empDir?.delegationActive),
        delegateUid: empDir?.delegateMemberId,
        delegateName: empDir?.delegateName,
        delegationStart: empDir?.delegationStart,
        delegationEnd: empDir?.delegationEnd,
        createdAt: '2026-11-25T08:00:00.000Z',
        updatedAt: new Date().toISOString(),
      });
      if (activeTab === 'admin') setActiveTab('dashboard');
    } else {
      const admDir = directory.find((m) => m.memberId === 'mem-admin');
      setCurrentUser({
        ...INITIAL_DEMO_USER,
        signatureStatus: admDir?.signatureStatus || 'approved',
        approvedSignatureUrl: admDir?.approvedSignatureUrl || INITIAL_DEMO_USER.approvedSignatureUrl,
      });
    }
  };

  const handleLogout = async () => {
    if (authMode === 'firebase') {
      await signOut(auth);
    }
    setAuthMode('none');
    setCurrentUser(null);
    setActiveTab('dashboard');
  };

  // Complete Onboarding (supports both Demo invites and real Firebase Cloud invites)
  const isLocalDemoInvite = Boolean(
    loadedInvite && invitations.some((i) => i.token === loadedInvite.token) && authMode !== 'firebase'
  );

  const finalizeDemoInviteOnboarding = (
    invite: MemberInvitation,
    payload: {
      email: string;
      name: string;
      phone: string;
      employeeNumber: string;
      proposedSignatureUrl: string;
      declarationAcceptedAt: string;
    }
  ) => {
    const now = new Date().toISOString();
    const uid = `user-${invite.memberId}`;
    const newReq: SignatureChangeRequest = {
      id: `sigreq-${Date.now()}`,
      orgId: ORG_ID,
      userId: uid,
      userName: payload.name,
      departmentName: invite.departmentName,
      requestType: 'initial',
      proposedSignatureUrl: payload.proposedSignatureUrl,
      reason: 'اعتماد التوقيع الثابت عند تفعيل العضوية',
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    };

    setInvitations((prev) =>
      prev.map((inv) =>
        inv.token === invite.token ? { ...inv, status: 'accepted', usedByUid: uid, updatedAt: now } : inv
      )
    );
    setAdminInviteMeta((prev) =>
      prev.map((m) =>
        m.memberId === invite.memberId
          ? { ...m, status: 'accepted', email: payload.email, phone: payload.phone, updatedAt: now }
          : m
      )
    );
    setDirectory((prev) =>
      prev.map((m) =>
        m.memberId === invite.memberId
          ? {
              ...m,
              uid,
              name: payload.name,
              employeeNumber: payload.employeeNumber,
              phone: payload.phone,
              accountStatus: 'active',
              signatureStatus: 'pending_approval',
              updatedAt: now,
            }
          : m
      )
    );
    setSignatureRequests((prev) => [newReq, ...prev]);

    const activatedProfile: UserProfile = {
      uid,
      orgId: ORG_ID,
      name: payload.name,
      email: payload.email,
      phone: payload.phone,
      roleTitle: invite.roleTitle || 'موظف',
      employeeNumber: payload.employeeNumber,
      departmentId: invite.departmentId,
      departmentName: invite.departmentName,
      role: invite.role,
      accountStatus: 'active',
      inviteToken: invite.token,
      signatureDeclarationAcceptedAt: payload.declarationAcceptedAt,
      signatureStatus: 'pending_approval',
      pendingSignatureUrl: payload.proposedSignatureUrl,
      delegationActive: false,
      createdAt: now,
      updatedAt: now,
    };

    setAuthMode('demo');
    setCurrentUser(activatedProfile);
    clearInviteUrlParam();
    setActiveTab('profile');
  };

  const handleCompleteEmailOnboarding = async (payload: {
    email: string;
    password: string;
    name: string;
    phone: string;
    employeeNumber: string;
    proposedSignatureUrl: string;
    declarationAcceptedAt: string;
  }) => {
    if (!loadedInvite) throw new Error('رابط الدعوة غير متوفر.');

    if (isLocalDemoInvite) {
      finalizeDemoInviteOnboarding(loadedInvite, payload);
      return;
    }

    onboardingInProgressRef.current = true;
    try {
      const cred = await createUserWithEmailAndPassword(auth, payload.email, payload.password);
      await updateProfile(cred.user, { displayName: payload.name }).catch(() => {});
      const profile = await acceptMemberInvitationCloud({
        fbUser: cred.user,
        invite: loadedInvite,
        name: payload.name,
        phone: payload.phone,
        employeeNumber: payload.employeeNumber,
        proposedSignatureUrl: payload.proposedSignatureUrl,
        declarationAcceptedAt: payload.declarationAcceptedAt,
      });
      setCurrentUser(profile);
      setAuthMode('firebase');
      clearInviteUrlParam();
      setActiveTab('profile');
    } catch (err) {
      throw new Error(mapAuthErrorToArabic(err));
    } finally {
      onboardingInProgressRef.current = false;
      setWorkspaceSessionNonce((n) => n + 1);
    }
  };

  const handleCompleteGoogleOnboarding = async (payload: {
    name: string;
    phone: string;
    employeeNumber: string;
    proposedSignatureUrl: string;
    declarationAcceptedAt: string;
  }) => {
    if (!loadedInvite) throw new Error('رابط الدعوة غير متوفر.');

    if (isLocalDemoInvite) {
      finalizeDemoInviteOnboarding(loadedInvite, {
        ...payload,
        email: `${loadedInvite.memberId}@gmail.com`,
      });
      return;
    }

    onboardingInProgressRef.current = true;
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const profile = await acceptMemberInvitationCloud({
        fbUser: cred.user,
        invite: loadedInvite,
        name: payload.name,
        phone: payload.phone,
        employeeNumber: payload.employeeNumber,
        proposedSignatureUrl: payload.proposedSignatureUrl,
        declarationAcceptedAt: payload.declarationAcceptedAt,
      });
      setCurrentUser(profile);
      setAuthMode('firebase');
      clearInviteUrlParam();
      setActiveTab('profile');
    } catch (err) {
      throw new Error(mapAuthErrorToArabic(err));
    } finally {
      onboardingInProgressRef.current = false;
      setWorkspaceSessionNonce((n) => n + 1);
    }
  };

  // Public QR Verification Route (accessible with or without login)
  const localVerifyFallback = useMemo(() => {
    if (!verifyCode) return null;
    const match = envelopes.find((e) => e.verificationCode === verifyCode);
    return match ? buildVerificationRecord(match) : null;
  }, [verifyCode, envelopes]);

  if (verifyCode) {
    return (
      <QrVerifyView
        code={verifyCode}
        localFallbackRecord={localVerifyFallback}
        onExitVerify={() => {
          setVerifyCode(null);
          const url = new URL(window.location.href);
          url.searchParams.delete('verify');
          window.history.replaceState({}, '', url.toString());
        }}
      />
    );
  }

  // Hybrid Member Onboarding Route (?invite=TOKEN)
  if (inviteToken) {
    const matchedAdminMeta = loadedInvite
      ? adminInviteMeta.find((m) => m.memberId === loadedInvite.memberId)
      : undefined;
    return (
      <InviteOnboardingView
        token={inviteToken}
        invite={loadedInvite}
        loading={loadingInvite}
        isDemoMode={isLocalDemoInvite}
        initialEmail={isLocalDemoInvite ? matchedAdminMeta?.email : undefined}
        initialPhone={isLocalDemoInvite ? matchedAdminMeta?.phone : undefined}
        onCompleteEmailOnboarding={handleCompleteEmailOnboarding}
        onCompleteGoogleOnboarding={handleCompleteGoogleOnboarding}
        onExitToLogin={clearInviteUrlParam}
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

  // Unauthenticated -> Show LoginView
  if (!currentUser || authMode === 'none') {
    return (
      <LoginView
        onGoogleSignIn={handleGoogleSignIn}
        onEmailSignIn={handleEmailSignIn}
        onForgotPassword={handleForgotPassword}
        onOpenInviteToken={openInviteScreen}
        onEnterDemoMode={handleEnterDemoMode}
        signingIn={signingIn}
        errorMessage={authError}
      />
    );
  }

  const activeEnvelope = resolvedActiveEnvelope;

  const handleOpenStudio = (envelopeId: string, initialMode: 'prepare' | 'sign' = 'prepare') => {
    setActiveEnvelopeId(envelopeId);
    setStudioInitialMode(initialMode);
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

    const chosenTemplate = payload.templateId
      ? templates.find((t) => t.id === payload.templateId)
      : undefined;
    const tabularPlacements = chosenTemplate?.tabularConfig?.defaultFieldPlacements;

    const chosenWf = payload.workflowId
      ? workflows.find((w) => w.id === payload.workflowId)
      : undefined;

    if (chosenWf) {
      enforceSequence = chosenWf.enforceSequence;
      const signerSteps = chosenWf.steps.filter((s) => s.role === 'signer');
      chosenWf.steps.forEach((step, idx) => {
        const mem = directory.find((m) => m.memberId === step.memberId);
        const sid = `sig-${Date.now()}-${idx}`;
        signers.push({
          id: sid,
          memberId: step.memberId,
          isExternal: false,
          name: mem?.name || step.name,
          roleTitle: mem?.roleTitle || step.roleTitle,
          department: mem?.departmentName || step.departmentName,
          phone: mem?.phone || '+966500000000',
          role: step.role,
          order: step.order,
          color: getSignerColor(idx),
          status: 'waiting',
        });
        if (step.role === 'signer' && !tabularPlacements) {
          const sIdx = signerSteps.findIndex((ss) => ss === step);
          const cols = Math.max(1, signerSteps.length);
          const colW = Math.min(24, Math.floor(84 / cols));
          const xPos = Math.max(6, 92 - (sIdx + 1) * (colW + 3));
          fields.push(
            clampFieldGeometry({
              id: `fld-${Date.now()}-s-${idx}`,
              signerId: sid,
              type: 'signature',
              page: 1,
              x: xPos,
              y: 70,
              width: colW,
              height: 9,
              label: `توقيع ${mem?.name || step.name}`,
              required: true,
            })
          );
          if (step.includeStamp) {
            fields.push(
              clampFieldGeometry({
                id: `fld-${Date.now()}-st-${idx}`,
                signerId: sid,
                type: 'stamp',
                page: 1,
                x: xPos,
                y: 80,
                width: Math.min(18, colW),
                height: 8,
                label: `ختم ${mem?.departmentName || step.departmentName}`,
                required: true,
              })
            );
          }
          if (step.includeDate) {
            fields.push(
              clampFieldGeometry({
                id: `fld-${Date.now()}-dt-${idx}`,
                signerId: sid,
                type: 'date',
                page: 1,
                x: xPos,
                y: step.includeStamp ? 89 : 80,
                width: Math.min(16, colW),
                height: 4.5,
                label: 'تاريخ التوقيع',
                required: true,
              })
            );
          }
        }
      });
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
      await saveEnvelopeCloud(created, true);
    }
  };

  const handleUseTemplate = (template: WordTemplate) => {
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
    const pagesChanged = Boolean(
      updated.pages.length > 0 &&
        (updated.status === 'draft' || updated.status === 'returned') &&
        (!prevEnv || prevEnv.fileName !== updated.fileName || prevEnv.pages !== updated.pages)
    );
    if (pagesChanged) {
      pagesCacheRef.current = { ...pagesCacheRef.current, [updated.id]: updated.pages };
      setPagesCache((prev) => ({ ...prev, [updated.id]: updated.pages }));
    }
    setEnvelopes((prev) => prev.map((e) => (e.id === updated.id ? updated : e)));
    if (auditEnvelope?.id === updated.id) {
      setAuditEnvelope(updated);
    }
    if (authMode === 'firebase') {
      await saveEnvelopeCloud(updated, false, pagesChanged);
    }
  };

  const handleDeleteDraft = async (env: Envelope) => {
    setEnvelopes((prev) => prev.filter((e) => e.id !== env.id));
    if (activeEnvelopeId === env.id) {
      setActiveTab('dashboard');
    }
    if (authMode === 'firebase') {
      await deleteDraftEnvelopeCloud(env);
    }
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
        await saveEnvelopeCloud(targetUpdated, false);
      }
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

  const handleCreateInvitedMember = async (payload: {
    name: string;
    roleTitle: string;
    departmentId: string;
    departmentName: string;
    role: UserRole;
    phone: string;
    email?: string;
    verificationMode: InviteVerificationMode;
  }) => {
    const now = new Date().toISOString();
    const newMember: DirectoryMember = {
      memberId: `mem-${Date.now()}`,
      orgId: ORG_ID,
      name: payload.name,
      roleTitle: payload.roleTitle,
      departmentId: payload.departmentId,
      departmentName: payload.departmentName,
      role: payload.role,
      accountStatus: 'invited',
      signatureStatus: 'unregistered',
      phone: payload.phone,
      updatedAt: now,
    };

    if (authMode === 'firebase') {
      const { adminMeta } = await createOrRegenerateMemberInviteCloud({
        member: newMember,
        isNewMember: true,
        phone: payload.phone,
        email: payload.email,
        verificationMode: payload.verificationMode,
        adminUid: currentUser.uid,
      });
      setAdminInviteMeta((prev) => [
        adminMeta,
        ...prev.filter((m) => m.memberId !== adminMeta.memberId),
      ]);
      setInviteModalMemberId(newMember.memberId);
      return;
    }

    // Demo mode local invite generation using identical SHA-256 pipeline
    const token = generateInviteToken();
    const plainCode =
      payload.verificationMode === 'phone_last4'
        ? extractPhoneLast4(payload.phone)
        : generateActivationCode(4);
    if (plainCode.length < 4) {
      throw new Error('رقم الجوال يجب أن يحتوي على 4 أرقام على الأقل لاستخدام التحقق بآخر 4 أرقام.');
    }
    const verificationHash = await hashInviteVerificationCode(token, plainCode);
    const expiresAt = new Date(Date.now() + 72 * 3600 * 1000).toISOString();

    const newInvite: MemberInvitation = {
      token,
      orgId: ORG_ID,
      memberId: newMember.memberId,
      memberName: newMember.name,
      roleTitle: newMember.roleTitle,
      departmentId: newMember.departmentId,
      departmentName: newMember.departmentName,
      role: newMember.role,
      verificationMode: payload.verificationMode,
      verificationHash,
      status: 'pending',
      expiresAt,
      createdByUid: currentUser.uid,
      createdAt: now,
      updatedAt: now,
    };
    const newAdminMeta: MemberAdminInviteMeta = {
      memberId: newMember.memberId,
      orgId: ORG_ID,
      phone: payload.phone,
      email: payload.email,
      inviteToken: token,
      verificationMode: payload.verificationMode,
      plainVerificationCode: plainCode,
      expiresAt,
      status: 'pending',
      updatedAt: now,
    };

    setDirectory((prev) => [newMember, ...prev]);
    setInvitations((prev) => [newInvite, ...prev]);
    setAdminInviteMeta((prev) => [newAdminMeta, ...prev]);
    setInviteModalMemberId(newMember.memberId);
  };

  const handleRegenerateMemberInvite = async (
    member: DirectoryMember,
    mode: InviteVerificationMode,
    phone: string,
    email?: string
  ) => {
    setRegeneratingInvite(true);
    try {
      const existingMeta = adminInviteMeta.find((m) => m.memberId === member.memberId);
      if (authMode === 'firebase') {
        const { adminMeta } = await createOrRegenerateMemberInviteCloud({
          member,
          isNewMember: false,
          phone,
          email,
          verificationMode: mode,
          adminUid: currentUser.uid,
          previousInviteToken: existingMeta?.inviteToken,
        });
        setAdminInviteMeta((prev) => [
          adminMeta,
          ...prev.filter((m) => m.memberId !== adminMeta.memberId),
        ]);
        return;
      }

      const token = generateInviteToken();
      const plainCode =
        mode === 'phone_last4' ? extractPhoneLast4(phone) : generateActivationCode(4);
      if (plainCode.length < 4) {
        throw new Error('رقم الجوال يجب أن يحتوي على 4 أرقام على الأقل لاستخدام التحقق بآخر 4 أرقام.');
      }
      const verificationHash = await hashInviteVerificationCode(token, plainCode);
      const now = new Date().toISOString();
      const expiresAt = new Date(Date.now() + 72 * 3600 * 1000).toISOString();

      const newInvite: MemberInvitation = {
        token,
        orgId: ORG_ID,
        memberId: member.memberId,
        memberName: member.name,
        roleTitle: member.roleTitle,
        departmentId: member.departmentId,
        departmentName: member.departmentName,
        role: member.role === 'admin' ? 'manager' : member.role,
        verificationMode: mode,
        verificationHash,
        status: 'pending',
        expiresAt,
        createdByUid: currentUser.uid,
        createdAt: now,
        updatedAt: now,
      };
      const newMeta: MemberAdminInviteMeta = {
        memberId: member.memberId,
        orgId: ORG_ID,
        phone,
        email,
        inviteToken: token,
        verificationMode: mode,
        plainVerificationCode: plainCode,
        expiresAt,
        status: 'pending',
        updatedAt: now,
      };

      setInvitations((prev) => [
        newInvite,
        ...prev.map((inv) =>
          inv.token === existingMeta?.inviteToken
            ? { ...inv, status: 'revoked' as const, updatedAt: now }
            : inv
        ),
      ]);
      setAdminInviteMeta((prev) => [
        newMeta,
        ...prev.filter((m) => m.memberId !== member.memberId),
      ]);
      setDirectory((prev) =>
        prev.map((m) =>
          m.memberId === member.memberId
            ? { ...m, phone, accountStatus: m.uid ? m.accountStatus : 'invited', updatedAt: now }
            : m
        )
      );
    } finally {
      setRegeneratingInvite(false);
    }
  };

  const handleToggleMemberSuspended = async (member: DirectoryMember) => {
    const nextStatus =
      (member.accountStatus || 'active') === 'suspended'
        ? member.uid
          ? 'active'
          : 'invited'
        : 'suspended';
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
    if (authMode === 'firebase') {
      await saveWorkflowCloud(wf, isNew);
      return;
    }
    setWorkflows((prev) => (isNew ? [wf, ...prev] : prev.map((w) => (w.id === wf.id ? wf : w))));
  };

  const handleDeleteWorkflow = async (wfId: string) => {
    if (authMode === 'firebase') {
      await deleteWorkflowCloud(wfId);
      return;
    }
    setWorkflows((prev) => prev.filter((w) => w.id !== wfId));
  };

  const handleExportPdf = async (env: Envelope) => {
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
      await exportSignedEnvelopePdf(envToExport);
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
          onOpenVerify={openVerifyScreen}
          onExportPdf={handleExportPdf}
          exportingPdf={exportingPdf}
        />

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

  return (
    <div className="min-h-screen flex bg-[#F6F8FA] text-slate-900">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onNewEnvelope={() => setShowNewModal(true)}
        currentUser={currentUser}
        authMode={authMode}
        onLogout={handleLogout}
        onSwitchDemoRole={authMode === 'demo' ? handleSwitchDemoRole : undefined}
        counts={{
          inProgress: envelopes.filter((e) => e.status === 'in_progress').length,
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
          <button
            type="button"
            onClick={() => setShowNewModal(true)}
            className="rounded-lg bg-[#0F766E] px-3 py-1.5 text-xs font-semibold text-white"
          >
            جديد
          </button>
        </header>

        <main className="flex-1">
          {activeTab === 'dashboard' && (
            <DashboardView
              envelopes={envelopes}
              currentUser={currentUser}
              onCreateNew={() => setShowNewModal(true)}
              onOpenStudio={handleOpenStudio}
              onOpenAudit={(env) => setAuditEnvelope(env)}
              onOpenWhatsApp={(env, signerId) => setWaModalTarget({ envelope: env, signerId })}
              onDeleteDraft={handleDeleteDraft}
              onOpenVerify={openVerifyScreen}
            />
          )}

          {activeTab === 'workflows' && (
            <WorkflowsView
              workflows={workflows}
              departments={departments}
              directory={directory}
              currentUserId={currentUser.uid}
              isAdmin={
                currentUser.role === 'admin' ||
                currentUser.role === 'manager' ||
                currentUser.role === 'supervisor'
              }
              onSaveWorkflow={handleSaveWorkflow}
              onDeleteWorkflow={handleDeleteWorkflow}
            />
          )}

          {activeTab === 'templates' && (
            <TemplatesView
              templates={templates}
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
              onDeleteTemplate={(id) => setTemplates((prev) => prev.filter((t) => t.id !== id))}
            />
          )}

          {activeTab === 'whatsapp' && (
            <WhatsAppView
              envelopes={envelopes}
              logs={whatsappLogs}
              serverStatus={serverWhatsAppStatus}
              onOpenDispatch={(env, signerId) => setWaModalTarget({ envelope: env, signerId })}
            />
          )}

          {activeTab === 'profile' && (
            <ProfileSignatureView
              currentUser={currentUser}
              directory={directory}
              myRequests={signatureRequests.filter((r) => r.userId === currentUser.uid)}
              onSubmitSignatureRequest={handleSubmitSignatureRequest}
              onUpdateDelegation={handleUpdateDelegation}
            />
          )}

          {activeTab === 'admin' && currentUser.role === 'admin' && (
            <AdminPanelView
              adminUid={currentUser.uid}
              adminName={currentUser.name}
              departments={departments}
              directory={directory}
              adminInviteMeta={adminInviteMeta}
              stamps={stamps}
              signatureRequests={signatureRequests}
              onReviewSignatureRequest={handleReviewSignatureRequest}
              onSaveDepartment={handleSaveDepartment}
              onDeleteDepartment={handleDeleteDepartment}
              onSaveMember={handleSaveMember}
              onCreateInvitedMember={handleCreateInvitedMember}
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
        regenerating={regeneratingInvite}
        onClose={() => setInviteModalMemberId(null)}
        onRegenerateInvite={handleRegenerateMemberInvite}
        onPreviewInvite={openInviteScreen}
      />
    </div>
  );
}
