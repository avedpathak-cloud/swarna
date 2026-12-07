import React, { useMemo, useState } from 'react';
import { Printer } from 'lucide-react';
import { useErp } from '../../context/ErpContext';
import { calculateAgeingBucket, formatINR, formatWeight } from '../../lib/erpMath';
import { downloadCsv, SegmentedTabs } from '../ui/Primitives';

type ReportTab = 'sales' | 'gst' | 'stock' | 'receivables' | 'payables' | 'cashbook' | 'job_work' | 'repairs' | 'audit';

export const ReportsView: React.FC = () => {
  const { workspace, activeBranchId, getLatestRate } = useErp();
  const [tab, setTab] = useState<ReportTab>('sales');

  const matchBranch = (bId: string) => activeBranchId === 'ALL' || bId === activeBranchId;

  const hsnSummary = useMemo(() => {
    if (!workspace) return [];
    const map: Record<string, { hsn: string; qty: number; netWt: number; taxable: number; cgst: number; sgst: number; igst: number }> = {};
    workspace.invoices
      .filter((i) => matchBranch(i.branchId) && i.documentType === 'Tax Invoice' && i.status !== 'Cancelled')
      .forEach((inv) => {
        const ratio = inv.taxableAmount > 0 ? inv.gstTotal / inv.taxableAmount : 0;
        inv.lines.forEach((l) => {
          const entry = map[l.hsn] || { hsn: l.hsn, qty: 0, netWt: 0, taxable: 0, cgst: 0, sgst: 0, igst: 0 };
          entry.qty += l.qty;
          entry.netWt += l.netWeight;
          entry.taxable += l.taxableValue;
          if (inv.taxMode === 'intra_cgst_sgst') {
            entry.cgst += (l.taxableValue * ratio) / 2;
            entry.sgst += (l.taxableValue * ratio) / 2;
          } else if (inv.taxMode === 'inter_igst') {
            entry.igst += l.taxableValue * ratio;
          }
          map[l.hsn] = entry;
        });
      });
    return Object.values(map);
  }, [workspace, activeBranchId]);

  if (!workspace) return null;

  const invoices = workspace.invoices.filter((i) => matchBranch(i.branchId) && i.documentType === 'Tax Invoice');
  const products = workspace.products.filter((p) => matchBranch(p.branchId));

  const exportCurrentReport = () => {
    if (tab === 'sales') {
      downloadCsv(
        'sales-register.csv',
        ['Invoice', 'Customer', 'Status', 'Taxable', 'GST', 'Total'],
        invoices.map((i) => [i.invoiceNumber, i.customerName, i.status, i.taxableAmount, i.gstTotal, i.grandTotal])
      );
    } else if (tab === 'gst') {
      downloadCsv(
        'gst-hsn-report.csv',
        ['HSN', 'Qty', 'Net Wt', 'Taxable', 'CGST', 'SGST', 'IGST'],
        hsnSummary.map((h) => [h.hsn, h.qty, h.netWt, h.taxable, h.cgst, h.sgst, h.igst])
      );
    } else if (tab === 'stock') {
      downloadCsv(
        'stock-valuation.csv',
        ['SKU', 'Name', 'Metal', 'Purity', 'Net Wt', 'Qty', 'Market Value'],
        products.map((p) => [p.sku, p.name, p.metal, p.purity, p.netWeight, p.quantity, p.netWeight * getLatestRate(p.metal, p.purity) * p.quantity])
      );
    } else {
      downloadCsv(
        'audit-report.csv',
        ['Time', 'Actor', 'Role', 'Action', 'Entity', 'Reason'],
        workspace.auditLogs.map((a) => [a.createdAt, a.actor, a.actorRole, a.action, a.entityType, a.reason])
      );
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <SegmentedTabs
          active={tab}
          onChange={setTab}
          tabs={[
            { id: 'sales', label: 'Sales' },
            { id: 'gst', label: 'GST' },
            { id: 'stock', label: 'Stock' },
            { id: 'receivables', label: 'Receivables' },
            { id: 'payables', label: 'Payables' },
            { id: 'cashbook', label: 'Cash Book' },
            { id: 'job_work', label: 'Job Work' },
            { id: 'repairs', label: 'Repairs' },
            { id: 'audit', label: 'Audit' },
          ]}
        />
        <div className="flex items-center gap-2">
          <button type="button" onClick={exportCurrentReport} className="px-3 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 cursor-pointer">
            Export CSV
          </button>
          <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-stone-900 text-white cursor-pointer">
            <Printer className="w-3.5 h-3.5" />
            <span>Print PDF</span>
          </button>
        </div>
      </div>

      {tab === 'sales' && (
        <div className="rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-stone-200 dark:border-stone-800 text-left text-stone-500">
                <th className="p-3">Invoice #</th>
                <th className="p-3">Customer</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Taxable</th>
                <th className="p-3 text-right">GST</th>
                <th className="p-3 text-right">Net Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
              {invoices.map((i) => (
                <tr key={i.id}>
                  <td className="p-3 font-mono font-semibold">{i.invoiceNumber}</td>
                  <td className="p-3">{i.customerName}</td>
                  <td className="p-3">{i.status}</td>
                  <td className="p-3 text-right font-mono tabular-nums">{formatINR(i.taxableAmount)}</td>
                  <td className="p-3 text-right font-mono tabular-nums">{formatINR(i.gstTotal)}</td>
                  <td className="p-3 text-right font-mono tabular-nums font-bold">{formatINR(i.grandTotal)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'gst' && (
        <div className="rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-stone-200 dark:border-stone-800 text-left text-stone-500">
                <th className="p-3">HSN/SAC</th>
                <th className="p-3 text-right">Qty</th>
                <th className="p-3 text-right">Net Wt</th>
                <th className="p-3 text-right">Taxable Value</th>
                <th className="p-3 text-right">CGST</th>
                <th className="p-3 text-right">SGST</th>
                <th className="p-3 text-right">IGST</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
              {hsnSummary.map((h) => (
                <tr key={h.hsn}>
                  <td className="p-3 font-mono font-semibold">{h.hsn}</td>
                  <td className="p-3 text-right font-mono">{h.qty}</td>
                  <td className="p-3 text-right font-mono">{formatWeight(h.netWt)}</td>
                  <td className="p-3 text-right font-mono">{formatINR(h.taxable)}</td>
                  <td className="p-3 text-right font-mono">{formatINR(h.cgst)}</td>
                  <td className="p-3 text-right font-mono">{formatINR(h.sgst)}</td>
                  <td className="p-3 text-right font-mono">{formatINR(h.igst)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'stock' && (
        <div className="rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-stone-200 dark:border-stone-800 text-left text-stone-500">
                <th className="p-3">SKU</th>
                <th className="p-3">Product</th>
                <th className="p-3">Metal / Purity</th>
                <th className="p-3 text-right">Qty</th>
                <th className="p-3 text-right">Total Net Wt</th>
                <th className="p-3 text-right">Valuation</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
              {products.map((p) => (
                <tr key={p.id}>
                  <td className="p-3 font-mono">{p.sku}</td>
                  <td className="p-3 font-medium">{p.name}</td>
                  <td className="p-3">{p.metal} {p.purity}</td>
                  <td className="p-3 text-right font-mono">{p.quantity}</td>
                  <td className="p-3 text-right font-mono">{formatWeight(p.netWeight * p.quantity)}</td>
                  <td className="p-3 text-right font-mono font-semibold">
                    {formatINR(p.netWeight * getLatestRate(p.metal, p.purity) * p.quantity)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'receivables' && (
        <div className="rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-stone-200 dark:border-stone-800 text-left text-stone-500">
                <th className="p-3">Customer</th>
                <th className="p-3">Invoice</th>
                <th className="p-3">Bucket</th>
                <th className="p-3 text-right">Remaining</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
              {workspace.dues.map((d) => {
                const age = calculateAgeingBucket(d.dueDate, d.remainingAmount);
                return (
                  <tr key={d.id}>
                    <td className="p-3 font-medium">{d.customerName}</td>
                    <td className="p-3 font-mono">{d.invoiceNumber || '-'}</td>
                    <td className="p-3 font-mono">{age.bucket} ({age.daysOverdue}d)</td>
                    <td className="p-3 text-right font-mono font-bold">{formatINR(d.remainingAmount)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'payables' && (
        <div className="rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-stone-200 dark:border-stone-800 text-left text-stone-500">
                <th className="p-3">Supplier</th>
                <th className="p-3">GSTIN</th>
                <th className="p-3 text-right">Payable Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
              {workspace.suppliers.map((s) => (
                <tr key={s.id}>
                  <td className="p-3 font-medium">{s.firmName}</td>
                  <td className="p-3 font-mono">{s.gstin || '-'}</td>
                  <td className="p-3 text-right font-mono font-bold">{formatINR(s.payableBalance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'cashbook' && (
        <div className="rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-stone-200 dark:border-stone-800 text-left text-stone-500">
                <th className="p-3">Date</th>
                <th className="p-3">Direction</th>
                <th className="p-3">Mode</th>
                <th className="p-3">Description</th>
                <th className="p-3 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
              {workspace.cashbookEntries.map((c) => (
                <tr key={c.id}>
                  <td className="p-3 font-mono">{c.createdAt.slice(0, 10)}</td>
                  <td className="p-3">{c.direction}</td>
                  <td className="p-3">{c.mode}</td>
                  <td className="p-3">{c.description}</td>
                  <td className="p-3 text-right font-mono font-semibold">{formatINR(c.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'job_work' && (
        <div className="rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-stone-200 dark:border-stone-800 text-left text-stone-500">
                <th className="p-3">Job #</th>
                <th className="p-3">Karigar</th>
                <th className="p-3 text-right">Issued</th>
                <th className="p-3 text-right">Finished</th>
                <th className="p-3 text-right">Wastage</th>
                <th className="p-3 text-right">Recoverable</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
              {workspace.jobCards.map((j) => (
                <tr key={j.id}>
                  <td className="p-3 font-mono">{j.jobNumber}</td>
                  <td className="p-3">{j.karigarName}</td>
                  <td className="p-3 text-right font-mono">{formatWeight(j.issuedWeight)}</td>
                  <td className="p-3 text-right font-mono">{formatWeight(j.returnedFinishedWeight)}</td>
                  <td className="p-3 text-right font-mono">{formatWeight(j.wastageWeight)}</td>
                  <td className="p-3 text-right font-mono font-bold">{formatWeight(j.recoverableBalance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'repairs' && (
        <div className="rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-stone-200 dark:border-stone-800 text-left text-stone-500">
                <th className="p-3">Token #</th>
                <th className="p-3">Customer</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Cost</th>
                <th className="p-3 text-right">Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
              {workspace.repairs.map((r) => (
                <tr key={r.id}>
                  <td className="p-3 font-mono">{r.tokenNumber}</td>
                  <td className="p-3">{r.customerName}</td>
                  <td className="p-3">{r.status}</td>
                  <td className="p-3 text-right font-mono">{formatINR(r.finalCost)}</td>
                  <td className="p-3 text-right font-mono font-bold">{formatINR(r.balanceDue)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'audit' && (
        <div className="rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-stone-200 dark:border-stone-800 text-left text-stone-500">
                <th className="p-3">Timestamp</th>
                <th className="p-3">Actor</th>
                <th className="p-3">Action</th>
                <th className="p-3">Entity</th>
                <th className="p-3">Reason / Change</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
              {workspace.auditLogs.map((a) => (
                <tr key={a.id}>
                  <td className="p-3 font-mono text-stone-500">{new Date(a.createdAt).toLocaleString('en-IN')}</td>
                  <td className="p-3 font-medium">{a.actor} ({a.actorRole})</td>
                  <td className="p-3 font-mono">{a.action}</td>
                  <td className="p-3 font-mono">{a.entityType}:{a.entityId}</td>
                  <td className="p-3">{a.reason} {a.afterValue ? `· ${a.afterValue}` : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
