import React, { useMemo, useState } from 'react';
import { ArrowLeft, Plus } from 'lucide-react';
import { useErp } from '../../context/ErpContext';
import { formatINR, formatWeight, roundMoney } from '../../lib/erpMath';
import type { CustomOrder, CustomOrderItem, MetalType, OrderItemStatus, OrderStatus, PurityCode } from '../../lib/types';
import { EmptyState, getStatusTone, SegmentedTabs, StatusText } from '../ui/Primitives';

type OrdersListTab = 'All' | 'Pending' | 'In Production' | 'Ready' | 'Delivered' | 'Cancelled';
type OrderDetailTab = 'overview' | 'design' | 'production' | 'material' | 'advances' | 'timeline';

export const OrdersView: React.FC<{ startNew?: boolean }> = ({ startNew = false }) => {
  const { workspace, activeBranchId, apiRequest, refreshWorkspace, notify, getLatestRate } = useErp();

  const [creating, setCreating] = useState(startNew);
  const [listTab, setListTab] = useState<OrdersListTab>('All');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<OrderDetailTab>('overview');

  // New Order Form State
  const [customerId, setCustomerId] = useState(workspace?.customers[0]?.id || '');
  const [priority, setPriority] = useState<'Normal' | 'Urgent' | 'VIP'>('Normal');
  const [promisedDate, setPromisedDate] = useState(new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10));
  const [designNotes, setDesignNotes] = useState('');
  const [designImageUrl, setDesignImageUrl] = useState('');
  const [itemName, setItemName] = useState('Custom Gold Necklace');
  const [itemSize, setItemSize] = useState('18 inches');
  const [itemMetal, setItemMetal] = useState<MetalType>('Gold');
  const [itemPurity, setItemPurity] = useState<PurityCode>('22K');
  const [itemWeight, setItemWeight] = useState(22.0);
  const [itemMakingRate, setItemMakingRate] = useState(800);
  const [karigarId, setKarigarId] = useState(workspace?.karigars[0]?.id || '');

  // Detail Advance form
  const [advAmount, setAdvAmount] = useState(10000);
  const [advMode, setAdvMode] = useState<'UPI' | 'Cash' | 'Card' | 'Bank Transfer'>('UPI');

  const orders = useMemo(() => {
    if (!workspace) return [];
    return workspace.orders.filter((o) => {
      if (activeBranchId !== 'ALL' && o.branchId !== activeBranchId) return false;
      if (listTab !== 'All' && o.status !== listTab) return false;
      return true;
    });
  }, [workspace, activeBranchId, listTab]);

  const detailOrder: CustomOrder | null = useMemo(
    () => workspace?.orders.find((o) => o.id === selectedOrderId) || null,
    [workspace, selectedOrderId]
  );

  if (!workspace) return null;

  const handleDesignUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setDesignImageUrl(String(reader.result || ''));
    reader.readAsDataURL(file);
  };

  const handleCreateOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    const cust = workspace.customers.find((c) => c.id === customerId);
    const kar = workspace.karigars.find((k) => k.id === karigarId);
    const rate = getLatestRate(itemMetal, itemPurity);
    const metalVal = roundMoney(itemWeight * rate);
    const makingVal = roundMoney(itemWeight * itemMakingRate);

    const newItem: CustomOrderItem = {
      id: `oi-${Date.now()}`,
      productName: itemName,
      category: 'Custom',
      size: itemSize,
      metal: itemMetal,
      purity: itemPurity,
      expectedWeight: itemWeight,
      ratePerGram: rate,
      makingRate: itemMakingRate,
      expectedMetalValue: metalVal,
      expectedMakingCharge: makingVal,
      expectedTotal: roundMoney(metalVal + makingVal),
      karigarId: kar?.id || null,
      karigarName: kar?.name || 'Unassigned',
      status: kar ? 'Karigar Assigned' : 'Created',
      remarks: designNotes,
    };

    try {
      const res = await apiRequest<{ order: CustomOrder }>('/api/v1/orders', {
        method: 'POST',
        body: JSON.stringify({
          branchId: activeBranchId === 'ALL' ? 'br-main' : activeBranchId,
          customerId: cust?.id,
          customerName: cust?.name,
          customerMobile: cust?.mobile,
          priority,
          promisedDate,
          designNotes,
          designImageUrl,
          items: [newItem],
        }),
      });
      await refreshWorkspace();
      setCreating(false);
      setSelectedOrderId(res.order.id);
      notify('success', `Custom Order ${res.order.orderNumber} created.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Order creation failed');
    }
  };

  const handleUpdateOrderStatus = async (status: OrderStatus) => {
    if (!detailOrder) return;
    try {
      await apiRequest(`/api/v1/orders/${detailOrder.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await refreshWorkspace();
      notify('success', `Order ${detailOrder.orderNumber} marked ${status}.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Status update failed');
    }
  };

  const handleUpdateItemStatus = async (itemId: string, status: OrderItemStatus) => {
    if (!detailOrder) return;
    const nextItems = detailOrder.items.map((it) => (it.id === itemId ? { ...it, status } : it));
    try {
      await apiRequest(`/api/v1/orders/${detailOrder.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ items: nextItems }),
      });
      await refreshWorkspace();
      notify('success', `Item status updated to ${status}.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Item update failed');
    }
  };

  const handleRecordAdvance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailOrder) return;
    try {
      await apiRequest('/api/v1/advances', {
        method: 'POST',
        body: JSON.stringify({
          branchId: detailOrder.branchId,
          customerId: detailOrder.customerId,
          customerName: detailOrder.customerName,
          orderId: detailOrder.id,
          orderNumber: detailOrder.orderNumber,
          splits: [{ mode: advMode, amount: advAmount }],
          notes: `Advance for ${detailOrder.orderNumber}`,
        }),
      });
      await refreshWorkspace();
      notify('success', `Advance of ${formatINR(advAmount)} recorded.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Advance failed');
    }
  };

  const handleIssueMetalForItem = async (item: CustomOrderItem) => {
    if (!detailOrder || !item.karigarId) return;
    try {
      await apiRequest('/api/v1/job-cards', {
        method: 'POST',
        body: JSON.stringify({
          branchId: detailOrder.branchId,
          karigarId: item.karigarId,
          karigarName: item.karigarName,
          orderId: detailOrder.id,
          orderNumber: detailOrder.orderNumber,
          itemName: item.productName,
          metal: item.metal,
          purity: item.purity,
          issuedWeight: item.expectedWeight,
          dueDate: detailOrder.promisedDate,
        }),
      });
      await refreshWorkspace();
      notify('success', `Issued ${formatWeight(item.expectedWeight)} to ${item.karigarName}.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Metal issue failed');
    }
  };

  if (creating) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => setCreating(false)}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-stone-600 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Orders List</span>
        </button>

        <form onSubmit={handleCreateOrder} className="p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 space-y-4 text-xs">
          <h2 className="text-base font-semibold">Create Custom Jewellery Order</h2>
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
              <span className="text-stone-500">Priority</span>
              <select value={priority} onChange={(e) => setPriority(e.target.value as typeof priority)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800">
                <option value="Normal">Normal</option>
                <option value="Urgent">Urgent</option>
                <option value="VIP">VIP Bridal</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-stone-500">Promised Delivery Date</span>
              <input type="date" value={promisedDate} onChange={(e) => setPromisedDate(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-3 pt-2 border-t border-stone-200 dark:border-stone-800">
            <label className="sm:col-span-2 space-y-1">
              <span className="text-stone-500">Order Item Name</span>
              <input required type="text" value={itemName} onChange={(e) => setItemName(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800" />
            </label>
            <label className="space-y-1">
              <span className="text-stone-500">Size / Length</span>
              <input type="text" value={itemSize} onChange={(e) => setItemSize(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800" />
            </label>
            <label className="space-y-1">
              <span className="text-stone-500">Metal</span>
              <select value={itemMetal} onChange={(e) => setItemMetal(e.target.value as MetalType)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800">
                <option value="Gold">Gold</option>
                <option value="Silver">Silver</option>
                <option value="Platinum">Platinum</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-stone-500">Purity</span>
              <select value={itemPurity} onChange={(e) => setItemPurity(e.target.value as PurityCode)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800">
                <option value="22K">22K</option>
                <option value="24K">24K</option>
                <option value="18K">18K</option>
                <option value="925">925</option>
                <option value="950">950</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-stone-500">Expected Wt (g)</span>
              <input type="number" step="0.001" value={itemWeight} onChange={(e) => setItemWeight(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="space-y-1">
              <span className="text-stone-500">Making Rate (₹/g)</span>
              <input type="number" value={itemMakingRate} onChange={(e) => setItemMakingRate(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
            </label>
            <label className="space-y-1">
              <span className="text-stone-500">Assign Karigar</span>
              <select value={karigarId} onChange={(e) => setKarigarId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800">
                {workspace.karigars.map((k) => (
                  <option key={k.id} value={k.id}>{k.name} ({k.specialization})</option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-stone-500">Reference Design Photo</span>
              <input type="file" accept="image/*" onChange={handleDesignUpload} className="w-full text-xs" />
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-stone-500">Design Brief & Finishing Notes</span>
            <textarea rows={2} value={designNotes} onChange={(e) => setDesignNotes(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800" />
          </label>

          <button type="submit" className="px-5 py-2.5 text-xs font-semibold rounded-lg bg-amber-700 text-white hover:bg-amber-800 cursor-pointer">
            Save Custom Order
          </button>
        </form>
      </div>
    );
  }

  if (detailOrder) {
    const linkedJobs = workspace.jobCards.filter((j) => j.orderId === detailOrder.id);
    const linkedAdvs = workspace.advances.filter((a) => a.orderId === detailOrder.id);
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button type="button" onClick={() => setSelectedOrderId(null)} className="inline-flex items-center gap-1.5 text-xs font-medium text-stone-600 cursor-pointer">
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Orders List</span>
          </button>
          <div className="flex flex-wrap items-center gap-2">
            {(['In Production', 'Ready', 'Delivered', 'Cancelled'] as OrderStatus[]).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => handleUpdateOrderStatus(st)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer ${
                  detailOrder.status === st ? 'bg-amber-700 text-white border-amber-700' : 'border-stone-300 dark:border-stone-700'
                }`}
              >
                Mark {st}
              </button>
            ))}
          </div>
        </div>

        <div className="p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold font-mono">{detailOrder.orderNumber}</h2>
              <p className="text-xs text-stone-500">
                {detailOrder.customerName} ({detailOrder.customerMobile}) · Promised: {detailOrder.promisedDate} · Priority: {detailOrder.priority}
              </p>
            </div>
            <StatusText status={`${detailOrder.status} · ${detailOrder.paymentStatus}`} tone={getStatusTone(detailOrder.status)} />
          </div>

          <SegmentedTabs
            active={detailTab}
            onChange={setDetailTab}
            tabs={[
              { id: 'overview', label: 'Overview' },
              { id: 'design', label: 'Design & Images' },
              { id: 'production', label: 'Production', count: detailOrder.items.length },
              { id: 'material', label: 'Material', count: linkedJobs.length },
              { id: 'advances', label: 'Advances', count: linkedAdvs.length },
              { id: 'timeline', label: 'Timeline' },
            ]}
          />

          {detailTab === 'overview' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs font-mono tabular-nums">
              <div className="p-3 rounded-lg bg-stone-50 dark:bg-stone-800/50">
                <div className="font-sans text-stone-500">Estimated Total</div>
                <div className="text-base font-bold mt-1">{formatINR(detailOrder.estimatedTotal)}</div>
              </div>
              <div className="p-3 rounded-lg bg-stone-50 dark:bg-stone-800/50">
                <div className="font-sans text-stone-500">Advance Paid</div>
                <div className="text-base font-bold text-emerald-700 mt-1">{formatINR(detailOrder.advancePaid)}</div>
              </div>
              <div className="p-3 rounded-lg bg-stone-50 dark:bg-stone-800/50">
                <div className="font-sans text-stone-500">Remaining Balance</div>
                <div className="text-base font-bold text-red-700 mt-1">{formatINR(Math.max(0, detailOrder.estimatedTotal - detailOrder.advancePaid))}</div>
              </div>
            </div>
          )}

          {detailTab === 'design' && (
            <div className="space-y-3 text-xs">
              <p className="text-stone-700 dark:text-stone-300">{detailOrder.designNotes || 'No design notes captured.'}</p>
              {detailOrder.designImageUrl ? (
                <img src={detailOrder.designImageUrl} alt="Order design reference" className="max-w-xs rounded-lg border border-stone-200" />
              ) : (
                <div className="p-6 border border-dashed border-stone-300 dark:border-stone-700 rounded-lg text-stone-500">No design image attached.</div>
              )}
            </div>
          )}

          {detailTab === 'production' && (
            <div className="space-y-3">
              {detailOrder.items.map((it) => (
                <div key={it.id} className="p-3.5 rounded-lg border border-stone-200 dark:border-stone-800 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="font-semibold">{it.productName} ({it.metal} {it.purity})</div>
                    <div className="text-stone-500 font-mono">
                      Size: {it.size} · Est Wt: {formatWeight(it.expectedWeight)} · Karigar: {it.karigarName}
                    </div>
                  </div>
                  <select
                    aria-label={`Status for ${it.productName}`}
                    value={it.status}
                    onChange={(e) => handleUpdateItemStatus(it.id, e.target.value as OrderItemStatus)}
                    className="px-2.5 py-1.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-800"
                  >
                    {(['Created', 'Processing', 'Karigar Assigned', 'In Progress', 'Hallmarking', 'Ready', 'Complete', 'Cancelled'] as OrderItemStatus[]).map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          )}

          {detailTab === 'material' && (
            <div className="space-y-3 text-xs">
              <div className="flex flex-wrap gap-2">
                {detailOrder.items.map((it) => (
                  <button
                    key={it.id}
                    type="button"
                    onClick={() => handleIssueMetalForItem(it)}
                    className="px-3 py-2 rounded-lg bg-amber-700 text-white font-semibold cursor-pointer"
                  >
                    Issue {formatWeight(it.expectedWeight)} Metal to {it.karigarName}
                  </button>
                ))}
              </div>
              {linkedJobs.map((j) => (
                <div key={j.id} className="p-3 rounded-lg border border-stone-200 dark:border-stone-800 font-mono flex justify-between">
                  <span>{j.jobNumber} · {j.karigarName} · Issued {formatWeight(j.issuedWeight)}</span>
                  <span>{j.status} (Recoverable: {formatWeight(j.recoverableBalance)})</span>
                </div>
              ))}
            </div>
          )}

          {detailTab === 'advances' && (
            <div className="space-y-4">
              <form onSubmit={handleRecordAdvance} className="flex flex-wrap items-end gap-2 text-xs">
                <label className="space-y-1">
                  <span className="text-stone-500">Mode</span>
                  <select value={advMode} onChange={(e) => setAdvMode(e.target.value as typeof advMode)} className="block px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800">
                    <option value="UPI">UPI</option>
                    <option value="Cash">Cash</option>
                    <option value="Card">Card</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-stone-500">Advance Amount (₹)</span>
                  <input type="number" value={advAmount} onChange={(e) => setAdvAmount(Number(e.target.value))} className="block px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
                </label>
                <button type="submit" className="px-4 py-2 rounded-lg bg-amber-700 text-white font-semibold cursor-pointer">
                  Record Advance
                </button>
              </form>
              <div className="space-y-2 text-xs">
                {linkedAdvs.map((a) => (
                  <div key={a.id} className="p-3 rounded-lg border border-stone-200 dark:border-stone-800 flex justify-between font-mono">
                    <span>{a.receiptNumber} · {a.createdAt.slice(0, 10)} · {a.status}</span>
                    <span className="font-semibold">{formatINR(a.amount)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {detailTab === 'timeline' && (
            <div className="space-y-2 text-xs">
              <div className="p-3 rounded-lg border border-stone-200 dark:border-stone-800">
                Order booked by {detailOrder.createdBy} on {new Date(detailOrder.createdAt).toLocaleString('en-IN')}
              </div>
              {workspace.auditLogs
                .filter((a) => a.entityId === detailOrder.id)
                .map((a) => (
                  <div key={a.id} className="p-3 rounded-lg border border-stone-200 dark:border-stone-800">
                    <strong>{a.action}</strong> by {a.actor} · {a.afterValue} · {new Date(a.createdAt).toLocaleString('en-IN')}
                  </div>
                ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedTabs
          active={listTab}
          onChange={setListTab}
          tabs={[
            { id: 'All', label: 'All', count: workspace.orders.length },
            { id: 'Pending', label: 'Pending' },
            { id: 'In Production', label: 'In Production' },
            { id: 'Ready', label: 'Ready' },
            { id: 'Delivered', label: 'Delivered' },
            { id: 'Cancelled', label: 'Cancelled' },
          ]}
        />
        <button
          type="button"
          onClick={() => setCreating(true)}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-amber-700 text-white hover:bg-amber-800 cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          <span>New Order</span>
        </button>
      </div>

      {orders.length === 0 ? (
        <EmptyState title="No custom orders in this stage" description="Book a custom made-to-order jewellery request and assign a karigar." actionLabel="Create Custom Order" onAction={() => setCreating(true)} />
      ) : (
        <div className="rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-stone-200 dark:border-stone-800 text-left text-stone-500">
                <th className="p-3">Order #</th>
                <th className="p-3">Customer</th>
                <th className="p-3">Promised</th>
                <th className="p-3">Priority</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Est. Total</th>
                <th className="p-3 text-right">Advance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
              {orders.map((o) => (
                <tr key={o.id} onClick={() => setSelectedOrderId(o.id)} className="hover:bg-stone-50 dark:hover:bg-stone-800/50 cursor-pointer">
                  <td className="p-3 font-mono font-semibold text-amber-800 dark:text-amber-400">{o.orderNumber}</td>
                  <td className="p-3 font-medium">{o.customerName}</td>
                  <td className="p-3 font-mono">{o.promisedDate}</td>
                  <td className="p-3"><StatusText status={o.priority} tone={getStatusTone(o.priority)} /></td>
                  <td className="p-3"><StatusText status={o.status} tone={getStatusTone(o.status)} /></td>
                  <td className="p-3 text-right font-mono tabular-nums font-semibold">{formatINR(o.estimatedTotal)}</td>
                  <td className="p-3 text-right font-mono tabular-nums text-emerald-700">{formatINR(o.advancePaid)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
