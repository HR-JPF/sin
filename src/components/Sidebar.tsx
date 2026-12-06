import {
  FileText,
  FolderOpen,
  GitBranch,
  LayoutTemplate,
  LogOut,
  MessageSquare,
  PenTool,
  Plus,
  Shield,
  UserCheck,
  X,
} from 'lucide-react';
import type { UserProfile } from '../types';
import { getRoleLabel } from '../utils/workflow';

export type NavTab =
  | 'dashboard'
  | 'studio'
  | 'workflows'
  | 'templates'
  | 'whatsapp'
  | 'profile'
  | 'admin';

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  onNewEnvelope: () => void;
  currentUser: UserProfile;
  authMode: 'firebase' | 'demo';
  onLogout: () => void;
  onSwitchDemoRole?: () => void;
  counts: {
    inProgress: number;
    templates: number;
    whatsappLogs: number;
    workflows: number;
    pendingSignatureRequests: number;
  };
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export function Sidebar({
  activeTab,
  onSelectTab,
  onNewEnvelope,
  currentUser,
  authMode,
  onLogout,
  onSwitchDemoRole,
  counts,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const navItems: Array<{
    id: NavTab;
    label: string;
    icon: typeof FileText;
    count?: number;
    highlightCount?: boolean;
  }> = [
    {
      id: 'dashboard',
      label: 'المعاملات والملفات',
      icon: FolderOpen,
      count: counts.inProgress,
    },
    {
      id: 'studio',
      label: 'استوديو التوقيع',
      icon: PenTool,
    },
    {
      id: 'workflows',
      label: 'مسارات الاعتماد',
      icon: GitBranch,
      count: counts.workflows,
    },
    {
      id: 'templates',
      label: 'قوالب وورد الجاهزة',
      icon: LayoutTemplate,
      count: counts.templates,
    },
    {
      id: 'whatsapp',
      label: 'إشعارات الواتساب',
      icon: MessageSquare,
      count: counts.whatsappLogs,
    },
    {
      id: 'profile',
      label: 'ملفي وتوقيعي',
      icon: UserCheck,
    },
  ];

  if (currentUser.role === 'admin' || currentUser.canManageMembers) {
    navItems.push({
      id: 'admin',
      label: currentUser.role === 'admin' ? 'لوحة تحكم الأعضاء' : 'إدارة الأعضاء',
      icon: Shield,
      count: currentUser.role === 'admin' ? counts.pendingSignatureRequests : undefined,
      highlightCount: currentUser.role === 'admin' && counts.pendingSignatureRequests > 0,
    });
  }

  const sidebarBody = (
    <div className="flex h-full flex-col bg-white border-l border-slate-200">
      {/* Brand header */}
      <div className="flex items-center justify-between px-5 h-16 border-b border-slate-200">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0F766E] text-white font-bold text-base">
            و
          </div>
          <span className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
            وثّق
          </span>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="إغلاق القائمة الجانبية"
          className="lg:hidden p-1.5 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Primary New Envelope Action */}
      <div className="p-4">
        <button
          type="button"
          onClick={() => {
            onNewEnvelope();
            onCloseMobile();
          }}
          className="w-full flex items-center justify-center gap-2 rounded-lg bg-[#0F766E] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0D5C56] transition-colors cursor-pointer whitespace-nowrap"
        >
          <Plus className="h-4 w-4 shrink-0" />
          <span>معاملة توقيع جديدة</span>
        </button>
      </div>

      {/* Navigation Links */}
      <nav aria-label="التنقل الرئيسي" className="flex-1 px-3 space-y-1 overflow-y-auto">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectTab(item.id);
                onCloseMobile();
              }}
              aria-current={isActive ? 'page' : undefined}
              className={`w-full flex items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium transition-colors cursor-pointer ${
                isActive
                  ? 'bg-[#0F766E]/10 text-[#0F766E] font-semibold'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <span className="flex items-center gap-2.5 whitespace-nowrap">
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </span>
              {typeof item.count === 'number' && item.count > 0 && (
                <span
                  className={`font-mono text-xs tabular-nums ${
                    item.highlightCount ? 'text-amber-700 font-bold' : 'text-slate-500'
                  }`}
                >
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Current User Card + Logout Button */}
      <div className="p-4 border-t border-slate-200 space-y-3">
        <div className="space-y-0.5">
          <div className="text-xs font-bold text-slate-900 truncate">{currentUser.name}</div>
          <div className="text-[11px] text-slate-500 truncate">
            {currentUser.departmentName} · {getRoleLabel(currentUser.role)}
          </div>
        </div>

        {authMode === 'demo' && onSwitchDemoRole && (
          <button
            type="button"
            onClick={onSwitchDemoRole}
            className="w-full rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 px-3 py-1.5 text-[11px] font-semibold text-slate-700 transition-colors cursor-pointer"
          >
            {currentUser.role === 'admin'
              ? 'التبديل لمعاينة مشرف'
              : currentUser.role === 'supervisor'
              ? 'التبديل لمعاينة موظف'
              : 'التبديل لمعاينة مدير نظام'}
          </button>
        )}

        <button
          type="button"
          onClick={onLogout}
          className="w-full flex items-center justify-center gap-2 rounded-lg border border-rose-200 bg-rose-50/70 hover:bg-rose-100 px-3 py-2 text-xs font-semibold text-rose-700 transition-colors cursor-pointer"
        >
          <LogOut className="h-3.5 w-3.5" />
          <span>تسجيل الخروج</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block w-[248px] shrink-0 h-screen sticky top-0">
        {sidebarBody}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-[264px] max-w-[82vw] h-full shadow-xl">{sidebarBody}</div>
          <button
            type="button"
            aria-label="إغلاق الخلفية"
            onClick={onCloseMobile}
            className="flex-1 bg-slate-900/40"
          />
        </div>
      )}
    </>
  );
}
