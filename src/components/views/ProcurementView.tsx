import React, { useState } from 'react';
import { PackageCheck, Plus } from 'lucide-react';
import { useErp } from '../../context/ErpContext';
import { formatINR, formatWeight, roundMoney } from '../../lib/erpMath';
import type { MetalType, PaymentMode, PurchaseBill, PurityCode } from '../../lib/types';
import { getStatusTone, ModalDialog, SegmentedTabs, StatusText } from '../ui/Primitives';

type ProcTab = 'suppliers' | 'bills' | 'returns' | 'payments' | 'payables';

export const ProcurementView: React.FC = () => {
  const { workspace, activeBranchId, apiRequest, refreshWorkspace, notify } = useErp();

  const [tab, setTab] = useState<ProcTab>('bills');
  const [supModal, setSupModal] = useState(false);
  const [billModal, setBillModal] = useState(false);
  const [payModal, setPayModal] = useState(false);

  // Supplier form
  const [supName, setSupName] = useState('');
  const [firmName, setFirmName] = useState('');
  const [supMobile, setSupMobile] = useState('');
  const [supGstin, setSupGstin] = useState('');

  // Purchase bill form
  const [billSupplierId, setBillSupplierId] = useState(workspace?.suppliers[0]?.id || '');
  const [supInvNo, setSupInvNo] = useState('');
  const [prodName, setProdName] = useState('22K Hallmark Gold Ring Lot');
  const [prodCat, setProdCat] = useState('Ring');
  const [metal, setMetal] = useState<MetalType>('Gold');
  const [purity, setPurity] = useState<PurityCode>('22K');
  const [grossWt, setGrossWt] = useState(20.0);
  const [qty, setQty] = useState(2);
  const [ratePerG, setRatePerG] = useState(7150);
  const [receiveImmediately, setReceiveImmediately] = useState(true);

  // Payment form
  const [paySupplierId, setPaySupplierId] = useState(workspace?.suppliers[0]?.id || '');
  const [payAmount, setPayAmount] = useState(50000);
  const [payMode, setPayMode] = useState<PaymentMode>('Bank Transfer');
  const [payRef, setPayRef] = useState('');

  if (!workspace) return null;

  const handleAddSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/v1/suppliers', {
        method: 'POST',
        body: JSON.stringify({ name: supName, firmName, mobile: supMobile, gstin: supGstin }),
      });
      await refreshWorkspace();
      setSupModal(false);
      setSupName('');
      setFirmName('');
      notify('success', 'Supplier added.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Supplier failed');
    }
  };

  const handleCreatePurchaseBill = async (e: React.FormEvent) => {
    e.preventDefault();
    const sup = workspace.suppliers.find((s) => s.id === billSupplierId);
    if (!sup) return;
    const base = roundMoney(grossWt * qty * ratePerG);
    const gst = roundMoney(base * 0.03);
    try {
      await apiRequest('/api/v1/purchase-bills', {
        method: 'POST',
        body: JSON.stringify({
          branchId: activeBranchId === 'ALL' ? 'br-main' : activeBranchId,
          supplierId: sup.id,
          supplierName: sup.firmName,
          supplierInvoiceNo: supInvNo,
          receiveImmediately,
          items: [
            {
              id: `pi-${Date.now()}`,
              productName: prodName,
              category: prodCat,
              metal,
              purity,
              grossWeight: grossWt,
              stoneWeight: 0,
              netWeight: grossWt,
              qty,
              ratePerGram: ratePerG,
              makingOrLabour: 0,
              stoneCharge: 0,
              gstAmount: gst,
              lineTotal: roundMoney(base + gst),
            },
          ],
        }),
      });
      await refreshWorkspace();
      setBillModal(false);
      notify('success', receiveImmediately ? 'Purchase recorded & stock received into inventory.' : 'Purchase bill saved as draft.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Purchase bill failed');
    }
  };

  const handleReceiveBill = async (bill: PurchaseBill) => {
    try {
      await apiRequest(`/api/v1/purchase-bills/${bill.id}/receive`, { method: 'POST' });
      await refreshWorkspace();
      notify('success', `Stock received for ${bill.billNumber}.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Receiving failed');
    }
  };

  const handleSupplierPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    const sup = workspace.suppliers.find((s) => s.id === paySupplierId);
    if (!sup) return;
    try {
      await apiRequest('/api/v1/supplier-payments', {
        method: 'POST',
        body: JSON.stringify({
          branchId: activeBranchId === 'ALL' ? 'br-main' : activeBranchId,
          supplierId: sup.id,
          supplierName: sup.firmName,
          amount: payAmount,
          mode: payMode,
          reference: payRef,
        }),
      });
      await refreshWorkspace();
      setPayModal(false);
      notify('success', `Payment of ${formatINR(payAmount)} recorded to ${sup.firmName}.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Payment failed');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedTabs
          active={tab}
          onChange={setTab}
          tabs={[
            { id: 'suppliers', label: 'Suppliers', count: workspace.suppliers.length },
            { id: 'bills', label: 'Purchase Bills', count: workspace.purchaseBills.length },
            { id: 'returns', label: 'Returns' },
            { id: 'payments', label: 'Payments', count: workspace.supplierPayments.length },
            { id: 'payables', label: 'Payables' },
          ]}
        />
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setSupModal(true)} className="px-3 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 cursor-pointer">
            + Supplier
          </button>
          <button type="button" onClick={() => setPayModal(true)} className="px-3 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 cursor-pointer">
            Pay Supplier
          </button>
          <button type="button" onClick={() => setBillModal(true)} className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-amber-700 text-white cursor-pointer">
            <Plus className="w-3.5 h-3.5" />
            <span>New Purchase Bill</span>
          </button>
        </div>
      </div>

      {tab === 'suppliers' && (
        <div className="rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-stone-200 dark:border-stone-800 text-left text-stone-500">
                <th className="p-3">Firm Name</th>
                <th className="p-3">Contact</th>
                <th className="p-3">GSTIN</th>
                <th className="p-3 text-right">Payable Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
              {workspace.suppliers.map((s) => (
                <tr key={s.id}>
                  <td className="p-3 font-semibold">{s.firmName}</td>
                  <td className="p-3">{s.name} · <span className="font-mono text-stone-500">{s.mobile}</span></td>
                  <td className="p-3 font-mono">{s.gstin || '-'}</td>
                  <td className="p-3 text-right font-mono tabular-nums font-semibold text-red-700">{formatINR(s.payableBalance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'bills' && (
        <div className="rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-stone-200 dark:border-stone-800 text-left text-stone-500">
                <th className="p-3">Bill #</th>
                <th className="p-3">Supplier</th>
                <th className="p-3">Vendor Inv #</th>
                <th className="p-3">Date</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Total</th>
                <th className="p-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
              {workspace.purchaseBills.map((b) => (
                <tr key={b.id}>
                  <td className="p-3 font-mono font-semibold text-amber-800 dark:text-amber-400">{b.billNumber}</td>
                  <td className="p-3 font-medium">{b.supplierName}</td>
                  <td className="p-3 font-mono">{b.supplierInvoiceNo || '-'}</td>
                  <td className="p-3 font-mono">{b.billDate}</td>
                  <td className="p-3"><StatusText status={b.status} tone={getStatusTone(b.status)} /></td>
                  <td className="p-3 text-right font-mono tabular-nums font-semibold">{formatINR(b.grandTotal)}</td>
                  <td className="p-3 text-right">
                    {b.status === 'Draft' && (
                      <button type="button" onClick={() => handleReceiveBill(b)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-700 text-white cursor-pointer">
                        <PackageCheck className="w-3.5 h-3.5" />
                        <span>Receive Stock</span>
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'returns' && (
        <div className="p-6 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 text-xs text-stone-500">
          Purchase returns & debit notes: {workspace.purchaseBills.filter((b) => b.status === 'Returned').length} returned bill(s).
        </div>
      )}

      {tab === 'payments' && (
        <div className="rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-stone-200 dark:border-stone-800 text-left text-stone-500">
                <th className="p-3">Date</th>
                <th className="p-3">Supplier</th>
                <th className="p-3">Mode / Ref</th>
                <th className="p-3 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
              {workspace.supplierPayments.map((sp) => (
                <tr key={sp.id}>
                  <td className="p-3 font-mono">{sp.createdAt.slice(0, 10)}</td>
                  <td className="p-3 font-medium">{sp.supplierName}</td>
                  <td className="p-3 font-mono">{sp.mode} {sp.reference ? `· ${sp.reference}` : ''}</td>
                  <td className="p-3 text-right font-mono tabular-nums font-semibold">{formatINR(sp.amount)}</td>
                </tr>
              ))}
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
                <th className="p-3">Billed Total</th>
                <th className="p-3 text-right">Payable Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
              {workspace.suppliers.map((s) => {
                const billed = workspace.purchaseBills.filter((b) => b.supplierId === s.id).reduce((sum, b) => sum + b.grandTotal, 0);
                return (
                  <tr key={s.id}>
                    <td className="p-3 font-semibold">{s.firmName}</td>
                    <td className="p-3 font-mono tabular-nums">{formatINR(billed)}</td>
                    <td className="p-3 text-right font-mono tabular-nums font-bold text-red-700">{formatINR(s.payableBalance)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <ModalDialog open={supModal} title="Add Jewellery Supplier" onClose={() => setSupModal(false)}>
        <form onSubmit={handleAddSupplier} className="space-y-3 text-xs">
          <input required placeholder="Firm / Company Name" value={firmName} onChange={(e) => setFirmName(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800" />
          <input required placeholder="Contact Person" value={supName} onChange={(e) => setSupName(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800" />
          <input required placeholder="Mobile" value={supMobile} onChange={(e) => setSupMobile(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
          <input placeholder="GSTIN" value={supGstin} onChange={(e) => setSupGstin(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
          <button type="submit" className="w-full py-2.5 rounded-lg bg-amber-700 text-white font-semibold cursor-pointer">Save Supplier</button>
        </form>
      </ModalDialog>

      <ModalDialog open={billModal} title="Record Supplier Purchase Bill" onClose={() => setBillModal(false)}>
        <form onSubmit={handleCreatePurchaseBill} className="space-y-3 text-xs">
          <select value={billSupplierId} onChange={(e) => setBillSupplierId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800">
            {workspace.suppliers.map((s) => <option key={s.id} value={s.id}>{s.firmName}</option>)}
          </select>
          <input placeholder="Vendor Invoice #" value={supInvNo} onChange={(e) => setSupInvNo(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
          <input required placeholder="Product Name" value={prodName} onChange={(e) => setProdName(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800" />
          <div className="grid grid-cols-2 gap-2">
            <select value={metal} onChange={(e) => setMetal(e.target.value as MetalType)} className="px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800">
              <option value="Gold">Gold</option>
              <option value="Silver">Silver</option>
              <option value="Platinum">Platinum</option>
            </select>
            <select value={purity} onChange={(e) => setPurity(e.target.value as PurityCode)} className="px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800">
              <option value="22K">22K</option>
              <option value="24K">24K</option>
              <option value="18K">18K</option>
            </select>
            <input type="number" step="0.001" value={grossWt} onChange={(e) => setGrossWt(Number(e.target.value))} placeholder="Weight/pc (g)" className="px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
            <input type="number" min={1} value={qty} onChange={(e) => setQty(Number(e.target.value))} placeholder="Qty" className="px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
          </div>
          <input type="number" value={ratePerG} onChange={(e) => setRatePerG(Number(e.target.value))} placeholder="Purchase Rate / g" className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
          <label className="inline-flex items-center gap-2">
            <input type="checkbox" checked={receiveImmediately} onChange={(e) => setReceiveImmediately(e.target.checked)} />
            <span>Approve & receive into Inventory immediately ({formatWeight(grossWt * qty)})</span>
          </label>
          <button type="submit" className="w-full py-2.5 rounded-lg bg-amber-700 text-white font-semibold cursor-pointer">Save Purchase Bill</button>
        </form>
      </ModalDialog>

      <ModalDialog open={payModal} title="Record Supplier Payment" onClose={() => setPayModal(false)}>
        <form onSubmit={handleSupplierPayment} className="space-y-3 text-xs">
          <select value={paySupplierId} onChange={(e) => setPaySupplierId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800">
            {workspace.suppliers.map((s) => <option key={s.id} value={s.id}>{s.firmName} (Bal: {formatINR(s.payableBalance)})</option>)}
          </select>
          <input type="number" required value={payAmount} onChange={(e) => setPayAmount(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
          <select value={payMode} onChange={(e) => setPayMode(e.target.value as PaymentMode)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800">
            <option value="Bank Transfer">Bank Transfer</option>
            <option value="UPI">UPI</option>
            <option value="Cash">Cash</option>
            <option value="Cheque">Cheque</option>
          </select>
          <input placeholder="RTGS / UTR Reference" value={payRef} onChange={(e) => setPayRef(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
          <button type="submit" className="w-full py-2.5 rounded-lg bg-amber-700 text-white font-semibold cursor-pointer">Post Payment</button>
        </form>
      </ModalDialog>
    </div>
  );
};
