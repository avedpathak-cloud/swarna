import React, { useMemo, useState } from 'react';
import { ArrowLeft, Ban, FilePlus2, Printer } from 'lucide-react';
import { useErp } from '../../context/ErpContext';
import { formatINR, formatWeight } from '../../lib/erpMath';
import type { Invoice } from '../../lib/types';
import { PrintPreviewModal } from '../PrintPreviewModal';
import { EmptyState, getStatusTone, ModalDialog, SegmentedTabs, StatusText } from '../ui/Primitives';

type DetailTab = 'summary' | 'items' | 'payments' | 'tax' | 'audit';

export const BillsListView: React.FC = () => {
  const { workspace, activeBranchId, selectedDetailId, navigate, globalSearch, can, apiRequest, refreshWorkspace, notify } = useErp();

  const [docFilter, setDocFilter] = useState<'ALL' | 'Tax Invoice' | 'Estimate'>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [activeId, setActiveId] = useState<string | null>(selectedDetailId);
  const [detailTab, setDetailTab] = useState<DetailTab>('summary');
  const [printOpen, setPrintOpen] = useState(false);
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');

  const filtered = useMemo(() => {
    if (!workspace) return [];
    const q = globalSearch.trim().toLowerCase();
    return workspace.invoices.filter((inv) => {
      if (activeBranchId !== 'ALL' && inv.branchId !== activeBranchId) return false;
      if (docFilter !== 'ALL' && inv.documentType !== docFilter) return false;
      if (statusFilter !== 'ALL' && inv.status !== statusFilter) return false;
      if (q && !inv.invoiceNumber.toLowerCase().includes(q) && !inv.customerName.toLowerCase().includes(q) && !inv.customerMobile.includes(q)) {
        return false;
      }
      return true;
    });
  }, [workspace, activeBranchId, docFilter, statusFilter, globalSearch]);

  const detailInvoice: Invoice | null = useMemo(
    () => workspace?.invoices.find((i) => i.id === activeId) || null,
    [workspace, activeId]
  );

  if (!workspace) return null;

  const handleCancelInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailInvoice) return;
    try {
      await apiRequest(`/api/v1/invoices/${detailInvoice.id}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: cancelReason }),
      });
      await refreshWorkspace();
      setCancelModalOpen(false);
      setCancelReason('');
      notify('success', `Invoice ${detailInvoice.invoiceNumber} voided; stock & ledger reversed.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Cancellation failed');
    }
  };

  const handleIssueCreditNote = async () => {
    if (!detailInvoice || !detailInvoice.customerId) return;
    try {
      await apiRequest('/api/v1/credit-notes', {
        method: 'POST',
        body: JSON.stringify({
          branchId: detailInvoice.branchId,
          customerId: detailInvoice.customerId,
          customerName: detailInvoice.customerName,
          sourceInvoiceId: detailInvoice.id,
          sourceInvoiceNumber: detailInvoice.invoiceNumber,
          amount: detailInvoice.grandTotal,
          reason: `Credit note against ${detailInvoice.invoiceNumber}`,
        }),
      });
      await refreshWorkspace();
      notify('success', `Credit note issued against ${detailInvoice.invoiceNumber}.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Credit note failed');
    }
  };

  if (detailInvoice) {
    const relatedAudits = workspace.auditLogs.filter((a) => a.entityId === detailInvoice.id);
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setActiveId(null)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-stone-600 dark:text-stone-300 hover:text-stone-900 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Bills List</span>
          </button>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setPrintOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-stone-900 text-white cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print / PDF</span>
            </button>
            {can('finance.refund') && detailInvoice.customerId && detailInvoice.status !== 'Cancelled' && (
              <button
                type="button"
                onClick={handleIssueCreditNote}
                className="px-3.5 py-2 text-xs font-medium rounded-lg border border-stone-300 dark:border-stone-700 cursor-pointer"
              >
                Issue Credit Note
              </button>
            )}
            {can('billing.cancel') && detailInvoice.status !== 'Cancelled' && (
              <button
                type="button"
                onClick={() => setCancelModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-red-300 text-red-700 hover:bg-red-50 cursor-pointer"
              >
                <Ban className="w-3.5 h-3.5" />
                <span>Void / Cancel</span>
              </button>
            )}
          </div>
        </div>

        <div className="p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="text-lg font-bold font-mono">{detailInvoice.invoiceNumber}</div>
              <div className="text-xs text-stone-500">
                {detailInvoice.documentType} · {detailInvoice.customerName} ({detailInvoice.customerMobile || 'Walk-in'}) · {new Date(detailInvoice.createdAt).toLocaleString('en-IN')}
              </div>
            </div>
            <StatusText status={detailInvoice.status} tone={getStatusTone(detailInvoice.status)} />
          </div>

          <SegmentedTabs
            active={detailTab}
            onChange={setDetailTab}
            tabs={[
              { id: 'summary', label: 'Summary' },
              { id: 'items', label: 'Items', count: detailInvoice.lines.length },
              { id: 'payments', label: 'Payments', count: detailInvoice.paymentSplits.length },
              { id: 'tax', label: 'Tax' },
              { id: 'audit', label: 'Audit Trail', count: relatedAudits.length },
            ]}
          />

          {detailTab === 'summary' && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono tabular-nums">
              <div className="p-3 rounded-lg bg-stone-50 dark:bg-stone-800/50">
                <div className="font-sans text-stone-500">Grand Total</div>
                <div className="font-bold text-base mt-1">{formatINR(detailInvoice.grandTotal)}</div>
              </div>
              <div className="p-3 rounded-lg bg-stone-50 dark:bg-stone-800/50">
                <div className="font-sans text-stone-500">Paid Amount</div>
                <div className="font-bold text-base text-emerald-700 mt-1">{formatINR(detailInvoice.paidAmount)}</div>
              </div>
              <div className="p-3 rounded-lg bg-stone-50 dark:bg-stone-800/50">
                <div className="font-sans text-stone-500">Balance Due</div>
                <div className="font-bold text-base text-red-700 mt-1">{formatINR(detailInvoice.balanceDue)}</div>
              </div>
              <div className="p-3 rounded-lg bg-stone-50 dark:bg-stone-800/50">
                <div className="font-sans text-stone-500">Price Lock</div>
                <div className="font-semibold mt-1">{new Date(detailInvoice.priceLockTimestamp).toLocaleTimeString('en-IN')}</div>
              </div>
            </div>
          )}

          {detailTab === 'items' && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-stone-200 dark:border-stone-800 text-left text-stone-500">
                    <th className="py-2 pr-3">Item / HUID</th>
                    <th className="py-2 pr-3 text-right">Gross</th>
                    <th className="py-2 pr-3 text-right">Net</th>
                    <th className="py-2 pr-3 text-right">Rate/g</th>
                    <th className="py-2 pr-3 text-right">Making</th>
                    <th className="py-2 text-right">Taxable</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                  {detailInvoice.lines.map((l) => (
                    <tr key={l.id}>
                      <td className="py-2 pr-3 font-medium">{l.description} <span className="font-mono text-stone-500">{l.huid}</span></td>
                      <td className="py-2 pr-3 text-right font-mono tabular-nums">{formatWeight(l.grossWeight)}</td>
                      <td className="py-2 pr-3 text-right font-mono tabular-nums">{formatWeight(l.netWeight)}</td>
                      <td className="py-2 pr-3 text-right font-mono tabular-nums">{formatINR(l.ratePerGram)}</td>
                      <td className="py-2 pr-3 text-right font-mono tabular-nums">{formatINR(l.makingChargeAmount)}</td>
                      <td className="py-2 text-right font-mono tabular-nums font-semibold">{formatINR(l.taxableValue)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {detailTab === 'payments' && (
            <div className="space-y-2 text-xs">
              {detailInvoice.paymentSplits.map((p, idx) => (
                <div key={idx} className="flex justify-between p-3 rounded-lg border border-stone-200 dark:border-stone-800 font-mono">
                  <span>{p.mode} {p.reference ? `(${p.reference})` : ''}</span>
                  <span className="font-semibold">{formatINR(p.amount)}</span>
                </div>
              ))}
              {detailInvoice.oldMetalVoucherNumber && (
                <div className="flex justify-between p-3 rounded-lg bg-amber-50/50 dark:bg-amber-950/30 font-mono">
                  <span>Old Metal Voucher {detailInvoice.oldMetalVoucherNumber}</span>
                  <span>-{formatINR(detailInvoice.oldMetalVoucherDeduction)}</span>
                </div>
              )}
              {detailInvoice.advanceDeduction > 0 && (
                <div className="flex justify-between p-3 rounded-lg bg-stone-50 dark:bg-stone-800/40 font-mono">
                  <span>Advance Applied</span>
                  <span>-{formatINR(detailInvoice.advanceDeduction)}</span>
                </div>
              )}
            </div>
          )}

          {detailTab === 'tax' && (
            <div className="space-y-2 text-xs font-mono tabular-nums max-w-md">
              <div className="flex justify-between"><span>Tax Mode</span><span>{detailInvoice.taxMode}</span></div>
              <div className="flex justify-between"><span>Taxable Amount</span><span>{formatINR(detailInvoice.taxableAmount)}</span></div>
              <div className="flex justify-between"><span>CGST</span><span>{formatINR(detailInvoice.cgstAmount)}</span></div>
              <div className="flex justify-between"><span>SGST</span><span>{formatINR(detailInvoice.sgstAmount)}</span></div>
              <div className="flex justify-between"><span>IGST</span><span>{formatINR(detailInvoice.igstAmount)}</span></div>
              <div className="flex justify-between font-bold pt-2 border-t border-stone-200 dark:border-stone-800">
                <span>Total GST</span><span>{formatINR(detailInvoice.gstTotal)}</span>
              </div>
            </div>
          )}

          {detailTab === 'audit' && (
            <div className="space-y-2 text-xs">
              {relatedAudits.map((a) => (
                <div key={a.id} className="p-3 rounded-lg border border-stone-200 dark:border-stone-800">
                  <div className="font-semibold">{a.action} · {a.actor} ({a.actorRole})</div>
                  <div className="text-stone-500 mt-0.5">{a.reason} · {new Date(a.createdAt).toLocaleString('en-IN')}</div>
                </div>
              ))}
              {detailInvoice.cancelReason && (
                <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/30 text-red-800 dark:text-red-300">
                  Cancelled by {detailInvoice.cancelledBy}: {detailInvoice.cancelReason}
                </div>
              )}
            </div>
          )}
        </div>

        <PrintPreviewModal open={printOpen} onClose={() => setPrintOpen(false)} settings={workspace.settings} invoice={detailInvoice} />

        <ModalDialog open={cancelModalOpen} title={`Void ${detailInvoice.invoiceNumber}`} onClose={() => setCancelModalOpen(false)}>
          <form onSubmit={handleCancelInvoice} className="space-y-3">
            <p className="text-xs text-stone-600 dark:text-stone-400">
              Cancelling reverses stock deductions, unlocks attached old-metal vouchers to Not Adjusted, clears open dues, and records a cashbook reversal.
            </p>
            <textarea
              required
              rows={3}
              placeholder="Mandatory cancellation reason..."
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-800"
            />
            <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-lg bg-red-700 text-white hover:bg-red-800 cursor-pointer">
              Confirm Void & Reverse
            </button>
          </form>
        </ModalDialog>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter document type"
            value={docFilter}
            onChange={(e) => setDocFilter(e.target.value as typeof docFilter)}
            className="text-xs px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900"
          >
            <option value="ALL">All Documents</option>
            <option value="Tax Invoice">Tax Invoices</option>
            <option value="Estimate">Estimates / Drafts</option>
          </select>
          <select
            aria-label="Filter status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="text-xs px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900"
          >
            <option value="ALL">All Statuses</option>
            <option value="Paid">Paid</option>
            <option value="Partially Paid">Partially Paid</option>
            <option value="Draft">Draft</option>
            <option value="Cancelled">Cancelled</option>
          </select>
        </div>
        <button
          type="button"
          onClick={() => navigate('/billing/new')}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-amber-700 text-white hover:bg-amber-800 cursor-pointer whitespace-nowrap"
        >
          <FilePlus2 className="w-4 h-4" />
          <span>New Bill</span>
        </button>
      </div>

      {filtered.length === 0 ? (
        <EmptyState title="No bills match filters" description="Create a new estimate or tax invoice from the counter billing workspace." actionLabel="New Bill" onAction={() => navigate('/billing/new')} />
      ) : (
        <div className="rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-stone-200 dark:border-stone-800 text-left text-stone-500">
                <th className="p-3">Document #</th>
                <th className="p-3">Customer</th>
                <th className="p-3">Date</th>
                <th className="p-3">Type</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Total</th>
                <th className="p-3 text-right">Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
              {filtered.map((inv) => (
                <tr key={inv.id} onClick={() => setActiveId(inv.id)} className="hover:bg-stone-50 dark:hover:bg-stone-800/50 cursor-pointer">
                  <td className="p-3 font-mono font-semibold text-amber-800 dark:text-amber-400">{inv.invoiceNumber}</td>
                  <td className="p-3 font-medium">{inv.customerName}</td>
                  <td className="p-3 font-mono text-stone-500">{inv.createdAt.slice(0, 10)}</td>
                  <td className="p-3">{inv.documentType}</td>
                  <td className="p-3"><StatusText status={inv.status} tone={getStatusTone(inv.status)} /></td>
                  <td className="p-3 text-right font-mono tabular-nums font-semibold">{formatINR(inv.grandTotal)}</td>
                  <td className="p-3 text-right font-mono tabular-nums text-red-700 dark:text-red-400">{formatINR(inv.balanceDue)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
