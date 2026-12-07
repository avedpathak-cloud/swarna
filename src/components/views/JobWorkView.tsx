import React, { useState } from 'react';
import { Plus } from 'lucide-react';
import { useErp } from '../../context/ErpContext';
import { formatINR, formatWeight, reconcileJobWork } from '../../lib/erpMath';
import type { JobCard, MetalType, PurityCode } from '../../lib/types';
import { getStatusTone, ModalDialog, SegmentedTabs, StatusText } from '../ui/Primitives';

type JobTab = 'karigars' | 'job_cards' | 'issue' | 'receipts' | 'wastage' | 'statements';

export const JobWorkView: React.FC = () => {
  const { workspace, activeBranchId, apiRequest, refreshWorkspace, notify } = useErp();
  const [tab, setTab] = useState<JobTab>('job_cards');

  const [karModal, setKarModal] = useState(false);
  const [kName, setKName] = useState('');
  const [kPhone, setKPhone] = useState('');
  const [kSpec, setKSpec] = useState('22K Handcrafted');
  const [kTol, setKTol] = useState(2.5);
  const [kLab, setKLab] = useState(280);

  // Issue Metal form
  const [issueKarigarId, setIssueKarigarId] = useState(workspace?.karigars[0]?.id || '');
  const [issueItem, setIssueItem] = useState('22K Antique Haar');
  const [issueMetal, setIssueMetal] = useState<MetalType>('Gold');
  const [issuePurity, setIssuePurity] = useState<PurityCode>('22K');
  const [issueWeight, setIssueWeight] = useState(50.0);

  // Receive Work modal
  const [receiveJob, setReceiveJob] = useState<JobCard | null>(null);
  const [retFinished, setRetFinished] = useState(0);
  const [retScrap, setRetScrap] = useState(0);
  const [retWastage, setRetWastage] = useState(0);
  const [qcStatus, setQcStatus] = useState<'Passed' | 'Rework'>('Passed');

  if (!workspace) return null;

  const liveRec = receiveJob
    ? reconcileJobWork({
        issuedWeight: receiveJob.issuedWeight,
        returnedFinishedWeight: retFinished,
        scrapReturnedWeight: retScrap,
        wastageWeight: retWastage,
        wastageTolerancePct: workspace.karigars.find((k) => k.id === receiveJob.karigarId)?.wastageTolerancePct || 3.0,
      })
    : null;

  const handleAddKarigar = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/v1/karigars', {
        method: 'POST',
        body: JSON.stringify({ name: kName, phone: kPhone, specialization: kSpec, wastageTolerancePct: kTol, labourRatePerGram: kLab }),
      });
      await refreshWorkspace();
      setKarModal(false);
      setKName('');
      notify('success', 'Karigar profile created.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed');
    }
  };

  const handleIssueMetal = async (e: React.FormEvent) => {
    e.preventDefault();
    const kar = workspace.karigars.find((k) => k.id === issueKarigarId);
    if (!kar) return;
    try {
      await apiRequest('/api/v1/job-cards', {
        method: 'POST',
        body: JSON.stringify({
          branchId: activeBranchId === 'ALL' ? 'br-main' : activeBranchId,
          karigarId: kar.id,
          karigarName: kar.name,
          itemName: issueItem,
          metal: issueMetal,
          purity: issuePurity,
          issuedWeight: issueWeight,
        }),
      });
      await refreshWorkspace();
      setTab('job_cards');
      notify('success', `Issued ${formatWeight(issueWeight)} to ${kar.name}.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Issue failed');
    }
  };

  const handleReceiveWork = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!receiveJob) return;
    try {
      await apiRequest(`/api/v1/job-cards/${receiveJob.id}/receive`, {
        method: 'POST',
        body: JSON.stringify({
          returnedFinishedWeight: retFinished,
          scrapReturnedWeight: retScrap,
          wastageWeight: retWastage,
          qcStatus,
        }),
      });
      await refreshWorkspace();
      setReceiveJob(null);
      notify('success', 'Job work reconciled and settled.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Receive failed');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedTabs
          active={tab}
          onChange={setTab}
          tabs={[
            { id: 'karigars', label: 'Karigars', count: workspace.karigars.length },
            { id: 'job_cards', label: 'Job Cards', count: workspace.jobCards.length },
            { id: 'issue', label: 'Metal Issue' },
            { id: 'receipts', label: 'Receipts' },
            { id: 'wastage', label: 'Wastage' },
            { id: 'statements', label: 'Statements' },
          ]}
        />
        <button type="button" onClick={() => setKarModal(true)} className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-amber-700 text-white cursor-pointer">
          <Plus className="w-3.5 h-3.5" />
          <span>Add Karigar</span>
        </button>
      </div>

      {tab === 'karigars' && (
        <div className="rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-stone-200 dark:border-stone-800 text-left text-stone-500">
                <th className="p-3">Artisan Name</th>
                <th className="p-3">Phone</th>
                <th className="p-3">Specialization</th>
                <th className="p-3 text-right">Wastage Tolerance</th>
                <th className="p-3 text-right">Labour / g</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
              {workspace.karigars.map((k) => (
                <tr key={k.id}>
                  <td className="p-3 font-semibold">{k.name}</td>
                  <td className="p-3 font-mono">{k.phone}</td>
                  <td className="p-3">{k.specialization}</td>
                  <td className="p-3 text-right font-mono">{k.wastageTolerancePct}%</td>
                  <td className="p-3 text-right font-mono">{formatINR(k.labourRatePerGram)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {(tab === 'job_cards' || tab === 'receipts' || tab === 'wastage') && (
        <div className="rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-stone-200 dark:border-stone-800 text-left text-stone-500">
                <th className="p-3">Job #</th>
                <th className="p-3">Karigar / Item</th>
                <th className="p-3 text-right">Issued</th>
                <th className="p-3 text-right">Finished</th>
                <th className="p-3 text-right">Scrap</th>
                <th className="p-3 text-right">Wastage</th>
                <th className="p-3 text-right">Recoverable</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
              {workspace.jobCards.map((j) => (
                <tr key={j.id}>
                  <td className="p-3 font-mono font-semibold text-amber-800 dark:text-amber-400">{j.jobNumber}</td>
                  <td className="p-3">
                    <div className="font-medium">{j.itemName}</div>
                    <div className="text-[11px] text-stone-500">{j.karigarName} · {j.metal} {j.purity}</div>
                  </td>
                  <td className="p-3 text-right font-mono tabular-nums">{formatWeight(j.issuedWeight)}</td>
                  <td className="p-3 text-right font-mono tabular-nums">{formatWeight(j.returnedFinishedWeight)}</td>
                  <td className="p-3 text-right font-mono tabular-nums">{formatWeight(j.scrapReturnedWeight)}</td>
                  <td className="p-3 text-right font-mono tabular-nums">{formatWeight(j.wastageWeight)}</td>
                  <td className="p-3 text-right font-mono tabular-nums font-bold">{formatWeight(j.recoverableBalance)}</td>
                  <td className="p-3"><StatusText status={j.status} tone={getStatusTone(j.status)} /></td>
                  <td className="p-3 text-right">
                    {j.status !== 'Settled' && (
                      <button
                        type="button"
                        onClick={() => {
                          setReceiveJob(j);
                          setRetFinished(j.issuedWeight * 0.9);
                          setRetScrap(j.issuedWeight * 0.08);
                          setRetWastage(j.issuedWeight * 0.02);
                        }}
                        className="px-2.5 py-1 rounded bg-amber-700 text-white font-semibold cursor-pointer"
                      >
                        Receive Work
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'issue' && (
        <form onSubmit={handleIssueMetal} className="p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 space-y-3 text-xs max-w-xl">
          <h2 className="text-sm font-semibold">Issue Raw Metal Challan to Karigar</h2>
          <select value={issueKarigarId} onChange={(e) => setIssueKarigarId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800">
            {workspace.karigars.map((k) => <option key={k.id} value={k.id}>{k.name} ({k.specialization})</option>)}
          </select>
          <input required placeholder="Item to Manufacture" value={issueItem} onChange={(e) => setIssueItem(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800" />
          <div className="grid grid-cols-3 gap-2">
            <select value={issueMetal} onChange={(e) => setIssueMetal(e.target.value as MetalType)} className="px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800">
              <option value="Gold">Gold</option>
              <option value="Silver">Silver</option>
              <option value="Platinum">Platinum</option>
            </select>
            <select value={issuePurity} onChange={(e) => setIssuePurity(e.target.value as PurityCode)} className="px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800">
              <option value="22K">22K</option>
              <option value="24K">24K</option>
              <option value="18K">18K</option>
            </select>
            <input type="number" step="0.001" value={issueWeight} onChange={(e) => setIssueWeight(Number(e.target.value))} placeholder="Weight (g)" className="px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
          </div>
          <button type="submit" className="px-4 py-2.5 rounded-lg bg-amber-700 text-white font-semibold cursor-pointer">Issue Metal Challan</button>
        </form>
      )}

      {tab === 'statements' && (
        <div className="rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-stone-200 dark:border-stone-800 text-left text-stone-500">
                <th className="p-3">Karigar</th>
                <th className="p-3 text-right">Total Issued</th>
                <th className="p-3 text-right">Returned + Scrap</th>
                <th className="p-3 text-right">Wastage</th>
                <th className="p-3 text-right">Recoverable Balance</th>
                <th className="p-3 text-right">Labour Accrued</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
              {workspace.karigars.map((k) => {
                const jobs = workspace.jobCards.filter((j) => j.karigarId === k.id);
                const iss = jobs.reduce((s, j) => s + j.issuedWeight, 0);
                const ret = jobs.reduce((s, j) => s + j.returnedFinishedWeight + j.scrapReturnedWeight, 0);
                const wst = jobs.reduce((s, j) => s + j.wastageWeight, 0);
                const rec = jobs.reduce((s, j) => s + j.recoverableBalance, 0);
                const lab = jobs.reduce((s, j) => s + j.labourCharge, 0);
                return (
                  <tr key={k.id}>
                    <td className="p-3 font-semibold">{k.name}</td>
                    <td className="p-3 text-right font-mono">{formatWeight(iss)}</td>
                    <td className="p-3 text-right font-mono">{formatWeight(ret)}</td>
                    <td className="p-3 text-right font-mono">{formatWeight(wst)}</td>
                    <td className="p-3 text-right font-mono font-bold text-amber-800 dark:text-amber-400">{formatWeight(rec)}</td>
                    <td className="p-3 text-right font-mono">{formatINR(lab)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <ModalDialog open={karModal} title="Add Artisan / Karigar" onClose={() => setKarModal(false)}>
        <form onSubmit={handleAddKarigar} className="space-y-3 text-xs">
          <input required placeholder="Karigar Name" value={kName} onChange={(e) => setKName(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800" />
          <input required placeholder="Phone" value={kPhone} onChange={(e) => setKPhone(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
          <input placeholder="Specialization" value={kSpec} onChange={(e) => setKSpec(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800" />
          <div className="grid grid-cols-2 gap-2">
            <input type="number" step="0.1" value={kTol} onChange={(e) => setKTol(Number(e.target.value))} placeholder="Wastage Tol %" className="px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
            <input type="number" value={kLab} onChange={(e) => setKLab(Number(e.target.value))} placeholder="Labour ₹/g" className="px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
          </div>
          <button type="submit" className="w-full py-2.5 rounded-lg bg-amber-700 text-white font-semibold cursor-pointer">Save Karigar</button>
        </form>
      </ModalDialog>

      <ModalDialog open={!!receiveJob} title={`Reconcile Job Card ${receiveJob?.jobNumber || ''}`} onClose={() => setReceiveJob(null)}>
        {receiveJob && liveRec && (
          <form onSubmit={handleReceiveWork} className="space-y-3 text-xs">
            <div className="font-mono">Issued Metal: <strong>{formatWeight(receiveJob.issuedWeight)}</strong></div>
            <div className="grid grid-cols-3 gap-2">
              <label className="space-y-1">
                <span className="text-stone-500">Finished Wt (g)</span>
                <input type="number" step="0.001" value={retFinished} onChange={(e) => setRetFinished(Number(e.target.value))} className="w-full px-2.5 py-2 rounded border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
              </label>
              <label className="space-y-1">
                <span className="text-stone-500">Scrap Returned (g)</span>
                <input type="number" step="0.001" value={retScrap} onChange={(e) => setRetScrap(Number(e.target.value))} className="w-full px-2.5 py-2 rounded border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
              </label>
              <label className="space-y-1">
                <span className="text-stone-500">Wastage (g)</span>
                <input type="number" step="0.001" value={retWastage} onChange={(e) => setRetWastage(Number(e.target.value))} className="w-full px-2.5 py-2 rounded border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
              </label>
            </div>
            <div className="p-3 rounded-lg bg-stone-50 dark:bg-stone-800/60 font-mono space-y-1">
              <div>Recoverable Balance: <strong>{formatWeight(liveRec.recoverableBalance)}</strong></div>
              <div>Actual Wastage: {liveRec.actualWastagePct}% ({liveRec.withinTolerance ? 'Within Tolerance' : 'Exceeds Tolerance'})</div>
            </div>
            <select value={qcStatus} onChange={(e) => setQcStatus(e.target.value as 'Passed' | 'Rework')} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800">
              <option value="Passed">QC Passed</option>
              <option value="Rework">Needs Rework</option>
            </select>
            <button type="submit" className="w-full py-2.5 rounded-lg bg-amber-700 text-white font-semibold cursor-pointer">Confirm Receipt & Reconcile</button>
          </form>
        )}
      </ModalDialog>
    </div>
  );
};
