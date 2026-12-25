import React, { useEffect, useState } from 'react';
import { Palette, Printer, Save, RotateCcw } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { extractFriendlyError } from '../../lib/firebase.ts';
import { hasPermission } from '../../lib/permissions.ts';
import {
  validateEmail,
  validateGstin,
  validateIfsc,
  validatePan,
  validatePincode,
} from '../../lib/validators.ts';
import { recordAuditEvent, updateCompanySettings } from '../../services/erpService.ts';
import { OFFICIAL_LOGO_PATH, type Company } from '../../types/erp.ts';
import { BrandLogo } from '../../components/common/BrandLogo.tsx';
import { PrintButton } from '../../components/common/PrintButton.tsx';
import { DEFAULT_INVOICE_FORMAT } from '../../lib/integrationRules.ts';

interface CompanySettingsPageProps {
  onNotify: (type: 'success' | 'error', text: string) => void;
}

export const CompanySettingsPage: React.FC<CompanySettingsPageProps> = ({
  onNotify,
}) => {
  const { actor, company, profile, setCompanyState } = useAuth();
  const canEdit = hasPermission(profile, 'company', 'edit');
  const canPrint = hasPermission(profile, 'company', 'print');

  const [form, setForm] = useState<Company | null>(company);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (company) setForm(company);
  }, [company]);

  if (!form) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-sm text-slate-500">
        Loading company master record...
      </div>
    );
  }

  const updateField = <K extends keyof Company>(key: K, val: Company[K]) => {
    setForm((prev) => (prev ? { ...prev, [key]: val } : prev));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actor || !canEdit) {
      onNotify('error', 'You do not have permission to edit company settings.');
      return;
    }

    setFormError(null);
    if (!form.name.trim()) {
      setFormError('Company Name is required.');
      return;
    }
    const gstinErr = validateGstin(form.gstin);
    if (gstinErr) return setFormError(gstinErr);
    const panErr = validatePan(form.pan);
    if (panErr) return setFormError(panErr);
    const pinErr = validatePincode(form.pincode);
    if (pinErr) return setFormError(pinErr);
    const ifscErr = validateIfsc(form.bankIfsc);
    if (ifscErr) return setFormError(ifscErr);
    if (form.email.trim() && !validateEmail(form.email)) {
      return setFormError('Company email address format is invalid.');
    }
    if (form.logoWidth < 24 || form.logoWidth > 400 || form.logoHeight < 24 || form.logoHeight > 400) {
      return setFormError('Logo width and height must be between 24px and 400px.');
    }

    setSaving(true);
    try {
      await updateCompanySettings(actor, form.id, form);
      setCompanyState({
        ...form,
        gstin: form.gstin.toUpperCase(),
        pan: form.pan.toUpperCase(),
        bankIfsc: form.bankIfsc.toUpperCase(),
      });
      onNotify('success', 'Company master settings saved and logged to audit trail.');
    } catch (err) {
      const msg = extractFriendlyError(err);
      setFormError(msg);
      onNotify('error', msg);
    } finally {
      setSaving(false);
    }
  };

  const logCompanyPrint = () => {
    if (actor) {
      void recordAuditEvent(actor, {
        module: 'company',
        action: 'PRINT',
        entityType: 'CompanyProfile',
        entityId: form.id,
        entityLabel: form.name,
        summary: `Printed company profile and letterhead preview for ${form.name}`,
      }).catch(() => {});
    }
  };

  return (
    <div id="print-company-letterhead" className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Company Master & Settings</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Configure legal entity, GSTIN, bank details, invoice terms, and official emblem dimensions.
          </p>
        </div>

        {canPrint && (
          <PrintButton
            targetId="print-company-letterhead"
            documentTitle={`${form.name || 'NOVAN-MOTORS'}-Company-Profile`}
            label="Print Company Letterhead"
            orientation="portrait"
            onNotify={onNotify}
            onAfterPrint={logCompanyPrint}
            className="px-4 py-2 text-sm self-start sm:self-auto"
          />
        )}
      </div>

      {/* Printable Invoice / Document Header Preview */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-4 no-print">
          Official Document & Invoice Header Preview
        </div>
        <div className="flex flex-col sm:flex-row items-start gap-5 pb-4 border-b border-slate-200">
          <BrandLogo
            src={form.logoUrl}
            width={form.logoWidth || 120}
            height={form.logoHeight || 120}
          />
          <div className="flex-1 min-w-0 space-y-1">
            <h2 className="text-lg font-bold text-slate-900">{form.name || 'NOVAN MOTORS'}</h2>
            {form.legalName && form.legalName !== form.name && (
              <p className="text-xs text-slate-600">Legal Name: {form.legalName}</p>
            )}
            <p className="text-sm text-slate-600">
              {form.address
                ? `${form.address}${form.city ? `, ${form.city}` : ''}${form.state ? `, ${form.state}` : ''}${form.pincode ? ` - ${form.pincode}` : ''}`
                : 'Address not configured yet — enter official address below.'}
            </p>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 pt-1 font-mono-tabular">
              <span>GSTIN: {form.gstin || 'Not Set'}</span>
              <span aria-hidden="true">·</span>
              <span>PAN: {form.pan || 'Not Set'}</span>
              <span aria-hidden="true">·</span>
              <span>Phone: {form.phone || 'Not Set'}</span>
              <span aria-hidden="true">·</span>
              <span>Email: {form.email || 'Not Set'}</span>
            </div>
          </div>
        </div>
      </section>

      <form onSubmit={(e) => void handleSave(e)} className="space-y-6 no-print">
        {formError && (
          <div className="p-3.5 bg-red-50 border border-red-200 rounded-lg text-sm text-red-800">
            {formError}
          </div>
        )}

        {/* General & Tax Registration */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <h3 className="text-base font-semibold text-slate-900 pb-3 border-b border-slate-200">
            Organization & GST Registration
          </h3>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Company Name *
              </label>
              <input
                type="text"
                required
                disabled={!canEdit}
                value={form.name}
                onChange={(e) => updateField('name', e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#7A0C1B]/20 focus:border-[#7A0C1B] disabled:bg-slate-50"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Registered Legal Name
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={form.legalName}
                onChange={(e) => updateField('legalName', e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#7A0C1B]/20 focus:border-[#7A0C1B] disabled:bg-slate-50"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Business Type
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={form.businessType}
                onChange={(e) => updateField('businessType', e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#7A0C1B]/20 focus:border-[#7A0C1B] disabled:bg-slate-50"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                GSTIN (15-Character)
              </label>
              <input
                type="text"
                disabled={!canEdit}
                maxLength={15}
                placeholder="e.g. 19AAACN1234A1Z5"
                value={form.gstin}
                onChange={(e) => updateField('gstin', e.target.value.toUpperCase())}
                className="w-full px-3 py-2 text-sm font-mono-tabular uppercase border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#7A0C1B]/20 focus:border-[#7A0C1B] disabled:bg-slate-50"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                PAN Number
              </label>
              <input
                type="text"
                disabled={!canEdit}
                maxLength={10}
                placeholder="e.g. AAACN1234A"
                value={form.pan}
                onChange={(e) => updateField('pan', e.target.value.toUpperCase())}
                className="w-full px-3 py-2 text-sm font-mono-tabular uppercase border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#7A0C1B]/20 focus:border-[#7A0C1B] disabled:bg-slate-50"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Country & Currency
              </label>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  disabled={!canEdit}
                  value={form.country}
                  onChange={(e) => updateField('country', e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-slate-50"
                />
                <input
                  type="text"
                  disabled={!canEdit}
                  value={form.currency}
                  onChange={(e) => updateField('currency', e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-lg bg-slate-50"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Address & Contact */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <h3 className="text-base font-semibold text-slate-900 pb-3 border-b border-slate-200">
            Address & Contact Information
          </h3>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <div className="md:col-span-2 lg:col-span-3">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Registered Street Address
              </label>
              <input
                type="text"
                disabled={!canEdit}
                placeholder="Enter factory / registered office address"
                value={form.address}
                onChange={(e) => updateField('address', e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#7A0C1B]/20 focus:border-[#7A0C1B] disabled:bg-slate-50"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                City
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={form.city}
                onChange={(e) => updateField('city', e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg disabled:bg-slate-50"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                State
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={form.state}
                onChange={(e) => updateField('state', e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg disabled:bg-slate-50"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  State Code
                </label>
                <input
                  type="text"
                  disabled={!canEdit}
                  placeholder="19"
                  value={form.stateCode}
                  onChange={(e) => updateField('stateCode', e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-lg disabled:bg-slate-50"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  PIN Code
                </label>
                <input
                  type="text"
                  disabled={!canEdit}
                  maxLength={6}
                  value={form.pincode}
                  onChange={(e) => updateField('pincode', e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-lg disabled:bg-slate-50"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Contact Phone
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={form.phone}
                onChange={(e) => updateField('phone', e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-lg disabled:bg-slate-50"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Official Email
              </label>
              <input
                type="email"
                disabled={!canEdit}
                value={form.email}
                onChange={(e) => updateField('email', e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg disabled:bg-slate-50"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Website
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={form.website}
                onChange={(e) => updateField('website', e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg disabled:bg-slate-50"
              />
            </div>
          </div>
        </div>

        {/* Banking, Logo Dimensions & Operational Policy */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h3 className="text-base font-semibold text-slate-900 pb-3 border-b border-slate-200">
              Bank Details & Invoice Terms
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Bank Name
                </label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={form.bankName}
                  onChange={(e) => updateField('bankName', e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg disabled:bg-slate-50"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Account Number
                </label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={form.bankAccountNumber}
                  onChange={(e) => updateField('bankAccountNumber', e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-lg disabled:bg-slate-50"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  IFSC Code
                </label>
                <input
                  type="text"
                  disabled={!canEdit}
                  maxLength={11}
                  value={form.bankIfsc}
                  onChange={(e) => updateField('bankIfsc', e.target.value.toUpperCase())}
                  className="w-full px-3 py-2 text-sm font-mono-tabular uppercase border border-slate-300 rounded-lg disabled:bg-slate-50"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Bank Branch
                </label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={form.bankBranch}
                  onChange={(e) => updateField('bankBranch', e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg disabled:bg-slate-50"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Invoice Series Prefix
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={form.invoicePrefix}
                onChange={(e) => updateField('invoicePrefix', e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-lg disabled:bg-slate-50"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Invoice Terms & Conditions
              </label>
              <textarea
                rows={3}
                disabled={!canEdit}
                value={form.invoiceTerms}
                onChange={(e) => updateField('invoiceTerms', e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg disabled:bg-slate-50"
              />
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h3 className="text-base font-semibold text-slate-900 pb-3 border-b border-slate-200">
              Official Logo Dimensions & ERP Controls
            </h3>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Official Logo Asset Path
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  disabled={!canEdit}
                  value={form.logoUrl}
                  onChange={(e) => updateField('logoUrl', e.target.value)}
                  className="flex-1 px-3 py-2 text-xs font-mono-tabular border border-slate-300 rounded-lg disabled:bg-slate-50"
                />
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => updateField('logoUrl', OFFICIAL_LOGO_PATH)}
                    title="Restore official NOVAN MOTORS emblem"
                    className="px-3 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap inline-flex items-center gap-1"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Official Logo
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Print Logo Width (px)
                </label>
                <input
                  type="number"
                  min={24}
                  max={400}
                  disabled={!canEdit}
                  value={form.logoWidth}
                  onChange={(e) => updateField('logoWidth', Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-lg disabled:bg-slate-50"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Print Logo Height (px)
                </label>
                <input
                  type="number"
                  min={24}
                  max={400}
                  disabled={!canEdit}
                  value={form.logoHeight}
                  onChange={(e) => updateField('logoHeight', Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-lg disabled:bg-slate-50"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Default Workspace Language
              </label>
              <select
                disabled={!canEdit}
                value={form.defaultLanguage}
                onChange={(e) =>
                  updateField('defaultLanguage', e.target.value as 'en' | 'bn')
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white disabled:bg-slate-50"
              >
                <option value="en">English (India)</option>
                <option value="bn">Bengali (বাংলা)</option>
              </select>
            </div>

            <label className="flex items-start gap-3 pt-2 cursor-pointer">
              <input
                type="checkbox"
                disabled={!canEdit}
                checked={form.allowNegativeStock}
                onChange={(e) => updateField('allowNegativeStock', e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-[#7A0C1B] focus:ring-[#7A0C1B]"
              />
              <div>
                <div className="text-sm font-medium text-slate-900">
                  Allow Negative Stock (Authorized Override)
                </div>
                <div className="text-xs text-slate-500">
                  Disabled by default to prevent outward stock dispatch below zero balance.
                </div>
              </div>
            </label>
          </div>
        </div>

        {/* Invoice Format & Colour Settings */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
            <div className="flex items-center gap-2">
              <Palette className="w-4 h-4 text-[#5B1026]" />
              <h3 className="text-base font-semibold text-slate-900">
                Invoice Format & Colour Settings
              </h3>
            </div>
            <div
              className="px-3 py-1 rounded text-[11px] font-bold text-white"
              style={{ backgroundColor: form.invoiceAccentColor || DEFAULT_INVOICE_FORMAT.invoiceAccentColor }}
            >
              Live Accent Preview
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Invoice Template Style
              </label>
              <select
                disabled={!canEdit}
                value={form.invoiceTemplate || DEFAULT_INVOICE_FORMAT.invoiceTemplate}
                onChange={(e) =>
                  updateField(
                    'invoiceTemplate',
                    e.target.value as Company['invoiceTemplate'],
                  )
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white disabled:bg-slate-50"
              >
                <option value="classic_maroon">Classic Brand Header</option>
                <option value="modern_gold">Modern Tinted Header</option>
                <option value="minimal_slate">Minimal Clean GST</option>
                <option value="compact_gst">Compact High-Density</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Primary Invoice Accent Colour
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  disabled={!canEdit}
                  value={form.invoiceAccentColor || DEFAULT_INVOICE_FORMAT.invoiceAccentColor}
                  onChange={(e) => updateField('invoiceAccentColor', e.target.value)}
                  className="h-9 w-12 rounded border border-slate-300 cursor-pointer disabled:opacity-50"
                />
                <input
                  type="text"
                  disabled={!canEdit}
                  value={form.invoiceAccentColor || DEFAULT_INVOICE_FORMAT.invoiceAccentColor}
                  onChange={(e) => updateField('invoiceAccentColor', e.target.value)}
                  className="flex-1 px-2.5 py-2 text-xs font-mono-tabular border border-slate-300 rounded-lg uppercase disabled:bg-slate-50"
                />
              </div>
              <div className="flex gap-1.5 mt-1.5">
                {['#5B1026', '#801C3A', '#1E3A5F', '#0F4C3A', '#334155'].map((c) => (
                  <button
                    key={c}
                    type="button"
                    disabled={!canEdit}
                    onClick={() => updateField('invoiceAccentColor', c)}
                    className="w-5 h-5 rounded-full border border-slate-300"
                    style={{ backgroundColor: c }}
                    title={`Use ${c}`}
                  />
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Header Background Tint
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  disabled={!canEdit}
                  value={form.invoiceHeaderBg || DEFAULT_INVOICE_FORMAT.invoiceHeaderBg}
                  onChange={(e) => updateField('invoiceHeaderBg', e.target.value)}
                  className="h-9 w-12 rounded border border-slate-300 cursor-pointer disabled:opacity-50"
                />
                <input
                  type="text"
                  disabled={!canEdit}
                  value={form.invoiceHeaderBg || DEFAULT_INVOICE_FORMAT.invoiceHeaderBg}
                  onChange={(e) => updateField('invoiceHeaderBg', e.target.value)}
                  className="flex-1 px-2.5 py-2 text-xs font-mono-tabular border border-slate-300 rounded-lg uppercase disabled:bg-slate-50"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Default Paper Size
              </label>
              <select
                disabled={!canEdit}
                value={form.invoicePaperSize || DEFAULT_INVOICE_FORMAT.invoicePaperSize}
                onChange={(e) =>
                  updateField(
                    'invoicePaperSize',
                    e.target.value as Company['invoicePaperSize'],
                  )
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white disabled:bg-slate-50"
              >
                <option value="A4">A4 Portrait</option>
                <option value="A4_LANDSCAPE">A4 Landscape</option>
                <option value="THERMAL_80">Thermal 80mm</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                disabled={!canEdit}
                checked={form.invoiceShowBank ?? true}
                onChange={(e) => updateField('invoiceShowBank', e.target.checked)}
                className="rounded border-slate-300 text-[#7A0C1B]"
              />
              Show Bank Details on Invoice
            </label>
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                disabled={!canEdit}
                checked={form.invoiceShowStamp ?? true}
                onChange={(e) => updateField('invoiceShowStamp', e.target.checked)}
                className="rounded border-slate-300 text-[#7A0C1B]"
              />
              Show Company Stamp Area
            </label>
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                disabled={!canEdit}
                checked={form.invoiceShowSerials ?? true}
                onChange={(e) => updateField('invoiceShowSerials', e.target.checked)}
                className="rounded border-slate-300 text-[#7A0C1B]"
              />
              Include Vehicle Serial Numbers
            </label>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Invoice Footer Note
            </label>
            <input
              type="text"
              disabled={!canEdit}
              value={form.invoiceFooterNote ?? DEFAULT_INVOICE_FORMAT.invoiceFooterNote}
              onChange={(e) => updateField('invoiceFooterNote', e.target.value)}
              placeholder="Computer-generated document from NOVAN MOTORS ERP."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg disabled:bg-slate-50"
            />
          </div>
        </div>

        {canEdit && (
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-lg transition-colors disabled:opacity-60"
            >
              <Save className="w-4 h-4" />
              {saving ? 'Saving Settings...' : 'Save Company Settings'}
            </button>
          </div>
        )}
      </form>
    </div>
  );
};
