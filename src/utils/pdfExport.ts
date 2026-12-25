import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { Company } from '../types/erp.ts';
import { OFFICIAL_LOGO_PATH } from '../types/erp.ts';
import {
  buildPdfFilename,
  replaceRupeeForPdf,
  type PrintableDocument,
} from '../types/printDocument.ts';
import { hexToRgbTuple } from '../lib/integrationRules.ts';
import {
  resolveCompanyDocumentIdentity,
  resolveInvoiceSettings,
  type EditableInvoiceSettings,
} from '../lib/invoiceSettings.ts';

const MAROON: [number, number, number] = [129, 34, 56]; // #812238 Deep Maroon
const SILVER: [number, number, number] = [156, 163, 175]; // #9CA3AF Silver / Metallic Grey
const INK: [number, number, number] = [23, 23, 23]; // #171717
const MUTED: [number, number, number] = [75, 85, 99]; // #4B5563
const SOFT_BG: [number, number, number] = [244, 246, 249]; // #F4F6F9
const BORDER: [number, number, number] = [200, 205, 212]; // #C8CDD4
const WHITE: [number, number, number] = [255, 255, 255];

const logoDataUrlCache = new Map<string, { dataUrl: string; format: 'PNG' | 'JPEG' } | null>();

async function loadImageAsDataUrl(
  url: string,
  timeoutMs = 2500,
): Promise<{ dataUrl: string; format: 'PNG' | 'JPEG' } | null> {
  const key = url.trim();
  if (typeof window === 'undefined' || !key) return null;
  if (logoDataUrlCache.has(key)) return logoDataUrlCache.get(key) ?? null;

  return new Promise((resolve) => {
    let done = false;
    const finish = (val: { dataUrl: string; format: 'PNG' | 'JPEG' } | null) => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      logoDataUrlCache.set(key, val);
      resolve(val);
    };

    const timer = window.setTimeout(() => finish(null), timeoutMs);

    try {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.referrerPolicy = 'no-referrer';
      img.onload = () => {
        try {
          if (!img.naturalWidth || !img.naturalHeight) {
            finish(null);
            return;
          }
          const canvas = document.createElement('canvas');
          const maxDim = 256;
          const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
          canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
          canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            finish(null);
            return;
          }
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const dataUrl = canvas.toDataURL('image/png');
          finish({ dataUrl, format: 'PNG' });
        } catch {
          finish(null);
        }
      };
      img.onerror = () => finish(null);
      img.src = url;
    } catch {
      finish(null);
    }
  });
}

function drawMonogramFallback(pdf: jsPDF, x: number, y: number, size: number, accent: [number, number, number] = MAROON) {
  pdf.setFillColor(...accent);
  pdf.roundedRect(x, y, size, size, 2.5, 2.5, 'F');
  pdf.setDrawColor(...SILVER);
  pdf.setLineWidth(0.5);
  pdf.roundedRect(x + 0.8, y + 0.8, size - 1.6, size - 1.6, 2, 2, 'S');
  pdf.setTextColor(...WHITE);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(size * 0.62);
  pdf.text('NM', x + size / 2, y + size / 2 + size * 0.14, { align: 'center' });
}

function drawPartyBox(
  pdf: jsPDF,
  x: number,
  y: number,
  w: number,
  title: string,
  name: string,
  subtitle: string | undefined,
  lines: string[],
  alignRight = false,
  theme?: {
    primary: [number, number, number];
    fill: [number, number, number];
    border: [number, number, number];
  },
): number {
  const pCol = theme?.primary ?? MAROON;
  const fCol = theme?.fill ?? SOFT_BG;
  const bCol = theme?.border ?? BORDER;

  pdf.setFont('helvetica', 'normal');
  const wrappedLines: string[] = [];
  for (const raw of lines) {
    const clean = replaceRupeeForPdf(raw.trim());
    if (!clean) continue;
    const split = pdf.splitTextToSize(clean, w - 7) as string[];
    wrappedLines.push(...split);
  }
  const subtitleLines = subtitle ? (pdf.splitTextToSize(replaceRupeeForPdf(subtitle), w - 7) as string[]) : [];
  const nameLines = pdf.splitTextToSize(replaceRupeeForPdf(name || '-'), w - 7) as string[];

  const height =
    7 +
    nameLines.length * 4 +
    subtitleLines.length * 3.5 +
    wrappedLines.length * 3.6 +
    3.5;

  pdf.setFillColor(...fCol);
  pdf.setDrawColor(...bCol);
  pdf.setLineWidth(0.25);
  pdf.roundedRect(x, y, w, Math.max(height, 20), 1.8, 1.8, 'FD');

  const textX = alignRight ? x + w - 3.5 : x + 3.5;
  const align: 'left' | 'right' = alignRight ? 'right' : 'left';
  let cursor = y + 4.8;

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(7.2);
  pdf.setTextColor(...pCol);
  pdf.text(replaceRupeeForPdf(title).toUpperCase(), textX, cursor, { align });
  cursor += 4.3;

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(9.2);
  pdf.setTextColor(...INK);
  for (const nl of nameLines) {
    pdf.text(nl, textX, cursor, { align });
    cursor += 4;
  }

  if (subtitleLines.length > 0) {
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7.6);
    pdf.setTextColor(...MUTED);
    for (const sl of subtitleLines) {
      pdf.text(sl, textX, cursor, { align });
      cursor += 3.5;
    }
  }

  if (wrappedLines.length > 0) {
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7.6);
    pdf.setTextColor(45, 34, 38);
    for (const wl of wrappedLines) {
      pdf.text(wl, textX, cursor, { align });
      cursor += 3.6;
    }
  }

  return Math.max(height, 20);
}

/**
 * Generates a crisp, multi-page, selectable-text A4 vector PDF directly from a
 * PrintableDocument (no screenshot blur or cut-off content) and triggers download.
 */
export async function generateDocumentPdf(
  doc: PrintableDocument,
  company: Company | null | undefined,
  options?: {
    copyLabel?: string;
    layout?: 'a4' | 'compact';
    skipSave?: boolean;
    invoiceSettings?: EditableInvoiceSettings | null;
  },
): Promise<{
  ok: boolean;
  filename: string;
  pageCount: number;
  byteLength?: number;
  pdfHeader?: string;
  error?: string;
}> {
  const filename = buildPdfFilename(doc);

  try {
    const orientation = doc.orientation === 'landscape' ? 'landscape' : 'portrait';
    const pdf = new jsPDF({
      orientation,
      unit: 'mm',
      format: 'a4',
      compress: true,
    });

    const pageWidth = pdf.internal.pageSize.getWidth();
    const pageHeight = pdf.internal.pageSize.getHeight();
    const margin = 12;
    const contentWidth = pageWidth - margin * 2;
    const footerReserve = 12;

    const invSet = options?.invoiceSettings ?? resolveInvoiceSettings(null, company);
    const identity = resolveCompanyDocumentIdentity(company, invSet, doc.extraTerms);
    const companyName = replaceRupeeForPdf(identity.baseCompanyName);
    const companyAddr = identity.address;

    // Attempt logo, stamp, and signature image loads (graceful fallback if missing)
    let logoImg: { dataUrl: string; format: 'PNG' | 'JPEG' } | null = null;
    if (identity.logoUrl) {
      logoImg = await loadImageAsDataUrl(identity.logoUrl);
    }
    if (!logoImg) {
      logoImg = await loadImageAsDataUrl(OFFICIAL_LOGO_PATH);
    }
    const stampImg = identity.stampImageUrl ? await loadImageAsDataUrl(identity.stampImageUrl) : null;
    const signatureImg = identity.signatureImageUrl ? await loadImageAsDataUrl(identity.signatureImageUrl) : null;

    const isTaxInv = doc.docType === 'sales_invoice' || doc.docType === 'proforma_invoice';
    const brandAccent: [number, number, number] = invSet.primaryColor
      ? hexToRgbTuple(invSet.primaryColor)
      : MAROON;
    const silverAccent: [number, number, number] = invSet.accentColor
      ? hexToRgbTuple(invSet.accentColor)
      : SILVER;
    const cardFill: [number, number, number] = invSet.secondaryColor
      ? hexToRgbTuple(invSet.secondaryColor)
      : SOFT_BG;
    const cardBorder: [number, number, number] = invSet.borderColor
      ? hexToRgbTuple(invSet.borderColor)
      : BORDER;
    const inkColor: [number, number, number] = invSet.textColor
      ? hexToRgbTuple(invSet.textColor)
      : INK;
    const effTitle = isTaxInv && invSet.invoiceTitle ? invSet.invoiceTitle : doc.docTitle;
    const effFooterNote = invSet.footerNote || 'Computer-generated document';
    const footerLayout = invSet.footerLayout || 'standard';

    const drawPageChrome = (isFirstPage: boolean) => {
      // Top corporate brand bar (Deep Maroon + Silver/Metallic Grey)
      pdf.setFillColor(...brandAccent);
      pdf.rect(0, 0, pageWidth, 2.6, 'F');
      pdf.setFillColor(...silverAccent);
      pdf.rect(0, 2.6, pageWidth, 0.7, 'F');

      if (!isFirstPage) {
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(8);
        pdf.setTextColor(...brandAccent);
        pdf.text(companyName, margin, 9);
        pdf.setFont('helvetica', 'normal');
        pdf.setTextColor(...MUTED);
        pdf.text(
          `${replaceRupeeForPdf(effTitle)} | ${replaceRupeeForPdf(doc.docNumber)} (Cont.)`,
          pageWidth - margin,
          9,
          { align: 'right' },
        );
        pdf.setDrawColor(...brandAccent);
        pdf.setLineWidth(0.45);
        pdf.line(margin, 11, pageWidth - margin, 11);
        pdf.setDrawColor(...silverAccent);
        pdf.setLineWidth(0.2);
        pdf.line(margin, 11.7, pageWidth - margin, 11.7);
      }
    };

    drawPageChrome(true);
    let y = margin;

    // ------------------------------------------------------------------
    // Company Logo + Header & Document Title Block
    // ------------------------------------------------------------------
    const logoSize = 18;
    if (logoImg) {
      try {
        pdf.addImage(logoImg.dataUrl, logoImg.format, margin, y, logoSize, logoSize, undefined, 'FAST');
      } catch {
        drawMonogramFallback(pdf, margin, y, logoSize, brandAccent);
      }
    } else {
      drawMonogramFallback(pdf, margin, y, logoSize, brandAccent);
    }

    const showCompBox = isTaxInv ? invSet.showCompanyDetailsBox : invSet.showCompanyDetailsAllDocs;
    const companyTextX = margin + logoSize + 4;
    const companyTextMaxW = contentWidth * 0.56 - logoSize - 4;
    let cy = showCompBox ? y + 7.2 : y + 4.5;

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(showCompBox ? 16 : 13.5);
    pdf.setTextColor(...brandAccent);
    const cNameLines = pdf.splitTextToSize(companyName.toUpperCase(), companyTextMaxW) as string[];
    pdf.text(cNameLines, companyTextX, cy);
    cy += cNameLines.length * (showCompBox ? 5.2 : 4.8);

    if (showCompBox) {
      if (invSet.brandSubtitle) {
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(7.8);
        pdf.setTextColor(...brandAccent);
        const subLines = pdf.splitTextToSize(replaceRupeeForPdf(invSet.brandSubtitle).toUpperCase(), companyTextMaxW) as string[];
        pdf.text(subLines, companyTextX, cy);
        cy += subLines.length * 3.5;
      }
      if (doc.docSubtitle) {
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(7.4);
        pdf.setTextColor(...MUTED);
        const docSubLines = pdf.splitTextToSize(replaceRupeeForPdf(doc.docSubtitle), companyTextMaxW) as string[];
        pdf.text(docSubLines, companyTextX, cy);
        cy += docSubLines.length * 3.2;
      }
    } else {
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(7.8);
      pdf.setTextColor(...MUTED);
      if (companyAddr) {
        const addrLines = pdf.splitTextToSize(replaceRupeeForPdf(companyAddr), companyTextMaxW) as string[];
        pdf.text(addrLines, companyTextX, cy);
        cy += addrLines.length * 3.5;
      }

      const taxIds = [
        company?.gstin ? `GSTIN: ${company.gstin}` : '',
        company?.pan ? `PAN: ${company.pan}` : '',
      ]
        .filter(Boolean)
        .join('  |  ');
      if (taxIds) {
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(7.6);
        pdf.setTextColor(...INK);
        pdf.text(replaceRupeeForPdf(taxIds), companyTextX, cy);
        cy += 3.6;
      }

      const contactLine = [
        company?.phone ? `Ph: ${company.phone}` : '',
        company?.email || '',
        company?.website || '',
      ]
        .filter(Boolean)
        .join('  |  ');
      if (contactLine) {
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(7.3);
        pdf.setTextColor(...MUTED);
        const cLines = pdf.splitTextToSize(replaceRupeeForPdf(contactLine), companyTextMaxW) as string[];
        pdf.text(cLines, companyTextX, cy);
        cy += cLines.length * 3.3;
      }
    }

    // Right Document Title & Meta Card
    const rightBoxW = contentWidth * 0.42;
    const rightBoxX = pageWidth - margin - rightBoxW;
    const copyLabel = options?.copyLabel ?? doc.copyLabel;

    let ry = y;
    pdf.setFillColor(...brandAccent);
    pdf.roundedRect(rightBoxX, ry, rightBoxW, 8.2, 1.2, 1.2, 'F');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10);
    pdf.setTextColor(...WHITE);
    pdf.text(replaceRupeeForPdf(effTitle).toUpperCase(), rightBoxX + rightBoxW / 2, ry + 5.5, {
      align: 'center',
    });
    ry += 9.5;

    if (copyLabel) {
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(6.6);
      pdf.setTextColor(...brandAccent);
      pdf.text(replaceRupeeForPdf(copyLabel), rightBoxX + rightBoxW, ry + 2.2, { align: 'right' });
      ry += 3.8;
    }

    const headerMeta: Array<[string, string]> = [
      ['Doc No.', doc.docNumber || '-'],
      ...(invSet.showDateAndFy
        ? ([
            ['Date', doc.docDate || '-'],
            ['FY', doc.financialYear || '-'],
          ] as Array<[string, string]>)
        : []),
      ...(invSet.showDocStatusBadge && doc.status ? [['Status', doc.status] as [string, string]] : []),
    ];

    pdf.setFontSize(7.8);
    for (const [k, v] of headerMeta) {
      pdf.setFont('helvetica', 'normal');
      pdf.setTextColor(...MUTED);
      pdf.text(`${k}:`, rightBoxX + 2, ry + 2.8);
      pdf.setFont('helvetica', 'bold');
      pdf.setTextColor(...inkColor);
      pdf.text(replaceRupeeForPdf(v), rightBoxX + rightBoxW, ry + 2.8, { align: 'right' });
      ry += 3.9;
    }

    y = Math.max(cy, ry, y + logoSize) + 2.5;
    pdf.setDrawColor(...brandAccent);
    pdf.setLineWidth(0.6);
    pdf.line(margin, y, pageWidth - margin, y);
    pdf.setDrawColor(...silverAccent);
    pdf.setLineWidth(0.25);
    pdf.line(margin, y + 0.9, pageWidth - margin, y + 0.9);
    y += 4;

    // Full-width Company Details Box (shared across ALL documents per admin toggle)
    if (showCompBox) {
      const cDisplayName = identity.displayCompanyName;
      const cDisplayAddr = companyAddr;
      const cDisplayState = identity.stateLabel;
      const cLines: string[] = [];
      if (cDisplayAddr) cLines.push(cDisplayAddr);
      const lineGstin = [
        (invSet?.companyGstinOverride || company?.gstin) ? `GSTIN: ${invSet?.companyGstinOverride || company?.gstin}` : '',
        cDisplayState ? `State: ${cDisplayState}` : '',
      ].filter(Boolean).join(' | ');
      if (lineGstin) cLines.push(lineGstin);
      const lineContact = [
        (invSet?.companyPhoneOverride || company?.phone) ? `Phone: ${invSet?.companyPhoneOverride || company?.phone}` : '',
        (invSet?.companyEmailOverride || company?.email) ? `Email: ${invSet?.companyEmailOverride || company?.email}` : '',
      ].filter(Boolean).join(' | ');
      if (lineContact) cLines.push(lineContact);
      const lineMeta = [
        (invSet?.companyWebsiteOverride || company?.website) ? `Website: ${invSet?.companyWebsiteOverride || company?.website}` : '',
        (invSet?.companyPanOverride || company?.pan) ? `PAN: ${invSet?.companyPanOverride || company?.pan}` : '',
        invSet?.companyCin ? `CIN: ${invSet.companyCin}` : '',
      ].filter(Boolean).join(' | ');
      if (lineMeta) cLines.push(lineMeta);
      const lineLic = [
        invSet?.companyTradeLicense ? `Trade License No.: ${invSet.companyTradeLicense}` : '',
        invSet?.companyTimings ? `Timings: ${invSet.companyTimings}` : '',
      ].filter(Boolean).join(' | ');
      if (lineLic) cLines.push(lineLic);
      if (invSet?.companyTagline) cLines.push(invSet.companyTagline);

      const wrapped = cLines.flatMap(
        (ln) => pdf.splitTextToSize(replaceRupeeForPdf(ln), contentWidth - 7) as string[],
      );
      const cBoxH = 10 + wrapped.length * 3.3 + 2.5;
      pdf.setFillColor(...cardFill);
      pdf.setDrawColor(...cardBorder);
      pdf.setLineWidth(0.25);
      pdf.roundedRect(margin, y, contentWidth, cBoxH, 1.5, 1.5, 'FD');
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(7.2);
      pdf.setTextColor(...brandAccent);
      pdf.text(replaceRupeeForPdf(invSet?.companyDetailsHeading || 'COMPANY DETAILS:'), margin + 3.5, y + 4.5);
      pdf.setFontSize(8.8);
      pdf.setTextColor(...INK);
      pdf.text(replaceRupeeForPdf(cDisplayName), margin + 3.5, y + 8.5);
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(7.4);
      pdf.setTextColor(...MUTED);
      pdf.text(wrapped, margin + 3.5, y + 12.2);
      y += cBoxH + 3.5;
    }

    // ------------------------------------------------------------------
    // Party & Secondary / Transport Boxes
    // ------------------------------------------------------------------
    if (doc.party || doc.secondaryParty) {
      const gap = 4;
      const boxW = doc.party && doc.secondaryParty ? (contentWidth - gap) / 2 : contentWidth;
      let maxH = 0;

      if (doc.party) {
        const pLines = [
          ...doc.party.lines,
          ...(doc.party.gstin ? [`GSTIN: ${doc.party.gstin}`] : []),
          ...(doc.party.pan ? [`PAN: ${doc.party.pan}`] : []),
          ...(doc.party.phone ? [`Phone: ${doc.party.phone}`] : []),
          ...(doc.party.state ? [`State: ${doc.party.state}`] : []),
        ];
        maxH = Math.max(
          maxH,
          drawPartyBox(pdf, margin, y, boxW, doc.party.heading, doc.party.name, doc.party.subtitle, pLines, false, {
            primary: brandAccent,
            fill: cardFill,
            border: cardBorder,
          }),
        );
      }

      if (doc.secondaryParty) {
        const sLines = [
          ...doc.secondaryParty.lines,
          ...(doc.secondaryParty.gstin ? [`GSTIN: ${doc.secondaryParty.gstin}`] : []),
          ...(doc.secondaryParty.phone ? [`Phone: ${doc.secondaryParty.phone}`] : []),
          ...(doc.secondaryParty.state ? [`State: ${doc.secondaryParty.state}`] : []),
        ];
        const sx = doc.party ? margin + boxW + gap : margin;
        maxH = Math.max(
          maxH,
          drawPartyBox(
            pdf,
            sx,
            y,
            boxW,
            doc.secondaryParty.heading,
            doc.secondaryParty.name,
            doc.secondaryParty.subtitle,
            sLines,
            Boolean(doc.party),
            {
              primary: brandAccent,
              fill: cardFill,
              border: cardBorder,
            },
          ),
        );
      }

      y += maxH + 3.5;
    }

    // Extra Meta Strip
    if (doc.metaFields && doc.metaFields.length > 0 && (!isTaxInv || !invSet || invSet.showSupplySerialsGrid)) {
      const perRow = orientation === 'landscape' ? 4 : 3;
      const cellW = contentWidth / perRow;
      const rowCount = Math.ceil(doc.metaFields.length / perRow);
      const stripH = rowCount * 8.5 + 2.5;

      pdf.setFillColor(255, 255, 255);
      pdf.setDrawColor(...BORDER);
      pdf.setLineWidth(0.25);
      pdf.roundedRect(margin, y, contentWidth, stripH, 1.2, 1.2, 'FD');

      doc.metaFields.forEach((mf, idx) => {
        const row = Math.floor(idx / perRow);
        const col = idx % perRow;
        const fx = margin + col * cellW + 2.8;
        const fy = y + row * 8.5 + 4;
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(6.5);
        pdf.setTextColor(...MUTED);
        pdf.text(replaceRupeeForPdf(mf.label).toUpperCase(), fx, fy);
        pdf.setFont('helvetica', mf.mono ? 'bold' : 'normal');
        pdf.setFontSize(7.8);
        pdf.setTextColor(...INK);
        const valText = pdf.splitTextToSize(replaceRupeeForPdf(mf.value || '-'), cellW - 5) as string[];
        pdf.text(valText[0] || '-', fx, fy + 3.6);
      });

      y += stripH + 3.5;
    }

    // Callout Box (Complaint / Narration / Material Details / Remarks)
    if (doc.callout && (doc.callout.body || doc.callout.note)) {
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(8);
      const bodyLines = pdf.splitTextToSize(
        replaceRupeeForPdf(doc.callout.body || '-'),
        contentWidth - 6,
      ) as string[];
      const noteLines = doc.callout.note
        ? (pdf.splitTextToSize(replaceRupeeForPdf(doc.callout.note), contentWidth - 6) as string[])
        : [];
      const boxH = 7 + bodyLines.length * 3.7 + (noteLines.length ? noteLines.length * 3.4 + 2 : 0) + 2;

      pdf.setFillColor(...cardFill);
      pdf.setDrawColor(...cardBorder);
      pdf.roundedRect(margin, y, contentWidth, boxH, 1.4, 1.4, 'FD');
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(7.2);
      pdf.setTextColor(...brandAccent);
      pdf.text(replaceRupeeForPdf(doc.callout.title).toUpperCase(), margin + 3, y + 4.5);
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(8);
      pdf.setTextColor(...inkColor);
      pdf.text(bodyLines, margin + 3, y + 8.3);
      if (noteLines.length > 0) {
        pdf.setFont('helvetica', 'italic');
        pdf.setFontSize(7.4);
        pdf.setTextColor(...MUTED);
        pdf.text(noteLines, margin + 3, y + 8.3 + bodyLines.length * 3.7 + 1.5);
      }
      y += boxH + 3.5;
    }

    // ------------------------------------------------------------------
    // Primary Line Items / Ledger Table (Multi-Page with Repeated Header)
    // ------------------------------------------------------------------
    const visibleCols = doc.columns.filter((c) =>
      options?.layout === 'compact' ? !c.hideCompact : true,
    );

    const head = [visibleCols.map((c) => replaceRupeeForPdf(c.label))];
    const body =
      doc.rows.length > 0
        ? doc.rows.map((r) =>
            visibleCols.map((c, colIdx) => {
              const rawVal = replaceRupeeForPdf(String(r.cells[c.key] ?? ''));
              const showSub =
                r.subtext &&
                (r.subtextColumnKey ? c.key === r.subtextColumnKey : colIdx === (visibleCols[0]?.key === 'sl' ? 1 : 0));
              return showSub ? `${rawVal}\n${replaceRupeeForPdf(r.subtext || '')}` : rawVal;
            }),
          )
        : [[{ content: replaceRupeeForPdf(doc.emptyMessage || 'No line items recorded.'), colSpan: visibleCols.length, styles: { halign: 'center' as const, textColor: MUTED } }]];

    const foot = doc.tableFooterCells
      ? [visibleCols.map((c) => replaceRupeeForPdf(doc.tableFooterCells?.[c.key] ?? ''))]
      : undefined;

    const columnStyles: Record<number, { halign?: 'left' | 'right' | 'center'; cellWidth?: number }> = {};
    visibleCols.forEach((c, idx) => {
      columnStyles[idx] = {
        halign: c.align ?? 'left',
        ...(c.widthPct ? { cellWidth: (contentWidth * c.widthPct) / 100 } : {}),
      };
    });

    autoTable(pdf, {
      startY: y,
      head,
      body,
      foot,
      margin: { left: margin, right: margin, top: 15, bottom: footerReserve + 4 },
      theme: 'grid',
      styles: {
        font: 'helvetica',
        fontSize: options?.layout === 'compact' ? 7 : 7.6,
        cellPadding: options?.layout === 'compact' ? 1.8 : 2.3,
        textColor: INK,
        lineColor: BORDER,
        lineWidth: 0.2,
        overflow: 'linebreak',
        valign: 'top',
      },
      headStyles: {
        fillColor: brandAccent,
        textColor: WHITE,
        fontStyle: 'bold',
        lineColor: brandAccent,
        lineWidth: 0.25,
      },
      footStyles: {
        fillColor: cardFill,
        textColor: brandAccent,
        fontStyle: 'bold',
        lineColor: brandAccent,
        lineWidth: 0.3,
      },
      alternateRowStyles: {
        fillColor: [250, 251, 252],
      },
      columnStyles,
      didDrawPage: (data) => {
        if (data.pageNumber > 1) {
          drawPageChrome(false);
        }
      },
    });

    const lastAutoTable = (pdf as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable;
    y = (lastAutoTable?.finalY ?? y + 10) + 4;

    // ------------------------------------------------------------------
    // Optional GST Tax Summary Table
    // ------------------------------------------------------------------
    if (doc.gstSummary && doc.gstSummary.length > 0 && (!isTaxInv || !invSet || invSet.showHsnSummaryTable)) {
      const hasIgst = doc.gstSummary.some((g) => g.igstAmount && g.igstAmount !== 'Rs. 0.00' && g.igstAmount !== '₹0.00');
      const gstHead = hasIgst
        ? [['HSN/SAC', 'Taxable Value', 'IGST Rate', 'IGST Amt', 'Total Tax']]
        : [['HSN/SAC', 'Taxable Value', 'CGST Rate', 'CGST Amt', 'SGST Rate', 'SGST Amt', 'Total Tax']];
      const gstBody = doc.gstSummary.map((g) =>
        hasIgst
          ? [g.hsn, replaceRupeeForPdf(g.taxable), g.igstRate || '-', replaceRupeeForPdf(g.igstAmount || '-'), replaceRupeeForPdf(g.totalTax)]
          : [
              g.hsn,
              replaceRupeeForPdf(g.taxable),
              g.cgstRate || '-',
              replaceRupeeForPdf(g.cgstAmount || '-'),
              g.sgstRate || '-',
              replaceRupeeForPdf(g.sgstAmount || '-'),
              replaceRupeeForPdf(g.totalTax),
            ],
      );

      autoTable(pdf, {
        startY: y,
        head: gstHead,
        body: gstBody,
        margin: { left: margin, right: margin, top: 15, bottom: footerReserve + 4 },
        theme: 'grid',
        styles: {
          font: 'helvetica',
          fontSize: 6.9,
          cellPadding: 1.7,
          textColor: INK,
          lineColor: BORDER,
          lineWidth: 0.2,
          halign: 'right',
        },
        columnStyles: { 0: { halign: 'left' } },
        headStyles: {
          fillColor: brandAccent,
          textColor: WHITE,
          fontStyle: 'bold',
          halign: 'right',
        },
        didDrawPage: (data) => {
          if (data.pageNumber > 1) drawPageChrome(false);
        },
      });
      const lastGst = (pdf as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable;
      y = (lastGst?.finalY ?? y + 10) + 4;
    }

    // ------------------------------------------------------------------
    // Keep Totals, Words, Bank Details, Terms & Signatures Together
    // ------------------------------------------------------------------
    const hasLeftSummary = Boolean(
      doc.amountInWords || doc.showBankDetails || doc.showTerms || doc.auditTrail?.length,
    );
    const hasTotals = Boolean(doc.totals && doc.totals.length > 0);
    const totalsEstH = hasTotals ? doc.totals!.length * 5.2 + 8 : 0;
    const leftEstH =
      (doc.amountInWords ? 14 : 0) +
      (doc.showBankDetails ? 16 : 0) +
      (doc.showTerms ? 15 : 0) +
      (doc.auditTrail?.length ? doc.auditTrail.length * 4.5 + 8 : 0);
    const summaryBlockH = Math.max(totalsEstH, leftEstH);
    const sigBlockH = doc.signatures.length > 0 ? 28 : 0;

    if (y + summaryBlockH + sigBlockH + 6 > pageHeight - footerReserve) {
      pdf.addPage();
      drawPageChrome(false);
      y = 16;
    }

    // Totals + Words / Bank / Terms 2-column footer
    if (hasLeftSummary || hasTotals) {
      const gap = 5;
      const rightW = hasTotals ? Math.min(78, contentWidth * 0.42) : 0;
      const leftW = hasTotals ? contentWidth - rightW - gap : contentWidth;

      let ly = y;
      if (doc.amountInWords && invSet.showAmountInWordsBox) {
        const wLines = pdf.splitTextToSize(replaceRupeeForPdf(doc.amountInWords), leftW - 6) as string[];
        const h = 6 + wLines.length * 3.8 + 2.5;
        pdf.setFillColor(...WHITE);
        pdf.setDrawColor(...cardBorder);
        pdf.setLineWidth(0.3);
        pdf.roundedRect(margin, ly, leftW, h, 1.4, 1.4, 'FD');
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(6.8);
        pdf.setTextColor(...brandAccent);
        pdf.text(replaceRupeeForPdf(invSet.amountInWordsHeading || 'AMOUNT IN WORDS:'), margin + 3, ly + 4.3);
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(8);
        pdf.setTextColor(...inkColor);
        pdf.text(wLines, margin + 3, ly + 8.3);
        ly += h + 3;
      }

      if (doc.showBankDetails && (!isTaxInv || !invSet || invSet.showBankDetailsBox) && (isTaxInv || invSet.showBankAllDocs)) {
        const branchText = invSet?.bankBranchOverride || company?.bankBranch || '';
        const bankParts = [
          `Bank: ${invSet?.bankNameOverride || company?.bankName || 'Not configured'}`,
          `A/C No.: ${invSet?.bankAccountOverride || company?.bankAccountNumber || 'Not configured'}`,
          `IFSC: ${invSet?.bankIfscOverride || company?.bankIfsc || '-'}${branchText ? ` (${branchText})` : ''}`,
        ].filter(Boolean);
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(7.4);
        const bLines = bankParts.flatMap(
          (bp) => pdf.splitTextToSize(replaceRupeeForPdf(bp), leftW - 6) as string[],
        );
        const h = 6 + bLines.length * 3.5 + 2.2;
        pdf.setFillColor(...cardFill);
        pdf.setDrawColor(...cardBorder);
        pdf.setLineWidth(0.28);
        pdf.roundedRect(margin, ly, leftW, h, 1.4, 1.4, 'FD');
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(6.8);
        pdf.setTextColor(...brandAccent);
        pdf.text(replaceRupeeForPdf(invSet?.bankDetailsHeading || 'BANK & PAYMENT DETAILS'), margin + 3, ly + 4.2);
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(7.4);
        pdf.setTextColor(...inkColor);
        pdf.text(bLines, margin + 3, ly + 7.9);
        ly += h + 3;
      }

      if ((doc.showTerms || doc.extraTerms) && (!isTaxInv || !invSet || invSet.showTermsBox)) {
        const termsText = [
          (isTaxInv && invSet?.defaultTermsText?.trim()) || company?.invoiceTerms?.trim(),
          doc.extraTerms?.trim(),
        ]
          .filter(Boolean)
          .join(' ') || 'Goods once sold will not be taken back without authorization. Subject to local jurisdiction.';
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(7);
        const tLines = pdf.splitTextToSize(replaceRupeeForPdf(termsText), leftW - 4) as string[];
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(6.8);
        pdf.setTextColor(...brandAccent);
        pdf.text(replaceRupeeForPdf(invSet?.termsHeading || 'TERMS & CONDITIONS'), margin + 1, ly + 3.2);
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(7);
        pdf.setTextColor(...MUTED);
        pdf.text(tLines, margin + 1, ly + 6.7);
        ly += 7 + tLines.length * 3.2 + 2;
      }

      if (doc.auditTrail && doc.auditTrail.length > 0) {
        const aH = 6 + doc.auditTrail.length * 4 + 2;
        pdf.setFillColor(...cardFill);
        pdf.setDrawColor(...cardBorder);
        pdf.roundedRect(margin, ly, leftW, aH, 1.4, 1.4, 'FD');
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(6.6);
        pdf.setTextColor(...brandAccent);
        pdf.text('APPROVAL & AUDIT TRAIL', margin + 3, ly + 4);
        let ay = ly + 7.8;
        for (const item of doc.auditTrail) {
          pdf.setFont('helvetica', 'bold');
          pdf.setFontSize(7);
          pdf.setTextColor(...(item.tone === 'danger' ? [185, 28, 28] as [number, number, number] : INK));
          pdf.text(
            replaceRupeeForPdf(`${item.label}: ${item.value}`),
            margin + 3,
            ay,
            { maxWidth: leftW - 6 },
          );
          ay += 4;
        }
        ly += aH + 3;
      }

      let ryTotals = y;
      if (hasTotals) {
        const tx = pageWidth - margin - rightW;
        const innerPad = 3;
        const lines = doc.totals!;
        let boxH = 1.6;
        for (const line of lines) {
          boxH += line.accent ? 6.8 : 5.2;
        }
        pdf.setFillColor(...WHITE);
        pdf.setDrawColor(...cardBorder);
        pdf.setLineWidth(0.28);
        pdf.roundedRect(tx, ryTotals, rightW, boxH, 1.4, 1.4, 'FD');
        let cursor = ryTotals + 4.4;

        lines.forEach((line, idx) => {
          if (idx > 0 && !line.accent && !lines[idx - 1].accent) {
            pdf.setDrawColor(...cardBorder);
            pdf.setLineWidth(0.2);
            pdf.line(tx + 0.4, cursor - 3.3, tx + rightW - 0.4, cursor - 3.3);
          }
          if (line.accent) {
            pdf.setFillColor(...brandAccent);
            pdf.rect(tx + 0.3, cursor - 3.4, rightW - 0.6, 6.4, 'F');
            pdf.setFont('helvetica', 'bold');
            pdf.setFontSize(8.8);
            pdf.setTextColor(...WHITE);
            pdf.text(replaceRupeeForPdf(`${line.label}:`), tx + innerPad, cursor + 0.7);
            pdf.text(replaceRupeeForPdf(line.value), tx + rightW - innerPad, cursor + 0.7, {
              align: 'right',
            });
            cursor += 6.8;
          } else {
            pdf.setFont('helvetica', line.bold ? 'bold' : 'normal');
            pdf.setFontSize(line.bold ? 8.2 : 7.6);
            pdf.setTextColor(...(line.muted ? MUTED : inkColor));
            pdf.text(replaceRupeeForPdf(`${line.label}:`), tx + innerPad, cursor);
            pdf.text(replaceRupeeForPdf(line.value), tx + rightW - innerPad, cursor, {
              align: 'right',
            });
            cursor += 5.2;
          }
        });
        ryTotals += boxH + 4;
      }

      y = Math.max(ly, ryTotals) + 2;
    }

    // ------------------------------------------------------------------
    // Signature & Company Stamp Area
    // ------------------------------------------------------------------
    if (doc.signatures.length > 0) {
      if (y + 26 > pageHeight - footerReserve) {
        pdf.addPage();
        drawPageChrome(false);
        y = 18;
      }

      const sigCount = doc.signatures.length;
      const colW = contentWidth / sigCount;
      const lineY = y + 19;

      doc.signatures.forEach((sigLabel, idx) => {
        const sx = margin + idx * colW;
        const isLast = idx === sigCount - 1;
        const isMiddle = sigCount === 3 && idx === 1;
        const padL = idx === 0 ? 0 : 4;
        const padR = isLast ? 0 : 4;

        if (isLast && doc.showCompanyStamp && invSet.showCompanyStamp) {
          if (stampImg) {
            try {
              pdf.addImage(stampImg.dataUrl, stampImg.format, sx + colW - 21, y + 1.5, 16, 16, undefined, 'FAST');
            } catch {
              // fallback to vector stamp below if image fails
            }
          } else {
            // Double-ring corporate company stamp seal
            const cx = sx + colW - 14;
            const cyStamp = y + 9.5;
            pdf.setDrawColor(...brandAccent);
            pdf.setLineWidth(0.45);
            pdf.circle(cx, cyStamp, 8, 'S');
            pdf.setDrawColor(...silverAccent);
            pdf.setLineWidth(0.25);
            pdf.circle(cx, cyStamp, 6.6, 'S');
            pdf.setFont('helvetica', 'bold');
            pdf.setFontSize(4.4);
            pdf.setTextColor(...brandAccent);
            pdf.text(replaceRupeeForPdf(invSet.stampTopText || companyName), cx, cyStamp - 1.2, { align: 'center' });
            pdf.setFont('helvetica', 'normal');
            pdf.setFontSize(4.0);
            pdf.text(replaceRupeeForPdf(invSet.stampCenterText || 'COMPANY STAMP'), cx, cyStamp + 1.4, { align: 'center' });
          }
        }
        if (isLast && signatureImg) {
          try {
            pdf.addImage(signatureImg.dataUrl, signatureImg.format, sx + colW - 44, y + 6, 22, 11, undefined, 'FAST');
          } catch {
            // ignore broken signature image gracefully
          }
        }

        pdf.setDrawColor(...cardBorder);
        pdf.setLineWidth(0.35);
        pdf.line(sx + padL, lineY, sx + colW - padR, lineY);

        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(7.1);
        pdf.setTextColor(...inkColor);
        const align: 'left' | 'center' | 'right' = isLast ? 'right' : isMiddle ? 'center' : 'left';
        const tx = isLast ? sx + colW - padR : isMiddle ? sx + colW / 2 : sx + padL;
        pdf.text(replaceRupeeForPdf(sigLabel), tx, lineY + 3.8, { align });
      });
    }

    // ------------------------------------------------------------------
    // Page Numbers & Brand Footer on EVERY Page
    // ------------------------------------------------------------------
    const totalPages = pdf.getNumberOfPages();
    for (let p = 1; p <= totalPages; p++) {
      pdf.setPage(p);
      pdf.setDrawColor(...silverAccent);
      pdf.setLineWidth(0.35);
      pdf.line(margin, pageHeight - 9.5, pageWidth - margin, pageHeight - 9.5);
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(6.8);
      pdf.setTextColor(...MUTED);
      const footerLeft =
        footerLayout === 'minimal'
          ? `${companyName} | ${doc.docNumber}`
          : footerLayout === 'detailed'
            ? `${companyName} | ${effTitle} (${doc.docNumber}) | ${effFooterNote}${identity.phone ? ` | Ph: ${identity.phone}` : ''}`
            : `${companyName} | ${effTitle} (${doc.docNumber}) | ${effFooterNote}`;
      pdf.text(replaceRupeeForPdf(footerLeft), margin, pageHeight - 5.5);
      pdf.setFont('helvetica', 'bold');
      pdf.setTextColor(...brandAccent);
      pdf.text(`Page ${p} of ${totalPages}`, pageWidth - margin, pageHeight - 5.5, {
        align: 'right',
      });
    }

    const arrayBuf = pdf.output('arraybuffer');
    const headerBytes = new Uint8Array(arrayBuf, 0, Math.min(8, arrayBuf.byteLength));
    const pdfHeader = String.fromCharCode(...headerBytes);

    if (!options?.skipSave) {
      let savedViaBlob = false;
      if (
        typeof window !== 'undefined' &&
        typeof document !== 'undefined' &&
        typeof Blob !== 'undefined' &&
        typeof URL !== 'undefined' &&
        typeof URL.createObjectURL === 'function'
      ) {
        try {
          const blob = new Blob([arrayBuf], { type: 'application/pdf' });
          const blobUrl = URL.createObjectURL(blob);
          const anchor = document.createElement('a');
          anchor.href = blobUrl;
          anchor.download = filename;
          anchor.rel = 'noopener';
          anchor.style.display = 'none';
          document.body.appendChild(anchor);
          anchor.click();
          document.body.removeChild(anchor);
          window.setTimeout(() => URL.revokeObjectURL(blobUrl), 10_000);
          savedViaBlob = true;
        } catch {
          savedViaBlob = false;
        }
      }
      if (!savedViaBlob) {
        pdf.save(filename);
      }
    }
    return {
      ok: true,
      filename,
      pageCount: totalPages,
      byteLength: arrayBuf.byteLength,
      pdfHeader,
    };
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    console.error('[NOVAN PDF Export]', detail);
    return {
      ok: false,
      filename,
      pageCount: 0,
      error: `Failed to generate PDF "${filename}": ${detail}`,
    };
  }
}
