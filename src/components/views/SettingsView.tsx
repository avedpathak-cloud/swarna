import React, { useEffect, useState } from 'react';
import { Download, Plus, RefreshCw, ShieldCheck } from 'lucide-react';
import { useErp } from '../../context/ErpContext';
import type { PermissionKey } from '../../lib/rbac';
import { ALL_ROLES, ROLE_LABELS } from '../../lib/rbac';
import type { PdfTemplate, PrintLayout, ShopSettings, TaxMode, UserRole } from '../../lib/types';
import { ModalDialog, SegmentedTabs, StatusText } from '../ui/Primitives';

export type SettingsTab = 'shop' | 'tax' | 'rates' | 'invoice' | 'numbering' | 'users' | 'integrations' | 'backup' | 'audit';

const KEY_PERMISSIONS: { key: PermissionKey; label: string }[] = [
  { key: 'billing.create', label: 'Create Invoices' },
  { key: 'billing.cancel', label: 'Cancel / Void Bills' },
  { key: 'rates.update', label: 'Update Rates' },
  { key: 'inventory.adjust', label: 'Adjust Stock' },
  { key: 'finance.refund', label: 'Refunds & Credit Notes' },
  { key: 'procurement.manage', label: 'Suppliers & Purchase' },
  { key: 'jobwork.manage', label: 'Karigar Job Work' },
  { key: 'repairs.manage', label: 'Repair Desk' },
  { key: 'reports.view', label: 'Reports & GST' },
  { key: 'users.manage', label: 'Users & Permissions' },
];

export const SettingsView: React.FC<{ initialTab?: SettingsTab }> = ({ initialTab = 'shop' }) => {
  const {
    workspace,
    apiRequest,
    refreshWorkspace,
    notify,
    can,
    offlineQueue,
    syncOfflineQueue,
    retryOfflineItem,
    discardOfflineItem,
  } = useErp();

  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [form, setForm] = useState<ShopSettings | null>(workspace?.settings || null);

  // User creation modal
  const [userModal, setUserModal] = useState(false);
  const [uName, setUName] = useState('');
  const [uUsername, setUUsername] = useState('');
  const [uPassword, setUPassword] = useState('');
  const [uRole, setURole] = useState<UserRole>('Cashier');

  // Backup dry run
  const [dryRunResult, setDryRunResult] = useState<{ valid: boolean; exportedAt: string; counts: Record<string, number> } | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (workspace?.settings) setForm(workspace.settings);
  }, [workspace]);

  if (!workspace || !form) return null;

  const handleSaveSettings = async (e?: React.FormEvent) => {
    e?.preventDefault();
    try {
      await apiRequest('/api/v1/settings', {
        method: 'PUT',
        body: JSON.stringify(form),
      });
      await refreshWorkspace();
      notify('success', 'Shop configuration saved.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Save failed');
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/v1/users', {
        method: 'POST',
        body: JSON.stringify({
          name: uName,
          username: uUsername,
          password: uPassword,
          role: uRole,
        }),
      });
      await refreshWorkspace();
      setUserModal(false);
      setUName('');
      setUUsername('');
      setUPassword('');
      notify('success', 'Staff user created.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'User creation failed');
    }
  };

  const handleToggleUser = async (id: string, active: boolean) => {
    try {
      await apiRequest(`/api/v1/users/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ active: !active }),
      });
      await refreshWorkspace();
      notify('success', `Staff account ${!active ? 'activated' : 'deactivated'}.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Update failed');
    }
  };

  const handleToggleRolePermission = async (role: UserRole, perm: PermissionKey) => {
    const current = workspace.rolePermissions[role] || [];
    const next = current.includes(perm) ? current.filter((p) => p !== perm) : [...current, perm];
    try {
      await apiRequest('/api/v1/roles/permissions', {
        method: 'PUT',
        body: JSON.stringify({ role, permissions: next }),
      });
      await refreshWorkspace();
      notify('success', `Updated ${perm} for ${role}.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Matrix update failed');
    }
  };

  const handleExportBackup = async () => {
    try {
      const data = await apiRequest('/api/v1/backup/export');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `swarna-erp-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      notify('success', 'Encrypted-ready JSON backup exported.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Backup export failed');
    }
  };

  const handleDryRunFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const parsed = JSON.parse(String(reader.result || '{}'));
        const res = await apiRequest<typeof dryRunResult>('/api/v1/backup/dry-run', {
          method: 'POST',
          body: JSON.stringify(parsed),
        });
        setDryRunResult(res);
        notify('success', 'Backup archive validated in dry-run.');
      } catch (err) {
        notify('error', err instanceof Error ? err.message : 'Invalid backup file');
      }
    };
    reader.readAsText(file);
  };

  return (
    <div className="space-y-4">
      <SegmentedTabs
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'shop', label: 'Shop Profile' },
          { id: 'tax', label: 'Tax' },
          { id: 'rates', label: 'Rates' },
          { id: 'invoice', label: 'Invoice/PDF' },
          { id: 'numbering', label: 'Numbering' },
          { id: 'users', label: 'Users & Roles' },
          { id: 'integrations', label: 'Integrations' },
          { id: 'backup', label: 'Backup' },
          { id: 'audit', label: 'Audit' },
        ]}
      />

      {tab === 'shop' && (
        <form onSubmit={handleSaveSettings} className="p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 space-y-4 text-xs max-w-3xl">
          <h2 className="text-sm font-semibold">Shop Identity & Operational Rules</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="text-stone-500">Shop Name</span>
              <input value={form.shopName} onChange={(e) => setForm({ ...form, shopName: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800" />
            </label>
            <label className="space-y-1">
              <span className="text-stone-500">Owner Name</span>
              <input value={form.ownerName} onChange={(e) => setForm({ ...form, ownerName: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800" />
            </label>
            <label className="space-y-1">
              <span className="text-stone-500">GSTIN</span>
              <input value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
            </label>
            <label className="space-y-1">
              <span className="text-stone-500">PAN</span>
              <input value={form.pan} onChange={(e) => setForm({ ...form, pan: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
            </label>
            <label className="space-y-1">
              <span className="text-stone-500">Phone</span>
              <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
            </label>
            <label className="space-y-1">
              <span className="text-stone-500">Language</span>
              <select value={form.language} onChange={(e) => setForm({ ...form, language: e.target.value as ShopSettings['language'] })} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800">
                <option value="English">English</option>
                <option value="Hindi">Hindi</option>
                <option value="Gujarati">Gujarati</option>
                <option value="Marathi">Marathi</option>
              </select>
            </label>
          </div>
          <label className="block space-y-1">
            <span className="text-stone-500">Showroom Address</span>
            <input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800" />
          </label>
          <div className="space-y-2 pt-2">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={form.requireFullPaymentBeforeDelivery} onChange={(e) => setForm({ ...form, requireFullPaymentBeforeDelivery: e.target.checked })} />
              <span>Require full payment before custom order delivery</span>
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={form.allowNegativeStock} onChange={(e) => setForm({ ...form, allowNegativeStock: e.target.checked })} />
              <span>Allow negative stock billing (not recommended)</span>
            </label>
          </div>
          {can('settings.manage') && (
            <button type="submit" className="px-5 py-2.5 rounded-lg bg-amber-700 text-white font-semibold cursor-pointer">Save Shop Profile</button>
          )}
        </form>
      )}

      {tab === 'tax' && (
        <form onSubmit={handleSaveSettings} className="p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 space-y-3 text-xs max-w-2xl">
          <h2 className="text-sm font-semibold">Configurable Effective-Dated GST Rules</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="text-stone-500">Default Tax Mode</span>
              <select value={form.defaultTaxMode} onChange={(e) => setForm({ ...form, defaultTaxMode: e.target.value as TaxMode })} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800">
                <option value="intra_cgst_sgst">Intra-State (CGST + SGST)</option>
                <option value="inter_igst">Inter-State (IGST)</option>
                <option value="exempt">Exempt</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-stone-500">Effective From</span>
              <input type="date" value={form.taxConfig.effectiveFrom} onChange={(e) => setForm({ ...form, taxConfig: { ...form.taxConfig, effectiveFrom: e.target.value } })} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
            </label>
            <label className="space-y-1">
              <span className="text-stone-500">CGST %</span>
              <input type="number" step="0.1" value={form.taxConfig.cgstPercent} onChange={(e) => setForm({ ...form, taxConfig: { ...form.taxConfig, cgstPercent: Number(e.target.value) } })} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
            </label>
            <label className="space-y-1">
              <span className="text-stone-500">SGST %</span>
              <input type="number" step="0.1" value={form.taxConfig.sgstPercent} onChange={(e) => setForm({ ...form, taxConfig: { ...form.taxConfig, sgstPercent: Number(e.target.value) } })} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
            </label>
            <label className="space-y-1">
              <span className="text-stone-500">IGST %</span>
              <input type="number" step="0.1" value={form.taxConfig.igstPercent} onChange={(e) => setForm({ ...form, taxConfig: { ...form.taxConfig, igstPercent: Number(e.target.value) } })} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
            </label>
            <label className="space-y-1">
              <span className="text-stone-500">Default Jewellery HSN</span>
              <input value={form.taxConfig.defaultHsnJewellery} onChange={(e) => setForm({ ...form, taxConfig: { ...form.taxConfig, defaultHsnJewellery: e.target.value } })} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
            </label>
          </div>
          {can('settings.manage') && <button type="submit" className="px-5 py-2.5 rounded-lg bg-amber-700 text-white font-semibold cursor-pointer">Save Tax Rules</button>}
        </form>
      )}

      {tab === 'rates' && (
        <form onSubmit={handleSaveSettings} className="p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 space-y-3 text-xs max-w-xl">
          <h2 className="text-sm font-semibold">Default Hallmark & Melting Rules</h2>
          <label className="block space-y-1">
            <span className="text-stone-500">Default Hallmark Charge (₹)</span>
            <input type="number" value={form.hallmarkChargeDefault} onChange={(e) => setForm({ ...form, hallmarkChargeDefault: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
          </label>
          <label className="block space-y-1">
            <span className="text-stone-500">Old Metal Default Melting Deduction (%)</span>
            <input type="number" step="0.1" value={form.oldMetalMeltingDeductionPct} onChange={(e) => setForm({ ...form, oldMetalMeltingDeductionPct: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
          </label>
          <label className="block space-y-1">
            <span className="text-stone-500">Credit Note Validity (Days)</span>
            <input type="number" value={form.creditNoteValidityDays} onChange={(e) => setForm({ ...form, creditNoteValidityDays: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
          </label>
          {can('settings.manage') && <button type="submit" className="px-5 py-2.5 rounded-lg bg-amber-700 text-white font-semibold cursor-pointer">Save Defaults</button>}
        </form>
      )}

      {tab === 'invoice' && (
        <form onSubmit={handleSaveSettings} className="p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 space-y-3 text-xs max-w-2xl">
          <h2 className="text-sm font-semibold">Invoice PDF & Thermal Printing Defaults</h2>
          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="text-stone-500">Default PDF Template</span>
              <select value={form.pdfTemplate} onChange={(e) => setForm({ ...form, pdfTemplate: e.target.value as PdfTemplate })} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800">
                <option value="Classic">Classic Jewellery</option>
                <option value="Standard">Standard GST</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-stone-500">Default Printer Layout</span>
              <select value={form.printLayout} onChange={(e) => setForm({ ...form, printLayout: e.target.value as PrintLayout })} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800">
                <option value="A4">A4 Sheet</option>
                <option value="A5">A5 Half Sheet</option>
                <option value="Thermal80mm">80mm Thermal POS</option>
              </select>
            </label>
          </div>
          <label className="block space-y-1">
            <span className="text-stone-500">Invoice Footer Terms</span>
            <textarea rows={2} value={form.invoiceFooterTerms} onChange={(e) => setForm({ ...form, invoiceFooterTerms: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800" />
          </label>
          {can('settings.manage') && <button type="submit" className="px-5 py-2.5 rounded-lg bg-amber-700 text-white font-semibold cursor-pointer">Save Print Defaults</button>}
        </form>
      )}

      {tab === 'numbering' && (
        <form onSubmit={handleSaveSettings} className="p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 space-y-3 text-xs max-w-2xl">
          <h2 className="text-sm font-semibold">Sequential Document Numbering</h2>
          <div className="space-y-2 font-mono">
            {Object.entries(form.numbering).map(([key, seq]) => (
              <div key={key} className="grid grid-cols-3 items-center gap-2">
                <span className="font-sans capitalize font-medium">{key}</span>
                <input
                  value={seq.prefix}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      numbering: { ...form.numbering, [key]: { ...seq, prefix: e.target.value } },
                    })
                  }
                  className="px-2.5 py-1.5 rounded border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800"
                />
                <input
                  type="number"
                  value={seq.nextNumber}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      numbering: { ...form.numbering, [key]: { ...seq, nextNumber: Number(e.target.value) } },
                    })
                  }
                  className="px-2.5 py-1.5 rounded border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800"
                />
              </div>
            ))}
          </div>
          {can('settings.manage') && <button type="submit" className="px-5 py-2.5 rounded-lg bg-amber-700 text-white font-semibold cursor-pointer">Save Numbering</button>}
        </form>
      )}

      {tab === 'users' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Staff Accounts & Role-Based Access Control (7 Roles)</h2>
            {can('users.manage') && (
              <button type="button" onClick={() => setUserModal(true)} className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-amber-700 text-white cursor-pointer">
                <Plus className="w-3.5 h-3.5" />
                <span>Create Staff</span>
              </button>
            )}
          </div>

          <div className="rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-stone-200 dark:border-stone-800 text-left text-stone-500">
                  <th className="p-3">Staff Name</th>
                  <th className="p-3">Username</th>
                  <th className="p-3">Role</th>
                  <th className="p-3">MFA</th>
                  <th className="p-3">Status</th>
                  <th className="p-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                {workspace.staffUsers.map((u) => (
                  <tr key={u.id}>
                    <td className="p-3 font-semibold">{u.name}</td>
                    <td className="p-3 font-mono">{u.username}</td>
                    <td className="p-3">{ROLE_LABELS[u.role]}</td>
                    <td className="p-3">{u.mfaEnabled ? 'Enabled' : 'Off'}</td>
                    <td className="p-3"><StatusText status={u.active ? 'Active' : 'Inactive'} tone={u.active ? 'success' : 'danger'} /></td>
                    <td className="p-3 text-right">
                      {can('users.manage') && (
                        <button type="button" onClick={() => handleToggleUser(u.id, u.active)} className="px-2.5 py-1 rounded border border-stone-300 dark:border-stone-700 cursor-pointer">
                          {u.active ? 'Deactivate' : 'Activate'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 overflow-x-auto">
            <div className="flex items-center gap-2 mb-3">
              <ShieldCheck className="w-4 h-4 text-amber-700" />
              <h3 className="text-sm font-semibold">Interactive Permission Matrix (Server-Enforced)</h3>
            </div>
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-stone-200 dark:border-stone-800 text-left text-stone-500">
                  <th className="py-2 pr-3">Permission</th>
                  {ALL_ROLES.map((r) => <th key={r} className="py-2 px-2 text-center">{r}</th>)}
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                {KEY_PERMISSIONS.map((p) => (
                  <tr key={p.key}>
                    <td className="py-2 pr-3 font-medium">{p.label}</td>
                    {ALL_ROLES.map((r) => {
                      const checked = (workspace.rolePermissions[r] || []).includes(p.key);
                      return (
                        <td key={r} className="py-2 px-2 text-center">
                          <input
                            type="checkbox"
                            disabled={!can('users.manage') || r === 'Owner'}
                            checked={checked}
                            onChange={() => handleToggleRolePermission(r, p.key)}
                            aria-label={`${r} ${p.label}`}
                          />
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'integrations' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
          <div className="p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 space-y-3">
            <h3 className="text-sm font-semibold">WhatsApp Business API Integration</h3>
            <p className="text-stone-500">Provider: <strong>{form.whatsappProvider}</strong></p>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={form.whatsappEnabled} onChange={(e) => setForm({ ...form, whatsappEnabled: e.target.checked })} />
              <span>Enable automated receipt & due reminders</span>
            </label>
            {can('settings.manage') && (
              <button type="button" onClick={() => handleSaveSettings()} className="px-4 py-2 rounded-lg bg-amber-700 text-white font-semibold cursor-pointer">
                Save Integration Settings
              </button>
            )}
          </div>

          <div className="p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Offline Queue & Reconciliation</h3>
              <button type="button" onClick={syncOfflineQueue} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-stone-900 text-white font-semibold cursor-pointer">
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Sync Now</span>
              </button>
            </div>
            {offlineQueue.length === 0 ? (
              <p className="text-stone-500">Offline queue is empty. All transactions are synchronized with SQLite.</p>
            ) : (
              <div className="space-y-2">
                {offlineQueue.map((q) => (
                  <div key={q.idempotencyKey} className="p-2.5 rounded border border-stone-200 dark:border-stone-700 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-mono font-semibold truncate">{q.method} {q.endpoint}</div>
                      <div className="text-[11px] text-stone-500">{q.status} {q.errorMessage ? `· ${q.errorMessage}` : ''}</div>
                    </div>
                    <div className="flex gap-1.5 shrink-0">
                      <button type="button" onClick={() => retryOfflineItem(q.idempotencyKey)} className="px-2 py-1 rounded bg-amber-700 text-white cursor-pointer">Retry</button>
                      <button type="button" onClick={() => discardOfflineItem(q.idempotencyKey)} className="px-2 py-1 rounded border border-stone-300 cursor-pointer">Discard</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'backup' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
          <div className="p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 space-y-3">
            <h3 className="text-sm font-semibold">Database Backup Export</h3>
            <p className="text-stone-500">Download a complete point-in-time snapshot of all shop ledgers, invoices, inventory, karigar accounts, and audit logs.</p>
            <button type="button" onClick={handleExportBackup} className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-amber-700 text-white font-semibold cursor-pointer">
              <Download className="w-4 h-4" />
              <span>Export Full JSON Backup</span>
            </button>
          </div>
          <div className="p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 space-y-3">
            <h3 className="text-sm font-semibold">Restore Dry-Run Verification</h3>
            <input type="file" accept=".json" onChange={handleDryRunFile} />
            {dryRunResult && (
              <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 font-mono space-y-1">
                <div>Archive Valid: {dryRunResult.valid ? 'YES' : 'NO'} · Exported: {dryRunResult.exportedAt}</div>
                <div>Tables Verified: {Object.keys(dryRunResult.counts).length}</div>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'audit' && (
        <div className="rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-stone-200 dark:border-stone-800 text-left text-stone-500">
                <th className="p-3">Time</th>
                <th className="p-3">Actor / Role</th>
                <th className="p-3">Action</th>
                <th className="p-3">Entity</th>
                <th className="p-3">Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
              {workspace.auditLogs.map((a) => (
                <tr key={a.id}>
                  <td className="p-3 font-mono text-stone-500">{new Date(a.createdAt).toLocaleString('en-IN')}</td>
                  <td className="p-3 font-medium">{a.actor} ({a.actorRole})</td>
                  <td className="p-3 font-mono">{a.action}</td>
                  <td className="p-3 font-mono">{a.entityType}:{a.entityId}</td>
                  <td className="p-3">{a.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ModalDialog open={userModal} title="Create Staff User" onClose={() => setUserModal(false)}>
        <form onSubmit={handleCreateUser} className="space-y-3 text-xs">
          <input required placeholder="Full Name" value={uName} onChange={(e) => setUName(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800" />
          <input required placeholder="Username" value={uUsername} onChange={(e) => setUUsername(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
          <input required type="password" placeholder="Initial Password" value={uPassword} onChange={(e) => setUPassword(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800" />
          <select value={uRole} onChange={(e) => setURole(e.target.value as UserRole)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800">
            {ALL_ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
          </select>
          <button type="submit" className="w-full py-2.5 rounded-lg bg-amber-700 text-white font-semibold cursor-pointer">Create Staff Account</button>
        </form>
      </ModalDialog>
    </div>
  );
};
