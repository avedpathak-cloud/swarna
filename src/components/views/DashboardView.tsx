import React, { useMemo, useState } from 'react';
import { ArrowUpRight, Coins, FilePlus2, Package, ShoppingBag, UserPlus } from 'lucide-react';
import { useErp } from '../../context/ErpContext';
import { calculateAgeingBucket, formatINR, formatWeight } from '../../lib/erpMath';
import { downloadCsv, getStatusTone, SegmentedTabs, StatusText } from '../ui/Primitives';

type DashTab = 'overview' | 'sales' | 'receivables' | 'stock_alerts';

export const DashboardView: React.FC = () => {
  const { workspace, activeBranchId, navigate, getLatestRate } = useErp();
  const [tab, setTab] = useState<DashTab>('overview');
  const [dateRange, setDateRange] = useState<'today' | '7d' | '30d' | 'all'>('30d');

  const data = useMemo(() => {
    if (!workspace) return null;
    const matchBranch = (bId: string) => activeBranchId === 'ALL' || bId === activeBranchId;
    const now = Date.now();
    const cutoffMs =
      dateRange === 'today'
        ? 86400000
        : dateRange === '7d'
        ? 7 * 86400000
        : dateRange === '30d'
        ? 30 * 86400000
        : 3650 * 86400000;
    const inDate = (iso: string) => dateRange === 'all' || now - new Date(iso).getTime() <= cutoffMs;

    const invoices = workspace.invoices.filter(
      (i) => matchBranch(i.branchId) && i.documentType === 'Tax Invoice' && i.status !== 'Cancelled' && inDate(i.createdAt)
    );
    const totalSales = invoices.reduce((s, i) => s + i.grandTotal, 0);
    const totalCollections = workspace.cashbookEntries
      .filter((c) => matchBranch(c.branchId) && c.direction === 'Inflow' && inDate(c.createdAt))
      .reduce((s, c) => s + c.amount, 0);

    const openDues = workspace.dues.filter((d) => matchBranch(d.branchId) && d.remainingAmount > 0);
    const outstandingDues = openDues.reduce((s, d) => s + d.remainingAmount, 0);

    const activeAdvances = workspace.advances.filter((a) => matchBranch(a.branchId) && a.status === 'Active');
    const advanceBalance = activeAdvances.reduce((s, a) => s + a.amount, 0);

    const branchProducts = workspace.products.filter((p) => matchBranch(p.branchId));
    const lowStock = branchProducts.filter((p) => p.quantity <= p.lowStockThreshold);

    // Cash vs UPI split
    const tenderTotals: Record<string, number> = { Cash: 0, UPI: 0, Card: 0, 'Bank Transfer': 0, Cheque: 0 };
    workspace.cashbookEntries
      .filter((c) => matchBranch(c.branchId) && c.direction === 'Inflow' && inDate(c.createdAt))
      .forEach((c) => {
        tenderTotals[c.mode] = (tenderTotals[c.mode] || 0) + c.amount;
      });

    // Staff-wise sales
    const staffMap: Record<string, { count: number; total: number }> = {};
    invoices.forEach((inv) => {
      const entry = staffMap[inv.createdBy] || { count: 0, total: 0 };
      entry.count += 1;
      entry.total += inv.grandTotal;
      staffMap[inv.createdBy] = entry;
    });

    // Category sales
    const catMap: Record<string, number> = {};
    invoices.forEach((inv) => {
      inv.lines.forEach((l) => {
        const key = `${l.metal} ${l.purity}`;
        catMap[key] = (catMap[key] || 0) + l.taxableValue;
      });
    });

    // Daily chart (last 7 days)
    const dailyBuckets: { label: string; amount: number }[] = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now - i * 86400000);
      const dayKey = d.toISOString().slice(0, 10);
      const amt = workspace.invoices
        .filter(
          (inv) =>
            matchBranch(inv.branchId) &&
            inv.documentType === 'Tax Invoice' &&
            inv.status !== 'Cancelled' &&
            inv.createdAt.slice(0, 10) === dayKey
        )
        .reduce((s, inv) => s + inv.grandTotal, 0);
      dailyBuckets.push({
        label: d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
        amount: amt,
      });
    }

    const activeCredits = workspace.creditNotes.filter((c) => matchBranch(c.branchId) && c.remainingAmount > 0);

    return {
      invoices,
      totalSales,
      totalCollections,
      outstandingDues,
      openDues,
      advanceBalance,
      lowStock,
      branchProducts,
      tenderTotals,
      staffMap,
      catMap,
      dailyBuckets,
      activeCredits,
    };
  }, [workspace, activeBranchId, dateRange]);

  if (!workspace || !data) return null;

  const maxChart = Math.max(10000, ...data.dailyBuckets.map((b) => b.amount));

  return (
    <div className="space-y-5">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedTabs
          active={tab}
          onChange={setTab}
          tabs={[
            { id: 'overview', label: 'Overview' },
            { id: 'sales', label: 'Sales' },
            { id: 'receivables', label: 'Receivables', count: data.openDues.length },
            { id: 'stock_alerts', label: 'Stock Alerts', count: data.lowStock.length },
          ]}
        />
        <div className="flex items-center gap-2">
          <select
            aria-label="Dashboard date range"
            value={dateRange}
            onChange={(e) => setDateRange(e.target.value as typeof dateRange)}
            className="text-xs font-medium px-3 py-2 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900"
          >
            <option value="today">Today</option>
            <option value="7d">Last 7 Days</option>
            <option value="30d">Last 30 Days</option>
            <option value="all">All Time</option>
          </select>
          <button
            type="button"
            onClick={() =>
              downloadCsv(
                'swarna-dashboard-sales.csv',
                ['Invoice #', 'Customer', 'Type', 'Status', 'Total', 'Paid', 'Balance'],
                data.invoices.map((i) => [
                  i.invoiceNumber,
                  i.customerName,
                  i.documentType,
                  i.status,
                  i.grandTotal,
                  i.paidAmount,
                  i.balanceDue,
                ])
              )
            }
            className="px-3 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 hover:bg-stone-50 dark:hover:bg-stone-800 cursor-pointer whitespace-nowrap"
          >
            Export CSV
          </button>
        </div>
      </div>

      {/* Quick Actions Bar */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => navigate('/billing/new')}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold bg-amber-700 text-white hover:bg-amber-800 transition-colors cursor-pointer whitespace-nowrap"
        >
          <FilePlus2 className="w-4 h-4" />
          <span>New Bill</span>
        </button>
        <button
          type="button"
          onClick={() => navigate('/orders/new')}
          className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-lg text-xs font-medium bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 hover:bg-stone-50 dark:hover:bg-stone-800 cursor-pointer whitespace-nowrap"
        >
          <ShoppingBag className="w-3.5 h-3.5 text-amber-700" />
          <span>New Order</span>
        </button>
        <button
          type="button"
          onClick={() => navigate('/old-metal/vouchers/new')}
          className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-lg text-xs font-medium bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 hover:bg-stone-50 dark:hover:bg-stone-800 cursor-pointer whitespace-nowrap"
        >
          <Coins className="w-3.5 h-3.5 text-amber-700" />
          <span>New Voucher</span>
        </button>
        <button
          type="button"
          onClick={() => navigate('/customers')}
          className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-lg text-xs font-medium bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 hover:bg-stone-50 dark:hover:bg-stone-800 cursor-pointer whitespace-nowrap"
        >
          <UserPlus className="w-3.5 h-3.5 text-stone-500" />
          <span>Add Customer</span>
        </button>
        <button
          type="button"
          onClick={() => navigate('/inventory')}
          className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-lg text-xs font-medium bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 hover:bg-stone-50 dark:hover:bg-stone-800 cursor-pointer whitespace-nowrap"
        >
          <Package className="w-3.5 h-3.5 text-stone-500" />
          <span>Stock Entry</span>
        </button>
      </div>

      {tab === 'overview' && (
        <>
          {/* KPI Grid (6 core KPIs with drill-down) */}
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
            {[
              { label: 'Sales Volume', val: formatINR(data.totalSales), sub: `${data.invoices.length} invoices`, route: '/billing' as const },
              { label: 'Invoice Count', val: String(data.invoices.length), sub: 'Finalized bills', route: '/billing' as const },
              { label: 'Collections', val: formatINR(data.totalCollections), sub: 'Cash + UPI + Bank', route: '/payments/advances' as const },
              { label: 'Outstanding Dues', val: formatINR(data.outstandingDues), sub: `${data.openDues.length} open records`, route: '/finance/dues' as const },
              { label: 'Advance Balance', val: formatINR(data.advanceBalance), sub: 'Active order deposits', route: '/payments/advances' as const },
              { label: 'Stock Alerts', val: String(data.lowStock.length), sub: 'Below threshold', route: '/inventory' as const },
            ].map((kpi) => (
              <button
                key={kpi.label}
                type="button"
                onClick={() => navigate(kpi.route)}
                className="text-left p-4 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 hover:border-amber-600/50 transition-colors cursor-pointer group"
              >
                <div className="flex items-center justify-between text-xs text-stone-500 dark:text-stone-400">
                  <span>{kpi.label}</span>
                  <ArrowUpRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 transition-opacity text-amber-700" />
                </div>
                <div className="mt-1.5 text-lg font-bold font-mono tabular-nums text-stone-900 dark:text-stone-50 truncate">
                  {kpi.val}
                </div>
                <div className="mt-1 text-[11px] text-stone-500 dark:text-stone-400 truncate">{kpi.sub}</div>
              </button>
            ))}
          </div>

          {/* Live Metal Rates Strip & 7-Day Sales Chart */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="text-sm font-semibold text-stone-900 dark:text-stone-100">Daily Sales Trend</h2>
                  <p className="text-xs text-stone-500">7-day finalized tax invoice volume</p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('/reports')}
                  className="text-xs font-medium text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
                >
                  Open Reports
                </button>
              </div>
              <div className="h-44 flex items-end gap-2 sm:gap-4 pt-4">
                {data.dailyBuckets.map((b) => {
                  const pct = Math.max(4, Math.round((b.amount / maxChart) * 100));
                  return (
                    <div key={b.label} className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end">
                      <span className="text-[10px] font-mono tabular-nums text-stone-500">
                        {b.amount > 0 ? `${Math.round(b.amount / 1000)}k` : '0'}
                      </span>
                      <div className="w-full max-w-[40px] bg-stone-100 dark:bg-stone-800 rounded-t-md h-32 flex items-end overflow-hidden">
                        <div
                          style={{ height: `${pct}%` }}
                          className="w-full bg-amber-700 dark:bg-amber-500 rounded-t-md transition-all"
                        />
                      </div>
                      <span className="text-[11px] text-stone-500 whitespace-nowrap">{b.label}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h2 className="text-sm font-semibold text-stone-900 dark:text-stone-100">Today&apos;s Metal Rates</h2>
                  <button
                    type="button"
                    onClick={() => navigate('/rates')}
                    className="text-xs font-medium text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
                  >
                    Update
                  </button>
                </div>
                <div className="divide-y divide-stone-100 dark:divide-stone-800 font-mono tabular-nums text-xs">
                  {[
                    { label: 'Gold 24K (999)', val: getLatestRate('Gold', '24K') * 10, unit: '/10g' },
                    { label: 'Gold 22K (916)', val: getLatestRate('Gold', '22K') * 10, unit: '/10g' },
                    { label: 'Gold 18K (750)', val: getLatestRate('Gold', '18K') * 10, unit: '/10g' },
                    { label: 'Silver 999', val: getLatestRate('Silver', '999') * 10, unit: '/10g' },
                    { label: 'Platinum 950', val: getLatestRate('Platinum', '950') * 10, unit: '/10g' },
                  ].map((r) => (
                    <div key={r.label} className="py-2.5 flex items-center justify-between">
                      <span className="font-sans text-stone-600 dark:text-stone-300">{r.label}</span>
                      <span className="font-semibold text-stone-900 dark:text-stone-100">
                        {formatINR(r.val)} <span className="text-stone-400 font-normal">{r.unit}</span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Recent Bills & Due/Credit Summary */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-semibold">Recent Bills & Estimates</h2>
                <button
                  type="button"
                  onClick={() => navigate('/billing')}
                  className="text-xs font-medium text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
                >
                  View All Bills
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-stone-200 dark:border-stone-800 text-left text-stone-500">
                      <th className="py-2 pr-3">Invoice #</th>
                      <th className="py-2 pr-3">Customer</th>
                      <th className="py-2 pr-3">Type</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                    {workspace.invoices.slice(0, 6).map((inv) => (
                      <tr
                        key={inv.id}
                        onClick={() => navigate('/billing', inv.id)}
                        className="hover:bg-stone-50 dark:hover:bg-stone-800/60 cursor-pointer"
                      >
                        <td className="py-2.5 pr-3 font-mono font-semibold text-amber-800 dark:text-amber-400">
                          {inv.invoiceNumber}
                        </td>
                        <td className="py-2.5 pr-3 font-medium">{inv.customerName}</td>
                        <td className="py-2.5 pr-3 text-stone-500">{inv.documentType}</td>
                        <td className="py-2.5 pr-3">
                          <StatusText status={inv.status} tone={getStatusTone(inv.status)} />
                        </td>
                        <td className="py-2.5 text-right font-mono tabular-nums font-semibold">
                          {formatINR(inv.grandTotal)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold">Dues & Customer Credits</h2>
                <button
                  type="button"
                  onClick={() => navigate('/finance/dues')}
                  className="text-xs font-medium text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
                >
                  Open Dues
                </button>
              </div>
              <div className="space-y-2.5">
                {data.openDues.slice(0, 4).map((d) => (
                  <div key={d.id} className="flex items-center justify-between text-xs pb-2 border-b border-stone-100 dark:border-stone-800">
                    <div>
                      <div className="font-medium">{d.customerName}</div>
                      <div className="text-[11px] text-stone-500 font-mono">{d.invoiceNumber || 'Account Due'} · Due {d.dueDate}</div>
                    </div>
                    <div className="font-mono tabular-nums font-semibold text-red-700 dark:text-red-400">
                      {formatINR(d.remainingAmount)}
                    </div>
                  </div>
                ))}
                {data.openDues.length === 0 && (
                  <p className="text-xs text-stone-500">All customer dues cleared.</p>
                )}
              </div>
              <div className="pt-2 border-t border-stone-200 dark:border-stone-800 flex items-center justify-between text-xs">
                <span className="text-stone-500">Active Credit Notes ({data.activeCredits.length})</span>
                <button
                  type="button"
                  onClick={() => navigate('/credit-notes')}
                  className="font-mono font-semibold text-amber-700 dark:text-amber-400 cursor-pointer"
                >
                  {formatINR(data.activeCredits.reduce((s, c) => s + c.remainingAmount, 0))}
                </button>
              </div>
            </div>
          </div>
        </>
      )}

      {tab === 'sales' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800">
            <h3 className="text-sm font-semibold mb-3">Cash vs UPI & Tender Mix</h3>
            <div className="space-y-2.5 text-xs">
              {Object.entries(data.tenderTotals).map(([mode, amt]) => (
                <div key={mode} className="flex items-center justify-between py-1.5 border-b border-stone-100 dark:border-stone-800">
                  <span>{mode}</span>
                  <span className="font-mono tabular-nums font-semibold">{formatINR(amt)}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800">
            <h3 className="text-sm font-semibold mb-3">Top Metals & Purities</h3>
            <div className="space-y-2.5 text-xs">
              {Object.entries(data.catMap).map(([cat, amt]) => (
                <div key={cat} className="flex items-center justify-between py-1.5 border-b border-stone-100 dark:border-stone-800">
                  <span>{cat}</span>
                  <span className="font-mono tabular-nums font-semibold">{formatINR(amt)}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800">
            <h3 className="text-sm font-semibold mb-3">Staff-Wise Performance</h3>
            <div className="space-y-2.5 text-xs">
              {Object.entries(data.staffMap).map(([staff, stat]) => (
                <div key={staff} className="flex items-center justify-between py-1.5 border-b border-stone-100 dark:border-stone-800">
                  <div>
                    <div className="font-medium">{staff}</div>
                    <div className="text-[11px] text-stone-500">{stat.count} bills</div>
                  </div>
                  <span className="font-mono tabular-nums font-semibold">{formatINR(stat.total)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'receivables' && (
        <div className="p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 overflow-x-auto">
          <h3 className="text-sm font-semibold mb-3">Customer Receivables & Ageing</h3>
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-stone-200 dark:border-stone-800 text-left text-stone-500">
                <th className="py-2 pr-3">Customer</th>
                <th className="py-2 pr-3">Invoice</th>
                <th className="py-2 pr-3">Due Date</th>
                <th className="py-2 pr-3">Ageing Bucket</th>
                <th className="py-2 pr-3">Collector</th>
                <th className="py-2 text-right">Remaining</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
              {data.openDues.map((d) => {
                const age = calculateAgeingBucket(d.dueDate, d.remainingAmount);
                return (
                  <tr key={d.id} className="hover:bg-stone-50 dark:hover:bg-stone-800/50 cursor-pointer" onClick={() => navigate('/finance/dues')}>
                    <td className="py-2.5 pr-3 font-medium">{d.customerName}</td>
                    <td className="py-2.5 pr-3 font-mono">{d.invoiceNumber || '-'}</td>
                    <td className="py-2.5 pr-3 font-mono">{d.dueDate}</td>
                    <td className="py-2.5 pr-3">
                      <StatusText status={`${age.bucket} (${age.daysOverdue}d)`} tone={age.daysOverdue > 0 ? 'danger' : 'warning'} />
                    </td>
                    <td className="py-2.5 pr-3">{d.collector}</td>
                    <td className="py-2.5 text-right font-mono tabular-nums font-semibold">{formatINR(d.remainingAmount)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'stock_alerts' && (
        <div className="p-5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 overflow-x-auto">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold">Low Stock & Stock Ageing Alerts</h3>
            <button
              type="button"
              onClick={() => navigate('/inventory')}
              className="text-xs font-semibold text-amber-700 hover:underline cursor-pointer"
            >
              Manage Inventory
            </button>
          </div>
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-stone-200 dark:border-stone-800 text-left text-stone-500">
                <th className="py-2 pr-3">SKU</th>
                <th className="py-2 pr-3">Product</th>
                <th className="py-2 pr-3">Metal / Purity</th>
                <th className="py-2 pr-3">Vault</th>
                <th className="py-2 pr-3 text-right">Net Wt</th>
                <th className="py-2 text-right">Qty / Min</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
              {data.lowStock.map((p) => (
                <tr key={p.id}>
                  <td className="py-2.5 pr-3 font-mono">{p.sku}</td>
                  <td className="py-2.5 pr-3 font-medium">{p.name}</td>
                  <td className="py-2.5 pr-3">{p.metal} {p.purity}</td>
                  <td className="py-2.5 pr-3">{p.vaultLocation}</td>
                  <td className="py-2.5 pr-3 text-right font-mono tabular-nums">{formatWeight(p.netWeight)}</td>
                  <td className="py-2.5 text-right font-mono tabular-nums text-red-700 font-semibold">
                    {p.quantity} / {p.lowStockThreshold}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
