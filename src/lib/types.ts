export type UserRole =
  | 'Owner'
  | 'Manager'
  | 'Cashier'
  | 'InventoryExecutive'
  | 'KarigarCoordinator'
  | 'Accountant'
  | 'RepairDesk';

export type MetalType = 'Gold' | 'Silver' | 'Platinum';

export type PurityCode = '24K' | '22K' | '18K' | '14K' | '999' | '925' | '950';

export type MakingChargeType = 'flat_per_gram' | 'percentage' | 'fixed';

export type TaxMode = 'intra_cgst_sgst' | 'inter_igst' | 'exempt';

export type DocumentType = 'Tax Invoice' | 'Estimate';

export type InvoiceStatus = 'Draft' | 'Finalized' | 'Partially Paid' | 'Paid' | 'Cancelled';

export type PaymentMode = 'Cash' | 'UPI' | 'Card' | 'Bank Transfer' | 'Cheque';

export type OrderStatus = 'Pending' | 'In Production' | 'Ready' | 'Delivered' | 'Cancelled';

export type OrderItemStatus =
  | 'Created'
  | 'Processing'
  | 'Karigar Assigned'
  | 'In Progress'
  | 'Hallmarking'
  | 'Ready'
  | 'Complete'
  | 'Cancelled';

export type VoucherStatus = 'Not Adjusted' | 'Adjusted' | 'Reversed';

export type RepairStatus = 'Intake' | 'In Progress' | 'Ready' | 'Delivered' | 'Cancelled';

export type DueStatus = 'Pending' | 'Part-paid' | 'Overdue' | 'Cleared';

export type PrintLayout = 'A4' | 'A5' | 'Thermal80mm';
export type PdfTemplate = 'Classic' | 'Standard';

export interface ShopBranch {
  id: string;
  shopId: string;
  name: string;
  code: string;
  address: string;
  phone: string;
  gstin: string;
  isDefault: boolean;
}

export interface MetalRateEntry {
  id: string;
  shopId: string;
  branchId: string;
  metal: MetalType;
  purity: PurityCode;
  ratePer10g: number;
  ratePerGram: number;
  source: string;
  approvalStatus: 'Approved' | 'Pending';
  approvedBy: string;
  effectiveAt: string;
  createdBy: string;
}

export interface PurityRule {
  metal: MetalType;
  purity: PurityCode;
  factor: number; // e.g., 22K -> 0.916
  label: string;
}

export interface MakingChargeRule {
  id: string;
  metal: MetalType;
  category: string;
  chargeType: MakingChargeType;
  value: number;
  wastagePercent: number;
}

export interface TaxConfig {
  id: string;
  name: string;
  effectiveFrom: string;
  cgstPercent: number;
  sgstPercent: number;
  igstPercent: number;
  makingGstPercent: number;
  defaultHsnJewellery: string;
  defaultHsnService: string;
}

export interface ShopSettings {
  shopId: string;
  shopName: string;
  ownerName: string;
  address: string;
  phone: string;
  email: string;
  gstin: string;
  pan: string;
  stateCode: string;
  language: 'English' | 'Hindi' | 'Gujarati' | 'Marathi';
  theme: 'light' | 'dark';
  dateFormat: 'DD/MM/YYYY' | 'YYYY-MM-DD';
  decimalPrecision: number;
  defaultTaxMode: TaxMode;
  hallmarkChargeDefault: number;
  oldMetalMeltingDeductionPct: number;
  requireFullPaymentBeforeDelivery: boolean;
  allowNegativeStock: boolean;
  creditNoteValidityDays: number;
  pdfTemplate: PdfTemplate;
  printLayout: PrintLayout;
  invoiceFooterTerms: string;
  watermarkText: string;
  whatsappProvider: string;
  whatsappEnabled: boolean;
  numbering: Record<string, { prefix: string; nextNumber: number }>;
  taxConfig: TaxConfig;
}

export interface StaffUser {
  id: string;
  name: string;
  username: string;
  email: string;
  phone: string;
  role: UserRole;
  branchId: string;
  active: boolean;
  mfaEnabled: boolean;
  lastLoginAt: string | null;
}

export interface Customer {
  id: string;
  shopId: string;
  branchId: string;
  name: string;
  mobile: string;
  email: string;
  address: string;
  gstin: string;
  pan: string;
  tags: string[];
  birthday: string;
  anniversary: string;
  whatsappOptIn: boolean;
  notes: string;
  createdAt: string;
}

export interface Product {
  id: string;
  shopId: string;
  branchId: string;
  name: string;
  category: string;
  sku: string;
  barcode: string;
  huid: string;
  hsn: string;
  metal: MetalType;
  purity: PurityCode;
  grossWeight: number;
  stoneWeight: number;
  netWeight: number;
  stoneDetails: string;
  stoneCharge: number;
  makingChargeType: MakingChargeType;
  makingChargeValue: number;
  wastagePercent: number;
  hallmarkCharge: number;
  quantity: number;
  lowStockThreshold: number;
  vaultLocation: string;
  status: 'In Stock' | 'Reserved' | 'Sold' | 'Transferred';
  costPrice: number;
  imageUrl: string;
  createdAt: string;
}

export interface StockMovement {
  id: string;
  branchId: string;
  productId: string;
  productName: string;
  sku: string;
  movementType: 'Opening' | 'Purchase Receipt' | 'Sale' | 'Sale Reversal' | 'Transfer' | 'Adjustment' | 'Stock Count';
  qtyDelta: number;
  weightDelta: number;
  fromLocation: string;
  toLocation: string;
  referenceType: string;
  referenceId: string;
  reason: string;
  actor: string;
  createdAt: string;
}

export interface InvoiceLineInput {
  id: string;
  productId?: string | null;
  description: string;
  huid: string;
  hsn: string;
  metal: MetalType;
  purity: PurityCode;
  qty: number;
  grossWeight: number;
  stoneWeight: number;
  ratePerGram: number;
  makingChargeType: MakingChargeType;
  makingChargeValue: number;
  wastagePercent: number;
  stoneCharge: number;
  hallmarkCharge: number;
  discountAmount: number;
}

export interface InvoiceLineCalculated extends InvoiceLineInput {
  netWeight: number;
  metalValue: number;
  wastageWeight: number;
  wastageValue: number;
  makingChargeAmount: number;
  taxableValue: number;
}

export interface PaymentSplit {
  mode: PaymentMode;
  amount: number;
  reference?: string;
}

export interface Invoice {
  id: string;
  shopId: string;
  branchId: string;
  invoiceNumber: string;
  documentType: DocumentType;
  status: InvoiceStatus;
  customerId: string | null;
  customerName: string;
  customerMobile: string;
  taxMode: TaxMode;
  lines: InvoiceLineCalculated[];
  metalTotal: number;
  makingTotal: number;
  stoneTotal: number;
  hallmarkTotal: number;
  otherCharges: number;
  billDiscount: number;
  oldMetalDirectDeduction: number;
  oldMetalVoucherId: string | null;
  oldMetalVoucherNumber: string | null;
  oldMetalVoucherDeduction: number;
  creditNoteId: string | null;
  creditNoteDeduction: number;
  advanceDeduction: number;
  taxableAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  gstTotal: number;
  roundOff: number;
  grandTotal: number;
  paidAmount: number;
  balanceDue: number;
  paymentSplits: PaymentSplit[];
  priceLockTimestamp: string;
  quotationExpiry: string | null;
  notes: string;
  cancelReason: string | null;
  cancelledBy: string | null;
  cancelledAt: string | null;
  createdBy: string;
  createdAt: string;
}

export interface CustomOrderItem {
  id: string;
  productName: string;
  category: string;
  size: string;
  metal: MetalType;
  purity: PurityCode;
  expectedWeight: number;
  ratePerGram: number;
  makingRate: number;
  expectedMetalValue: number;
  expectedMakingCharge: number;
  expectedTotal: number;
  karigarId: string | null;
  karigarName: string;
  status: OrderItemStatus;
  remarks: string;
}

export interface CustomOrder {
  id: string;
  branchId: string;
  orderNumber: string;
  customerId: string;
  customerName: string;
  customerMobile: string;
  priority: 'Normal' | 'Urgent' | 'VIP';
  status: OrderStatus;
  promisedDate: string;
  designNotes: string;
  designImageUrl: string;
  items: CustomOrderItem[];
  estimatedTotal: number;
  advancePaid: number;
  creditApplied: number;
  paymentStatus: 'Pending' | 'Partially Paid' | 'Paid' | 'Overpaid';
  linkedInvoiceId: string | null;
  handoverNotes: string;
  createdBy: string;
  createdAt: string;
}

export interface OldMetalVoucher {
  id: string;
  branchId: string;
  voucherNumber: string;
  customerId: string;
  customerName: string;
  customerMobile: string;
  date: string;
  metal: MetalType;
  purity: PurityCode;
  description: string;
  articleCount: number;
  grossWeight: number;
  stoneDeductionWeight: number;
  meltingDeductionPct: number;
  netPayableWeight: number;
  ratePerGram: number;
  rateMode: 'Saved' | 'Current';
  amount: number;
  settlementMode: 'Reusable Voucher' | 'Customer Credit' | 'Direct Payout';
  status: VoucherStatus;
  adjustedInvoiceId: string | null;
  adjustedInvoiceNumber: string | null;
  consentCaptured: boolean;
  idProofRef: string;
  notes: string;
  createdBy: string;
  createdAt: string;
}

export interface AdvanceReceipt {
  id: string;
  branchId: string;
  receiptNumber: string;
  customerId: string;
  customerName: string;
  orderId: string | null;
  orderNumber: string | null;
  amount: number;
  splits: PaymentSplit[];
  status: 'Active' | 'Utilized' | 'Refunded' | 'Cancelled';
  refundReason: string | null;
  refundedBy: string | null;
  refundedAt: string | null;
  notes: string;
  createdBy: string;
  createdAt: string;
}

export interface CreditNote {
  id: string;
  branchId: string;
  creditNoteNumber: string;
  customerId: string;
  customerName: string;
  sourceInvoiceId: string | null;
  sourceInvoiceNumber: string | null;
  reason: string;
  originalAmount: number;
  utilizedAmount: number;
  remainingAmount: number;
  expiryDate: string;
  status: 'Active' | 'Partially Used' | 'Exhausted' | 'Expired';
  createdBy: string;
  createdAt: string;
}

export interface DueRecord {
  id: string;
  branchId: string;
  customerId: string;
  customerName: string;
  customerMobile: string;
  invoiceId: string | null;
  invoiceNumber: string | null;
  dueAmount: number;
  paidAmount: number;
  remainingAmount: number;
  dueDate: string;
  status: DueStatus;
  collector: string;
  notes: string;
  lastPaymentAt: string | null;
  createdAt: string;
}

export interface LedgerEntry {
  id: string;
  branchId: string;
  customerId: string;
  customerName: string;
  entryType: 'Debit' | 'Credit';
  amount: number;
  referenceType: string;
  referenceId: string;
  referenceNumber: string;
  description: string;
  actor: string;
  createdAt: string;
}

export interface CashbookEntry {
  id: string;
  branchId: string;
  direction: 'Inflow' | 'Outflow';
  mode: PaymentMode;
  amount: number;
  category: string;
  referenceType: string;
  referenceId: string;
  referenceNumber: string;
  description: string;
  actor: string;
  createdAt: string;
}

export interface Supplier {
  id: string;
  name: string;
  firmName: string;
  mobile: string;
  email: string;
  gstin: string;
  pan: string;
  address: string;
  payableBalance: number;
  createdAt: string;
}

export interface PurchaseItem {
  id: string;
  productName: string;
  category: string;
  metal: MetalType;
  purity: PurityCode;
  grossWeight: number;
  stoneWeight: number;
  netWeight: number;
  qty: number;
  ratePerGram: number;
  makingOrLabour: number;
  stoneCharge: number;
  gstAmount: number;
  lineTotal: number;
  receivedProductId?: string | null;
}

export interface PurchaseBill {
  id: string;
  branchId: string;
  billNumber: string;
  supplierId: string;
  supplierName: string;
  supplierInvoiceNo: string;
  billDate: string;
  items: PurchaseItem[];
  subtotal: number;
  gstTotal: number;
  grandTotal: number;
  paidAmount: number;
  status: 'Draft' | 'Received' | 'Returned';
  createdBy: string;
  createdAt: string;
}

export interface Karigar {
  id: string;
  name: string;
  phone: string;
  specialization: string;
  wastageTolerancePct: number;
  labourRatePerGram: number;
  active: boolean;
}

export interface JobCard {
  id: string;
  branchId: string;
  jobNumber: string;
  karigarId: string;
  karigarName: string;
  orderId: string | null;
  orderNumber: string | null;
  itemName: string;
  metal: MetalType;
  purity: PurityCode;
  issuedWeight: number;
  returnedFinishedWeight: number;
  scrapReturnedWeight: number;
  wastageWeight: number;
  recoverableBalance: number;
  labourCharge: number;
  status: 'Issued' | 'In Progress' | 'Received' | 'Settled';
  qcStatus: 'Pending' | 'Passed' | 'Rework';
  dueDate: string;
  notes: string;
  createdAt: string;
}

export interface RepairToken {
  id: string;
  branchId: string;
  tokenNumber: string;
  customerId: string;
  customerName: string;
  customerMobile: string;
  itemDescription: string;
  accessories: string;
  conditionNotes: string;
  photoUrl: string;
  repairOperations: string;
  assignedTechnician: string;
  estimatedCost: number;
  finalCost: number;
  advancePaid: number;
  balanceDue: number;
  expectedDate: string;
  status: RepairStatus;
  customerConsentSigned: boolean;
  handoverVerified: boolean;
  createdBy: string;
  createdAt: string;
}

export interface MessageTemplate {
  id: string;
  name: string;
  category: 'Rate Alert' | 'Order Ready' | 'Due Reminder' | 'Repair Ready' | 'Festive Offer';
  body: string;
  approvalStatus: 'Approved' | 'Pending';
}

export interface MessageLog {
  id: string;
  customerId: string;
  customerName: string;
  mobile: string;
  channel: 'WhatsApp' | 'SMS';
  templateName: string;
  messageBody: string;
  status: 'Sent' | 'Delivered' | 'Read' | 'Failed' | 'Skipped (Opt-Out)';
  campaignId: string | null;
  createdAt: string;
}

export interface AuditLog {
  id: string;
  branchId: string;
  actor: string;
  actorRole: UserRole;
  action: string;
  entityType: string;
  entityId: string;
  beforeValue: string | null;
  afterValue: string | null;
  reason: string;
  sourceDevice: string;
  createdAt: string;
}

export interface OfflineSyncItem {
  idempotencyKey: string;
  clientGeneratedId: string;
  endpoint: string;
  method: string;
  payload: unknown;
  version: number;
  status: 'Queued' | 'Synced' | 'Conflict' | 'Failed';
  errorMessage?: string;
  createdAt: string;
}
