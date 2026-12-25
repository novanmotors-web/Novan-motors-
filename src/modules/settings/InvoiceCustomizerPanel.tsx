import React, { useEffect, useMemo, useState } from 'react';
import {
  Edit3,
  Eye,
  Image as ImageIcon,
  LayoutTemplate,
  Palette,
  RotateCcw,
  Save,
  Type,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { useInvoiceSettings } from '../../context/InvoiceSettingsContext.tsx';
import { extractFriendlyError } from '../../lib/firebase.ts';
import { hasPermission } from '../../lib/permissions.ts';
import { listBranches } from '../../services/erpService.ts';
import {
  ALLOWED_FONT_FAMILIES,
  ALLOWED_FOOTER_LAYOUTS,
  ALLOWED_HEADER_LAYOUTS,
  buildSampleDocumentsMap,
  DEFAULT_INVOICE_SETTINGS,
  formatDocumentNumberPreview,
  INVOICE_COLOR_PRESETS,
  PREVIEW_SAMPLE_LABELS,
  resolveInvoiceSettings,
  type EditableInvoiceSettings,
  type PreviewSampleDocKey,
} from '../../lib/invoiceSettings.ts';
import type {
  Branch,
  InvoiceFontFamily,
  InvoiceFooterLayout,
  InvoiceHeaderLayout,
} from '../../types/erp.ts';
import { PrintableDocumentView } from '../../components/print/PrintableDocumentView.tsx';

interface InvoiceCustomizerPanelProps {
  onNotify: (type: 'success' | 'error', text: string) => void;
  compactHeader?: boolean;
}

const TOGGLE_ITEMS: Array<{
  key: keyof EditableInvoiceSettings;
  label: string;
  desc: string;
}> = [
  { key: 'showCompanyDetailsBox', label: 'Company Details Box (Tax Invoice)', desc: 'Full-width box with GSTIN, PAN, CIN, License & Timings' },
  { key: 'showCompanyDetailsAllDocs', label: 'Company Details Card (All Documents)', desc: 'Consistent corporate card across PO, GRN, Challan, Job Card & Reports' },
  { key: 'showSupplySerialsGrid', label: 'Supply & Vehicle Serials Grid', desc: '2×3 box with Place of Supply, Status, Branch & EV Serials' },
  { key: 'showHsnSummaryTable', label: 'HSN/SAC Tax Summary Table', desc: 'Breakdown of CGST/SGST or IGST per HSN code' },
  { key: 'showAmountInWordsBox', label: 'Amount in Words Box', desc: 'Rounded card displaying Grand Total in Indian Rupees' },
  { key: 'showBankDetailsBox', label: 'Bank Details (Tax Invoice)', desc: 'Bank name, Account No., IFSC & branch info on invoices' },
  { key: 'showBankAllDocs', label: 'Bank Details (Other Documents)', desc: 'Show bank block on vouchers/ledgers that include payment details' },
  { key: 'showTermsBox', label: 'Terms & Conditions', desc: 'Legal terms & jurisdiction footer block' },
  { key: 'showCompanyStamp', label: 'Company Stamp Seal', desc: 'Custom stamp image or circular double-ring vector seal' },
  { key: 'showCustomerSignature', label: 'Customer Signature Line', desc: 'Receiver signature block on bottom-left' },
  { key: 'showSectionIcons', label: 'Section Icons', desc: 'Building, clipboard, truck, map pin & status icons' },
  { key: 'showDocStatusBadge', label: 'Document Status Label', desc: 'Display Posted / Approved / Paid / Ready status in header' },
  { key: 'showDateAndFy', label: 'Date & Financial Year', desc: 'Show document date and Indian FY (e.g. 2026-27) in header' },
];

export const InvoiceCustomizerPanel: React.FC<InvoiceCustomizerPanelProps> = ({
  onNotify,
  compactHeader = false,
}) => {
  const { actor, profile, company } = useAuth();
  const { allSettings, saveSettings, resetSettings } = useInvoiceSettings();

  const [branches, setBranches] = useState<Branch[]>([]);
  const [selectedBranchId, setSelectedBranchId] = useState('');
  const [previewDocKey, setPreviewDocKey] = useState<PreviewSampleDocKey>('tax_invoice');
  const [activeTab, setActiveTab] = useState<'theme' | 'layout' | 'texts' | 'toggles'>('theme');
  const [editMode, setEditMode] = useState(false);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [serialSample, setSerialSample] = useState(
    '[Chassis / Motor / Controller / Battery / Charger Serials]',
  );

  const canEdit =
    Boolean(profile?.isAdmin) ||
    hasPermission(profile, 'company', 'edit') ||
    hasPermission(profile, 'settings', 'edit') ||
    hasPermission(profile, 'invoices', 'edit');

  const [draft, setDraft] = useState<EditableInvoiceSettings>(() =>
    resolveInvoiceSettings(null, company),
  );

  useEffect(() => {
    if (!actor) return;
    void listBranches(actor)
      .then(setBranches)
      .catch(() => setBranches([]));
  }, [actor]);

  useEffect(() => {
    const match = selectedBranchId
      ? allSettings.find((s) => s.branchId === selectedBranchId)
      : allSettings.find((s) => !s.branchId);
    const branchObj = branches.find((b) => b.id === selectedBranchId);
    const resolved = resolveInvoiceSettings(match ?? allSettings.find((s) => !s.branchId), company);
    setDraft({
      ...resolved,
      branchId: selectedBranchId,
      scopeLabel: selectedBranchId
        ? `Branch: ${branchObj?.name || selectedBranchId}`
        : 'All Branches (Global Default)',
    });
  }, [selectedBranchId, allSettings, company, branches]);

  const sampleDocs = useMemo(() => buildSampleDocumentsMap(company), [company]);
  const activePreviewDoc = sampleDocs[previewDocKey];
  const isLandscapePreview = activePreviewDoc.orientation === 'landscape';

  const numberPreview = useMemo(
    () =>
      formatDocumentNumberPreview(
        draft.invoicePrefixOverride || company?.invoicePrefix || 'NM/INV/',
        draft.docNumberFormat,
        '2026-27',
        12,
      ),
    [draft.invoicePrefixOverride, draft.docNumberFormat, company?.invoicePrefix],
  );

  const updateField = <K extends keyof EditableInvoiceSettings>(
    key: K,
    value: EditableInvoiceSettings[K],
  ) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
  };

  const handleSave = async () => {
    if (!canEdit) {
      onNotify('error', 'You do not have permission to edit document design settings.');
      return;
    }
    setSaving(true);
    try {
      await saveSettings(draft);
      onNotify(
        'success',
        `Global document design saved to Firestore for ${draft.scopeLabel}. Applies immediately across all ERP print previews & PDFs.`,
      );
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    if (!canEdit) return;
    setResetting(true);
    try {
      const saved = await resetSettings(selectedBranchId, draft.scopeLabel);
      setDraft(resolveInvoiceSettings(saved, company));
      onNotify('success', `Reset ${draft.scopeLabel} to NOVAN MOTORS Deep Maroon defaults.`);
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Top Action Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          {!compactHeader && (
            <div className="w-10 h-10 rounded-xl bg-[#812238]/10 text-[#812238] flex items-center justify-center shrink-0">
              <Palette className="w-5 h-5" />
            </div>
          )}
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-slate-900">
              Global Document Design & Template Customizer
            </h2>
            <p className="text-xs text-slate-500">
              Centralized NOVAN MOTORS corporate styling (Deep Maroon <span className="font-mono-tabular">#812238</span>) applied across all ERP documents, print previews & PDFs.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedBranchId}
            onChange={(e) => setSelectedBranchId(e.target.value)}
            aria-label="Select scope for document design"
            className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg bg-white"
          >
            <option value="">All Branches (Global Default)</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                Branch Override: {b.code} — {b.name}
              </option>
            ))}
          </select>

          {previewDocKey === 'tax_invoice' && (
            <button
              type="button"
              onClick={() => setEditMode((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
                editMode
                  ? 'bg-amber-100 text-amber-900 border-amber-400'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
            >
              {editMode ? <Eye className="w-3.5 h-3.5" /> : <Edit3 className="w-3.5 h-3.5" />}
              {editMode ? 'Exit Edit Mode' : 'Inline Edit Mode'}
            </button>
          )}

          {canEdit && (
            <>
              <button
                type="button"
                onClick={() => void handleReset()}
                disabled={resetting}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {resetting ? 'Resetting...' : 'Reset Default'}
              </button>
              <button
                type="button"
                onClick={() => void handleSave()}
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-[#812238] hover:bg-[#66192B] rounded-lg disabled:opacity-60"
              >
                <Save className="w-3.5 h-3.5" />
                {saving ? 'Saving...' : 'Save Design'}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Split-Screen Editor + Live Preview */}
      <div className="grid grid-cols-1 xl:grid-cols-[430px_1fr] gap-4 items-start">
        {/* Left Controls Panel */}
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="grid grid-cols-4 border-b border-slate-200 bg-slate-50">
            {[
              { id: 'theme' as const, label: 'Theme', icon: Palette },
              { id: 'layout' as const, label: 'Media', icon: ImageIcon },
              { id: 'texts' as const, label: 'Texts', icon: Type },
              { id: 'toggles' as const, label: 'Fields', icon: LayoutTemplate },
            ].map((t) => {
              const Icon = t.icon;
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`flex items-center justify-center gap-1 py-2.5 text-[11.5px] font-semibold border-b-2 transition-colors ${
                    active
                      ? 'border-[#812238] text-[#812238] bg-white'
                      : 'border-transparent text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span className="truncate">{t.label}</span>
                </button>
              );
            })}
          </div>

          <div className="p-4 space-y-4 max-h-[72vh] overflow-y-auto">
            {activeTab === 'theme' && (
              <div className="space-y-4">
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                    Quick Brand Presets
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {INVOICE_COLOR_PRESETS.map((p) => (
                      <button
                        key={p.label}
                        type="button"
                        disabled={!canEdit}
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            primaryColor: p.primary,
                            secondaryColor: p.secondary,
                            accentColor: p.accent,
                            borderColor: p.border,
                          }))
                        }
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium rounded-lg border border-slate-200 hover:border-slate-400 bg-white"
                      >
                        <span
                          className="w-3.5 h-3.5 rounded-full border border-black/10"
                          style={{ backgroundColor: p.primary }}
                        />
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>

                {(
                  [
                    ['primaryColor', 'Primary Colour (Headers, Tables, Ribbon, Totals)'],
                    ['secondaryColor', 'Light Background (Company / Party Cards)'],
                    ['accentColor', 'Accent Colour (Silver / Metallic Grey Rules)'],
                    ['borderColor', 'Border Colour (Panels & Table Grid)'],
                    ['textColor', 'Main Text Colour'],
                    ['mutedTextColor', 'Muted Label / Footer Colour'],
                  ] as Array<[keyof EditableInvoiceSettings, string]>
                ).map(([key, label]) => (
                  <div key={key}>
                    <label className="block text-xs font-medium text-slate-700 mb-1">{label}</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        disabled={!canEdit}
                        value={String(draft[key] || DEFAULT_INVOICE_SETTINGS[key])}
                        onChange={(e) => updateField(key, e.target.value)}
                        className="h-9 w-11 rounded border border-slate-300 cursor-pointer disabled:opacity-50"
                      />
                      <input
                        type="text"
                        disabled={!canEdit}
                        value={String(draft[key] || DEFAULT_INVOICE_SETTINGS[key])}
                        onChange={(e) => updateField(key, e.target.value)}
                        className="flex-1 px-2.5 py-2 text-xs font-mono-tabular uppercase border border-slate-300 rounded-lg disabled:bg-slate-50"
                      />
                    </div>
                  </div>
                ))}

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Font Style</label>
                  <select
                    disabled={!canEdit}
                    value={draft.fontFamily}
                    onChange={(e) => updateField('fontFamily', e.target.value as InvoiceFontFamily)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white disabled:bg-slate-50"
                  >
                    {ALLOWED_FONT_FAMILIES.map((f) => (
                      <option key={f} value={f}>{f}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs font-medium text-slate-700 mb-1">
                    <span>Font Size Scaling</span>
                    <span className="font-mono-tabular text-[#812238] font-bold">
                      {Math.round(draft.fontSizeScale * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.85}
                    max={1.2}
                    step={0.02}
                    disabled={!canEdit}
                    value={draft.fontSizeScale}
                    onChange={(e) => updateField('fontSizeScale', Number(e.target.value))}
                    className="w-full accent-[#812238]"
                  />
                  <div className="flex justify-between text-[10px] text-slate-400">
                    <span>85% (Compact)</span>
                    <span>100% (Standard)</span>
                    <span>120% (Large)</span>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'layout' && (
              <div className="space-y-3.5">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Header Layout</label>
                    <select
                      disabled={!canEdit}
                      value={draft.headerLayout}
                      onChange={(e) => updateField('headerLayout', e.target.value as InvoiceHeaderLayout)}
                      className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white capitalize"
                    >
                      {ALLOWED_HEADER_LAYOUTS.map((l) => (
                        <option key={l} value={l}>{l}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Footer Layout</label>
                    <select
                      disabled={!canEdit}
                      value={draft.footerLayout}
                      onChange={(e) => updateField('footerLayout', e.target.value as InvoiceFooterLayout)}
                      className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white capitalize"
                    >
                      {ALLOWED_FOOTER_LAYOUTS.map((l) => (
                        <option key={l} value={l}>{l}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Default Paper Orientation</label>
                  <select
                    disabled={!canEdit}
                    value={draft.defaultPaperOrientation}
                    onChange={(e) =>
                      updateField('defaultPaperOrientation', e.target.value as 'portrait' | 'landscape')
                    }
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="portrait">A4 Portrait (210 × 297 mm)</option>
                    <option value="landscape">A4 Landscape (297 × 210 mm)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Company Logo URL Override (blank = Company Master)
                  </label>
                  <input
                    type="text"
                    disabled={!canEdit}
                    value={draft.logoUrlOverride}
                    placeholder="https://... or /assets/..."
                    onChange={(e) => updateField('logoUrlOverride', e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Company Stamp Image URL (blank = vector circular seal)
                  </label>
                  <input
                    type="text"
                    disabled={!canEdit}
                    value={draft.stampImageUrl}
                    placeholder="https://... (PNG with transparent background)"
                    onChange={(e) => updateField('stampImageUrl', e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Authorised Signature Image URL (optional)
                  </label>
                  <input
                    type="text"
                    disabled={!canEdit}
                    value={draft.signatureImageUrl}
                    placeholder="https://... (PNG signature image)"
                    onChange={(e) => updateField('signatureImageUrl', e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                  />
                </div>

                <div className="pt-2 border-t border-slate-200 space-y-2.5">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Document Numbering Configuration
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Invoice Prefix Override (blank = Company Master)
                    </label>
                    <input
                      type="text"
                      disabled={!canEdit}
                      value={draft.invoicePrefixOverride}
                      placeholder={company?.invoicePrefix || 'NM/INV/'}
                      onChange={(e) => updateField('invoicePrefixOverride', e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs font-mono-tabular border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Number Format Pattern
                    </label>
                    <input
                      type="text"
                      disabled={!canEdit}
                      value={draft.docNumberFormat}
                      placeholder="{PREFIX}{SEQ}"
                      onChange={(e) => updateField('docNumberFormat', e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs font-mono-tabular border border-slate-300 rounded-lg"
                    />
                    <div className="text-[10.5px] text-slate-500 mt-1">
                      Tokens: <span className="font-mono-tabular">{'{PREFIX}'}</span>,{' '}
                      <span className="font-mono-tabular">{'{FY}'}</span>,{' '}
                      <span className="font-mono-tabular">{'{SEQ}'}</span> · Preview:{' '}
                      <strong className="font-mono-tabular text-[#812238]">{numberPreview}</strong>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'texts' && (
              <div className="space-y-3">
                {(
                  [
                    ['invoiceTitle', 'Tax Invoice Title Ribbon'],
                    ['copyLabel', 'Copy Label'],
                    ['brandSubtitle', 'Header Brand Subtitle'],
                    ['companyDetailsHeading', 'Company Details Header'],
                    ['companyNameOverride', 'Company Display Name (blank = master)'],
                    ['companyAddressOverride', 'Company Address (blank = master)'],
                    ['companyGstinOverride', 'GSTIN Override (blank = master)'],
                    ['companyStateOverride', 'State & Code Override (blank = master)'],
                    ['companyPhoneOverride', 'Phone Override (blank = master)'],
                    ['companyEmailOverride', 'Email Override (blank = master)'],
                    ['companyWebsiteOverride', 'Website Override (blank = master)'],
                    ['companyPanOverride', 'PAN Override (blank = master)'],
                    ['companyCin', 'CIN Number'],
                    ['companyTradeLicense', 'Trade License No.'],
                    ['companyTimings', 'Showroom Timings'],
                    ['companyTagline', 'Business Tagline'],
                    ['billedToHeading', 'Billed To Header'],
                    ['shippedToHeading', 'Shipped / Delivered To Header'],
                    ['placeOfSupplyLabel', 'Place of Supply Label'],
                    ['supplyTypeLabel', 'Supply Type Label'],
                    ['invoiceStatusLabel', 'Invoice Status Label'],
                    ['branchLabel', 'Branch Label'],
                    ['warehouseLabel', 'Dispatch Warehouse Label'],
                    ['serialsLabel', 'Vehicle Serials Label'],
                    ['amountInWordsHeading', 'Amount in Words Header'],
                    ['bankDetailsHeading', 'Bank Details Header'],
                    ['bankNameOverride', 'Bank Name Override (blank = master)'],
                    ['bankAccountOverride', 'A/C Number Override (blank = master)'],
                    ['bankIfscOverride', 'IFSC Override (blank = master)'],
                    ['bankBranchOverride', 'Bank Branch Override (blank = master)'],
                    ['termsHeading', 'Terms & Conditions Header'],
                    ['customerSignatureLabel', 'Customer Signature Label'],
                    ['signatoryText', 'Authorised Signatory Text'],
                    ['stampTopText', 'Stamp Top Text'],
                    ['stampCenterText', 'Stamp Center Text'],
                    ['stampBottomText', 'Stamp Bottom Text'],
                    ['footerNote', 'Footer Note'],
                  ] as Array<[keyof EditableInvoiceSettings, string]>
                ).map(([key, label]) => (
                  <div key={key}>
                    <label className="block text-[11px] font-medium text-slate-700 mb-0.5">
                      {label}
                    </label>
                    <input
                      type="text"
                      disabled={!canEdit}
                      value={String(draft[key] ?? '')}
                      placeholder={String(DEFAULT_INVOICE_SETTINGS[key] ?? '')}
                      onChange={(e) => updateField(key, e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg disabled:bg-slate-50"
                    />
                  </div>
                ))}

                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-0.5">
                    Default Terms & Conditions Text
                  </label>
                  <textarea
                    rows={3}
                    disabled={!canEdit}
                    value={draft.defaultTermsText}
                    onChange={(e) => updateField('defaultTermsText', e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg disabled:bg-slate-50"
                  />
                </div>
              </div>
            )}

            {activeTab === 'toggles' && (
              <div className="space-y-2.5">
                {TOGGLE_ITEMS.map((item) => {
                  const checked = Boolean(draft[item.key]);
                  return (
                    <label
                      key={item.key}
                      className="flex items-start justify-between gap-3 p-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-800">{item.label}</div>
                        <div className="text-[11px] text-slate-500">{item.desc}</div>
                      </div>
                      <input
                        type="checkbox"
                        disabled={!canEdit}
                        checked={checked}
                        onChange={(e) => updateField(item.key, e.target.checked)}
                        className="mt-1 h-4 w-4 rounded accent-[#812238] shrink-0"
                      />
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right Live A4 Preview Pane with Module Switcher */}
        <div className="bg-[#2D141D] rounded-xl p-4 overflow-auto border border-[#C8CDD4]/30">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#EAD2A2] mb-3 px-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 font-semibold">Preview Document:</span>
              {PREVIEW_SAMPLE_LABELS.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    setPreviewDocKey(item.key);
                    if (item.key !== 'tax_invoice') setEditMode(false);
                  }}
                  className={`px-2 py-0.5 rounded text-[10.5px] font-semibold transition-colors ${
                    previewDocKey === item.key
                      ? 'bg-white text-[#812238]'
                      : 'bg-white/10 text-white/85 hover:bg-white/20'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <span className="font-mono-tabular">
              {draft.fontFamily} · {Math.round(draft.fontSizeScale * 100)}%
            </span>
          </div>
          <div
            className="origin-top mx-auto"
            style={{
              width: isLandscapePreview ? '297mm' : '210mm',
              transform: isLandscapePreview ? 'scale(0.5)' : 'scale(0.66)',
              transformOrigin: 'top center',
              marginBottom: isLandscapePreview ? '-105mm' : '-100mm',
            }}
          >
            <PrintableDocumentView
              doc={activePreviewDoc}
              company={company}
              invoiceSettings={draft}
              layout="a4"
              showPageGuides={false}
              editMode={previewDocKey === 'tax_invoice' && editMode}
              onSettingChange={updateField}
              serialOverride={serialSample}
              onSerialOverrideChange={setSerialSample}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
