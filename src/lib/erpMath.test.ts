import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateAgeingBucket,
  calculateInvoiceTotals,
  calculateLineItem,
  calculateOldMetalValuation,
  convertRateByPurity,
  formatINR,
  formatWeight,
  reconcileJobWork,
} from './erpMath';
import type { TaxConfig } from './types';

const sampleTaxConfig: TaxConfig = {
  id: 'tax-in-2026',
  name: 'India Jewellery GST (3%)',
  effectiveFrom: '2026-01-01',
  cgstPercent: 1.5,
  sgstPercent: 1.5,
  igstPercent: 3.0,
  makingGstPercent: 5.0,
  defaultHsnJewellery: '7113',
  defaultHsnService: '9988',
};

test('convertRateByPurity converts 24K rate accurately for 22K and 18K', () => {
  const res22 = convertRateByPurity(80000, 'Gold', '22K');
  assert.equal(res22.ratePer10g, 73280);
  assert.equal(res22.ratePerGram, 7328);

  const res18 = convertRateByPurity(80000, 'Gold', '18K');
  assert.equal(res18.ratePer10g, 60000);
  assert.equal(res18.ratePerGram, 6000);
});

test('calculateLineItem handles gross/stone/net weight and flat_per_gram making', () => {
  const line = calculateLineItem({
    id: 'l1',
    description: '22K Bridal Necklace',
    huid: 'HUID1234',
    hsn: '7113',
    metal: 'Gold',
    purity: '22K',
    qty: 1,
    grossWeight: 25.5,
    stoneWeight: 1.5,
    ratePerGram: 7300,
    makingChargeType: 'flat_per_gram',
    makingChargeValue: 650,
    wastagePercent: 2,
    stoneCharge: 4000,
    hallmarkCharge: 53.1,
    discountAmount: 500,
  });

  assert.equal(line.netWeight, 24);
  assert.equal(line.metalValue, 175200);
  assert.equal(line.wastageWeight, 0.48);
  assert.equal(line.wastageValue, 3504);
  assert.equal(line.makingChargeAmount, 15600);
  // 175200 + 3504 + 15600 + 4000 + 53.1 - 500 = 197857.1
  assert.equal(line.taxableValue, 197857.1);
});

test('calculateInvoiceTotals computes intra-state CGST+SGST, old-metal deduction, round-off, and split payment balance', () => {
  const result = calculateInvoiceTotals({
    lines: [
      {
        id: 'l1',
        description: '22K Bangle Pair',
        huid: 'AB1234',
        hsn: '7113',
        metal: 'Gold',
        purity: '22K',
        qty: 1,
        grossWeight: 20,
        stoneWeight: 0,
        ratePerGram: 7000,
        makingChargeType: 'percentage',
        makingChargeValue: 10,
        wastagePercent: 0,
        stoneCharge: 0,
        hallmarkCharge: 100,
        discountAmount: 0,
      },
    ],
    billDiscount: 100,
    otherCharges: 0,
    oldMetalDirectDeduction: 20000,
    oldMetalVoucherDeduction: 0,
    creditNoteDeduction: 5000,
    advanceDeduction: 10000,
    taxMode: 'intra_cgst_sgst',
    taxConfig: sampleTaxConfig,
    paymentSplits: [
      { mode: 'Cash', amount: 50000 },
      { mode: 'UPI', amount: 40000 },
    ],
  });

  // Metal = 140000, Making = 14000, Hallmark = 100 => Line taxable = 154100
  // Less billDiscount (100) and oldMetal (20000) => taxable = 134000
  assert.equal(result.taxableAmount, 134000);
  assert.equal(result.cgstAmount, 2010);
  assert.equal(result.sgstAmount, 2010);
  assert.equal(result.igstAmount, 0);
  assert.equal(result.grandTotal, 138020);
  assert.equal(result.paidAmount, 90000);
  // Total settlement = 90000 + 5000 (CN) + 10000 (Adv) = 105000 -> Due = 33020
  assert.equal(result.balanceDue, 33020);
});

test('calculateInvoiceTotals computes inter-state IGST and exempt mode properly', () => {
  const baseInput = {
    lines: [
      {
        id: 'l1',
        description: 'Gold Coin 10g',
        huid: 'CN999',
        hsn: '7114',
        metal: 'Gold' as const,
        purity: '24K' as const,
        qty: 1,
        grossWeight: 10,
        stoneWeight: 0,
        ratePerGram: 8000,
        makingChargeType: 'fixed' as const,
        makingChargeValue: 500,
        wastagePercent: 0,
        stoneCharge: 0,
        hallmarkCharge: 0,
        discountAmount: 0,
      },
    ],
    billDiscount: 0,
    otherCharges: 0,
    oldMetalDirectDeduction: 0,
    oldMetalVoucherDeduction: 0,
    creditNoteDeduction: 0,
    advanceDeduction: 0,
    taxConfig: sampleTaxConfig,
    paymentSplits: [],
  };

  const igstRes = calculateInvoiceTotals({ ...baseInput, taxMode: 'inter_igst' });
  assert.equal(igstRes.cgstAmount, 0);
  assert.equal(igstRes.sgstAmount, 0);
  assert.equal(igstRes.igstAmount, 2415); // 3% of 80500
  assert.equal(igstRes.grandTotal, 82915);

  const exemptRes = calculateInvoiceTotals({ ...baseInput, taxMode: 'exempt' });
  assert.equal(exemptRes.gstTotal, 0);
  assert.equal(exemptRes.grandTotal, 80500);
});

test('calculateOldMetalValuation handles stone & melting deductions accurately', () => {
  const val = calculateOldMetalValuation({
    grossWeight: 12.5,
    stoneDeductionWeight: 0.5,
    meltingDeductionPct: 2,
    ratePerGram: 7000,
  });

  assert.equal(val.netBeforeMelting, 12);
  assert.equal(val.meltingDeductionWeight, 0.24);
  assert.equal(val.netPayableWeight, 11.76);
  assert.equal(val.amount, 82320);
});

test('reconcileJobWork verifies issued = finished + scrap + wastage + recoverable', () => {
  const rec = reconcileJobWork({
    issuedWeight: 50,
    returnedFinishedWeight: 44.5,
    scrapReturnedWeight: 3.0,
    wastageWeight: 1.5,
    wastageTolerancePct: 3.5, // max 1.75g
  });

  assert.equal(rec.recoverableBalance, 1);
  assert.equal(rec.allowedWastageWeight, 1.75);
  assert.equal(rec.withinTolerance, true);

  const over = reconcileJobWork({
    issuedWeight: 50,
    returnedFinishedWeight: 45,
    scrapReturnedWeight: 2,
    wastageWeight: 3,
    wastageTolerancePct: 3.5,
  });
  assert.equal(over.withinTolerance, false);
});

test('calculateAgeingBucket and formatting helpers produce accurate Indian formats', () => {
  const now = new Date('2026-12-07T00:00:00Z');
  const d20 = calculateAgeingBucket('2026-11-17T00:00:00Z', 15000, now);
  assert.equal(d20.daysOverdue, 20);
  assert.equal(d20.bucket, '16-30d');
  assert.equal(d20.derivedStatus, 'Overdue');

  const cleared = calculateAgeingBucket('2026-11-01T00:00:00Z', 0, now);
  assert.equal(cleared.derivedStatus, 'Cleared');

  assert.equal(formatWeight(12.5), '12.500 g');
  assert.match(formatINR(125000), /1,25,000\.00/);
});
