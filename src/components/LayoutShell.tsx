import React, { useMemo, useState } from 'react';
import {
  Award,
  BarChart3,
  BookOpen,
  Coins,
  CreditCard,
  Download,
  FilePlus2,
  FileText,
  Gem,
  Hammer,
  LayoutDashboard,
  Menu,
  MessageSquare,
  Moon,
  Package,
  Receipt,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Sun,
  TrendingUp,
  UserCheck,
  Users,
  Wallet,
  Wifi,
  WifiOff,
  Wrench,
  X,
} from 'lucide-react';
import type { RouteKey } from '../context/ErpContext';
import { useErp } from '../context/ErpContext';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';
import { formatINR } from '../lib/erpMath';
import { ALL_ROLES, ROLE_LABELS } from '../lib/rbac';
import type { UserRole } from '../lib/types';
import { ModalDialog } from './ui/Primitives';

interface NavItem {
  route: RouteKey;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  group: 'Main' | 'Records' | 'Management' | 'Expansion' | 'System';
}

export const NAV_ITEMS: NavItem[] = [
  { route: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, group: 'Main' },
  { route: '/billing/new', label: 'New Bill', icon: FilePlus2, group: 'Main' },
  { route: '/orders/new', label: 'New Order', icon: ShoppingBag, group: 'Main' },
  { route: '/old-metal/vouchers/new', label: 'New Voucher', icon: Coins, group: 'Main' },

  { route: '/billing', label: 'Bills List', icon: Receipt, group: 'Records' },
  { route: '/orders', label: 'Orders List', icon: BookOpen, group: 'Records' },
  { route: '/old-metal/vouchers', label: 'Vouchers List', icon: Award, group: 'Records' },
  { route: '/credit-notes', label: 'Credit Notes', icon: CreditCard, group: 'Records' },
  { route: '/payments/advances', label: 'Advance', icon: Wallet, group: 'Records' },
  { route: '/finance/dues', label: 'Due Records', icon: FileText, group: 'Records' },

  { route: '/inventory', label: 'Inventory', icon: Package, group: 'Management' },
  { route: '/rates', label: 'Rate Chart', icon: TrendingUp, group: 'Management' },
  { route: '/customers', label: 'Customers', icon: Users, group: 'Management' },
  { route: '/marketing', label: 'Marketing', icon: MessageSquare, group: 'Management' },

  { route: '/purchases', label: 'Suppliers & Purchases', icon: Gem, group: 'Expansion' },
  { route: '/job-work', label: 'Job Work / Karigar', icon: Hammer, group: 'Expansion' },
  { route: '/repairs', label: 'Repairs', icon: Wrench, group: 'Expansion' },
  { route: '/reports', label: 'Reports', icon: BarChart3, group: 'Expansion' },

  { route: '/settings/users', label: 'Users & Roles', icon: ShieldCheck, group: 'System' },
  { route: '/settings', label: 'Settings', icon: Settings, group: 'System' },
];

const GROUPS: NavItem['group'][] = ['Main', 'Records', 'Management', 'Expansion', 'System'];

export const LayoutShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    session,
    workspace,
    activeRoute,
    navigate,
    activeBranchId,
    setActiveBranchId,
    theme,
    setTheme,
    globalSearch,
    setGlobalSearch,
    offlineQueue,
    syncOfflineQueue,
    switchRole,
    loginWithCredentials,
    getLatestRate,
    toasts,
    dismissToast,
  } = useErp();

  const isOnline = useOnlineStatus();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [iosModalOpen, setIosModalOpen] = useState(false);
  const [loginUsername, setLoginUsername] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState('');

  const activeNav = useMemo(() => NAV_ITEMS.find((n) => n.route === activeRoute) || NAV_ITEMS[0], [activeRoute]);
  const gold22 = getLatestRate('Gold', '22K');
  const gold24 = getLatestRate('Gold', '24K');
  const silver999 = getLatestRate('Silver', '999');
  const pendingQueueCount = offlineQueue.filter((q) => q.status === 'Queued' || q.status === 'Failed').length;

  const handleNavClick = (route: RouteKey) => {
    navigate(route, null);
    setMobileMenuOpen(false);
  };

  const handleCredentialLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');
    try {
      await loginWithCredentials(loginUsername, loginPassword);
      setLoginUsername('');
      setLoginPassword('');
      setUserModalOpen(false);
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Login failed');
    }
  };

  return (
    <div className="min-h-screen bg-[#F8F7F4] dark:bg-stone-950 text-stone-900 dark:text-stone-100 flex flex-col lg:flex-row">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 bg-white dark:bg-stone-900 border-r border-stone-200 dark:border-stone-800 h-screen sticky top-0 no-print">
        <div className="px-5 py-4 border-b border-stone-200 dark:border-stone-800 flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-stone-900 dark:bg-amber-700 flex items-center justify-center shrink-0">
            <Gem className="w-4 h-4 text-amber-300 dark:text-white" />
          </div>
          <div className="min-w-0">
            <div className="font-display font-bold text-base tracking-tight text-stone-900 dark:text-stone-50 truncate">
              SwarnaERP
            </div>
            <div className="text-xs text-stone-500 dark:text-stone-400 truncate">
              {workspace?.settings.shopName || 'Jewellery Retail ERP'}
            </div>
          </div>
        </div>

        <nav aria-label="Primary Sidebar Navigation" className="flex-1 overflow-y-auto px-3 py-3 space-y-4">
          {GROUPS.map((group) => (
            <div key={group}>
              <div className="px-2.5 mb-1 text-[11px] font-semibold tracking-wider text-stone-400 dark:text-stone-500 uppercase">
                {group}
              </div>
              <div className="space-y-0.5">
                {NAV_ITEMS.filter((n) => n.group === group).map((item) => {
                  const Icon = item.icon;
                  const isActive = activeRoute === item.route;
                  return (
                    <button
                      key={item.route}
                      type="button"
                      onClick={() => handleNavClick(item.route)}
                      className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        isActive
                          ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-300 font-semibold'
                          : 'text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800/70'
                      }`}
                    >
                      <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-amber-700 dark:text-amber-400' : 'text-stone-400'}`} />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="p-3 border-t border-stone-200 dark:border-stone-800">
          <button
            type="button"
            onClick={() => setUserModalOpen(true)}
            className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors text-left cursor-pointer"
          >
            <div className="min-w-0">
              <div className="text-xs font-semibold text-stone-900 dark:text-stone-100 truncate">
                {session?.user.name || 'Staff User'}
              </div>
              <div className="text-[11px] text-stone-500 dark:text-stone-400 truncate">
                {session ? ROLE_LABELS[session.user.role] : 'Counter'}
              </div>
            </div>
            <UserCheck className="w-4 h-4 text-stone-400 shrink-0" />
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 pb-20 lg:pb-0">
        {/* Top Bar (Desktop & Mobile adaptive) */}
        <header className="sticky top-0 z-30 bg-white/95 dark:bg-stone-900/95 backdrop-blur-md border-b border-stone-200 dark:border-stone-800 px-4 lg:px-6 h-14 flex items-center justify-between gap-3 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden min-h-[44px] min-w-[44px] -ml-2 flex items-center justify-center rounded-lg text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="font-display font-semibold text-base lg:text-lg text-stone-900 dark:text-stone-50 truncate">
                {activeNav.label}
              </h1>
            </div>
            {/* Live Metal Rates Ticker (Clean unboxed typography) */}
            <div className="hidden xl:flex items-center gap-3 ml-4 pl-4 border-l border-stone-200 dark:border-stone-800 text-xs text-stone-600 dark:text-stone-300 font-mono tabular-nums whitespace-nowrap">
              <span>22K: {formatINR(gold22 * 10)}/10g</span>
              <span aria-hidden="true" className="text-stone-300 dark:text-stone-700">·</span>
              <span>24K: {formatINR(gold24 * 10)}/10g</span>
              <span aria-hidden="true" className="text-stone-300 dark:text-stone-700">·</span>
              <span>Ag999: {formatINR(silver999)}/g</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Global Search (desktop/tablet) */}
            <div className="hidden md:flex items-center relative">
              <Search className="w-3.5 h-3.5 text-stone-400 absolute left-2.5 pointer-events-none" />
              <input
                type="search"
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                placeholder="Search bills, SKU, mobile..."
                aria-label="Global search"
                className="pl-8 pr-3 py-1.5 w-48 lg:w-56 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-amber-600/40"
              />
            </div>

            {/* Branch Switcher */}
            {workspace && (
              <select
                aria-label="Active Branch"
                value={activeBranchId}
                onChange={(e) => setActiveBranchId(e.target.value)}
                className="hidden sm:block text-xs font-medium px-2.5 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 text-stone-800 dark:text-stone-200 max-w-[215px]"
              >
                <option value="ALL">All Branches</option>
                {workspace.branches.map((br) => (
                  <option key={br.id} value={br.id}>
                    {br.name}
                  </option>
                ))}
              </select>
            )}

            {/* Offline Sync Queue Button */}
            {(pendingQueueCount > 0 || !isOnline) && (
              <button
                type="button"
                onClick={syncOfflineQueue}
                title={isOnline ? 'Sync queued offline transactions' : 'Offline mode active'}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 cursor-pointer whitespace-nowrap"
              >
                {isOnline ? <RefreshCw className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
                <span>{isOnline ? `Sync (${pendingQueueCount})` : 'Offline'}</span>
              </button>
            )}

            {isOnline && pendingQueueCount === 0 && (
              <span className="hidden xl:inline-flex items-center gap-1 text-xs text-stone-500 dark:text-stone-400 px-1.5" title="Connected to SQLite API">
                <Wifi className="w-3.5 h-3.5 text-emerald-600" />
              </span>
            )}

            {/* PWA Install Button (Android / Desktop Chrome / iOS) */}
            {!isInstalled && isInstallable && (
              <button
                type="button"
                onClick={install}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-700 text-white hover:bg-amber-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Install App</span>
              </button>
            )}
            {!isInstalled && !isInstallable && isIOS && (
              <button
                type="button"
                onClick={() => setIosModalOpen(true)}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Install</span>
              </button>
            )}

            {/* Theme Toggle */}
            <button
              type="button"
              onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}
              aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
            >
              {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>

            {/* Mobile User Profile Button */}
            <button
              type="button"
              onClick={() => setUserModalOpen(true)}
              aria-label="Switch staff user or role"
              className="lg:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 cursor-pointer"
            >
              <UserCheck className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Main Workspace Viewport */}
        <main className="flex-1 p-4 lg:p-6 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Android / Mobile Fixed Bottom Tab Bar (5 ergonomic thumb-zone tabs, <= 64px) */}
      <nav
        aria-label="Mobile Bottom Navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-stone-900/95 backdrop-blur-md border-t border-stone-200 dark:border-stone-800 grid grid-cols-5 items-center h-16 pb-safe no-print"
      >
        {(
          [
            { route: '/dashboard', label: 'Home', icon: LayoutDashboard },
            { route: '/billing/new', label: 'Bill', icon: FilePlus2 },
            { route: '/orders', label: 'Orders', icon: BookOpen },
            { route: '/repairs', label: 'Repairs', icon: Wrench },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeRoute === tab.route;
          return (
            <button
              key={tab.route}
              type="button"
              onClick={() => handleNavClick(tab.route)}
              className={`flex flex-col items-center justify-center h-full min-h-[44px] cursor-pointer ${
                active ? 'text-amber-700 dark:text-amber-400 font-semibold' : 'text-stone-500 dark:text-stone-400'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[10px] mt-0.5 whitespace-nowrap">{tab.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          className="flex flex-col items-center justify-center h-full min-h-[44px] text-stone-500 dark:text-stone-400 cursor-pointer"
        >
          <Menu className="w-5 h-5" />
          <span className="text-[10px] mt-0.5 whitespace-nowrap">Modules</span>
        </button>
      </nav>

      {/* Mobile Full Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div className="fixed inset-0 bg-stone-950/60 backdrop-blur-xs" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative w-72 max-w-[85vw] bg-white dark:bg-stone-900 h-full flex flex-col border-r border-stone-200 dark:border-stone-800 z-10">
            <div className="px-4 py-3.5 border-b border-stone-200 dark:border-stone-800 flex items-center justify-between">
              <span className="font-display font-bold text-base">SwarnaERP Modules</span>
              <button
                type="button"
                aria-label="Close navigation menu"
                onClick={() => setMobileMenuOpen(false)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-4">
              {GROUPS.map((group) => (
                <div key={group}>
                  <div className="px-2 mb-1 text-[11px] font-semibold uppercase tracking-wider text-stone-400">
                    {group}
                  </div>
                  <div className="space-y-1">
                    {NAV_ITEMS.filter((n) => n.group === group).map((item) => {
                      const Icon = item.icon;
                      const isActive = activeRoute === item.route;
                      return (
                        <button
                          key={item.route}
                          type="button"
                          onClick={() => handleNavClick(item.route)}
                          className={`w-full flex items-center gap-3 px-3 py-2.5 min-h-[44px] rounded-lg text-sm font-medium cursor-pointer ${
                            isActive
                              ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 font-semibold'
                              : 'text-stone-700 dark:text-stone-300'
                          }`}
                        >
                          <Icon className="w-4 h-4 shrink-0" />
                          <span>{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </aside>
        </div>
      )}

      {/* Toast Notifications */}
      {toasts.length > 0 && (
        <div className="fixed bottom-20 lg:bottom-5 right-4 z-50 space-y-2 max-w-sm no-print">
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`flex items-center justify-between gap-3 px-4 py-2.5 rounded-lg border shadow-lg text-xs font-medium ${
                t.type === 'error'
                  ? 'bg-red-50 dark:bg-red-950 border-red-200 dark:border-red-800 text-red-900 dark:text-red-100'
                  : t.type === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-950 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-100'
                  : 'bg-white dark:bg-stone-900 border-stone-200 dark:border-stone-700 text-stone-900 dark:text-stone-100'
              }`}
            >
              <span>{t.text}</span>
              <button type="button" onClick={() => dismissToast(t.id)} aria-label="Dismiss message" className="p-1 cursor-pointer">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Staff Role Switch & Login Modal */}
      <ModalDialog open={userModalOpen} title="Counter Session & Role Access" onClose={() => setUserModalOpen(false)}>
        <div className="space-y-5">
          <div className="p-3 rounded-lg bg-stone-50 dark:bg-stone-800/60 border border-stone-200 dark:border-stone-700 text-xs">
            <div className="text-stone-500 dark:text-stone-400">Currently signed in as</div>
            <div className="text-sm font-semibold text-stone-900 dark:text-stone-100 mt-0.5">
              {session?.user.name} · {session ? ROLE_LABELS[session.user.role] : ''}
            </div>
          </div>

          <div>
            <div className="text-xs font-semibold text-stone-700 dark:text-stone-300 mb-2">
              Quick Counter Role Switch (Server-Enforced RBAC)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {ALL_ROLES.map((role: UserRole) => (
                <button
                  key={role}
                  type="button"
                  onClick={async () => {
                    await switchRole({ role });
                    setUserModalOpen(false);
                  }}
                  className={`px-3 py-2 rounded-lg border text-left text-xs font-medium cursor-pointer transition-colors ${
                    session?.user.role === role
                      ? 'border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-300'
                      : 'border-stone-200 dark:border-stone-700 hover:bg-stone-50 dark:hover:bg-stone-800'
                  }`}
                >
                  {ROLE_LABELS[role]}
                </button>
              ))}
            </div>
          </div>

          <form onSubmit={handleCredentialLogin} className="pt-4 border-t border-stone-200 dark:border-stone-800 space-y-3">
            <div className="text-xs font-semibold text-stone-700 dark:text-stone-300">
              Sign in with Staff Username & Password
            </div>
            {loginError && <p className="text-xs text-red-600">{loginError}</p>}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                placeholder="Username (e.g. owner, cashier)"
                value={loginUsername}
                onChange={(e) => setLoginUsername(e.target.value)}
                className="px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800"
              />
              <input
                type="password"
                placeholder="Password (demo: Swarna@2026)"
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                className="px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-stone-900 dark:bg-amber-700 text-white hover:bg-stone-800 cursor-pointer"
            >
              Authenticate & Switch Counter
            </button>
          </form>
        </div>
      </ModalDialog>

      <ModalDialog open={iosModalOpen} title="Install SwarnaERP on iPhone / iPad" onClose={() => setIosModalOpen(false)}>
        <div className="space-y-3 text-sm text-stone-700 dark:text-stone-300">
          <p>1. Tap the <strong>Share</strong> icon in the Safari toolbar.</p>
          <p>2. Scroll down and tap <strong>Add to Home Screen</strong> to install SwarnaERP as a standalone app.</p>
        </div>
      </ModalDialog>
    </div>
  );
};
