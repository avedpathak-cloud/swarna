import React, { useMemo, useState } from 'react';
import { ArrowLeft, MessageSquare, Plus, Send } from 'lucide-react';
import { useErp } from '../../context/ErpContext';
import { formatINR } from '../../lib/erpMath';
import type { Customer } from '../../lib/types';
import { downloadCsv, getStatusTone, ModalDialog, SegmentedTabs, StatusText } from '../ui/Primitives';

type DirectoryTab = 'directory' | 'segments';
type DetailTab = 'overview' | 'bills' | 'orders' | 'payments' | 'ledger' | 'messages';

export const CustomersView: React.FC = () => {
  const { workspace, activeBranchId, globalSearch, apiRequest, refreshWorkspace, notify } = useErp();

  const [dirTab, setDirTab] = useState<DirectoryTab>('directory');
  const [segmentFilter, setSegmentFilter] = useState('ALL');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<DetailTab>('overview');

  const [addOpen, setAddOpen] = useState(false);
  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [gstin, setGstin] = useState('');
  const [tagsInput, setTagsInput] = useState('Regular');
  const [whatsappOptIn, setWhatsappOptIn] = useState(true);

  const [msgModalOpen, setMsgModalOpen] = useState(false);
  const [broadcastOpen, setBroadcastOpen] = useState(false);
  const [msgBody, setMsgBody] = useState('Namaste {{name}}, Today 22K Gold Rate at Swarna Heritage is ₹73,150/10g.');

  const customers = useMemo(() => {
    if (!workspace) return [];
    const q = globalSearch.trim().toLowerCase();
    return workspace.customers.filter((c) => {
      if (q && !c.name.toLowerCase().includes(q) && !c.mobile.includes(q)) return false;
      if (segmentFilter !== 'ALL' && !c.tags.includes(segmentFilter)) return false;
      return true;
    });
  }, [workspace, globalSearch, segmentFilter]);

  const detailCustomer: Customer | null = useMemo(
    () => workspace?.customers.find((c) => c.id === selectedId) || null,
    [workspace, selectedId]
  );

  if (!workspace) return null;

  const duplicateMatch = mobile.trim().length >= 6 && workspace.customers.find((c) => c.mobile.includes(mobile.trim()));

  const handleCreateCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/v1/customers', {
        method: 'POST',
        body: JSON.stringify({
          branchId: activeBranchId === 'ALL' ? 'br-main' : activeBranchId,
          name,
          mobile,
          email,
          address,
          gstin,
          tags: tagsInput.split(',').map((t) => t.trim()).filter(Boolean),
          whatsappOptIn,
        }),
      });
      await refreshWorkspace();
      setAddOpen(false);
      setName('');
      setMobile('');
      notify('success', 'Customer added to directory.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Customer save failed');
    }
  };

  const handleSendMessage = async (targetIds: string[]) => {
    try {
      await apiRequest('/api/v1/marketing/send', {
        method: 'POST',
        body: JSON.stringify({
          customerIds: targetIds,
          templateName: 'Direct Counter Message',
          messageBody: msgBody,
          channel: 'WhatsApp',
        }),
      });
      await refreshWorkspace();
      setMsgModalOpen(false);
      setBroadcastOpen(false);
      notify('success', `WhatsApp message queued for ${targetIds.length} customer(s).`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Message send failed');
    }
  };

  if (detailCustomer) {
    const bills = workspace.invoices.filter((i) => i.customerId === detailCustomer.id);
    const orders = workspace.orders.filter((o) => o.customerId === detailCustomer.id);
    const advances = workspace.advances.filter((a) => a.customerId === detailCustomer.id);
    const ledger = workspace.ledgerEntries.filter((l) => l.customerId === detailCustomer.id);
    const msgs = workspace.messageLogs.filter((m) => m.customerId === detailCustomer.id);
    const outstanding = workspace.dues.filter((d) => d.customerId === detailCustomer.id).reduce((s, d) => s + d.remainingAmount, 0);

    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button type="button" onClick={() => setSelectedId(null)} className="inline-flex items-center gap-1.5 text-xs font-medium text-stone-600 cursor-pointer">
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Customers</span>
          </button>
          <button
            type="button"
            onClick={() => setMsgModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-emerald-700 text-white cursor-pointer"
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>Send WhatsApp</span>
          </button>
        </div>

        <div className="p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold">{detailCustomer.name}</h2>
              <p className="text-xs text-stone-500 font-mono">
                {detailCustomer.mobile} · {detailCustomer.email || 'No email'} · {detailCustomer.address}
              </p>
            </div>
            <div className="text-right font-mono tabular-nums">
              <div className="text-[11px] text-stone-500">Outstanding Dues</div>
              <div className="text-base font-bold text-red-700">{formatINR(outstanding)}</div>
            </div>
          </div>

          <SegmentedTabs
            active={detailTab}
            onChange={setDetailTab}
            tabs={[
              { id: 'overview', label: 'Overview' },
              { id: 'bills', label: 'Bills', count: bills.length },
              { id: 'orders', label: 'Orders', count: orders.length },
              { id: 'payments', label: 'Payments', count: advances.length },
              { id: 'ledger', label: 'Ledger', count: ledger.length },
              { id: 'messages', label: 'Messages', count: msgs.length },
            ]}
          />

          {detailTab === 'overview' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="p-3 rounded-lg bg-stone-50 dark:bg-stone-800/50">
                <div className="text-stone-500">Tax / KYC</div>
                <div className="font-mono mt-1">GSTIN: {detailCustomer.gstin || 'N/A'} · PAN: {detailCustomer.pan || 'N/A'}</div>
              </div>
              <div className="p-3 rounded-lg bg-stone-50 dark:bg-stone-800/50">
                <div className="text-stone-500">Celebrations</div>
                <div className="font-mono mt-1">B&apos;day: {detailCustomer.birthday || '-'} · Anniv: {detailCustomer.anniversary || '-'}</div>
              </div>
              <div className="p-3 rounded-lg bg-stone-50 dark:bg-stone-800/50">
                <div className="text-stone-500">WhatsApp Consent</div>
                <div className="mt-1 font-semibold">{detailCustomer.whatsappOptIn ? 'Opted In' : 'Opted Out'}</div>
              </div>
            </div>
          )}

          {detailTab === 'bills' && (
            <div className="space-y-2 text-xs">
              {bills.map((b) => (
                <div key={b.id} className="p-3 rounded-lg border border-stone-200 dark:border-stone-800 flex justify-between font-mono">
                  <span>{b.invoiceNumber} · {b.createdAt.slice(0, 10)} · {b.status}</span>
                  <strong>{formatINR(b.grandTotal)}</strong>
                </div>
              ))}
            </div>
          )}

          {detailTab === 'orders' && (
            <div className="space-y-2 text-xs">
              {orders.map((o) => (
                <div key={o.id} className="p-3 rounded-lg border border-stone-200 dark:border-stone-800 flex justify-between font-mono">
                  <span>{o.orderNumber} · {o.status} · Promised {o.promisedDate}</span>
                  <strong>{formatINR(o.estimatedTotal)}</strong>
                </div>
              ))}
            </div>
          )}

          {detailTab === 'payments' && (
            <div className="space-y-2 text-xs">
              {advances.map((a) => (
                <div key={a.id} className="p-3 rounded-lg border border-stone-200 dark:border-stone-800 flex justify-between font-mono">
                  <span>{a.receiptNumber} · {a.status}</span>
                  <strong>{formatINR(a.amount)}</strong>
                </div>
              ))}
            </div>
          )}

          {detailTab === 'ledger' && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-stone-200 dark:border-stone-800 text-left text-stone-500">
                    <th className="py-2">Date</th>
                    <th className="py-2">Reference</th>
                    <th className="py-2">Description</th>
                    <th className="py-2">Type</th>
                    <th className="py-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                  {ledger.map((l) => (
                    <tr key={l.id}>
                      <td className="py-2 font-mono">{l.createdAt.slice(0, 10)}</td>
                      <td className="py-2 font-mono">{l.referenceNumber}</td>
                      <td className="py-2">{l.description}</td>
                      <td className="py-2"><StatusText status={l.entryType} tone={l.entryType === 'Credit' ? 'success' : 'warning'} /></td>
                      <td className="py-2 text-right font-mono tabular-nums font-semibold">{formatINR(l.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {detailTab === 'messages' && (
            <div className="space-y-2 text-xs">
              {msgs.map((m) => (
                <div key={m.id} className="p-3 rounded-lg border border-stone-200 dark:border-stone-800">
                  <div className="flex justify-between font-semibold">
                    <span>{m.templateName}</span>
                    <StatusText status={m.status} tone={getStatusTone(m.status)} />
                  </div>
                  <p className="mt-1 text-stone-600 dark:text-stone-400">{m.messageBody}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        <ModalDialog open={msgModalOpen} title={`Send WhatsApp to ${detailCustomer.name}`} onClose={() => setMsgModalOpen(false)}>
          <div className="space-y-3 text-xs">
            <textarea rows={3} value={msgBody} onChange={(e) => setMsgBody(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800" />
            <button type="button" onClick={() => handleSendMessage([detailCustomer.id])} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-700 text-white font-semibold cursor-pointer">
              <Send className="w-3.5 h-3.5" />
              <span>Send Message</span>
            </button>
          </div>
        </ModalDialog>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedTabs
          active={dirTab}
          onChange={setDirTab}
          tabs={[
            { id: 'directory', label: 'Directory', count: workspace.customers.length },
            { id: 'segments', label: 'Segments' },
          ]}
        />
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => downloadCsv('customers.csv', ['Name', 'Mobile', 'Email', 'Tags'], customers.map((c) => [c.name, c.mobile, c.email, c.tags.join(';')]))}
            className="px-3 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 cursor-pointer"
          >
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => setBroadcastOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-emerald-600 text-emerald-700 dark:text-emerald-400 cursor-pointer"
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>Broadcast</span>
          </button>
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-amber-700 text-white hover:bg-amber-800 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Add Customer</span>
          </button>
        </div>
      </div>

      {dirTab === 'segments' && (
        <div className="flex flex-wrap items-center gap-2">
          {['ALL', 'Bridal', 'VIP', 'Regular', 'Wholesale'].map((seg) => (
            <button
              key={seg}
              type="button"
              onClick={() => setSegmentFilter(seg)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                segmentFilter === seg ? 'bg-amber-700 text-white border-amber-700' : 'border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900'
              }`}
            >
              {seg === 'ALL' ? 'All Segments' : seg}
            </button>
          ))}
        </div>
      )}

      <div className="rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-stone-200 dark:border-stone-800 text-left text-stone-500">
              <th className="p-3">Customer Name</th>
              <th className="p-3">Mobile</th>
              <th className="p-3">Segments</th>
              <th className="p-3">WhatsApp Opt-In</th>
              <th className="p-3 text-right">Due Balance</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
            {customers.map((c) => {
              const dueBal = workspace.dues.filter((d) => d.customerId === c.id).reduce((s, d) => s + d.remainingAmount, 0);
              return (
                <tr key={c.id} onClick={() => setSelectedId(c.id)} className="hover:bg-stone-50 dark:hover:bg-stone-800/50 cursor-pointer">
                  <td className="p-3 font-semibold text-amber-800 dark:text-amber-400">{c.name}</td>
                  <td className="p-3 font-mono">{c.mobile}</td>
                  <td className="p-3 text-stone-500">{c.tags.join(' · ') || 'Regular'}</td>
                  <td className="p-3"><StatusText status={c.whatsappOptIn ? 'Opted In' : 'Opted Out'} tone={c.whatsappOptIn ? 'success' : 'danger'} /></td>
                  <td className="p-3 text-right font-mono tabular-nums font-semibold">{formatINR(dueBal)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <ModalDialog open={addOpen} title="Add New Customer" onClose={() => setAddOpen(false)}>
        <form onSubmit={handleCreateCustomer} className="space-y-3 text-xs">
          {duplicateMatch && (
            <div className="p-2.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
              Duplicate warning: Mobile matches existing customer <strong>{duplicateMatch.name}</strong>.
            </div>
          )}
          <input required placeholder="Full Name" value={name} onChange={(e) => setName(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800" />
          <input required placeholder="Mobile Number" value={mobile} onChange={(e) => setMobile(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
          <input placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800" />
          <input placeholder="Address" value={address} onChange={(e) => setAddress(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800" />
          <div className="grid grid-cols-2 gap-2">
            <input placeholder="GSTIN (Optional)" value={gstin} onChange={(e) => setGstin(e.target.value)} className="px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
            <input placeholder="Tags (comma-separated)" value={tagsInput} onChange={(e) => setTagsInput(e.target.value)} className="px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800" />
          </div>
          <label className="inline-flex items-center gap-2">
            <input type="checkbox" checked={whatsappOptIn} onChange={(e) => setWhatsappOptIn(e.target.checked)} />
            <span>WhatsApp updates opt-in consent</span>
          </label>
          <button type="submit" className="w-full py-2.5 rounded-lg bg-amber-700 text-white font-semibold cursor-pointer">Save Customer</button>
        </form>
      </ModalDialog>

      <ModalDialog open={broadcastOpen} title={`Broadcast to ${customers.length} Filtered Customers`} onClose={() => setBroadcastOpen(false)}>
        <div className="space-y-3 text-xs">
          <p className="text-stone-500">Opted-out customers are automatically skipped per compliance policy.</p>
          <textarea rows={3} value={msgBody} onChange={(e) => setMsgBody(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800" />
          <button type="button" onClick={() => handleSendMessage(customers.map((c) => c.id))} className="w-full py-2.5 rounded-lg bg-emerald-700 text-white font-semibold cursor-pointer">
            Launch WhatsApp Broadcast
          </button>
        </div>
      </ModalDialog>
    </div>
  );
};
