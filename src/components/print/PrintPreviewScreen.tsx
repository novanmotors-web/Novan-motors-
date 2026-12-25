import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Download,
  Edit3,
  Eye,
  FileText,
  Loader2,
  Maximize2,
  Printer,
  RotateCcw,
  Save,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { useInvoiceSettings } from '../../context/InvoiceSettingsContext.tsx';
import { extractFriendlyError } from '../../lib/firebase.ts';
import { hasPermission } from '../../lib/permissions.ts';
import type { EditableInvoiceSettings } from '../../lib/invoiceSettings.ts';
import {
  buildPdfFilename,
  COPY_OPTIONS,
  type PrintableDocument,
} from '../../types/printDocument.ts';
import { generateDocumentPdf } from '../../utils/pdfExport.ts';
import {
  buildPageStyleCss,
  clearStalePrintPortal,
  sanitizeDocumentTitle,
} from '../../utils/printService.ts';
import { PrintableDocumentView } from './PrintableDocumentView.tsx';

const PREVIEW_PAGE_STYLE_ID = 'novan-preview-page-style';

interface PrintPreviewScreenProps {
  doc: PrintableDocument;
  onBack: () => void;
  onNotify?: (type: 'success' | 'error', text: string) => void;
}

export const PrintPreviewScreen: React.FC<PrintPreviewScreenProps> = ({
  doc,
  onBack,
  onNotify,
}) => {
  const { company, profile } = useAuth();
  const { getEffective, saveSettings, resetSettings } = useInvoiceSettings();
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  const isTaxInv = doc.docType === 'sales_invoice' || doc.docType === 'proforma_invoice';
  const canEditTemplate =
    Boolean(profile?.isAdmin) ||
    hasPermission(profile, 'company', 'edit') ||
    hasPermission(profile, 'settings', 'edit') ||
    hasPermission(profile, 'invoices', 'edit');

  const [zoom, setZoom] = useState<number>(100);
  const [layout, setLayout] = useState<'a4' | 'compact' | 'thermal'>(doc.defaultLayout ?? 'a4');
  const [copyLabel, setCopyLabel] = useState<string>(doc.copyLabel ?? COPY_OPTIONS[0]);
  const [showPageGuides, setShowPageGuides] = useState<boolean>(true);
  const [exactPreviewMode, setExactPreviewMode] = useState<boolean>(false);
  const [downloadingPdf, setDownloadingPdf] = useState<boolean>(false);
  const [printing, setPrinting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);
  const [estimatedPages, setEstimatedPages] = useState<number>(1);
  const [editMode, setEditMode] = useState<boolean>(false);
  const [savingTemplate, setSavingTemplate] = useState<boolean>(false);
  const [resettingTemplate, setResettingTemplate] = useState<boolean>(false);
  const [draftSettings, setDraftSettings] = useState<EditableInvoiceSettings>(() => getEffective());
  const [serialOverride, setSerialOverride] = useState<string>(
    doc.invoiceDetails?.vehicleSerials ?? '',
  );

  // Sync draftSettings from Firestore context when not actively editing
  useEffect(() => {
    if (!editMode) {
      setDraftSettings(getEffective());
    }
  }, [getEffective, editMode]);

  useEffect(() => {
    setSerialOverride(doc.invoiceDetails?.vehicleSerials ?? '');
  }, [doc]);

  const handleSettingChange = <K extends keyof EditableInvoiceSettings>(
    key: K,
    value: EditableInvoiceSettings[K],
  ) => {
    setDraftSettings((prev) => ({ ...prev, [key]: value }));
  };

  const handleSaveTemplate = async () => {
    if (!canEditTemplate) {
      const msg = 'Only admins or users with Invoice/Settings edit permission can save template changes.';
      setErrorMsg(msg);
      onNotify?.('error', msg);
      return;
    }
    setSavingTemplate(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const saved = await saveSettings(draftSettings);
      setNoticeMsg(`Saved invoice template (${saved.scopeLabel}). Applies to all future prints & PDFs.`);
      onNotify?.('success', 'Invoice template changes saved to Firestore.');
      setEditMode(false);
    } catch (err) {
      const msg = extractFriendlyError(err);
      setErrorMsg(msg);
      onNotify?.('error', msg);
    } finally {
      setSavingTemplate(false);
    }
  };

  const handleResetTemplate = async () => {
    if (!canEditTemplate) return;
    setResettingTemplate(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      await resetSettings(draftSettings.branchId || '', draftSettings.scopeLabel);
      setDraftSettings(getEffective(draftSettings.branchId || undefined));
      setNoticeMsg('Invoice template reset to default NOVAN MOTORS maroon styling.');
      onNotify?.('success', 'Invoice template reset to default.');
    } catch (err) {
      const msg = extractFriendlyError(err);
      setErrorMsg(msg);
      onNotify?.('error', msg);
    } finally {
      setResettingTemplate(false);
    }
  };

  const isLandscape = doc.orientation === 'landscape' && layout !== 'thermal';
  const safeTitle = useMemo(
    () => sanitizeDocumentTitle(`${doc.docTitle} - ${doc.docNumber}`),
    [doc.docTitle, doc.docNumber],
  );
  const pdfFilename = useMemo(() => buildPdfFilename(doc), [doc]);

  // Estimate A4 page count from rendered sheet height
  useEffect(() => {
    const el = sheetRef.current;
    if (!el) return;
    const measure = () => {
      if (layout === 'thermal') {
        setEstimatedPages(1);
        return;
      }
      // 1mm = 3.779527559px at 96dpi
      const a4HeightPx = (isLandscape ? 210 : 297) * 3.779527559;
      const pages = Math.max(1, Math.ceil((el.scrollHeight - 4) / a4HeightPx));
      setEstimatedPages(pages);
    };
    measure();
    const timer = window.setTimeout(measure, 250);
    return () => window.clearTimeout(timer);
  }, [doc, layout, copyLabel, isLandscape]);

  // Auto-fit zoom on small screens / mobile Chrome so the A4 sheet fits cleanly
  useEffect(() => {
    const fitToViewport = () => {
      if (layout === 'thermal') {
        setZoom(100);
        return;
      }
      const containerW = scrollContainerRef.current?.clientWidth ?? window.innerWidth;
      const targetSheetPx = (isLandscape ? 297 : 210) * 3.779527559;
      const available = Math.max(280, containerW - 36);
      if (available < targetSheetPx) {
        setZoom(Math.max(40, Math.floor((available / targetSheetPx) * 100)));
      } else {
        setZoom(100);
      }
    };
    fitToViewport();
    window.addEventListener('resize', fitToViewport);
    return () => window.removeEventListener('resize', fitToViewport);
  }, [isLandscape, layout]);

  // Toggle body class & clear any stale portal so Print button AND Ctrl+P print ONLY this sheet
  useEffect(() => {
    clearStalePrintPortal();
    document.body.classList.add('novan-preview-open');
    return () => {
      document.body.classList.remove('novan-preview-open');
    };
  }, []);

  // ESC returns to ERP
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onBack();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onBack]);

  const dynamicPageStyle = useMemo(
    () =>
      buildPageStyleCss({
        orientation: isLandscape ? 'landscape' : 'portrait',
        paperSize: layout === 'thermal' ? 'thermal80' : 'A4',
        margin: layout === 'thermal' ? '2mm' : isLandscape ? '10mm' : '12mm',
      }),
    [isLandscape, layout],
  );

  // Inject active @page size/orientation/margin stylesheet so BOTH Print and Ctrl+P match
  useEffect(() => {
    let styleEl = document.getElementById(PREVIEW_PAGE_STYLE_ID) as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = PREVIEW_PAGE_STYLE_ID;
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = dynamicPageStyle;
    return () => {
      document.getElementById(PREVIEW_PAGE_STYLE_ID)?.remove();
    };
  }, [dynamicPageStyle]);

  const handlePrint = () => {
    const sheetEl = sheetRef.current;
    if (!sheetEl) {
      const msg = 'Printable document is not ready yet. Please wait a moment and try again.';
      setErrorMsg(msg);
      onNotify?.('error', msg);
      return;
    }

    if (typeof window === 'undefined' || typeof window.print !== 'function') {
      const msg =
        'Browser print dialog is unavailable in this view. Click "Download PDF" to save and print your document.';
      setErrorMsg(msg);
      onNotify?.('error', msg);
      return;
    }

    setErrorMsg(null);
    setPrinting(true);

    // Ensure no stale portal from an earlier PrintButton action can hide #novan-preview-screen
    clearStalePrintPortal();
    document.body.classList.add('novan-preview-open');

    // Guarantee dynamic @page rule is in place synchronously before print dialog opens
    let styleEl = document.getElementById(PREVIEW_PAGE_STYLE_ID) as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = PREVIEW_PAGE_STYLE_ID;
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = dynamicPageStyle;

    const originalTitle = document.title;
    document.title = safeTitle;

    let restored = false;
    let titleTimer = 0;
    let spinnerTimer = 0;
    const restore = () => {
      if (restored) return;
      restored = true;
      window.clearTimeout(titleTimer);
      window.clearTimeout(spinnerTimer);
      window.removeEventListener('afterprint', restore);
      document.title = originalTitle;
      setPrinting(false);
    };
    window.addEventListener('afterprint', restore, { once: true });

    // Force synchronous layout so the preview sheet is painted at current state
    void sheetEl.offsetHeight;

    try {
      // Call window.print() synchronously inside the user gesture (no hidden iframe, no async delay)
      window.print();
      spinnerTimer = window.setTimeout(() => setPrinting(false), 1000);
      titleTimer = window.setTimeout(restore, 10_000);
    } catch (err) {
      restore();
      const detail = err instanceof Error ? err.message : String(err);
      const msg = `Unable to open print dialog for "${safeTitle}": ${detail}. You can click "Download PDF" instead.`;
      setErrorMsg(msg);
      onNotify?.('error', msg);
    }
  };

  const handleDownloadPdf = async () => {
    if (downloadingPdf) return;
    setErrorMsg(null);
    setDownloadingPdf(true);
    const res = await generateDocumentPdf(doc, company, {
      copyLabel: doc.allowCopySelector ? copyLabel : doc.copyLabel,
      layout: layout === 'compact' ? 'compact' : 'a4',
      invoiceSettings: isTaxInv ? draftSettings : getEffective(),
    });
    setDownloadingPdf(false);
    if (res.ok) {
      onNotify?.('success', `Downloaded ${res.filename} (${res.pageCount} page${res.pageCount > 1 ? 's' : ''}).`);
    } else {
      const msg = res.error || 'PDF download failed.';
      setErrorMsg(msg);
      onNotify?.('error', msg);
    }
  };

  const handleFitWidth = () => {
    const containerW = scrollContainerRef.current?.clientWidth ?? window.innerWidth;
    const targetSheetPx = (isLandscape ? 297 : 210) * 3.779527559;
    const next = Math.max(45, Math.min(130, Math.floor(((containerW - 48) / targetSheetPx) * 100)));
    setZoom(next);
  };

  const pageHeightMm = isLandscape ? 210 : 297;

  return (
    <div
      id="novan-preview-screen"
      className="min-h-screen flex flex-col bg-[#2D141D] text-white"
    >
      {/* ---------------- STICKY ACTION TOOLBAR (HIDDEN IN PRINT) ---------------- */}
      <header className="no-print sticky top-0 z-40 bg-gradient-to-r from-[#3B0818] via-[#5B1026] to-[#3B0818] border-b border-[#D4AF75]/35 shadow-[0_10px_28px_-10px_rgba(10,1,5,0.65)] px-3 sm:px-5 py-2.5">
        <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-2.5">
          {/* Left: Back to ERP + Doc Identity */}
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-white/10 hover:bg-white/20 text-[#F7EAD0] border border-[#D4AF75]/40 transition-colors shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Back to ERP
            </button>

            <div className="min-w-0 hidden sm:block">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-[#D4AF75] shrink-0" />
                <span className="text-sm font-bold text-white truncate">
                  {doc.docTitle} · {doc.docNumber}
                </span>
              </div>
              <div className="text-[10.5px] text-[#E6CECE] font-mono-tabular">
                FY {doc.financialYear} · {layout === 'thermal' ? 'Thermal 80mm' : isLandscape ? 'A4 Landscape' : 'A4 Portrait'} · {estimatedPages} {estimatedPages === 1 ? 'Page' : 'Pages'} · {pdfFilename}
              </div>
            </div>
          </div>

          {/* Middle: Layout / Copy / Zoom */}
          <div className="flex flex-wrap items-center gap-2">
            {doc.allowLayoutSelector && (
              <div className="inline-flex rounded-lg overflow-hidden border border-[#D4AF75]/35 bg-[#23040E]/60">
                {(['a4', 'compact', 'thermal'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setLayout(m)}
                    className={`px-2 py-1 text-[11px] font-semibold transition-colors ${
                      layout === m
                        ? 'bg-[#D4AF75] text-[#2B0612]'
                        : 'text-[#F0DFE3] hover:bg-white/10'
                    }`}
                  >
                    {m === 'a4' ? 'A4' : m === 'compact' ? 'Compact' : '80mm'}
                  </button>
                ))}
              </div>
            )}

            {doc.allowCopySelector && layout !== 'thermal' && (
              <select
                value={copyLabel}
                onChange={(e) => setCopyLabel(e.target.value)}
                aria-label="Select invoice copy type"
                className="px-2 py-1 text-[11px] font-semibold rounded-lg bg-[#23040E]/70 text-[#F7EAD0] border border-[#D4AF75]/35 focus:outline-none focus:border-[#D4AF75]"
              >
                {COPY_OPTIONS.map((opt) => (
                  <option key={opt} value={opt} className="bg-[#3B0818] text-white">
                    {opt}
                  </option>
                ))}
              </select>
            )}

            <div className="inline-flex items-center gap-0.5 rounded-lg bg-[#23040E]/70 border border-[#D4AF75]/35 px-1 py-0.5">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(40, z - 10))}
                title="Zoom Out"
                aria-label="Zoom Out"
                className="p-1 text-[#EAD2A2] hover:text-white hover:bg-white/10 rounded"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="text-[11px] font-mono-tabular font-semibold text-white w-10 text-center">
                {zoom}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(150, z + 10))}
                title="Zoom In"
                aria-label="Zoom In"
                className="p-1 text-[#EAD2A2] hover:text-white hover:bg-white/10 rounded"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleFitWidth}
                title="Fit to screen width"
                aria-label="Fit to screen width"
                className="p-1 text-[#EAD2A2] hover:text-white hover:bg-white/10 rounded"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Right: Requested Core Actions */}
          <div className="flex flex-wrap items-center gap-2">
            {isTaxInv && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setEditMode((v) => !v);
                    setNoticeMsg(null);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
                    editMode
                      ? 'bg-emerald-600 text-white border-emerald-300'
                      : 'bg-white/10 text-[#F7EAD0] border-[#D4AF75]/45 hover:bg-white/20'
                  }`}
                  title="Click any text, label, bank detail, or term directly on the invoice to edit it"
                >
                  <Edit3 className="w-3.5 h-3.5" /> {editMode ? 'Editing ON' : 'Edit Mode'}
                </button>
                {editMode && canEditTemplate && (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleResetTemplate()}
                      disabled={resettingTemplate}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-white/10 text-white border border-white/30 hover:bg-white/20 disabled:opacity-50"
                      title="Reset invoice template to NOVAN MOTORS defaults"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      {resettingTemplate ? 'Resetting...' : 'Reset Default'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleSaveTemplate()}
                      disabled={savingTemplate}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white border border-emerald-200 disabled:opacity-50"
                    >
                      {savingTemplate ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Save className="w-3.5 h-3.5" />
                      )}
                      {savingTemplate ? 'Saving...' : 'Save Changes'}
                    </button>
                  </>
                )}
              </>
            )}

            <button
              type="button"
              onClick={() => {
                setExactPreviewMode((v) => {
                  const next = !v;
                  setShowPageGuides(!next);
                  return next;
                });
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
                exactPreviewMode
                  ? 'bg-[#D4AF75] text-[#2B0612] border-[#EAD2A2]'
                  : 'bg-white/10 text-white border-[#D4AF75]/35 hover:bg-white/20'
              }`}
              title="Toggle exact paper preview without margin guides"
            >
              <Eye className="w-3.5 h-3.5" /> Print Preview
            </button>

            <button
              type="button"
              onClick={() => void handleDownloadPdf()}
              disabled={downloadingPdf}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-white text-[#5B1026] hover:bg-[#FAF3E8] border border-[#D4AF75]/60 transition-colors disabled:opacity-60"
            >
              {downloadingPdf ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              {downloadingPdf ? 'Generating...' : 'Download PDF'}
            </button>

            <button
              type="button"
              onClick={handlePrint}
              disabled={printing}
              className="novan-btn-gold inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-bold rounded-lg disabled:opacity-60"
            >
              {printing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Printer className="w-3.5 h-3.5" />
              )}
              {printing ? 'Printing...' : 'Print'}
            </button>
          </div>
        </div>

        {editMode && isTaxInv && (
          <div className="max-w-[1440px] mx-auto mt-2 px-3 py-1.5 rounded-lg bg-emerald-900/75 border border-emerald-400/50 text-[11.5px] text-emerald-50">
            Inline Edit Mode is active — click any label, title, company detail, bank field, terms, stamp, or footer note directly on the invoice to edit.
            {canEditTemplate
              ? ' Click "Save Changes" to persist globally to Firestore.'
              : ' You have preview-only access; changes will apply to this print session.'}
          </div>
        )}

        {noticeMsg && (
          <div
            role="status"
            className="max-w-[1440px] mx-auto mt-2 px-3 py-1.5 rounded-lg bg-emerald-900/80 border border-emerald-400/60 text-xs text-emerald-50"
          >
            {noticeMsg}
          </div>
        )}

        {errorMsg && (
          <div
            role="alert"
            className="max-w-[1440px] mx-auto mt-2 px-3 py-1.5 rounded-lg bg-red-900/80 border border-red-400/60 text-xs text-red-50"
          >
            {errorMsg}
          </div>
        )}
      </header>

      {/* ---------------- PAPER PREVIEW CANVAS ---------------- */}
      <div
        ref={scrollContainerRef}
        className={`flex-1 overflow-auto p-4 sm:p-8 flex flex-col items-center ${
          exactPreviewMode ? 'bg-[#ECE9EA]' : 'bg-[#2D141D]'
        } transition-colors novan-preview-canvas`}
      >
        {/* Page Indicator Header (Screen only) */}
        <div className="no-print mb-3 flex items-center gap-3 text-[11px] font-medium">
          <span
            className={
              exactPreviewMode
                ? 'text-[#5B1026] bg-white px-2.5 py-0.5 rounded-full border border-[#D4AF75]/60'
                : 'text-[#EAD2A2] bg-[#23040E]/70 px-2.5 py-0.5 rounded-full border border-[#D4AF75]/35'
            }
          >
            {layout === 'thermal'
              ? 'Thermal 80mm Receipt'
              : `${isLandscape ? 'A4 Landscape (297 × 210 mm)' : 'A4 Portrait (210 × 297 mm)'} · Margins: ${isLandscape ? '10' : '12'} mm`}
          </span>
          <span
            className={
              exactPreviewMode
                ? 'text-[#5B1026] font-mono-tabular'
                : 'text-[#F0DFE3] font-mono-tabular'
            }
          >
            Estimated {estimatedPages} {estimatedPages === 1 ? 'page' : 'pages'}
          </span>
        </div>

        {/* Zoomed Sheet Container */}
        <div
          className="novan-preview-zoom-wrap relative origin-top transition-transform duration-150"
          style={{
            transform: `scale(${zoom / 100})`,
            transformOrigin: 'top center',
            marginBottom: `${Math.max(0, (zoom - 100) * 3)}px`,
          }}
        >
          <div id="novan-preview-print-root" className="relative">
            <PrintableDocumentView
              ref={sheetRef}
              doc={doc}
              company={company}
              layout={layout}
              copyLabel={doc.allowCopySelector ? copyLabel : doc.copyLabel}
              showPageGuides={showPageGuides}
              invoiceSettings={isTaxInv ? draftSettings : getEffective()}
              editMode={isTaxInv && editMode}
              onSettingChange={handleSettingChange}
              serialOverride={serialOverride}
              onSerialOverrideChange={setSerialOverride}
              pageNumber={1}
              totalPages={estimatedPages}
            />

            {/* Visual dashed A4 page break boundary guides (screen only, never printed) */}
            {showPageGuides && layout !== 'thermal' && estimatedPages > 1 && (
              <>
                {Array.from({ length: estimatedPages - 1 }).map((_, idx) => (
                  <div
                    key={idx}
                    aria-hidden="true"
                    className="no-print pointer-events-none absolute left-0 right-0 flex items-center justify-center"
                    style={{ top: `${(idx + 1) * pageHeightMm}mm` }}
                  >
                    <div className="w-full border-t-2 border-dashed border-[#D4AF75]" />
                    <span className="absolute bg-[#5B1026] text-[#EAD2A2] text-[10px] font-bold px-2.5 py-0.5 rounded-full border border-[#D4AF75] shadow">
                      End of Page {idx + 1} · Page {idx + 2} begins below
                    </span>
                  </div>
                ))}
              </>
            )}
          </div>
        </div>

        {/* Page numbering caption below sheet (screen only) */}
        <div
          className={`no-print mt-4 text-[11px] font-mono-tabular ${
            exactPreviewMode ? 'text-[#5B1026]' : 'text-[#EAD2A2]/80'
          }`}
        >
          Page 1–{estimatedPages} of {estimatedPages} · Ready to Print or Download PDF
        </div>
      </div>
    </div>
  );
};
