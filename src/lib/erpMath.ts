import type {
  DueStatus,
  InvoiceLineCalculated,
  InvoiceLineInput,
  MetalType,
  PaymentSplit,
  PurityCode,
  PurityRule,
  TaxConfig,
  TaxMode,
} from './types';

export const DEFAULT_PURITY_RULES: PurityRule[] = [
  { metal: 'Gold', purity: '24K', factor: 0.999, label: '24K Fine Gold (999)' },
  { metal: 'Gold', purity: '22K', factor: 0.916, label: '22K Hallmarked (916)' },
  { metal: 'Gold', purity: '18K', factor: 0.750, label: '18K Studded (750)' },
  { metal: 'Gold', purity: '14K', factor: 0.585, label: '14K Lightweight (585)' },
  { metal: 'Silver', purity: '999', factor: 0.999, label: 'Silver Fine (999)' },
  { metal: 'Silver', purity: '925', factor: 0.925, label: 'Sterling Silver (925)' },
  { metal: 'Platinum', purity: '950', factor: 0.950, label: 'Platinum (950)' },
];

export function roundMoney(value: number, precision = 2): number {
  if (!Number.isFinite(value)) return 0;
  const factor = Math.pow(10, precision);
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

export function roundWeight(value: number, precision = 3): number {
  if (!Number.isFinite(value)) return 0;
  const factor = Math.pow(10, precision);
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

export function getPurityFactor(metal: MetalType, purity: PurityCode): number {
  const found = DEFAULT_PURITY_RULES.find((r) => r.metal === metal && r.purity === purity);
  if (found) return found.factor;
  if (purity === '24K' || purity === '999') return 0.999;
  if (purity === '22K') return 0.916;
  if (purity === '18K') return 0.75;
  if (purity === '14K') return 0.585;
  if (purity === '925') return 0.925;
  if (purity === '950') return 0.95;
  return 0.916;
}

export function convertRateByPurity(
  base24KRatePer10g: number,
  metal: MetalType,
  purity: PurityCode
): { ratePer10g: number; ratePerGram: number } {
  const factor = getPurityFactor(metal, purity);
  const ratePer10g = roundMoney(base24KRatePer10g * factor);
  const ratePerGram = roundMoney(ratePer10g / 10);
  return { ratePer10g, ratePerGram };
}

export function calculateLineItem(line: InvoiceLineInput): InvoiceLineCalculated {
  const gross = Math.max(0, roundWeight(line.grossWeight));
  const stone = Math.min(gross, Math.max(0, roundWeight(line.stoneWeight)));
  const netWeight = roundWeight(gross - stone);
  const qty = Math.max(1, Math.round(line.qty || 1));

  const metalValue = roundMoney(netWeight * Math.max(0, line.ratePerGram));
  const wastageWeight = roundWeight(netWeight * (Math.max(0, line.wastagePercent) / 100));
  const wastageValue = roundMoney(wastageWeight * Math.max(0, line.ratePerGram));

  let makingChargeAmount = 0;
  if (line.makingChargeType === 'flat_per_gram') {
    makingChargeAmount = roundMoney(netWeight * Math.max(0, line.makingChargeValue));
  } else if (line.makingChargeType === 'percentage') {
    makingChargeAmount = roundMoney(metalValue * (Math.max(0, line.makingChargeValue) / 100));
  } else {
    makingChargeAmount = roundMoney(Math.max(0, line.makingChargeValue) * qty);
  }

  const stoneCharge = roundMoney(Math.max(0, line.stoneCharge));
  const hallmarkCharge = roundMoney(Math.max(0, line.hallmarkCharge));
  const discountAmount = roundMoney(Math.max(0, line.discountAmount));

  const rawTaxable = metalValue + wastageValue + makingChargeAmount + stoneCharge + hallmarkCharge - discountAmount;
  const taxableValue = roundMoney(Math.max(0, rawTaxable));

  return {
    ...line,
    qty,
    grossWeight: gross,
    stoneWeight: stone,
    netWeight,
    metalValue,
    wastageWeight,
    wastageValue,
    makingChargeAmount,
    stoneCharge,
    hallmarkCharge,
    discountAmount,
    taxableValue,
  };
}

export interface InvoiceCalculationInput {
  lines: InvoiceLineInput[];
  billDiscount: number;
  otherCharges: number;
  oldMetalDirectDeduction: number;
  oldMetalVoucherDeduction: number;
  creditNoteDeduction: number;
  advanceDeduction: number;
  taxMode: TaxMode;
  taxConfig: TaxConfig;
  paymentSplits: PaymentSplit[];
}

export interface InvoiceCalculationResult {
  calculatedLines: InvoiceLineCalculated[];
  metalTotal: number;
  makingTotal: number;
  stoneTotal: number;
  hallmarkTotal: number;
  subtotal: number;
  taxableAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  gstTotal: number;
  preRoundTotal: number;
  roundOff: number;
  grandTotal: number;
  paidAmount: number;
  totalSettlements: number;
  balanceDue: number;
  overpaymentCredit: number;
}

export function calculateInvoiceTotals(input: InvoiceCalculationInput): InvoiceCalculationResult {
  const calculatedLines = input.lines.map(calculateLineItem);

  const metalTotal = roundMoney(calculatedLines.reduce((acc, l) => acc + l.metalValue + l.wastageValue, 0));
  const makingTotal = roundMoney(calculatedLines.reduce((acc, l) => acc + l.makingChargeAmount, 0));
  const stoneTotal = roundMoney(calculatedLines.reduce((acc, l) => acc + l.stoneCharge, 0));
  const hallmarkTotal = roundMoney(calculatedLines.reduce((acc, l) => acc + l.hallmarkCharge, 0));
  const lineTaxableSum = roundMoney(calculatedLines.reduce((acc, l) => acc + l.taxableValue, 0));

  const billDiscount = roundMoney(Math.max(0, input.billDiscount));
  const otherCharges = roundMoney(Math.max(0, input.otherCharges));
  const oldMetalTotal = roundMoney(
    Math.max(0, input.oldMetalDirectDeduction) + Math.max(0, input.oldMetalVoucherDeduction)
  );

  // Taxable amount after bill discount & old metal exchange (floor at 0)
  const taxableAmount = roundMoney(Math.max(0, lineTaxableSum + otherCharges - billDiscount - oldMetalTotal));

  let cgstAmount = 0;
  let sgstAmount = 0;
  let igstAmount = 0;

  if (input.taxMode === 'intra_cgst_sgst') {
    cgstAmount = roundMoney(taxableAmount * (input.taxConfig.cgstPercent / 100));
    sgstAmount = roundMoney(taxableAmount * (input.taxConfig.sgstPercent / 100));
  } else if (input.taxMode === 'inter_igst') {
    igstAmount = roundMoney(taxableAmount * (input.taxConfig.igstPercent / 100));
  }

  const gstTotal = roundMoney(cgstAmount + sgstAmount + igstAmount);
  const preRoundTotal = roundMoney(taxableAmount + gstTotal);
  const roundedGrand = Math.round(preRoundTotal);
  const roundOff = roundMoney(roundedGrand - preRoundTotal);
  const grandTotal = roundMoney(roundedGrand);

  const paidAmount = roundMoney(
    input.paymentSplits.reduce((acc, s) => acc + Math.max(0, s.amount || 0), 0)
  );
  const nonCashCredits = roundMoney(
    Math.max(0, input.creditNoteDeduction) + Math.max(0, input.advanceDeduction)
  );
  const totalSettlements = roundMoney(paidAmount + nonCashCredits);
  const balanceDue = roundMoney(Math.max(0, grandTotal - totalSettlements));
  const overpaymentCredit = roundMoney(Math.max(0, totalSettlements - grandTotal));

  return {
    calculatedLines,
    metalTotal,
    makingTotal,
    stoneTotal,
    hallmarkTotal,
    subtotal: lineTaxableSum,
    taxableAmount,
    cgstAmount,
    sgstAmount,
    igstAmount,
    gstTotal,
    preRoundTotal,
    roundOff,
    grandTotal,
    paidAmount,
    totalSettlements,
    balanceDue,
    overpaymentCredit,
  };
}

export function calculateOldMetalValuation(params: {
  grossWeight: number;
  stoneDeductionWeight: number;
  meltingDeductionPct: number;
  ratePerGram: number;
}): {
  netBeforeMelting: number;
  meltingDeductionWeight: number;
  netPayableWeight: number;
  amount: number;
} {
  const gross = Math.max(0, roundWeight(params.grossWeight));
  const stone = Math.min(gross, Math.max(0, roundWeight(params.stoneDeductionWeight)));
  const netBeforeMelting = roundWeight(gross - stone);
  const meltingPct = Math.min(100, Math.max(0, params.meltingDeductionPct));
  const meltingDeductionWeight = roundWeight(netBeforeMelting * (meltingPct / 100));
  const netPayableWeight = roundWeight(Math.max(0, netBeforeMelting - meltingDeductionWeight));
  const amount = roundMoney(netPayableWeight * Math.max(0, params.ratePerGram));

  return {
    netBeforeMelting,
    meltingDeductionWeight,
    netPayableWeight,
    amount,
  };
}

export function reconcileJobWork(params: {
  issuedWeight: number;
  returnedFinishedWeight: number;
  scrapReturnedWeight: number;
  wastageWeight: number;
  wastageTolerancePct: number;
}): {
  recoverableBalance: number;
  actualWastagePct: number;
  allowedWastageWeight: number;
  withinTolerance: boolean;
} {
  const issued = Math.max(0, roundWeight(params.issuedWeight));
  const finished = Math.max(0, roundWeight(params.returnedFinishedWeight));
  const scrap = Math.max(0, roundWeight(params.scrapReturnedWeight));
  const wastage = Math.max(0, roundWeight(params.wastageWeight));

  // Issued = Returned Finished + Scrap Returned + Wastage + Recoverable Balance
  const recoverableBalance = roundWeight(issued - (finished + scrap + wastage));
  const allowedWastageWeight = roundWeight(issued * (Math.max(0, params.wastageTolerancePct) / 100));
  const actualWastagePct = issued > 0 ? roundMoney((wastage / issued) * 100) : 0;
  const withinTolerance = wastage <= allowedWastageWeight + 0.0005;

  return {
    recoverableBalance,
    actualWastagePct,
    allowedWastageWeight,
    withinTolerance,
  };
}

export function calculateAgeingBucket(dueDateIso: string, remainingAmount: number, nowDate = new Date()): {
  daysOverdue: number;
  bucket: 'Current' | '0-15d' | '16-30d' | '31-60d' | '60+d';
  derivedStatus: DueStatus;
} {
  if (remainingAmount <= 0) {
    return { daysOverdue: 0, bucket: 'Current', derivedStatus: 'Cleared' };
  }
  const due = new Date(dueDateIso);
  const diffMs = nowDate.getTime() - due.getTime();
  const daysOverdue = Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));

  if (daysOverdue === 0) {
    return { daysOverdue: 0, bucket: 'Current', derivedStatus: 'Pending' };
  }
  let bucket: '0-15d' | '16-30d' | '31-60d' | '60+d' = '0-15d';
  if (daysOverdue > 60) bucket = '60+d';
  else if (daysOverdue > 30) bucket = '31-60d';
  else if (daysOverdue > 15) bucket = '16-30d';

  return { daysOverdue, bucket, derivedStatus: 'Overdue' };
}

export function formatINR(amount: number): string {
  const num = Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num);
}

export function formatWeight(grams: number, decimals = 3): string {
  const num = Number.isFinite(grams) ? grams : 0;
  return `${num.toFixed(decimals)} g`;
}
