import React, { useState } from 'react';
import { Check, RefreshCw } from 'lucide-react';
import { useErp } from '../../context/ErpContext';
import { convertRateByPurity, DEFAULT_PURITY_RULES, formatINR } from '../../lib/erpMath';
import type { MakingChargeType, MetalType, PurityCode } from '../../lib/types';
import { getStatusTone, SegmentedTabs, StatusText } from '../ui/Primitives';

type RatesTab = 'today' | 'history' | 'purity' | 'making';

export const RatesView: React.FC = () => {
  const { workspace, activeBranchId, apiRequest, refreshWorkspace, notify, can, getLatestRate } = useErp();

  const [tab, setTab] = useState<RatesTab>('today');
  const [metal, setMetal] = useState<MetalType>('Gold');
  const [purity, setPurity] = useState<PurityCode>('22K');
  const [ratePer10g, setRatePer10g] = useState<number>(getLatestRate('Gold', '22K') * 10 || 73150);
  const [source, setSource] = useState('IBJA Bullion Feed');
  const [gold24Base, setGold24Base] = useState<number>(getLatestRate('Gold', '24K') * 10 || 79800);

  // Making rule form
  const [mkMetal, setMkMetal] = useState<MetalType>('Gold');
  const [mkCat, setMkCat] = useState('Pendant');
  const [mkType, setMkType] = useState<MakingChargeType>('flat_per_gram');
  const [mkVal, setMkVal] = useState(750);
  const [mkWastage, setMkWastage] = useState(2.0);

  if (!workspace) return null;

  const handleUpdateRate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/v1/rates', {
        method: 'POST',
        body: JSON.stringify({
          branchId: activeBranchId === 'ALL' ? 'br-main' : activeBranchId,
          metal,
          purity,
          ratePer10g,
          source,
          autoApprove: true,
        }),
      });
      await refreshWorkspace();
      notify('success', `${metal} ${purity} rate updated to ${formatINR(ratePer10g)} / 10g.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Rate update failed');
    }
  };

  const handleBulkDeriveFrom24K = async () => {
    const purities: PurityCode[] = ['24K', '22K', '18K', '14K'];
    try {
      for (const p of purities) {
        const conv = convertRateByPurity(gold24Base, 'Gold', p);
        await apiRequest('/api/v1/rates', {
          method: 'POST',
          body: JSON.stringify({
            branchId: activeBranchId === 'ALL' ? 'br-main' : activeBranchId,
            metal: 'Gold',
            purity: p,
            ratePer10g: conv.ratePer10g,
            source: '24K Auto Purity Conversion',
            autoApprove: true,
          }),
        });
      }
      await refreshWorkspace();
      notify('success', '24K, 22K, 18K, and 14K gold rates synchronized.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Bulk sync failed');
    }
  };

  const handleApproveRate = async (id: string) => {
    try {
      await apiRequest(`/api/v1/rates/${id}/approve`, { method: 'POST' });
      await refreshWorkspace();
      notify('success', 'Rate approved.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Approval failed');
    }
  };

  const handleAddMakingRule = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/v1/making-rules', {
        method: 'POST',
        body: JSON.stringify({
          metal: mkMetal,
          category: mkCat,
          chargeType: mkType,
          value: mkVal,
          wastagePercent: mkWastage,
        }),
      });
      await refreshWorkspace();
      notify('success', 'Making charge rule added.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Rule failed');
    }
  };

  const currentBoard = [
    { metal: 'Gold', purity: '24K' },
    { metal: 'Gold', purity: '22K' },
    { metal: 'Gold', purity: '18K' },
    { metal: 'Gold', purity: '14K' },
    { metal: 'Silver', purity: '999' },
    { metal: 'Silver', purity: '925' },
    { metal: 'Platinum', purity: '950' },
  ];

  return (
    <div className="space-y-4">
      <SegmentedTabs
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'today', label: "Today's Rates" },
          { id: 'history', label: 'Rate History', count: workspace.rates.length },
          { id: 'purity', label: 'Purity Rules' },
          { id: 'making', label: 'Making Charges', count: workspace.makingRules.length },
        ]}
      />

      {tab === 'today' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 space-y-4">
            <h2 className="text-sm font-semibold">Live Showroom Rate Board</h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono tabular-nums">
              {currentBoard.map((item) => {
                const perG = getLatestRate(item.metal, item.purity);
                return (
                  <div key={`${item.metal}-${item.purity}`} className="p-3.5 rounded-lg border border-stone-200 dark:border-stone-800 bg-stone-50/50 dark:bg-stone-800/40">
                    <div className="font-sans text-xs text-stone-500">{item.metal} {item.purity}</div>
                    <div className="text-base font-bold text-amber-800 dark:text-amber-400 mt-1">{formatINR(perG * 10)}</div>
                    <div className="text-[11px] text-stone-500">{formatINR(perG)} / g</div>
                  </div>
                );
              })}
            </div>

            {can('rates.update') && (
              <div className="pt-4 border-t border-stone-200 dark:border-stone-800 flex flex-wrap items-end gap-3 text-xs">
                <label className="space-y-1">
                  <span className="text-stone-500">24K Gold Base / 10g (₹)</span>
                  <input type="number" value={gold24Base} onChange={(e) => setGold24Base(Number(e.target.value))} className="block px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
                </label>
                <button type="button" onClick={handleBulkDeriveFrom24K} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-stone-900 dark:bg-stone-700 text-white font-semibold cursor-pointer">
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Auto-Calculate & Publish 24K/22K/18K/14K</span>
                </button>
              </div>
            )}
          </div>

          <form onSubmit={handleUpdateRate} className="p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 space-y-3 text-xs h-fit">
            <h3 className="text-sm font-semibold">Update Individual Metal Rate</h3>
            <label className="block space-y-1">
              <span className="text-stone-500">Metal</span>
              <select value={metal} onChange={(e) => setMetal(e.target.value as MetalType)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800">
                <option value="Gold">Gold</option>
                <option value="Silver">Silver</option>
                <option value="Platinum">Platinum</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-stone-500">Purity</span>
              <select value={purity} onChange={(e) => setPurity(e.target.value as PurityCode)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800">
                <option value="24K">24K</option>
                <option value="22K">22K</option>
                <option value="18K">18K</option>
                <option value="14K">14K</option>
                <option value="999">999</option>
                <option value="925">925</option>
                <option value="950">950</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-stone-500">Rate per 10g (₹)</span>
              <input type="number" required value={ratePer10g} onChange={(e) => setRatePer10g(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
            </label>
            <label className="block space-y-1">
              <span className="text-stone-500">Source / Provider</span>
              <input value={source} onChange={(e) => setSource(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800" />
            </label>
            {can('rates.update') ? (
              <button type="submit" className="w-full py-2.5 rounded-lg bg-amber-700 text-white font-semibold hover:bg-amber-800 cursor-pointer">
                Publish Rate Update
              </button>
            ) : (
              <p className="text-stone-500">Your current role has read-only rate access.</p>
            )}
          </form>
        </div>
      )}

      {tab === 'history' && (
        <div className="rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-stone-200 dark:border-stone-800 text-left text-stone-500">
                <th className="p-3">Effective Timestamp</th>
                <th className="p-3">Metal / Purity</th>
                <th className="p-3 text-right">Rate / 10g</th>
                <th className="p-3 text-right">Rate / g</th>
                <th className="p-3">Source</th>
                <th className="p-3">Approval</th>
                <th className="p-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
              {workspace.rates.map((r) => (
                <tr key={r.id}>
                  <td className="p-3 font-mono text-stone-500">{new Date(r.effectiveAt).toLocaleString('en-IN')}</td>
                  <td className="p-3 font-medium">{r.metal} {r.purity}</td>
                  <td className="p-3 text-right font-mono tabular-nums font-semibold">{formatINR(r.ratePer10g)}</td>
                  <td className="p-3 text-right font-mono tabular-nums">{formatINR(r.ratePerGram)}</td>
                  <td className="p-3">{r.source}</td>
                  <td className="p-3"><StatusText status={r.approvalStatus} tone={getStatusTone(r.approvalStatus)} /></td>
                  <td className="p-3 text-right">
                    {r.approvalStatus === 'Pending' && can('rates.approve') && (
                      <button type="button" onClick={() => handleApproveRate(r.id)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-700 text-white cursor-pointer">
                        <Check className="w-3 h-3" />
                        <span>Approve</span>
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'purity' && (
        <div className="rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-stone-200 dark:border-stone-800 text-left text-stone-500">
                <th className="p-3">Metal</th>
                <th className="p-3">Purity Code</th>
                <th className="p-3">Description</th>
                <th className="p-3 text-right">Fineness Factor</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
              {DEFAULT_PURITY_RULES.map((pr) => (
                <tr key={`${pr.metal}-${pr.purity}`}>
                  <td className="p-3 font-medium">{pr.metal}</td>
                  <td className="p-3 font-mono font-semibold">{pr.purity}</td>
                  <td className="p-3">{pr.label}</td>
                  <td className="p-3 text-right font-mono">{pr.factor.toFixed(3)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'making' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
          <form onSubmit={handleAddMakingRule} className="p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 space-y-3 h-fit">
            <h3 className="text-sm font-semibold">Add Making Charge Rule</h3>
            <select value={mkMetal} onChange={(e) => setMkMetal(e.target.value as MetalType)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800">
              <option value="Gold">Gold</option>
              <option value="Silver">Silver</option>
              <option value="Platinum">Platinum</option>
            </select>
            <input required value={mkCat} onChange={(e) => setMkCat(e.target.value)} placeholder="Category" className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800" />
            <select value={mkType} onChange={(e) => setMkType(e.target.value as MakingChargeType)} className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800">
              <option value="flat_per_gram">Flat ₹ / gram</option>
              <option value="percentage">Percentage %</option>
              <option value="fixed">Fixed ₹</option>
            </select>
            <input type="number" value={mkVal} onChange={(e) => setMkVal(Number(e.target.value))} placeholder="Making Value" className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
            <input type="number" step="0.1" value={mkWastage} onChange={(e) => setMkWastage(Number(e.target.value))} placeholder="Default Wastage %" className="w-full px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono" />
            <button type="submit" className="w-full py-2.5 rounded-lg bg-amber-700 text-white font-semibold cursor-pointer">Save Rule</button>
          </form>

          <div className="lg:col-span-2 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-stone-200 dark:border-stone-800 text-left text-stone-500">
                  <th className="p-3">Metal</th>
                  <th className="p-3">Category</th>
                  <th className="p-3">Charge Type</th>
                  <th className="p-3 text-right">Value</th>
                  <th className="p-3 text-right">Wastage %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                {workspace.makingRules.map((m) => (
                  <tr key={m.id}>
                    <td className="p-3 font-medium">{m.metal}</td>
                    <td className="p-3">{m.category}</td>
                    <td className="p-3">{m.chargeType}</td>
                    <td className="p-3 text-right font-mono">{m.chargeType === 'percentage' ? `${m.value}%` : formatINR(m.value)}</td>
                    <td className="p-3 text-right font-mono">{m.wastagePercent}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
