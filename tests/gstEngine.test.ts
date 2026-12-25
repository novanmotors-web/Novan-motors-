import { describe, expect, it } from 'vitest';
import {
  allocateImportLandedCosts,
  calculateInvoiceItemGst,
  isInterStateSupply,
  numberToIndianWords,
  summarizeInvoiceTotals,
} from '../src/lib/gstEngine.ts';

describe('GST Engine & Indian Numbering', () => {
  it('detects intra-state vs inter-state supply correctly', () => {
    expect(isInterStateSupply('West Bengal', 'west bengal ')).toBe(false);
    expect(isInterStateSupply('West Bengal', 'Bihar')).toBe(true);
    expect(isInterStateSupply('', 'Bihar')).toBe(false);
  });

  it('computes intra-state CGST + SGST split with discount', () => {
    const line = calculateInvoiceItemGst({
      productId: 'p1',
      productCode: 'EV-A1',
      productName: 'NOVAN A1 E-Rickshaw',
      hsnCode: '8703',
      unit: 'NOS',
      quantity: 2,
      rate: 100000,
      discountPercent: 10,
      gstRate: 5,
      isInterState: false,
    });
    expect(line.taxableValue).toBe(180000);
    expect(line.cgstAmount).toBe(4500);
    expect(line.sgstAmount).toBe(4500);
    expect(line.igstAmount).toBe(0);
    expect(line.totalAmount).toBe(189000);
  });

  it('computes inter-state IGST without CGST/SGST', () => {
    const line = calculateInvoiceItemGst({
      productId: 'p2',
      productCode: 'BAT-L60',
      productName: 'Lithium Battery Pack 60V',
      hsnCode: '8507',
      unit: 'NOS',
      quantity: 1,
      rate: 40000,
      discountPercent: 0,
      gstRate: 18,
      isInterState: true,
    });
    expect(line.taxableValue).toBe(40000);
    expect(line.cgstAmount).toBe(0);
    expect(line.sgstAmount).toBe(0);
    expect(line.igstAmount).toBe(7200);
    expect(line.totalAmount).toBe(47200);
  });

  it('summarizes totals with roundOff to nearest rupee', () => {
    const line = calculateInvoiceItemGst({
      productId: 'p3',
      productCode: 'SP-1',
      productName: 'Controller',
      hsnCode: '8537',
      unit: 'NOS',
      quantity: 1,
      rate: 1001,
      discountPercent: 0,
      gstRate: 18,
      isInterState: false,
    });
    const totals = summarizeInvoiceTotals([line]);
    expect(totals.rawTotal).toBe(1181.18);
    expect(totals.grandTotal).toBe(1181);
    expect(totals.roundOff).toBe(-0.18);
  });

  it('converts Indian Rupees into Lakhs and Crores words', () => {
    expect(numberToIndianWords(125450)).toBe(
      'Indian Rupees One Lakh Twenty Five Thousand Four Hundred Fifty Only',
    );
    expect(numberToIndianWords(10000000)).toBe('Indian Rupees One Crore Only');
  });

  it('allocates import freight, insurance, customs duty by value', () => {
    const res = allocateImportLandedCosts({
      exchangeRate: 84,
      freightCostInr: 50000,
      insuranceCostInr: 5000,
      customsDutyInr: 40000,
      portClearingInr: 5000,
      allocationBasis: 'value',
      items: [
        { productId: 'm1', productName: 'BLDC Motor', quantity: 100, foreignUnitPrice: 50 },
        { productId: 'c1', productName: 'Controller', quantity: 100, foreignUnitPrice: 50 },
      ],
    });
    // Base each = 100 * 50 * 84 = 420,000; charges = 100,000 split 50/50 = 50,000 each => 470,000 / 100 = 4700
    expect(res.items[0].landedUnitCostInr).toBe(4700);
    expect(res.items[1].landedUnitCostInr).toBe(4700);
    expect(res.totalLandedCostInr).toBe(940000);
  });
});
