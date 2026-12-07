import type { UserRole } from './types';

export type PermissionKey =
  | 'dashboard.view'
  | 'billing.create'
  | 'billing.cancel'
  | 'billing.discount_override'
  | 'orders.manage'
  | 'orders.deliver'
  | 'vouchers.create'
  | 'vouchers.reverse'
  | 'inventory.view'
  | 'inventory.manage'
  | 'inventory.adjust'
  | 'rates.view'
  | 'rates.update'
  | 'rates.approve'
  | 'customers.view'
  | 'customers.manage'
  | 'finance.view'
  | 'finance.collect'
  | 'finance.refund'
  | 'procurement.manage'
  | 'jobwork.manage'
  | 'repairs.manage'
  | 'reports.view'
  | 'marketing.send'
  | 'settings.manage'
  | 'users.manage'
  | 'backup.manage'
  | 'audit.view';

export const ALL_ROLES: UserRole[] = [
  'Owner',
  'Manager',
  'Cashier',
  'InventoryExecutive',
  'KarigarCoordinator',
  'Accountant',
  'RepairDesk',
];

export const ROLE_LABELS: Record<UserRole, string> = {
  Owner: 'Owner / Super Admin',
  Manager: 'Manager',
  Cashier: 'Cashier / Sales Exec',
  InventoryExecutive: 'Inventory Executive',
  KarigarCoordinator: 'Karigar Coordinator',
  Accountant: 'Accountant',
  RepairDesk: 'Repair Desk',
};

export const DEFAULT_ROLE_PERMISSIONS: Record<UserRole, PermissionKey[]> = {
  Owner: [
    'dashboard.view',
    'billing.create',
    'billing.cancel',
    'billing.discount_override',
    'orders.manage',
    'orders.deliver',
    'vouchers.create',
    'vouchers.reverse',
    'inventory.view',
    'inventory.manage',
    'inventory.adjust',
    'rates.view',
    'rates.update',
    'rates.approve',
    'customers.view',
    'customers.manage',
    'finance.view',
    'finance.collect',
    'finance.refund',
    'procurement.manage',
    'jobwork.manage',
    'repairs.manage',
    'reports.view',
    'marketing.send',
    'settings.manage',
    'users.manage',
    'backup.manage',
    'audit.view',
  ],
  Manager: [
    'dashboard.view',
    'billing.create',
    'billing.cancel',
    'billing.discount_override',
    'orders.manage',
    'orders.deliver',
    'vouchers.create',
    'vouchers.reverse',
    'inventory.view',
    'inventory.manage',
    'inventory.adjust',
    'rates.view',
    'rates.update',
    'rates.approve',
    'customers.view',
    'customers.manage',
    'finance.view',
    'finance.collect',
    'finance.refund',
    'procurement.manage',
    'jobwork.manage',
    'repairs.manage',
    'reports.view',
    'marketing.send',
    'audit.view',
  ],
  Cashier: [
    'dashboard.view',
    'billing.create',
    'orders.manage',
    'orders.deliver',
    'vouchers.create',
    'inventory.view',
    'rates.view',
    'customers.view',
    'customers.manage',
    'finance.view',
    'finance.collect',
    'repairs.manage',
  ],
  InventoryExecutive: [
    'dashboard.view',
    'inventory.view',
    'inventory.manage',
    'inventory.adjust',
    'rates.view',
    'procurement.manage',
    'reports.view',
  ],
  KarigarCoordinator: [
    'dashboard.view',
    'orders.manage',
    'jobwork.manage',
    'rates.view',
    'inventory.view',
  ],
  Accountant: [
    'dashboard.view',
    'rates.view',
    'customers.view',
    'finance.view',
    'finance.collect',
    'finance.refund',
    'procurement.manage',
    'reports.view',
    'audit.view',
  ],
  RepairDesk: [
    'dashboard.view',
    'customers.view',
    'customers.manage',
    'repairs.manage',
    'rates.view',
    'finance.collect',
  ],
};

export function hasPermission(
  role: UserRole,
  permission: PermissionKey,
  customMatrix?: Partial<Record<UserRole, PermissionKey[]>>
): boolean {
  const matrix = customMatrix?.[role] ?? DEFAULT_ROLE_PERMISSIONS[role] ?? [];
  return matrix.includes(permission);
}
