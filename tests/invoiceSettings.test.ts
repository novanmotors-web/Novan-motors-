import { describe, expect, it } from 'vitest';
import {
  buildSampleDocumentsMap,
  buildSampleTaxInvoiceDocument,
  DEFAULT_INVOICE_SETTINGS,
  fontFamilyCss,
  formatDocumentNumberPreview,
  invoiceSettingsDocId,
  PREVIEW_SAMPLE_LABELS,
  resolveCompanyDocumentIdentity,
  resolveInvoiceSettings,
  sanitizeHexColor,
  sanitizeInvoiceSettings,
  sanitizeSafeImageUrl,
} from '../src/lib/invoiceSettings.ts';
import type { Company } from '../src/types/erp.ts';

describe('invoiceSettings', () => {
  it('defines the NOVAN MOTORS global corporate reference palette by default', () => {
    expect(DEFAULT_INVOICE_SETTINGS.primaryColor).toBe('#812238');
    expect(DEFAULT_INVOICE_SETTINGS.secondaryColor).toBe('#F4F6F9');
    expect(DEFAULT_INVOICE_SETTINGS.accentColor).toBe('#9CA3AF');
    expect(DEFAULT_INVOICE_SETTINGS.borderColor).toBe('#C8CDD4');
    expect(DEFAULT_INVOICE_SETTINGS.textColor).toBe('#171717');
    expect(DEFAULT_INVOICE_SETTINGS.headerLayout).toBe('standard');
    expect(DEFAULT_INVOICE_SETTINGS.footerLayout).toBe('standard');
    expect(DEFAULT_INVOICE_SETTINGS.defaultPaperOrientation).toBe('portrait');
  });

  it('creates valid global and branch-scoped document IDs', () => {
    expect(invoiceSettingsDocId('comp_1')).toBe('comp_1__global');
    expect(invoiceSettingsDocId('comp_1', '')).toBe('comp_1__global');
    expect(invoiceSettingsDocId('comp_1', 'branch-01')).toBe('comp_1__branch-01');
    expect(invoiceSettingsDocId('comp_1', 'br / 02!')).toBe('comp_1__br02');
  });

  it('sanitizes 3/6 digit hex colors and falls back safely', () => {
    expect(sanitizeHexColor('#812238', '#000000')).toBe('#812238');
    expect(sanitizeHexColor('#f0a', '#000000')).toBe('#FF00AA');
    expect(sanitizeHexColor('red; background:url(x)', '#812238')).toBe('#812238');
    expect(sanitizeHexColor('', '#812238')).toBe('#812238');
  });

  it('sanitizes image URLs strictly and rejects javascript: URLs', () => {
    expect(sanitizeSafeImageUrl('https://cdn.example.com/logo.png')).toBe(
      'https://cdn.example.com/logo.png',
    );
    expect(sanitizeSafeImageUrl('/assets/aistudio/logo.png')).toBe('/assets/aistudio/logo.png');
    expect(sanitizeSafeImageUrl('data:image/png;base64,iVBORw0KGgo=')).toBe(
      'data:image/png;base64,iVBORw0KGgo=',
    );
    expect(sanitizeSafeImageUrl('javascript:alert(1)')).toBe('');
    expect(sanitizeSafeImageUrl('vbscript:msgbox(1)')).toBe('');
    expect(sanitizeSafeImageUrl('ftp://example.com/logo.png')).toBe('');
  });

  it('formats document number previews using PREFIX, FY, and SEQ tokens', () => {
    expect(formatDocumentNumberPreview('NM/INV/', '{PREFIX}{SEQ}', '2026-27', 7)).toBe(
      'NM/INV/0007',
    );
    expect(formatDocumentNumberPreview('NM/PO/', '{PREFIX}{FY}/{SEQ}', '2026-27', 42)).toBe(
      'NM/PO/2026-27/0042',
    );
    expect(formatDocumentNumberPreview('', '', '2026-27', 0)).toBe('NM/INV/0001');
  });

  it('clamps fontSizeScale and enforces allowed fonts and layouts', () => {
    const res = sanitizeInvoiceSettings({
      fontSizeScale: 5,
      fontFamily: 'Comic Sans' as unknown as 'Inter',
      headerLayout: 'invalid' as unknown as 'standard',
      footerLayout: 'invalid' as unknown as 'standard',
      defaultPaperOrientation: 'diagonal' as unknown as 'portrait',
      primaryColor: 'invalid',
      accentColor: 'bad',
      logoUrlOverride: 'javascript:alert(1)',
      invoiceTitle: 'TAX & RETAIL INVOICE',
    });
    expect(res.fontSizeScale).toBe(1.25);
    expect(res.fontFamily).toBe('Inter');
    expect(res.headerLayout).toBe('standard');
    expect(res.footerLayout).toBe('standard');
    expect(res.defaultPaperOrientation).toBe('portrait');
    expect(res.primaryColor).toBe(DEFAULT_INVOICE_SETTINGS.primaryColor);
    expect(res.accentColor).toBe(DEFAULT_INVOICE_SETTINGS.accentColor);
    expect(res.logoUrlOverride).toBe('');
    expect(res.invoiceTitle).toBe('TAX & RETAIL INVOICE');

    const low = sanitizeInvoiceSettings({
      fontSizeScale: 0.2,
      fontFamily: 'Poppins',
      headerLayout: 'centered',
      footerLayout: 'detailed',
      defaultPaperOrientation: 'landscape',
    });
    expect(low.fontSizeScale).toBe(0.8);
    expect(low.fontFamily).toBe('Poppins');
    expect(low.headerLayout).toBe('centered');
    expect(low.footerLayout).toBe('detailed');
    expect(low.defaultPaperOrientation).toBe('landscape');
  });

  it('respects saved > company > default precedence', () => {
    const company: Company = {
      id: 'c1',
      name: 'Novan Motors Pvt Ltd',
      legalName: 'Novan Motors Pvt Ltd',
      businessType: 'EV Manufacturing & Dealership',
      country: 'India',
      currency: 'INR',
      logoUrl: '',
      logoWidth: 120,
      logoHeight: 120,
      address: 'Gurap',
      city: 'Hooghly',
      state: 'West Bengal',
      stateCode: '19',
      pincode: '712149',
      gstin: '19AAACN8488D1Z2',
      pan: 'AAACN8488D',
      phone: '+91 9876543210',
      email: 'contact@novanmotors.com',
      website: 'www.novanmotors.com',
      bankName: '',
      bankAccountNumber: '',
      bankIfsc: '',
      bankBranch: '',
      invoiceTerms: 'Company Terms',
      invoicePrefix: 'NM/INV/',
      allowNegativeStock: false,
      defaultLanguage: 'en',
      invoiceAccentColor: '#1E3A5F',
      invoiceHeaderBg: '#F1F5F9',
      invoiceShowBank: false,
      invoiceShowStamp: true,
      invoiceShowSerials: false,
      invoiceFooterNote: 'Company Footer',
      status: 'active',
      createdAt: '',
      updatedAt: '',
      createdBy: 'u1',
      updatedBy: 'u1',
    };

    const fromCompanyOnly = resolveInvoiceSettings(null, company);
    expect(fromCompanyOnly.primaryColor).toBe('#1E3A5F');
    expect(fromCompanyOnly.showBankDetailsBox).toBe(false);
    expect(fromCompanyOnly.showSupplySerialsGrid).toBe(false);
    expect(fromCompanyOnly.footerNote).toBe('Company Footer');
    expect(fromCompanyOnly.defaultTermsText).toBe('Company Terms');
    expect(fromCompanyOnly.signatoryText).toBe('For Novan Motors Pvt Ltd (Authorised Signatory)');

    const fromSaved = resolveInvoiceSettings(
      {
        primaryColor: '#812238',
        showBankDetailsBox: true,
        companyCin: 'U50100WB2026PTC048821',
      },
      company,
    );
    expect(fromSaved.primaryColor).toBe('#812238');
    expect(fromSaved.showBankDetailsBox).toBe(true);
    expect(fromSaved.companyCin).toBe('U50100WB2026PTC048821');
    expect(fromSaved.footerNote).toBe('Company Footer');
  });

  it('resolves Company Master identity without fabricating hardcoded GSTIN/PAN/address', () => {
    const emptyIdentity = resolveCompanyDocumentIdentity(null, DEFAULT_INVOICE_SETTINGS);
    expect(emptyIdentity.gstin).toBe('');
    expect(emptyIdentity.pan).toBe('');
    expect(emptyIdentity.address).toBe('');
    expect(emptyIdentity.bankAccount).toBe('');

    const company: Company = {
      id: 'c2',
      name: 'Novan Motors',
      legalName: 'Novan Motors Pvt Ltd',
      businessType: 'EV',
      country: 'India',
      currency: 'INR',
      logoUrl: 'https://example.com/company-logo.png',
      logoWidth: 120,
      logoHeight: 120,
      address: 'Main Road',
      city: 'Hooghly',
      state: 'West Bengal',
      stateCode: '19',
      pincode: '712149',
      gstin: '19TESTG0000A1Z1',
      pan: 'TESTG0000A',
      phone: '9000000000',
      email: 'info@example.com',
      website: 'example.com',
      bankName: 'SBI',
      bankAccountNumber: '123456',
      bankIfsc: 'SBIN0001234',
      bankBranch: 'Hooghly',
      invoiceTerms: 'Master terms.',
      invoicePrefix: 'NM/FY/',
      allowNegativeStock: false,
      defaultLanguage: 'en',
      status: 'active',
      createdAt: '',
      updatedAt: '',
      createdBy: 'u1',
      updatedBy: 'u1',
    };

    const resolved = resolveCompanyDocumentIdentity(company, {
      ...DEFAULT_INVOICE_SETTINGS,
      logoUrlOverride: 'https://example.com/override-logo.png',
      invoicePrefixOverride: 'NM/ALT/',
    });
    expect(resolved.logoUrl).toBe('https://example.com/override-logo.png');
    expect(resolved.gstin).toBe('19TESTG0000A1Z1');
    expect(resolved.pan).toBe('TESTG0000A');
    expect(resolved.address).toBe('Main Road, Hooghly, West Bengal, 712149');
    expect(resolved.stateLabel).toBe('West Bengal (Code: 19)');
    expect(resolved.invoicePrefix).toBe('NM/ALT/');
    expect(resolved.bankName).toBe('SBI');
  });

  it('maps all allowed fonts cleanly', () => {
    expect(fontFamilyCss('Inter')).toMatch(/^'Inter'/);
    expect(fontFamilyCss('Roboto')).toMatch(/^'Roboto'/);
    expect(fontFamilyCss('Poppins')).toMatch(/^'Poppins'/);
    expect(fontFamilyCss('Public Sans')).toMatch(/^'Public Sans'/);
  });

  it('provides structured invoiceDetails on sample Tax Invoice document', () => {
    const sample = buildSampleTaxInvoiceDocument(null);
    expect(sample.docType).toBe('sales_invoice');
    expect(sample.invoiceDetails?.placeOfSupply).toBeTruthy();
    expect(sample.invoiceDetails?.vehicleSerials).toBeTruthy();
    expect(sample.rows.length).toBe(1);
    expect(sample.gstSummary?.length).toBe(1);
  });

  it('builds all 8 module preview skeletons including landscape stock statement', () => {
    const map = buildSampleDocumentsMap(null);
    const keys = PREVIEW_SAMPLE_LABELS.map((item) => item.key);
    expect(keys.length).toBe(8);
    for (const key of keys) {
      expect(map[key]).toBeDefined();
      expect(map[key].docTitle).toBeTruthy();
      expect(map[key].rows.length).toBeGreaterThan(0);
    }
    expect(map.stock_statement.orientation).toBe('landscape');
    expect(map.tax_invoice.orientation).toBe('portrait');
  });
});
