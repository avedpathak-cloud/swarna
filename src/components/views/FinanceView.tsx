import React, { useEffect, useMemo, useState } from 'react';
import { Plus, RotateCcw } from 'lucide-react';
import { useErp } from '../../context/ErpContext';
import { calculateAgeingBucket, formatINR } from '../../lib/erpMath';
import type { AdvanceReceipt, DueRecord, PaymentMode, PaymentSplit } from '../../lib/types';
import { downloadCsv, getStatusTone, ModalDialog, SegmentedTabs, StatusText } from '../ui/Primitives';

export type FinanceTab = 'advances' | 'dues' | 'credit_notes' | 'cashbook' | 'reconciliation';
type DueSubTab = 'All' | 'Overdue' | 'Part-paid' | 'Cleared';

export const FinanceView: React.FC<{ initialTab?: FinanceTab }> = ({ initialTab = 'advances' }) => {
  const { workspace, activeBranchId, apiRequest, refreshWorkspace, notify, can } = useErp();

  const [tab, setTab] = useState<FinanceTab>(initialTab);
  const [dueSubTab, setDueSubTab] = useState<DueSubTab>('All');

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  // Modals
  const [advModalOpen, setAdvModalOpen] = useState(false);
  const [advCustomerId, setAdvCustomerId] = useState(workspace?.customers[0]?.id || '');
  const [advOrderId, setAdvOrderId] = useState('');
  const [advSplits, setAdvSplits] = useState<PaymentSplit[]>([{ mode: 'UPI', amount: 10000 }]);
  const [advNotes, setAdvNotes] = useState('');

  const [refundAdv, setRefundAdv] = useState<AdvanceReceipt | null>(null);
  const [refundReason, setRefundReason] = useState('');

  const [collectDue, setCollectDue] = useState<DueRecord | null>(null);
  const [collectAmount, setCollectAmount] = useState(0);
  const [collectMode, setCollectMode] = useState<PaymentMode>('UPI');

  const [cnModalOpen, setCnModalOpen] = useState(false);
  const [cnCustomerId, setCnCustomerId] = useState(workspace?.customers[0]?.id || '');
  const [cnAmount, setCnAmount] = useState(5000);
  const [cnReason, setCnReason] = useState('');

  // Day closing cash denominations
  const [denoms, setDenoms] = useState<Record<number, number>>({
    2000: 0,
    500: 40,
    200: 25,
    100: 30,
    50: 20,
    20: 10,
    10: 10,
  });

  const matchBranch = (bId: string) => activeBranchId === 'ALL' || bId === activeBranchId;

  const duesFiltered = useMemo(() => {
    if (!workspace) return [];
    return workspace.dues
      .filter((d) => matchBranch(d.branchId))
      .filter((d) => {
        if (dueSubTab === 'All') return true;
        if (dueSubTab === 'Cleared') return d.remainingAmount <= 0 || d.status === 'Cleared';
        if (dueSubTab === 'Part-paid') return d.paidAmount > 0 && d.remainingAmount > 0;
        if (dueSubTab === 'Overdue') {
          const age = calculateAgeingBucket(d.dueDate, d.remainingAmount);
          return d.remainingAmount > 0 && age.daysOverdue > 0;
        }
        return true;
      });
  }, [workspace, activeBranchId, dueSubTab]);

  if (!workspace) return null;

  const advances = workspace.advances.filter((a) => matchBranch(a.branchId));
  const creditNotes = workspace.creditNotes.filter((c) => matchBranch(c.branchId));
  const cashbook = workspace.cashbookEntries.filter((c) => matchBranch(c.branchId));

  const tenderSummary = (['Cash', 'UPI', 'Card', 'Bank Transfer', 'Cheque'] as PaymentMode[]).map((mode) => {
    const inflow = cashbook.filter((c) => c.mode === mode && c.direction === 'Inflow').reduce((s, c) => s + c.amount, 0);
    const outflow = cashbook.filter((c) => c.mode === mode && c.direction === 'Outflow').reduce((s, c) => s + c.amount, 0);
    return { mode, inflow, outflow, net: inflow - outflow };
  });

  const expectedCash = tenderSummary.find((t) => t.mode === 'Cash')?.net || 0;
  const countedCash = Object.entries(denoms).reduce((s, [val, cnt]) => s + Number(val) * (Number(cnt) || 0), 0);

  const handleCreateAdvance = async (e: React.FormEvent) => {
    e.preventDefault();
    const cust = workspace.customers.find((c) => c.id === advCustomerId);
    const ord = workspace.orders.find((o) => o.id === advOrderId);
    try {
      await apiRequest('/api/v1/advances', {
        method: 'POST',
        body: JSON.stringify({
          branchId: activeBranchId === 'ALL' ? 'br-main' : activeBranchId,
          customerId: cust?.id,
          customerName: cust?.name,
          orderId: ord?.id || null,
          orderNumber: ord?.orderNumber || null,
          splits: advSplits.filter((s) => s.amount > 0),
          notes: advNotes,
        }),
      });
      await refreshWorkspace();
      setAdvModalOpen(false);
      notify('success', 'Advance receipt recorded.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Advance failed');
    }
  };

  const handleRefundAdvance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundAdv) return;
    try {
      await apiRequest(`/api/v1/advances/${refundAdv.id}/refund`, {
        method: 'POST',
        body: JSON.stringify({ reason: refundReason }),
      });
      await refreshWorkspace();
      setRefundAdv(null);
      setRefundReason('');
      notify('success', `Advance ${refundAdv.receiptNumber} refunded.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Refund failed');
    }
  };

  const handleCollectDue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!collectDue) return;
    try {
      await apiRequest(`/api/v1/dues/${collectDue.id}/collect`, {
        method: 'POST',
        body: JSON.stringify({ amount: collectAmount, mode: collectMode }),
      });
      await refreshWorkspace();
      setCollectDue(null);
      notify('success', 'Due payment collected.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Collection failed');
    }
  };

  const handleMarkDueClearedOrDelink = async (d: DueRecord, action: 'clear' | 'delink') => {
    try {
      await apiRequest(`/api/v1/dues/${d.id}`, {
        method: 'PATCH',
        body: JSON.stringify(action === 'clear' ? { markCleared: true } : { delink: true }),
      });
      await refreshWorkspace();
      notify('success', action === 'clear' ? 'Due marked cleared.' : 'Bill delinked from due record.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Action failed');
    }
  };

  const handleCreateCreditNote = async (e: React.FormEvent) => {
    e.preventDefault();
    const cust = workspace.customers.find((c) => c.id === cnCustomerId);
    try {
      await apiRequest('/api/v1/credit-notes', {
        method: 'POST',
        body: JSON.stringify({
          branchId: activeBranchId === 'ALL' ? 'br-main' : activeBranchId,
          customerId: cust?.id,
          customerName: cust?.name,
          amount: cnAmount,
          reason: cnReason || 'Customer Credit Note',
        }),
      });
      await refreshWorkspace();
      setCnModalOpen(false);
      notify('success', 'Credit note issued.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Credit note failed');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedTabs
          active={tab}
          onChange={setTab}
          tabs={[
            { id: 'advances', label: 'Advances', count: advances.length },
            { id: 'dues', label: 'Due Records', count: workspace.dues.filter((d) => d.remainingAmount > 0).length },
            { id: 'credit_notes', label: 'Credit Notes', count: creditNotes.length },
            { id: 'cashbook', label: 'Cash Book', count: cashbook.length },
            { id: 'reconciliation', label: 'Reconciliation' },
          ]}
        />
        <div className="flex items-center gap-2">
          {tab === 'advances' && (
            <button type="button" onClick={() => setAdvModalOpen(true)} className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-amber-700 text-white cursor-pointer">
              <Plus className="w-3.5 h-3.5" />
              <span>New Advance</span>
            </button>
          )}
          {tab === 'credit_notes' && (
            <button type="button" onClick={() => setCnModalOpen(true)} className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-amber-700 text-white cursor-pointer">
              <Plus className="w-3.5 h-3.5" />
              <span>Issue Credit Note</span>
            </button>
          )}
          {tab === 'cashbook' && (
            <button
              type="button"
              onClick={() =>
                downloadCsv(
                  'cashbook.csv',
                  ['Date', 'Direction', 'Mode', 'Category', 'Ref', 'Amount'],
                  cashbook.map((c) => [c.createdAt, c.direction, c.mode, c.category, c.referenceNumber, c.amount])
                )
              }
              className="px-3 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 cursor-pointer"
            >
              Export CSV
            </button>
          )}
        </div>
      </div>

      {tab === 'advances' && (
        <div className="rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-stone-200 dark:border-stone-800 text-left text-stone-500">
                <th className="p-3">Receipt #</th>
                <th className="p-3">Customer</th>
                <th className="p-3">Order</th>
                <th className="p-3">Tenders</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Amount</th>
                <th className="p-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
              {advances.map((a) => (
                <tr key={a.id}>
                  <td className="p-3 font-mono font-semibold text-amber-800 dark:text-amber-400">{a.receiptNumber}</td>
                  <td className="p-3 font-medium">{a.customerName}</td>
                  <td className="p-3 font-mono">{a.orderNumber || '-'}</td>
                  <td className="p-3 text-stone-500">{a.splits.map((s) => `${s.mode}: ${formatINR(s.amount)}`).join(', ')}</td>
                  <td className="p-3"><StatusText status={a.status} tone={getStatusTone(a.status)} /></td>
                  <td className="p-3 text-right font-mono tabular-nums font-semibold">{formatINR(a.amount)}</td>
                  <td className="p-3 text-right">
                    {can('finance.refund') && a.status === 'Active' && (
                      <button
                        type="button"
                        onClick={() => setRefundAdv(a)}
                        className="inline-flex items-center gap-1 text-red-600 hover:underline cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Refund</span>
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'dues' && (
        <div className="space-y-3">
          <div className="flex items-center gap-1 p-1 bg-stone-100 dark:bg-stone-800 rounded-lg w-fit">
            {(['All', 'Overdue', 'Part-paid', 'Cleared'] as DueSubTab[]).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setDueSubTab(st)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                  dueSubTab === st ? 'bg-white dark:bg-stone-900 shadow-xs text-stone-900 dark:text-stone-100' : 'text-stone-600 dark:text-stone-400'
                }`}
              >
                {st}
              </button>
            ))}
          </div>

          <div className="rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-stone-200 dark:border-stone-800 text-left text-stone-500">
                  <th className="p-3">Customer</th>
                  <th className="p-3">Linked Bill</th>
                  <th className="p-3">Due Date / Ageing</th>
                  <th className="p-3 text-right">Due</th>
                  <th className="p-3 text-right">Paid</th>
                  <th className="p-3 text-right">Remaining</th>
                  <th className="p-3">Status</th>
                  <th className="p-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                {duesFiltered.map((d) => {
                  const age = calculateAgeingBucket(d.dueDate, d.remainingAmount);
                  return (
                    <tr key={d.id}>
                      <td className="p-3">
                        <div className="font-medium">{d.customerName}</div>
                        <div className="text-[11px] font-mono text-stone-500">{d.customerMobile}</div>
                      </td>
                      <td className="p-3 font-mono">{d.invoiceNumber || 'Delinked'}</td>
                      <td className="p-3 font-mono">{d.dueDate} · {age.bucket}</td>
                      <td className="p-3 text-right font-mono tabular-nums">{formatINR(d.dueAmount)}</td>
                      <td className="p-3 text-right font-mono tabular-nums text-emerald-700">{formatINR(d.paidAmount)}</td>
                      <td className="p-3 text-right font-mono tabular-nums font-bold text-red-700">{formatINR(d.remainingAmount)}</td>
                      <td className="p-3"><StatusText status={d.status} tone={getStatusTone(d.status)} /></td>
                      <td className="p-3 text-right space-x-2 whitespace-nowrap">
                        {d.remainingAmount > 0 && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setCollectDue(d);
                                setCollectAmount(d.remainingAmount);
                              }}
                              className="px-2.5 py-1 rounded bg-amber-700 text-white font-semibold cursor-pointer"
                            >
                              Collect
                            </button>
                            <button
                              type="button"
                              onClick={() => handleMarkDueClearedOrDelink(d, 'clear')}
                              className="px-2 py-1 rounded border border-stone-300 dark:border-stone-700 cursor-pointer"
                            >
                              Clear
                            </button>
                          </>
                        )}
                        {d.invoiceId && (
                          <button
                            type="button"
                            onClick={() => handleMarkDueClearedOrDelink(d, 'delink')}
                            className="px-2 py-1 rounded border border-stone-300 dark:border-stone-700 cursor-pointer"
                          >
                            Delink
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'credit_notes' && (
        <div className="rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-stone-200 dark:border-stone-800 text-left text-stone-500">
                <th className="p-3">Credit Note #</th>
                <th className="p-3">Customer</th>
                <th className="p-3">Source / Reason</th>
                <th className="p-3">Expiry</th>
                <th className="p-3 text-right">Original</th>
                <th className="p-3 text-right">Remaining</th>
                <th className="p-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
              {creditNotes.map((c) => (
                <tr key={c.id}>
                  <td className="p-3 font-mono font-semibold text-amber-800 dark:text-amber-400">{c.creditNoteNumber}</td>
                  <td className="p-3 font-medium">{c.customerName}</td>
                  <td className="p-3">{c.sourceInvoiceNumber ? `${c.sourceInvoiceNumber} · ` : ''}{c.reason}</td>
                  <td className="p-3 font-mono">{c.expiryDate}</td>
                  <td className="p-3 text-right font-mono tabular-nums">{formatINR(c.originalAmount)}</td>
                  <td className="p-3 text-right font-mono tabular-nums font-bold">{formatINR(c.remainingAmount)}</td>
                  <td className="p-3"><StatusText status={c.status} tone={getStatusTone(c.status)} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'cashbook' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            {tenderSummary.map((t) => (
              <div key={t.mode} className="p-3.5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 text-xs font-mono tabular-nums">
                <div className="font-sans text-stone-500">{t.mode} Net</div>
                <div className="text-sm font-bold mt-1">{formatINR(t.net)}</div>
                <div className="text-[10px] text-stone-400 mt-0.5">In: {formatINR(t.inflow)} · Out: {formatINR(t.outflow)}</div>
              </div>
            ))}
          </div>

          <div className="rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-stone-200 dark:border-stone-800 text-left text-stone-500">
                  <th className="p-3">Date</th>
                  <th className="p-3">Direction</th>
                  <th className="p-3">Mode</th>
                  <th className="p-3">Category / Ref</th>
                  <th className="p-3">Description</th>
                  <th className="p-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                {cashbook.map((c) => (
                  <tr key={c.id}>
                    <td className="p-3 font-mono text-stone-500">{new Date(c.createdAt).toLocaleDateString('en-IN')}</td>
                    <td className="p-3"><StatusText status={c.direction} tone={c.direction === 'Inflow' ? 'success' : 'danger'} /></td>
                    <td className="p-3">{c.mode}</td>
                    <td className="p-3 font-mono">{c.category} · {c.referenceNumber}</td>
                    <td className="p-3">{c.description}</td>
                    <td className="p-3 text-right font-mono tabular-nums font-semibold">{formatINR(c.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'reconciliation' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
          <div className="p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 space-y-3">
            <h3 className="text-sm font-semibold">Day Closing Cash Denomination Counter</h3>
            <div className="space-y-2 font-mono tabular-nums">
              {[2000, 500, 200, 100, 50, 20, 10].map((val) => (
                <div key={val} className="grid grid-cols-3 items-center gap-2">
                  <span>₹{val} notes</span>
                  <input
                    type="number"
                    min={0}
                    value={denoms[val] || 0}
                    onChange={(e) => setDenoms((p) => ({ ...p, [val]: Number(e.target.value) }))}
                    className="px-2.5 py-1.5 rounded border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 text-right"
                  />
                  <span className="text-right font-semibold">{formatINR(val * (denoms[val] || 0))}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 space-y-3 font-mono tabular-nums h-fit">
            <h3 className="font-sans text-sm font-semibold">Drawer & Bank Settlement Summary</h3>
            <div className="flex justify-between py-2 border-b border-stone-100 dark:border-stone-800">
              <span className="font-sans">Expected Cashbook Cash</span>
              <strong>{formatINR(expectedCash)}</strong>
            </div>
            <div className="flex justify-between py-2 border-b border-stone-100 dark:border-stone-800">
              <span className="font-sans">Physical Drawer Count</span>
              <strong>{formatINR(countedCash)}</strong>
            </div>
            <div className="flex justify-between py-2 text-sm font-bold">
              <span className="font-sans">Cash Variance</span>
              <span className={countedCash === expectedCash ? 'text-emerald-700' : 'text-amber-700'}>
                {formatINR(countedCash - expectedCash)}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* New Advance Modal */}
      <ModalDialog open={advModalOpen} title="Record Customer Advance" onClose={() => setAdvModalOpen(false)}>
        <form onSubmit={handleCreateAdvance} className="space-y-3 text-xs">
          <label className="block space-y-1">
            <span className="text-stone-500">Customer</span>
            <select value={advCustomerId} onChange={(e) => setAdvCustomerId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800">
              {workspace.customers.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.mobile})</option>)}
            </select>
          </label>
          <label className="block space-y-1">
            <span className="text-stone-500">Link Custom Order (Optional)</span>
            <select value={advOrderId} onChange={(e) => setAdvOrderId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800">
              <option value="">-- General Account Advance --</option>
              {workspace.orders.map((o) => <option key={o.id} value={o.id}>{o.orderNumber} · {o.customerName}</option>)}
            </select>
          </label>
          {advSplits.map((sp, i) => (
            <div key={i} className="grid grid-cols-2 gap-2">
              <select value={sp.mode} onChange={(e) => setAdvSplits((prev) => prev.map((x, idx) => (idx === i ? { ...x, mode: e.target.value as PaymentMode } : x)))} className="px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800">
                <option value="UPI">UPI</option>
                <option value="Cash">Cash</option>
                <option value="Card">Card</option>
                <option value="Bank Transfer">Bank Transfer</option>
                <option value="Cheque">Cheque</option>
              </select>
              <input type="number" value={sp.amount} onChange={(e) => setAdvSplits((prev) => prev.map((x, idx) => (idx === i ? { ...x, amount: Number(e.target.value) } : x)))} className="px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
            </div>
          ))}
          <button type="button" onClick={() => setAdvSplits((p) => [...p, { mode: 'Cash', amount: 0 }])} className="text-amber-700 font-medium cursor-pointer">+ Add Split Mode</button>
          <input placeholder="Notes..." value={advNotes} onChange={(e) => setAdvNotes(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800" />
          <button type="submit" className="w-full py-2.5 rounded-lg bg-amber-700 text-white font-semibold cursor-pointer">Save Advance Receipt</button>
        </form>
      </ModalDialog>

      {/* Refund Advance Modal */}
      <ModalDialog open={!!refundAdv} title={`Refund Advance ${refundAdv?.receiptNumber || ''}`} onClose={() => setRefundAdv(null)}>
        <form onSubmit={handleRefundAdvance} className="space-y-3 text-xs">
          <p>Refunding {formatINR(refundAdv?.amount || 0)} to {refundAdv?.customerName}.</p>
          <textarea required rows={2} placeholder="Mandatory refund reason..." value={refundReason} onChange={(e) => setRefundReason(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800" />
          <button type="submit" className="px-4 py-2 rounded-lg bg-red-700 text-white font-semibold cursor-pointer">Confirm Refund</button>
        </form>
      </ModalDialog>

      {/* Collect Due Modal */}
      <ModalDialog open={!!collectDue} title={`Collect Due: ${collectDue?.customerName || ''}`} onClose={() => setCollectDue(null)}>
        <form onSubmit={handleCollectDue} className="space-y-3 text-xs">
          <div className="font-mono">Remaining Due: <strong>{formatINR(collectDue?.remainingAmount || 0)}</strong></div>
          <select value={collectMode} onChange={(e) => setCollectMode(e.target.value as PaymentMode)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800">
            <option value="UPI">UPI</option>
            <option value="Cash">Cash</option>
            <option value="Card">Card</option>
            <option value="Bank Transfer">Bank Transfer</option>
            <option value="Cheque">Cheque</option>
          </select>
          <input type="number" step="0.01" max={collectDue?.remainingAmount} value={collectAmount} onChange={(e) => setCollectAmount(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
          <button type="submit" className="w-full py-2.5 rounded-lg bg-amber-700 text-white font-semibold cursor-pointer">Post Collection</button>
        </form>
      </ModalDialog>

      {/* Issue Credit Note Modal */}
      <ModalDialog open={cnModalOpen} title="Issue Customer Credit Note" onClose={() => setCnModalOpen(false)}>
        <form onSubmit={handleCreateCreditNote} className="space-y-3 text-xs">
          <select value={cnCustomerId} onChange={(e) => setCnCustomerId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800">
            {workspace.customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <input type="number" required value={cnAmount} onChange={(e) => setCnAmount(Number(e.target.value))} placeholder="Amount ₹" className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
          <input required value={cnReason} onChange={(e) => setCnReason(e.target.value)} placeholder="Reason / Source Reference" className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800" />
          <button type="submit" className="w-full py-2.5 rounded-lg bg-amber-700 text-white font-semibold cursor-pointer">Issue Credit Note</button>
        </form>
      </ModalDialog>
    </div>
  );
};
