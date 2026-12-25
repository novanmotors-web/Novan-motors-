import React, { forwardRef } from 'react';
import { Building2, ClipboardList, Truck } from 'lucide-react';
import type { Company } from '../../types/erp.ts';
import type { PrintableDocument } from '../../types/printDocument.ts';
import { BrandLogo } from '../common/BrandLogo.tsx';
import { QrCodeDisplay } from '../common/QrCodeDisplay.tsx';
import {
  fontFamilyCss,
  resolveCompanyDocumentIdentity,
  resolveInvoiceSettings,
  type EditableInvoiceSettings,
} from '../../lib/invoiceSettings.ts';
import { TaxInvoiceSheet } from './TaxInvoiceSheet.tsx';

export interface PrintableDocumentViewProps {
  doc: PrintableDocument;
  company?: Company | null;
  layout?: 'a4' | 'compact' | 'thermal';
  copyLabel?: string;
  showPageGuides?: boolean;
  invoiceSettings?: EditableInvoiceSettings | null;
  editMode?: boolean;
  onSettingChange?: <K extends keyof EditableInvoiceSettings>(
    key: K,
    value: EditableInvoiceSettings[K],
  ) => void;
  serialOverride?: string;
  onSerialOverrideChange?: (val: string) => void;
  pageNumber?: number;
  totalPages?: number;
}

/**
 * Centralized Global Corporate Document Template for NOVAN MOTORS ERP.
 * Matches the master Tax Invoice reference design (Deep Maroon #812238, White #FFFFFF,
 * Silver/Metallic Grey #9CA3AF, Light Background #F4F6F9, Border #C8CDD4, Text #171717)
 * across all Sales, Purchase, Store, Inventory, Service, Accounts, Admin & HR documents.
 */
export const PrintableDocumentView = forwardRef<HTMLDivElement, PrintableDocumentViewProps>(
  (
    {
      doc,
      company,
      layout = 'a4',
      copyLabel,
      showPageGuides = true,
      invoiceSettings,
      editMode = false,
      onSettingChange,
      serialOverride,
      onSerialOverrideChange,
      pageNumber = 1,
      totalPages = 1,
    },
    ref,
  ) => {
    const effectiveSettings = invoiceSettings ?? resolveInvoiceSettings(null, company);
    const isTaxInvoiceLayout =
      doc.docType === 'sales_invoice' || doc.docType === 'proforma_invoice';

    if (isTaxInvoiceLayout) {
      return (
        <div ref={ref}>
          <TaxInvoiceSheet
            doc={doc}
            company={company}
            settings={effectiveSettings}
            layout={layout}
            copyLabel={copyLabel}
            showPageGuides={showPageGuides}
            editMode={editMode}
            onSettingChange={onSettingChange}
            serialOverride={serialOverride}
            onSerialOverrideChange={onSerialOverrideChange}
            pageNumber={pageNumber}
            totalPages={totalPages}
          />
        </div>
      );
    }

    const isThermal = layout === 'thermal';
    const isCompact = layout === 'compact';
    const isLandscape = doc.orientation === 'landscape' && !isThermal;

    const primary = effectiveSettings.primaryColor;
    const secondary = effectiveSettings.secondaryColor;
    const accent = effectiveSettings.accentColor || '#9CA3AF';
    const border = effectiveSettings.borderColor;
    const text = effectiveSettings.textColor;
    const muted = effectiveSettings.mutedTextColor;
    const fontScale = effectiveSettings.fontSizeScale || 1;
    const baseFontPx = (isThermal ? 9.5 : isCompact ? 10 : 11) * fontScale;
    const headerLayout = effectiveSettings.headerLayout || 'standard';
    const footerLayout = effectiveSettings.footerLayout || 'standard';
    const showIcons = effectiveSettings.showSectionIcons;

    const identity = resolveCompanyDocumentIdentity(company, effectiveSettings, doc.extraTerms);
    const companyName = identity.baseCompanyName;

    const visibleColumns = doc.columns.filter((c) => {
      if (isThermal && c.hideThermal) return false;
      if (isCompact && c.hideCompact) return false;
      return true;
    });

    const activeCopy = copyLabel ?? doc.copyLabel;
    const printedAt = new Date().toLocaleString('en-IN', {
      dateStyle: 'medium',
      timeStyle: 'short',
    });

    const sheetWidthClass = isThermal
      ? 'w-[80mm] max-w-full'
      : isLandscape
        ? 'w-[297mm]'
        : 'w-[210mm]';

    const sheetMinHeightClass = isThermal
      ? 'min-h-[120mm]'
      : isLandscape
        ? 'min-h-[210mm]'
        : 'min-h-[297mm]';

    const sheetPaddingClass = isThermal ? 'p-[4mm]' : 'p-[11mm]';

    const hasIgstInSummary = doc.gstSummary?.some(
      (g) => g.igstAmount && g.igstAmount !== '₹0.00' && g.igstAmount !== 'Rs. 0.00',
    );

    const hasCompanyMeta = Boolean(
      identity.address ||
        identity.gstin ||
        identity.pan ||
        identity.cin ||
        identity.tradeLicense ||
        identity.phone ||
        identity.email ||
        identity.website,
    );

    return (
      <div
        ref={ref}
        id="novan-preview-sheet"
        className={`novan-sheet relative bg-white mx-auto ${sheetWidthClass} ${sheetMinHeightClass} ${sheetPaddingClass} leading-snug ${
          showPageGuides
            ? 'shadow-[0_24px_60px_-20px_rgba(32,4,13,0.45),0_2px_8px_rgba(32,4,13,0.12)] ring-1 ring-[#C8CDD4]/60'
            : ''
        }`}
        style={
          {
            fontFamily: fontFamilyCss(effectiveSettings.fontFamily),
            fontSize: `${baseFontPx}px`,
            color: text,
            '--doc-primary': primary,
            '--doc-accent': accent,
            '--doc-border': border,
            '--doc-bg': secondary,
          } as React.CSSProperties
        }
        data-paper={isThermal ? 'thermal80' : isLandscape ? 'A4-landscape' : 'A4-portrait'}
      >
        {/* Visual A4 margin guide box on screen only (never prints) */}
        {showPageGuides && !isThermal && (
          <div
            aria-hidden="true"
            className="no-print pointer-events-none absolute inset-[11mm] border border-dashed border-[#9CA3AF]/50"
          />
        )}

        <div className="novan-sheet-inner relative z-[1] flex flex-col justify-between min-h-full">
          <div>
            {/* ================ 1. CORPORATE HEADER & BRAND IDENTITY ================ */}
            <header
              className={`flex ${
                isThermal || headerLayout === 'centered'
                  ? 'flex-col items-center text-center gap-2.5'
                  : 'items-start justify-between gap-4'
              } ${headerLayout === 'compact' ? 'pb-2' : 'pb-3'}`}
            >
              <div
                className={`flex items-center gap-3 min-w-0 ${
                  headerLayout === 'centered' || isThermal ? 'flex-col text-center' : ''
                }`}
              >
                <BrandLogo
                  src={identity.logoUrl}
                  width={isThermal ? 48 : headerLayout === 'compact' ? 54 : 68}
                  height={isThermal ? 48 : headerLayout === 'compact' ? 54 : 68}
                  className="rounded-full bg-white"
                />
                <div className="min-w-0">
                  <div
                    className="font-extrabold tracking-tight leading-none"
                    style={{
                      fontSize: `${(isThermal ? 16 : headerLayout === 'compact' ? 20 : 23) * fontScale}px`,
                      color: primary,
                    }}
                  >
                    {companyName.toUpperCase()}
                  </div>
                  {effectiveSettings.brandSubtitle && (
                    <div
                      className="font-bold tracking-[0.06em] uppercase mt-1"
                      style={{ fontSize: `${(isThermal ? 7.5 : 9) * fontScale}px`, color: primary }}
                    >
                      {effectiveSettings.brandSubtitle}
                    </div>
                  )}
                  {doc.docSubtitle && (
                    <div className="mt-0.5" style={{ fontSize: `${9.2 * fontScale}px`, color: muted }}>
                      {doc.docSubtitle}
                    </div>
                  )}
                </div>
              </div>

              <div
                className={`${
                  isThermal || headerLayout === 'centered'
                    ? 'w-full text-center'
                    : 'text-right shrink-0 min-w-[205px]'
                }`}
              >
                <div
                  className="inline-block text-white px-4 py-1.5 rounded-md font-extrabold uppercase tracking-[0.05em] print-color-exact"
                  style={{
                    backgroundColor: primary,
                    fontSize: `${(isThermal ? 12 : 14) * fontScale}px`,
                  }}
                >
                  {doc.docTitle}
                </div>
                {activeCopy && (
                  <div
                    className="font-bold tracking-[0.05em] uppercase mt-1.5"
                    style={{ color: primary, fontSize: `${8.8 * fontScale}px` }}
                  >
                    {activeCopy}
                  </div>
                )}
                <div className="mt-1.5 space-y-0.5 font-mono-tabular" style={{ fontSize: `${9.8 * fontScale}px` }}>
                  <div className="flex items-center justify-between gap-4">
                    <span className="font-sans" style={{ color: muted }}>Doc No.:</span>
                    <span className="font-bold" style={{ color: text }}>{doc.docNumber || '—'}</span>
                  </div>
                  {effectiveSettings.showDateAndFy && (
                    <>
                      <div className="flex items-center justify-between gap-4">
                        <span className="font-sans" style={{ color: muted }}>Date:</span>
                        <span className="font-semibold" style={{ color: text }}>{doc.docDate || '—'}</span>
                      </div>
                      <div className="flex items-center justify-between gap-4">
                        <span className="font-sans" style={{ color: muted }}>FY:</span>
                        <span className="font-semibold" style={{ color: text }}>{doc.financialYear}</span>
                      </div>
                    </>
                  )}
                  {effectiveSettings.showDocStatusBadge && doc.status && (
                    <div className="flex items-center justify-between gap-4">
                      <span className="font-sans" style={{ color: muted }}>Status:</span>
                      <span className="font-bold uppercase" style={{ color: primary }}>{doc.status}</span>
                    </div>
                  )}
                </div>
              </div>
            </header>

            {/* Double Horizontal Accent Line (Deep Maroon + Silver/Metallic Grey) */}
            <div className="space-y-[2.5px] mb-3" aria-hidden="true">
              <div className="h-[2.5px] w-full print-color-exact" style={{ backgroundColor: primary }} />
              <div className="h-[1px] w-full print-color-exact" style={{ backgroundColor: accent }} />
            </div>

            {/* ================ 2. COMPANY DETAILS CARD (SHARED ACROSS ALL MODULES) ================ */}
            {effectiveSettings.showCompanyDetailsAllDocs && !isThermal && hasCompanyMeta && (
              <section
                className="rounded-lg px-3.5 py-2 mb-3 print-avoid-break print-color-exact"
                style={{
                  backgroundColor: secondary,
                  border: `1px solid ${border}`,
                }}
              >
                <div
                  className="flex items-center gap-1.5 font-bold uppercase tracking-wider mb-0.5"
                  style={{ color: primary, fontSize: `${8.5 * fontScale}px` }}
                >
                  {showIcons && <Building2 className="w-3 h-3 shrink-0" />}
                  {effectiveSettings.companyDetailsHeading || 'COMPANY DETAILS:'}
                </div>
                <div className="font-bold leading-snug" style={{ fontSize: `${10.6 * fontScale}px`, color: text }}>
                  {identity.displayCompanyName}
                </div>
                <div className="mt-0.5 space-y-0.5 leading-snug" style={{ fontSize: `${9.1 * fontScale}px`, color: muted }}>
                  {identity.address && <div style={{ color: text }}>{identity.address}</div>}
                  {(identity.gstin || identity.stateLabel) && (
                    <div className="font-mono-tabular">
                      {[
                        identity.gstin ? `GSTIN: ${identity.gstin}` : '',
                        identity.stateLabel ? `State: ${identity.stateLabel}` : '',
                      ].filter(Boolean).join(' | ')}
                    </div>
                  )}
                  {(identity.phone || identity.email) && (
                    <div>
                      {[
                        identity.phone ? `Phone: ${identity.phone}` : '',
                        identity.email ? `Email: ${identity.email}` : '',
                      ].filter(Boolean).join(' | ')}
                    </div>
                  )}
                  {(identity.website || identity.pan || identity.cin) && (
                    <div className="font-mono-tabular">
                      {[
                        identity.website ? `Website: ${identity.website}` : '',
                        identity.pan ? `PAN: ${identity.pan}` : '',
                        identity.cin ? `CIN: ${identity.cin}` : '',
                      ].filter(Boolean).join(' | ')}
                    </div>
                  )}
                  {(identity.tradeLicense || identity.timings) && (
                    <div>
                      {[
                        identity.tradeLicense ? `Trade License No.: ${identity.tradeLicense}` : '',
                        identity.timings ? `Timings: ${identity.timings}` : '',
                      ].filter(Boolean).join(' | ')}
                    </div>
                  )}
                  {identity.tagline && (
                    <div className="font-medium pt-0.5" style={{ color: text }}>{identity.tagline}</div>
                  )}
                </div>
              </section>
            )}

            {/* Optional QR Strip for Gate Pass / Outdoor Challan */}
            {doc.qrValue && !isThermal && (
              <div
                className="mb-3 flex items-center justify-between gap-4 rounded-lg px-3.5 py-2 print-avoid-break print-color-exact"
                style={{ backgroundColor: secondary, border: `1px solid ${border}` }}
              >
                <div style={{ fontSize: `${9.8 * fontScale}px`, color: muted }}>
                  <div className="font-bold uppercase tracking-wider" style={{ color: primary, fontSize: `${8.6 * fontScale}px` }}>
                    Verification Reference
                  </div>
                  <div className="font-mono-tabular font-semibold mt-0.5 break-all" style={{ color: text }}>
                    {doc.qrValue}
                  </div>
                </div>
                <div className="text-center shrink-0">
                  <QrCodeDisplay value={doc.qrValue} size={56} />
                  {doc.qrLabel && (
                    <div className="text-[8.2px] mt-0.5 font-semibold" style={{ color: muted }}>
                      {doc.qrLabel}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* ================ 3. PARTY / SECONDARY PARTY CARDS ================ */}
            {(doc.party || doc.secondaryParty) && (
              <section
                className={`mb-3 grid gap-3 print-avoid-break ${
                  !isThermal && doc.party && doc.secondaryParty ? 'grid-cols-2' : 'grid-cols-1'
                }`}
              >
                {doc.party && (
                  <div
                    className="rounded-lg px-3.5 py-2.5 print-color-exact"
                    style={{ backgroundColor: secondary, border: `1px solid ${border}` }}
                  >
                    <div
                      className="flex items-center gap-1.5 font-bold uppercase tracking-wider"
                      style={{ color: primary, fontSize: `${8.8 * fontScale}px` }}
                    >
                      {showIcons && <ClipboardList className="w-3.5 h-3.5 shrink-0" />}
                      {doc.party.heading}
                    </div>
                    <div className="font-bold mt-1" style={{ fontSize: `${11.6 * fontScale}px`, color: text }}>
                      {doc.party.name || '—'}
                    </div>
                    {doc.party.subtitle && (
                      <div style={{ fontSize: `${9.4 * fontScale}px`, color: muted }}>
                        {doc.party.subtitle}
                      </div>
                    )}
                    {doc.party.lines.filter(Boolean).map((line, idx) => (
                      <div key={idx} className="mt-0.5" style={{ fontSize: `${9.6 * fontScale}px`, color: text }}>
                        {line}
                      </div>
                    ))}
                    <div
                      className="flex flex-wrap gap-x-3 gap-y-0.5 mt-1 font-mono-tabular"
                      style={{ fontSize: `${9.2 * fontScale}px`, color: text }}
                    >
                      {doc.party.gstin && <span><strong>GSTIN:</strong> {doc.party.gstin}</span>}
                      {doc.party.pan && <span><strong>PAN:</strong> {doc.party.pan}</span>}
                      {doc.party.phone && <span><strong>Ph:</strong> {doc.party.phone}</span>}
                      {doc.party.state && <span className="font-sans"><strong>State:</strong> {doc.party.state}</span>}
                    </div>
                  </div>
                )}

                {doc.secondaryParty && (
                  <div
                    className={`rounded-lg px-3.5 py-2.5 print-color-exact ${
                      !isThermal && doc.party ? 'text-right' : ''
                    }`}
                    style={{ backgroundColor: secondary, border: `1px solid ${border}` }}
                  >
                    <div
                      className={`flex items-center gap-1.5 font-bold uppercase tracking-wider ${
                        !isThermal && doc.party ? 'justify-end' : ''
                      }`}
                      style={{ color: primary, fontSize: `${8.8 * fontScale}px` }}
                    >
                      {showIcons && <Truck className="w-3.5 h-3.5 shrink-0" />}
                      {doc.secondaryParty.heading}
                    </div>
                    <div className="font-bold mt-1" style={{ fontSize: `${11.6 * fontScale}px`, color: text }}>
                      {doc.secondaryParty.name || '—'}
                    </div>
                    {doc.secondaryParty.subtitle && (
                      <div style={{ fontSize: `${9.4 * fontScale}px`, color: muted }}>
                        {doc.secondaryParty.subtitle}
                      </div>
                    )}
                    {doc.secondaryParty.lines.filter(Boolean).map((line, idx) => (
                      <div key={idx} className="mt-0.5" style={{ fontSize: `${9.6 * fontScale}px`, color: text }}>
                        {line}
                      </div>
                    ))}
                    <div
                      className={`flex flex-wrap gap-x-3 gap-y-0.5 mt-1 font-mono-tabular ${
                        !isThermal && doc.party ? 'justify-end' : ''
                      }`}
                      style={{ fontSize: `${9.2 * fontScale}px`, color: text }}
                    >
                      {doc.secondaryParty.gstin && <span><strong>GSTIN:</strong> {doc.secondaryParty.gstin}</span>}
                      {doc.secondaryParty.phone && <span><strong>Ph:</strong> {doc.secondaryParty.phone}</span>}
                      {doc.secondaryParty.state && <span className="font-sans"><strong>State:</strong> {doc.secondaryParty.state}</span>}
                    </div>
                  </div>
                )}
              </section>
            )}

            {/* ================ 4. META FIELDS GRID ================ */}
            {doc.metaFields && doc.metaFields.length > 0 && (
              <section
                className={`mb-3 grid gap-2.5 rounded-lg px-3.5 py-2.5 bg-white print-avoid-break ${
                  isThermal ? 'grid-cols-1' : isLandscape ? 'grid-cols-4' : 'grid-cols-3'
                }`}
                style={{ border: `1px solid ${border}` }}
              >
                {doc.metaFields.map((mf, i) => (
                  <div key={i} className="min-w-0">
                    <div
                      className="font-bold uppercase tracking-wider"
                      style={{ color: primary, fontSize: `${8 * fontScale}px` }}
                    >
                      {mf.label}
                    </div>
                    <div
                      className={`break-words mt-0.5 ${mf.mono ? 'font-mono-tabular font-semibold' : 'font-medium'}`}
                      style={{ fontSize: `${9.6 * fontScale}px`, color: text }}
                    >
                      {mf.value || '—'}
                    </div>
                  </div>
                ))}
              </section>
            )}

            {/* ================ 5. CALLOUT (NARRATION / COMPLAINT / REMARKS) ================ */}
            {doc.callout && (doc.callout.body || doc.callout.note) && (
              <section
                className="mb-3 rounded-lg px-3.5 py-2 print-avoid-break print-color-exact"
                style={{ backgroundColor: secondary, border: `1px solid ${border}` }}
              >
                <div
                  className="font-bold uppercase tracking-wider"
                  style={{ color: primary, fontSize: `${8.6 * fontScale}px` }}
                >
                  {doc.callout.title}
                </div>
                <div className="mt-0.5 whitespace-pre-wrap" style={{ fontSize: `${10 * fontScale}px`, color: text }}>
                  {doc.callout.body}
                </div>
                {doc.callout.note && (
                  <div className="italic mt-1" style={{ fontSize: `${9.2 * fontScale}px`, color: muted }}>
                    {doc.callout.note}
                  </div>
                )}
              </section>
            )}

            {/* ================ 6. MAIN LINE ITEMS / REPORT TABLE ================ */}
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
                        className={`px-2 ${isCompact ? 'py-1.5' : 'py-2'} font-bold ${idx > 0 ? 'border-l' : ''} ${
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
                        style={{
                          borderColor: border,
                          backgroundColor: row.highlight
                            ? secondary
                            : rowIdx % 2 === 1
                              ? '#FAFBFC'
                              : '#FFFFFF',
                          fontWeight: row.highlight ? 600 : 400,
                        }}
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
                                fontSize: `${9.6 * fontScale}px`,
                                color: text,
                              }}
                              className={`px-2 ${isCompact ? 'py-1' : 'py-1.5'} align-top ${colIdx > 0 ? 'border-l' : ''} ${
                                col.align === 'right'
                                  ? 'text-right'
                                  : col.align === 'center'
                                    ? 'text-center'
                                    : 'text-left'
                              } ${col.mono ? 'font-mono-tabular' : ''}`}
                            >
                              <div className={col.align === 'right' ? 'font-medium' : ''}>
                                {row.cells[col.key] ?? '—'}
                              </div>
                              {showSub && (
                                <div className="mt-0.5 leading-tight font-normal" style={{ fontSize: `${8.5 * fontScale}px`, color: muted }}>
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
                {doc.tableFooterCells && (
                  <tfoot>
                    <tr
                      className="font-bold border-t-2 print-color-exact"
                      style={{ backgroundColor: secondary, borderColor: primary, color: primary }}
                    >
                      {visibleColumns.map((col, colIdx) => (
                        <td
                          key={col.key}
                          style={{ borderColor: border, fontSize: `${9.6 * fontScale}px` }}
                          className={`px-2 py-1.5 ${colIdx > 0 ? 'border-l' : ''} ${
                            col.align === 'right'
                              ? 'text-right'
                              : col.align === 'center'
                                ? 'text-center'
                                : 'text-left'
                          } ${col.mono ? 'font-mono-tabular' : ''}`}
                        >
                          {doc.tableFooterCells?.[col.key] ?? ''}
                        </td>
                      ))}
                    </tr>
                  </tfoot>
                )}
              </table>
            </section>

            {/* ================ 7. OPTIONAL HSN / TAX SUMMARY ================ */}
            {effectiveSettings.showHsnSummaryTable && doc.gstSummary && doc.gstSummary.length > 0 && !isThermal && (
              <section className="mb-3 rounded-md overflow-hidden print-avoid-break" style={{ border: `1px solid ${border}` }}>
                <table className="w-full border-collapse">
                  <thead>
                    <tr className="text-white print-color-exact" style={{ backgroundColor: primary }}>
                      <th className="px-2 py-1.5 text-left font-bold" style={{ fontSize: `${9 * fontScale}px` }}>HSN/SAC</th>
                      <th className="px-2 py-1.5 text-right font-bold border-l" style={{ fontSize: `${9 * fontScale}px`, borderColor: 'rgba(255,255,255,0.2)' }}>Taxable Value</th>
                      {hasIgstInSummary ? (
                        <>
                          <th className="px-2 py-1.5 text-right font-bold border-l" style={{ fontSize: `${9 * fontScale}px`, borderColor: 'rgba(255,255,255,0.2)' }}>IGST Rate</th>
                          <th className="px-2 py-1.5 text-right font-bold border-l" style={{ fontSize: `${9 * fontScale}px`, borderColor: 'rgba(255,255,255,0.2)' }}>IGST Amt</th>
                        </>
                      ) : (
                        <>
                          <th className="px-2 py-1.5 text-right font-bold border-l" style={{ fontSize: `${9 * fontScale}px`, borderColor: 'rgba(255,255,255,0.2)' }}>CGST Rate</th>
                          <th className="px-2 py-1.5 text-right font-bold border-l" style={{ fontSize: `${9 * fontScale}px`, borderColor: 'rgba(255,255,255,0.2)' }}>CGST Amt</th>
                          <th className="px-2 py-1.5 text-right font-bold border-l" style={{ fontSize: `${9 * fontScale}px`, borderColor: 'rgba(255,255,255,0.2)' }}>SGST Rate</th>
                          <th className="px-2 py-1.5 text-right font-bold border-l" style={{ fontSize: `${9 * fontScale}px`, borderColor: 'rgba(255,255,255,0.2)' }}>SGST Amt</th>
                        </>
                      )}
                      <th className="px-2 py-1.5 text-right font-bold border-l" style={{ fontSize: `${9 * fontScale}px`, borderColor: 'rgba(255,255,255,0.2)' }}>Total Tax</th>
                    </tr>
                  </thead>
                  <tbody>
                    {doc.gstSummary.map((g, idx) => (
                      <tr key={idx} className={`font-mono-tabular ${idx > 0 ? 'border-t' : ''}`} style={{ borderColor: border, fontSize: `${9.2 * fontScale}px` }}>
                        <td className="px-2 py-1.5 text-left font-semibold">{g.hsn}</td>
                        <td className="px-2 py-1.5 text-right border-l" style={{ borderColor: border }}>{g.taxable}</td>
                        {hasIgstInSummary ? (
                          <>
                            <td className="px-2 py-1.5 text-right border-l" style={{ borderColor: border }}>{g.igstRate || '—'}</td>
                            <td className="px-2 py-1.5 text-right border-l" style={{ borderColor: border }}>{g.igstAmount || '—'}</td>
                          </>
                        ) : (
                          <>
                            <td className="px-2 py-1.5 text-right border-l" style={{ borderColor: border }}>{g.cgstRate || '—'}</td>
                            <td className="px-2 py-1.5 text-right border-l" style={{ borderColor: border }}>{g.cgstAmount || '—'}</td>
                            <td className="px-2 py-1.5 text-right border-l" style={{ borderColor: border }}>{g.sgstRate || '—'}</td>
                            <td className="px-2 py-1.5 text-right border-l" style={{ borderColor: border }}>{g.sgstAmount || '—'}</td>
                          </>
                        )}
                        <td className="px-2 py-1.5 text-right font-bold border-l" style={{ borderColor: border }}>{g.totalTax}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            )}

            {/* ================ 8. TOTALS, WORDS, BANK, TERMS & AUDIT TRAIL ================ */}
            {(doc.totals?.length || doc.amountInWords || doc.showBankDetails || doc.showTerms || doc.auditTrail?.length) && (
              <section
                className={`mt-3 grid gap-4 items-start print-totals print-avoid-break ${
                  !isThermal && doc.totals?.length ? 'grid-cols-[1.25fr_1fr]' : 'grid-cols-1'
                }`}
              >
                <div className="space-y-2.5">
                  {effectiveSettings.showAmountInWordsBox && doc.amountInWords && (
                    <div className="rounded-lg px-3.5 py-2 bg-white" style={{ border: `1px solid ${border}` }}>
                      <div className="font-bold uppercase tracking-wider" style={{ color: primary, fontSize: `${8.4 * fontScale}px` }}>
                        {effectiveSettings.amountInWordsHeading || 'AMOUNT IN WORDS:'}
                      </div>
                      <div className="font-bold mt-0.5" style={{ fontSize: `${10 * fontScale}px`, color: text }}>
                        {doc.amountInWords}
                      </div>
                    </div>
                  )}

                  {doc.showBankDetails && effectiveSettings.showBankAllDocs && (
                    <div className="rounded-lg px-3.5 py-2 print-color-exact" style={{ backgroundColor: secondary, border: `1px solid ${border}` }}>
                      <div className="font-bold uppercase tracking-wider" style={{ color: primary, fontSize: `${8.4 * fontScale}px` }}>
                        {effectiveSettings.bankDetailsHeading || 'BANK & PAYMENT DETAILS'}
                      </div>
                      <div className="mt-1 space-y-0.5" style={{ fontSize: `${9.3 * fontScale}px`, color: text }}>
                        <div>Bank: {identity.bankName || 'Not configured'}</div>
                        <div className="font-mono-tabular">A/C No.: {identity.bankAccount || 'Not configured'}</div>
                        <div className="font-mono-tabular">
                          IFSC: {identity.bankIfsc || '—'}
                          {identity.bankBranch ? ` (${identity.bankBranch})` : ''}
                        </div>
                      </div>
                    </div>
                  )}

                  {effectiveSettings.showTermsBox && (doc.showTerms || doc.extraTerms) && (
                    <div style={{ fontSize: `${9.1 * fontScale}px`, color: muted }}>
                      <div className="font-bold uppercase tracking-wider mb-0.5" style={{ color: primary }}>
                        {effectiveSettings.termsHeading || 'TERMS & CONDITIONS'}
                      </div>
                      <p>{identity.termsText}</p>
                    </div>
                  )}

                  {doc.auditTrail && doc.auditTrail.length > 0 && (
                    <div className="rounded-lg px-3.5 py-2 space-y-0.5 print-color-exact" style={{ backgroundColor: secondary, border: `1px solid ${border}`, fontSize: `${9.2 * fontScale}px` }}>
                      <div className="font-bold uppercase tracking-wider mb-0.5" style={{ color: primary, fontSize: `${8.4 * fontScale}px` }}>
                        Approval & Audit Trail
                      </div>
                      {doc.auditTrail.map((a, i) => (
                        <div
                          key={i}
                          className={
                            a.tone === 'danger'
                              ? 'text-red-700 font-semibold'
                              : a.tone === 'success'
                                ? 'text-emerald-800 font-semibold'
                                : ''
                          }
                          style={a.tone === 'normal' || !a.tone ? { color: text } : undefined}
                        >
                          <strong>{a.label}:</strong> {a.value}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {doc.totals && doc.totals.length > 0 && (
                  <div className="rounded-lg overflow-hidden bg-white" style={{ border: `1px solid ${border}` }}>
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
                          color: line.accent ? '#FFFFFF' : line.muted ? muted : text,
                          fontSize: `${(line.accent ? 11.2 : 9.6) * fontScale}px`,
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
            )}
          </div>

          {/* ================ 9. STAMP, SIGNATORIES & FOOTER ================ */}
          <div className="pt-6 mt-auto print-signatures print-avoid-break">
            {doc.signatures.length > 0 && (
              <div
                className="grid gap-6 items-end pt-3"
                style={{
                  gridTemplateColumns: isThermal
                    ? '1fr'
                    : `repeat(${doc.signatures.length}, minmax(0, 1fr))`,
                }}
              >
                {doc.signatures.map((label, idx) => {
                  const isLast = idx === doc.signatures.length - 1;
                  const isMiddle = doc.signatures.length === 3 && idx === 1;
                  return (
                    <div
                      key={idx}
                      className={`flex flex-col ${
                        isThermal
                          ? 'items-center text-center'
                          : isLast
                            ? 'items-end text-right'
                            : isMiddle
                              ? 'items-center text-center'
                              : 'items-start text-left'
                      }`}
                    >
                      <div className="h-16 flex items-center justify-end gap-2 mb-1">
                        {isLast && doc.showCompanyStamp && effectiveSettings.showCompanyStamp && !isThermal && (
                          identity.stampImageUrl ? (
                            <img
                              src={identity.stampImageUrl}
                              alt="Company Stamp"
                              className="w-16 h-16 object-contain opacity-90"
                            />
                          ) : (
                            <div
                              className="w-16 h-16 rounded-full flex items-center justify-center p-0.5 -rotate-12 opacity-85 print-color-exact"
                              style={{ border: `2px solid ${primary}`, color: primary }}
                            >
                              <div
                                className="w-full h-full rounded-full flex flex-col items-center justify-center text-center leading-tight px-0.5"
                                style={{ border: `1px dashed ${accent}` }}
                              >
                                <span className="text-[5.5px] font-extrabold tracking-wider uppercase leading-none">
                                  {effectiveSettings.stampTopText}
                                </span>
                                <span className="text-[5px] font-bold tracking-wide uppercase mt-0.5 leading-tight">
                                  {effectiveSettings.stampCenterText}
                                </span>
                                <span className="text-[4.6px] font-semibold uppercase leading-none opacity-80">
                                  {effectiveSettings.stampBottomText}
                                </span>
                              </div>
                            </div>
                          )
                        )}
                        {isLast && identity.signatureImageUrl && !isThermal && (
                          <img
                            src={identity.signatureImageUrl}
                            alt="Authorised Signature"
                            className="h-12 max-w-[110px] object-contain"
                          />
                        )}
                      </div>
                      <div
                        className="w-full border-t pt-1 font-semibold"
                        style={{ borderColor: border, fontSize: `${9.2 * fontScale}px`, color: text }}
                      >
                        {label}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <footer
              className="mt-4 pt-2 border-t flex flex-wrap items-center justify-between gap-2"
              style={{ borderColor: accent, fontSize: `${8.4 * fontScale}px`, color: muted }}
            >
              {footerLayout === 'minimal' ? (
                <span>{companyName} | {doc.docNumber}</span>
              ) : (
                <span>
                  {companyName} | {doc.docTitle} ({doc.docNumber}) | {effectiveSettings.footerNote || 'Computer-generated document'}
                  {footerLayout === 'detailed' && identity.phone ? ` | Ph: ${identity.phone}` : ''}
                  {footerLayout === 'detailed' ? ` | Printed ${printedAt}` : ''}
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
  },
);

PrintableDocumentView.displayName = 'PrintableDocumentView';
