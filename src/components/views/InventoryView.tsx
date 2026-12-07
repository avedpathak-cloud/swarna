import React, { useMemo, useState } from 'react';
import { ArrowRightLeft, Plus, Printer, QrCode } from 'lucide-react';
import { useErp } from '../../context/ErpContext';
import { formatINR, formatWeight } from '../../lib/erpMath';
import type { MakingChargeType, MetalType, Product, PurityCode } from '../../lib/types';
import { getStatusTone, ModalDialog, SegmentedTabs, StatusText } from '../ui/Primitives';

type InvTab = 'products' | 'categories' | 'movements' | 'stock_count' | 'low_stock' | 'tags';

export const InventoryView: React.FC = () => {
  const { workspace, activeBranchId, globalSearch, apiRequest, refreshWorkspace, notify, getLatestRate } = useErp();

  const [tab, setTab] = useState<InvTab>('products');
  const [addOpen, setAddOpen] = useState(false);
  const [adjustProd, setAdjustProd] = useState<Product | null>(null);
  const [adjustType, setAdjustType] = useState<'Adjustment' | 'Transfer'>('Adjustment');
  const [adjustQty, setAdjustQty] = useState(1);
  const [adjustVault, setAdjustVault] = useState('Main Counter');
  const [adjustReason, setAdjustReason] = useState('');

  // Physical Stock Count state
  const [counts, setCounts] = useState<Record<string, number>>({});

  // New Product form
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Ring');
  const [sku, setSku] = useState('');
  const [huid, setHuid] = useState('');
  const [metal, setMetal] = useState<MetalType>('Gold');
  const [purity, setPurity] = useState<PurityCode>('22K');
  const [grossWeight, setGrossWeight] = useState(8.5);
  const [stoneWeight, setStoneWeight] = useState(0);
  const [makingChargeType, setMakingChargeType] = useState<MakingChargeType>('flat_per_gram');
  const [makingChargeValue, setMakingChargeValue] = useState(800);
  const [quantity, setQuantity] = useState(1);
  const [vaultLocation, setVaultLocation] = useState('Main Counter');
  const [imageUrl, setImageUrl] = useState('');

  // New Category
  const [catName, setCatName] = useState('');
  const [catHsn, setCatHsn] = useState('7113');

  const products = useMemo(() => {
    if (!workspace) return [];
    const q = globalSearch.trim().toLowerCase();
    return workspace.products.filter((p) => {
      if (activeBranchId !== 'ALL' && p.branchId !== activeBranchId) return false;
      if (q && !p.name.toLowerCase().includes(q) && !p.sku.toLowerCase().includes(q) && !p.huid.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [workspace, activeBranchId, globalSearch]);

  if (!workspace) return null;

  const lowStockItems = products.filter((p) => p.quantity <= p.lowStockThreshold);

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const r = new FileReader();
    r.onload = () => setImageUrl(String(r.result || ''));
    r.readAsDataURL(file);
  };

  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/v1/products', {
        method: 'POST',
        body: JSON.stringify({
          branchId: activeBranchId === 'ALL' ? 'br-main' : activeBranchId,
          name,
          category,
          sku: sku || `SW-${Math.floor(1000 + Math.random() * 9000)}`,
          huid,
          metal,
          purity,
          grossWeight,
          stoneWeight,
          makingChargeType,
          makingChargeValue,
          quantity,
          vaultLocation,
          imageUrl,
        }),
      });
      await refreshWorkspace();
      setAddOpen(false);
      setName('');
      setSku('');
      setHuid('');
      notify('success', 'Jewellery item added to inventory.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Product creation failed');
    }
  };

  const handleStockAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustProd) return;
    try {
      await apiRequest('/api/v1/stock-movements', {
        method: 'POST',
        body: JSON.stringify({
          productId: adjustProd.id,
          movementType: adjustType,
          qtyDelta: adjustQty,
          toLocation: adjustVault,
          reason: adjustReason || `${adjustType} via Inventory Desk`,
        }),
      });
      await refreshWorkspace();
      setAdjustProd(null);
      notify('success', 'Stock ledger updated.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Stock adjustment failed');
    }
  };

  const handlePostCountVariance = async (p: Product) => {
    const physical = counts[p.id] ?? p.quantity;
    const delta = physical - p.quantity;
    if (delta === 0) return;
    try {
      await apiRequest('/api/v1/stock-movements', {
        method: 'POST',
        body: JSON.stringify({
          productId: p.id,
          movementType: 'Stock Count',
          qtyDelta: delta,
          reason: `Physical audit count (${p.quantity} -> ${physical})`,
        }),
      });
      await refreshWorkspace();
      notify('success', `Stock count variance posted for ${p.sku}.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Count post failed');
    }
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/v1/categories', {
        method: 'POST',
        body: JSON.stringify({ name: catName, hsn: catHsn }),
      });
      await refreshWorkspace();
      setCatName('');
      notify('success', 'Category added.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Category failed');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedTabs
          active={tab}
          onChange={setTab}
          tabs={[
            { id: 'products', label: 'Products', count: products.length },
            { id: 'categories', label: 'Categories', count: workspace.categories.length },
            { id: 'movements', label: 'Stock Movements', count: workspace.stockMovements.length },
            { id: 'stock_count', label: 'Stock Count' },
            { id: 'low_stock', label: 'Low Stock', count: lowStockItems.length },
            { id: 'tags', label: 'Tags' },
          ]}
        />
        <button
          type="button"
          onClick={() => setAddOpen(true)}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-amber-700 text-white hover:bg-amber-800 cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          <span>Add Product</span>
        </button>
      </div>

      {tab === 'products' && (
        <div className="rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-stone-200 dark:border-stone-800 text-left text-stone-500">
                <th className="p-3">SKU / HUID</th>
                <th className="p-3">Product Name</th>
                <th className="p-3">Metal & Purity</th>
                <th className="p-3 text-right">Gross / Net Wt</th>
                <th className="p-3">Vault</th>
                <th className="p-3 text-right">Qty</th>
                <th className="p-3 text-right">Est. Value</th>
                <th className="p-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
              {products.map((p) => (
                <tr key={p.id}>
                  <td className="p-3 font-mono">
                    <div className="font-semibold text-amber-800 dark:text-amber-400">{p.sku}</div>
                    <div className="text-[10px] text-stone-500">{p.huid || p.barcode}</div>
                  </td>
                  <td className="p-3">
                    <div className="font-medium">{p.name}</div>
                    <div className="text-[11px] text-stone-500">{p.category}</div>
                  </td>
                  <td className="p-3">{p.metal} {p.purity}</td>
                  <td className="p-3 text-right font-mono tabular-nums">
                    {formatWeight(p.grossWeight)} / <strong>{formatWeight(p.netWeight)}</strong>
                  </td>
                  <td className="p-3">{p.vaultLocation}</td>
                  <td className="p-3 text-right font-mono tabular-nums font-semibold">
                    <StatusText status={String(p.quantity)} tone={p.quantity <= p.lowStockThreshold ? 'danger' : 'success'} />
                  </td>
                  <td className="p-3 text-right font-mono tabular-nums">
                    {formatINR(p.netWeight * getLatestRate(p.metal, p.purity) * Math.max(1, p.quantity))}
                  </td>
                  <td className="p-3 text-right">
                    <button
                      type="button"
                      onClick={() => {
                        setAdjustProd(p);
                        setAdjustVault(p.vaultLocation);
                        setAdjustQty(0);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-stone-200 dark:border-stone-700 hover:bg-stone-50 dark:hover:bg-stone-800 cursor-pointer"
                    >
                      <ArrowRightLeft className="w-3 h-3" />
                      <span>Adjust</span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'categories' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
          <form onSubmit={handleCreateCategory} className="p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 space-y-3 h-fit">
            <h3 className="text-sm font-semibold">Add Category</h3>
            <input required placeholder="Category Name (e.g. Pendant)" value={catName} onChange={(e) => setCatName(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800" />
            <input placeholder="HSN Code (7113)" value={catHsn} onChange={(e) => setCatHsn(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
            <button type="submit" className="px-4 py-2 rounded-lg bg-amber-700 text-white font-semibold cursor-pointer">Save Category</button>
          </form>
          <div className="lg:col-span-2 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-stone-200 dark:border-stone-800 text-left text-stone-500">
                  <th className="p-3">Category</th>
                  <th className="p-3">HSN</th>
                  <th className="p-3">Default Making</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                {workspace.categories.map((c) => (
                  <tr key={c.id}>
                    <td className="p-3 font-semibold">{c.name}</td>
                    <td className="p-3 font-mono">{c.hsn}</td>
                    <td className="p-3 font-mono">{c.defaultMakingType}: {c.defaultMakingValue}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'movements' && (
        <div className="rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-stone-200 dark:border-stone-800 text-left text-stone-500">
                <th className="p-3">Date</th>
                <th className="p-3">Product / SKU</th>
                <th className="p-3">Type</th>
                <th className="p-3 text-right">Qty Delta</th>
                <th className="p-3 text-right">Wt Delta</th>
                <th className="p-3">Locations</th>
                <th className="p-3">Reason / Actor</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
              {workspace.stockMovements.map((m) => (
                <tr key={m.id}>
                  <td className="p-3 font-mono text-stone-500">{new Date(m.createdAt).toLocaleDateString('en-IN')}</td>
                  <td className="p-3 font-medium">{m.productName} <span className="font-mono text-stone-500">{m.sku}</span></td>
                  <td className="p-3"><StatusText status={m.movementType} tone={getStatusTone(m.movementType)} /></td>
                  <td className="p-3 text-right font-mono tabular-nums font-semibold">{m.qtyDelta > 0 ? `+${m.qtyDelta}` : m.qtyDelta}</td>
                  <td className="p-3 text-right font-mono tabular-nums">{formatWeight(m.weightDelta)}</td>
                  <td className="p-3 text-stone-500">{m.fromLocation || '-'} → {m.toLocation || '-'}</td>
                  <td className="p-3 text-stone-500">{m.reason} · {m.actor}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'stock_count' && (
        <div className="rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-stone-200 dark:border-stone-800 text-left text-stone-500">
                <th className="p-3">SKU</th>
                <th className="p-3">Item</th>
                <th className="p-3">Vault</th>
                <th className="p-3 text-right">System Qty</th>
                <th className="p-3 text-right">Physical Count</th>
                <th className="p-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
              {products.map((p) => {
                const phys = counts[p.id] ?? p.quantity;
                const diff = phys - p.quantity;
                return (
                  <tr key={p.id}>
                    <td className="p-3 font-mono">{p.sku}</td>
                    <td className="p-3 font-medium">{p.name}</td>
                    <td className="p-3">{p.vaultLocation}</td>
                    <td className="p-3 text-right font-mono">{p.quantity}</td>
                    <td className="p-3 text-right">
                      <input
                        type="number"
                        min={0}
                        value={phys}
                        onChange={(e) => setCounts((prev) => ({ ...prev, [p.id]: Number(e.target.value) }))}
                        className="w-20 px-2 py-1 text-right font-mono rounded border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-800"
                      />
                    </td>
                    <td className="p-3 text-right">
                      <button
                        type="button"
                        disabled={diff === 0}
                        onClick={() => handlePostCountVariance(p)}
                        className="px-3 py-1 rounded text-xs font-semibold bg-amber-700 text-white disabled:opacity-40 cursor-pointer"
                      >
                        {diff === 0 ? 'Matched' : `Post Variance (${diff > 0 ? `+${diff}` : diff})`}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'low_stock' && (
        <div className="rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-stone-200 dark:border-stone-800 text-left text-stone-500">
                <th className="p-3">SKU</th>
                <th className="p-3">Product</th>
                <th className="p-3">Vault</th>
                <th className="p-3 text-right">On Hand</th>
                <th className="p-3 text-right">Threshold</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
              {lowStockItems.map((p) => (
                <tr key={p.id}>
                  <td className="p-3 font-mono">{p.sku}</td>
                  <td className="p-3 font-medium">{p.name}</td>
                  <td className="p-3">{p.vaultLocation}</td>
                  <td className="p-3 text-right font-mono text-red-700 font-bold">{p.quantity}</td>
                  <td className="p-3 text-right font-mono">{p.lowStockThreshold}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'tags' && (
        <div className="space-y-4">
          <div className="flex justify-end no-print">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-stone-900 text-white cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>Print Jewellery Tags</span>
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {products.map((p) => (
              <div key={p.id} className="p-3.5 rounded-lg bg-white text-stone-900 border border-stone-300 flex items-center justify-between gap-2 text-[11px] font-mono">
                <div className="min-w-0">
                  <div className="font-sans font-bold truncate">{p.name}</div>
                  <div>{p.sku} · {p.metal} {p.purity}</div>
                  <div>G: {formatWeight(p.grossWeight)} · N: {formatWeight(p.netWeight)}</div>
                  <div>HUID: {p.huid || 'N/A'}</div>
                </div>
                <QrCode className="w-9 h-9 text-stone-800 shrink-0" />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Add Product Modal */}
      <ModalDialog open={addOpen} title="Add Jewellery Product" onClose={() => setAddOpen(false)}>
        <form onSubmit={handleCreateProduct} className="space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="text-stone-500">Product Name</span>
              <input required value={name} onChange={(e) => setName(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800" />
            </label>
            <label className="space-y-1">
              <span className="text-stone-500">Category</span>
              <select value={category} onChange={(e) => setCategory(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800">
                {workspace.categories.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-stone-500">SKU</span>
              <input required value={sku} onChange={(e) => setSku(e.target.value)} placeholder="SW-RG-201" className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
            </label>
            <label className="space-y-1">
              <span className="text-stone-500">BIS HUID</span>
              <input value={huid} onChange={(e) => setHuid(e.target.value)} placeholder="HUID6DIGIT" className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
            </label>
            <label className="space-y-1">
              <span className="text-stone-500">Metal</span>
              <select value={metal} onChange={(e) => setMetal(e.target.value as MetalType)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800">
                <option value="Gold">Gold</option>
                <option value="Silver">Silver</option>
                <option value="Platinum">Platinum</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-stone-500">Purity</span>
              <select value={purity} onChange={(e) => setPurity(e.target.value as PurityCode)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800">
                <option value="22K">22K</option>
                <option value="24K">24K</option>
                <option value="18K">18K</option>
                <option value="999">999</option>
                <option value="925">925</option>
                <option value="950">950</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-stone-500">Gross Weight (g)</span>
              <input type="number" step="0.001" value={grossWeight} onChange={(e) => setGrossWeight(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
            </label>
            <label className="space-y-1">
              <span className="text-stone-500">Stone Weight (g)</span>
              <input type="number" step="0.001" value={stoneWeight} onChange={(e) => setStoneWeight(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
            </label>
            <label className="space-y-1">
              <span className="text-stone-500">Making Type</span>
              <select value={makingChargeType} onChange={(e) => setMakingChargeType(e.target.value as MakingChargeType)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800">
                <option value="flat_per_gram">Flat / gram</option>
                <option value="percentage">% of Metal</option>
                <option value="fixed">Fixed ₹</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-stone-500">Making Value</span>
              <input type="number" value={makingChargeValue} onChange={(e) => setMakingChargeValue(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
            </label>
            <label className="space-y-1">
              <span className="text-stone-500">Quantity</span>
              <input type="number" min={1} value={quantity} onChange={(e) => setQuantity(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
            </label>
            <label className="space-y-1">
              <span className="text-stone-500">Vault / Tray Location</span>
              <input value={vaultLocation} onChange={(e) => setVaultLocation(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800" />
            </label>
          </div>
          <label className="block space-y-1">
            <span className="text-stone-500">Product Image (Optional)</span>
            <input type="file" accept="image/*" onChange={handleImageUpload} />
          </label>
          <button type="submit" className="px-4 py-2 rounded-lg bg-amber-700 text-white font-semibold cursor-pointer">Save Product</button>
        </form>
      </ModalDialog>

      {/* Adjust / Transfer Modal */}
      <ModalDialog open={!!adjustProd} title={`Stock Movement: ${adjustProd?.name || ''}`} onClose={() => setAdjustProd(null)}>
        <form onSubmit={handleStockAdjust} className="space-y-3 text-xs">
          <select value={adjustType} onChange={(e) => setAdjustType(e.target.value as 'Adjustment' | 'Transfer')} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800">
            <option value="Adjustment">Quantity Adjustment</option>
            <option value="Transfer">Vault / Tray Transfer</option>
          </select>
          {adjustType === 'Adjustment' ? (
            <label className="block space-y-1">
              <span className="text-stone-500">Qty Change (e.g. +2 or -1)</span>
              <input type="number" value={adjustQty} onChange={(e) => setAdjustQty(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
            </label>
          ) : (
            <label className="block space-y-1">
              <span className="text-stone-500">Target Vault / Tray</span>
              <input value={adjustVault} onChange={(e) => setAdjustVault(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800" />
            </label>
          )}
          <input required placeholder="Reason for audit trail..." value={adjustReason} onChange={(e) => setAdjustReason(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800" />
          <button type="submit" className="px-4 py-2 rounded-lg bg-amber-700 text-white font-semibold cursor-pointer">Commit Movement</button>
        </form>
      </ModalDialog>
    </div>
  );
};
