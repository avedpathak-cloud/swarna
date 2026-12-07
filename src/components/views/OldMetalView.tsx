import React, { useMemo, useState } from 'react';
import { Printer, RotateCcw } from 'lucide-react';
import { useErp } from '../../context/ErpContext';
import { calculateOldMetalValuation, formatINR, formatWeight } from '../../lib/erpMath';
import type { MetalType, OldMetalVoucher, PurityCode } from '../../lib/types';
import { PrintPreviewModal } from '../PrintPreviewModal';
import { getStatusTone, SegmentedTabs, StatusText } from '../ui/Primitives';

type OldMetalTab = 'new' | 'register' | 'adjustments';

export const OldMetalView: React.FC<{ startNew?: boolean }> = ({ startNew = false }) => {
  const { workspace, activeBranchId, apiRequest, refreshWorkspace, notify, can, getLatestRate } = useErp();

  const [tab, setTab] = useState<OldMetalTab>(startNew ? 'new' : 'register');
  const [customerId, setCustomerId] = useState(workspace?.customers[0]?.id || '');
  const [metal, setMetal] = useState<MetalType>('Gold');
  const [purity, setPurity] = useState<PurityCode>('22K');
  const [description, setDescription] = useState('Old 22K Jewellery Articles');
  const [articleCount, setArticleCount] = useState(1);
  const [grossWeight, setGrossWeight] = useState(15.0);
  const [stoneDeductionWeight, setStoneDeductionWeight] = useState(0.4);
  const [meltingDeductionPct, setMeltingDeductionPct] = useState(workspace?.settings.oldMetalMeltingDeductionPct ?? 2);
  const [rateMode, setRateMode] = useState<'Saved' | 'Current'>('Current');
  const [customRate, setCustomRate] = useState<number>(getLatestRate('Gold', '22K'));
  const [settlementMode, setSettlementMode] = useState<'Reusable Voucher' | 'Customer Credit' | 'Direct Payout'>('Reusable Voucher');
  const [consentCaptured, setConsentCaptured] = useState(true);
  const [idProofRef, setIdProofRef] = useState('');
  const [notes, setNotes] = useState('');
  const [printVoucher, setPrintVoucher] = useState<OldMetalVoucher | null>(null);

  const activeRate = rateMode === 'Current' ? getLatestRate(metal, purity) || customRate : customRate;

  const valuation = useMemo(
    () =>
      calculateOldMetalValuation({
        grossWeight,
        stoneDeductionWeight,
        meltingDeductionPct,
        ratePerGram: activeRate,
      }),
    [grossWeight, stoneDeductionWeight, meltingDeductionPct, activeRate]
  );

  if (!workspace) return null;

  const vouchers = workspace.vouchers.filter((v) => activeBranchId === 'ALL' || v.branchId === activeBranchId);

  const handleCreateVoucher = async (e: React.FormEvent) => {
    e.preventDefault();
    const cust = workspace.customers.find((c) => c.id === customerId);
    if (!cust) {
      notify('error', 'Select a customer for old-metal purchase.');
      return;
    }
    try {
      const res = await apiRequest<{ voucher: OldMetalVoucher }>('/api/v1/old-metal/vouchers', {
        method: 'POST',
        queueIfOffline: true,
        body: JSON.stringify({
          branchId: activeBranchId === 'ALL' ? 'br-main' : activeBranchId,
          customerId: cust.id,
          customerName: cust.name,
          customerMobile: cust.mobile,
          metal,
          purity,
          description,
          articleCount,
          grossWeight,
          stoneDeductionWeight,
          meltingDeductionPct,
          ratePerGram: activeRate,
          rateMode,
          settlementMode,
          consentCaptured,
          idProofRef,
          notes,
        }),
      });
      await refreshWorkspace();
      if (res.voucher) {
        setPrintVoucher(res.voucher);
        setTab('register');
        notify('success', `Voucher ${res.voucher.voucherNumber} created for ${formatINR(res.voucher.amount)}.`);
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to create voucher');
    }
  };

  const handleReverse = async (v: OldMetalVoucher) => {
    try {
      await apiRequest(`/api/v1/old-metal/vouchers/${v.id}/reverse`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Reversed from Old Metal Register' }),
      });
      await refreshWorkspace();
      notify('success', `Voucher ${v.voucherNumber} reversed.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Reversal failed');
    }
  };

  return (
    <div className="space-y-4">
      <SegmentedTabs
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'new', label: 'New Voucher' },
          { id: 'register', label: 'Voucher Register', count: vouchers.length },
          { id: 'adjustments', label: 'Adjustments', count: vouchers.filter((v) => v.status === 'Adjusted').length },
        ]}
      />

      {tab === 'new' && (
        <form onSubmit={handleCreateVoucher} className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
          <div className="lg:col-span-2 p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 space-y-4">
            <h2 className="text-sm font-semibold">Old-Metal Valuation Worksheet</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="space-y-1">
                <span className="text-stone-500">Customer</span>
                <select value={customerId} onChange={(e) => setCustomerId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800">
                  {workspace.customers.map((c) => (
                    <option key={c.id} value={c.id}>{c.name} ({c.mobile})</option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-stone-500">Metal</span>
                <select
                  value={metal}
                  onChange={(e) => {
                    const m = e.target.value as MetalType;
                    setMetal(m);
                    setCustomRate(getLatestRate(m, purity));
                  }}
                  className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800"
                >
                  <option value="Gold">Gold</option>
                  <option value="Silver">Silver</option>
                  <option value="Platinum">Platinum</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-stone-500">Purity</span>
                <select
                  value={purity}
                  onChange={(e) => {
                    const p = e.target.value as PurityCode;
                    setPurity(p);
                    setCustomRate(getLatestRate(metal, p));
                  }}
                  className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800"
                >
                  <option value="22K">22K</option>
                  <option value="24K">24K</option>
                  <option value="18K">18K</option>
                  <option value="14K">14K</option>
                  <option value="999">999</option>
                  <option value="925">925</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="sm:col-span-2 space-y-1">
                <span className="text-stone-500">Item Description</span>
                <input required type="text" value={description} onChange={(e) => setDescription(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800" />
              </label>
              <label className="space-y-1">
                <span className="text-stone-500">Article Count</span>
                <input type="number" min={1} value={articleCount} onChange={(e) => setArticleCount(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
              </label>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <label className="space-y-1">
                <span className="text-stone-500">Gross Weight (g)</span>
                <input type="number" step="0.001" value={grossWeight} onChange={(e) => setGrossWeight(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
              </label>
              <label className="space-y-1">
                <span className="text-stone-500">Stone Deduction (g)</span>
                <input type="number" step="0.001" value={stoneDeductionWeight} onChange={(e) => setStoneDeductionWeight(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
              </label>
              <label className="space-y-1">
                <span className="text-stone-500">Melting Loss (%)</span>
                <input type="number" step="0.1" value={meltingDeductionPct} onChange={(e) => setMeltingDeductionPct(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
              </label>
              <label className="space-y-1">
                <span className="text-stone-500">Rate Mode / ₹ per g</span>
                <div className="flex gap-1">
                  <select value={rateMode} onChange={(e) => setRateMode(e.target.value as 'Saved' | 'Current')} className="px-2 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800">
                    <option value="Current">Current</option>
                    <option value="Saved">Saved</option>
                  </select>
                  <input
                    type="number"
                    disabled={rateMode === 'Current'}
                    value={activeRate}
                    onChange={(e) => setCustomRate(Number(e.target.value))}
                    className="w-full px-2 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono"
                  />
                </div>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="text-stone-500">Settlement Mode</span>
                <select value={settlementMode} onChange={(e) => setSettlementMode(e.target.value as typeof settlementMode)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800">
                  <option value="Reusable Voucher">Reusable Old-Metal Voucher (Not Adjusted)</option>
                  <option value="Customer Credit">Issue Customer Credit Note</option>
                  <option value="Direct Payout">Direct Cash Payout</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-stone-500">KYC / ID Proof Ref</span>
                <input type="text" placeholder="PAN / Aadhaar Ref" value={idProofRef} onChange={(e) => setIdProofRef(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800" />
              </label>
            </div>

            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={consentCaptured} onChange={(e) => setConsentCaptured(e.target.checked)} />
              <span>Customer declaration & melting consent captured</span>
            </label>
          </div>

          <div className="p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 space-y-3 font-mono tabular-nums">
            <h3 className="font-sans text-sm font-semibold">Valuation Summary</h3>
            <div className="flex justify-between"><span>Gross Weight</span><span>{formatWeight(grossWeight)}</span></div>
            <div className="flex justify-between"><span>After Stone Deduction</span><span>{formatWeight(valuation.netBeforeMelting)}</span></div>
            <div className="flex justify-between"><span>Melting Deduction</span><span>-{formatWeight(valuation.meltingDeductionWeight)}</span></div>
            <div className="flex justify-between font-semibold"><span>Net Payable Weight</span><span>{formatWeight(valuation.netPayableWeight)}</span></div>
            <div className="flex justify-between"><span>Applied Rate</span><span>{formatINR(activeRate)}/g</span></div>
            <div className="flex justify-between pt-3 border-t border-stone-200 dark:border-stone-800 text-base font-bold text-amber-800 dark:text-amber-400">
              <span>Voucher Value</span><span>{formatINR(valuation.amount)}</span>
            </div>
            <button type="submit" className="w-full mt-3 py-2.5 font-sans text-xs font-semibold rounded-lg bg-amber-700 text-white hover:bg-amber-800 cursor-pointer">
              Issue & Print Voucher
            </button>
          </div>
        </form>
      )}

      {tab === 'register' && (
        <div className="rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-stone-200 dark:border-stone-800 text-left text-stone-500">
                <th className="p-3">Voucher #</th>
                <th className="p-3">Customer</th>
                <th className="p-3">Metal / Purity</th>
                <th className="p-3 text-right">Net Wt</th>
                <th className="p-3 text-right">Amount</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
              {vouchers.map((v) => (
                <tr key={v.id}>
                  <td className="p-3 font-mono font-semibold text-amber-800 dark:text-amber-400">{v.voucherNumber}</td>
                  <td className="p-3 font-medium">{v.customerName}</td>
                  <td className="p-3">{v.metal} {v.purity} ({v.articleCount} pcs)</td>
                  <td className="p-3 text-right font-mono tabular-nums">{formatWeight(v.netPayableWeight)}</td>
                  <td className="p-3 text-right font-mono tabular-nums font-semibold">{formatINR(v.amount)}</td>
                  <td className="p-3">
                    <StatusText status={v.status} tone={getStatusTone(v.status)} />
                    {v.adjustedInvoiceNumber && <div className="text-[10px] font-mono text-stone-500">{v.adjustedInvoiceNumber}</div>}
                  </td>
                  <td className="p-3 text-right space-x-2">
                    <button type="button" onClick={() => setPrintVoucher(v)} aria-label={`Print ${v.voucherNumber}`} className="p-1.5 rounded hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer">
                      <Printer className="w-3.5 h-3.5 inline" />
                    </button>
                    {can('vouchers.reverse') && v.status === 'Not Adjusted' && (
                      <button type="button" onClick={() => handleReverse(v)} aria-label={`Reverse ${v.voucherNumber}`} className="p-1.5 rounded text-red-600 hover:bg-red-50 cursor-pointer">
                        <RotateCcw className="w-3.5 h-3.5 inline" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'adjustments' && (
        <div className="rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-stone-200 dark:border-stone-800 text-left text-stone-500">
                <th className="p-3">Voucher #</th>
                <th className="p-3">Customer</th>
                <th className="p-3">Linked Invoice</th>
                <th className="p-3 text-right">Adjusted Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
              {vouchers
                .filter((v) => v.status === 'Adjusted')
                .map((v) => (
                  <tr key={v.id}>
                    <td className="p-3 font-mono font-semibold">{v.voucherNumber}</td>
                    <td className="p-3">{v.customerName}</td>
                    <td className="p-3 font-mono">{v.adjustedInvoiceNumber || v.settlementMode}</td>
                    <td className="p-3 text-right font-mono tabular-nums font-semibold">{formatINR(v.amount)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}

      <PrintPreviewModal open={!!printVoucher} onClose={() => setPrintVoucher(null)} settings={workspace.settings} voucher={printVoucher} />
    </div>
  );
};
