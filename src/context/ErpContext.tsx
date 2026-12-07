import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { PermissionKey } from '../lib/rbac';
import { hasPermission } from '../lib/rbac';
import type {
  AdvanceReceipt,
  AuditLog,
  CashbookEntry,
  CreditNote,
  Customer,
  CustomOrder,
  DueRecord,
  Invoice,
  JobCard,
  Karigar,
  LedgerEntry,
  MakingChargeRule,
  MessageLog,
  MessageTemplate,
  MetalRateEntry,
  OfflineSyncItem,
  OldMetalVoucher,
  Product,
  PurchaseBill,
  RepairToken,
  ShopBranch,
  ShopSettings,
  StaffUser,
  StockMovement,
  Supplier,
  UserRole,
} from '../lib/types';

export type RouteKey =
  | '/dashboard'
  | '/billing/new'
  | '/orders/new'
  | '/old-metal/vouchers/new'
  | '/billing'
  | '/orders'
  | '/old-metal/vouchers'
  | '/credit-notes'
  | '/payments/advances'
  | '/finance/dues'
  | '/inventory'
  | '/rates'
  | '/customers'
  | '/marketing'
  | '/purchases'
  | '/job-work'
  | '/repairs'
  | '/reports'
  | '/settings/users'
  | '/settings';

export interface CategoryRecord {
  id: string;
  name: string;
  hsn: string;
  defaultMakingType: string;
  defaultMakingValue: number;
}

export interface SupplierPaymentRecord {
  id: string;
  supplierId: string;
  supplierName: string;
  purchaseBillId: string | null;
  amount: number;
  mode: string;
  reference: string;
  notes: string;
  actor: string;
  createdAt: string;
}

export interface LoginHistoryRecord {
  id: string;
  userId: string;
  username: string;
  role: UserRole;
  device: string;
  createdAt: string;
}

export interface WorkspaceData {
  branches: ShopBranch[];
  settings: ShopSettings;
  rolePermissions: Partial<Record<UserRole, PermissionKey[]>>;
  rates: MetalRateEntry[];
  makingRules: MakingChargeRule[];
  categories: CategoryRecord[];
  customers: Customer[];
  products: Product[];
  stockMovements: StockMovement[];
  invoices: Invoice[];
  orders: CustomOrder[];
  vouchers: OldMetalVoucher[];
  advances: AdvanceReceipt[];
  creditNotes: CreditNote[];
  dues: DueRecord[];
  ledgerEntries: LedgerEntry[];
  cashbookEntries: CashbookEntry[];
  suppliers: Supplier[];
  purchaseBills: PurchaseBill[];
  supplierPayments: SupplierPaymentRecord[];
  karigars: Karigar[];
  jobCards: JobCard[];
  repairs: RepairToken[];
  messageTemplates: MessageTemplate[];
  messageLogs: MessageLog[];
  staffUsers: StaffUser[];
  loginHistory: LoginHistoryRecord[];
  auditLogs: AuditLog[];
}

export interface AuthSession {
  token: string;
  user: {
    id: string;
    name: string;
    username: string;
    role: UserRole;
    branch_id: string;
  };
  permissions: PermissionKey[];
}

interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  text: string;
}

interface ErpContextValue {
  session: AuthSession | null;
  workspace: WorkspaceData | null;
  loading: boolean;
  error: string | null;
  activeRoute: RouteKey;
  selectedDetailId: string | null;
  activeBranchId: string;
  theme: 'light' | 'dark';
  globalSearch: string;
  offlineQueue: OfflineSyncItem[];
  toasts: ToastMessage[];
  unsavedChanges: boolean;
  setUnsavedChanges: (val: boolean) => void;
  navigate: (route: RouteKey, detailId?: string | null) => void;
  setActiveBranchId: (branchId: string) => void;
  setTheme: (t: 'light' | 'dark') => void;
  setGlobalSearch: (q: string) => void;
  notify: (type: 'success' | 'error' | 'info', text: string) => void;
  dismissToast: (id: string) => void;
  can: (perm: PermissionKey) => boolean;
  refreshWorkspace: () => Promise<void>;
  apiRequest: <T = unknown>(url: string, options?: RequestInit & { queueIfOffline?: boolean }) => Promise<T>;
  switchRole: (roleOrUserId: { role?: UserRole; userId?: string }) => Promise<void>;
  loginWithCredentials: (username: string, password: string) => Promise<void>;
  syncOfflineQueue: () => Promise<void>;
  retryOfflineItem: (key: string) => Promise<void>;
  discardOfflineItem: (key: string) => void;
  getLatestRate: (metal: string, purity: string) => number;
}

const ErpContext = createContext<ErpContextValue | null>(null);

const OFFLINE_QUEUE_KEY = 'swarna_erp_offline_queue_v1';

export const ErpProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Token kept strictly in React memory (never localStorage)
  const [session, setSession] = useState<AuthSession | null>(null);
  const tokenRef = useRef<string | null>(null);

  const [workspace, setWorkspace] = useState<WorkspaceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeRoute, setActiveRoute] = useState<RouteKey>('/dashboard');
  const [selectedDetailId, setSelectedDetailId] = useState<string | null>(null);
  const [activeBranchId, setActiveBranchId] = useState<string>('br-main');
  const [theme, setThemeState] = useState<'light' | 'dark'>('light');
  const [globalSearch, setGlobalSearch] = useState('');
  const [unsavedChanges, setUnsavedChanges] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [offlineQueue, setOfflineQueue] = useState<OfflineSyncItem[]>(() => {
    try {
      const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
      return raw ? (JSON.parse(raw) as OfflineSyncItem[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(offlineQueue));
    } catch {
      // ignore storage quota errors
    }
  }, [offlineQueue]);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
  }, [theme]);

  const notify = useCallback((type: 'success' | 'error' | 'info', text: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, type, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const loadWorkspaceWithToken = useCallback(async (tok: string) => {
    const res = await fetch('/api/v1/workspace', {
      headers: { Authorization: `Bearer ${tok}` },
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({ error: 'Failed to load workspace' }));
      throw new Error(errData.error || 'Failed to load workspace');
    }
    const data = (await res.json()) as WorkspaceData;
    setWorkspace(data);
    if (data.settings?.theme) {
      setThemeState(data.settings.theme);
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        setLoading(true);
        const res = await fetch('/api/v1/auth/session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ role: 'Owner' }),
        });
        if (!res.ok) throw new Error('Unable to initialize counter session');
        const authData = (await res.json()) as AuthSession;
        if (!mounted) return;
        tokenRef.current = authData.token;
        setSession(authData);
        await loadWorkspaceWithToken(authData.token);
        setError(null);
      } catch (err) {
        if (!mounted) return;
        setError(err instanceof Error ? err.message : 'Initialization error');
      } finally {
        if (mounted) setLoading(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [loadWorkspaceWithToken]);

  const refreshWorkspace = useCallback(async () => {
    if (!tokenRef.current) return;
    await loadWorkspaceWithToken(tokenRef.current);
  }, [loadWorkspaceWithToken]);

  const apiRequest = useCallback(
    async <T = unknown>(url: string, options?: RequestInit & { queueIfOffline?: boolean }): Promise<T> => {
      const tok = tokenRef.current;
      if (!tok) throw new Error('No active session');
      const method = (options?.method || 'GET').toUpperCase();
      const idemKey = `idem-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

      if (!navigator.onLine && options?.queueIfOffline && method !== 'GET') {
        const queued: OfflineSyncItem = {
          idempotencyKey: idemKey,
          clientGeneratedId: `cli-${Date.now()}`,
          endpoint: url,
          method,
          payload: options.body ? JSON.parse(String(options.body)) : {},
          version: 1,
          status: 'Queued',
          createdAt: new Date().toISOString(),
        };
        setOfflineQueue((prev) => [queued, ...prev]);
        notify('info', 'Offline mode: transaction queued with idempotency key for sync.');
        return { queuedOffline: true } as T;
      }

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tok}`,
        ...(method !== 'GET' ? { 'X-Idempotency-Key': idemKey } : {}),
      };
      const res = await fetch(url, {
        ...options,
        headers: { ...headers, ...(options?.headers as Record<string, string> | undefined) },
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.error || `Request failed (${res.status})`);
      }
      return json as T;
    },
    [notify]
  );

  const syncOfflineQueue = useCallback(async () => {
    if (!navigator.onLine) {
      notify('error', 'Cannot sync while browser is offline.');
      return;
    }
    const pending = offlineQueue.filter((item) => item.status === 'Queued' || item.status === 'Failed');
    if (pending.length === 0) {
      notify('info', 'No pending offline transactions to sync.');
      return;
    }
    let syncedCount = 0;
    for (const item of pending) {
      try {
        const res = await fetch(item.endpoint, {
          method: item.method,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${tokenRef.current}`,
            'X-Idempotency-Key': item.idempotencyKey,
          },
          body: JSON.stringify(item.payload),
        });
        if (res.ok) {
          syncedCount++;
          setOfflineQueue((prev) =>
            prev.map((q) => (q.idempotencyKey === item.idempotencyKey ? { ...q, status: 'Synced' } : q))
          );
        } else {
          const err = await res.json().catch(() => ({ error: 'Sync conflict' }));
          setOfflineQueue((prev) =>
            prev.map((q) =>
              q.idempotencyKey === item.idempotencyKey
                ? { ...q, status: res.status === 409 ? 'Conflict' : 'Failed', errorMessage: err.error }
                : q
            )
          );
        }
      } catch (e) {
        setOfflineQueue((prev) =>
          prev.map((q) =>
            q.idempotencyKey === item.idempotencyKey
              ? { ...q, status: 'Failed', errorMessage: e instanceof Error ? e.message : 'Network error' }
              : q
          )
        );
      }
    }
    if (syncedCount > 0) {
      await refreshWorkspace();
      notify('success', `Synced ${syncedCount} offline transaction(s) cleanly.`);
    }
  }, [offlineQueue, notify, refreshWorkspace]);

  const retryOfflineItem = useCallback(
    async (key: string) => {
      setOfflineQueue((prev) =>
        prev.map((q) => (q.idempotencyKey === key ? { ...q, status: 'Queued', errorMessage: undefined } : q))
      );
      await syncOfflineQueue();
    },
    [syncOfflineQueue]
  );

  const discardOfflineItem = useCallback((key: string) => {
    setOfflineQueue((prev) => prev.filter((q) => q.idempotencyKey !== key));
  }, []);

  const switchRole = useCallback(
    async (roleOrUserId: { role?: UserRole; userId?: string }) => {
      const data = await apiRequest<AuthSession>('/api/v1/auth/switch-role', {
        method: 'POST',
        body: JSON.stringify(roleOrUserId),
      });
      tokenRef.current = data.token;
      setSession(data);
      await loadWorkspaceWithToken(data.token);
      notify('success', `Active counter profile: ${data.user.name} (${data.user.role})`);
    },
    [apiRequest, loadWorkspaceWithToken, notify]
  );

  const loginWithCredentials = useCallback(
    async (username: string, password: string) => {
      const res = await fetch('/api/v1/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Login failed');
      tokenRef.current = data.token;
      setSession(data);
      await loadWorkspaceWithToken(data.token);
      notify('success', `Signed in as ${data.user.name} (${data.user.role})`);
    },
    [loadWorkspaceWithToken, notify]
  );

  const navigate = useCallback(
    (route: RouteKey, detailId: string | null = null) => {
      setActiveRoute(route);
      setSelectedDetailId(detailId);
      setUnsavedChanges(false);
    },
    []
  );

  const can = useCallback(
    (perm: PermissionKey) => {
      if (!session) return false;
      return hasPermission(session.user.role, perm, workspace?.rolePermissions);
    },
    [session, workspace]
  );

  const getLatestRate = useCallback(
    (metal: string, purity: string): number => {
      if (!workspace) return 0;
      const match = workspace.rates.find(
        (r) => r.metal === metal && r.purity === purity && r.approvalStatus === 'Approved'
      );
      if (match) return match.ratePerGram;
      const fallback = workspace.rates.find((r) => r.metal === metal && r.purity === purity);
      return fallback ? fallback.ratePerGram : 0;
    },
    [workspace]
  );

  const value = useMemo<ErpContextValue>(
    () => ({
      session,
      workspace,
      loading,
      error,
      activeRoute,
      selectedDetailId,
      activeBranchId,
      theme,
      globalSearch,
      offlineQueue,
      toasts,
      unsavedChanges,
      setUnsavedChanges,
      navigate,
      setActiveBranchId,
      setTheme: setThemeState,
      setGlobalSearch,
      notify,
      dismissToast,
      can,
      refreshWorkspace,
      apiRequest,
      switchRole,
      loginWithCredentials,
      syncOfflineQueue,
      retryOfflineItem,
      discardOfflineItem,
      getLatestRate,
    }),
    [
      session,
      workspace,
      loading,
      error,
      activeRoute,
      selectedDetailId,
      activeBranchId,
      theme,
      globalSearch,
      offlineQueue,
      toasts,
      unsavedChanges,
      navigate,
      notify,
      dismissToast,
      can,
      refreshWorkspace,
      apiRequest,
      switchRole,
      loginWithCredentials,
      syncOfflineQueue,
      retryOfflineItem,
      discardOfflineItem,
      getLatestRate,
    ]
  );

  return <ErpContext.Provider value={value}>{children}</ErpContext.Provider>;
};

export function useErp(): ErpContextValue {
  const ctx = useContext(ErpContext);
  if (!ctx) throw new Error('useErp must be used inside ErpProvider');
  return ctx;
}
