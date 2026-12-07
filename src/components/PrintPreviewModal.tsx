import React, { useState } from 'react';
import { Printer, QrCode, X } from 'lucide-react';
import { formatINR, formatWeight } from '../lib/erpMath';
import type { Invoice, OldMetalVoucher, PdfTemplate, PrintLayout, RepairToken, ShopSettings } from '../lib/types';

export const PrintPreviewModal: React.FC<{
  open: boolean;
  onClose: () => void;
  settings: ShopSettings;
  invoice?: Invoice | null;
  voucher?: OldMetalVoucher | null;
  repair?: RepairToken | null;
}> = ({ open, onClose, settings, invoice, voucher, repair }) => {
  const [template, setTemplate] = useState<PdfTemplate>(settings.pdfTemplate || 'Classic');
  const [layout, setLayout] = useState<PrintLayout>(settings.printLayout || 'A4');
  const [duplicateWatermark, setDuplicateWatermark] = useState(false);

  if (!open) return null;

  const widthClass =
    layout === 'Thermal80mm' ? 'max-w-[340px]' : layout === 'A5' ? 'max-w-[560px]' : 'max-w-[820px]';

  return (
    <div className="fixed inset-0 z-50 bg-stone-950/60 backdrop-blur-xs overflow-y-auto p-3 sm:p-6 flex justify-center items-start">
      <div className={`w-full ${widthClass} bg-white text-stone-900 rounded-xl shadow-2xl border border-stone-200 print-sheet`}>
        {/* Controls Bar (hidden on print) */}
        <div className="no-print flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-stone-200 bg-stone-50 rounded-t-xl">
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Template style"
              value={template}
              onChange={(e) => setTemplate(e.target.value as PdfTemplate)}
              className="text-xs px-2.5 py-1.5 rounded-lg border border-stone-300 bg-white"
            >
              <option value="Classic">Classic Jewellery Template</option>
              <option value="Standard">Standard GST Template</option>
            </select>
            <select
              aria-label="Paper size"
              value={layout}
              onChange={(e) => setLayout(e.target.value as PrintLayout)}
              className="text-xs px-2.5 py-1.5 rounded-lg border border-stone-300 bg-white"
            >
              <option value="A4">A4 Sheet</option>
              <option value="A5">A5 Half Sheet</option>
              <option value="Thermal80mm">80mm Thermal POS</option>
            </select>
            <label className="inline-flex items-center gap-1.5 text-xs text-stone-700 cursor-pointer">
              <input
                type="checkbox"
                checked={duplicateWatermark}
                onChange={(e) => setDuplicateWatermark(e.target.checked)}
              />
              <span>Duplicate Copy</span>
            </label>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-700 text-white hover:bg-amber-800 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print / Save PDF</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close print preview"
              className="p-1.5 rounded-lg hover:bg-stone-200 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Printable Document Content */}
        <div className={`p-6 ${layout === 'Thermal80mm' ? 'text-[11px] p-4' : 'text-xs'} space-y-4`}>
          {duplicateWatermark && (
            <div className="text-center font-mono text-[11px] font-bold tracking-widest text-stone-500 border border-stone-300 py-1">
              DUPLICATE / CUSTOMER COPY
            </div>
          )}

          {/* Header */}
          <div className={`flex ${layout === 'Thermal80mm' ? 'flex-col text-center' : 'justify-between items-start'} pb-3 border-b-2 ${template === 'Classic' ? 'border-amber-700' : 'border-stone-800'}`}>
            <div>
              <h2 className="font-display font-bold text-lg text-stone-900">{settings.shopName}</h2>
              <p className="text-stone-600">{settings.address}</p>
              <p className="text-stone-600 font-mono">
                Ph: {settings.phone} · GSTIN: {settings.gstin} · PAN: {settings.pan}
              </p>
            </div>
            <div className={layout === 'Thermal80mm' ? 'mt-2' : 'text-right'}>
              <div className="font-bold text-sm uppercase tracking-wide text-amber-800">
                {invoice ? invoice.documentType : voucher ? 'Old Metal Purchase Voucher' : 'Repair Intake Token'}
              </div>
              <div className="font-mono font-semibold text-stone-900 mt-0.5">
                {invoice?.invoiceNumber || voucher?.voucherNumber || repair?.tokenNumber}
              </div>
              <div className="text-stone-500 font-mono">
                {new Date(invoice?.createdAt || voucher?.createdAt || repair?.createdAt || '').toLocaleString('en-IN')}
              </div>
            </div>
          </div>

          {/* Invoice Content */}
          {invoice && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-stone-50 p-3 rounded border border-stone-200">
                <div>
                  <div className="text-stone-500 text-[11px]">Billed To</div>
                  <div className="font-semibold text-stone-900">{invoice.customerName}</div>
                  <div className="font-mono text-stone-600">{invoice.customerMobile || 'Walk-in'}</div>
                </div>
                <div className="sm:text-right">
                  <div className="text-stone-500 text-[11px]">Tax & Status</div>
                  <div className="font-semibold">{invoice.status}</div>
                  <div className="text-stone-600">
                    {invoice.taxMode === 'intra_cgst_sgst' ? 'Intra-State (CGST + SGST)' : invoice.taxMode === 'inter_igst' ? 'Inter-State (IGST)' : 'Exempt'}
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full border-collapse">
                  <thead>
                    <tr className="border-b border-stone-300 text-left text-[11px] text-stone-600">
                      <th className="py-1.5">Item / HUID</th>
                      <th className="py-1.5 text-right">Net Wt</th>
                      <th className="py-1.5 text-right">Rate/g</th>
                      <th className="py-1.5 text-right">Making</th>
                      <th className="py-1.5 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {invoice.lines.map((l) => (
                      <tr key={l.id} className="border-b border-stone-200">
                        <td className="py-2 pr-2">
                          <div className="font-medium text-stone-900">{l.description}</div>
                          <div className="text-[10px] font-mono text-stone-500">
                            {l.metal} {l.purity} · HSN {l.hsn} {l.huid ? `· HUID ${l.huid}` : ''} · Gross {formatWeight(l.grossWeight)}
                          </div>
                        </td>
                        <td className="py-2 text-right font-mono tabular-nums">{formatWeight(l.netWeight)}</td>
                        <td className="py-2 text-right font-mono tabular-nums">{formatINR(l.ratePerGram)}</td>
                        <td className="py-2 text-right font-mono tabular-nums">{formatINR(l.makingChargeAmount)}</td>
                        <td className="py-2 text-right font-mono tabular-nums font-medium">{formatINR(l.taxableValue)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-col sm:flex-row justify-between gap-4 pt-2">
                <div className="space-y-1 text-[11px] text-stone-600 max-w-sm">
                  <div className="font-semibold text-stone-800">Payments & Adjustments</div>
                  {invoice.paymentSplits.map((p, i) => (
                    <div key={i} className="font-mono">
                      {p.mode}: {formatINR(p.amount)} {p.reference ? `(${p.reference})` : ''}
                    </div>
                  ))}
                  {invoice.oldMetalVoucherNumber && (
                    <div className="font-mono">Voucher {invoice.oldMetalVoucherNumber}: -{formatINR(invoice.oldMetalVoucherDeduction)}</div>
                  )}
                  {invoice.advanceDeduction > 0 && (
                    <div className="font-mono">Advance Applied: -{formatINR(invoice.advanceDeduction)}</div>
                  )}
                  {invoice.creditNoteDeduction > 0 && (
                    <div className="font-mono">Credit Note Applied: -{formatINR(invoice.creditNoteDeduction)}</div>
                  )}
                </div>

                <div className="w-full sm:w-64 space-y-1 font-mono tabular-nums">
                  <div className="flex justify-between"><span>Taxable Value</span><span>{formatINR(invoice.taxableAmount)}</span></div>
                  {invoice.cgstAmount > 0 && <div className="flex justify-between"><span>CGST ({settings.taxConfig.cgstPercent}%)</span><span>{formatINR(invoice.cgstAmount)}</span></div>}
                  {invoice.sgstAmount > 0 && <div className="flex justify-between"><span>SGST ({settings.taxConfig.sgstPercent}%)</span><span>{formatINR(invoice.sgstAmount)}</span></div>}
                  {invoice.igstAmount > 0 && <div className="flex justify-between"><span>IGST ({settings.taxConfig.igstPercent}%)</span><span>{formatINR(invoice.igstAmount)}</span></div>}
                  {invoice.roundOff !== 0 && <div className="flex justify-between"><span>Round Off</span><span>{invoice.roundOff.toFixed(2)}</span></div>}
                  <div className="flex justify-between pt-1.5 border-t border-stone-300 font-bold text-sm">
                    <span>Grand Total</span>
                    <span>{formatINR(invoice.grandTotal)}</span>
                  </div>
                  <div className="flex justify-between text-emerald-700"><span>Paid</span><span>{formatINR(invoice.paidAmount)}</span></div>
                  {invoice.balanceDue > 0 && (
                    <div className="flex justify-between text-red-700 font-semibold"><span>Balance Due</span><span>{formatINR(invoice.balanceDue)}</span></div>
                  )}
                </div>
              </div>
            </>
          )}

          {/* Voucher Content */}
          {voucher && (
            <div className="space-y-3 border border-stone-200 rounded p-4">
              <div className="grid grid-cols-2 gap-2">
                <div><strong>Customer:</strong> {voucher.customerName} ({voucher.customerMobile})</div>
                <div className="text-right"><strong>Status:</strong> {voucher.status}</div>
                <div><strong>Metal & Purity:</strong> {voucher.metal} {voucher.purity}</div>
                <div className="text-right"><strong>Articles:</strong> {voucher.articleCount}</div>
              </div>
              <div className="border-t border-stone-200 pt-2 space-y-1 font-mono tabular-nums">
                <div className="flex justify-between"><span>Description</span><span>{voucher.description}</span></div>
                <div className="flex justify-between"><span>Gross Weight</span><span>{formatWeight(voucher.grossWeight)}</span></div>
                <div className="flex justify-between"><span>Stone / Dirt Deduction</span><span>-{formatWeight(voucher.stoneDeductionWeight)}</span></div>
                <div className="flex justify-between"><span>Melting Deduction ({voucher.meltingDeductionPct}%)</span><span>Net {formatWeight(voucher.netPayableWeight)}</span></div>
                <div className="flex justify-between"><span>Approved Rate ({voucher.rateMode})</span><span>{formatINR(voucher.ratePerGram)} / g</span></div>
                <div className="flex justify-between font-bold text-sm pt-2 border-t border-stone-300">
                  <span>Payable Voucher Credit</span><span>{formatINR(voucher.amount)}</span>
                </div>
              </div>
            </div>
          )}

          {/* Repair Token Content */}
          {repair && (
            <div className="space-y-3 border border-stone-200 rounded p-4">
              <div className="grid grid-cols-2 gap-2">
                <div><strong>Customer:</strong> {repair.customerName} ({repair.customerMobile})</div>
                <div className="text-right"><strong>Status:</strong> {repair.status}</div>
                <div><strong>Promised Date:</strong> {repair.expectedDate}</div>
                <div className="text-right"><strong>Technician:</strong> {repair.assignedTechnician}</div>
              </div>
              <div className="border-t border-stone-200 pt-2 space-y-1">
                <div><strong>Item:</strong> {repair.itemDescription}</div>
                <div><strong>Condition Notes:</strong> {repair.conditionNotes || 'Checked at intake'}</div>
                <div><strong>Operations:</strong> {repair.repairOperations}</div>
                <div><strong>Accessories:</strong> {repair.accessories || 'None'}</div>
              </div>
              <div className="border-t border-stone-200 pt-2 font-mono tabular-nums space-y-1">
                <div className="flex justify-between"><span>Estimated / Final Cost</span><span>{formatINR(repair.finalCost)}</span></div>
                <div className="flex justify-between"><span>Advance Paid</span><span>{formatINR(repair.advancePaid)}</span></div>
                <div className="flex justify-between font-bold"><span>Balance Due at Handover</span><span>{formatINR(repair.balanceDue)}</span></div>
              </div>
            </div>
          )}

          {/* Footer + QR Verification */}
          <div className="pt-3 border-t border-stone-200 flex items-center justify-between gap-4 text-[10px] text-stone-500">
            <div>
              <p>{settings.invoiceFooterTerms}</p>
              <p className="mt-1">Customer-verified digital receipt · Authorised Signatory</p>
            </div>
            <div className="shrink-0 flex flex-col items-center border border-stone-300 p-1.5 rounded">
              <QrCode className="w-8 h-8 text-stone-700" />
              <span className="font-mono text-[9px] mt-0.5">VERIFIED</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
