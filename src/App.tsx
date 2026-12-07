/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { LayoutShell } from './components/LayoutShell';
import { BillingWorkspaceView } from './components/views/BillingWorkspaceView';
import { BillsListView } from './components/views/BillsListView';
import { CustomersView } from './components/views/CustomersView';
import { DashboardView } from './components/views/DashboardView';
import { FinanceView } from './components/views/FinanceView';
import { InventoryView } from './components/views/InventoryView';
import { JobWorkView } from './components/views/JobWorkView';
import { MarketingView } from './components/views/MarketingView';
import { OldMetalView } from './components/views/OldMetalView';
import { OrdersView } from './components/views/OrdersView';
import { ProcurementView } from './components/views/ProcurementView';
import { RatesView } from './components/views/RatesView';
import { RepairsView } from './components/views/RepairsView';
import { ReportsView } from './components/views/ReportsView';
import { SettingsView } from './components/views/SettingsView';
import { ErpProvider, useErp } from './context/ErpContext';

const ActiveWorkspaceRouter: React.FC = () => {
  const { activeRoute, loading, error, workspace } = useErp();

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F8F7F4] dark:bg-stone-950 flex items-center justify-center p-6">
        <div className="text-center space-y-2">
          <div className="font-display text-xl font-bold text-stone-900 dark:text-stone-100">SwarnaERP</div>
          <p className="text-sm text-stone-500 dark:text-stone-400">Initializing showroom counter and ledger...</p>
        </div>
      </div>
    );
  }

  if (error || !workspace) {
    return (
      <div className="min-h-screen bg-[#F8F7F4] dark:bg-stone-950 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl p-6 space-y-3 text-center">
          <div className="font-display text-lg font-bold text-red-700 dark:text-red-400">
            Unable to Connect to Counter Database
          </div>
          <p className="text-sm text-stone-600 dark:text-stone-300">
            {error || 'Workspace data could not be loaded.'}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="px-4 py-2 rounded-lg text-xs font-semibold bg-amber-700 text-white hover:bg-amber-800 cursor-pointer"
          >
            Retry Connection
          </button>
        </div>
      </div>
    );
  }

  const renderRoute = () => {
    switch (activeRoute) {
      case '/dashboard':
        return <DashboardView />;
      case '/billing/new':
        return <BillingWorkspaceView />;
      case '/orders/new':
        return <OrdersView key="orders-new" startNew />;
      case '/old-metal/vouchers/new':
        return <OldMetalView key="voucher-new" startNew />;
      case '/billing':
        return <BillsListView />;
      case '/orders':
        return <OrdersView key="orders-list" />;
      case '/old-metal/vouchers':
        return <OldMetalView key="voucher-list" />;
      case '/credit-notes':
        return <FinanceView key="finance-cn" initialTab="credit_notes" />;
      case '/payments/advances':
        return <FinanceView key="finance-adv" initialTab="advances" />;
      case '/finance/dues':
        return <FinanceView key="finance-dues" initialTab="dues" />;
      case '/inventory':
        return <InventoryView />;
      case '/rates':
        return <RatesView />;
      case '/customers':
        return <CustomersView />;
      case '/marketing':
        return <MarketingView />;
      case '/purchases':
        return <ProcurementView />;
      case '/job-work':
        return <JobWorkView />;
      case '/repairs':
        return <RepairsView />;
      case '/reports':
        return <ReportsView />;
      case '/settings/users':
        return <SettingsView key="settings-users" initialTab="users" />;
      case '/settings':
        return <SettingsView key="settings-shop" initialTab="shop" />;
      default:
        return <DashboardView />;
    }
  };

  return <LayoutShell>{renderRoute()}</LayoutShell>;
};

export default function App() {
  return (
    <ErpProvider>
      <ActiveWorkspaceRouter />
    </ErpProvider>
  );
}
