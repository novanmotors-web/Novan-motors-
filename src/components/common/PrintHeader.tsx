import React from 'react';
import { Building2 } from 'lucide-react';
import { BrandLogo } from './BrandLogo.tsx';
import { useAuth } from '../../context/AuthContext.tsx';
import { useOptionalInvoiceSettings } from '../../context/InvoiceSettingsContext.tsx';
import {
  resolveCompanyDocumentIdentity,
  resolveInvoiceSettings,
} from '../../lib/invoiceSettings.ts';
import type { Company } from '../../types/erp.ts';

interface PrintHeaderProps {
  title: string;
  subtitle?: string;
  company?: Company | null;
  alwaysVisible?: boolean;
  metaLines?: Array<{ label: string; value: string }>;
}

/**
 * Shared corporate print header for all ERP registers and module printouts.
 * Matches the master NOVAN MOTORS Tax Invoice reference design using live
 * Company Master & Invoice Customizer settings (zero hardcoded party data).
 */
export const PrintHeader: React.FC<PrintHeaderProps> = ({
  title,
  subtitle,
  company: companyProp,
  alwaysVisible = false,
  metaLines,
}) => {
  const { company: authCompany, profile } = useAuth();
  const invoiceSettingsCtx = useOptionalInvoiceSettings();
  const company = companyProp ?? authCompany;

  const settings = invoiceSettingsCtx
    ? invoiceSettingsCtx.getEffective()
    : resolveInvoiceSettings(null, company);
  const identity = resolveCompanyDocumentIdentity(company, settings);

  const primary = settings.primaryColor || '#812238';
  const secondary = settings.secondaryColor || '#F4F6F9';
  const accent = settings.accentColor || '#9CA3AF';
  const border = settings.borderColor || '#C8CDD4';
  const text = settings.textColor || '#171717';
  const muted = settings.mutedTextColor || '#4B5563';
  const showIcons = settings.showSectionIcons !== false;

  const printedDate = new Date().toLocaleDateString('en-IN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const printedAt = new Date().toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  const hasCompanyDetails = Boolean(
    identity.address ||
      identity.gstin ||
      identity.stateLabel ||
      identity.phone ||
      identity.email ||
      identity.website ||
      identity.pan ||
      identity.cin ||
      identity.tradeLicense ||
      identity.timings ||
      identity.tagline,
  );

  const lineGstinState = [
    identity.gstin ? `GSTIN: ${identity.gstin}` : '',
    identity.stateLabel ? `State: ${identity.stateLabel}` : '',
  ]
    .filter(Boolean)
    .join(' | ');

  const lineContact = [
    identity.phone ? `Phone: ${identity.phone}` : '',
    identity.email ? `Email: ${identity.email}` : '',
  ]
    .filter(Boolean)
    .join(' | ');

  const lineRegMeta = [
    identity.website ? `Website: ${identity.website}` : '',
    identity.pan ? `PAN: ${identity.pan}` : '',
    identity.cin ? `CIN: ${identity.cin}` : '',
  ]
    .filter(Boolean)
    .join(' | ');

  const lineLicenseTimings = [
    identity.tradeLicense ? `Trade License No.: ${identity.tradeLicense}` : '',
    identity.timings ? `Timings: ${identity.timings}` : '',
  ]
    .filter(Boolean)
    .join(' | ');

  return (
    <div
      className={`${
        alwaysVisible ? 'block' : 'hidden print-only'
      } mb-4 text-slate-900 novan-corporate-print-header`}
      style={{
        ['--doc-primary' as string]: primary,
        ['--doc-secondary' as string]: secondary,
        ['--doc-accent' as string]: accent,
        ['--doc-border' as string]: border,
        ['--doc-text' as string]: text,
        color: text,
      }}
    >
      {/* Top Corporate Header Row */}
      <div className="flex items-start justify-between gap-4 pb-3">
        <div className="flex items-center gap-3 min-w-0">
          <BrandLogo
            src={identity.logoUrl}
            width={Math.min(Math.max(company?.logoWidth || 64, 52), 72)}
            height={Math.min(Math.max(company?.logoHeight || 64, 52), 72)}
            className="rounded-full bg-white"
          />
          <div className="min-w-0">
            <h1
              className="text-[22px] font-extrabold tracking-tight leading-none uppercase print-heading"
              style={{ color: primary }}
            >
              {identity.baseCompanyName.toUpperCase()}
            </h1>
            {settings.brandSubtitle && (
              <p
                className="text-[9.5px] font-bold tracking-[0.06em] uppercase mt-1"
                style={{ color: primary }}
              >
                {settings.brandSubtitle}
              </p>
            )}
          </div>
        </div>

        {/* Right Title Ribbon & Metadata */}
        <div className="text-right shrink-0 min-w-[205px]">
          <div
            className="inline-block text-white px-4 py-1.5 rounded-md text-[13px] font-extrabold uppercase tracking-[0.05em] print-color-exact"
            style={{ backgroundColor: primary }}
          >
            {title}
          </div>
          {subtitle && (
            <p
              className="text-[9px] font-bold uppercase tracking-[0.04em] mt-1.5 max-w-[280px] ml-auto"
              style={{ color: primary }}
            >
              {subtitle}
            </p>
          )}
          <div className="mt-1.5 space-y-0.5 text-[9.5px] font-mono-tabular">
            <div className="flex items-center justify-between gap-4">
              <span className="font-sans" style={{ color: muted }}>Date:</span>
              <span className="font-semibold" style={{ color: text }}>{printedDate}</span>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span className="font-sans" style={{ color: muted }}>Printed:</span>
              <span className="font-semibold" style={{ color: text }}>{printedAt}</span>
            </div>
            {profile?.displayName && (
              <div className="flex items-center justify-between gap-4">
                <span className="font-sans" style={{ color: muted }}>By:</span>
                <span className="font-semibold" style={{ color: text }}>{profile.displayName}</span>
              </div>
            )}
            {metaLines &&
              metaLines.map((m) => (
                <div key={m.label} className="flex items-center justify-between gap-4">
                  <span className="font-sans" style={{ color: muted }}>{m.label}:</span>
                  <span className="font-semibold" style={{ color: text }}>{m.value}</span>
                </div>
              ))}
          </div>
        </div>
      </div>

      {/* Double Horizontal Accent Line (Deep Maroon + Silver/Metallic Grey) */}
      <div className="space-y-[2.5px] mb-3" aria-hidden="true">
        <div
          className="h-[2.5px] w-full print-color-exact"
          style={{ backgroundColor: primary }}
        />
        <div
          className="h-[1px] w-full print-color-exact"
          style={{ backgroundColor: accent }}
        />
      </div>

      {/* Full-Width Company Details Card (Matching Reference Tax Invoice) */}
      {settings.showCompanyDetailsAllDocs !== false && hasCompanyDetails && (
        <div
          className="rounded-lg px-3.5 py-2.5 print-avoid-break print-color-exact"
          style={{
            backgroundColor: secondary,
            border: `1px solid ${border}`,
          }}
        >
          <div
            className="flex items-center gap-1.5 text-[8.5px] font-bold uppercase tracking-wider mb-0.5"
            style={{ color: primary }}
          >
            {showIcons && <Building2 className="w-3 h-3 shrink-0" />}
            {settings.companyDetailsHeading || 'COMPANY DETAILS:'}
          </div>
          <div className="text-[11px] font-bold leading-snug" style={{ color: text }}>
            {identity.displayCompanyName}
          </div>
          <div className="text-[9px] leading-snug mt-0.5 space-y-0.5" style={{ color: muted }}>
            {identity.address && <div style={{ color: text }}>{identity.address}</div>}
            {lineGstinState && <div className="font-mono-tabular">{lineGstinState}</div>}
            {lineContact && <div>{lineContact}</div>}
            {lineRegMeta && <div className="font-mono-tabular">{lineRegMeta}</div>}
            {lineLicenseTimings && <div>{lineLicenseTimings}</div>}
            {identity.tagline && (
              <div className="font-medium pt-0.5" style={{ color: text }}>
                {identity.tagline}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
