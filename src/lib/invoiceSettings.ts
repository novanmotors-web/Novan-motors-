import type {
  Company,
  InvoiceFontFamily,
  InvoiceFooterLayout,
  InvoiceHeaderLayout,
  InvoiceSettings,
} from '../types/erp.ts';
import type { PrintableDocument } from '../types/printDocument.ts';

export type EditableInvoiceSettings = Omit<
  InvoiceSettings,
  'id' | 'companyId' | 'createdAt' | 'updatedAt' | 'createdBy' | 'updatedBy'
> & {
  accentColor: string;
  headerLayout: InvoiceHeaderLayout;
  footerLayout: InvoiceFooterLayout;
  defaultPaperOrientation: 'portrait' | 'landscape';
  logoUrlOverride: string;
  stampImageUrl: string;
  signatureImageUrl: string;
  invoicePrefixOverride: string;
  docNumberFormat: string;
  showCompanyDetailsAllDocs: boolean;
  showBankAllDocs: boolean;
  showDocStatusBadge: boolean;
  showDateAndFy: boolean;
};

/**
 * Global NOVAN MOTORS Corporate Document Design System Defaults
 * Derived from the master Tax Invoice reference design.
 */
export const DEFAULT_INVOICE_SETTINGS: EditableInvoiceSettings = {
  branchId: '',
  scopeLabel: 'All Branches (Global Default)',
  // Brand Palette (Reference Corporate Design)
  primaryColor: '#812238', // Deep Maroon
  secondaryColor: '#F4F6F9', // Light Background
  accentColor: '#9CA3AF', // Silver / Metallic Grey
  borderColor: '#C8CDD4', // Border Colour
  textColor: '#171717', // Primary Text Colour
  mutedTextColor: '#4B5563',
  fontFamily: 'Inter',
  fontSizeScale: 1,
  // Layout, Media & Numbering
  headerLayout: 'standard',
  footerLayout: 'standard',
  defaultPaperOrientation: 'portrait',
  logoUrlOverride: '',
  stampImageUrl: '',
  signatureImageUrl: '',
  invoicePrefixOverride: '',
  docNumberFormat: '{PREFIX}{SEQ}',
  // Editable Labels & Static Texts
  invoiceTitle: 'TAX INVOICE',
  copyLabel: 'ORIGINAL FOR RECIPIENT',
  brandSubtitle: 'AUTHORISED DEALER HIE MOTORS',
  companyDetailsHeading: 'COMPANY DETAILS:',
  companyNameOverride: '',
  companyAddressOverride: '',
  companyStateOverride: '',
  companyGstinOverride: '',
  companyPanOverride: '',
  companyCin: '',
  companyTradeLicense: '',
  companyTimings: '',
  companyPhoneOverride: '',
  companyEmailOverride: '',
  companyWebsiteOverride: '',
  companyTagline: '',
  billedToHeading: 'BILLED TO (CUSTOMER)',
  shippedToHeading: 'SHIPPED / DELIVERED TO',
  placeOfSupplyLabel: 'PLACE OF SUPPLY',
  supplyTypeLabel: 'SUPPLY TYPE',
  invoiceStatusLabel: 'INVOICE STATUS',
  branchLabel: 'BRANCH',
  warehouseLabel: 'DISPATCH WAREHOUSE',
  serialsLabel: 'VEHICLE SERIALS (CHASSIS / MOTOR / CTRL / BAT / CHG)',
  hsnTableHeading: 'HSN/SAC TAX BREAKDOWN',
  amountInWordsHeading: 'AMOUNT IN WORDS:',
  bankDetailsHeading: 'BANK & PAYMENT DETAILS',
  bankNameOverride: '',
  bankAccountOverride: '',
  bankIfscOverride: '',
  bankBranchOverride: '',
  termsHeading: 'TERMS & CONDITIONS',
  defaultTermsText:
    'Goods once sold will not be taken back without authorization. Subject to local jurisdiction.',
  customerSignatureLabel: 'Customer / Receiver Signature',
  signatoryText: 'For NOVAN MOTORS (Authorised Signatory)',
  stampTopText: 'NOVAN MOTORS',
  stampCenterText: 'COMPANY STAMP',
  stampBottomText: 'AUTHORISED',
  footerNote: 'Computer-generated document',
  // Show / Hide Section Toggles
  showCompanyDetailsBox: true,
  showCompanyDetailsAllDocs: true,
  showSupplySerialsGrid: true,
  showHsnSummaryTable: true,
  showAmountInWordsBox: true,
  showBankDetailsBox: true,
  showBankAllDocs: true,
  showTermsBox: true,
  showCompanyStamp: true,
  showCustomerSignature: true,
  showSectionIcons: true,
  showDocStatusBadge: true,
  showDateAndFy: true,
};

export const INVOICE_COLOR_PRESETS = [
  { label: 'NOVAN Maroon', primary: '#812238', secondary: '#F4F6F9', accent: '#9CA3AF', border: '#C8CDD4' },
  { label: 'Classic Burgundy', primary: '#6D1A2B', secondary: '#F1F3F5', accent: '#A8B0BA', border: '#CBD5E1' },
  { label: 'Executive Navy', primary: '#1E3A5F', secondary: '#F1F5F9', accent: '#94A3B8', border: '#CBD5E1' },
  { label: 'Emerald EV', primary: '#0F5132', secondary: '#F0F7F4', accent: '#9CA3AF', border: '#C7DBD2' },
  { label: 'Carbon Slate', primary: '#1F2937', secondary: '#F3F4F6', accent: '#9CA3AF', border: '#D1D5DB' },
] as const;

export const ALLOWED_FONT_FAMILIES: InvoiceFontFamily[] = [
  'Inter',
  'Roboto',
  'Poppins',
  'Public Sans',
];

export const ALLOWED_HEADER_LAYOUTS: InvoiceHeaderLayout[] = [
  'standard',
  'centered',
  'compact',
];

export const ALLOWED_FOOTER_LAYOUTS: InvoiceFooterLayout[] = [
  'standard',
  'minimal',
  'detailed',
];

export function invoiceSettingsDocId(companyId: string, branchId?: string): string {
  const cleanBranch = (branchId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
  return cleanBranch ? `${companyId}__${cleanBranch}` : `${companyId}__global`;
}

export function sanitizeHexColor(value: string | undefined, fallback: string): string {
  const trimmed = (value || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toUpperCase();
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const [, r, g, b] = trimmed;
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return fallback;
}

/**
 * Allows only safe http(s), relative /assets/ paths, or image data URLs (never javascript:).
 */
export function sanitizeSafeImageUrl(value: string | undefined): string {
  const trimmed = (value || '').trim();
  if (!trimmed) return '';
  if (
    /^https:\/\//i.test(trimmed) ||
    /^http:\/\//i.test(trimmed) ||
    trimmed.startsWith('/')
  ) {
    return trimmed.slice(0, 500);
  }
  if (/^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,/i.test(trimmed)) {
    return trimmed.slice(0, 200_000);
  }
  return '';
}

export function fontFamilyCss(font: InvoiceFontFamily | undefined): string {
  switch (font) {
    case 'Roboto':
      return "'Roboto', 'Noto Sans Bengali', system-ui, sans-serif";
    case 'Poppins':
      return "'Poppins', 'Noto Sans Bengali', system-ui, sans-serif";
    case 'Public Sans':
      return "'Public Sans', 'Noto Sans Bengali', system-ui, sans-serif";
    case 'Inter':
    default:
      return "'Inter', 'Noto Sans Bengali', system-ui, sans-serif";
  }
}

export function formatDocumentNumberPreview(
  prefix: string,
  format: string,
  financialYear = '2026-27',
  sequence = 1,
): string {
  const safePrefix = (prefix || 'NM/INV/').trim();
  const safeFormat = (format || '{PREFIX}{SEQ}').trim();
  const seqStr = String(Math.max(1, Math.floor(sequence))).padStart(4, '0');
  return safeFormat
    .replace(/\{PREFIX\}/g, safePrefix)
    .replace(/\{FY\}/g, financialYear)
    .replace(/\{SEQ\}/g, seqStr);
}

export function sanitizeInvoiceSettings(
  input: Partial<EditableInvoiceSettings>,
): EditableInvoiceSettings {
  const scaleRaw = Number(input.fontSizeScale);
  const fontSizeScale = Number.isFinite(scaleRaw)
    ? Math.min(1.25, Math.max(0.8, Math.round(scaleRaw * 100) / 100))
    : DEFAULT_INVOICE_SETTINGS.fontSizeScale;

  const fontFamily = ALLOWED_FONT_FAMILIES.includes(input.fontFamily as InvoiceFontFamily)
    ? (input.fontFamily as InvoiceFontFamily)
    : DEFAULT_INVOICE_SETTINGS.fontFamily;

  const headerLayout = ALLOWED_HEADER_LAYOUTS.includes(input.headerLayout as InvoiceHeaderLayout)
    ? (input.headerLayout as InvoiceHeaderLayout)
    : DEFAULT_INVOICE_SETTINGS.headerLayout;

  const footerLayout = ALLOWED_FOOTER_LAYOUTS.includes(input.footerLayout as InvoiceFooterLayout)
    ? (input.footerLayout as InvoiceFooterLayout)
    : DEFAULT_INVOICE_SETTINGS.footerLayout;

  const defaultPaperOrientation =
    input.defaultPaperOrientation === 'landscape' ? 'landscape' : 'portrait';

  return {
    ...DEFAULT_INVOICE_SETTINGS,
    ...input,
    branchId: (input.branchId ?? '').trim().slice(0, 64),
    scopeLabel: (input.scopeLabel ?? DEFAULT_INVOICE_SETTINGS.scopeLabel).trim().slice(0, 100),
    primaryColor: sanitizeHexColor(input.primaryColor, DEFAULT_INVOICE_SETTINGS.primaryColor),
    secondaryColor: sanitizeHexColor(input.secondaryColor, DEFAULT_INVOICE_SETTINGS.secondaryColor),
    accentColor: sanitizeHexColor(input.accentColor, DEFAULT_INVOICE_SETTINGS.accentColor),
    borderColor: sanitizeHexColor(input.borderColor, DEFAULT_INVOICE_SETTINGS.borderColor),
    textColor: sanitizeHexColor(input.textColor, DEFAULT_INVOICE_SETTINGS.textColor),
    mutedTextColor: sanitizeHexColor(input.mutedTextColor, DEFAULT_INVOICE_SETTINGS.mutedTextColor),
    fontFamily,
    fontSizeScale,
    headerLayout,
    footerLayout,
    defaultPaperOrientation,
    logoUrlOverride: sanitizeSafeImageUrl(input.logoUrlOverride),
    stampImageUrl: sanitizeSafeImageUrl(input.stampImageUrl),
    signatureImageUrl: sanitizeSafeImageUrl(input.signatureImageUrl),
    invoicePrefixOverride: (input.invoicePrefixOverride ?? '').trim().slice(0, 24),
    docNumberFormat: (input.docNumberFormat ?? DEFAULT_INVOICE_SETTINGS.docNumberFormat).trim().slice(0, 48) || '{PREFIX}{SEQ}',
    invoiceTitle: (input.invoiceTitle ?? DEFAULT_INVOICE_SETTINGS.invoiceTitle).slice(0, 80),
    copyLabel: (input.copyLabel ?? DEFAULT_INVOICE_SETTINGS.copyLabel).slice(0, 80),
    brandSubtitle: (input.brandSubtitle ?? DEFAULT_INVOICE_SETTINGS.brandSubtitle).slice(0, 120),
    companyDetailsHeading: (input.companyDetailsHeading ?? DEFAULT_INVOICE_SETTINGS.companyDetailsHeading).slice(0, 80),
    companyNameOverride: (input.companyNameOverride ?? '').slice(0, 160),
    companyAddressOverride: (input.companyAddressOverride ?? '').slice(0, 300),
    companyStateOverride: (input.companyStateOverride ?? '').slice(0, 80),
    companyGstinOverride: (input.companyGstinOverride ?? '').slice(0, 24),
    companyPanOverride: (input.companyPanOverride ?? '').slice(0, 20),
    companyCin: (input.companyCin ?? '').slice(0, 40),
    companyTradeLicense: (input.companyTradeLicense ?? '').slice(0, 60),
    companyTimings: (input.companyTimings ?? '').slice(0, 80),
    companyPhoneOverride: (input.companyPhoneOverride ?? '').slice(0, 40),
    companyEmailOverride: (input.companyEmailOverride ?? '').slice(0, 120),
    companyWebsiteOverride: (input.companyWebsiteOverride ?? '').slice(0, 120),
    companyTagline: (input.companyTagline ?? '').slice(0, 200),
    billedToHeading: (input.billedToHeading ?? DEFAULT_INVOICE_SETTINGS.billedToHeading).slice(0, 80),
    shippedToHeading: (input.shippedToHeading ?? DEFAULT_INVOICE_SETTINGS.shippedToHeading).slice(0, 80),
    placeOfSupplyLabel: (input.placeOfSupplyLabel ?? DEFAULT_INVOICE_SETTINGS.placeOfSupplyLabel).slice(0, 60),
    supplyTypeLabel: (input.supplyTypeLabel ?? DEFAULT_INVOICE_SETTINGS.supplyTypeLabel).slice(0, 60),
    invoiceStatusLabel: (input.invoiceStatusLabel ?? DEFAULT_INVOICE_SETTINGS.invoiceStatusLabel).slice(0, 60),
    branchLabel: (input.branchLabel ?? DEFAULT_INVOICE_SETTINGS.branchLabel).slice(0, 60),
    warehouseLabel: (input.warehouseLabel ?? DEFAULT_INVOICE_SETTINGS.warehouseLabel).slice(0, 60),
    serialsLabel: (input.serialsLabel ?? DEFAULT_INVOICE_SETTINGS.serialsLabel).slice(0, 100),
    hsnTableHeading: (input.hsnTableHeading ?? DEFAULT_INVOICE_SETTINGS.hsnTableHeading).slice(0, 80),
    amountInWordsHeading: (input.amountInWordsHeading ?? DEFAULT_INVOICE_SETTINGS.amountInWordsHeading).slice(0, 80),
    bankDetailsHeading: (input.bankDetailsHeading ?? DEFAULT_INVOICE_SETTINGS.bankDetailsHeading).slice(0, 80),
    bankNameOverride: (input.bankNameOverride ?? '').slice(0, 120),
    bankAccountOverride: (input.bankAccountOverride ?? '').slice(0, 60),
    bankIfscOverride: (input.bankIfscOverride ?? '').slice(0, 30),
    bankBranchOverride: (input.bankBranchOverride ?? '').slice(0, 120),
    termsHeading: (input.termsHeading ?? DEFAULT_INVOICE_SETTINGS.termsHeading).slice(0, 80),
    defaultTermsText: (input.defaultTermsText ?? DEFAULT_INVOICE_SETTINGS.defaultTermsText).slice(0, 1000),
    customerSignatureLabel: (input.customerSignatureLabel ?? DEFAULT_INVOICE_SETTINGS.customerSignatureLabel).slice(0, 80),
    signatoryText: (input.signatoryText ?? DEFAULT_INVOICE_SETTINGS.signatoryText).slice(0, 120),
    stampTopText: (input.stampTopText ?? DEFAULT_INVOICE_SETTINGS.stampTopText).slice(0, 40),
    stampCenterText: (input.stampCenterText ?? DEFAULT_INVOICE_SETTINGS.stampCenterText).slice(0, 40),
    stampBottomText: (input.stampBottomText ?? DEFAULT_INVOICE_SETTINGS.stampBottomText).slice(0, 40),
    footerNote: (input.footerNote ?? DEFAULT_INVOICE_SETTINGS.footerNote).slice(0, 200),
    showCompanyDetailsBox: input.showCompanyDetailsBox ?? DEFAULT_INVOICE_SETTINGS.showCompanyDetailsBox,
    showCompanyDetailsAllDocs: input.showCompanyDetailsAllDocs ?? DEFAULT_INVOICE_SETTINGS.showCompanyDetailsAllDocs,
    showSupplySerialsGrid: input.showSupplySerialsGrid ?? DEFAULT_INVOICE_SETTINGS.showSupplySerialsGrid,
    showHsnSummaryTable: input.showHsnSummaryTable ?? DEFAULT_INVOICE_SETTINGS.showHsnSummaryTable,
    showAmountInWordsBox: input.showAmountInWordsBox ?? DEFAULT_INVOICE_SETTINGS.showAmountInWordsBox,
    showBankDetailsBox: input.showBankDetailsBox ?? DEFAULT_INVOICE_SETTINGS.showBankDetailsBox,
    showBankAllDocs: input.showBankAllDocs ?? DEFAULT_INVOICE_SETTINGS.showBankAllDocs,
    showTermsBox: input.showTermsBox ?? DEFAULT_INVOICE_SETTINGS.showTermsBox,
    showCompanyStamp: input.showCompanyStamp ?? DEFAULT_INVOICE_SETTINGS.showCompanyStamp,
    showCustomerSignature: input.showCustomerSignature ?? DEFAULT_INVOICE_SETTINGS.showCustomerSignature,
    showSectionIcons: input.showSectionIcons ?? DEFAULT_INVOICE_SETTINGS.showSectionIcons,
    showDocStatusBadge: input.showDocStatusBadge ?? DEFAULT_INVOICE_SETTINGS.showDocStatusBadge,
    showDateAndFy: input.showDateAndFy ?? DEFAULT_INVOICE_SETTINGS.showDateAndFy,
  };
}

/**
 * Merges branch override > global settings > legacy Company invoice fields > defaults.
 */
export function resolveInvoiceSettings(
  saved?: Partial<InvoiceSettings> | null,
  company?: Company | null,
): EditableInvoiceSettings {
  const companyName = company?.legalName?.trim() || company?.name?.trim() || 'NOVAN MOTORS';
  const baseFromCompany: Partial<EditableInvoiceSettings> = {
    primaryColor: company?.invoiceAccentColor || DEFAULT_INVOICE_SETTINGS.primaryColor,
    secondaryColor: company?.invoiceHeaderBg || DEFAULT_INVOICE_SETTINGS.secondaryColor,
    showBankDetailsBox: company?.invoiceShowBank ?? DEFAULT_INVOICE_SETTINGS.showBankDetailsBox,
    showCompanyStamp: company?.invoiceShowStamp ?? DEFAULT_INVOICE_SETTINGS.showCompanyStamp,
    showSupplySerialsGrid: company?.invoiceShowSerials ?? DEFAULT_INVOICE_SETTINGS.showSupplySerialsGrid,
    footerNote: company?.invoiceFooterNote || DEFAULT_INVOICE_SETTINGS.footerNote,
    defaultTermsText: company?.invoiceTerms?.trim() || DEFAULT_INVOICE_SETTINGS.defaultTermsText,
    signatoryText: `For ${companyName} (Authorised Signatory)`,
    stampTopText: companyName.toUpperCase(),
  };

  if (!saved) {
    return sanitizeInvoiceSettings(baseFromCompany);
  }
  return sanitizeInvoiceSettings({
    ...baseFromCompany,
    ...saved,
  });
}

export interface ResolvedCompanyIdentity {
  baseCompanyName: string;
  displayCompanyName: string;
  logoUrl: string;
  address: string;
  stateLabel: string;
  gstin: string;
  pan: string;
  cin: string;
  tradeLicense: string;
  timings: string;
  phone: string;
  email: string;
  website: string;
  tagline: string;
  bankName: string;
  bankAccount: string;
  bankIfsc: string;
  bankBranch: string;
  invoicePrefix: string;
  signatoryText: string;
  termsText: string;
  stampImageUrl: string;
  signatureImageUrl: string;
}

/**
 * Single source of truth used by TaxInvoiceSheet, PrintableDocumentView, and pdfExport
 * so Screen Preview, Browser Print, and Vector PDF always match identically from Company Master.
 */
export function resolveCompanyDocumentIdentity(
  company: Company | null | undefined,
  settings: EditableInvoiceSettings,
  extraTerms?: string,
): ResolvedCompanyIdentity {
  const baseCompanyName =
    company?.legalName?.trim() || company?.name?.trim() || 'NOVAN MOTORS';
  const subtitle = settings.brandSubtitle.trim();
  const displayCompanyName =
    settings.companyNameOverride.trim() ||
    (subtitle ? `${baseCompanyName} (${subtitle})` : baseCompanyName);

  const address =
    settings.companyAddressOverride.trim() ||
    [company?.address, company?.city, company?.state, company?.pincode]
      .map((s) => s?.trim())
      .filter(Boolean)
      .join(', ');

  const stateLabel =
    settings.companyStateOverride.trim() ||
    [company?.state, company?.stateCode ? `(Code: ${company.stateCode})` : '']
      .filter(Boolean)
      .join(' ');

  return {
    baseCompanyName,
    displayCompanyName,
    logoUrl: settings.logoUrlOverride.trim() || company?.logoUrl?.trim() || '',
    address,
    stateLabel,
    gstin: settings.companyGstinOverride.trim() || company?.gstin?.trim() || '',
    pan: settings.companyPanOverride.trim() || company?.pan?.trim() || '',
    cin: settings.companyCin.trim(),
    tradeLicense: settings.companyTradeLicense.trim(),
    timings: settings.companyTimings.trim(),
    phone: settings.companyPhoneOverride.trim() || company?.phone?.trim() || '',
    email: settings.companyEmailOverride.trim() || company?.email?.trim() || '',
    website: settings.companyWebsiteOverride.trim() || company?.website?.trim() || '',
    tagline: settings.companyTagline.trim(),
    bankName: settings.bankNameOverride.trim() || company?.bankName?.trim() || '',
    bankAccount: settings.bankAccountOverride.trim() || company?.bankAccountNumber?.trim() || '',
    bankIfsc: settings.bankIfscOverride.trim() || company?.bankIfsc?.trim() || '',
    bankBranch: settings.bankBranchOverride.trim() || company?.bankBranch?.trim() || '',
    invoicePrefix: settings.invoicePrefixOverride.trim() || company?.invoicePrefix?.trim() || 'NM/INV/',
    signatoryText:
      settings.signatoryText.trim() || `For ${baseCompanyName} (Authorised Signatory)`,
    termsText:
      [settings.defaultTermsText.trim() || company?.invoiceTerms?.trim(), extraTerms?.trim()]
        .filter(Boolean)
        .join(' ') ||
      'Goods once sold will not be taken back without authorization. Subject to local jurisdiction.',
    stampImageUrl: settings.stampImageUrl.trim(),
    signatureImageUrl: settings.signatureImageUrl.trim(),
  };
}

export function buildSampleTaxInvoiceDocument(company?: Company | null): PrintableDocument {
  const legalName = company?.legalName?.trim() || company?.name?.trim() || 'NOVAN MOTORS';
  return {
    id: 'sample-tax-invoice',
    docType: 'sales_invoice',
    docTitle: 'TAX INVOICE',
    docNumber: 'NM/INV/PREVIEW',
    docDate: new Date().toISOString().slice(0, 10),
    financialYear: '2026-27',
    status: 'Posted',
    copyLabel: 'ORIGINAL FOR RECIPIENT',
    allowCopySelector: true,
    allowLayoutSelector: false,
    orientation: 'portrait',
    defaultLayout: 'a4',
    filenamePrefix: 'NOVAN_TAX_INVOICE_PREVIEW',
    party: {
      heading: 'BILLED TO (CUSTOMER)',
      name: '[Customer / Dealer Name]',
      lines: ['[Billing Address, City, State, PIN]'],
      gstin: '[GSTIN / Unregistered]',
    },
    secondaryParty: {
      heading: 'SHIPPED / DELIVERED TO',
      name: '[Recipient Name]',
      lines: ['[Delivery Address]'],
      state: company?.state || '[State]',
    },
    invoiceDetails: {
      placeOfSupply: company?.state
        ? `${company.state}${company.stateCode ? ` (${company.stateCode})` : ''}`
        : '[Place of Supply]',
      supplyType: 'Intra-State (CGST + SGST)',
      invoiceStatus: 'Posted',
      branchName: '[Branch Name]',
      warehouseName: '[Dispatch Warehouse]',
      vehicleSerials: '[Chassis / Motor / Controller / Battery / Charger Serials]',
      isInterState: false,
    },
    columns: [
      { key: 'sl', label: '#', align: 'center', widthPct: 5 },
      { key: 'item', label: 'Description of Goods', align: 'left', widthPct: 26 },
      { key: 'hsn', label: 'HSN', align: 'left', widthPct: 10, mono: true },
      { key: 'qty', label: 'Qty', align: 'center', widthPct: 9, mono: true },
      { key: 'rate', label: 'Rate', align: 'right', widthPct: 11, mono: true },
      { key: 'disc', label: 'Disc', align: 'center', widthPct: 7, mono: true },
      { key: 'taxable', label: 'Taxable', align: 'right', widthPct: 11, mono: true },
      { key: 'tax', label: 'GST', align: 'right', widthPct: 10, mono: true },
      { key: 'total', label: 'Amount', align: 'right', widthPct: 11, mono: true },
    ],
    rows: [
      {
        cells: {
          sl: 1,
          item: '[Electric Vehicle Model]',
          hsn: '8703',
          qty: '1 NOS',
          rate: 'Rs. 55,000.00',
          disc: '0%',
          taxable: 'Rs. 55,000.00',
          tax: 'Rs. 2,750.00 (5%)',
          total: 'Rs. 57,750.00',
        },
        subtext: '[Product Code / Variant]',
        subtextColumnKey: 'item',
      },
    ],
    gstSummary: [
      {
        hsn: '8703',
        taxable: 'Rs. 55,000.00',
        cgstRate: '2.5%',
        cgstAmount: 'Rs. 1,375.00',
        sgstRate: '2.5%',
        sgstAmount: 'Rs. 1,375.00',
        totalTax: 'Rs. 2,750.00',
      },
    ],
    totals: [
      { label: 'Taxable Value', value: 'Rs. 55,000.00' },
      { label: 'CGST Total', value: 'Rs. 1,375.00' },
      { label: 'SGST Total', value: 'Rs. 1,375.00' },
      { label: 'Round Off', value: '+0.00', muted: true },
      { label: 'Grand Total', value: 'Rs. 57,750.00', bold: true, accent: true, dividerBefore: true },
      { label: 'Amount Paid', value: 'Rs. 57,750.00' },
      { label: 'Balance Due', value: 'Rs. 0.00', bold: true },
    ],
    amountInWords: '[Calculated automatically from Grand Total in Indian Rupees]',
    showBankDetails: true,
    showTerms: true,
    showCompanyStamp: true,
    signatures: ['Customer / Receiver Signature', `For ${legalName} (Authorised Signatory)`],
  };
}

export type PreviewSampleDocKey =
  | 'tax_invoice'
  | 'purchase_order'
  | 'grn'
  | 'dispatch_challan'
  | 'service_job_card'
  | 'stock_statement'
  | 'payment_voucher'
  | 'dealer_ledger';

export const PREVIEW_SAMPLE_LABELS: Array<{ key: PreviewSampleDocKey; label: string }> = [
  { key: 'tax_invoice', label: 'Tax Invoice' },
  { key: 'purchase_order', label: 'Purchase Order' },
  { key: 'grn', label: 'GRN' },
  { key: 'dispatch_challan', label: 'Dispatch Challan' },
  { key: 'service_job_card', label: 'Service Job Card' },
  { key: 'stock_statement', label: 'Stock Statement' },
  { key: 'payment_voucher', label: 'Payment Voucher' },
  { key: 'dealer_ledger', label: 'Dealer Ledger' },
];

/**
 * Preview-only layout skeletons used strictly inside Master Admin → Settings → Document Design
 * so admins can verify styling across all ERP modules before saving. Production documents always
 * render live Firestore records.
 */
export function buildSampleDocumentsMap(
  company?: Company | null,
): Record<PreviewSampleDocKey, PrintableDocument> {
  const legalName = company?.legalName?.trim() || company?.name?.trim() || 'NOVAN MOTORS';
  const today = new Date().toISOString().slice(0, 10);

  return {
    tax_invoice: buildSampleTaxInvoiceDocument(company),
    purchase_order: {
      id: 'preview-po',
      docType: 'purchase_order',
      docTitle: 'PURCHASE ORDER',
      docNumber: 'NM/PO/PREVIEW',
      docDate: today,
      financialYear: '2026-27',
      status: 'Approved',
      copyLabel: 'SUPPLIER COPY',
      orientation: 'portrait',
      filenamePrefix: 'NOVAN_PURCHASE_ORDER',
      party: {
        heading: 'Supplier / Vendor',
        name: '[Vendor Name]',
        lines: ['[Vendor Address]'],
        gstin: '[Vendor GSTIN]',
      },
      secondaryParty: {
        heading: 'Ship To Warehouse',
        name: legalName,
        lines: ['[Receiving Warehouse Address]'],
      },
      metaFields: [
        { label: 'Expected Delivery', value: today },
        { label: 'Payment Terms', value: '[Credit Days]' },
        { label: 'Approval Status', value: 'Approved' },
      ],
      columns: [
        { key: 'sl', label: '#', align: 'center', widthPct: 6 },
        { key: 'item', label: 'Item / Component', align: 'left', widthPct: 36 },
        { key: 'hsn', label: 'HSN', align: 'left', widthPct: 12, mono: true },
        { key: 'qty', label: 'Ord Qty', align: 'right', widthPct: 12, mono: true },
        { key: 'rate', label: 'Rate', align: 'right', widthPct: 16, mono: true },
        { key: 'total', label: 'Total', align: 'right', widthPct: 18, mono: true },
      ],
      rows: [
        {
          cells: {
            sl: 1,
            item: '[Ordered EV Component]',
            hsn: '8507',
            qty: '10 NOS',
            rate: 'Rs. 12,000.00',
            total: 'Rs. 1,20,000.00',
          },
        },
      ],
      totals: [
        { label: 'Subtotal', value: 'Rs. 1,20,000.00' },
        { label: 'Grand Total', value: 'Rs. 1,41,600.00', bold: true, accent: true, dividerBefore: true },
      ],
      showTerms: true,
      showCompanyStamp: true,
      signatures: ['Prepared By', 'Approved By (HQ)', `For ${legalName}`],
    },
    grn: {
      id: 'preview-grn',
      docType: 'grn',
      docTitle: 'GOODS RECEIPT NOTE (GRN)',
      docNumber: 'NM/GRN/PREVIEW',
      docDate: today,
      financialYear: '2026-27',
      status: 'QC Passed',
      copyLabel: 'STORE COPY',
      orientation: 'portrait',
      filenamePrefix: 'NOVAN_GRN',
      party: {
        heading: 'Received From Supplier',
        name: '[Supplier Name]',
        lines: ['[Invoice Ref / LR No.]'],
      },
      metaFields: [
        { label: 'PO Reference', value: '[PO Number]', mono: true },
        { label: 'Warehouse', value: '[Receiving Store]' },
        { label: 'Vehicle / LR No.', value: '[Transport Ref]' },
      ],
      columns: [
        { key: 'sl', label: '#', align: 'center', widthPct: 6 },
        { key: 'item', label: 'Material Description', align: 'left', widthPct: 34 },
        { key: 'recv', label: 'Received', align: 'right', widthPct: 15, mono: true },
        { key: 'acc', label: 'Accepted', align: 'right', widthPct: 15, mono: true },
        { key: 'rej', label: 'Rejected', align: 'right', widthPct: 15, mono: true },
        { key: 'dmg', label: 'Damaged', align: 'right', widthPct: 15, mono: true },
      ],
      rows: [
        {
          cells: { sl: 1, item: '[Received Component]', recv: '10', acc: '10', rej: '0', dmg: '0' },
        },
      ],
      showCompanyStamp: true,
      signatures: ['Store Keeper', 'QC Inspector', 'Authorised Signatory'],
    },
    dispatch_challan: {
      id: 'preview-dispatch',
      docType: 'outdoor_challan',
      docTitle: 'DISPATCH CHALLAN',
      docNumber: 'NM/DSP/PREVIEW',
      docDate: today,
      financialYear: '2026-27',
      status: 'READY FOR BILLING',
      copyLabel: 'TRANSPORTER COPY',
      orientation: 'portrait',
      filenamePrefix: 'NOVAN_DISPATCH_CHALLAN',
      party: {
        heading: 'Consignee (Dealer / Customer)',
        name: '[Dealer / Customer Name]',
        lines: ['[Delivery Location]'],
      },
      columns: [
        { key: 'sl', label: '#', align: 'center', widthPct: 6 },
        { key: 'model', label: 'Model / Colour', align: 'left', widthPct: 24 },
        { key: 'chassis', label: 'Chassis No.', align: 'left', widthPct: 20, mono: true },
        { key: 'motor', label: 'Motor No.', align: 'left', widthPct: 17, mono: true },
        { key: 'battery', label: 'Battery No.', align: 'left', widthPct: 17, mono: true },
        { key: 'charger', label: 'Charger No.', align: 'left', widthPct: 16, mono: true },
      ],
      rows: [
        {
          cells: {
            sl: 1,
            model: '[EV Model / Colour]',
            chassis: '[CHASSIS-ID]',
            motor: '[MOTOR-ID]',
            battery: '[BATTERY-ID]',
            charger: '[CHARGER-ID]',
          },
        },
      ],
      showCompanyStamp: true,
      signatures: ['Driver / Receiver', 'Store / Dispatch Officer', `For ${legalName}`],
    },
    service_job_card: {
      id: 'preview-jobcard',
      docType: 'service_job_card',
      docTitle: 'SERVICE JOB CARD',
      docNumber: 'NM/JOB/PREVIEW',
      docDate: today,
      financialYear: '2026-27',
      status: 'In Progress',
      orientation: 'portrait',
      filenamePrefix: 'NOVAN_JOB_CARD',
      party: {
        heading: 'Customer Details',
        name: '[Customer Name]',
        lines: ['[Customer Phone]'],
      },
      callout: {
        title: 'Customer Complaint & Inspection Notes',
        body: '[Reported issue, inspection findings, repair & replacement remarks]',
      },
      columns: [
        { key: 'sl', label: '#', align: 'center', widthPct: 6 },
        { key: 'part', label: 'Spare Part / Labour', align: 'left', widthPct: 48 },
        { key: 'qty', label: 'Qty', align: 'right', widthPct: 14, mono: true },
        { key: 'type', label: 'Claim Type', align: 'center', widthPct: 16 },
        { key: 'amt', label: 'Amount', align: 'right', widthPct: 16, mono: true },
      ],
      rows: [
        {
          cells: { sl: 1, part: '[Spare / Service Work]', qty: '1', type: 'Paid / Warranty', amt: 'Rs. 0.00' },
        },
      ],
      showCompanyStamp: true,
      signatures: ['Customer Signature', 'Technician', 'Service Manager'],
    },
    stock_statement: {
      id: 'preview-stock',
      docType: 'report',
      docTitle: 'STOCK STATEMENT REPORT',
      docNumber: 'NM/STK/PREVIEW',
      docDate: today,
      financialYear: '2026-27',
      orientation: 'landscape',
      filenamePrefix: 'NOVAN_STOCK_STATEMENT',
      columns: [
        { key: 'sl', label: '#', align: 'center', widthPct: 5 },
        { key: 'item', label: 'Product / Model', align: 'left', widthPct: 35 },
        { key: 'open', label: 'Opening', align: 'right', widthPct: 15, mono: true },
        { key: 'inw', label: 'Inward', align: 'right', widthPct: 15, mono: true },
        { key: 'outw', label: 'Outward', align: 'right', widthPct: 15, mono: true },
        { key: 'close', label: 'Closing', align: 'right', widthPct: 15, mono: true },
      ],
      rows: [
        {
          cells: { sl: 1, item: '[EV Model / Spare Part]', open: '12', inw: '8', outw: '5', close: '15' },
        },
      ],
      showCompanyStamp: true,
      signatures: ['Store Keeper', 'Verified By'],
    },
    payment_voucher: {
      id: 'preview-pv',
      docType: 'payment_voucher',
      docTitle: 'PAYMENT VOUCHER',
      docNumber: 'NM/PV/PREVIEW',
      docDate: today,
      financialYear: '2026-27',
      status: 'Approved',
      orientation: 'portrait',
      filenamePrefix: 'NOVAN_PAYMENT_VOUCHER',
      party: {
        heading: 'Paid To',
        name: '[Payee / Vendor Name]',
        lines: ['[Department / Ref Invoice]'],
      },
      columns: [
        { key: 'sl', label: '#', align: 'center', widthPct: 6 },
        { key: 'desc', label: 'Particulars', align: 'left', widthPct: 58 },
        { key: 'mode', label: 'Mode', align: 'center', widthPct: 16 },
        { key: 'amt', label: 'Amount', align: 'right', widthPct: 20, mono: true },
      ],
      rows: [
        {
          cells: { sl: 1, desc: '[Expense / Supplier Invoice Ref]', mode: 'Bank NEFT', amt: 'Rs. 25,000.00' },
        },
      ],
      totals: [
        { label: 'Total Paid', value: 'Rs. 25,000.00', bold: true, accent: true },
      ],
      amountInWords: '[Calculated automatically from voucher total]',
      showBankDetails: true,
      showCompanyStamp: true,
      signatures: ['Receiver Signature', 'Accountant', 'Authorised Signatory'],
    },
    dealer_ledger: {
      id: 'preview-dl',
      docType: 'dealer_statement',
      docTitle: 'DEALER LEDGER STATEMENT',
      docNumber: 'NM/DLR/PREVIEW',
      docDate: today,
      financialYear: '2026-27',
      orientation: 'portrait',
      filenamePrefix: 'NOVAN_DEALER_LEDGER',
      party: {
        heading: 'Dealer Account',
        name: '[Dealer Name]',
        lines: ['[Dealer Address & Credit Limit]'],
      },
      columns: [
        { key: 'date', label: 'Date', align: 'left', widthPct: 14, mono: true },
        { key: 'ref', label: 'Voucher / Ref', align: 'left', widthPct: 22, mono: true },
        { key: 'part', label: 'Particulars', align: 'left', widthPct: 28 },
        { key: 'dr', label: 'Debit', align: 'right', widthPct: 12, mono: true },
        { key: 'cr', label: 'Credit', align: 'right', widthPct: 12, mono: true },
        { key: 'bal', label: 'Balance', align: 'right', widthPct: 12, mono: true },
      ],
      rows: [
        {
          cells: { date: today, ref: '[INV-NO]', part: 'Sales Invoice', dr: 'Rs. 57,750.00', cr: '-', bal: 'Rs. 57,750.00 Dr' },
        },
      ],
      showTerms: true,
      showCompanyStamp: true,
      signatures: ['Accountant', `For ${legalName}`],
    },
  };
}
