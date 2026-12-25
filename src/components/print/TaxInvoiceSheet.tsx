import React from 'react';
import {
  Building2,
  CheckCircle2,
  ClipboardList,
  GitBranch,
  MapPin,
  Package,
  Truck,
  Warehouse as WarehouseIcon,
} from 'lucide-react';
import type { Company } from '../../types/erp.ts';
import type { PrintableDocument } from '../../types/printDocument.ts';
import {
  fontFamilyCss,
  resolveCompanyDocumentIdentity,
  type EditableInvoiceSettings,
} from '../../lib/invoiceSettings.ts';
import { BrandLogo } from '../common/BrandLogo.tsx';

interface EditableTextProps {
  value: string;
  placeholder?: string;
  editMode?: boolean;
  multiline?: boolean;
  className?: string;
  style?: React.CSSProperties;
  onChange?: (val: string) => void;
}

const InlineField: React.FC<EditableTextProps> = ({
  value,
  placeholder,
  editMode,
  multiline,
  className = '',
  style,
  onChange,
}) => {
  if (!editMode || !onChange) {
    return (
      <span className={className} style={style}>
        {value || placeholder || ''}
      </span>
    );
  }
  if (multiline) {
    return (
      <textarea
        rows={2}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className={`no-print-outline w-full bg-amber-50/70 border border-dashed border-[#D4AF75] rounded px-1 py-0.5 focus:outline-none focus:bg-white focus:border-[#6D1A2B] resize-y ${className}`}
        style={style}
      />
    );
  }
  return (
    <input
      type="text"
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      className={`no-print-outline bg-amber-50/70 border border-dashed border-[#D4AF75] rounded px-1 py-0 focus:outline-none focus:bg-white focus:border-[#6D1A2B] ${className}`}
      style={{
        ...style,
        width: `${Math.max(10, Math.min(48, (value || placeholder || '').length + 2))}ch`,
        maxWidth: '100%',
      }}
    />
  );
};

export interface TaxInvoiceSheetProps {
  doc: PrintableDocument;
  company?: Company | null;
  settings: EditableInvoiceSettings;
  layout?: 'a4' | 'compact' | 'thermal';
  copyLabel?: string;
  showPageGuides?: boolean;
  editMode?: boolean;
  onSettingChange?: <K extends keyof EditableInvoiceSettings>(
    key: K,
    value: EditableInvoiceSettings[K],
  ) => void;
  onSerialOverrideChange?: (value: string) => void;
  serialOverride?: string;
  pageNumber?: number;
  totalPages?: number;
}

export const TaxInvoiceSheet: React.FC<TaxInvoiceSheetProps> = ({
  doc,
  company,
  settings,
  layout = 'a4',
  copyLabel,
  showPageGuides = true,
  editMode = false,
  onSettingChange,
  onSerialOverrideChange,
  serialOverride,
  pageNumber = 1,
  totalPages = 1,
}) => {
  const isThermal = layout === 'thermal';
  const isCompact = layout === 'compact';

  const primary = settings.primaryColor;
  const secondary = settings.secondaryColor;
  const accent = settings.accentColor || '#9CA3AF';
  const border = settings.borderColor;
  const text = settings.textColor;
  const muted = settings.mutedTextColor;
  const showIcons = settings.showSectionIcons;
  const fontScale = settings.fontSizeScale || 1;
  const baseFontPx = (isThermal ? 9.5 : isCompact ? 10 : 11) * fontScale;
  const headerLayout = settings.headerLayout || 'standard';
  const footerLayout = settings.footerLayout || 'standard';

  const identity = resolveCompanyDocumentIdentity(company, settings, doc.extraTerms);
  const baseCompanyName = identity.baseCompanyName;
  const displayCompanyName = identity.displayCompanyName;
  const displayAddress = identity.address;
  const displayState = identity.stateLabel;
  const displayGstin = identity.gstin;
  const displayPan = identity.pan;
  const displayPhone = identity.phone;
  const displayEmail = identity.email;
  const displayWebsite = identity.website;

  const bankName = identity.bankName || 'Not configured';
  const bankAcc = identity.bankAccount || 'Not configured';
  const bankIfsc = identity.bankIfsc || '-';
  const bankBranch = identity.bankBranch || '';

  const activeCopy = copyLabel ?? settings.copyLabel ?? doc.copyLabel;
  const displayTerms = identity.termsText;

  const details = doc.invoiceDetails;
  const placeOfSupply = details?.placeOfSupply || doc.secondaryParty?.state || '—';
  const supplyType =
    details?.supplyType ||
    (details?.isInterState ? 'Inter-State (IGST)' : 'Intra-State (CGST + SGST)');
  const invoiceStatus = details?.invoiceStatus || doc.status || 'Issued';
  const branchName = details?.branchName || 'Main Branch';
  const warehouseName = details?.warehouseName || 'Main Warehouse';
  const vehicleSerials =
    serialOverride !== undefined ? serialOverride : details?.vehicleSerials || '';

  const hasIgstInSummary = doc.gstSummary?.some(
    (g) => g.igstAmount && g.igstAmount !== '₹0.00' && g.igstAmount !== 'Rs. 0.00',
  );

  const visibleColumns = doc.columns.filter((c) => {
    if (isThermal && c.hideThermal) return false;
    if (isCompact && c.hideCompact) return false;
    return true;
  });

  const isPaidStatus = /paid|settled|completed|posted|approved/i.test(invoiceStatus);

  const sheetWidthClass = isThermal ? 'w-[80mm] max-w-full' : 'w-[210mm]';
  const sheetMinHeightClass = isThermal ? 'min-h-[120mm]' : 'min-h-[297mm]';
  const sheetPaddingClass = isThermal ? 'p-[4mm]' : 'p-[11mm]';

  const setField =
    <K extends keyof EditableInvoiceSettings>(key: K) =>
    (val: string) => {
      onSettingChange?.(key, val as EditableInvoiceSettings[K]);
    };

  return (
    <div
      id="novan-preview-sheet"
      data-paper={isThermal ? 'thermal80' : 'A4-portrait'}
      className={`novan-sheet relative bg-white mx-auto ${sheetWidthClass} ${sheetMinHeightClass} ${sheetPaddingClass} leading-snug ${
        showPageGuides
          ? 'shadow-[0_24px_60px_-20px_rgba(32,4,13,0.45),0_2px_8px_rgba(32,4,13,0.12)] ring-1 ring-[#D4AF75]/35'
          : ''
      }`}
      style={
        {
          fontFamily: fontFamilyCss(settings.fontFamily),
          fontSize: `${baseFontPx}px`,
          color: text,
          '--doc-primary': primary,
          '--doc-accent': accent,
          '--doc-border': border,
          '--doc-bg': secondary,
        } as React.CSSProperties
      }
    >
      {/* Visual A4 margin guide box on screen only (never prints) */}
      {showPageGuides && !isThermal && (
        <div
          aria-hidden="true"
          className="no-print pointer-events-none absolute inset-[11mm] border border-dashed border-[#D4AF75]/40"
        />
      )}

      {editMode && (
        <div className="no-print mb-2 px-2.5 py-1.5 rounded-md bg-amber-50 border border-amber-300 text-[10px] text-amber-900 font-medium flex items-center justify-between gap-2">
          <span>Edit Mode Active — Click any dashed field on the invoice to edit text directly.</span>
          <span className="font-semibold text-[#6D1A2B]">Changes apply live</span>
        </div>
      )}

      <div className="novan-sheet-inner relative z-[1] flex flex-col justify-between min-h-full">
        <div>
          {/* ================ 1. HEADER & BRAND IDENTITY ================ */}
          <header
            className={`flex ${
              isThermal || headerLayout === 'centered'
                ? 'flex-col items-center text-center gap-2.5'
                : 'items-start justify-between gap-4'
            } ${headerLayout === 'compact' ? 'pb-2' : 'pb-3'}`}
          >
            {/* Left: 3D Metallic Logo + Subtitle */}
            <div className={`flex flex-col ${isThermal || headerLayout === 'centered' ? 'items-center' : 'items-start'} min-w-0`}>
              <div className={`flex items-center gap-3 ${headerLayout === 'centered' ? 'flex-col text-center' : ''}`}>
                <BrandLogo
                  src={identity.logoUrl}
                  width={isThermal ? 52 : headerLayout === 'compact' ? 58 : 76}
                  height={isThermal ? 52 : headerLayout === 'compact' ? 58 : 76}
                  className="rounded-full bg-white"
                />
                <div className="min-w-0">
                  <div
                    className="font-extrabold tracking-tight leading-none"
                    style={{
                      fontSize: `${(isThermal ? 18 : 26) * fontScale}px`,
                      color: primary,
                    }}
                  >
                    {baseCompanyName.toUpperCase()}
                  </div>
                  <div
                    className="font-bold tracking-[0.06em] uppercase mt-1"
                    style={{
                      fontSize: `${(isThermal ? 8 : 9.5) * fontScale}px`,
                      color: primary,
                    }}
                  >
                    <InlineField
                      value={settings.brandSubtitle}
                      placeholder="AUTHORISED DEALER HIE MOTORS"
                      editMode={editMode}
                      onChange={setField('brandSubtitle')}
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Right: TAX INVOICE Ribbon + Copy Label + Doc Meta */}
            <div className={`${isThermal ? 'w-full text-center' : 'text-right shrink-0 min-w-[205px]'}`}>
              <div
                className="inline-block text-white px-4 py-1.5 rounded-md font-extrabold uppercase tracking-[0.05em] print-color-exact"
                style={{
                  backgroundColor: primary,
                  fontSize: `${(isThermal ? 13 : 16) * fontScale}px`,
                }}
              >
                <InlineField
                  value={settings.invoiceTitle}
                  placeholder="TAX INVOICE"
                  editMode={editMode}
                  onChange={setField('invoiceTitle')}
                  className={editMode ? '!text-slate-900 !bg-white/95' : ''}
                />
              </div>

              <div
                className="font-bold tracking-[0.05em] uppercase mt-1.5"
                style={{ color: primary, fontSize: `${9.2 * fontScale}px` }}
              >
                <InlineField
                  value={activeCopy || ''}
                  placeholder="ORIGINAL FOR RECIPIENT"
                  editMode={editMode}
                  onChange={setField('copyLabel')}
                />
              </div>

              <div
                className="mt-1.5 space-y-0.5 font-mono-tabular"
                style={{ fontSize: `${10 * fontScale}px` }}
              >
                <div className="flex items-center justify-between gap-4">
                  <span className="font-sans" style={{ color: muted }}>
                    Doc No.:
                  </span>
                  <span className="font-bold" style={{ color: text }}>
                    {doc.docNumber || '—'}
                  </span>
                </div>
                {settings.showDateAndFy && (
                  <>
                    <div className="flex items-center justify-between gap-4">
                      <span className="font-sans" style={{ color: muted }}>
                        Date:
                      </span>
                      <span className="font-semibold" style={{ color: text }}>
                        {doc.docDate || '—'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-4">
                      <span className="font-sans" style={{ color: muted }}>
                        FY:
                      </span>
                      <span className="font-semibold" style={{ color: text }}>
                        {doc.financialYear}
                      </span>
                    </div>
                  </>
                )}
                {settings.showDocStatusBadge && doc.status && (
                  <div className="flex items-center justify-between gap-4">
                    <span className="font-sans" style={{ color: muted }}>
                      Status:
                    </span>
                    <span className="font-bold uppercase" style={{ color: primary }}>
                      {doc.status}
                    </span>
                  </div>
                )}
              </div>
            </div>
          </header>

          {/* Double Horizontal Accent Line (Deep Maroon + Silver/Metallic Grey) */}
          <div className="space-y-[2.5px] mb-3.5" aria-hidden="true">
            <div className="h-[2.5px] w-full print-color-exact" style={{ backgroundColor: primary }} />
            <div className="h-[1px] w-full print-color-exact" style={{ backgroundColor: accent }} />
          </div>

          {/* ================ 2. COMPANY DETAILS CARD (FULL-WIDTH) ================ */}
          {settings.showCompanyDetailsBox && (
            <section
              className="rounded-lg px-3.5 py-2.5 mb-3 print-avoid-break print-color-exact"
              style={{
                backgroundColor: secondary,
                border: `1px solid ${border}`,
              }}
            >
              <div
                className="flex items-center gap-1.5 font-bold uppercase tracking-wider mb-1"
                style={{ color: primary, fontSize: `${9.2 * fontScale}px` }}
              >
                {showIcons && <Building2 className="w-3.5 h-3.5 shrink-0" />}
                <InlineField
                  value={settings.companyDetailsHeading}
                  placeholder="COMPANY DETAILS:"
                  editMode={editMode}
                  onChange={setField('companyDetailsHeading')}
                />
              </div>

              <div className="font-bold" style={{ fontSize: `${12 * fontScale}px`, color: text }}>
                <InlineField
                  value={settings.companyNameOverride || displayCompanyName}
                  placeholder="Novan Motors (Authorised Dealer: HIE MOTORS)"
                  editMode={editMode}
                  onChange={setField('companyNameOverride')}
                />
              </div>

              <div className="space-y-0.5 mt-0.5" style={{ fontSize: `${9.8 * fontScale}px`, color: text }}>
                {(displayAddress || editMode) && (
                  <div>
                    <InlineField
                      value={settings.companyAddressOverride || displayAddress}
                      placeholder="Full Registered Address"
                      editMode={editMode}
                      onChange={setField('companyAddressOverride')}
                    />
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-x-2">
                  {(displayGstin || editMode) && (
                    <span>
                      GSTIN:{' '}
                      <InlineField
                        value={settings.companyGstinOverride || displayGstin}
                        placeholder="GSTIN"
                        editMode={editMode}
                        onChange={setField('companyGstinOverride')}
                        className="font-mono-tabular"
                      />
                    </span>
                  )}
                  {(displayGstin || editMode) && (displayState || editMode) && <span>|</span>}
                  {(displayState || editMode) && (
                    <span>
                      State:{' '}
                      <InlineField
                        value={settings.companyStateOverride || displayState}
                        placeholder="West Bengal (Code: 19)"
                        editMode={editMode}
                        onChange={setField('companyStateOverride')}
                      />
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-x-2">
                  {(displayPhone || editMode) && (
                    <span>
                      Phone:{' '}
                      <InlineField
                        value={settings.companyPhoneOverride || displayPhone}
                        placeholder="+91 ..."
                        editMode={editMode}
                        onChange={setField('companyPhoneOverride')}
                        className="font-mono-tabular"
                      />
                    </span>
                  )}
                  {(displayPhone || editMode) && (displayEmail || editMode) && <span>|</span>}
                  {(displayEmail || editMode) && (
                    <span>
                      Email:{' '}
                      <InlineField
                        value={settings.companyEmailOverride || displayEmail}
                        placeholder="contact@novanmotors.com"
                        editMode={editMode}
                        onChange={setField('companyEmailOverride')}
                      />
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-x-2">
                  {(displayWebsite || editMode) && (
                    <span>
                      Website:{' '}
                      <InlineField
                        value={settings.companyWebsiteOverride || displayWebsite}
                        placeholder="www.novanmotors.com"
                        editMode={editMode}
                        onChange={setField('companyWebsiteOverride')}
                      />
                    </span>
                  )}
                  {(displayPan || editMode) && (
                    <>
                      {(displayWebsite || editMode) && <span>|</span>}
                      <span>
                        PAN:{' '}
                        <InlineField
                          value={settings.companyPanOverride || displayPan}
                          placeholder="PAN"
                          editMode={editMode}
                          onChange={setField('companyPanOverride')}
                          className="font-mono-tabular"
                        />
                      </span>
                    </>
                  )}
                  {(settings.companyCin || editMode) && (
                    <>
                      <span>|</span>
                      <span>
                        CIN:{' '}
                        <InlineField
                          value={settings.companyCin}
                          placeholder="CIN Number"
                          editMode={editMode}
                          onChange={setField('companyCin')}
                          className="font-mono-tabular"
                        />
                      </span>
                    </>
                  )}
                </div>

                {(settings.companyTradeLicense || settings.companyTimings || editMode) && (
                  <div className="flex flex-wrap items-center gap-x-2">
                    {(settings.companyTradeLicense || editMode) && (
                      <span>
                        Trade License No.:{' '}
                        <InlineField
                          value={settings.companyTradeLicense}
                          placeholder="Trade License No."
                          editMode={editMode}
                          onChange={setField('companyTradeLicense')}
                          className="font-mono-tabular"
                        />
                      </span>
                    )}
                    {(settings.companyTradeLicense || editMode) &&
                      (settings.companyTimings || editMode) && <span>|</span>}
                    {(settings.companyTimings || editMode) && (
                      <span>
                        Timings:{' '}
                        <InlineField
                          value={settings.companyTimings}
                          placeholder="09:30 AM - 08:00 PM"
                          editMode={editMode}
                          onChange={setField('companyTimings')}
                        />
                      </span>
                    )}
                  </div>
                )}

                {(settings.companyTagline || editMode) && (
                  <div style={{ color: muted }}>
                    <InlineField
                      value={settings.companyTagline}
                      placeholder="Authorised Sales, Service & Spares of Electric Two-Wheelers"
                      editMode={editMode}
                      onChange={setField('companyTagline')}
                    />
                  </div>
                )}
              </div>
            </section>
          )}

          {/* ================ 3. CUSTOMER & SHIPPING CARDS (2-COL) ================ */}
          {(doc.party || doc.secondaryParty) && (
            <section
              className={`grid gap-3 mb-3 print-avoid-break ${
                !isThermal && doc.party && doc.secondaryParty ? 'grid-cols-2' : 'grid-cols-1'
              }`}
            >
              {doc.party && (
                <div
                  className="rounded-lg px-3.5 py-2.5 print-color-exact"
                  style={{
                    backgroundColor: secondary,
                    border: `1px solid ${border}`,
                  }}
                >
                  <div
                    className="flex items-center gap-1.5 font-bold uppercase tracking-wider"
                    style={{ color: primary, fontSize: `${9 * fontScale}px` }}
                  >
                    {showIcons && <ClipboardList className="w-3.5 h-3.5 shrink-0" />}
                    <InlineField
                      value={settings.billedToHeading}
                      placeholder="BILLED TO (CUSTOMER)"
                      editMode={editMode}
                      onChange={setField('billedToHeading')}
                    />
                  </div>
                  <div className="font-bold mt-1" style={{ fontSize: `${12 * fontScale}px`, color: text }}>
                    {doc.party.name || '—'}
                  </div>
                  {doc.party.lines.filter(Boolean).map((line, idx) => (
                    <div key={idx} className="mt-0.5" style={{ fontSize: `${9.8 * fontScale}px`, color: text }}>
                      {line}
                    </div>
                  ))}
                  <div
                    className="flex flex-wrap gap-x-3 gap-y-0.5 mt-1"
                    style={{ fontSize: `${9.5 * fontScale}px`, color: text }}
                  >
                    {doc.party.gstin && <span>GSTIN: {doc.party.gstin}</span>}
                    {doc.party.phone && <span>Ph: {doc.party.phone}</span>}
                  </div>
                </div>
              )}

              {doc.secondaryParty && (
                <div
                  className={`rounded-lg px-3.5 py-2.5 print-color-exact ${
                    !isThermal && doc.party ? 'text-right' : ''
                  }`}
                  style={{
                    backgroundColor: secondary,
                    border: `1px solid ${border}`,
                  }}
                >
                  <div
                    className={`flex items-center gap-1.5 font-bold uppercase tracking-wider ${
                      !isThermal && doc.party ? 'justify-end' : ''
                    }`}
                    style={{ color: primary, fontSize: `${9 * fontScale}px` }}
                  >
                    {showIcons && <Truck className="w-3.5 h-3.5 shrink-0" />}
                    <InlineField
                      value={settings.shippedToHeading}
                      placeholder="SHIPPED / DELIVERED TO"
                      editMode={editMode}
                      onChange={setField('shippedToHeading')}
                    />
                  </div>
                  <div className="font-bold mt-1" style={{ fontSize: `${12 * fontScale}px`, color: text }}>
                    {doc.secondaryParty.name || '—'}
                  </div>
                  {doc.secondaryParty.lines.filter(Boolean).map((line, idx) => (
                    <div key={idx} className="mt-0.5" style={{ fontSize: `${9.8 * fontScale}px`, color: text }}>
                      {line}
                    </div>
                  ))}
                  {doc.secondaryParty.state && (
                    <div className="mt-0.5" style={{ fontSize: `${9.5 * fontScale}px`, color: text }}>
                      State: {doc.secondaryParty.state}
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          {/* ================ 4. SUPPLY, BRANCH & VEHICLE SERIALS (2×3 GRID) ================ */}
          {settings.showSupplySerialsGrid && !isThermal && (
            <section
              className="rounded-lg px-3.5 py-2.5 mb-3 print-avoid-break print-color-exact"
              style={{
                backgroundColor: '#FFFFFF',
                border: `1px solid ${border}`,
              }}
            >
              <div className="grid grid-cols-3 gap-x-4 gap-y-2.5">
                {/* Row 1 */}
                <div>
                  <div
                    className="flex items-center gap-1 font-bold uppercase tracking-wider"
                    style={{ color: primary, fontSize: `${8.2 * fontScale}px` }}
                  >
                    {showIcons && <MapPin className="w-3 h-3 shrink-0" />}
                    <InlineField
                      value={settings.placeOfSupplyLabel}
                      placeholder="PLACE OF SUPPLY"
                      editMode={editMode}
                      onChange={setField('placeOfSupplyLabel')}
                    />
                  </div>
                  <div className="font-semibold mt-0.5" style={{ fontSize: `${9.8 * fontScale}px` }}>
                    {placeOfSupply}
                  </div>
                </div>

                <div>
                  <div
                    className="flex items-center gap-1 font-bold uppercase tracking-wider"
                    style={{ color: primary, fontSize: `${8.2 * fontScale}px` }}
                  >
                    {showIcons && <Package className="w-3 h-3 shrink-0" />}
                    <InlineField
                      value={settings.supplyTypeLabel}
                      placeholder="SUPPLY TYPE"
                      editMode={editMode}
                      onChange={setField('supplyTypeLabel')}
                    />
                  </div>
                  <div className="font-semibold mt-0.5" style={{ fontSize: `${9.8 * fontScale}px` }}>
                    {supplyType}
                  </div>
                </div>

                <div>
                  <div
                    className="flex items-center gap-1 font-bold uppercase tracking-wider"
                    style={{ color: primary, fontSize: `${8.2 * fontScale}px` }}
                  >
                    {showIcons && (
                      <CheckCircle2
                        className="w-3 h-3 shrink-0"
                        style={{ color: isPaidStatus ? '#15803D' : primary }}
                      />
                    )}
                    <InlineField
                      value={settings.invoiceStatusLabel}
                      placeholder="INVOICE STATUS"
                      editMode={editMode}
                      onChange={setField('invoiceStatusLabel')}
                    />
                  </div>
                  <div className="mt-0.5">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wide ${
                        isPaidStatus
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : 'bg-amber-50 text-amber-800 border border-amber-200'
                      }`}
                    >
                      {showIcons && isPaidStatus && <CheckCircle2 className="w-2.5 h-2.5" />}
                      {invoiceStatus}
                    </span>
                  </div>
                </div>

                {/* Row 2 */}
                <div className="pt-2 border-t" style={{ borderColor: border }}>
                  <div
                    className="flex items-center gap-1 font-bold uppercase tracking-wider"
                    style={{ color: primary, fontSize: `${8.2 * fontScale}px` }}
                  >
                    {showIcons && <GitBranch className="w-3 h-3 shrink-0" />}
                    <InlineField
                      value={settings.branchLabel}
                      placeholder="BRANCH"
                      editMode={editMode}
                      onChange={setField('branchLabel')}
                    />
                  </div>
                  <div className="font-semibold mt-0.5" style={{ fontSize: `${9.8 * fontScale}px` }}>
                    {branchName}
                  </div>
                </div>

                <div className="pt-2 border-t" style={{ borderColor: border }}>
                  <div
                    className="flex items-center gap-1 font-bold uppercase tracking-wider"
                    style={{ color: primary, fontSize: `${8.2 * fontScale}px` }}
                  >
                    {showIcons && <WarehouseIcon className="w-3 h-3 shrink-0" />}
                    <InlineField
                      value={settings.warehouseLabel}
                      placeholder="DISPATCH WAREHOUSE"
                      editMode={editMode}
                      onChange={setField('warehouseLabel')}
                    />
                  </div>
                  <div className="font-semibold mt-0.5" style={{ fontSize: `${9.8 * fontScale}px` }}>
                    {warehouseName}
                  </div>
                </div>

                <div className="pt-2 border-t" style={{ borderColor: border }}>
                  <div
                    className="font-bold uppercase tracking-wider"
                    style={{ color: primary, fontSize: `${7.8 * fontScale}px` }}
                  >
                    <InlineField
                      value={settings.serialsLabel}
                      placeholder="VEHICLE SERIALS (CHASSIS / MOTOR / CTRL / BAT / CHG)"
                      editMode={editMode}
                      onChange={setField('serialsLabel')}
                    />
                  </div>
                  <div
                    className="font-mono-tabular font-semibold mt-0.5 whitespace-pre-wrap break-words"
                    style={{ fontSize: `${8.5 * fontScale}px`, color: text }}
                  >
                    {editMode && onSerialOverrideChange ? (
                      <textarea
                        rows={2}
                        value={vehicleSerials}
                        placeholder="Chassis / Motor / Ctrl / Bat / Chg serials..."
                        onChange={(e) => onSerialOverrideChange(e.target.value)}
                        className="w-full bg-amber-50/70 border border-dashed border-[#D4AF75] rounded px-1 py-0.5 text-[8.5px]"
                      />
                    ) : (
                      vehicleSerials || '—'
                    )}
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* ================ 5. MAIN LINE ITEMS TABLE ================ */}
          <section className="mb-3 rounded-md overflow-hidden" style={{ border: `1px solid ${border}` }}>
            <table className="w-full border-collapse novan-print-table">
              <thead>
                <tr className="text-white print-color-exact" style={{ backgroundColor: primary }}>
                  {visibleColumns.map((col, idx) => (
                    <th
                      key={col.key}
                      style={{
                        width: col.widthPct && !isThermal ? `${col.widthPct}%` : undefined,
                        fontSize: `${9.2 * fontScale}px`,
                        borderColor: 'rgba(255,255,255,0.2)',
                      }}
                      className={`px-2 py-2 font-bold ${idx > 0 ? 'border-l' : ''} ${
                        col.align === 'right'
                          ? 'text-right'
                          : col.align === 'center'
                            ? 'text-center'
                            : 'text-left'
                      }`}
                    >
                      {col.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {doc.rows.length > 0 ? (
                  doc.rows.map((row, rowIdx) => (
                    <tr
                      key={rowIdx}
                      className={rowIdx > 0 ? 'border-t' : ''}
                      style={{ borderColor: border }}
                    >
                      {visibleColumns.map((col, colIdx) => {
                        const showSub =
                          row.subtext &&
                          (row.subtextColumnKey
                            ? col.key === row.subtextColumnKey
                            : colIdx === (visibleColumns[0]?.key === 'sl' ? 1 : 0));
                        return (
                          <td
                            key={col.key}
                            style={{
                              borderColor: border,
                              fontSize: `${9.8 * fontScale}px`,
                            }}
                            className={`px-2 py-2 align-top ${colIdx > 0 ? 'border-l' : ''} ${
                              col.align === 'right'
                                ? 'text-right'
                                : col.align === 'center'
                                  ? 'text-center'
                                  : 'text-left'
                            } ${col.mono ? 'font-mono-tabular' : ''}`}
                          >
                            <div>{row.cells[col.key] ?? '—'}</div>
                            {showSub && (
                              <div className="mt-0.5 leading-tight" style={{ fontSize: `${8.6 * fontScale}px`, color: muted }}>
                                {row.subtext}
                              </div>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td
                      colSpan={visibleColumns.length}
                      className="px-3 py-6 text-center italic"
                      style={{ color: muted }}
                    >
                      {doc.emptyMessage || 'No line items recorded.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </section>

          {/* ================ 6. HSN/SAC TAX BREAKDOWN TABLE ================ */}
          {settings.showHsnSummaryTable && doc.gstSummary && doc.gstSummary.length > 0 && !isThermal && (
            <section className="mb-3.5 rounded-md overflow-hidden print-avoid-break" style={{ border: `1px solid ${border}` }}>
              <table className="w-full border-collapse">
                <thead>
                  <tr className="text-white print-color-exact" style={{ backgroundColor: primary }}>
                    <th className="px-2 py-1.5 text-left font-bold" style={{ fontSize: `${9 * fontScale}px` }}>
                      HSN/SAC
                    </th>
                    <th
                      className="px-2 py-1.5 text-right font-bold border-l"
                      style={{ fontSize: `${9 * fontScale}px`, borderColor: 'rgba(255,255,255,0.2)' }}
                    >
                      Taxable Value
                    </th>
                    {hasIgstInSummary ? (
                      <>
                        <th
                          className="px-2 py-1.5 text-right font-bold border-l"
                          style={{ fontSize: `${9 * fontScale}px`, borderColor: 'rgba(255,255,255,0.2)' }}
                        >
                          IGST Rate
                        </th>
                        <th
                          className="px-2 py-1.5 text-right font-bold border-l"
                          style={{ fontSize: `${9 * fontScale}px`, borderColor: 'rgba(255,255,255,0.2)' }}
                        >
                          IGST Amt
                        </th>
                      </>
                    ) : (
                      <>
                        <th
                          className="px-2 py-1.5 text-right font-bold border-l"
                          style={{ fontSize: `${9 * fontScale}px`, borderColor: 'rgba(255,255,255,0.2)' }}
                        >
                          CGST Rate
                        </th>
                        <th
                          className="px-2 py-1.5 text-right font-bold border-l"
                          style={{ fontSize: `${9 * fontScale}px`, borderColor: 'rgba(255,255,255,0.2)' }}
                        >
                          CGST Amt
                        </th>
                        <th
                          className="px-2 py-1.5 text-right font-bold border-l"
                          style={{ fontSize: `${9 * fontScale}px`, borderColor: 'rgba(255,255,255,0.2)' }}
                        >
                          SGST Rate
                        </th>
                        <th
                          className="px-2 py-1.5 text-right font-bold border-l"
                          style={{ fontSize: `${9 * fontScale}px`, borderColor: 'rgba(255,255,255,0.2)' }}
                        >
                          SGST Amt
                        </th>
                      </>
                    )}
                    <th
                      className="px-2 py-1.5 text-right font-bold border-l"
                      style={{ fontSize: `${9 * fontScale}px`, borderColor: 'rgba(255,255,255,0.2)' }}
                    >
                      Total Tax
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {doc.gstSummary.map((g, idx) => (
                    <tr
                      key={idx}
                      className={`font-mono-tabular ${idx > 0 ? 'border-t' : ''}`}
                      style={{ borderColor: border, fontSize: `${9.4 * fontScale}px` }}
                    >
                      <td className="px-2 py-1.5 text-left font-semibold">{g.hsn}</td>
                      <td className="px-2 py-1.5 text-right border-l" style={{ borderColor: border }}>
                        {g.taxable}
                      </td>
                      {hasIgstInSummary ? (
                        <>
                          <td className="px-2 py-1.5 text-right border-l" style={{ borderColor: border }}>
                            {g.igstRate || '—'}
                          </td>
                          <td className="px-2 py-1.5 text-right border-l" style={{ borderColor: border }}>
                            {g.igstAmount || '—'}
                          </td>
                        </>
                      ) : (
                        <>
                          <td className="px-2 py-1.5 text-right border-l" style={{ borderColor: border }}>
                            {g.cgstRate || '—'}
                          </td>
                          <td className="px-2 py-1.5 text-right border-l" style={{ borderColor: border }}>
                            {g.cgstAmount || '—'}
                          </td>
                          <td className="px-2 py-1.5 text-right border-l" style={{ borderColor: border }}>
                            {g.sgstRate || '—'}
                          </td>
                          <td className="px-2 py-1.5 text-right border-l" style={{ borderColor: border }}>
                            {g.sgstAmount || '—'}
                          </td>
                        </>
                      )}
                      <td className="px-2 py-1.5 text-right font-bold border-l" style={{ borderColor: border }}>
                        {g.totalTax}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          {/* ================ 7. FOOTER SUMMARY: LEFT CARDS + RIGHT TOTALS ================ */}
          <section
            className={`grid gap-4 items-start print-totals print-avoid-break ${
              !isThermal && doc.totals?.length ? 'grid-cols-[1.25fr_1fr]' : 'grid-cols-1'
            }`}
          >
            {/* Left Side: Amount in Words, Bank Details, Terms & Conditions */}
            <div className="space-y-3">
              {settings.showAmountInWordsBox && doc.amountInWords && (
                <div
                  className="rounded-lg px-3.5 py-2.5 print-color-exact"
                  style={{ backgroundColor: '#FFFFFF', border: `1px solid ${border}` }}
                >
                  <div
                    className="font-bold uppercase tracking-wider"
                    style={{ color: primary, fontSize: `${8.6 * fontScale}px` }}
                  >
                    <InlineField
                      value={settings.amountInWordsHeading}
                      placeholder="AMOUNT IN WORDS:"
                      editMode={editMode}
                      onChange={setField('amountInWordsHeading')}
                    />
                  </div>
                  <div className="font-bold mt-0.5" style={{ fontSize: `${10.2 * fontScale}px`, color: text }}>
                    {doc.amountInWords}
                  </div>
                </div>
              )}

              {settings.showBankDetailsBox && (
                <div
                  className="rounded-lg px-3.5 py-2.5 print-color-exact"
                  style={{ backgroundColor: secondary, border: `1px solid ${border}` }}
                >
                  <div
                    className="font-bold uppercase tracking-wider"
                    style={{ color: primary, fontSize: `${8.6 * fontScale}px` }}
                  >
                    <InlineField
                      value={settings.bankDetailsHeading}
                      placeholder="BANK & PAYMENT DETAILS"
                      editMode={editMode}
                      onChange={setField('bankDetailsHeading')}
                    />
                  </div>
                  <div className="mt-1 space-y-0.5" style={{ fontSize: `${9.5 * fontScale}px`, color: text }}>
                    <div>
                      Bank:{' '}
                      <InlineField
                        value={settings.bankNameOverride || bankName}
                        placeholder="Bank Name"
                        editMode={editMode}
                        onChange={setField('bankNameOverride')}
                      />
                    </div>
                    <div>
                      A/C No.:{' '}
                      <InlineField
                        value={settings.bankAccountOverride || bankAcc}
                        placeholder="Account Number"
                        editMode={editMode}
                        onChange={setField('bankAccountOverride')}
                        className="font-mono-tabular"
                      />
                    </div>
                    <div>
                      IFSC:{' '}
                      <InlineField
                        value={settings.bankIfscOverride || bankIfsc}
                        placeholder="IFSC Code"
                        editMode={editMode}
                        onChange={setField('bankIfscOverride')}
                        className="font-mono-tabular"
                      />
                      {bankBranch && !editMode ? ` (${bankBranch})` : ''}
                    </div>
                  </div>
                </div>
              )}

              {settings.showTermsBox && (
                <div className="pt-0.5">
                  <div
                    className="font-bold uppercase tracking-wider mb-0.5"
                    style={{ color: primary, fontSize: `${8.6 * fontScale}px` }}
                  >
                    <InlineField
                      value={settings.termsHeading}
                      placeholder="TERMS & CONDITIONS"
                      editMode={editMode}
                      onChange={setField('termsHeading')}
                    />
                  </div>
                  <div style={{ fontSize: `${9.3 * fontScale}px`, color: muted }}>
                    <InlineField
                      value={settings.defaultTermsText}
                      placeholder={displayTerms}
                      editMode={editMode}
                      multiline
                      onChange={setField('defaultTermsText')}
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Right Side: Totals Summary Card */}
            {doc.totals && doc.totals.length > 0 && (
              <div
                className="rounded-lg overflow-hidden bg-white"
                style={{ border: `1px solid ${border}` }}
              >
                {doc.totals.map((line, idx) => (
                  <div
                    key={idx}
                    className={`flex items-center justify-between px-3 py-1.5 font-mono-tabular ${
                      idx > 0 ? 'border-t' : ''
                    } ${line.accent ? 'text-white font-extrabold py-2 print-color-exact' : ''}`}
                    style={{
                      borderColor: border,
                      backgroundColor: line.accent
                        ? primary
                        : line.bold
                          ? secondary
                          : '#FFFFFF',
                      color: line.accent ? '#FFFFFF' : text,
                      fontSize: `${(line.accent ? 11.5 : 9.8) * fontScale}px`,
                    }}
                  >
                    <span className="font-sans">{line.label}:</span>
                    <span className={line.bold || line.accent ? 'font-bold' : 'font-semibold'}>
                      {line.value}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* ================ 8. STAMP, SIGNATORIES & FOOTER ================ */}
        <div className="pt-6 mt-auto print-signatures print-avoid-break">
          <div className="flex items-end justify-between gap-8">
            {/* Left: Customer Signature */}
            <div className="w-[40%]">
              {settings.showCustomerSignature && (
                <>
                  <div className="h-16" />
                  <div className="border-t pt-1.5" style={{ borderColor: border, fontSize: `${9.5 * fontScale}px` }}>
                    <InlineField
                      value={settings.customerSignatureLabel}
                      placeholder="Customer / Receiver Signature"
                      editMode={editMode}
                      onChange={setField('customerSignatureLabel')}
                    />
                  </div>
                </>
              )}
            </div>

            {/* Right: Circular Company Stamp + Optional Signature Image + Authorised Signatory */}
            <div className="w-[42%] flex flex-col items-end text-right">
              <div className="h-20 flex items-center justify-end gap-3 mb-1 pr-2">
                {settings.showCompanyStamp && !isThermal && (
                  identity.stampImageUrl ? (
                    <img
                      src={identity.stampImageUrl}
                      alt="Company Stamp"
                      className="w-[74px] h-[74px] object-contain opacity-90"
                    />
                  ) : (
                    <div
                      className="w-[74px] h-[74px] rounded-full flex items-center justify-center p-1 -rotate-12 opacity-85 print-color-exact"
                      style={{
                        border: `2px solid ${primary}`,
                        color: primary,
                      }}
                    >
                      <div
                        className="w-full h-full rounded-full flex flex-col items-center justify-center text-center leading-tight px-1"
                        style={{ border: `1px dashed ${accent}` }}
                      >
                        <span className="text-[6.2px] font-extrabold tracking-wider uppercase leading-none">
                          {settings.stampTopText}
                        </span>
                        <span className="text-[5.8px] font-bold tracking-wide uppercase mt-1 leading-tight">
                          {settings.stampCenterText}
                        </span>
                        <span className="text-[5.2px] font-semibold uppercase mt-0.5 leading-none opacity-80">
                          {settings.stampBottomText}
                        </span>
                      </div>
                    </div>
                  )
                )}
                {identity.signatureImageUrl && !isThermal && (
                  <img
                    src={identity.signatureImageUrl}
                    alt="Authorised Signature"
                    className="h-14 max-w-[120px] object-contain"
                  />
                )}
              </div>
              <div className="w-full border-t pt-1.5" style={{ borderColor: border, fontSize: `${9.5 * fontScale}px` }}>
                <InlineField
                  value={settings.signatoryText}
                  placeholder={`For ${baseCompanyName} (Authorised Signatory)`}
                  editMode={editMode}
                  onChange={setField('signatoryText')}
                />
              </div>
            </div>
          </div>

          <footer
            className="mt-4 pt-2 border-t flex items-center justify-between gap-2"
            style={{ borderColor: accent, fontSize: `${8.6 * fontScale}px`, color: muted }}
          >
            {footerLayout === 'minimal' ? (
              <span>
                {baseCompanyName} | {doc.docNumber}
              </span>
            ) : (
              <span>
                {baseCompanyName} | {settings.invoiceTitle} ({doc.docNumber}) |{' '}
                <InlineField
                  value={settings.footerNote}
                  placeholder="Computer-generated document"
                  editMode={editMode}
                  onChange={setField('footerNote')}
                />
                {footerLayout === 'detailed' && displayPhone ? ` | Ph: ${displayPhone}` : ''}
                {footerLayout === 'detailed' && displayEmail ? ` | ${displayEmail}` : ''}
              </span>
            )}
            <span className="font-semibold shrink-0" style={{ color: primary }}>
              Page {pageNumber} of {totalPages}
            </span>
          </footer>
        </div>
      </div>
    </div>
  );
};
