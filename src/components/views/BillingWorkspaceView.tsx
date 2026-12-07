import React, { useMemo, useState } from 'react';
import { Plus, Printer, Search, Trash2, UserPlus } from 'lucide-react';
import { useErp } from '../../context/ErpContext';
import { calculateInvoiceTotals, formatINR, formatWeight } from '../../lib/erpMath';
import type {
  Invoice,
  InvoiceLineInput,
  MakingChargeType,
  MetalType,
  PaymentMode,
  PaymentSplit,
  PurityCode,
  TaxMode,
} from '../../lib/types';
import { PrintPreviewModal } from '../PrintPreviewModal';
import { SegmentedTabs } from '../ui/Primitives';

type BillingTab = 'customer' | 'items' | 'exchange' | 'charges' | 'payment' | 'preview';

export const BillingWorkspaceView: React.FC = () => {
  const { workspace, activeBranchId, apiRequest, refreshWorkspace, notify, navigate, getLatestRate, setUnsavedChanges } = useErp();

  const [tab, setTab] = useState<BillingTab>('customer');
  const [customerId, setCustomerId] = useState<string>('');
  const [customerSearch, setCustomerSearch] = useState('');
  const [inlineCustomerOpen, setInlineCustomerOpen] = useState(false);
  const [newCustName, setNewCustName] = useState('');
  const [newCustMobile, setNewCustMobile] = useState('');

  const [skuSearch, setSkuSearch] = useState('');
  const [lines, setLines] = useState<InvoiceLineInput[]>([]);

  const [oldMetalVoucherId, setOldMetalVoucherId] = useState<string>('');
  const [oldMetalDirectDeduction, setOldMetalDirectDeduction] = useState<number>(0);
  const [creditNoteId, setCreditNoteId] = useState<string>('');
  const [advanceId, setAdvanceId] = useState<string>('');

  const [taxMode, setTaxMode] = useState<TaxMode>(workspace?.settings.defaultTaxMode || 'intra_cgst_sgst');
  const [otherCharges, setOtherCharges] = useState<number>(0);
  const [billDiscount, setBillDiscount] = useState<number>(0);
  const [notes, setNotes] = useState('');

  const [paymentSplits, setPaymentSplits] = useState<PaymentSplit[]>([{ mode: 'UPI', amount: 0, reference: '' }]);
  const [saving, setSaving] = useState(false);
  const [savedInvoice, setSavedInvoice] = useState<Invoice | null>(null);
  const [printOpen, setPrintOpen] = useState(false);

  const selectedCustomer = useMemo(
    () => workspace?.customers.find((c) => c.id === customerId) || null,
    [workspace, customerId]
  );

  const filteredCustomers = useMemo(() => {
    if (!workspace) return [];
    const q = customerSearch.trim().toLowerCase();
    if (!q) return workspace.customers.slice(0, 8);
    return workspace.customers.filter((c) => c.name.toLowerCase().includes(q) || c.mobile.includes(q));
  }, [workspace, customerSearch]);

  const filteredProducts = useMemo(() => {
    if (!workspace) return [];
    const q = skuSearch.trim().toLowerCase();
    return workspace.products
      .filter((p) => (activeBranchId === 'ALL' || p.branchId === activeBranchId) && p.quantity > 0)
      .filter((p) => !q || p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q) || p.huid.toLowerCase().includes(q) || p.barcode.includes(q))
      .slice(0, 10);
  }, [workspace, activeBranchId, skuSearch]);

  const availableVouchers = useMemo(
    () => (workspace?.vouchers || []).filter((v) => v.status === 'Not Adjusted' && (!customerId || v.customerId === customerId)),
    [workspace, customerId]
  );
  const availableCreditNotes = useMemo(
    () => (workspace?.creditNotes || []).filter((c) => c.remainingAmount > 0 && (!customerId || c.customerId === customerId)),
    [workspace, customerId]
  );
  const availableAdvances = useMemo(
    () => (workspace?.advances || []).filter((a) => a.status === 'Active' && (!customerId || a.customerId === customerId)),
    [workspace, customerId]
  );

  const selectedVoucher = availableVouchers.find((v) => v.id === oldMetalVoucherId) || null;
  const selectedCreditNote = availableCreditNotes.find((c) => c.id === creditNoteId) || null;
  const selectedAdvance = availableAdvances.find((a) => a.id === advanceId) || null;

  const totals = useMemo(() => {
    if (!workspace) return null;
    return calculateInvoiceTotals({
      lines,
      billDiscount,
      otherCharges,
      oldMetalDirectDeduction,
      oldMetalVoucherDeduction: selectedVoucher?.amount || 0,
      creditNoteDeduction: selectedCreditNote?.remainingAmount || 0,
      advanceDeduction: selectedAdvance?.amount || 0,
      taxMode,
      taxConfig: workspace.settings.taxConfig,
      paymentSplits,
    });
  }, [workspace, lines, billDiscount, otherCharges, oldMetalDirectDeduction, selectedVoucher, selectedCreditNote, selectedAdvance, taxMode, paymentSplits]);

  if (!workspace || !totals) return null;

  const addProductLine = (p: (typeof workspace.products)[number]) => {
    const rate = getLatestRate(p.metal, p.purity);
    setLines((prev) => [
      ...prev,
      {
        id: `ln-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        productId: p.id,
        description: `${p.name} (${p.purity})`,
        huid: p.huid,
        hsn: p.hsn || '7113',
        metal: p.metal,
        purity: p.purity,
        qty: 1,
        grossWeight: p.grossWeight,
        stoneWeight: p.stoneWeight,
        ratePerGram: rate,
        makingChargeType: p.makingChargeType,
        makingChargeValue: p.makingChargeValue,
        wastagePercent: p.wastagePercent,
        stoneCharge: p.stoneCharge,
        hallmarkCharge: p.hallmarkCharge,
        discountAmount: 0,
      },
    ]);
    setUnsavedChanges(true);
  };

  const addManualLine = () => {
    const rate = getLatestRate('Gold', '22K');
    setLines((prev) => [
      ...prev,
      {
        id: `ln-${Date.now()}`,
        productId: null,
        description: 'Custom Gold Jewellery Item',
        huid: '',
        hsn: '7113',
        metal: 'Gold',
        purity: '22K',
        qty: 1,
        grossWeight: 10.0,
        stoneWeight: 0,
        ratePerGram: rate,
        makingChargeType: 'flat_per_gram',
        makingChargeValue: 750,
        wastagePercent: 1.5,
        stoneCharge: 0,
        hallmarkCharge: workspace.settings.hallmarkChargeDefault,
        discountAmount: 0,
      },
    ]);
    setUnsavedChanges(true);
  };

  const updateLine = (id: string, patch: Partial<InvoiceLineInput>) => {
    setLines((prev) =>
      prev.map((l) => {
        if (l.id !== id) return l;
        const next = { ...l, ...patch };
        if (patch.metal || patch.purity) {
          next.ratePerGram = getLatestRate(next.metal, next.purity) || next.ratePerGram;
        }
        return next;
      })
    );
    setUnsavedChanges(true);
  };

  const handleCreateInlineCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ id: string }>('/api/v1/customers', {
        method: 'POST',
        body: JSON.stringify({
          branchId: activeBranchId === 'ALL' ? 'br-main' : activeBranchId,
          name: newCustName,
          mobile: newCustMobile,
        }),
      });
      await refreshWorkspace();
      setCustomerId(res.id);
      setInlineCustomerOpen(false);
      setNewCustName('');
      setNewCustMobile('');
      notify('success', 'Customer created and selected for billing.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to create customer');
    }
  };

  const handleSaveBill = async (docType: 'Tax Invoice' | 'Estimate') => {
    if (lines.length === 0) {
      notify('error', 'Add at least one jewellery line item before saving.');
      setTab('items');
      return;
    }
    setSaving(true);
    try {
      const res = await apiRequest<{ invoice?: Invoice; queuedOffline?: boolean }>('/api/v1/invoices', {
        method: 'POST',
        queueIfOffline: true,
        body: JSON.stringify({
          branchId: activeBranchId === 'ALL' ? 'br-main' : activeBranchId,
          documentType: docType,
          customerId: selectedCustomer?.id || null,
          customerName: selectedCustomer?.name || 'Walk-in Customer',
          customerMobile: selectedCustomer?.mobile || '',
          taxMode,
          lines,
          billDiscount,
          otherCharges,
          oldMetalDirectDeduction,
          oldMetalVoucherId: oldMetalVoucherId || null,
          creditNoteId: creditNoteId || null,
          advanceId: advanceId || null,
          paymentSplits: docType === 'Estimate' ? [] : paymentSplits.filter((p) => p.amount > 0),
          notes,
        }),
      });
      await refreshWorkspace();
      setUnsavedChanges(false);
      if (res.invoice) {
        setSavedInvoice(res.invoice);
        notify('success', `${docType} ${res.invoice.invoiceNumber} saved (${formatINR(res.invoice.grandTotal)}).`);
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to save bill');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Billing Header & Step Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedTabs
          active={tab}
          onChange={setTab}
          tabs={[
            { id: 'customer', label: '1. Customer' },
            { id: 'items', label: '2. Items', count: lines.length },
            { id: 'exchange', label: '3. Exchange/Credit' },
            { id: 'charges', label: '4. Charges & Tax' },
            { id: 'payment', label: '5. Payment' },
            { id: 'preview', label: '6. Preview' },
          ]}
        />
        <div className="flex items-center gap-2 font-mono tabular-nums text-sm">
          <span className="text-xs font-sans text-stone-500">Grand Total:</span>
          <span className="font-bold text-amber-800 dark:text-amber-400">{formatINR(totals.grandTotal)}</span>
        </div>
      </div>

      {/* Tab 1: Customer */}
      {tab === 'customer' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">Select Customer</h2>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setCustomerId('');
                    notify('info', 'Walk-in customer selected.');
                    setTab('items');
                  }}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 hover:bg-stone-50 dark:hover:bg-stone-800 cursor-pointer"
                >
                  Walk-in Customer
                </button>
                <button
                  type="button"
                  onClick={() => setInlineCustomerOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-amber-700 text-white hover:bg-amber-800 cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>New Customer</span>
                </button>
              </div>
            </div>

            {inlineCustomerOpen && (
              <form onSubmit={handleCreateInlineCustomer} className="p-3.5 rounded-lg bg-stone-50 dark:bg-stone-800/60 border border-stone-200 dark:border-stone-700 space-y-2.5">
                <div className="text-xs font-semibold">Quick Add Customer</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    required
                    type="text"
                    placeholder="Full Name"
                    value={newCustName}
                    onChange={(e) => setNewCustName(e.target.value)}
                    className="px-3 py-2 text-xs rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900"
                  />
                  <input
                    required
                    type="tel"
                    placeholder="Mobile Number"
                    value={newCustMobile}
                    onChange={(e) => setNewCustMobile(e.target.value)}
                    className="px-3 py-2 text-xs rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900"
                  />
                </div>
                <button type="submit" className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-stone-900 text-white cursor-pointer">
                  Save & Select
                </button>
              </form>
            )}

            <div className="relative">
              <Search className="w-4 h-4 text-stone-400 absolute left-3 top-2.5" />
              <input
                type="search"
                value={customerSearch}
                onChange={(e) => setCustomerSearch(e.target.value)}
                placeholder="Search customer by name or mobile..."
                className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800"
              />
            </div>

            <div className="divide-y divide-stone-100 dark:divide-stone-800 max-h-64 overflow-y-auto">
              {filteredCustomers.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setCustomerId(c.id);
                    setTab('items');
                  }}
                  className={`w-full py-2.5 px-2 text-left flex items-center justify-between rounded-lg cursor-pointer ${
                    customerId === c.id ? 'bg-amber-50 dark:bg-amber-950/40' : 'hover:bg-stone-50 dark:hover:bg-stone-800/50'
                  }`}
                >
                  <div>
                    <div className="text-xs font-semibold">{c.name}</div>
                    <div className="text-[11px] font-mono text-stone-500">{c.mobile} · {c.address || 'Mumbai'}</div>
                  </div>
                  <span className="text-xs text-amber-700 dark:text-amber-400 font-medium">
                    {customerId === c.id ? 'Selected' : 'Select'}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 space-y-3">
            <h2 className="text-sm font-semibold">Selected Customer Summary</h2>
            <div className="p-4 rounded-lg bg-stone-50 dark:bg-stone-800/50 border border-stone-200 dark:border-stone-700 text-xs space-y-1.5">
              <div className="text-sm font-semibold">{selectedCustomer ? selectedCustomer.name : 'Walk-in Customer'}</div>
              <div className="font-mono text-stone-500">Mobile: {selectedCustomer?.mobile || 'Not captured'}</div>
              <div className="text-stone-500">GSTIN: {selectedCustomer?.gstin || 'Unregistered / B2C'}</div>
              <div className="text-stone-500">
                Available Vouchers: {availableVouchers.length} · Active Credit Notes: {availableCreditNotes.length} · Active Advances: {availableAdvances.length}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setTab('items')}
              className="px-4 py-2.5 text-xs font-semibold rounded-lg bg-amber-700 text-white hover:bg-amber-800 cursor-pointer"
            >
              Continue to Items
            </button>
          </div>
        </div>
      )}

      {/* Tab 2: Items */}
      {tab === 'items' && (
        <div className="space-y-4">
          <div className="p-4 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="w-4 h-4 text-stone-400 absolute left-3 top-2.5" />
                <input
                  type="search"
                  value={skuSearch}
                  onChange={(e) => setSkuSearch(e.target.value)}
                  placeholder="Scan Barcode / Search SKU, HUID, or Jewellery Name..."
                  className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800"
                />
              </div>
              <button
                type="button"
                onClick={addManualLine}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-stone-300 dark:border-stone-700 hover:bg-stone-50 dark:hover:bg-stone-800 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Manual Line</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
              {filteredProducts.slice(0, 5).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => addProductLine(p)}
                  className="p-2.5 rounded-lg border border-stone-200 dark:border-stone-800 hover:border-amber-600 text-left transition-colors cursor-pointer bg-stone-50/50 dark:bg-stone-800/40"
                >
                  <div className="text-xs font-semibold truncate">{p.name}</div>
                  <div className="text-[11px] font-mono text-stone-500 mt-0.5">
                    {p.sku} · {p.purity} · {formatWeight(p.netWeight)}
                  </div>
                  <div className="text-[11px] text-amber-700 dark:text-amber-400 font-medium mt-1">
                    + Add (Stock: {p.quantity})
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Line Items Editor */}
          <div className="p-4 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 space-y-3">
            <h2 className="text-sm font-semibold">Bill Line Items ({lines.length})</h2>
            {lines.length === 0 ? (
              <p className="text-xs text-stone-500 py-4">Select an inventory piece above or add a manual line item.</p>
            ) : (
              <div className="space-y-3">
                {totals.calculatedLines.map((cl, idx) => (
                  <div key={cl.id} className="p-3.5 rounded-lg border border-stone-200 dark:border-stone-800 bg-stone-50/40 dark:bg-stone-800/30 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                        <span className="text-xs font-mono text-stone-400">#{idx + 1}</span>
                        <input
                          type="text"
                          value={cl.description}
                          onChange={(e) => updateLine(cl.id, { description: e.target.value })}
                          className="flex-1 px-2.5 py-1.5 text-xs font-semibold rounded border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900"
                        />
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-xs font-mono font-bold tabular-nums text-amber-800 dark:text-amber-400">
                          {formatINR(cl.taxableValue)}
                        </span>
                        <button
                          type="button"
                          aria-label={`Remove line ${idx + 1}`}
                          onClick={() => setLines((prev) => prev.filter((x) => x.id !== cl.id))}
                          className="p-1.5 text-red-600 hover:bg-red-50 rounded cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2 text-xs">
                      <label className="space-y-1">
                        <span className="text-[10px] text-stone-500">HUID</span>
                        <input
                          type="text"
                          value={cl.huid}
                          onChange={(e) => updateLine(cl.id, { huid: e.target.value })}
                          className="w-full px-2 py-1 rounded border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 font-mono"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-[10px] text-stone-500">Metal</span>
                        <select
                          value={cl.metal}
                          onChange={(e) => updateLine(cl.id, { metal: e.target.value as MetalType })}
                          className="w-full px-2 py-1 rounded border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900"
                        >
                          <option value="Gold">Gold</option>
                          <option value="Silver">Silver</option>
                          <option value="Platinum">Platinum</option>
                        </select>
                      </label>
                      <label className="space-y-1">
                        <span className="text-[10px] text-stone-500">Purity</span>
                        <select
                          value={cl.purity}
                          onChange={(e) => updateLine(cl.id, { purity: e.target.value as PurityCode })}
                          className="w-full px-2 py-1 rounded border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900"
                        >
                          <option value="24K">24K</option>
                          <option value="22K">22K</option>
                          <option value="18K">18K</option>
                          <option value="14K">14K</option>
                          <option value="999">999</option>
                          <option value="925">925</option>
                          <option value="950">950</option>
                        </select>
                      </label>
                      <label className="space-y-1">
                        <span className="text-[10px] text-stone-500">Gross Wt (g)</span>
                        <input
                          type="number"
                          step="0.001"
                          value={cl.grossWeight}
                          onChange={(e) => updateLine(cl.id, { grossWeight: Number(e.target.value) })}
                          className="w-full px-2 py-1 rounded border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 font-mono"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-[10px] text-stone-500">Less/Stone (g)</span>
                        <input
                          type="number"
                          step="0.001"
                          value={cl.stoneWeight}
                          onChange={(e) => updateLine(cl.id, { stoneWeight: Number(e.target.value) })}
                          className="w-full px-2 py-1 rounded border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 font-mono"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-[10px] text-stone-500">Rate / g (₹)</span>
                        <input
                          type="number"
                          value={cl.ratePerGram}
                          onChange={(e) => updateLine(cl.id, { ratePerGram: Number(e.target.value) })}
                          className="w-full px-2 py-1 rounded border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 font-mono"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-[10px] text-stone-500">Making Type</span>
                        <select
                          value={cl.makingChargeType}
                          onChange={(e) => updateLine(cl.id, { makingChargeType: e.target.value as MakingChargeType })}
                          className="w-full px-2 py-1 rounded border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900"
                        >
                          <option value="flat_per_gram">₹ / gm</option>
                          <option value="percentage">% of Metal</option>
                          <option value="fixed">Fixed ₹</option>
                        </select>
                      </label>
                      <label className="space-y-1">
                        <span className="text-[10px] text-stone-500">Making Val</span>
                        <input
                          type="number"
                          value={cl.makingChargeValue}
                          onChange={(e) => updateLine(cl.id, { makingChargeValue: Number(e.target.value) })}
                          className="w-full px-2 py-1 rounded border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 font-mono"
                        />
                      </label>
                    </div>
                    <div className="flex flex-wrap items-center gap-4 text-[11px] font-mono text-stone-500 pt-1">
                      <span>Net Wt: {formatWeight(cl.netWeight)}</span>
                      <span>Metal Val: {formatINR(cl.metalValue)}</span>
                      <span>Making: {formatINR(cl.makingChargeAmount)}</span>
                      <span>Stone: {formatINR(cl.stoneCharge)}</span>
                      <span>Hallmark: {formatINR(cl.hallmarkCharge)}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setTab('exchange')}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-amber-700 text-white hover:bg-amber-800 cursor-pointer"
              >
                Next: Exchange & Credits
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Tab 3: Exchange / Credit */}
      {tab === 'exchange' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 space-y-3">
            <h3 className="text-sm font-semibold">Old-Metal Purchase Voucher</h3>
            <select
              aria-label="Select Old-Metal Voucher"
              value={oldMetalVoucherId}
              onChange={(e) => setOldMetalVoucherId(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800"
            >
              <option value="">-- None Selected --</option>
              {availableVouchers.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.voucherNumber} · {v.customerName} · {formatINR(v.amount)}
                </option>
              ))}
            </select>
            <label className="block space-y-1 text-xs">
              <span className="text-stone-500">Or Direct Old-Gold Exchange Value (₹)</span>
              <input
                type="number"
                value={oldMetalDirectDeduction}
                onChange={(e) => setOldMetalDirectDeduction(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono"
              />
            </label>
          </div>

          <div className="p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 space-y-3">
            <h3 className="text-sm font-semibold">Apply Customer Credit Note</h3>
            <select
              aria-label="Select Credit Note"
              value={creditNoteId}
              onChange={(e) => setCreditNoteId(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800"
            >
              <option value="">-- None Selected --</option>
              {availableCreditNotes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.creditNoteNumber} · {c.customerName} · {formatINR(c.remainingAmount)}
                </option>
              ))}
            </select>
          </div>

          <div className="p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 space-y-3">
            <h3 className="text-sm font-semibold">Deduct Order Advance</h3>
            <select
              aria-label="Select Advance Receipt"
              value={advanceId}
              onChange={(e) => setAdvanceId(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800"
            >
              <option value="">-- None Selected --</option>
              {availableAdvances.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.receiptNumber} · {a.customerName} · {formatINR(a.amount)}
                </option>
              ))}
            </select>
            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setTab('charges')}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-amber-700 text-white hover:bg-amber-800 cursor-pointer"
              >
                Next: Charges & Tax
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Tab 4: Charges & Tax */}
      {tab === 'charges' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 space-y-3 text-xs">
            <h3 className="text-sm font-semibold">GST & Bill Adjustments</h3>
            <label className="block space-y-1">
              <span className="text-stone-500">GST Tax Mode</span>
              <select
                value={taxMode}
                onChange={(e) => setTaxMode(e.target.value as TaxMode)}
                className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800"
              >
                <option value="intra_cgst_sgst">Intra-State (CGST {workspace.settings.taxConfig.cgstPercent}% + SGST {workspace.settings.taxConfig.sgstPercent}%)</option>
                <option value="inter_igst">Inter-State (IGST {workspace.settings.taxConfig.igstPercent}%)</option>
                <option value="exempt">Exempt / Non-GST</option>
              </select>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-stone-500">Bill Discount (₹)</span>
                <input
                  type="number"
                  value={billDiscount}
                  onChange={(e) => setBillDiscount(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-stone-500">Other / Courier Charges (₹)</span>
                <input
                  type="number"
                  value={otherCharges}
                  onChange={(e) => setOtherCharges(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono"
                />
              </label>
            </div>
            <label className="block space-y-1">
              <span className="text-stone-500">Invoice Notes</span>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800"
              />
            </label>
          </div>

          <div className="p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 space-y-2 text-xs font-mono tabular-nums">
            <h3 className="text-sm font-sans font-semibold mb-3">Calculation Breakdown</h3>
            <div className="flex justify-between"><span>Metal & Wastage</span><span>{formatINR(totals.metalTotal)}</span></div>
            <div className="flex justify-between"><span>Making Charges</span><span>{formatINR(totals.makingTotal)}</span></div>
            <div className="flex justify-between"><span>Stone & Hallmark</span><span>{formatINR(totals.stoneTotal + totals.hallmarkTotal)}</span></div>
            <div className="flex justify-between"><span>Other Charges</span><span>{formatINR(otherCharges)}</span></div>
            <div className="flex justify-between text-red-600"><span>Bill Discount + Old Metal</span><span>-{formatINR(billDiscount + oldMetalDirectDeduction + (selectedVoucher?.amount || 0))}</span></div>
            <div className="flex justify-between pt-2 border-t border-stone-200 dark:border-stone-800 font-semibold"><span>Taxable Value</span><span>{formatINR(totals.taxableAmount)}</span></div>
            <div className="flex justify-between"><span>CGST + SGST / IGST</span><span>{formatINR(totals.gstTotal)}</span></div>
            <div className="flex justify-between"><span>Round Off</span><span>{totals.roundOff.toFixed(2)}</span></div>
            <div className="flex justify-between pt-2 border-t border-stone-200 dark:border-stone-800 text-base font-bold text-amber-800 dark:text-amber-400">
              <span>Grand Total</span><span>{formatINR(totals.grandTotal)}</span>
            </div>
            <div className="pt-3 flex justify-end">
              <button
                type="button"
                onClick={() => {
                  if (paymentSplits.length === 1 && paymentSplits[0].amount === 0) {
                    const netDue = Math.max(0, totals.grandTotal - (selectedCreditNote?.remainingAmount || 0) - (selectedAdvance?.amount || 0));
                    setPaymentSplits([{ mode: 'UPI', amount: netDue, reference: '' }]);
                  }
                  setTab('payment');
                }}
                className="px-4 py-2 font-sans text-xs font-semibold rounded-lg bg-amber-700 text-white hover:bg-amber-800 cursor-pointer"
              >
                Next: Payment
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Tab 5: Payment */}
      {tab === 'payment' && (
        <div className="p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">Split Payment Collection</h3>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setPaymentSplits([
                    {
                      mode: 'UPI',
                      amount: Math.max(0, totals.grandTotal - (selectedCreditNote?.remainingAmount || 0) - (selectedAdvance?.amount || 0)),
                      reference: '',
                    },
                  ])
                }
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 cursor-pointer"
              >
                Fill Full Balance
              </button>
              <button
                type="button"
                onClick={() => setPaymentSplits((p) => [...p, { mode: 'Cash', amount: 0, reference: '' }])}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-stone-900 dark:bg-stone-700 text-white cursor-pointer"
              >
                + Split Mode
              </button>
            </div>
          </div>

          <div className="space-y-2.5">
            {paymentSplits.map((sp, i) => (
              <div key={i} className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-center">
                <select
                  value={sp.mode}
                  onChange={(e) =>
                    setPaymentSplits((prev) => prev.map((x, idx) => (idx === i ? { ...x, mode: e.target.value as PaymentMode } : x)))
                  }
                  className="px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800"
                >
                  <option value="Cash">Cash</option>
                  <option value="UPI">UPI</option>
                  <option value="Card">Card</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="Cheque">Cheque</option>
                </select>
                <input
                  type="number"
                  value={sp.amount}
                  onChange={(e) =>
                    setPaymentSplits((prev) => prev.map((x, idx) => (idx === i ? { ...x, amount: Number(e.target.value) } : x)))
                  }
                  placeholder="Amount ₹"
                  className="px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono"
                />
                <input
                  type="text"
                  value={sp.reference || ''}
                  onChange={(e) =>
                    setPaymentSplits((prev) => prev.map((x, idx) => (idx === i ? { ...x, reference: e.target.value } : x)))
                  }
                  placeholder="Txn / UTR / Card Ref"
                  className="px-3 py-2 text-xs rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono"
                />
                <button
                  type="button"
                  onClick={() => setPaymentSplits((prev) => prev.filter((_, idx) => idx !== i))}
                  className="px-3 py-2 text-xs text-red-600 hover:bg-red-50 rounded-lg cursor-pointer text-left sm:text-center"
                >
                  Remove
                </button>
              </div>
            ))}
          </div>

          <div className="pt-3 border-t border-stone-200 dark:border-stone-800 flex flex-wrap items-center justify-between gap-4 font-mono tabular-nums text-xs">
            <div className="space-x-4">
              <span>Grand Total: <strong>{formatINR(totals.grandTotal)}</strong></span>
              <span>Cash/Tender Paid: <strong className="text-emerald-700">{formatINR(totals.paidAmount)}</strong></span>
              <span>Balance Due: <strong className="text-red-700">{formatINR(totals.balanceDue)}</strong></span>
            </div>
            <button
              type="button"
              onClick={() => setTab('preview')}
              className="font-sans px-4 py-2 text-xs font-semibold rounded-lg bg-amber-700 text-white hover:bg-amber-800 cursor-pointer"
            >
              Review & Finalize
            </button>
          </div>
        </div>
      )}

      {/* Tab 6: Preview & Finalize */}
      {tab === 'preview' && (
        <div className="p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold">Invoice Review & Finalization</h3>
              <p className="text-xs text-stone-500">
                Customer: {selectedCustomer ? `${selectedCustomer.name} (${selectedCustomer.mobile})` : 'Walk-in Customer'} · {lines.length} item(s)
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {!savedInvoice ? (
                <>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleSaveBill('Estimate')}
                    className="px-4 py-2.5 text-xs font-semibold rounded-lg border border-stone-300 dark:border-stone-700 hover:bg-stone-50 dark:hover:bg-stone-800 cursor-pointer"
                  >
                    Save Estimate (Draft)
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleSaveBill('Tax Invoice')}
                    className="px-5 py-2.5 text-xs font-semibold rounded-lg bg-amber-700 text-white hover:bg-amber-800 cursor-pointer"
                  >
                    {saving ? 'Finalizing...' : 'Finalize Tax Invoice'}
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setPrintOpen(true)}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold rounded-lg bg-stone-900 text-white hover:bg-stone-800 cursor-pointer"
                  >
                    <Printer className="w-4 h-4" />
                    <span>Print / PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/billing')}
                    className="px-4 py-2.5 text-xs font-semibold rounded-lg border border-stone-300 dark:border-stone-700 cursor-pointer"
                  >
                    Go to Bills List
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="overflow-x-auto border border-stone-200 dark:border-stone-800 rounded-lg">
            <table className="w-full text-xs">
              <thead className="bg-stone-50 dark:bg-stone-800/50 text-stone-500">
                <tr className="text-left">
                  <th className="p-2.5">Description</th>
                  <th className="p-2.5 text-right">Net Wt</th>
                  <th className="p-2.5 text-right">Rate/g</th>
                  <th className="p-2.5 text-right">Making</th>
                  <th className="p-2.5 text-right">Taxable</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                {totals.calculatedLines.map((l) => (
                  <tr key={l.id}>
                    <td className="p-2.5 font-medium">{l.description}</td>
                    <td className="p-2.5 text-right font-mono tabular-nums">{formatWeight(l.netWeight)}</td>
                    <td className="p-2.5 text-right font-mono tabular-nums">{formatINR(l.ratePerGram)}</td>
                    <td className="p-2.5 text-right font-mono tabular-nums">{formatINR(l.makingChargeAmount)}</td>
                    <td className="p-2.5 text-right font-mono tabular-nums font-semibold">{formatINR(l.taxableValue)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono tabular-nums pt-2">
            <div className="p-3 rounded-lg bg-stone-50 dark:bg-stone-800/40">
              <div className="font-sans text-stone-500">Taxable</div>
              <div className="font-bold mt-0.5">{formatINR(totals.taxableAmount)}</div>
            </div>
            <div className="p-3 rounded-lg bg-stone-50 dark:bg-stone-800/40">
              <div className="font-sans text-stone-500">GST</div>
              <div className="font-bold mt-0.5">{formatINR(totals.gstTotal)}</div>
            </div>
            <div className="p-3 rounded-lg bg-stone-50 dark:bg-stone-800/40">
              <div className="font-sans text-stone-500">Grand Total</div>
              <div className="font-bold text-amber-800 dark:text-amber-400 mt-0.5">{formatINR(totals.grandTotal)}</div>
            </div>
            <div className="p-3 rounded-lg bg-stone-50 dark:bg-stone-800/40">
              <div className="font-sans text-stone-500">Balance Due</div>
              <div className="font-bold text-red-700 mt-0.5">{formatINR(totals.balanceDue)}</div>
            </div>
          </div>
        </div>
      )}

      {savedInvoice && (
        <PrintPreviewModal
          open={printOpen}
          onClose={() => setPrintOpen(false)}
          settings={workspace.settings}
          invoice={savedInvoice}
        />
      )}
    </div>
  );
};
