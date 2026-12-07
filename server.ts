import 'dotenv/config';
import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { getDb, hashPassword, verifyPassword } from './server/db.ts';
import {
  calculateInvoiceTotals,
  calculateOldMetalValuation,
  reconcileJobWork,
  roundMoney,
  roundWeight,
} from './src/lib/erpMath.ts';
import { DEFAULT_ROLE_PERMISSIONS, hasPermission } from './src/lib/rbac.ts';
import type { PermissionKey } from './src/lib/rbac.ts';
import type {
  AdvanceReceipt,
  CreditNote,
  CustomOrder,
  DueRecord,
  Invoice,
  JobCard,
  OldMetalVoucher,
  PaymentMode,
  PaymentSplit,
  Product,
  PurchaseBill,
  RepairToken,
  ShopSettings,
  TaxMode,
  UserRole,
} from './src/lib/types.ts';

const PORT = Number(process.env.PORT || 3000);
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

interface TokenPayload {
  uid: string;
  username: string;
  name: string;
  role: UserRole;
  branchId: string;
  exp: number;
}

function signToken(payload: TokenPayload): string {
  const data = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(data).digest('base64url');
  return `${data}.${sig}`;
}

function verifyToken(token: string): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(data).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as TokenPayload;
    if (Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

function uid(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(4).toString('hex')}`;
}

function getSettings(db: ReturnType<typeof getDb>): ShopSettings {
  const row = db.prepare('SELECT data_json FROM settings WHERE shop_id = ?').get('shop-1') as { data_json: string };
  return JSON.parse(row.data_json) as ShopSettings;
}

function saveSettings(db: ReturnType<typeof getDb>, settings: ShopSettings) {
  db.prepare('UPDATE settings SET data_json = ? WHERE shop_id = ?').run(JSON.stringify(settings), 'shop-1');
}

function nextSequence(db: ReturnType<typeof getDb>, key: string): string {
  const settings = getSettings(db);
  const seq = settings.numbering[key] || { prefix: `${key.toUpperCase()}-`, nextNumber: 1 };
  const formatted = `${seq.prefix}${seq.nextNumber}`;
  settings.numbering[key] = { prefix: seq.prefix, nextNumber: seq.nextNumber + 1 };
  saveSettings(db, settings);
  return formatted;
}

function getRolePermissionsMap(db: ReturnType<typeof getDb>): Partial<Record<UserRole, PermissionKey[]>> {
  const rows = db.prepare('SELECT role, permissions_json FROM role_permissions').all() as Array<{
    role: UserRole;
    permissions_json: string;
  }>;
  const map: Partial<Record<UserRole, PermissionKey[]>> = {};
  for (const r of rows) {
    map[r.role] = JSON.parse(r.permissions_json) as PermissionKey[];
  }
  return map;
}

function writeAudit(
  db: ReturnType<typeof getDb>,
  params: {
    branchId: string;
    actor: string;
    actorRole: UserRole;
    action: string;
    entityType: string;
    entityId: string;
    beforeValue?: string | null;
    afterValue?: string | null;
    reason: string;
    sourceDevice?: string;
  }
) {
  db.prepare(
    'INSERT INTO audit_logs (id, branch_id, actor, actor_role, action, entity_type, entity_id, before_value, after_value, reason, source_device, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(
    uid('aud'),
    params.branchId,
    params.actor,
    params.actorRole,
    params.action,
    params.entityType,
    params.entityId,
    params.beforeValue ?? null,
    params.afterValue ?? null,
    params.reason,
    params.sourceDevice || 'Web/PWA Counter',
    new Date().toISOString()
  );
}

function runTx<T>(db: ReturnType<typeof getDb>, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const res = fn();
    db.exec('COMMIT');
    return res;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

interface AuthedRequest extends express.Request {
  user?: TokenPayload;
}

function createAuthMiddleware(db: ReturnType<typeof getDb>) {
  return (req: AuthedRequest, res: express.Response, next: express.NextFunction) => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    const payload = verifyToken(token);
    if (!payload) {
      res.status(401).json({ error: 'Invalid or expired session' });
      return;
    }
    // Verify user is still active in DB
    const userRow = db.prepare('SELECT id, name, username, role, branch_id, active FROM staff_users WHERE id = ?').get(payload.uid) as
      | { id: string; name: string; username: string; role: UserRole; branch_id: string; active: number }
      | undefined;
    if (!userRow || !userRow.active) {
      res.status(403).json({ error: 'Account inactive or not found' });
      return;
    }
    req.user = {
      ...payload,
      role: userRow.role,
      name: userRow.name,
    };
    next();
  };
}

function requirePerm(db: ReturnType<typeof getDb>, perm: PermissionKey) {
  return (req: AuthedRequest, res: express.Response, next: express.NextFunction) => {
    if (!req.user) {
      res.status(401).json({ error: 'Unauthenticated' });
      return;
    }
    const map = getRolePermissionsMap(db);
    if (!hasPermission(req.user.role, perm, map)) {
      res.status(403).json({ error: `Permission denied: ${perm} required for ${req.user.role}` });
      return;
    }
    next();
  };
}

async function startServer() {
  const db = getDb();
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  const authRequired = createAuthMiddleware(db);

  // ---------------- AUTH ROUTES ----------------
  app.post('/api/v1/auth/session', (req, res) => {
    const requestedRole = (req.body?.role as UserRole | undefined) || 'Owner';
    const user =
      (db
        .prepare('SELECT id, name, username, role, branch_id, active FROM staff_users WHERE role = ? AND active = 1 LIMIT 1')
        .get(requestedRole) as { id: string; name: string; username: string; role: UserRole; branch_id: string; active: number } | undefined) ||
      (db
        .prepare('SELECT id, name, username, role, branch_id, active FROM staff_users WHERE active = 1 LIMIT 1')
        .get() as { id: string; name: string; username: string; role: UserRole; branch_id: string; active: number } | undefined);

    if (!user) {
      res.status(404).json({ error: 'No active staff accounts found' });
      return;
    }
    const token = signToken({
      uid: user.id,
      username: user.username,
      name: user.name,
      role: user.role,
      branchId: user.branch_id,
      exp: Date.now() + 1000 * 60 * 60 * 24,
    });
    const perms = getRolePermissionsMap(db)[user.role] || DEFAULT_ROLE_PERMISSIONS[user.role];
    res.json({ token, user, permissions: perms });
  });

  app.post('/api/v1/auth/login', (req, res) => {
    const username = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '');
    if (!username || !password) {
      res.status(400).json({ error: 'Username and password are required' });
      return;
    }
    const row = db
      .prepare('SELECT id, name, username, role, branch_id, password_hash, active FROM staff_users WHERE username = ?')
      .get(username) as
      | { id: string; name: string; username: string; role: UserRole; branch_id: string; password_hash: string; active: number }
      | undefined;

    if (!row || !row.active || !verifyPassword(password, row.password_hash)) {
      res.status(401).json({ error: 'Invalid credentials or inactive account' });
      return;
    }
    const nowIso = new Date().toISOString();
    db.prepare('UPDATE staff_users SET last_login_at = ? WHERE id = ?').run(nowIso, row.id);
    db.prepare('INSERT INTO login_history (id, user_id, username, role, device, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
      uid('log'),
      row.id,
      row.username,
      row.role,
      String(req.headers['user-agent'] || 'Web Browser').slice(0, 80),
      nowIso
    );

    const token = signToken({
      uid: row.id,
      username: row.username,
      name: row.name,
      role: row.role,
      branchId: row.branch_id,
      exp: Date.now() + 1000 * 60 * 60 * 24,
    });
    const perms = getRolePermissionsMap(db)[row.role] || DEFAULT_ROLE_PERMISSIONS[row.role];
    res.json({
      token,
      user: { id: row.id, name: row.name, username: row.username, role: row.role, branch_id: row.branch_id },
      permissions: perms,
    });
  });

  app.post('/api/v1/auth/switch-role', authRequired, (req: AuthedRequest, res) => {
    const targetUserId = String(req.body?.userId || '').trim();
    const targetRole = String(req.body?.role || '').trim() as UserRole;
    let row:
      | { id: string; name: string; username: string; role: UserRole; branch_id: string; active: number }
      | undefined;

    if (targetUserId) {
      row = db
        .prepare('SELECT id, name, username, role, branch_id, active FROM staff_users WHERE id = ? AND active = 1')
        .get(targetUserId) as typeof row;
    } else if (targetRole) {
      row = db
        .prepare('SELECT id, name, username, role, branch_id, active FROM staff_users WHERE role = ? AND active = 1 LIMIT 1')
        .get(targetRole) as typeof row;
    }

    if (!row) {
      res.status(404).json({ error: 'Staff profile not found' });
      return;
    }
    const nowIso = new Date().toISOString();
    db.prepare('UPDATE staff_users SET last_login_at = ? WHERE id = ?').run(nowIso, row.id);
    db.prepare('INSERT INTO login_history (id, user_id, username, role, device, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
      uid('log'),
      row.id,
      row.username,
      row.role,
      'Counter Role Switch',
      nowIso
    );
    writeAudit(db, {
      branchId: row.branch_id,
      actor: req.user!.name,
      actorRole: req.user!.role,
      action: 'COUNTER_USER_SWITCH',
      entityType: 'StaffUser',
      entityId: row.id,
      beforeValue: `${req.user!.name} (${req.user!.role})`,
      afterValue: `${row.name} (${row.role})`,
      reason: 'Active counter profile switched',
    });

    const token = signToken({
      uid: row.id,
      username: row.username,
      name: row.name,
      role: row.role,
      branchId: row.branch_id,
      exp: Date.now() + 1000 * 60 * 60 * 24,
    });
    const perms = getRolePermissionsMap(db)[row.role] || DEFAULT_ROLE_PERMISSIONS[row.role];
    res.json({ token, user: row, permissions: perms });
  });

  // ---------------- FULL BOOTSTRAP / WORKSPACE SNAPSHOT ----------------
  app.get('/api/v1/workspace', authRequired, (req: AuthedRequest, res) => {
    const branches = db.prepare('SELECT id, shop_id AS shopId, name, code, address, phone, gstin, is_default AS isDefault FROM branches').all();
    const settings = getSettings(db);
    const rolePermissions = getRolePermissionsMap(db);
    const rates = db
      .prepare(
        'SELECT id, shop_id AS shopId, branch_id AS branchId, metal, purity, rate_per_10g AS ratePer10g, rate_per_gram AS ratePerGram, source, approval_status AS approvalStatus, approved_by AS approvedBy, effective_at AS effectiveAt, created_by AS createdBy FROM metal_rates ORDER BY effective_at DESC'
      )
      .all();
    const makingRules = db
      .prepare('SELECT id, metal, category, charge_type AS chargeType, value, wastage_percent AS wastagePercent FROM making_rules')
      .all();
    const categories = db
      .prepare('SELECT id, name, hsn, default_making_type AS defaultMakingType, default_making_value AS defaultMakingValue FROM categories ORDER BY name')
      .all();
    const customers = db
      .prepare(
        'SELECT id, shop_id AS shopId, branch_id AS branchId, name, mobile, email, address, gstin, pan, tags_json, birthday, anniversary, whatsapp_opt_in AS whatsappOptIn, notes, created_at AS createdAt FROM customers ORDER BY created_at DESC'
      )
      .all()
      .map((c: Record<string, unknown>) => ({
        ...c,
        tags: JSON.parse(String(c.tags_json || '[]')),
        whatsappOptIn: Boolean(c.whatsappOptIn),
      }));
    const products = db
      .prepare(
        `SELECT id, shop_id AS shopId, branch_id AS branchId, name, category, sku, barcode, huid, hsn, metal, purity,
        gross_weight AS grossWeight, stone_weight AS stoneWeight, net_weight AS netWeight, stone_details AS stoneDetails, stone_charge AS stoneCharge,
        making_charge_type AS makingChargeType, making_charge_value AS makingChargeValue, wastage_percent AS wastagePercent,
        hallmark_charge AS hallmarkCharge, quantity, low_stock_threshold AS lowStockThreshold, vault_location AS vaultLocation,
        status, cost_price AS costPrice, image_url AS imageUrl, created_at AS createdAt FROM products ORDER BY created_at DESC`
      )
      .all();
    const stockMovements = db
      .prepare(
        `SELECT id, branch_id AS branchId, product_id AS productId, product_name AS productName, sku, movement_type AS movementType,
        qty_delta AS qtyDelta, weight_delta AS weightDelta, from_location AS fromLocation, to_location AS toLocation,
        reference_type AS referenceType, reference_id AS referenceId, reason, actor, created_at AS createdAt
        FROM stock_movements ORDER BY created_at DESC LIMIT 200`
      )
      .all();
    const invoices = db
      .prepare('SELECT data_json FROM invoices ORDER BY created_at DESC')
      .all()
      .map((r: Record<string, unknown>) => JSON.parse(String(r.data_json)) as Invoice);
    const orders = db
      .prepare('SELECT data_json FROM orders ORDER BY created_at DESC')
      .all()
      .map((r: Record<string, unknown>) => JSON.parse(String(r.data_json)) as CustomOrder);
    const vouchers = db
      .prepare('SELECT data_json FROM old_metal_vouchers ORDER BY created_at DESC')
      .all()
      .map((r: Record<string, unknown>) => JSON.parse(String(r.data_json)) as OldMetalVoucher);
    const advances = db
      .prepare('SELECT data_json FROM advances ORDER BY created_at DESC')
      .all()
      .map((r: Record<string, unknown>) => JSON.parse(String(r.data_json)) as AdvanceReceipt);
    const creditNotes = db
      .prepare('SELECT data_json FROM credit_notes ORDER BY created_at DESC')
      .all()
      .map((r: Record<string, unknown>) => JSON.parse(String(r.data_json)) as CreditNote);
    const dues = db
      .prepare('SELECT data_json FROM due_records ORDER BY created_at DESC')
      .all()
      .map((r: Record<string, unknown>) => JSON.parse(String(r.data_json)) as DueRecord);
    const ledgerEntries = db
      .prepare(
        `SELECT id, branch_id AS branchId, customer_id AS customerId, customer_name AS customerName, entry_type AS entryType,
        amount, reference_type AS referenceType, reference_id AS referenceId, reference_number AS referenceNumber,
        description, actor, created_at AS createdAt FROM ledger_entries ORDER BY created_at DESC LIMIT 300`
      )
      .all();
    const cashbookEntries = db
      .prepare(
        `SELECT id, branch_id AS branchId, direction, mode, amount, category, reference_type AS referenceType,
        reference_id AS referenceId, reference_number AS referenceNumber, description, actor, created_at AS createdAt
        FROM cashbook_entries ORDER BY created_at DESC LIMIT 300`
      )
      .all();
    const suppliers = db
      .prepare(
        'SELECT id, name, firm_name AS firmName, mobile, email, gstin, pan, address, payable_balance AS payableBalance, created_at AS createdAt FROM suppliers ORDER BY name'
      )
      .all();
    const purchaseBills = db
      .prepare('SELECT data_json FROM purchase_bills ORDER BY created_at DESC')
      .all()
      .map((r: Record<string, unknown>) => JSON.parse(String(r.data_json)) as PurchaseBill);
    const supplierPayments = db
      .prepare(
        'SELECT id, supplier_id AS supplierId, supplier_name AS supplierName, purchase_bill_id AS purchaseBillId, amount, mode, reference, notes, actor, created_at AS createdAt FROM supplier_payments ORDER BY created_at DESC'
      )
      .all();
    const karigars = db
      .prepare(
        'SELECT id, name, phone, specialization, wastage_tolerance_pct AS wastageTolerancePct, labour_rate_per_gram AS labourRatePerGram, active FROM karigars ORDER BY name'
      )
      .all()
      .map((k: Record<string, unknown>) => ({ ...k, active: Boolean(k.active) }));
    const jobCards = db
      .prepare('SELECT data_json FROM job_cards ORDER BY created_at DESC')
      .all()
      .map((r: Record<string, unknown>) => JSON.parse(String(r.data_json)) as JobCard);
    const repairs = db
      .prepare('SELECT data_json FROM repair_tokens ORDER BY created_at DESC')
      .all()
      .map((r: Record<string, unknown>) => JSON.parse(String(r.data_json)) as RepairToken);
    const messageTemplates = db
      .prepare('SELECT id, name, category, body, approval_status AS approvalStatus FROM message_templates')
      .all();
    const messageLogs = db
      .prepare(
        'SELECT id, customer_id AS customerId, customer_name AS customerName, mobile, channel, template_name AS templateName, message_body AS messageBody, status, campaign_id AS campaignId, created_at AS createdAt FROM message_logs ORDER BY created_at DESC LIMIT 200'
      )
      .all();
    const staffUsers = db
      .prepare('SELECT id, name, username, email, phone, role, branch_id AS branchId, active, mfa_enabled AS mfaEnabled, last_login_at AS lastLoginAt FROM staff_users ORDER BY name')
      .all()
      .map((u: Record<string, unknown>) => ({ ...u, active: Boolean(u.active), mfaEnabled: Boolean(u.mfaEnabled) }));
    const loginHistory = db
      .prepare('SELECT id, user_id AS userId, username, role, device, created_at AS createdAt FROM login_history ORDER BY created_at DESC LIMIT 50')
      .all();
    const auditLogs = db
      .prepare(
        'SELECT id, branch_id AS branchId, actor, actor_role AS actorRole, action, entity_type AS entityType, entity_id AS entityId, before_value AS beforeValue, after_value AS afterValue, reason, source_device AS sourceDevice, created_at AS createdAt FROM audit_logs ORDER BY created_at DESC LIMIT 200'
      )
      .all();

    res.json({
      branches,
      settings,
      rolePermissions,
      rates,
      makingRules,
      categories,
      customers,
      products,
      stockMovements,
      invoices,
      orders,
      vouchers,
      advances,
      creditNotes,
      dues,
      ledgerEntries,
      cashbookEntries,
      suppliers,
      purchaseBills,
      supplierPayments,
      karigars,
      jobCards,
      repairs,
      messageTemplates,
      messageLogs,
      staffUsers,
      loginHistory,
      auditLogs,
    });
  });

  // ---------------- RATES ----------------
  app.post('/api/v1/rates', authRequired, requirePerm(db, 'rates.update'), (req: AuthedRequest, res) => {
    const { branchId = 'br-main', metal, purity, ratePer10g, source = 'Manual Counter Update', autoApprove = true } = req.body;
    const numRate10 = Number(ratePer10g);
    if (!metal || !purity || !Number.isFinite(numRate10) || numRate10 <= 0) {
      res.status(400).json({ error: 'Valid metal, purity, and positive ratePer10g are required' });
      return;
    }
    const ratePerGram = roundMoney(numRate10 / 10);
    const id = uid('rt');
    const nowIso = new Date().toISOString();
    const canApprove = hasPermission(req.user!.role, 'rates.approve', getRolePermissionsMap(db));
    const approvalStatus = autoApprove && canApprove ? 'Approved' : 'Pending';
    const approvedBy = approvalStatus === 'Approved' ? req.user!.name : '';

    runTx(db, () => {
      db.prepare(
        'INSERT INTO metal_rates (id, shop_id, branch_id, metal, purity, rate_per_10g, rate_per_gram, source, approval_status, approved_by, effective_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(id, 'shop-1', branchId, metal, purity, numRate10, ratePerGram, source, approvalStatus, approvedBy, nowIso, req.user!.name);

      writeAudit(db, {
        branchId,
        actor: req.user!.name,
        actorRole: req.user!.role,
        action: 'RATE_UPDATED',
        entityType: 'MetalRate',
        entityId: id,
        afterValue: `${metal} ${purity}: ₹${numRate10}/10g (${approvalStatus})`,
        reason: `Daily rate update via ${source}`,
      });
    });

    res.status(201).json({ id, approvalStatus, ratePerGram });
  });

  app.post('/api/v1/rates/:id/approve', authRequired, requirePerm(db, 'rates.approve'), (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    db.prepare('UPDATE metal_rates SET approval_status = ?, approved_by = ? WHERE id = ?').run('Approved', req.user!.name, id);
    writeAudit(db, {
      branchId: req.user!.branchId,
      actor: req.user!.name,
      actorRole: req.user!.role,
      action: 'RATE_APPROVED',
      entityType: 'MetalRate',
      entityId: id,
      afterValue: 'Approved',
      reason: 'Maker-checker rate approval',
    });
    res.json({ ok: true });
  });

  app.post('/api/v1/making-rules', authRequired, requirePerm(db, 'rates.update'), (req: AuthedRequest, res) => {
    const { metal, category, chargeType, value, wastagePercent } = req.body;
    const id = uid('mk');
    db.prepare('INSERT INTO making_rules (id, metal, category, charge_type, value, wastage_percent) VALUES (?, ?, ?, ?, ?, ?)').run(
      id,
      metal,
      category,
      chargeType,
      Number(value) || 0,
      Number(wastagePercent) || 0
    );
    res.status(201).json({ id });
  });

  // ---------------- CUSTOMERS ----------------
  app.post('/api/v1/customers', authRequired, requirePerm(db, 'customers.manage'), (req: AuthedRequest, res) => {
    const { branchId = 'br-main', name, mobile, email = '', address = '', gstin = '', pan = '', tags = [], birthday = '', anniversary = '', whatsappOptIn = true, notes = '' } = req.body;
    if (!name || !mobile) {
      res.status(400).json({ error: 'Customer name and mobile are required' });
      return;
    }
    const id = uid('cust');
    const nowIso = new Date().toISOString();
    db.prepare(
      'INSERT INTO customers (id, shop_id, branch_id, name, mobile, email, address, gstin, pan, tags_json, birthday, anniversary, whatsapp_opt_in, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(id, 'shop-1', branchId, name.trim(), mobile.trim(), email, address, gstin, pan, JSON.stringify(tags), birthday, anniversary, whatsappOptIn ? 1 : 0, notes, nowIso);
    res.status(201).json({ id });
  });

  app.patch('/api/v1/customers/:id', authRequired, requirePerm(db, 'customers.manage'), (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    const { name, mobile, email, address, gstin, pan, tags, birthday, anniversary, whatsappOptIn, notes } = req.body;
    db.prepare(
      'UPDATE customers SET name = ?, mobile = ?, email = ?, address = ?, gstin = ?, pan = ?, tags_json = ?, birthday = ?, anniversary = ?, whatsapp_opt_in = ?, notes = ? WHERE id = ?'
    ).run(name, mobile, email || '', address || '', gstin || '', pan || '', JSON.stringify(tags || []), birthday || '', anniversary || '', whatsappOptIn ? 1 : 0, notes || '', id);
    res.json({ ok: true });
  });

  // ---------------- INVENTORY & CATEGORIES ----------------
  app.post('/api/v1/categories', authRequired, requirePerm(db, 'inventory.manage'), (req: AuthedRequest, res) => {
    const { name, hsn = '7113', defaultMakingType = 'flat_per_gram', defaultMakingValue = 750 } = req.body;
    if (!name) {
      res.status(400).json({ error: 'Category name required' });
      return;
    }
    const id = uid('cat');
    db.prepare('INSERT INTO categories (id, name, hsn, default_making_type, default_making_value) VALUES (?, ?, ?, ?, ?)').run(
      id,
      name.trim(),
      hsn,
      defaultMakingType,
      Number(defaultMakingValue) || 0
    );
    res.status(201).json({ id });
  });

  app.post('/api/v1/products', authRequired, requirePerm(db, 'inventory.manage'), (req: AuthedRequest, res) => {
    const body = req.body;
    if (!body.name || !body.sku || !body.metal || !body.purity) {
      res.status(400).json({ error: 'Name, SKU, metal, and purity are required' });
      return;
    }
    const id = uid('prd');
    const nowIso = new Date().toISOString();
    const gross = roundWeight(Number(body.grossWeight) || 0);
    const stone = roundWeight(Number(body.stoneWeight) || 0);
    const net = roundWeight(Math.max(0, gross - stone));
    const qty = Math.max(0, Math.round(Number(body.quantity) || 1));

    runTx(db, () => {
      db.prepare(
        `INSERT INTO products (
          id, shop_id, branch_id, name, category, sku, barcode, huid, hsn, metal, purity,
          gross_weight, stone_weight, net_weight, stone_details, stone_charge,
          making_charge_type, making_charge_value, wastage_percent, hallmark_charge,
          quantity, low_stock_threshold, vault_location, status, cost_price, image_url, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        'shop-1',
        body.branchId || 'br-main',
        body.name.trim(),
        body.category || 'Ring',
        body.sku.trim(),
        body.barcode || body.sku.trim(),
        body.huid || '',
        body.hsn || '7113',
        body.metal,
        body.purity,
        gross,
        stone,
        net,
        body.stoneDetails || '',
        Number(body.stoneCharge) || 0,
        body.makingChargeType || 'flat_per_gram',
        Number(body.makingChargeValue) || 0,
        Number(body.wastagePercent) || 0,
        Number(body.hallmarkCharge) || 45,
        qty,
        Number(body.lowStockThreshold) || 1,
        body.vaultLocation || 'Main Counter',
        qty > 0 ? 'In Stock' : 'Sold',
        Number(body.costPrice) || 0,
        body.imageUrl || '',
        nowIso
      );

      db.prepare(
        'INSERT INTO stock_movements (id, branch_id, product_id, product_name, sku, movement_type, qty_delta, weight_delta, from_location, to_location, reference_type, reference_id, reason, actor, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(
        uid('mv'),
        body.branchId || 'br-main',
        id,
        body.name.trim(),
        body.sku.trim(),
        'Opening',
        qty,
        roundWeight(net * qty),
        '',
        body.vaultLocation || 'Main Counter',
        'ProductMaster',
        id,
        'New product entry',
        req.user!.name,
        nowIso
      );
    });

    res.status(201).json({ id });
  });

  app.post('/api/v1/stock-movements', authRequired, requirePerm(db, 'inventory.adjust'), (req: AuthedRequest, res) => {
    const { productId, movementType, qtyDelta, toLocation, reason } = req.body;
    const prod = db.prepare('SELECT * FROM products WHERE id = ?').get(productId) as Record<string, unknown> | undefined;
    if (!prod) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }
    const delta = Math.round(Number(qtyDelta) || 0);
    const currentQty = Number(prod.quantity);
    const settings = getSettings(db);
    const nextQty = currentQty + delta;

    if (movementType !== 'Transfer' && nextQty < 0 && !settings.allowNegativeStock) {
      res.status(400).json({ error: 'Negative stock is disabled in Shop Settings' });
      return;
    }
    const nowIso = new Date().toISOString();
    runTx(db, () => {
      if (movementType === 'Transfer') {
        db.prepare('UPDATE products SET vault_location = ? WHERE id = ?').run(toLocation || prod.vault_location, productId);
      } else {
        db.prepare('UPDATE products SET quantity = ?, status = ? WHERE id = ?').run(
          nextQty,
          nextQty > 0 ? 'In Stock' : 'Sold',
          productId
        );
      }
      db.prepare(
        'INSERT INTO stock_movements (id, branch_id, product_id, product_name, sku, movement_type, qty_delta, weight_delta, from_location, to_location, reference_type, reference_id, reason, actor, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(
        uid('mv'),
        String(prod.branch_id),
        String(prod.id),
        String(prod.name),
        String(prod.sku),
        movementType || 'Adjustment',
        movementType === 'Transfer' ? 0 : delta,
        movementType === 'Transfer' ? 0 : roundWeight(Number(prod.net_weight) * delta),
        String(prod.vault_location),
        String(toLocation || prod.vault_location),
        'ManualAdjustment',
        String(prod.id),
        String(reason || 'Inventory adjustment'),
        req.user!.name,
        nowIso
      );
      writeAudit(db, {
        branchId: String(prod.branch_id),
        actor: req.user!.name,
        actorRole: req.user!.role,
        action: 'STOCK_ADJUSTED',
        entityType: 'Product',
        entityId: String(prod.id),
        beforeValue: `Qty: ${currentQty}, Vault: ${prod.vault_location}`,
        afterValue: `Qty: ${movementType === 'Transfer' ? currentQty : nextQty}, Vault: ${toLocation || prod.vault_location}`,
        reason: String(reason || movementType),
      });
    });

    res.json({ ok: true });
  });

  // ---------------- BILLING & INVOICES ----------------
  app.post('/api/v1/invoices', authRequired, requirePerm(db, 'billing.create'), (req: AuthedRequest, res) => {
    const idemKey = String(req.headers['x-idempotency-key'] || req.body?.idempotencyKey || '').trim();
    if (idemKey) {
      const existing = db.prepare('SELECT response_json FROM idempotency_keys WHERE key_id = ?').get(idemKey) as
        | { response_json: string }
        | undefined;
      if (existing) {
        res.status(200).json(JSON.parse(existing.response_json));
        return;
      }
    }

    const body = req.body;
    const settings = getSettings(db);
    const branchId = String(body.branchId || 'br-main');
    const documentType = body.documentType === 'Estimate' ? 'Estimate' : 'Tax Invoice';
    const taxMode: TaxMode = body.taxMode || settings.defaultTaxMode;

    if (!Array.isArray(body.lines) || body.lines.length === 0) {
      res.status(400).json({ error: 'At least one line item is required' });
      return;
    }

    const resultPayload = runTx(db, () => {
      let voucherRow: OldMetalVoucher | null = null;
      let oldMetalVoucherDeduction = 0;
      if (body.oldMetalVoucherId) {
        const vRec = db.prepare('SELECT data_json FROM old_metal_vouchers WHERE id = ?').get(body.oldMetalVoucherId) as
          | { data_json: string }
          | undefined;
        if (!vRec) throw new Error('Old-metal voucher not found');
        voucherRow = JSON.parse(vRec.data_json) as OldMetalVoucher;
        if (voucherRow.status !== 'Not Adjusted') {
          throw new Error(`Voucher ${voucherRow.voucherNumber} is already ${voucherRow.status}`);
        }
        oldMetalVoucherDeduction = voucherRow.amount;
      }

      let creditNoteRow: CreditNote | null = null;
      let creditNoteDeduction = 0;
      if (body.creditNoteId) {
        const cnRec = db.prepare('SELECT data_json FROM credit_notes WHERE id = ?').get(body.creditNoteId) as
          | { data_json: string }
          | undefined;
        if (!cnRec) throw new Error('Credit note not found');
        creditNoteRow = JSON.parse(cnRec.data_json) as CreditNote;
        if (creditNoteRow.remainingAmount <= 0) throw new Error('Credit note has no remaining balance');
        creditNoteDeduction = Math.min(creditNoteRow.remainingAmount, Number(body.creditNoteDeduction) || creditNoteRow.remainingAmount);
      }

      let advanceRow: AdvanceReceipt | null = null;
      let advanceDeduction = 0;
      if (body.advanceId) {
        const advRec = db.prepare('SELECT data_json FROM advances WHERE id = ?').get(body.advanceId) as
          | { data_json: string }
          | undefined;
        if (!advRec) throw new Error('Advance receipt not found');
        advanceRow = JSON.parse(advRec.data_json) as AdvanceReceipt;
        if (advanceRow.status !== 'Active') throw new Error(`Advance ${advanceRow.receiptNumber} is ${advanceRow.status}`);
        advanceDeduction = advanceRow.amount;
      }

      const calc = calculateInvoiceTotals({
        lines: body.lines,
        billDiscount: Number(body.billDiscount) || 0,
        otherCharges: Number(body.otherCharges) || 0,
        oldMetalDirectDeduction: Number(body.oldMetalDirectDeduction) || 0,
        oldMetalVoucherDeduction,
        creditNoteDeduction,
        advanceDeduction,
        taxMode,
        taxConfig: settings.taxConfig,
        paymentSplits: Array.isArray(body.paymentSplits) ? body.paymentSplits : [],
      });

      const invId = uid('inv');
      const invoiceNumber = nextSequence(db, documentType === 'Estimate' ? 'estimate' : 'invoice');
      const nowIso = new Date().toISOString();
      const status =
        documentType === 'Estimate'
          ? 'Draft'
          : calc.balanceDue <= 0
          ? 'Paid'
          : calc.paidAmount > 0 || calc.totalSettlements > 0
          ? 'Partially Paid'
          : 'Finalized';

      const invoice: Invoice = {
        id: invId,
        shopId: 'shop-1',
        branchId,
        invoiceNumber,
        documentType,
        status,
        customerId: body.customerId || null,
        customerName: body.customerName || 'Walk-in Customer',
        customerMobile: body.customerMobile || '',
        taxMode,
        lines: calc.calculatedLines,
        metalTotal: calc.metalTotal,
        makingTotal: calc.makingTotal,
        stoneTotal: calc.stoneTotal,
        hallmarkTotal: calc.hallmarkTotal,
        otherCharges: Number(body.otherCharges) || 0,
        billDiscount: Number(body.billDiscount) || 0,
        oldMetalDirectDeduction: Number(body.oldMetalDirectDeduction) || 0,
        oldMetalVoucherId: voucherRow ? voucherRow.id : null,
        oldMetalVoucherNumber: voucherRow ? voucherRow.voucherNumber : null,
        oldMetalVoucherDeduction,
        creditNoteId: creditNoteRow ? creditNoteRow.id : null,
        creditNoteDeduction,
        advanceDeduction,
        taxableAmount: calc.taxableAmount,
        cgstAmount: calc.cgstAmount,
        sgstAmount: calc.sgstAmount,
        igstAmount: calc.igstAmount,
        gstTotal: calc.gstTotal,
        roundOff: calc.roundOff,
        grandTotal: calc.grandTotal,
        paidAmount: calc.paidAmount,
        balanceDue: calc.balanceDue,
        paymentSplits: body.paymentSplits || [],
        priceLockTimestamp: nowIso,
        quotationExpiry: documentType === 'Estimate' ? body.quotationExpiry || new Date(Date.now() + 7 * 86400000).toISOString() : null,
        notes: body.notes || '',
        cancelReason: null,
        cancelledBy: null,
        cancelledAt: null,
        createdBy: req.user!.name,
        createdAt: nowIso,
      };

      // Deduct stock if finalized Tax Invoice
      if (documentType === 'Tax Invoice') {
        for (const line of calc.calculatedLines) {
          if (line.productId) {
            const p = db.prepare('SELECT * FROM products WHERE id = ?').get(line.productId) as Record<string, unknown> | undefined;
            if (p) {
              const curQty = Number(p.quantity);
              const nextQty = curQty - line.qty;
              if (nextQty < 0 && !settings.allowNegativeStock) {
                throw new Error(`Insufficient stock for ${p.name} (Available: ${curQty}, Requested: ${line.qty})`);
              }
              db.prepare('UPDATE products SET quantity = ?, status = ? WHERE id = ?').run(
                nextQty,
                nextQty > 0 ? 'In Stock' : 'Sold',
                line.productId
              );
              db.prepare(
                'INSERT INTO stock_movements (id, branch_id, product_id, product_name, sku, movement_type, qty_delta, weight_delta, from_location, to_location, reference_type, reference_id, reason, actor, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
              ).run(
                uid('mv'),
                branchId,
                line.productId,
                String(p.name),
                String(p.sku),
                'Sale',
                -line.qty,
                -roundWeight(line.netWeight),
                String(p.vault_location),
                'Customer',
                'Invoice',
                invId,
                `Sold on ${invoiceNumber}`,
                req.user!.name,
                nowIso
              );
            }
          }
        }

        // Lock Old-Metal Voucher
        if (voucherRow) {
          voucherRow.status = 'Adjusted';
          voucherRow.adjustedInvoiceId = invId;
          voucherRow.adjustedInvoiceNumber = invoiceNumber;
          db.prepare('UPDATE old_metal_vouchers SET status = ?, data_json = ? WHERE id = ?').run(
            'Adjusted',
            JSON.stringify(voucherRow),
            voucherRow.id
          );
        }

        // Consume Credit Note
        if (creditNoteRow && creditNoteDeduction > 0) {
          creditNoteRow.utilizedAmount = roundMoney(creditNoteRow.utilizedAmount + creditNoteDeduction);
          creditNoteRow.remainingAmount = roundMoney(Math.max(0, creditNoteRow.originalAmount - creditNoteRow.utilizedAmount));
          creditNoteRow.status = creditNoteRow.remainingAmount <= 0 ? 'Exhausted' : 'Partially Used';
          db.prepare('UPDATE credit_notes SET utilized_amount = ?, remaining_amount = ?, status = ?, data_json = ? WHERE id = ?').run(
            creditNoteRow.utilizedAmount,
            creditNoteRow.remainingAmount,
            creditNoteRow.status,
            JSON.stringify(creditNoteRow),
            creditNoteRow.id
          );
        }

        // Mark Advance utilized
        if (advanceRow) {
          advanceRow.status = 'Utilized';
          db.prepare('UPDATE advances SET status = ?, data_json = ? WHERE id = ?').run(
            'Utilized',
            JSON.stringify(advanceRow),
            advanceRow.id
          );
        }

        // Cashbook inflows per split payment
        for (const sp of invoice.paymentSplits) {
          if (sp.amount > 0) {
            db.prepare(
              'INSERT INTO cashbook_entries (id, branch_id, direction, mode, amount, category, reference_type, reference_id, reference_number, description, actor, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
            ).run(
              uid('cb'),
              branchId,
              'Inflow',
              sp.mode,
              sp.amount,
              'Invoice Payment',
              'Invoice',
              invId,
              invoiceNumber,
              `${invoice.customerName} (${sp.mode})`,
              req.user!.name,
              nowIso
            );
          }
        }

        // Customer ledger entries
        if (invoice.customerId) {
          db.prepare(
            'INSERT INTO ledger_entries (id, branch_id, customer_id, customer_name, entry_type, amount, reference_type, reference_id, reference_number, description, actor, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
          ).run(uid('ldg'), branchId, invoice.customerId, invoice.customerName, 'Debit', invoice.grandTotal, 'Invoice', invId, invoiceNumber, `Tax Invoice ${invoiceNumber}`, req.user!.name, nowIso);

          if (calc.totalSettlements > 0) {
            db.prepare(
              'INSERT INTO ledger_entries (id, branch_id, customer_id, customer_name, entry_type, amount, reference_type, reference_id, reference_number, description, actor, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
            ).run(uid('ldg'), branchId, invoice.customerId, invoice.customerName, 'Credit', calc.totalSettlements, 'Payment', invId, invoiceNumber, `Payment/Credits for ${invoiceNumber}`, req.user!.name, nowIso);
          }
        }

        // Create Due Record if balance due > 0
        if (invoice.balanceDue > 0 && invoice.customerId) {
          const dueId = uid('due');
          const dueDate = new Date(Date.now() + 15 * 86400000).toISOString().slice(0, 10);
          const dueObj: DueRecord = {
            id: dueId,
            branchId,
            customerId: invoice.customerId,
            customerName: invoice.customerName,
            customerMobile: invoice.customerMobile,
            invoiceId: invId,
            invoiceNumber,
            dueAmount: invoice.balanceDue,
            paidAmount: 0,
            remainingAmount: invoice.balanceDue,
            dueDate,
            status: 'Pending',
            collector: req.user!.name,
            notes: `Auto-created from ${invoiceNumber}`,
            lastPaymentAt: null,
            createdAt: nowIso,
          };
          db.prepare(
            'INSERT INTO due_records (id, branch_id, customer_id, customer_name, invoice_id, invoice_number, due_amount, paid_amount, remaining_amount, due_date, status, data_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
          ).run(dueId, branchId, invoice.customerId, invoice.customerName, invId, invoiceNumber, dueObj.dueAmount, 0, dueObj.remainingAmount, dueDate, 'Pending', JSON.stringify(dueObj), nowIso);
        }
      }

      db.prepare(
        'INSERT INTO invoices (id, shop_id, branch_id, invoice_number, document_type, status, customer_id, customer_name, customer_mobile, tax_mode, data_json, grand_total, paid_amount, balance_due, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(
        invId,
        'shop-1',
        branchId,
        invoiceNumber,
        documentType,
        status,
        invoice.customerId,
        invoice.customerName,
        invoice.customerMobile,
        taxMode,
        JSON.stringify(invoice),
        invoice.grandTotal,
        invoice.paidAmount,
        invoice.balanceDue,
        req.user!.name,
        nowIso
      );

      writeAudit(db, {
        branchId,
        actor: req.user!.name,
        actorRole: req.user!.role,
        action: documentType === 'Estimate' ? 'ESTIMATE_CREATED' : 'INVOICE_FINALIZED',
        entityType: 'Invoice',
        entityId: invId,
        afterValue: `${invoiceNumber} ₹${invoice.grandTotal.toFixed(2)}`,
        reason: `${documentType} saved`,
      });

      const response = { invoice };
      if (idemKey) {
        db.prepare('INSERT OR REPLACE INTO idempotency_keys (key_id, response_json, created_at) VALUES (?, ?, ?)').run(
          idemKey,
          JSON.stringify(response),
          nowIso
        );
      }
      return response;
    });

    res.status(201).json(resultPayload);
  });

  app.post('/api/v1/invoices/:id/cancel', authRequired, requirePerm(db, 'billing.cancel'), (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    const reason = String(req.body?.reason || '').trim();
    if (!reason) {
      res.status(400).json({ error: 'Cancellation reason is mandatory' });
      return;
    }
    const row = db.prepare('SELECT data_json FROM invoices WHERE id = ?').get(id) as { data_json: string } | undefined;
    if (!row) {
      res.status(404).json({ error: 'Invoice not found' });
      return;
    }
    const inv = JSON.parse(row.data_json) as Invoice;
    if (inv.status === 'Cancelled') {
      res.status(400).json({ error: 'Invoice is already cancelled' });
      return;
    }

    const nowIso = new Date().toISOString();
    runTx(db, () => {
      if (inv.documentType === 'Tax Invoice') {
        // Reverse stock
        for (const line of inv.lines) {
          if (line.productId) {
            const p = db.prepare('SELECT * FROM products WHERE id = ?').get(line.productId) as Record<string, unknown> | undefined;
            if (p) {
              const nextQty = Number(p.quantity) + line.qty;
              db.prepare('UPDATE products SET quantity = ?, status = ? WHERE id = ?').run(nextQty, 'In Stock', line.productId);
              db.prepare(
                'INSERT INTO stock_movements (id, branch_id, product_id, product_name, sku, movement_type, qty_delta, weight_delta, from_location, to_location, reference_type, reference_id, reason, actor, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
              ).run(
                uid('mv'),
                inv.branchId,
                line.productId,
                String(p.name),
                String(p.sku),
                'Sale Reversal',
                line.qty,
                roundWeight(line.netWeight),
                'Customer',
                String(p.vault_location),
                'InvoiceCancel',
                inv.id,
                `Cancelled ${inv.invoiceNumber}: ${reason}`,
                req.user!.name,
                nowIso
              );
            }
          }
        }

        // Restore Old-Metal Voucher
        if (inv.oldMetalVoucherId) {
          const vRec = db.prepare('SELECT data_json FROM old_metal_vouchers WHERE id = ?').get(inv.oldMetalVoucherId) as
            | { data_json: string }
            | undefined;
          if (vRec) {
            const v = JSON.parse(vRec.data_json) as OldMetalVoucher;
            v.status = 'Not Adjusted';
            v.adjustedInvoiceId = null;
            v.adjustedInvoiceNumber = null;
            db.prepare('UPDATE old_metal_vouchers SET status = ?, data_json = ? WHERE id = ?').run('Not Adjusted', JSON.stringify(v), v.id);
          }
        }

        // Reverse cashbook
        for (const sp of inv.paymentSplits) {
          if (sp.amount > 0) {
            db.prepare(
              'INSERT INTO cashbook_entries (id, branch_id, direction, mode, amount, category, reference_type, reference_id, reference_number, description, actor, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
            ).run(
              uid('cb'),
              inv.branchId,
              'Outflow',
              sp.mode,
              sp.amount,
              'Invoice Reversal',
              'InvoiceCancel',
              inv.id,
              inv.invoiceNumber,
              `Void reversal ${inv.invoiceNumber}: ${reason}`,
              req.user!.name,
              nowIso
            );
          }
        }

        // Clear linked due record
        db.prepare("UPDATE due_records SET status = 'Cleared', remaining_amount = 0 WHERE invoice_id = ?").run(inv.id);

        // Ledger reversal
        if (inv.customerId) {
          db.prepare(
            'INSERT INTO ledger_entries (id, branch_id, customer_id, customer_name, entry_type, amount, reference_type, reference_id, reference_number, description, actor, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
          ).run(uid('ldg'), inv.branchId, inv.customerId, inv.customerName, 'Credit', inv.grandTotal, 'InvoiceCancel', inv.id, inv.invoiceNumber, `Voided ${inv.invoiceNumber}: ${reason}`, req.user!.name, nowIso);
        }
      }

      inv.status = 'Cancelled';
      inv.cancelReason = reason;
      inv.cancelledBy = req.user!.name;
      inv.cancelledAt = nowIso;
      db.prepare('UPDATE invoices SET status = ?, data_json = ? WHERE id = ?').run('Cancelled', JSON.stringify(inv), inv.id);

      writeAudit(db, {
        branchId: inv.branchId,
        actor: req.user!.name,
        actorRole: req.user!.role,
        action: 'INVOICE_CANCELLED',
        entityType: 'Invoice',
        entityId: inv.id,
        beforeValue: `${inv.invoiceNumber} ₹${inv.grandTotal}`,
        afterValue: 'Cancelled',
        reason,
      });
    });

    res.json({ invoice: inv });
  });

  // ---------------- CUSTOM ORDERS ----------------
  app.post('/api/v1/orders', authRequired, requirePerm(db, 'orders.manage'), (req: AuthedRequest, res) => {
    const body = req.body;
    if (!body.customerId || !Array.isArray(body.items) || body.items.length === 0) {
      res.status(400).json({ error: 'Customer and at least one order item are required' });
      return;
    }
    const nowIso = new Date().toISOString();
    const order = runTx(db, () => {
      const orderId = uid('ord');
      const orderNumber = nextSequence(db, 'order');
      const estimatedTotal = roundMoney(body.items.reduce((s: number, it: { expectedTotal: number }) => s + Number(it.expectedTotal || 0), 0));
      const newOrder: CustomOrder = {
        id: orderId,
        branchId: body.branchId || 'br-main',
        orderNumber,
        customerId: body.customerId,
        customerName: body.customerName || 'Customer',
        customerMobile: body.customerMobile || '',
        priority: body.priority || 'Normal',
        status: 'Pending',
        promisedDate: body.promisedDate || new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10),
        designNotes: body.designNotes || '',
        designImageUrl: body.designImageUrl || '',
        items: body.items,
        estimatedTotal,
        advancePaid: 0,
        creditApplied: 0,
        paymentStatus: 'Pending',
        linkedInvoiceId: null,
        handoverNotes: '',
        createdBy: req.user!.name,
        createdAt: nowIso,
      };
      db.prepare(
        'INSERT INTO orders (id, branch_id, order_number, customer_id, customer_name, status, priority, promised_date, data_json, estimated_total, advance_paid, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(orderId, newOrder.branchId, orderNumber, newOrder.customerId, newOrder.customerName, newOrder.status, newOrder.priority, newOrder.promisedDate, JSON.stringify(newOrder), estimatedTotal, 0, nowIso);

      writeAudit(db, {
        branchId: newOrder.branchId,
        actor: req.user!.name,
        actorRole: req.user!.role,
        action: 'ORDER_CREATED',
        entityType: 'CustomOrder',
        entityId: orderId,
        afterValue: `${orderNumber} Est ₹${estimatedTotal}`,
        reason: 'New custom jewellery order booked',
      });
      return newOrder;
    });
    res.status(201).json({ order });
  });

  app.patch('/api/v1/orders/:id', authRequired, requirePerm(db, 'orders.manage'), (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    const row = db.prepare('SELECT data_json FROM orders WHERE id = ?').get(id) as { data_json: string } | undefined;
    if (!row) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }
    const order = JSON.parse(row.data_json) as CustomOrder;
    const settings = getSettings(db);

    if (req.body.status === 'Delivered') {
      const totalPaid = order.advancePaid + order.creditApplied;
      if (settings.requireFullPaymentBeforeDelivery && totalPaid + 0.01 < order.estimatedTotal && !req.body.linkedInvoiceId && !order.linkedInvoiceId) {
        res.status(400).json({
          error: 'Shop policy requires full payment or linked final invoice before marking order Delivered',
        });
        return;
      }
    }

    const updated: CustomOrder = {
      ...order,
      status: req.body.status ?? order.status,
      items: req.body.items ?? order.items,
      handoverNotes: req.body.handoverNotes ?? order.handoverNotes,
      linkedInvoiceId: req.body.linkedInvoiceId ?? order.linkedInvoiceId,
    };
    db.prepare('UPDATE orders SET status = ?, data_json = ? WHERE id = ?').run(updated.status, JSON.stringify(updated), id);
    writeAudit(db, {
      branchId: updated.branchId,
      actor: req.user!.name,
      actorRole: req.user!.role,
      action: 'ORDER_UPDATED',
      entityType: 'CustomOrder',
      entityId: id,
      beforeValue: order.status,
      afterValue: updated.status,
      reason: req.body.reason || 'Order stage updated',
    });
    res.json({ order: updated });
  });

  // ---------------- OLD METAL VOUCHERS ----------------
  app.post('/api/v1/old-metal/vouchers', authRequired, requirePerm(db, 'vouchers.create'), (req: AuthedRequest, res) => {
    const b = req.body;
    if (!b.customerId || !b.metal || !b.grossWeight || !b.ratePerGram) {
      res.status(400).json({ error: 'Customer, metal, weight, and rate are required' });
      return;
    }
    const val = calculateOldMetalValuation({
      grossWeight: Number(b.grossWeight),
      stoneDeductionWeight: Number(b.stoneDeductionWeight) || 0,
      meltingDeductionPct: Number(b.meltingDeductionPct) || 0,
      ratePerGram: Number(b.ratePerGram),
    });
    const nowIso = new Date().toISOString();

    const voucher = runTx(db, () => {
      const id = uid('omv');
      const voucherNumber = nextSequence(db, 'voucher');
      const v: OldMetalVoucher = {
        id,
        branchId: b.branchId || 'br-main',
        voucherNumber,
        customerId: b.customerId,
        customerName: b.customerName || 'Customer',
        customerMobile: b.customerMobile || '',
        date: b.date || nowIso.slice(0, 10),
        metal: b.metal,
        purity: b.purity || '22K',
        description: b.description || 'Old Gold Jewellery',
        articleCount: Math.max(1, Number(b.articleCount) || 1),
        grossWeight: Number(b.grossWeight),
        stoneDeductionWeight: Number(b.stoneDeductionWeight) || 0,
        meltingDeductionPct: Number(b.meltingDeductionPct) || 0,
        netPayableWeight: val.netPayableWeight,
        ratePerGram: Number(b.ratePerGram),
        rateMode: b.rateMode || 'Saved',
        amount: val.amount,
        settlementMode: b.settlementMode || 'Reusable Voucher',
        status: b.settlementMode === 'Direct Payout' ? 'Adjusted' : 'Not Adjusted',
        adjustedInvoiceId: null,
        adjustedInvoiceNumber: null,
        consentCaptured: Boolean(b.consentCaptured),
        idProofRef: b.idProofRef || '',
        notes: b.notes || '',
        createdBy: req.user!.name,
        createdAt: nowIso,
      };
      db.prepare(
        'INSERT INTO old_metal_vouchers (id, branch_id, voucher_number, customer_id, customer_name, status, amount, data_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(id, v.branchId, voucherNumber, v.customerId, v.customerName, v.status, v.amount, JSON.stringify(v), nowIso);

      if (v.settlementMode === 'Direct Payout') {
        db.prepare(
          'INSERT INTO cashbook_entries (id, branch_id, direction, mode, amount, category, reference_type, reference_id, reference_number, description, actor, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        ).run(uid('cb'), v.branchId, 'Outflow', 'Cash', v.amount, 'Old-Metal Purchase', 'OldMetalVoucher', id, voucherNumber, `Direct payout to ${v.customerName}`, req.user!.name, nowIso);
      } else if (v.settlementMode === 'Customer Credit') {
        const cnId = uid('cn');
        const cnNumber = nextSequence(db, 'creditNote');
        const cn: CreditNote = {
          id: cnId,
          branchId: v.branchId,
          creditNoteNumber: cnNumber,
          customerId: v.customerId,
          customerName: v.customerName,
          sourceInvoiceId: null,
          sourceInvoiceNumber: voucherNumber,
          reason: `Old metal purchase credit (${voucherNumber})`,
          originalAmount: v.amount,
          utilizedAmount: 0,
          remainingAmount: v.amount,
          expiryDate: new Date(Date.now() + 180 * 86400000).toISOString().slice(0, 10),
          status: 'Active',
          createdBy: req.user!.name,
          createdAt: nowIso,
        };
        db.prepare(
          'INSERT INTO credit_notes (id, branch_id, credit_note_number, customer_id, customer_name, original_amount, utilized_amount, remaining_amount, status, data_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        ).run(cnId, v.branchId, cnNumber, v.customerId, v.customerName, cn.originalAmount, 0, cn.remainingAmount, 'Active', JSON.stringify(cn), nowIso);
      }

      writeAudit(db, {
        branchId: v.branchId,
        actor: req.user!.name,
        actorRole: req.user!.role,
        action: 'VOUCHER_CREATED',
        entityType: 'OldMetalVoucher',
        entityId: id,
        afterValue: `${voucherNumber} ${val.netPayableWeight}g = ₹${val.amount}`,
        reason: 'Old-metal purchase voucher issued',
      });
      return v;
    });

    res.status(201).json({ voucher });
  });

  app.post('/api/v1/old-metal/vouchers/:id/reverse', authRequired, requirePerm(db, 'vouchers.reverse'), (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    const reason = String(req.body?.reason || 'Voucher reversed');
    const row = db.prepare('SELECT data_json FROM old_metal_vouchers WHERE id = ?').get(id) as { data_json: string } | undefined;
    if (!row) {
      res.status(404).json({ error: 'Voucher not found' });
      return;
    }
    const v = JSON.parse(row.data_json) as OldMetalVoucher;
    if (v.adjustedInvoiceId) {
      res.status(400).json({ error: `Voucher is locked to invoice ${v.adjustedInvoiceNumber}; cancel the invoice first.` });
      return;
    }
    v.status = 'Reversed';
    db.prepare('UPDATE old_metal_vouchers SET status = ?, data_json = ? WHERE id = ?').run('Reversed', JSON.stringify(v), id);
    writeAudit(db, {
      branchId: v.branchId,
      actor: req.user!.name,
      actorRole: req.user!.role,
      action: 'VOUCHER_REVERSED',
      entityType: 'OldMetalVoucher',
      entityId: id,
      afterValue: 'Reversed',
      reason,
    });
    res.json({ voucher: v });
  });

  // ---------------- FINANCE: ADVANCES, CREDIT NOTES, DUES ----------------
  app.post('/api/v1/advances', authRequired, requirePerm(db, 'finance.collect'), (req: AuthedRequest, res) => {
    const b = req.body;
    const splits: PaymentSplit[] = Array.isArray(b.splits) ? b.splits : [];
    const amount = roundMoney(splits.reduce((s, x) => s + Math.max(0, Number(x.amount) || 0), 0));
    if (!b.customerId || amount <= 0) {
      res.status(400).json({ error: 'Customer and positive split payment amount required' });
      return;
    }
    const nowIso = new Date().toISOString();
    const adv = runTx(db, () => {
      const id = uid('adv');
      const receiptNumber = nextSequence(db, 'advance');
      const rec: AdvanceReceipt = {
        id,
        branchId: b.branchId || 'br-main',
        receiptNumber,
        customerId: b.customerId,
        customerName: b.customerName || 'Customer',
        orderId: b.orderId || null,
        orderNumber: b.orderNumber || null,
        amount,
        splits,
        status: 'Active',
        refundReason: null,
        refundedBy: null,
        refundedAt: null,
        notes: b.notes || '',
        createdBy: req.user!.name,
        createdAt: nowIso,
      };
      db.prepare(
        'INSERT INTO advances (id, branch_id, receipt_number, customer_id, customer_name, order_id, amount, status, data_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(id, rec.branchId, receiptNumber, rec.customerId, rec.customerName, rec.orderId, amount, 'Active', JSON.stringify(rec), nowIso);

      for (const sp of splits) {
        if (sp.amount > 0) {
          db.prepare(
            'INSERT INTO cashbook_entries (id, branch_id, direction, mode, amount, category, reference_type, reference_id, reference_number, description, actor, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
          ).run(uid('cb'), rec.branchId, 'Inflow', sp.mode, sp.amount, 'Order Advance', 'Advance', id, receiptNumber, `Advance from ${rec.customerName}`, req.user!.name, nowIso);
        }
      }
      db.prepare(
        'INSERT INTO ledger_entries (id, branch_id, customer_id, customer_name, entry_type, amount, reference_type, reference_id, reference_number, description, actor, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(uid('ldg'), rec.branchId, rec.customerId, rec.customerName, 'Credit', amount, 'Advance', id, receiptNumber, `Advance Receipt ${receiptNumber}`, req.user!.name, nowIso);

      if (rec.orderId) {
        const oRow = db.prepare('SELECT data_json FROM orders WHERE id = ?').get(rec.orderId) as { data_json: string } | undefined;
        if (oRow) {
          const ord = JSON.parse(oRow.data_json) as CustomOrder;
          ord.advancePaid = roundMoney(ord.advancePaid + amount);
          const totalPaid = ord.advancePaid + ord.creditApplied;
          ord.paymentStatus = totalPaid > ord.estimatedTotal ? 'Overpaid' : totalPaid >= ord.estimatedTotal ? 'Paid' : 'Partially Paid';
          db.prepare('UPDATE orders SET advance_paid = ?, data_json = ? WHERE id = ?').run(ord.advancePaid, JSON.stringify(ord), ord.id);
        }
      }
      return rec;
    });
    res.status(201).json({ advance: adv });
  });

  app.post('/api/v1/advances/:id/refund', authRequired, requirePerm(db, 'finance.refund'), (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    const reason = String(req.body?.reason || '').trim();
    if (!reason) {
      res.status(400).json({ error: 'Refund reason is required' });
      return;
    }
    const row = db.prepare('SELECT data_json FROM advances WHERE id = ?').get(id) as { data_json: string } | undefined;
    if (!row) {
      res.status(404).json({ error: 'Advance not found' });
      return;
    }
    const adv = JSON.parse(row.data_json) as AdvanceReceipt;
    if (adv.status !== 'Active') {
      res.status(400).json({ error: `Cannot refund advance in status ${adv.status}` });
      return;
    }
    const nowIso = new Date().toISOString();
    runTx(db, () => {
      adv.status = 'Refunded';
      adv.refundReason = reason;
      adv.refundedBy = req.user!.name;
      adv.refundedAt = nowIso;
      db.prepare('UPDATE advances SET status = ?, data_json = ? WHERE id = ?').run('Refunded', JSON.stringify(adv), id);

      db.prepare(
        'INSERT INTO cashbook_entries (id, branch_id, direction, mode, amount, category, reference_type, reference_id, reference_number, description, actor, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(uid('cb'), adv.branchId, 'Outflow', req.body?.mode || 'Cash', adv.amount, 'Advance Refund', 'AdvanceRefund', id, adv.receiptNumber, `Refund ${adv.receiptNumber}: ${reason}`, req.user!.name, nowIso);

      db.prepare(
        'INSERT INTO ledger_entries (id, branch_id, customer_id, customer_name, entry_type, amount, reference_type, reference_id, reference_number, description, actor, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(uid('ldg'), adv.branchId, adv.customerId, adv.customerName, 'Debit', adv.amount, 'AdvanceRefund', id, adv.receiptNumber, `Refunded ${adv.receiptNumber}: ${reason}`, req.user!.name, nowIso);

      writeAudit(db, {
        branchId: adv.branchId,
        actor: req.user!.name,
        actorRole: req.user!.role,
        action: 'ADVANCE_REFUNDED',
        entityType: 'AdvanceReceipt',
        entityId: id,
        afterValue: `Refunded ₹${adv.amount}`,
        reason,
      });
    });
    res.json({ advance: adv });
  });

  app.post('/api/v1/credit-notes', authRequired, requirePerm(db, 'finance.refund'), (req: AuthedRequest, res) => {
    const b = req.body;
    const amount = roundMoney(Number(b.amount) || 0);
    if (!b.customerId || amount <= 0) {
      res.status(400).json({ error: 'Customer and positive credit amount required' });
      return;
    }
    const nowIso = new Date().toISOString();
    const settings = getSettings(db);
    const cn = runTx(db, () => {
      const id = uid('cn');
      const cnNum = nextSequence(db, 'creditNote');
      const expiry = new Date(Date.now() + (settings.creditNoteValidityDays || 180) * 86400000).toISOString().slice(0, 10);
      const obj: CreditNote = {
        id,
        branchId: b.branchId || 'br-main',
        creditNoteNumber: cnNum,
        customerId: b.customerId,
        customerName: b.customerName || 'Customer',
        sourceInvoiceId: b.sourceInvoiceId || null,
        sourceInvoiceNumber: b.sourceInvoiceNumber || null,
        reason: b.reason || 'Customer Credit Issued',
        originalAmount: amount,
        utilizedAmount: 0,
        remainingAmount: amount,
        expiryDate: expiry,
        status: 'Active',
        createdBy: req.user!.name,
        createdAt: nowIso,
      };
      db.prepare(
        'INSERT INTO credit_notes (id, branch_id, credit_note_number, customer_id, customer_name, original_amount, utilized_amount, remaining_amount, status, data_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(id, obj.branchId, cnNum, obj.customerId, obj.customerName, amount, 0, amount, 'Active', JSON.stringify(obj), nowIso);
      db.prepare(
        'INSERT INTO ledger_entries (id, branch_id, customer_id, customer_name, entry_type, amount, reference_type, reference_id, reference_number, description, actor, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(uid('ldg'), obj.branchId, obj.customerId, obj.customerName, 'Credit', amount, 'CreditNote', id, cnNum, obj.reason, req.user!.name, nowIso);
      return obj;
    });
    res.status(201).json({ creditNote: cn });
  });

  app.post('/api/v1/dues/:id/collect', authRequired, requirePerm(db, 'finance.collect'), (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    const amount = roundMoney(Number(req.body?.amount) || 0);
    const mode: PaymentMode = req.body?.mode || 'UPI';
    const row = db.prepare('SELECT data_json FROM due_records WHERE id = ?').get(id) as { data_json: string } | undefined;
    if (!row) {
      res.status(404).json({ error: 'Due record not found' });
      return;
    }
    const due = JSON.parse(row.data_json) as DueRecord;
    if (amount <= 0 || amount > due.remainingAmount + 0.01) {
      res.status(400).json({ error: 'Collection amount must be between 1 and remaining due amount' });
      return;
    }
    const nowIso = new Date().toISOString();
    runTx(db, () => {
      due.paidAmount = roundMoney(due.paidAmount + amount);
      due.remainingAmount = roundMoney(Math.max(0, due.dueAmount - due.paidAmount));
      due.status = due.remainingAmount <= 0 ? 'Cleared' : 'Part-paid';
      due.lastPaymentAt = nowIso;
      db.prepare('UPDATE due_records SET paid_amount = ?, remaining_amount = ?, status = ?, data_json = ? WHERE id = ?').run(
        due.paidAmount,
        due.remainingAmount,
        due.status,
        JSON.stringify(due),
        id
      );

      db.prepare(
        'INSERT INTO cashbook_entries (id, branch_id, direction, mode, amount, category, reference_type, reference_id, reference_number, description, actor, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(uid('cb'), due.branchId, 'Inflow', mode, amount, 'Due Collection', 'DueRecord', id, due.invoiceNumber || id, `Due collection from ${due.customerName}`, req.user!.name, nowIso);

      db.prepare(
        'INSERT INTO ledger_entries (id, branch_id, customer_id, customer_name, entry_type, amount, reference_type, reference_id, reference_number, description, actor, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(uid('ldg'), due.branchId, due.customerId, due.customerName, 'Credit', amount, 'DueCollection', id, due.invoiceNumber || id, `Due collected via ${mode}`, req.user!.name, nowIso);
    });
    res.json({ due });
  });

  app.patch('/api/v1/dues/:id', authRequired, requirePerm(db, 'finance.collect'), (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    const row = db.prepare('SELECT data_json FROM due_records WHERE id = ?').get(id) as { data_json: string } | undefined;
    if (!row) {
      res.status(404).json({ error: 'Due record not found' });
      return;
    }
    const due = JSON.parse(row.data_json) as DueRecord;
    const updated: DueRecord = {
      ...due,
      dueDate: req.body.dueDate ?? due.dueDate,
      collector: req.body.collector ?? due.collector,
      notes: req.body.notes ?? due.notes,
      invoiceId: req.body.delink ? null : due.invoiceId,
      invoiceNumber: req.body.delink ? null : due.invoiceNumber,
      status: req.body.markCleared ? 'Cleared' : due.status,
      remainingAmount: req.body.markCleared ? 0 : due.remainingAmount,
    };
    db.prepare('UPDATE due_records SET due_date = ?, status = ?, remaining_amount = ?, invoice_id = ?, invoice_number = ?, data_json = ? WHERE id = ?').run(
      updated.dueDate,
      updated.status,
      updated.remainingAmount,
      updated.invoiceId,
      updated.invoiceNumber,
      JSON.stringify(updated),
      id
    );
    res.json({ due: updated });
  });

  // ---------------- PROCUREMENT (SUPPLIERS & PURCHASES) ----------------
  app.post('/api/v1/suppliers', authRequired, requirePerm(db, 'procurement.manage'), (req: AuthedRequest, res) => {
    const b = req.body;
    if (!b.name || !b.firmName || !b.mobile) {
      res.status(400).json({ error: 'Contact name, firm name, and mobile are required' });
      return;
    }
    const id = uid('sup');
    db.prepare(
      'INSERT INTO suppliers (id, name, firm_name, mobile, email, gstin, pan, address, payable_balance, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(id, b.name, b.firmName, b.mobile, b.email || '', b.gstin || '', b.pan || '', b.address || '', Number(b.openingBalance) || 0, new Date().toISOString());
    res.status(201).json({ id });
  });

  app.post('/api/v1/purchase-bills', authRequired, requirePerm(db, 'procurement.manage'), (req: AuthedRequest, res) => {
    const b = req.body;
    if (!b.supplierId || !Array.isArray(b.items) || b.items.length === 0) {
      res.status(400).json({ error: 'Supplier and purchase items are required' });
      return;
    }
    const nowIso = new Date().toISOString();
    const bill = runTx(db, () => {
      const id = uid('pur');
      const billNumber = nextSequence(db, 'purchase');
      const subtotal = roundMoney(b.items.reduce((s: number, it: { lineTotal: number; gstAmount: number }) => s + (Number(it.lineTotal) - Number(it.gstAmount || 0)), 0));
      const gstTotal = roundMoney(b.items.reduce((s: number, it: { gstAmount: number }) => s + Number(it.gstAmount || 0), 0));
      const grandTotal = roundMoney(subtotal + gstTotal);
      const receiveNow = Boolean(b.receiveImmediately);

      const obj: PurchaseBill = {
        id,
        branchId: b.branchId || 'br-main',
        billNumber,
        supplierId: b.supplierId,
        supplierName: b.supplierName || 'Supplier',
        supplierInvoiceNo: b.supplierInvoiceNo || '',
        billDate: b.billDate || nowIso.slice(0, 10),
        items: b.items,
        subtotal,
        gstTotal,
        grandTotal,
        paidAmount: 0,
        status: receiveNow ? 'Received' : 'Draft',
        createdBy: req.user!.name,
        createdAt: nowIso,
      };

      if (receiveNow) {
        receivePurchaseStock(db, obj, req.user!.name, nowIso);
        db.prepare('UPDATE suppliers SET payable_balance = payable_balance + ? WHERE id = ?').run(grandTotal, b.supplierId);
      }

      db.prepare(
        'INSERT INTO purchase_bills (id, branch_id, bill_number, supplier_id, supplier_name, status, grand_total, paid_amount, data_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(id, obj.branchId, billNumber, obj.supplierId, obj.supplierName, obj.status, grandTotal, 0, JSON.stringify(obj), nowIso);

      return obj;
    });
    res.status(201).json({ purchaseBill: bill });
  });

  app.post('/api/v1/purchase-bills/:id/receive', authRequired, requirePerm(db, 'procurement.manage'), (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    const row = db.prepare('SELECT data_json FROM purchase_bills WHERE id = ?').get(id) as { data_json: string } | undefined;
    if (!row) {
      res.status(404).json({ error: 'Purchase bill not found' });
      return;
    }
    const bill = JSON.parse(row.data_json) as PurchaseBill;
    if (bill.status === 'Received') {
      res.status(400).json({ error: 'Stock already received for this purchase bill' });
      return;
    }
    const nowIso = new Date().toISOString();
    runTx(db, () => {
      bill.status = 'Received';
      receivePurchaseStock(db, bill, req.user!.name, nowIso);
      db.prepare('UPDATE suppliers SET payable_balance = payable_balance + ? WHERE id = ?').run(bill.grandTotal - bill.paidAmount, bill.supplierId);
      db.prepare('UPDATE purchase_bills SET status = ?, data_json = ? WHERE id = ?').run('Received', JSON.stringify(bill), id);
    });
    res.json({ purchaseBill: bill });
  });

  app.post('/api/v1/supplier-payments', authRequired, requirePerm(db, 'procurement.manage'), (req: AuthedRequest, res) => {
    const { supplierId, supplierName, purchaseBillId = null, amount, mode = 'Bank Transfer', reference = '', notes = '', branchId = 'br-main' } = req.body;
    const payAmt = roundMoney(Number(amount) || 0);
    if (!supplierId || payAmt <= 0) {
      res.status(400).json({ error: 'Supplier and positive payment amount required' });
      return;
    }
    const nowIso = new Date().toISOString();
    runTx(db, () => {
      const id = uid('spay');
      db.prepare(
        'INSERT INTO supplier_payments (id, supplier_id, supplier_name, purchase_bill_id, amount, mode, reference, notes, actor, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(id, supplierId, supplierName, purchaseBillId, payAmt, mode, reference, notes, req.user!.name, nowIso);
      db.prepare('UPDATE suppliers SET payable_balance = MAX(0, payable_balance - ?) WHERE id = ?').run(payAmt, supplierId);
      db.prepare(
        'INSERT INTO cashbook_entries (id, branch_id, direction, mode, amount, category, reference_type, reference_id, reference_number, description, actor, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(uid('cb'), branchId, 'Outflow', mode, payAmt, 'Supplier Payment', 'SupplierPayment', id, reference || id, `Paid to ${supplierName}`, req.user!.name, nowIso);
    });
    res.status(201).json({ ok: true });
  });

  // ---------------- JOB WORK / KARIGAR ----------------
  app.post('/api/v1/karigars', authRequired, requirePerm(db, 'jobwork.manage'), (req: AuthedRequest, res) => {
    const b = req.body;
    if (!b.name || !b.phone) {
      res.status(400).json({ error: 'Karigar name and phone are required' });
      return;
    }
    const id = uid('kar');
    db.prepare('INSERT INTO karigars (id, name, phone, specialization, wastage_tolerance_pct, labour_rate_per_gram, active) VALUES (?, ?, ?, ?, ?, ?, 1)').run(
      id,
      b.name,
      b.phone,
      b.specialization || 'General Jewellery',
      Number(b.wastageTolerancePct) || 2.5,
      Number(b.labourRatePerGram) || 250
    );
    res.status(201).json({ id });
  });

  app.post('/api/v1/job-cards', authRequired, requirePerm(db, 'jobwork.manage'), (req: AuthedRequest, res) => {
    const b = req.body;
    const issuedWeight = roundWeight(Number(b.issuedWeight) || 0);
    if (!b.karigarId || !b.itemName || issuedWeight <= 0) {
      res.status(400).json({ error: 'Karigar, item name, and positive issued metal weight required' });
      return;
    }
    const nowIso = new Date().toISOString();
    const job = runTx(db, () => {
      const id = uid('job');
      const jobNumber = nextSequence(db, 'jobCard');
      const obj: JobCard = {
        id,
        branchId: b.branchId || 'br-main',
        jobNumber,
        karigarId: b.karigarId,
        karigarName: b.karigarName || 'Karigar',
        orderId: b.orderId || null,
        orderNumber: b.orderNumber || null,
        itemName: b.itemName,
        metal: b.metal || 'Gold',
        purity: b.purity || '22K',
        issuedWeight,
        returnedFinishedWeight: 0,
        scrapReturnedWeight: 0,
        wastageWeight: 0,
        recoverableBalance: issuedWeight,
        labourCharge: 0,
        status: 'Issued',
        qcStatus: 'Pending',
        dueDate: b.dueDate || new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
        notes: b.notes || '',
        createdAt: nowIso,
      };
      db.prepare('INSERT INTO job_cards (id, branch_id, job_number, karigar_id, karigar_name, status, data_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
        id,
        obj.branchId,
        jobNumber,
        obj.karigarId,
        obj.karigarName,
        obj.status,
        JSON.stringify(obj),
        nowIso
      );
      writeAudit(db, {
        branchId: obj.branchId,
        actor: req.user!.name,
        actorRole: req.user!.role,
        action: 'JOB_METAL_ISSUED',
        entityType: 'JobCard',
        entityId: id,
        afterValue: `${jobNumber}: ${issuedWeight}g ${obj.metal} ${obj.purity} to ${obj.karigarName}`,
        reason: 'Raw metal issued to artisan',
      });
      return obj;
    });
    res.status(201).json({ jobCard: job });
  });

  app.post('/api/v1/job-cards/:id/receive', authRequired, requirePerm(db, 'jobwork.manage'), (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    const row = db.prepare('SELECT data_json FROM job_cards WHERE id = ?').get(id) as { data_json: string } | undefined;
    if (!row) {
      res.status(404).json({ error: 'Job card not found' });
      return;
    }
    const job = JSON.parse(row.data_json) as JobCard;
    const karRow = db.prepare('SELECT wastage_tolerance_pct, labour_rate_per_gram FROM karigars WHERE id = ?').get(job.karigarId) as
      | { wastage_tolerance_pct: number; labour_rate_per_gram: number }
      | undefined;
    const finished = roundWeight(Number(req.body.returnedFinishedWeight) || 0);
    const scrap = roundWeight(Number(req.body.scrapReturnedWeight) || 0);
    const wastage = roundWeight(Number(req.body.wastageWeight) || 0);
    const rec = reconcileJobWork({
      issuedWeight: job.issuedWeight,
      returnedFinishedWeight: finished,
      scrapReturnedWeight: scrap,
      wastageWeight: wastage,
      wastageTolerancePct: karRow?.wastage_tolerance_pct ?? 3.0,
    });
    const labourCharge =
      req.body.labourCharge !== undefined
        ? roundMoney(Number(req.body.labourCharge))
        : roundMoney(finished * (karRow?.labour_rate_per_gram ?? 250));

    job.returnedFinishedWeight = finished;
    job.scrapReturnedWeight = scrap;
    job.wastageWeight = wastage;
    job.recoverableBalance = rec.recoverableBalance;
    job.labourCharge = labourCharge;
    job.qcStatus = req.body.qcStatus || 'Passed';
    job.status = Math.abs(rec.recoverableBalance) < 0.01 ? 'Settled' : 'Received';
    job.notes = req.body.notes ?? job.notes;

    db.prepare('UPDATE job_cards SET status = ?, data_json = ? WHERE id = ?').run(job.status, JSON.stringify(job), id);
    writeAudit(db, {
      branchId: job.branchId,
      actor: req.user!.name,
      actorRole: req.user!.role,
      action: 'JOB_WORK_RECEIVED',
      entityType: 'JobCard',
      entityId: id,
      afterValue: `Finished ${finished}g, Scrap ${scrap}g, Wastage ${wastage}g, Recoverable ${rec.recoverableBalance}g`,
      reason: 'Job work finished receipt & metal reconciliation',
    });
    res.json({ jobCard: job, reconciliation: rec });
  });

  // ---------------- REPAIRS ----------------
  app.post('/api/v1/repairs', authRequired, requirePerm(db, 'repairs.manage'), (req: AuthedRequest, res) => {
    const b = req.body;
    if (!b.customerId || !b.itemDescription) {
      res.status(400).json({ error: 'Customer and item description are required' });
      return;
    }
    const nowIso = new Date().toISOString();
    const repair = runTx(db, () => {
      const id = uid('rep');
      const tokenNumber = nextSequence(db, 'repair');
      const est = roundMoney(Number(b.estimatedCost) || 0);
      const adv = roundMoney(Number(b.advancePaid) || 0);
      const obj: RepairToken = {
        id,
        branchId: b.branchId || 'br-main',
        tokenNumber,
        customerId: b.customerId,
        customerName: b.customerName || 'Customer',
        customerMobile: b.customerMobile || '',
        itemDescription: b.itemDescription,
        accessories: b.accessories || '',
        conditionNotes: b.conditionNotes || '',
        photoUrl: b.photoUrl || '',
        repairOperations: b.repairOperations || '',
        assignedTechnician: b.assignedTechnician || 'Gopal Das',
        estimatedCost: est,
        finalCost: est,
        advancePaid: adv,
        balanceDue: roundMoney(Math.max(0, est - adv)),
        expectedDate: b.expectedDate || new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10),
        status: 'Intake',
        customerConsentSigned: Boolean(b.customerConsentSigned),
        handoverVerified: false,
        createdBy: req.user!.name,
        createdAt: nowIso,
      };
      db.prepare('INSERT INTO repair_tokens (id, branch_id, token_number, customer_id, customer_name, status, data_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
        id,
        obj.branchId,
        tokenNumber,
        obj.customerId,
        obj.customerName,
        obj.status,
        JSON.stringify(obj),
        nowIso
      );
      if (adv > 0) {
        db.prepare(
          'INSERT INTO cashbook_entries (id, branch_id, direction, mode, amount, category, reference_type, reference_id, reference_number, description, actor, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        ).run(uid('cb'), obj.branchId, 'Inflow', b.advanceMode || 'Cash', adv, 'Repair Advance', 'RepairToken', id, tokenNumber, `Repair advance ${tokenNumber}`, req.user!.name, nowIso);
      }
      return obj;
    });
    res.status(201).json({ repair });
  });

  app.patch('/api/v1/repairs/:id', authRequired, requirePerm(db, 'repairs.manage'), (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    const row = db.prepare('SELECT data_json FROM repair_tokens WHERE id = ?').get(id) as { data_json: string } | undefined;
    if (!row) {
      res.status(404).json({ error: 'Repair token not found' });
      return;
    }
    const rep = JSON.parse(row.data_json) as RepairToken;
    const collectAmount = roundMoney(Number(req.body.collectAmount) || 0);
    const nowIso = new Date().toISOString();

    runTx(db, () => {
      rep.status = req.body.status ?? rep.status;
      rep.finalCost = req.body.finalCost !== undefined ? roundMoney(Number(req.body.finalCost)) : rep.finalCost;
      if (collectAmount > 0) {
        rep.advancePaid = roundMoney(rep.advancePaid + collectAmount);
        db.prepare(
          'INSERT INTO cashbook_entries (id, branch_id, direction, mode, amount, category, reference_type, reference_id, reference_number, description, actor, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        ).run(uid('cb'), rep.branchId, 'Inflow', req.body.paymentMode || 'UPI', collectAmount, 'Repair Payment', 'RepairToken', id, rep.tokenNumber, `Repair collection ${rep.tokenNumber}`, req.user!.name, nowIso);
      }
      rep.balanceDue = roundMoney(Math.max(0, rep.finalCost - rep.advancePaid));
      rep.handoverVerified = req.body.handoverVerified ?? rep.handoverVerified;
      db.prepare('UPDATE repair_tokens SET status = ?, data_json = ? WHERE id = ?').run(rep.status, JSON.stringify(rep), id);
    });
    res.json({ repair: rep });
  });

  // ---------------- MARKETING / WHATSAPP ----------------
  app.post('/api/v1/marketing/send', authRequired, requirePerm(db, 'marketing.send'), (req: AuthedRequest, res) => {
    const { customerIds = [], templateName = 'Custom Message', messageBody, channel = 'WhatsApp', campaignId = null } = req.body;
    if (!Array.isArray(customerIds) || customerIds.length === 0 || !messageBody) {
      res.status(400).json({ error: 'Recipients and message body required' });
      return;
    }
    const nowIso = new Date().toISOString();
    const sentLogs: unknown[] = [];
    for (const cid of customerIds) {
      const cust = db.prepare('SELECT id, name, mobile, whatsapp_opt_in FROM customers WHERE id = ?').get(cid) as
        | { id: string; name: string; mobile: string; whatsapp_opt_in: number }
        | undefined;
      if (!cust) continue;
      const bodyFilled = String(messageBody).replace(/\{\{name\}\}/g, cust.name);
      const status = cust.whatsapp_opt_in ? 'Delivered' : 'Skipped (Opt-Out)';
      const logId = uid('msg');
      db.prepare(
        'INSERT INTO message_logs (id, customer_id, customer_name, mobile, channel, template_name, message_body, status, campaign_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(logId, cust.id, cust.name, cust.mobile, channel, templateName, bodyFilled, status, campaignId, nowIso);
      sentLogs.push({ id: logId, customerName: cust.name, status });
    }
    res.status(201).json({ results: sentLogs });
  });

  // ---------------- SETTINGS, USERS, ROLES, BACKUP ----------------
  app.put('/api/v1/settings', authRequired, requirePerm(db, 'settings.manage'), (req: AuthedRequest, res) => {
    const current = getSettings(db);
    const merged: ShopSettings = { ...current, ...req.body, shopId: 'shop-1' };
    saveSettings(db, merged);
    writeAudit(db, {
      branchId: req.user!.branchId,
      actor: req.user!.name,
      actorRole: req.user!.role,
      action: 'SETTINGS_UPDATED',
      entityType: 'ShopSettings',
      entityId: 'shop-1',
      reason: 'Shop configuration updated',
    });
    res.json({ settings: merged });
  });

  app.post('/api/v1/users', authRequired, requirePerm(db, 'users.manage'), (req: AuthedRequest, res) => {
    const { name, username, email = '', phone = '', role, branchId = 'br-main', password, mfaEnabled = false } = req.body;
    if (!name || !username || !role || !password) {
      res.status(400).json({ error: 'Name, username, role, and password are required' });
      return;
    }
    const id = uid('usr');
    db.prepare(
      'INSERT INTO staff_users (id, name, username, email, phone, role, branch_id, password_hash, active, mfa_enabled, last_login_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, NULL)'
    ).run(id, name.trim(), username.trim().toLowerCase(), email, phone, role, branchId, hashPassword(password), mfaEnabled ? 1 : 0);
    writeAudit(db, {
      branchId,
      actor: req.user!.name,
      actorRole: req.user!.role,
      action: 'USER_CREATED',
      entityType: 'StaffUser',
      entityId: id,
      afterValue: `${username} (${role})`,
      reason: 'Staff account provisioned',
    });
    res.status(201).json({ id });
  });

  app.patch('/api/v1/users/:id', authRequired, requirePerm(db, 'users.manage'), (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    const { role, active, mfaEnabled, newPassword } = req.body;
    const row = db.prepare('SELECT id, username, role, active FROM staff_users WHERE id = ?').get(id) as
      | { id: string; username: string; role: string; active: number }
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    if (role !== undefined) db.prepare('UPDATE staff_users SET role = ? WHERE id = ?').run(role, id);
    if (active !== undefined) db.prepare('UPDATE staff_users SET active = ? WHERE id = ?').run(active ? 1 : 0, id);
    if (mfaEnabled !== undefined) db.prepare('UPDATE staff_users SET mfa_enabled = ? WHERE id = ?').run(mfaEnabled ? 1 : 0, id);
    if (newPassword) db.prepare('UPDATE staff_users SET password_hash = ? WHERE id = ?').run(hashPassword(String(newPassword)), id);
    writeAudit(db, {
      branchId: req.user!.branchId,
      actor: req.user!.name,
      actorRole: req.user!.role,
      action: 'USER_UPDATED',
      entityType: 'StaffUser',
      entityId: id,
      beforeValue: `${row.username} (${row.role}, active=${row.active})`,
      afterValue: `role=${role ?? row.role}, active=${active ?? Boolean(row.active)}${newPassword ? ', password reset' : ''}`,
      reason: 'Staff permissions/status updated',
    });
    res.json({ ok: true });
  });

  app.put('/api/v1/roles/permissions', authRequired, requirePerm(db, 'users.manage'), (req: AuthedRequest, res) => {
    const { role, permissions } = req.body as { role: UserRole; permissions: PermissionKey[] };
    if (!role || !Array.isArray(permissions)) {
      res.status(400).json({ error: 'Role and permissions array required' });
      return;
    }
    db.prepare('INSERT OR REPLACE INTO role_permissions (role, permissions_json) VALUES (?, ?)').run(role, JSON.stringify(permissions));
    writeAudit(db, {
      branchId: req.user!.branchId,
      actor: req.user!.name,
      actorRole: req.user!.role,
      action: 'ROLE_MATRIX_UPDATED',
      entityType: 'RolePermissions',
      entityId: role,
      afterValue: `${permissions.length} permissions`,
      reason: 'RBAC permission matrix updated',
    });
    res.json({ ok: true });
  });

  app.get('/api/v1/backup/export', authRequired, requirePerm(db, 'backup.manage'), (req: AuthedRequest, res) => {
    const tables = [
      'branches',
      'settings',
      'role_permissions',
      'metal_rates',
      'making_rules',
      'categories',
      'customers',
      'products',
      'stock_movements',
      'invoices',
      'orders',
      'old_metal_vouchers',
      'advances',
      'credit_notes',
      'due_records',
      'ledger_entries',
      'cashbook_entries',
      'suppliers',
      'purchase_bills',
      'supplier_payments',
      'karigars',
      'job_cards',
      'repair_tokens',
      'message_templates',
      'message_logs',
      'audit_logs',
    ];
    const snapshot: Record<string, unknown[]> = {};
    for (const t of tables) {
      snapshot[t] = db.prepare(`SELECT * FROM ${t}`).all();
    }
    writeAudit(db, {
      branchId: req.user!.branchId,
      actor: req.user!.name,
      actorRole: req.user!.role,
      action: 'BACKUP_EXPORTED',
      entityType: 'Database',
      entityId: 'swarna_erp',
      reason: 'Full shop backup snapshot exported',
    });
    res.json({
      exportedAt: new Date().toISOString(),
      version: '1.0',
      tables: snapshot,
    });
  });

  app.post('/api/v1/backup/dry-run', authRequired, requirePerm(db, 'backup.manage'), (req: AuthedRequest, res) => {
    const backup = req.body;
    if (!backup || typeof backup !== 'object' || !backup.tables) {
      res.status(400).json({ error: 'Invalid backup archive format: missing tables object' });
      return;
    }
    const counts: Record<string, number> = {};
    for (const [k, v] of Object.entries(backup.tables as Record<string, unknown>)) {
      if (Array.isArray(v)) counts[k] = v.length;
    }
    res.json({ valid: true, exportedAt: backup.exportedAt || 'Unknown', counts });
  });

  // ---------------- VITE OR STATIC SERVING ----------------
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SwarnaERP server running on http://0.0.0.0:${PORT}`);
  });
}

function receivePurchaseStock(
  db: ReturnType<typeof getDb>,
  bill: PurchaseBill,
  actor: string,
  nowIso: string
) {
  for (const item of bill.items) {
    const prdId = uid('prd');
    const sku = `SW-P-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const barcode = `8901${Math.floor(1000000 + Math.random() * 8999999)}`;
    db.prepare(
      `INSERT INTO products (
        id, shop_id, branch_id, name, category, sku, barcode, huid, hsn, metal, purity,
        gross_weight, stone_weight, net_weight, stone_details, stone_charge,
        making_charge_type, making_charge_value, wastage_percent, hallmark_charge,
        quantity, low_stock_threshold, vault_location, status, cost_price, image_url, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      prdId,
      'shop-1',
      bill.branchId,
      item.productName,
      item.category || 'Ring',
      sku,
      barcode,
      '',
      '7113',
      item.metal,
      item.purity,
      item.grossWeight,
      item.stoneWeight,
      item.netWeight,
      '',
      item.stoneCharge || 0,
      'flat_per_gram',
      750,
      1.5,
      45,
      item.qty,
      1,
      'Safe Vault A',
      'In Stock',
      roundMoney(item.lineTotal / Math.max(1, item.qty)),
      '',
      nowIso
    );
    item.receivedProductId = prdId;
    db.prepare(
      'INSERT INTO stock_movements (id, branch_id, product_id, product_name, sku, movement_type, qty_delta, weight_delta, from_location, to_location, reference_type, reference_id, reason, actor, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(
      uid('mv'),
      bill.branchId,
      prdId,
      item.productName,
      sku,
      'Purchase Receipt',
      item.qty,
      roundWeight(item.netWeight * item.qty),
      bill.supplierName,
      'Safe Vault A',
      'PurchaseBill',
      bill.id,
      `Received via ${bill.billNumber}`,
      actor,
      nowIso
    );
  }
}

startServer().catch((err) => {
  console.error('Failed to start SwarnaERP server:', err);
  process.exit(1);
});
