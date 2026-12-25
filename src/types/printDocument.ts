export type PrintableDocType =
  | 'proforma_invoice'
  | 'sales_invoice'
  | 'purchase_invoice'
  | 'purchase_order'
  | 'grn'
  | 'outdoor_challan'
  | 'stock_transfer_challan'
  | 'service_job_card'
  | 'service_inward_challan'
  | 'service_delivery_challan'
  | 'payment_voucher'
  | 'receipt_voucher'
  | 'expense_voucher'
  | 'stock_journal'
  | 'customer_ledger'
  | 'supplier_ledger'
  | 'dealer_statement'
  | 'report';

export interface PrintableMetaField {
  label: string;
  value: string;
  mono?: boolean;
}

export interface PrintablePartyBlock {
  heading: string;
  name: string;
  subtitle?: string;
  lines: string[];
  gstin?: string;
  pan?: string;
  phone?: string;
  state?: string;
}

export interface PrintableColumn {
  key: string;
  label: string;
  align?: 'left' | 'right' | 'center';
  widthPct?: number;
  mono?: boolean;
  /** Hide column in Thermal 80mm layout */
  hideThermal?: boolean;
  /** Hide column in Compact layout */
  hideCompact?: boolean;
}

export interface PrintableRow {
  cells: Record<string, string | number>;
  /** Optional muted secondary line rendered beneath the first/item column */
  subtext?: string;
  /** Key of column where subtext should appear (defaults to first text column) */
  subtextColumnKey?: string;
  /** Emphasize row (e.g. closing balance or grand total line) */
  highlight?: boolean;
}

export interface PrintableTotalLine {
  label: string;
  value: string;
  bold?: boolean;
  accent?: boolean;
  muted?: boolean;
  dividerBefore?: boolean;
}

export interface PrintableDocument {
  id: string;
  docType: PrintableDocType;
  /** Uppercase display heading shown on the sheet e.g. TAX INVOICE */
  docTitle: string;
  docSubtitle?: string;
  docNumber: string;
  docDate: string;
  financialYear: string;
  status?: string;
  copyLabel?: string;
  allowCopySelector?: boolean;
  allowLayoutSelector?: boolean;
  orientation?: 'portrait' | 'landscape';
  defaultLayout?: 'a4' | 'compact' | 'thermal';
  filenamePrefix: string;
  metaFields?: PrintableMetaField[];
  party?: PrintablePartyBlock;
  secondaryParty?: PrintablePartyBlock;
  /** Optional full-width callout (e.g. Narration, Complaint, Remarks, Material Particulars) */
  callout?: {
    title: string;
    body: string;
    note?: string;
  };
  columns: PrintableColumn[];
  rows: PrintableRow[];
  /** Optional footer row rendered at bottom of table */
  tableFooterCells?: Record<string, string>;
  totals?: PrintableTotalLine[];
  /** Optional GST breakdown lines for invoice-style documents */
  gstSummary?: Array<{
    hsn: string;
    taxable: string;
    cgstRate?: string;
    cgstAmount?: string;
    sgstRate?: string;
    sgstAmount?: string;
    igstRate?: string;
    igstAmount?: string;
    totalTax: string;
  }>;
  amountInWords?: string;
  /** Optional serialized chassis / QR payload */
  qrValue?: string;
  qrLabel?: string;
  showBankDetails?: boolean;
  showTerms?: boolean;
  extraTerms?: string;
  showCompanyStamp?: boolean;
  auditTrail?: Array<{ label: string; value: string; tone?: 'normal' | 'danger' | 'success' }>;
  signatures: string[];
  emptyMessage?: string;
  /** Structured fields for the enhanced Tax Invoice layout */
  invoiceDetails?: {
    placeOfSupply?: string;
    supplyType?: string;
    invoiceStatus?: string;
    branchName?: string;
    warehouseName?: string;
    dispatchNumber?: string;
    vehicleSerials?: string;
    isInterState?: boolean;
  };
}

export const COPY_OPTIONS = [
  'ORIGINAL FOR RECIPIENT',
  'DUPLICATE FOR TRANSPORTER',
  'TRIPLICATE FOR SUPPLIER',
  'OFFICE COPY',
] as const;

export function computeIndianFinancialYear(dateStr?: string): string {
  const parsed = dateStr ? new Date(dateStr) : new Date();
  const d = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  const year = d.getFullYear();
  const month = d.getMonth(); // 0 = Jan, 3 = Apr
  const startYear = month >= 3 ? year : year - 1;
  const endShort = String((startYear + 1) % 100).padStart(2, '0');
  return `${startYear}-${endShort}`;
}

export function buildPdfFilename(doc: Pick<PrintableDocument, 'filenamePrefix' | 'docNumber'>): string {
  const cleanPrefix = (doc.filenamePrefix || 'NOVAN_DOCUMENT')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const cleanNum = (doc.docNumber || 'DRAFT')
    .toUpperCase()
    .replace(/[^A-Z0-9-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return `${cleanPrefix}_${cleanNum}.pdf`;
}

export function formatInrSymbol(amount: number | undefined | null): string {
  const n = Number(amount);
  const safe = Number.isFinite(n) ? n : 0;
  return `₹${safe.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * ASCII-safe Indian currency formatting for jsPDF standard Helvetica font
 * (avoids broken glyph boxes for U+20B9 Rupee symbol in Latin-1 PDF fonts).
 */
export function formatInrPdf(amount: number | undefined | null): string {
  const n = Number(amount);
  const safe = Number.isFinite(n) ? n : 0;
  return `Rs. ${safe.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function replaceRupeeForPdf(text: string): string {
  return String(text ?? '')
    .replace(/₹\s*/g, 'Rs. ')
    .replace(/\u2014/g, '-')
    .replace(/\u2013/g, '-')
    .replace(/\u00b7/g, '|');
}
