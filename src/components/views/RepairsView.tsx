import React, { useMemo, useState } from 'react';
import { Printer } from 'lucide-react';
import { useErp } from '../../context/ErpContext';
import { formatINR } from '../../lib/erpMath';
import type { PaymentMode, RepairStatus, RepairToken } from '../../lib/types';
import { PrintPreviewModal } from '../PrintPreviewModal';
import { getStatusTone, ModalDialog, SegmentedTabs, StatusText } from '../ui/Primitives';

type RepairTab = 'new' | 'in_progress' | 'ready' | 'delivered' | 'history';

export const RepairsView: React.FC = () => {
  const { workspace, activeBranchId, apiRequest, refreshWorkspace, notify } = useErp();

  const [tab, setTab] = useState<RepairTab>('in_progress');
  const [customerId, setCustomerId] = useState(workspace?.customers[0]?.id || '');
  const [itemDesc, setItemDesc] = useState('');
  const [accessories, setAccessories] = useState('Pouch');
  const [conditionNotes, setConditionNotes] = useState('');
  const [operations, setOperations] = useState('Soldering + Polish');
  const [technician, setTechnician] = useState('Gopal Das');
  const [estCost, setEstCost] = useState(1200);
  const [advPaid, setAdvPaid] = useState(500);
  const [expectedDate, setExpectedDate] = useState(new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10));
  const [consentSigned, setConsentSigned] = useState(true);
  const [photoUrl, setPhotoUrl] = useState('');

  const [printToken, setPrintToken] = useState<RepairToken | null>(null);
  const [handoverRep, setHandoverRep] = useState<RepairToken | null>(null);
  const [collectAmt, setCollectAmt] = useState(0);
  const [collectMode, setCollectMode] = useState<PaymentMode>('UPI');

  const repairs = useMemo(() => {
    if (!workspace) return [];
    const branchList = workspace.repairs.filter((r) => activeBranchId === 'ALL' || r.branchId === activeBranchId);
    if (tab === 'in_progress') return branchList.filter((r) => r.status === 'Intake' || r.status === 'In Progress');
    if (tab === 'ready') return branchList.filter((r) => r.status === 'Ready');
    if (tab === 'delivered') return branchList.filter((r) => r.status === 'Delivered');
    return branchList;
  }, [workspace, activeBranchId, tab]);

  if (!workspace) return null;

  const handlePhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => setPhotoUrl(String(reader.result || ''));
    reader.readAsDataURL(f);
  };

  const handleCreateRepair = async (e: React.FormEvent) => {
    e.preventDefault();
    const cust = workspace.customers.find((c) => c.id === customerId);
    if (!cust) return;
    try {
      const res = await apiRequest<{ repair: RepairToken }>('/api/v1/repairs', {
        method: 'POST',
        queueIfOffline: true,
        body: JSON.stringify({
          branchId: activeBranchId === 'ALL' ? 'br-main' : activeBranchId,
          customerId: cust.id,
          customerName: cust.name,
          customerMobile: cust.mobile,
          itemDescription: itemDesc,
          accessories,
          conditionNotes,
          photoUrl,
          repairOperations: operations,
          assignedTechnician: technician,
          estimatedCost: estCost,
          advancePaid: advPaid,
          expectedDate,
          customerConsentSigned: consentSigned,
        }),
      });
      await refreshWorkspace();
      setItemDesc('');
      setTab('in_progress');
      if (res.repair) {
        setPrintToken(res.repair);
        notify('success', `Repair Token ${res.repair.tokenNumber} created.`);
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Repair intake failed');
    }
  };

  const handleStatusChange = async (r: RepairToken, status: RepairStatus) => {
    try {
      await apiRequest(`/api/v1/repairs/${r.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await refreshWorkspace();
      notify('success', `${r.tokenNumber} marked ${status}.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Update failed');
    }
  };

  const handleHandover = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!handoverRep) return;
    try {
      await apiRequest(`/api/v1/repairs/${handoverRep.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: 'Delivered',
          collectAmount: collectAmt,
          paymentMode: collectMode,
          handoverVerified: true,
        }),
      });
      await refreshWorkspace();
      setHandoverRep(null);
      notify('success', `${handoverRep.tokenNumber} handed over and closed.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Handover failed');
    }
  };

  return (
    <div className="space-y-4">
      <SegmentedTabs
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'new', label: 'New Token' },
          { id: 'in_progress', label: 'In Progress', count: workspace.repairs.filter((r) => r.status === 'Intake' || r.status === 'In Progress').length },
          { id: 'ready', label: 'Ready', count: workspace.repairs.filter((r) => r.status === 'Ready').length },
          { id: 'delivered', label: 'Delivered', count: workspace.repairs.filter((r) => r.status === 'Delivered').length },
          { id: 'history', label: 'History', count: workspace.repairs.length },
        ]}
      />

      {tab === 'new' && (
        <form onSubmit={handleCreateRepair} className="p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 space-y-3 text-xs max-w-2xl">
          <h2 className="text-sm font-semibold">Customer Repair Intake (Isolated from Shop Inventory)</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="text-stone-500">Customer</span>
              <select value={customerId} onChange={(e) => setCustomerId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800">
                {workspace.customers.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.mobile})</option>)}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-stone-500">Promised Delivery Date</span>
              <input type="date" value={expectedDate} onChange={(e) => setExpectedDate(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
            </label>
          </div>
          <input required placeholder="Customer Item Description & Weight (e.g. 22K Chain 14.2g)" value={itemDesc} onChange={(e) => setItemDesc(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800" />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input placeholder="Repair Operations Needed" value={operations} onChange={(e) => setOperations(e.target.value)} className="px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800" />
            <input placeholder="Assigned Technician" value={technician} onChange={(e) => setTechnician(e.target.value)} className="px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800" />
            <input placeholder="Accessories (Box / Pouch)" value={accessories} onChange={(e) => setAccessories(e.target.value)} className="px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800" />
            <input placeholder="Condition Notes at Intake" value={conditionNotes} onChange={(e) => setConditionNotes(e.target.value)} className="px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800" />
            <label className="space-y-1">
              <span className="text-stone-500">Estimated Cost (₹)</span>
              <input type="number" value={estCost} onChange={(e) => setEstCost(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
            </label>
            <label className="space-y-1">
              <span className="text-stone-500">Advance Paid (₹)</span>
              <input type="number" value={advPaid} onChange={(e) => setAdvPaid(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
            </label>
          </div>
          <label className="block space-y-1">
            <span className="text-stone-500">Intake Condition Photo (Optional)</span>
            <input type="file" accept="image/*" onChange={handlePhoto} />
          </label>
          <label className="inline-flex items-center gap-2">
            <input type="checkbox" checked={consentSigned} onChange={(e) => setConsentSigned(e.target.checked)} />
            <span>Customer signed repair intake receipt & terms</span>
          </label>
          <div>
            <button type="submit" className="px-5 py-2.5 rounded-lg bg-amber-700 text-white font-semibold cursor-pointer">
              Create & Print Repair Token
            </button>
          </div>
        </form>
      )}

      {tab !== 'new' && (
        <div className="rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-stone-200 dark:border-stone-800 text-left text-stone-500">
                <th className="p-3">Token #</th>
                <th className="p-3">Customer / Item</th>
                <th className="p-3">Technician</th>
                <th className="p-3">Expected</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Balance Due</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
              {repairs.map((r) => (
                <tr key={r.id}>
                  <td className="p-3 font-mono font-semibold text-amber-800 dark:text-amber-400">{r.tokenNumber}</td>
                  <td className="p-3">
                    <div className="font-medium">{r.customerName}</div>
                    <div className="text-[11px] text-stone-500">{r.itemDescription}</div>
                  </td>
                  <td className="p-3">{r.assignedTechnician}</td>
                  <td className="p-3 font-mono">{r.expectedDate}</td>
                  <td className="p-3"><StatusText status={r.status} tone={getStatusTone(r.status)} /></td>
                  <td className="p-3 text-right font-mono tabular-nums font-semibold">{formatINR(r.balanceDue)}</td>
                  <td className="p-3 text-right space-x-2 whitespace-nowrap">
                    <button type="button" onClick={() => setPrintToken(r)} aria-label={`Print ${r.tokenNumber}`} className="p-1.5 rounded hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer">
                      <Printer className="w-3.5 h-3.5 inline" />
                    </button>
                    {(r.status === 'Intake' || r.status === 'In Progress') && (
                      <button type="button" onClick={() => handleStatusChange(r, 'Ready')} className="px-2.5 py-1 rounded bg-amber-700 text-white font-semibold cursor-pointer">
                        Mark Ready
                      </button>
                    )}
                    {r.status === 'Ready' && (
                      <button
                        type="button"
                        onClick={() => {
                          setHandoverRep(r);
                          setCollectAmt(r.balanceDue);
                        }}
                        className="px-2.5 py-1 rounded bg-emerald-700 text-white font-semibold cursor-pointer"
                      >
                        Handover
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <PrintPreviewModal open={!!printToken} onClose={() => setPrintToken(null)} settings={workspace.settings} repair={printToken} />

      <ModalDialog open={!!handoverRep} title={`Handover Repair ${handoverRep?.tokenNumber || ''}`} onClose={() => setHandoverRep(null)}>
        <form onSubmit={handleHandover} className="space-y-3 text-xs">
          <div>Customer: <strong>{handoverRep?.customerName}</strong></div>
          <div className="font-mono">Balance Due: <strong>{formatINR(handoverRep?.balanceDue || 0)}</strong></div>
          <select value={collectMode} onChange={(e) => setCollectMode(e.target.value as PaymentMode)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800">
            <option value="UPI">UPI</option>
            <option value="Cash">Cash</option>
            <option value="Card">Card</option>
          </select>
          <input type="number" value={collectAmt} onChange={(e) => setCollectAmt(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
          <button type="submit" className="w-full py-2.5 rounded-lg bg-emerald-700 text-white font-semibold cursor-pointer">
            Verify Token & Complete Handover
          </button>
        </form>
      </ModalDialog>
    </div>
  );
};
