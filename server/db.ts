import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { DEFAULT_ROLE_PERMISSIONS } from '../src/lib/rbac.ts';
import type { UserRole } from '../src/lib/types.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'swarna_erp.db');

let dbInstance: DatabaseSync | null = null;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, hashHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hashHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  initSchema(db);
  seedIfEmpty(db);
  dbInstance = db;
  return db;
}

function initSchema(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS branches (
      id TEXT PRIMARY KEY,
      shop_id TEXT NOT NULL,
      name TEXT NOT NULL,
      code TEXT NOT NULL,
      address TEXT NOT NULL,
      phone TEXT NOT NULL,
      gstin TEXT NOT NULL,
      is_default INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS settings (
      shop_id TEXT PRIMARY KEY,
      data_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS role_permissions (
      role TEXT PRIMARY KEY,
      permissions_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS staff_users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      username TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL,
      phone TEXT NOT NULL,
      role TEXT NOT NULL,
      branch_id TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      mfa_enabled INTEGER NOT NULL DEFAULT 0,
      last_login_at TEXT
    );

    CREATE TABLE IF NOT EXISTS login_history (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      username TEXT NOT NULL,
      role TEXT NOT NULL,
      device TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS metal_rates (
      id TEXT PRIMARY KEY,
      shop_id TEXT NOT NULL,
      branch_id TEXT NOT NULL,
      metal TEXT NOT NULL,
      purity TEXT NOT NULL,
      rate_per_10g REAL NOT NULL,
      rate_per_gram REAL NOT NULL,
      source TEXT NOT NULL,
      approval_status TEXT NOT NULL,
      approved_by TEXT NOT NULL,
      effective_at TEXT NOT NULL,
      created_by TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS making_rules (
      id TEXT PRIMARY KEY,
      metal TEXT NOT NULL,
      category TEXT NOT NULL,
      charge_type TEXT NOT NULL,
      value REAL NOT NULL,
      wastage_percent REAL NOT NULL
    );

    CREATE TABLE IF NOT EXISTS customers (
      id TEXT PRIMARY KEY,
      shop_id TEXT NOT NULL,
      branch_id TEXT NOT NULL,
      name TEXT NOT NULL,
      mobile TEXT NOT NULL,
      email TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      gstin TEXT NOT NULL DEFAULT '',
      pan TEXT NOT NULL DEFAULT '',
      tags_json TEXT NOT NULL DEFAULT '[]',
      birthday TEXT NOT NULL DEFAULT '',
      anniversary TEXT NOT NULL DEFAULT '',
      whatsapp_opt_in INTEGER NOT NULL DEFAULT 1,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS categories (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      hsn TEXT NOT NULL,
      default_making_type TEXT NOT NULL,
      default_making_value REAL NOT NULL
    );

    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      shop_id TEXT NOT NULL,
      branch_id TEXT NOT NULL,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      sku TEXT NOT NULL,
      barcode TEXT NOT NULL,
      huid TEXT NOT NULL DEFAULT '',
      hsn TEXT NOT NULL DEFAULT '7113',
      metal TEXT NOT NULL,
      purity TEXT NOT NULL,
      gross_weight REAL NOT NULL,
      stone_weight REAL NOT NULL DEFAULT 0,
      net_weight REAL NOT NULL,
      stone_details TEXT NOT NULL DEFAULT '',
      stone_charge REAL NOT NULL DEFAULT 0,
      making_charge_type TEXT NOT NULL,
      making_charge_value REAL NOT NULL,
      wastage_percent REAL NOT NULL DEFAULT 0,
      hallmark_charge REAL NOT NULL DEFAULT 45,
      quantity INTEGER NOT NULL DEFAULT 1,
      low_stock_threshold INTEGER NOT NULL DEFAULT 1,
      vault_location TEXT NOT NULL DEFAULT 'Main Counter',
      status TEXT NOT NULL DEFAULT 'In Stock',
      cost_price REAL NOT NULL DEFAULT 0,
      image_url TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS stock_movements (
      id TEXT PRIMARY KEY,
      branch_id TEXT NOT NULL,
      product_id TEXT NOT NULL,
      product_name TEXT NOT NULL,
      sku TEXT NOT NULL,
      movement_type TEXT NOT NULL,
      qty_delta INTEGER NOT NULL,
      weight_delta REAL NOT NULL,
      from_location TEXT NOT NULL DEFAULT '',
      to_location TEXT NOT NULL DEFAULT '',
      reference_type TEXT NOT NULL DEFAULT '',
      reference_id TEXT NOT NULL DEFAULT '',
      reason TEXT NOT NULL DEFAULT '',
      actor TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS invoices (
      id TEXT PRIMARY KEY,
      shop_id TEXT NOT NULL,
      branch_id TEXT NOT NULL,
      invoice_number TEXT NOT NULL UNIQUE,
      document_type TEXT NOT NULL,
      status TEXT NOT NULL,
      customer_id TEXT,
      customer_name TEXT NOT NULL,
      customer_mobile TEXT NOT NULL,
      tax_mode TEXT NOT NULL,
      data_json TEXT NOT NULL,
      grand_total REAL NOT NULL,
      paid_amount REAL NOT NULL,
      balance_due REAL NOT NULL,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      branch_id TEXT NOT NULL,
      order_number TEXT NOT NULL UNIQUE,
      customer_id TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      status TEXT NOT NULL,
      priority TEXT NOT NULL,
      promised_date TEXT NOT NULL,
      data_json TEXT NOT NULL,
      estimated_total REAL NOT NULL,
      advance_paid REAL NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS old_metal_vouchers (
      id TEXT PRIMARY KEY,
      branch_id TEXT NOT NULL,
      voucher_number TEXT NOT NULL UNIQUE,
      customer_id TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      status TEXT NOT NULL,
      amount REAL NOT NULL,
      data_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS advances (
      id TEXT PRIMARY KEY,
      branch_id TEXT NOT NULL,
      receipt_number TEXT NOT NULL UNIQUE,
      customer_id TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      order_id TEXT,
      amount REAL NOT NULL,
      status TEXT NOT NULL,
      data_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS credit_notes (
      id TEXT PRIMARY KEY,
      branch_id TEXT NOT NULL,
      credit_note_number TEXT NOT NULL UNIQUE,
      customer_id TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      original_amount REAL NOT NULL,
      utilized_amount REAL NOT NULL,
      remaining_amount REAL NOT NULL,
      status TEXT NOT NULL,
      data_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS due_records (
      id TEXT PRIMARY KEY,
      branch_id TEXT NOT NULL,
      customer_id TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      invoice_id TEXT,
      invoice_number TEXT,
      due_amount REAL NOT NULL,
      paid_amount REAL NOT NULL,
      remaining_amount REAL NOT NULL,
      due_date TEXT NOT NULL,
      status TEXT NOT NULL,
      data_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ledger_entries (
      id TEXT PRIMARY KEY,
      branch_id TEXT NOT NULL,
      customer_id TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      entry_type TEXT NOT NULL,
      amount REAL NOT NULL,
      reference_type TEXT NOT NULL,
      reference_id TEXT NOT NULL,
      reference_number TEXT NOT NULL,
      description TEXT NOT NULL,
      actor TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS cashbook_entries (
      id TEXT PRIMARY KEY,
      branch_id TEXT NOT NULL,
      direction TEXT NOT NULL,
      mode TEXT NOT NULL,
      amount REAL NOT NULL,
      category TEXT NOT NULL,
      reference_type TEXT NOT NULL,
      reference_id TEXT NOT NULL,
      reference_number TEXT NOT NULL,
      description TEXT NOT NULL,
      actor TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS suppliers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      firm_name TEXT NOT NULL,
      mobile TEXT NOT NULL,
      email TEXT NOT NULL DEFAULT '',
      gstin TEXT NOT NULL DEFAULT '',
      pan TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      payable_balance REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS purchase_bills (
      id TEXT PRIMARY KEY,
      branch_id TEXT NOT NULL,
      bill_number TEXT NOT NULL UNIQUE,
      supplier_id TEXT NOT NULL,
      supplier_name TEXT NOT NULL,
      status TEXT NOT NULL,
      grand_total REAL NOT NULL,
      paid_amount REAL NOT NULL,
      data_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS supplier_payments (
      id TEXT PRIMARY KEY,
      supplier_id TEXT NOT NULL,
      supplier_name TEXT NOT NULL,
      purchase_bill_id TEXT,
      amount REAL NOT NULL,
      mode TEXT NOT NULL,
      reference TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      actor TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS karigars (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      phone TEXT NOT NULL,
      specialization TEXT NOT NULL,
      wastage_tolerance_pct REAL NOT NULL,
      labour_rate_per_gram REAL NOT NULL,
      active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS job_cards (
      id TEXT PRIMARY KEY,
      branch_id TEXT NOT NULL,
      job_number TEXT NOT NULL UNIQUE,
      karigar_id TEXT NOT NULL,
      karigar_name TEXT NOT NULL,
      status TEXT NOT NULL,
      data_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS repair_tokens (
      id TEXT PRIMARY KEY,
      branch_id TEXT NOT NULL,
      token_number TEXT NOT NULL UNIQUE,
      customer_id TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      status TEXT NOT NULL,
      data_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS message_templates (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      body TEXT NOT NULL,
      approval_status TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS message_logs (
      id TEXT PRIMARY KEY,
      customer_id TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      mobile TEXT NOT NULL,
      channel TEXT NOT NULL,
      template_name TEXT NOT NULL,
      message_body TEXT NOT NULL,
      status TEXT NOT NULL,
      campaign_id TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      branch_id TEXT NOT NULL,
      actor TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      before_value TEXT,
      after_value TEXT,
      reason TEXT NOT NULL,
      source_device TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS idempotency_keys (
      key_id TEXT PRIMARY KEY,
      response_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);
}

function seedIfEmpty(db: DatabaseSync) {
  const existing = db.prepare('SELECT COUNT(*) AS cnt FROM branches').get() as { cnt: number };
  if (existing.cnt > 0) return;

  const now = new Date('2026-12-07T09:30:00.000Z');
  const iso = (daysOffset = 0, hoursOffset = 0) => {
    const d = new Date(now.getTime() + daysOffset * 86400000 + hoursOffset * 3600000);
    return d.toISOString();
  };

  // Branches
  const insertBranch = db.prepare(
    'INSERT INTO branches (id, shop_id, name, code, address, phone, gstin, is_default) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  );
  insertBranch.run(
    'br-main',
    'shop-1',
    'Zaveri Bazaar Flagship',
    'ZB-01',
    '142 Sheikh Memon St, Zaveri Bazaar, Mumbai 400002',
    '+91 22 2340 8890',
    '27AABCS1429B1ZS',
    1
  );
  insertBranch.run(
    'br-bandra',
    'shop-1',
    'Bandra Boutique',
    'BB-02',
    'Hill Road, Bandra West, Mumbai 400050',
    '+91 22 2642 7711',
    '27AABCS1429B1ZS',
    0
  );

  // Settings
  const defaultSettings = {
    shopId: 'shop-1',
    shopName: 'Swarna Heritage Jewellers',
    ownerName: 'Rajeshwari Soni',
    address: '142 Sheikh Memon St, Zaveri Bazaar, Mumbai 400002',
    phone: '+91 22 2340 8890',
    email: 'accounts@swarnaheritage.in',
    gstin: '27AABCS1429B1ZS',
    pan: 'AABCS1429B',
    stateCode: '27',
    language: 'English',
    theme: 'light',
    dateFormat: 'DD/MM/YYYY',
    decimalPrecision: 2,
    defaultTaxMode: 'intra_cgst_sgst',
    hallmarkChargeDefault: 45,
    oldMetalMeltingDeductionPct: 2.0,
    requireFullPaymentBeforeDelivery: true,
    allowNegativeStock: false,
    creditNoteValidityDays: 180,
    pdfTemplate: 'Classic',
    printLayout: 'A4',
    invoiceFooterTerms: 'Subject to Mumbai Jurisdiction. Certified BIS 916 HUID Hallmarked Jewellery. Goods once sold can be exchanged per buyback policy.',
    watermarkText: 'SWARNA HERITAGE',
    whatsappProvider: 'Meta Official Cloud API',
    whatsappEnabled: true,
    numbering: {
      invoice: { prefix: 'INV-2627-', nextNumber: 1004 },
      estimate: { prefix: 'EST-2627-', nextNumber: 204 },
      order: { prefix: 'ORD-2627-', nextNumber: 304 },
      voucher: { prefix: 'OMV-2627-', nextNumber: 403 },
      advance: { prefix: 'ADV-2627-', nextNumber: 503 },
      creditNote: { prefix: 'CN-2627-', nextNumber: 602 },
      purchase: { prefix: 'PUR-2627-', nextNumber: 702 },
      jobCard: { prefix: 'JOB-2627-', nextNumber: 803 },
      repair: { prefix: 'REP-2627-', nextNumber: 903 },
    },
    taxConfig: {
      id: 'tax-in-2026',
      name: 'Indian Jewellery GST (3%)',
      effectiveFrom: '2026-04-01',
      cgstPercent: 1.5,
      sgstPercent: 1.5,
      igstPercent: 3.0,
      makingGstPercent: 5.0,
      defaultHsnJewellery: '7113',
      defaultHsnService: '9988',
    },
  };
  db.prepare('INSERT INTO settings (shop_id, data_json) VALUES (?, ?)').run('shop-1', JSON.stringify(defaultSettings));

  // Role permissions
  const insertRolePerm = db.prepare('INSERT INTO role_permissions (role, permissions_json) VALUES (?, ?)');
  (Object.keys(DEFAULT_ROLE_PERMISSIONS) as UserRole[]).forEach((r) => {
    insertRolePerm.run(r, JSON.stringify(DEFAULT_ROLE_PERMISSIONS[r]));
  });

  // Staff users (7 roles)
  const insertUser = db.prepare(
    'INSERT INTO staff_users (id, name, username, email, phone, role, branch_id, password_hash, active, mfa_enabled, last_login_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  const demoPass = hashPassword('Swarna@2026');
  insertUser.run('usr-owner', 'Rajeshwari Soni', 'owner', 'rajeshwari@swarnaheritage.in', '+91 98201 11001', 'Owner', 'br-main', demoPass, 1, 1, iso(0, -1));
  insertUser.run('usr-mgr', 'Vikram Mehta', 'manager', 'vikram@swarnaheritage.in', '+91 98201 11002', 'Manager', 'br-main', demoPass, 1, 0, iso(0, -2));
  insertUser.run('usr-cash', 'Pooja Deshmukh', 'cashier', 'pooja@swarnaheritage.in', '+91 98201 11003', 'Cashier', 'br-main', demoPass, 1, 0, iso(0, -2));
  insertUser.run('usr-inv', 'Arjun Kulkarni', 'inventory', 'arjun@swarnaheritage.in', '+91 98201 11004', 'InventoryExecutive', 'br-main', demoPass, 1, 0, iso(-1));
  insertUser.run('usr-kar', 'Mahesh Verma', 'karigar_coord', 'mahesh@swarnaheritage.in', '+91 98201 11005', 'KarigarCoordinator', 'br-main', demoPass, 1, 0, iso(-1));
  insertUser.run('usr-acc', 'Neha Chawla', 'accountant', 'neha@swarnaheritage.in', '+91 98201 11006', 'Accountant', 'br-main', demoPass, 1, 1, iso(-1));
  insertUser.run('usr-rep', 'Sanjay Tiwari', 'repairdesk', 'sanjay@swarnaheritage.in', '+91 98201 11007', 'RepairDesk', 'br-main', demoPass, 1, 0, iso(-2));

  // Metal Rates (today + history)
  const insertRate = db.prepare(
    'INSERT INTO metal_rates (id, shop_id, branch_id, metal, purity, rate_per_10g, rate_per_gram, source, approval_status, approved_by, effective_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  insertRate.run('rt-1', 'shop-1', 'br-main', 'Gold', '24K', 79800, 7980, 'IBJA Bullion Feed', 'Approved', 'Rajeshwari Soni', iso(0, -2), 'Vikram Mehta');
  insertRate.run('rt-2', 'shop-1', 'br-main', 'Gold', '22K', 73150, 7315, 'IBJA Bullion Feed', 'Approved', 'Rajeshwari Soni', iso(0, -2), 'Vikram Mehta');
  insertRate.run('rt-3', 'shop-1', 'br-main', 'Gold', '18K', 59850, 5985, 'IBJA Bullion Feed', 'Approved', 'Rajeshwari Soni', iso(0, -2), 'Vikram Mehta');
  insertRate.run('rt-4', 'shop-1', 'br-main', 'Gold', '14K', 46680, 4668, 'IBJA Bullion Feed', 'Approved', 'Rajeshwari Soni', iso(0, -2), 'Vikram Mehta');
  insertRate.run('rt-5', 'shop-1', 'br-main', 'Silver', '999', 960, 96, 'IBJA Silver Spot', 'Approved', 'Rajeshwari Soni', iso(0, -2), 'Vikram Mehta');
  insertRate.run('rt-6', 'shop-1', 'br-main', 'Silver', '925', 890, 89, 'IBJA Silver Spot', 'Approved', 'Rajeshwari Soni', iso(0, -2), 'Vikram Mehta');
  insertRate.run('rt-7', 'shop-1', 'br-main', 'Platinum', '950', 34500, 3450, 'PGI India Index', 'Approved', 'Rajeshwari Soni', iso(0, -2), 'Vikram Mehta');
  // Historical rates
  insertRate.run('rt-h1', 'shop-1', 'br-main', 'Gold', '22K', 72600, 7260, 'IBJA Bullion Feed', 'Approved', 'Rajeshwari Soni', iso(-1), 'Vikram Mehta');
  insertRate.run('rt-h2', 'shop-1', 'br-main', 'Gold', '22K', 72150, 7215, 'IBJA Bullion Feed', 'Approved', 'Rajeshwari Soni', iso(-2), 'Vikram Mehta');
  insertRate.run('rt-h3', 'shop-1', 'br-main', 'Gold', '24K', 79200, 7920, 'IBJA Bullion Feed', 'Approved', 'Rajeshwari Soni', iso(-1), 'Vikram Mehta');

  // Making Rules
  const insertMaking = db.prepare(
    'INSERT INTO making_rules (id, metal, category, charge_type, value, wastage_percent) VALUES (?, ?, ?, ?, ?, ?)'
  );
  insertMaking.run('mk-1', 'Gold', 'Necklace', 'percentage', 12, 2.5);
  insertMaking.run('mk-2', 'Gold', 'Bangle', 'flat_per_gram', 750, 1.5);
  insertMaking.run('mk-3', 'Gold', 'Ring', 'flat_per_gram', 850, 2.0);
  insertMaking.run('mk-4', 'Gold', 'Coin/Bar', 'fixed', 500, 0);
  insertMaking.run('mk-5', 'Silver', 'Anklet', 'flat_per_gram', 35, 1.0);
  insertMaking.run('mk-6', 'Platinum', 'Ring', 'flat_per_gram', 1400, 2.0);

  // Categories
  const insertCat = db.prepare(
    'INSERT INTO categories (id, name, hsn, default_making_type, default_making_value) VALUES (?, ?, ?, ?, ?)'
  );
  insertCat.run('cat-1', 'Necklace', '7113', 'percentage', 12);
  insertCat.run('cat-2', 'Bangle', '7113', 'flat_per_gram', 750);
  insertCat.run('cat-3', 'Ring', '7113', 'flat_per_gram', 850);
  insertCat.run('cat-4', 'Earrings', '7113', 'flat_per_gram', 800);
  insertCat.run('cat-5', 'Chain', '7113', 'flat_per_gram', 600);
  insertCat.run('cat-6', 'Mangalsutra', '7113', 'percentage', 14);
  insertCat.run('cat-7', 'Coin/Bar', '7114', 'fixed', 500);
  insertCat.run('cat-8', 'Anklet', '7113', 'flat_per_gram', 35);

  // Customers
  const insertCust = db.prepare(
    'INSERT INTO customers (id, shop_id, branch_id, name, mobile, email, address, gstin, pan, tags_json, birthday, anniversary, whatsapp_opt_in, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  insertCust.run('cust-1', 'shop-1', 'br-main', 'Ananya Deshpande', '9820411223', 'ananya.d@gmail.com', '402 Sea Breeze, Worli, Mumbai', '', 'AFZPD4421K', JSON.stringify(['Bridal', 'VIP']), '1991-04-18', '2019-12-12', 1, 'Prefers antique temple gold finish', iso(-45));
  insertCust.run('cust-2', 'shop-1', 'br-main', 'Rohan Malhotra', '9819055678', 'rohan.m@outlook.com', '12B Pali Hill, Bandra West, Mumbai', '27AADCM1199K1Z2', 'AADCM1199K', JSON.stringify(['VIP']), '1986-09-04', '2015-02-21', 1, 'Corporate gift coin buyer', iso(-30));
  insertCust.run('cust-3', 'shop-1', 'br-main', 'Meenakshi Iyer', '9833177889', 'meenakshi.iyer@yahoo.com', 'Matunga East, Mumbai 400019', '', '', JSON.stringify(['Regular']), '1978-11-29', '', 1, '22K Kundan & South Indian sets', iso(-25));
  insertCust.run('cust-4', 'shop-1', 'br-main', 'Harshad Parekh', '9821133445', 'harshad.parekh@corp.in', 'Opera House, Mumbai 400004', '27AAACP8821L1Z5', 'AAACP8821L', JSON.stringify(['Wholesale']), '1975-06-15', '2003-05-10', 1, 'Bulk bullion & bangles', iso(-20));
  insertCust.run('cust-5', 'shop-1', 'br-main', 'Kavita Singhania', '9867299001', 'kavita.s@gmail.com', 'Juhu Tara Road, Mumbai 400049', '', '', JSON.stringify(['Bridal']), '1994-01-22', '', 0, 'Opted out of promotional WA', iso(-10));

  // Products
  const insertProd = db.prepare(
    `INSERT INTO products (
      id, shop_id, branch_id, name, category, sku, barcode, huid, hsn, metal, purity,
      gross_weight, stone_weight, net_weight, stone_details, stone_charge,
      making_charge_type, making_charge_value, wastage_percent, hallmark_charge,
      quantity, low_stock_threshold, vault_location, status, cost_price, image_url, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  insertProd.run('prd-1', 'shop-1', 'br-main', 'Maharani Temple Choker', 'Necklace', 'SW-NK-101', '89010100101', 'HUID92A1', '7113', 'Gold', '22K', 44.2, 2.2, 42.0, 'Ruby Kemp 2.2g', 8500, 'percentage', 12, 2.0, 53.1, 2, 1, 'Safe Vault A', 'In Stock', 295000, '', iso(-20));
  insertProd.run('prd-2', 'shop-1', 'br-main', 'Patla Kada Bangle Pair', 'Bangle', 'SW-BG-102', '89010100102', 'HUID92B4', '7113', 'Gold', '22K', 32.5, 0, 32.5, '', 0, 'flat_per_gram', 750, 1.5, 90, 3, 1, 'Display Tray 1', 'In Stock', 228000, '', iso(-18));
  insertProd.run('prd-3', 'shop-1', 'br-main', 'Solitaire Illusion Ring', 'Ring', 'SW-RG-103', '89010100103', 'HUID75C9', '7113', 'Gold', '18K', 5.8, 0.45, 5.35, 'EF-VVS Diamond 0.45ct', 42000, 'flat_per_gram', 950, 1.5, 53.1, 4, 2, 'Main Counter', 'In Stock', 68000, '', iso(-15));
  insertProd.run('prd-4', 'shop-1', 'br-main', 'Vati Mangalsutra 22K', 'Mangalsutra', 'SW-MS-104', '89010100104', 'HUID92D2', '7113', 'Gold', '22K', 19.4, 1.2, 18.2, 'Black Beads 1.2g', 1200, 'percentage', 14, 2.0, 53.1, 2, 1, 'Display Tray 2', 'In Stock', 132000, '', iso(-14));
  insertProd.run('prd-5', 'shop-1', 'br-main', 'Lakshmi Gold Coin 10g', 'Coin/Bar', 'SW-CN-105', '89010100105', 'HUID99E8', '7114', 'Gold', '24K', 10.0, 0, 10.0, '', 0, 'fixed', 500, 0, 45, 12, 5, 'Safe Vault A', 'In Stock', 77500, '', iso(-12));
  insertProd.run('prd-6', 'shop-1', 'br-main', 'Jhumka Filigree Earrings', 'Earrings', 'SW-ER-106', '89010100106', 'HUID92F5', '7113', 'Gold', '22K', 14.8, 0.3, 14.5, 'Pearl Drops', 1800, 'flat_per_gram', 820, 2.0, 53.1, 1, 2, 'Main Counter', 'In Stock', 104000, '', iso(-10));
  insertProd.run('prd-7', 'shop-1', 'br-main', 'Nawabi Hollow Chain 22"', 'Chain', 'SW-CH-107', '89010100107', 'HUID92G7', '7113', 'Gold', '22K', 24.0, 0, 24.0, '', 0, 'flat_per_gram', 620, 1.5, 53.1, 3, 1, 'Main Counter', 'In Stock', 171000, '', iso(-9));
  insertProd.run('prd-8', 'shop-1', 'br-main', 'Platinum Love Band 950', 'Ring', 'SW-PT-108', '89010100108', 'PT950H1', '7113', 'Platinum', '950', 7.2, 0.15, 7.05, 'Flush Diamond 0.15ct', 14500, 'flat_per_gram', 1400, 2.0, 53.1, 2, 1, 'Display Tray 1', 'In Stock', 39000, '', iso(-8));
  insertProd.run('prd-9', 'shop-1', 'br-main', 'Sterling Payal Pair 925', 'Anklet', 'SW-AK-109', '89010100109', 'SL925K3', '7113', 'Silver', '925', 85.0, 0, 85.0, '', 0, 'flat_per_gram', 38, 1.0, 0, 6, 3, 'Silver Showcase', 'In Stock', 8200, '', iso(-6));
  insertProd.run('prd-10', 'shop-1', 'br-bandra', 'Polki Heritage Haathphool', 'Bangle', 'SW-BG-110', '89010100110', 'HUID92J9', '7113', 'Gold', '22K', 28.4, 2.4, 26.0, 'Uncut Polki 2.4g', 28000, 'percentage', 15, 2.5, 53.1, 1, 1, 'Bandra Vault', 'In Stock', 218000, '', iso(-5));

  // Initial stock movements
  const insertMove = db.prepare(
    'INSERT INTO stock_movements (id, branch_id, product_id, product_name, sku, movement_type, qty_delta, weight_delta, from_location, to_location, reference_type, reference_id, reason, actor, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  insertMove.run('mv-1', 'br-main', 'prd-1', 'Maharani Temple Choker', 'SW-NK-101', 'Opening', 2, 84.0, '', 'Safe Vault A', 'OpeningStock', 'INIT-01', 'Initial vault audit', 'Arjun Kulkarni', iso(-20));
  insertMove.run('mv-2', 'br-main', 'prd-5', 'Lakshmi Gold Coin 10g', 'SW-CN-105', 'Purchase Receipt', 12, 120.0, 'Supplier', 'Safe Vault A', 'PurchaseBill', 'pur-1', 'Bullion stock receipt', 'Arjun Kulkarni', iso(-12));

  // Invoices (2 recent finalized invoices, 1 estimate)
  const inv1 = {
    id: 'inv-1001',
    shopId: 'shop-1',
    branchId: 'br-main',
    invoiceNumber: 'INV-2627-1001',
    documentType: 'Tax Invoice',
    status: 'Paid',
    customerId: 'cust-1',
    customerName: 'Ananya Deshpande',
    customerMobile: '9820411223',
    taxMode: 'intra_cgst_sgst',
    lines: [
      {
        id: 'il-1',
        productId: 'prd-2',
        description: 'Patla Kada Bangle Pair (22K)',
        huid: 'HUID92B4',
        hsn: '7113',
        metal: 'Gold',
        purity: '22K',
        qty: 1,
        grossWeight: 32.5,
        stoneWeight: 0,
        netWeight: 32.5,
        ratePerGram: 7315,
        makingChargeType: 'flat_per_gram',
        makingChargeValue: 750,
        wastagePercent: 1.5,
        stoneCharge: 0,
        hallmarkCharge: 90,
        discountAmount: 0,
        metalValue: 237737.5,
        wastageWeight: 0.488,
        wastageValue: 3569.72,
        makingChargeAmount: 24375,
        taxableValue: 265772.22,
      },
    ],
    metalTotal: 241307.22,
    makingTotal: 24375,
    stoneTotal: 0,
    hallmarkTotal: 90,
    otherCharges: 0,
    billDiscount: 772.22,
    oldMetalDirectDeduction: 0,
    oldMetalVoucherId: null,
    oldMetalVoucherNumber: null,
    oldMetalVoucherDeduction: 0,
    creditNoteId: null,
    creditNoteDeduction: 0,
    advanceDeduction: 0,
    taxableAmount: 265000,
    cgstAmount: 3975,
    sgstAmount: 3975,
    igstAmount: 0,
    gstTotal: 7950,
    roundOff: 0,
    grandTotal: 272950,
    paidAmount: 272950,
    balanceDue: 0,
    paymentSplits: [
      { mode: 'UPI', amount: 150000, reference: 'UPI-882910' },
      { mode: 'Bank Transfer', amount: 122950, reference: 'NEFT-4421' },
    ],
    priceLockTimestamp: iso(0, -3),
    quotationExpiry: null,
    notes: 'Delivered with BIS HUID certificate',
    cancelReason: null,
    cancelledBy: null,
    cancelledAt: null,
    createdBy: 'Pooja Deshmukh',
    createdAt: iso(0, -3),
  };

  const inv2 = {
    id: 'inv-1002',
    shopId: 'shop-1',
    branchId: 'br-main',
    invoiceNumber: 'INV-2627-1002',
    documentType: 'Tax Invoice',
    status: 'Partially Paid',
    customerId: 'cust-2',
    customerName: 'Rohan Malhotra',
    customerMobile: '9819055678',
    taxMode: 'intra_cgst_sgst',
    lines: [
      {
        id: 'il-2',
        productId: 'prd-3',
        description: 'Solitaire Illusion Ring (18K)',
        huid: 'HUID75C9',
        hsn: '7113',
        metal: 'Gold',
        purity: '18K',
        qty: 1,
        grossWeight: 5.8,
        stoneWeight: 0.45,
        netWeight: 5.35,
        ratePerGram: 5985,
        makingChargeType: 'flat_per_gram',
        makingChargeValue: 950,
        wastagePercent: 1.5,
        stoneCharge: 42000,
        hallmarkCharge: 53.1,
        discountAmount: 0,
        metalValue: 32019.75,
        wastageWeight: 0.08,
        wastageValue: 478.8,
        makingChargeAmount: 5082.5,
        taxableValue: 79634.15,
      },
    ],
    metalTotal: 32498.55,
    makingTotal: 5082.5,
    stoneTotal: 42000,
    hallmarkTotal: 53.1,
    otherCharges: 0,
    billDiscount: 634.15,
    oldMetalDirectDeduction: 0,
    oldMetalVoucherId: null,
    oldMetalVoucherNumber: null,
    oldMetalVoucherDeduction: 0,
    creditNoteId: null,
    creditNoteDeduction: 0,
    advanceDeduction: 0,
    taxableAmount: 79000,
    cgstAmount: 1185,
    sgstAmount: 1185,
    igstAmount: 0,
    gstTotal: 2370,
    roundOff: 0,
    grandTotal: 81370,
    paidAmount: 50000,
    balanceDue: 31370,
    paymentSplits: [{ mode: 'Card', amount: 50000, reference: 'HDFC-POS-192' }],
    priceLockTimestamp: iso(-2),
    quotationExpiry: null,
    notes: 'Balance due in 15 days',
    cancelReason: null,
    cancelledBy: null,
    cancelledAt: null,
    createdBy: 'Pooja Deshmukh',
    createdAt: iso(-2),
  };

  const est1 = {
    id: 'inv-1003',
    shopId: 'shop-1',
    branchId: 'br-main',
    invoiceNumber: 'EST-2627-203',
    documentType: 'Estimate',
    status: 'Draft',
    customerId: 'cust-3',
    customerName: 'Meenakshi Iyer',
    customerMobile: '9833177889',
    taxMode: 'intra_cgst_sgst',
    lines: [
      {
        id: 'il-3',
        productId: 'prd-1',
        description: 'Maharani Temple Choker (22K)',
        huid: 'HUID92A1',
        hsn: '7113',
        metal: 'Gold',
        purity: '22K',
        qty: 1,
        grossWeight: 44.2,
        stoneWeight: 2.2,
        netWeight: 42.0,
        ratePerGram: 7315,
        makingChargeType: 'percentage',
        makingChargeValue: 12,
        wastagePercent: 2.0,
        stoneCharge: 8500,
        hallmarkCharge: 53.1,
        discountAmount: 0,
        metalValue: 307230,
        wastageWeight: 0.84,
        wastageValue: 6144.6,
        makingChargeAmount: 36867.6,
        taxableValue: 358795.3,
      },
    ],
    metalTotal: 313374.6,
    makingTotal: 36867.6,
    stoneTotal: 8500,
    hallmarkTotal: 53.1,
    otherCharges: 0,
    billDiscount: 0,
    oldMetalDirectDeduction: 0,
    oldMetalVoucherId: null,
    oldMetalVoucherNumber: null,
    oldMetalVoucherDeduction: 0,
    creditNoteId: null,
    creditNoteDeduction: 0,
    advanceDeduction: 0,
    taxableAmount: 358795.3,
    cgstAmount: 5381.93,
    sgstAmount: 5381.93,
    igstAmount: 0,
    gstTotal: 10763.86,
    roundOff: -0.16,
    grandTotal: 369559,
    paidAmount: 0,
    balanceDue: 369559,
    paymentSplits: [],
    priceLockTimestamp: iso(-1),
    quotationExpiry: iso(7),
    notes: 'Wedding shopping estimate valid 7 days',
    cancelReason: null,
    cancelledBy: null,
    cancelledAt: null,
    createdBy: 'Vikram Mehta',
    createdAt: iso(-1),
  };

  const insertInv = db.prepare(
    'INSERT INTO invoices (id, shop_id, branch_id, invoice_number, document_type, status, customer_id, customer_name, customer_mobile, tax_mode, data_json, grand_total, paid_amount, balance_due, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  [inv1, inv2, est1].forEach((inv) => {
    insertInv.run(
      inv.id,
      inv.shopId,
      inv.branchId,
      inv.invoiceNumber,
      inv.documentType,
      inv.status,
      inv.customerId,
      inv.customerName,
      inv.customerMobile,
      inv.taxMode,
      JSON.stringify(inv),
      inv.grandTotal,
      inv.paidAmount,
      inv.balanceDue,
      inv.createdBy,
      inv.createdAt
    );
  });

  // Karigars
  const insertKar = db.prepare(
    'INSERT INTO karigars (id, name, phone, specialization, wastage_tolerance_pct, labour_rate_per_gram, active) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );
  insertKar.run('kar-1', 'Rameshwar Bengali', '+91 98208 44110', 'Antique Temple & Bridal Sets', 3.0, 280, 1);
  insertKar.run('kar-2', 'Imran Zariwala', '+91 98208 44111', 'Diamond Setting & 18K Casting', 2.5, 350, 1);
  insertKar.run('kar-3', 'Gopal Das', '+91 98208 44112', 'Kadas, Chains & Polishing', 2.0, 220, 1);

  // Custom Orders
  const ord1 = {
    id: 'ord-301',
    branchId: 'br-main',
    orderNumber: 'ORD-2627-301',
    customerId: 'cust-1',
    customerName: 'Ananya Deshpande',
    customerMobile: '9820411223',
    priority: 'VIP',
    status: 'In Production',
    promisedDate: iso(10).slice(0, 10),
    designNotes: 'Custom bridal Rani Haar with matching chandbali ear tops',
    designImageUrl: '',
    items: [
      {
        id: 'oi-1',
        productName: 'Bridal Rani Haar 22K',
        category: 'Necklace',
        size: '24 inches',
        metal: 'Gold',
        purity: '22K',
        expectedWeight: 65.0,
        ratePerGram: 7315,
        makingRate: 850,
        expectedMetalValue: 475475,
        expectedMakingCharge: 55250,
        expectedTotal: 530725,
        karigarId: 'kar-1',
        karigarName: 'Rameshwar Bengali',
        status: 'In Progress',
        remarks: 'Matte antique finish with ruby drops',
      },
    ],
    estimatedTotal: 530725,
    advancePaid: 150000,
    creditApplied: 0,
    paymentStatus: 'Partially Paid',
    linkedInvoiceId: null,
    handoverNotes: '',
    createdBy: 'Vikram Mehta',
    createdAt: iso(-5),
  };
  const ord2 = {
    id: 'ord-302',
    branchId: 'br-main',
    orderNumber: 'ORD-2627-302',
    customerId: 'cust-5',
    customerName: 'Kavita Singhania',
    customerMobile: '9867299001',
    priority: 'Urgent',
    status: 'Ready',
    promisedDate: iso(2).slice(0, 10),
    designNotes: 'Custom diamond cocktail ring 18K rose gold',
    designImageUrl: '',
    items: [
      {
        id: 'oi-2',
        productName: 'Cocktail Ring 18K',
        category: 'Ring',
        size: 'Size 14',
        metal: 'Gold',
        purity: '18K',
        expectedWeight: 8.5,
        ratePerGram: 5985,
        makingRate: 1100,
        expectedMetalValue: 50872.5,
        expectedMakingCharge: 9350,
        expectedTotal: 60222.5,
        karigarId: 'kar-2',
        karigarName: 'Imran Zariwala',
        status: 'Ready',
        remarks: 'Hallmarked and QC verified',
      },
    ],
    estimatedTotal: 60222.5,
    advancePaid: 25000,
    creditApplied: 0,
    paymentStatus: 'Partially Paid',
    linkedInvoiceId: null,
    handoverNotes: '',
    createdBy: 'Pooja Deshmukh',
    createdAt: iso(-9),
  };

  const insertOrd = db.prepare(
    'INSERT INTO orders (id, branch_id, order_number, customer_id, customer_name, status, priority, promised_date, data_json, estimated_total, advance_paid, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  [ord1, ord2].forEach((o) => {
    insertOrd.run(o.id, o.branchId, o.orderNumber, o.customerId, o.customerName, o.status, o.priority, o.promisedDate, JSON.stringify(o), o.estimatedTotal, o.advancePaid, o.createdAt);
  });

  // Old Metal Vouchers
  const omv1 = {
    id: 'omv-401',
    branchId: 'br-main',
    voucherNumber: 'OMV-2627-401',
    customerId: 'cust-3',
    customerName: 'Meenakshi Iyer',
    customerMobile: '9833177889',
    date: iso(-2).slice(0, 10),
    metal: 'Gold',
    purity: '22K',
    description: 'Old 22K broken bangles (2 pcs)',
    articleCount: 2,
    grossWeight: 18.5,
    stoneDeductionWeight: 0.5,
    meltingDeductionPct: 2.0,
    netPayableWeight: 17.64,
    ratePerGram: 7260,
    rateMode: 'Saved',
    amount: 128066.4,
    settlementMode: 'Reusable Voucher',
    status: 'Not Adjusted',
    adjustedInvoiceId: null,
    adjustedInvoiceNumber: null,
    consentCaptured: true,
    idProofRef: 'PAN-****881A',
    notes: 'Melted & assayed via XRF',
    createdBy: 'Vikram Mehta',
    createdAt: iso(-2),
  };
  db.prepare(
    'INSERT INTO old_metal_vouchers (id, branch_id, voucher_number, customer_id, customer_name, status, amount, data_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(omv1.id, omv1.branchId, omv1.voucherNumber, omv1.customerId, omv1.customerName, omv1.status, omv1.amount, JSON.stringify(omv1), omv1.createdAt);

  // Advances
  const adv1 = {
    id: 'adv-501',
    branchId: 'br-main',
    receiptNumber: 'ADV-2627-501',
    customerId: 'cust-1',
    customerName: 'Ananya Deshpande',
    orderId: 'ord-301',
    orderNumber: 'ORD-2627-301',
    amount: 150000,
    splits: [
      { mode: 'UPI', amount: 100000, reference: 'UPI-7712' },
      { mode: 'Cash', amount: 50000 },
    ],
    status: 'Active',
    refundReason: null,
    refundedBy: null,
    refundedAt: null,
    notes: 'Booking advance for Rani Haar',
    createdBy: 'Pooja Deshmukh',
    createdAt: iso(-5),
  };
  const adv2 = {
    id: 'adv-502',
    branchId: 'br-main',
    receiptNumber: 'ADV-2627-502',
    customerId: 'cust-5',
    customerName: 'Kavita Singhania',
    orderId: 'ord-302',
    orderNumber: 'ORD-2627-302',
    amount: 25000,
    splits: [{ mode: 'Card', amount: 25000, reference: 'VISA-9012' }],
    status: 'Active',
    refundReason: null,
    refundedBy: null,
    refundedAt: null,
    notes: 'Cocktail ring booking advance',
    createdBy: 'Pooja Deshmukh',
    createdAt: iso(-9),
  };
  const insertAdv = db.prepare(
    'INSERT INTO advances (id, branch_id, receipt_number, customer_id, customer_name, order_id, amount, status, data_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  [adv1, adv2].forEach((a) => insertAdv.run(a.id, a.branchId, a.receiptNumber, a.customerId, a.customerName, a.orderId, a.amount, a.status, JSON.stringify(a), a.createdAt));

  // Credit Note
  const cn1 = {
    id: 'cn-601',
    branchId: 'br-main',
    creditNoteNumber: 'CN-2627-601',
    customerId: 'cust-4',
    customerName: 'Harshad Parekh',
    sourceInvoiceId: null,
    sourceInvoiceNumber: 'INV-2526-994',
    reason: 'Returned silver tray gift item',
    originalAmount: 18500,
    utilizedAmount: 0,
    remainingAmount: 18500,
    expiryDate: iso(160).slice(0, 10),
    status: 'Active',
    createdBy: 'Neha Chawla',
    createdAt: iso(-12),
  };
  db.prepare(
    'INSERT INTO credit_notes (id, branch_id, credit_note_number, customer_id, customer_name, original_amount, utilized_amount, remaining_amount, status, data_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(cn1.id, cn1.branchId, cn1.creditNoteNumber, cn1.customerId, cn1.customerName, cn1.originalAmount, cn1.utilizedAmount, cn1.remainingAmount, cn1.status, JSON.stringify(cn1), cn1.createdAt);

  // Due Record (from inv-1002 + 1 overdue)
  const due1 = {
    id: 'due-1',
    branchId: 'br-main',
    customerId: 'cust-2',
    customerName: 'Rohan Malhotra',
    customerMobile: '9819055678',
    invoiceId: 'inv-1002',
    invoiceNumber: 'INV-2627-1002',
    dueAmount: 31370,
    paidAmount: 0,
    remainingAmount: 31370,
    dueDate: iso(13).slice(0, 10),
    status: 'Pending',
    collector: 'Pooja Deshmukh',
    notes: 'Promised NEFT settlement',
    lastPaymentAt: null,
    createdAt: iso(-2),
  };
  const due2 = {
    id: 'due-2',
    branchId: 'br-main',
    customerId: 'cust-4',
    customerName: 'Harshad Parekh',
    customerMobile: '9821133445',
    invoiceId: null,
    invoiceNumber: 'INV-2526-988',
    dueAmount: 45000,
    paidAmount: 20000,
    remainingAmount: 25000,
    dueDate: iso(-18).slice(0, 10),
    status: 'Overdue',
    collector: 'Vikram Mehta',
    notes: '18 days overdue — follow up scheduled',
    lastPaymentAt: iso(-25),
    createdAt: iso(-40),
  };
  const insertDue = db.prepare(
    'INSERT INTO due_records (id, branch_id, customer_id, customer_name, invoice_id, invoice_number, due_amount, paid_amount, remaining_amount, due_date, status, data_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  [due1, due2].forEach((d) => insertDue.run(d.id, d.branchId, d.customerId, d.customerName, d.invoiceId, d.invoiceNumber, d.dueAmount, d.paidAmount, d.remainingAmount, d.dueDate, d.status, JSON.stringify(d), d.createdAt));

  // Cashbook entries
  const insertCash = db.prepare(
    'INSERT INTO cashbook_entries (id, branch_id, direction, mode, amount, category, reference_type, reference_id, reference_number, description, actor, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  insertCash.run('cb-1', 'br-main', 'Inflow', 'UPI', 150000, 'Invoice Payment', 'Invoice', 'inv-1001', 'INV-2627-1001', 'Ananya Deshpande bangle sale', 'Pooja Deshmukh', iso(0, -3));
  insertCash.run('cb-2', 'br-main', 'Inflow', 'Bank Transfer', 122950, 'Invoice Payment', 'Invoice', 'inv-1001', 'INV-2627-1001', 'Ananya Deshpande NEFT balance', 'Pooja Deshmukh', iso(0, -3));
  insertCash.run('cb-3', 'br-main', 'Inflow', 'Card', 50000, 'Invoice Payment', 'Invoice', 'inv-1002', 'INV-2627-1002', 'Rohan Malhotra ring part-payment', 'Pooja Deshmukh', iso(-2));
  insertCash.run('cb-4', 'br-main', 'Inflow', 'UPI', 100000, 'Order Advance', 'Advance', 'adv-501', 'ADV-2627-501', 'Ananya Deshpande Rani Haar advance', 'Pooja Deshmukh', iso(-5));
  insertCash.run('cb-5', 'br-main', 'Inflow', 'Cash', 50000, 'Order Advance', 'Advance', 'adv-501', 'ADV-2627-501', 'Ananya Deshpande cash advance', 'Pooja Deshmukh', iso(-5));

  // Customer Ledger
  const insertLedger = db.prepare(
    'INSERT INTO ledger_entries (id, branch_id, customer_id, customer_name, entry_type, amount, reference_type, reference_id, reference_number, description, actor, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  insertLedger.run('ldg-1', 'shop-1', 'cust-1', 'Ananya Deshpande', 'Debit', 272950, 'Invoice', 'inv-1001', 'INV-2627-1001', 'Tax Invoice INV-2627-1001', 'Pooja Deshmukh', iso(0, -3));
  insertLedger.run('ldg-2', 'shop-1', 'cust-1', 'Ananya Deshpande', 'Credit', 272950, 'Payment', 'inv-1001', 'INV-2627-1001', 'Split payment UPI + NEFT', 'Pooja Deshmukh', iso(0, -3));
  insertLedger.run('ldg-3', 'shop-1', 'cust-2', 'Rohan Malhotra', 'Debit', 81370, 'Invoice', 'inv-1002', 'INV-2627-1002', 'Tax Invoice INV-2627-1002', 'Pooja Deshmukh', iso(-2));
  insertLedger.run('ldg-4', 'shop-1', 'cust-2', 'Rohan Malhotra', 'Credit', 50000, 'Payment', 'inv-1002', 'INV-2627-1002', 'Card payment part settlement', 'Pooja Deshmukh', iso(-2));

  // Suppliers & Purchase Bills
  const insertSup = db.prepare(
    'INSERT INTO suppliers (id, name, firm_name, mobile, email, gstin, pan, address, payable_balance, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  insertSup.run('sup-1', 'Kantilal Jhaveri', 'Jhaveri Bullion & Ornaments Pvt Ltd', '+91 22 2241 9900', 'sales@jhaveribullion.in', '27AAACJ5541M1Z8', 'AAACJ5541M', 'Kalbadevi Road, Mumbai 400002', 285000, iso(-30));
  insertSup.run('sup-2', 'Suresh Kothari', 'Kothari Diamond & Polki Works', '+91 22 2367 4412', 'kothari@polkiworks.in', '27AABCK8832P1Z1', 'AABCK8832P', 'Opera House, Mumbai 400004', 0, iso(-22));

  const pur1 = {
    id: 'pur-1',
    branchId: 'br-main',
    billNumber: 'PUR-2627-701',
    supplierId: 'sup-1',
    supplierName: 'Jhaveri Bullion & Ornaments Pvt Ltd',
    supplierInvoiceNo: 'JB/26-27/4481',
    billDate: iso(-12).slice(0, 10),
    items: [
      {
        id: 'pi-1',
        productName: 'Lakshmi Gold Coin 10g',
        category: 'Coin/Bar',
        metal: 'Gold',
        purity: '24K',
        grossWeight: 10.0,
        stoneWeight: 0,
        netWeight: 10.0,
        qty: 12,
        ratePerGram: 7750,
        makingOrLabour: 2400,
        stoneCharge: 0,
        gstAmount: 27972,
        lineTotal: 960372,
        receivedProductId: 'prd-5',
      },
    ],
    subtotal: 932400,
    gstTotal: 27972,
    grandTotal: 960372,
    paidAmount: 675372,
    status: 'Received',
    createdBy: 'Arjun Kulkarni',
    createdAt: iso(-12),
  };
  db.prepare(
    'INSERT INTO purchase_bills (id, branch_id, bill_number, supplier_id, supplier_name, status, grand_total, paid_amount, data_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(pur1.id, pur1.branchId, pur1.billNumber, pur1.supplierId, pur1.supplierName, pur1.status, pur1.grandTotal, pur1.paidAmount, JSON.stringify(pur1), pur1.createdAt);

  // Job Cards
  const job1 = {
    id: 'job-801',
    branchId: 'br-main',
    jobNumber: 'JOB-2627-801',
    karigarId: 'kar-1',
    karigarName: 'Rameshwar Bengali',
    orderId: 'ord-301',
    orderNumber: 'ORD-2627-301',
    itemName: 'Bridal Rani Haar 22K',
    metal: 'Gold',
    purity: '22K',
    issuedWeight: 68.0,
    returnedFinishedWeight: 0,
    scrapReturnedWeight: 0,
    wastageWeight: 0,
    recoverableBalance: 68.0,
    labourCharge: 0,
    status: 'In Progress',
    qcStatus: 'Pending',
    dueDate: iso(8).slice(0, 10),
    notes: '22K bar issued for handcrafted temple motif links',
    createdAt: iso(-4),
  };
  const job2 = {
    id: 'job-802',
    branchId: 'br-main',
    jobNumber: 'JOB-2627-802',
    karigarId: 'kar-2',
    karigarName: 'Imran Zariwala',
    orderId: 'ord-302',
    orderNumber: 'ORD-2627-302',
    itemName: 'Cocktail Ring 18K',
    metal: 'Gold',
    purity: '18K',
    issuedWeight: 10.0,
    returnedFinishedWeight: 8.45,
    scrapReturnedWeight: 1.35,
    wastageWeight: 0.2,
    recoverableBalance: 0,
    labourCharge: 2957.5,
    status: 'Settled',
    qcStatus: 'Passed',
    dueDate: iso(-1).slice(0, 10),
    notes: 'Reconciled within 2.5% tolerance',
    createdAt: iso(-8),
  };
  const insertJob = db.prepare(
    'INSERT INTO job_cards (id, branch_id, job_number, karigar_id, karigar_name, status, data_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  );
  [job1, job2].forEach((j) => insertJob.run(j.id, j.branchId, j.jobNumber, j.karigarId, j.karigarName, j.status, JSON.stringify(j), j.createdAt));

  // Repair Tokens
  const rep1 = {
    id: 'rep-901',
    branchId: 'br-main',
    tokenNumber: 'REP-2627-901',
    customerId: 'cust-3',
    customerName: 'Meenakshi Iyer',
    customerMobile: '9833177889',
    itemDescription: '22K Antique Necklace Clasp & Link Soldering (18.4g)',
    accessories: 'Velvet Pouch',
    conditionNotes: 'Clasp hook bent, minor dullness on center pendant',
    photoUrl: '',
    repairOperations: 'Laser soldering + ultrasonic cleaning + rhodium polish',
    assignedTechnician: 'Gopal Das',
    estimatedCost: 1450,
    finalCost: 1450,
    advancePaid: 500,
    balanceDue: 950,
    expectedDate: iso(1).slice(0, 10),
    status: 'In Progress',
    customerConsentSigned: true,
    handoverVerified: false,
    createdBy: 'Sanjay Tiwari',
    createdAt: iso(-2),
  };
  const rep2 = {
    id: 'rep-902',
    branchId: 'br-main',
    tokenNumber: 'REP-2627-902',
    customerId: 'cust-1',
    customerName: 'Ananya Deshpande',
    customerMobile: '9820411223',
    itemDescription: '18K Diamond Earring Screw Back Replacement',
    accessories: 'Original Box',
    conditionNotes: 'One screw stopper missing',
    photoUrl: '',
    repairOperations: 'Match 18K gold screw back + prong tightening',
    assignedTechnician: 'Imran Zariwala',
    estimatedCost: 2800,
    finalCost: 2800,
    advancePaid: 1000,
    balanceDue: 1800,
    expectedDate: iso(0).slice(0, 10),
    status: 'Ready',
    customerConsentSigned: true,
    handoverVerified: false,
    createdBy: 'Sanjay Tiwari',
    createdAt: iso(-3),
  };
  const insertRep = db.prepare(
    'INSERT INTO repair_tokens (id, branch_id, token_number, customer_id, customer_name, status, data_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  );
  [rep1, rep2].forEach((r) => insertRep.run(r.id, r.branchId, r.tokenNumber, r.customerId, r.customerName, r.status, JSON.stringify(r), r.createdAt));

  // Message Templates & Logs
  const insertTpl = db.prepare('INSERT INTO message_templates (id, name, category, body, approval_status) VALUES (?, ?, ?, ?, ?)');
  insertTpl.run('tpl-1', 'Daily Gold Rate Update', 'Rate Alert', 'Namaste {{name}}, Today at Swarna Heritage Jewellers: 22K Gold ₹73,150/10g · 24K Gold ₹79,800/10g · Silver ₹96/g.', 'Approved');
  insertTpl.run('tpl-2', 'Order Ready Notification', 'Order Ready', 'Namaste {{name}}, your custom jewellery order {{ref}} is ready for trial and delivery at our Zaveri Bazaar showroom.', 'Approved');
  insertTpl.run('tpl-3', 'Payment Due Reminder', 'Due Reminder', 'Namaste {{name}}, gentle reminder for outstanding balance {{amount}} against {{ref}}. Reply to schedule UPI/NEFT.', 'Approved');
  insertTpl.run('tpl-4', 'Repair Token Ready', 'Repair Ready', 'Namaste {{name}}, your repair item ({{ref}}) is polished and ready for collection. Balance due: {{amount}}.', 'Approved');

  const insertMsg = db.prepare(
    'INSERT INTO message_logs (id, customer_id, customer_name, mobile, channel, template_name, message_body, status, campaign_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  insertMsg.run('msg-1', 'cust-1', 'Ananya Deshpande', '9820411223', 'WhatsApp', 'Invoice Receipt', 'Thank you for shopping at Swarna Heritage! Invoice INV-2627-1001 for ₹2,72,950.00 finalized.', 'Read', null, iso(0, -3));
  insertMsg.run('msg-2', 'cust-2', 'Rohan Malhotra', '9819055678', 'WhatsApp', 'Payment Due Reminder', 'Namaste Rohan Malhotra, gentle reminder for balance ₹31,370.00 against INV-2627-1002.', 'Delivered', 'camp-1', iso(-1));

  // Audit Logs
  const insertAudit = db.prepare(
    'INSERT INTO audit_logs (id, branch_id, actor, actor_role, action, entity_type, entity_id, before_value, after_value, reason, source_device, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  insertAudit.run('aud-1', 'br-main', 'Vikram Mehta', 'Manager', 'RATE_UPDATED', 'MetalRate', 'rt-2', '22K: ₹72,600/10g', '22K: ₹73,150/10g', 'Morning IBJA opening rate update', 'Counter-01 Web', iso(0, -2));
  insertAudit.run('aud-2', 'br-main', 'Pooja Deshmukh', 'Cashier', 'INVOICE_FINALIZED', 'Invoice', 'inv-1001', null, 'INV-2627-1001 ₹2,72,950.00', 'Counter sale finalized', 'Counter-01 Web', iso(0, -3));
}
