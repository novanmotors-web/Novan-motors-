import type { InvoiceItem } from '../types/erp.ts';

export function round2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

export function isInterStateSupply(companyState: string, partyState: string): boolean {
  const c = companyState.trim().toLowerCase();
  const p = partyState.trim().toLowerCase();
  if (!c || !p) return false;
  return c !== p;
}

export function calculateInvoiceItemGst(params: {
  productId: string;
  productCode: string;
  productName: string;
  hsnCode: string;
  unit: string;
  quantity: number;
  rate: number;
  discountPercent: number;
  gstRate: number;
  isInterState: boolean;
  vehicleSerialIds?: string[];
}): InvoiceItem {
  const qty = Math.max(0, Number(params.quantity) || 0);
  const rate = Math.max(0, Number(params.rate) || 0);
  const discPct = Math.min(100, Math.max(0, Number(params.discountPercent) || 0));
  const gstRate = Math.max(0, Number(params.gstRate) || 0);

  const gross = qty * rate;
  const taxableValue = round2(gross * (1 - discPct / 100));
  const totalGst = round2((taxableValue * gstRate) / 100);

  const cgstAmount = params.isInterState ? 0 : round2(totalGst / 2);
  const sgstAmount = params.isInterState ? 0 : round2(totalGst - cgstAmount);
  const igstAmount = params.isInterState ? totalGst : 0;
  const totalAmount = round2(taxableValue + cgstAmount + sgstAmount + igstAmount);

  return {
    productId: params.productId,
    productCode: params.productCode,
    productName: params.productName,
    hsnCode: params.hsnCode,
    unit: params.unit,
    quantity: qty,
    rate,
    discountPercent: discPct,
    taxableValue,
    gstRate,
    cgstAmount,
    sgstAmount,
    igstAmount,
    totalAmount,
    ...(params.vehicleSerialIds?.length ? { vehicleSerialIds: params.vehicleSerialIds } : {}),
  };
}

export function summarizeInvoiceTotals(items: InvoiceItem[]): {
  taxableTotal: number;
  cgstTotal: number;
  sgstTotal: number;
  igstTotal: number;
  rawTotal: number;
  roundOff: number;
  grandTotal: number;
} {
  const taxableTotal = round2(items.reduce((s, i) => s + i.taxableValue, 0));
  const cgstTotal = round2(items.reduce((s, i) => s + i.cgstAmount, 0));
  const sgstTotal = round2(items.reduce((s, i) => s + i.sgstAmount, 0));
  const igstTotal = round2(items.reduce((s, i) => s + i.igstAmount, 0));
  const rawTotal = round2(taxableTotal + cgstTotal + sgstTotal + igstTotal);
  const rounded = Math.round(rawTotal);
  const roundOff = round2(rounded - rawTotal);
  return {
    taxableTotal,
    cgstTotal,
    sgstTotal,
    igstTotal,
    rawTotal,
    roundOff,
    grandTotal: rounded,
  };
}

const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];

const TENS = [
  '',
  '',
  'Twenty',
  'Thirty',
  'Forty',
  'Fifty',
  'Sixty',
  'Seventy',
  'Eighty',
  'Ninety',
];

function twoDigitsToWords(n: number): string {
  if (n < 20) return ONES[n];
  const ten = Math.floor(n / 10);
  const one = n % 10;
  return `${TENS[ten]}${one ? ` ${ONES[one]}` : ''}`.trim();
}

function integerToIndianWords(num: number): string {
  if (num === 0) return 'Zero';
  let n = Math.floor(Math.abs(num));
  const parts: string[] = [];

  const crore = Math.floor(n / 10000000);
  n %= 10000000;
  const lakh = Math.floor(n / 100000);
  n %= 100000;
  const thousand = Math.floor(n / 1000);
  n %= 1000;
  const hundred = Math.floor(n / 100);
  const rest = n % 100;

  if (crore > 0) parts.push(`${integerToIndianWords(crore)} Crore`);
  if (lakh > 0) parts.push(`${twoDigitsToWords(lakh)} Lakh`);
  if (thousand > 0) parts.push(`${twoDigitsToWords(thousand)} Thousand`);
  if (hundred > 0) parts.push(`${ONES[hundred]} Hundred`);
  if (rest > 0) parts.push(twoDigitsToWords(rest));

  return parts.join(' ').trim();
}

export function numberToIndianWords(amount: number): string {
  const safe = round2(Math.max(0, Number(amount) || 0));
  const rupees = Math.floor(safe);
  const paise = Math.round((safe - rupees) * 100);
  const rupeeWords = `Indian Rupees ${integerToIndianWords(rupees)}`;
  if (paise > 0) {
    return `${rupeeWords} and ${twoDigitsToWords(paise)} Paise Only`;
  }
  return `${rupeeWords} Only`;
}

export function allocateImportLandedCosts(params: {
  exchangeRate: number;
  freightCostInr: number;
  insuranceCostInr: number;
  customsDutyInr: number;
  portClearingInr: number;
  allocationBasis: 'quantity' | 'value';
  items: { productId: string; productName: string; quantity: number; foreignUnitPrice: number }[];
}) {
  const totalCharges =
    (Number(params.freightCostInr) || 0) +
    (Number(params.insuranceCostInr) || 0) +
    (Number(params.customsDutyInr) || 0) +
    (Number(params.portClearingInr) || 0);
  const rate = Math.max(0.0001, Number(params.exchangeRate) || 1);

  const enriched = params.items.map((item) => {
    const qty = Math.max(1, Number(item.quantity) || 1);
    const foreignPrice = Math.max(0, Number(item.foreignUnitPrice) || 0);
    const baseInrValue = round2(qty * foreignPrice * rate);
    return { ...item, quantity: qty, foreignUnitPrice: foreignPrice, baseInrValue };
  });

  const totalQty = enriched.reduce((s, i) => s + i.quantity, 0) || 1;
  const totalValue = enriched.reduce((s, i) => s + i.baseInrValue, 0) || 1;

  const resultItems = enriched.map((item) => {
    const share =
      params.allocationBasis === 'quantity'
        ? item.quantity / totalQty
        : item.baseInrValue / totalValue;
    const allocatedChargesInr = round2(totalCharges * share);
    const totalLineInr = round2(item.baseInrValue + allocatedChargesInr);
    const landedUnitCostInr = round2(totalLineInr / item.quantity);
    return {
      productId: item.productId,
      productName: item.productName,
      quantity: item.quantity,
      foreignUnitPrice: item.foreignUnitPrice,
      baseInrValue: item.baseInrValue,
      allocatedChargesInr,
      landedUnitCostInr,
    };
  });

  const totalLandedCostInr = round2(
    resultItems.reduce((s, i) => s + i.baseInrValue + i.allocatedChargesInr, 0),
  );

  return { items: resultItems, totalLandedCostInr };
}
