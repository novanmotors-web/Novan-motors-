import type {
  BatteryMaster,
  BillOfMaterials,
  Branch,
  ChargerMaster,
  ColourOption,
  Customer,
  Dealer,
  DispatchRecord,
  ExpenseRecord,
  GatePass,
  GrnRecord,
  ImportShipment,
  JournalEntry,
  ProductionOrder,
  PurchaseOrder,
  QualityCheck,
  SalesInvoice,
  SalesOrder,
  ServiceJob,
  SmartCardRecord,
  StockMovement,
  StockTransfer,
  Supplier,
  VehicleModel,
  VehicleSerial,
  Warehouse,
  WarrantyRecord,
} from '../types/erp.ts';
import { numberToIndianWords, round2 } from '../lib/gstEngine.ts';
import {
  computeIndianFinancialYear,
  formatInrSymbol,
  type PrintableDocType,
  type PrintableDocument,
  type PrintableMetaField,
  type PrintableRow,
  type PrintableTotalLine,
} from '../types/printDocument.ts';

function buildGstSummaryFromItems(
  items: SalesInvoice['items'] | SalesOrder['items'],
  isInterState: boolean,
): PrintableDocument['gstSummary'] {
  const byHsn = new Map<
    string,
    { taxable: number; rate: number; cgst: number; sgst: number; igst: number }
  >();
  for (const it of items) {
    const key = `${it.hsnCode || 'NA'}__${it.gstRate || 0}`;
    const existing = byHsn.get(key) || {
      taxable: 0,
      rate: it.gstRate || 0,
      cgst: 0,
      sgst: 0,
      igst: 0,
    };
    existing.taxable += Number(it.taxableValue) || 0;
    existing.cgst += Number(it.cgstAmount) || 0;
    existing.sgst += Number(it.sgstAmount) || 0;
    existing.igst += Number(it.igstAmount) || 0;
    byHsn.set(key, existing);
  }
  return Array.from(byHsn.entries()).map(([key, v]) => {
    const hsn = key.split('__')[0];
    const totalTax = round2(v.cgst + v.sgst + v.igst);
    if (isInterState) {
      return {
        hsn,
        taxable: formatInrSymbol(v.taxable),
        igstRate: `${v.rate}%`,
        igstAmount: formatInrSymbol(v.igst),
        totalTax: formatInrSymbol(totalTax),
      };
    }
    return {
      hsn,
      taxable: formatInrSymbol(v.taxable),
      cgstRate: `${v.rate / 2}%`,
      cgstAmount: formatInrSymbol(v.cgst),
      sgstRate: `${v.rate / 2}%`,
      sgstAmount: formatInrSymbol(v.sgst),
      totalTax: formatInrSymbol(totalTax),
    };
  });
}

// ---------------------------------------------------------------------------
// 1. Sales Invoice / Tax Invoice / Proforma Invoice / Credit & Debit Note
// ---------------------------------------------------------------------------
export function buildSalesInvoiceDocument(
  inv: SalesInvoice,
  opts?: { companyLegalName?: string; branchName?: string; warehouseName?: string; forceProforma?: boolean },
): PrintableDocument {
  const isProforma = opts?.forceProforma || inv.invoiceType === 'Proforma';
  const docType: PrintableDocType = isProforma ? 'proforma_invoice' : 'sales_invoice';
  const docTitle = isProforma ? 'Proforma Invoice' : inv.invoiceType || 'Tax Invoice';

  const rows: PrintableRow[] = inv.items.map((it, idx) => ({
    cells: {
      sl: idx + 1,
      item: it.productName,
      hsn: it.hsnCode || '—',
      qty: `${it.quantity} ${it.unit || 'NOS'}`,
      rate: formatInrSymbol(it.rate),
      disc: `${it.discountPercent || 0}%`,
      taxable: formatInrSymbol(it.taxableValue),
      tax: `${formatInrSymbol((it.cgstAmount || 0) + (it.sgstAmount || 0) + (it.igstAmount || 0))} (${it.gstRate || 0}%)`,
      total: formatInrSymbol(it.totalAmount),
    },
    subtext: [
      it.productCode ? `Code: ${it.productCode}` : '',
      it.vehicleSerialIds?.length ? `Serials: ${it.vehicleSerialIds.join(', ')}` : '',
    ]
      .filter(Boolean)
      .join(' · '),
    subtextColumnKey: 'item',
  }));

  const totals: PrintableTotalLine[] = [
    { label: 'Taxable Value', value: formatInrSymbol(inv.taxableTotal) },
    ...(inv.isInterState
      ? [{ label: 'IGST Total', value: formatInrSymbol(inv.igstTotal) }]
      : [
          { label: 'CGST Total', value: formatInrSymbol(inv.cgstTotal) },
          { label: 'SGST Total', value: formatInrSymbol(inv.sgstTotal) },
        ]),
    { label: 'Round Off', value: `${inv.roundOff >= 0 ? '+' : ''}${inv.roundOff.toFixed(2)}`, muted: true },
    { label: 'Grand Total', value: formatInrSymbol(inv.grandTotal), bold: true, accent: true, dividerBefore: true },
    { label: 'Amount Paid', value: formatInrSymbol(inv.amountPaid) },
    { label: 'Balance Due', value: formatInrSymbol(inv.balanceDue), bold: true },
  ];

  const serialDetailsSummary = (inv.vehicleSerialDetails ?? [])
    .map(
      (d) =>
        `${d.vehicleModel || 'EV'} (${d.colour || '—'}) | Chassis: ${d.chassisNumber} | Motor: ${d.motorNumber || '—'} | Ctrl: ${d.controllerNumber || '—'} | Bat: ${d.batteryNumber || '—'} | Chg: ${d.chargerNumber || '—'}`,
    )
    .join('\n');

  const metaFields: PrintableMetaField[] = [
    { label: 'Place of Supply', value: inv.placeOfSupply || '—' },
    { label: 'Supply Type', value: inv.isInterState ? 'Inter-State (IGST)' : 'Intra-State (CGST + SGST)' },
    { label: 'Invoice Status', value: inv.status },
    ...(inv.dispatchNumber ? [{ label: 'Dispatch Challan', value: inv.dispatchNumber, mono: true }] : []),
    ...(opts?.branchName ? [{ label: 'Branch', value: opts.branchName }] : []),
    ...(opts?.warehouseName ? [{ label: 'Dispatch Warehouse', value: opts.warehouseName }] : []),
    ...(inv.allocatedSerialIds?.length && !serialDetailsSummary
      ? [{ label: 'Allocated Chassis IDs', value: inv.allocatedSerialIds.join(', '), mono: true }]
      : []),
    ...(serialDetailsSummary
      ? [{ label: 'Vehicle Serials (Chassis / Motor / Ctrl / Bat / Chg)', value: serialDetailsSummary, mono: true }]
      : []),
  ];

  return {
    id: `inv-${inv.id}`,
    docType,
    docTitle,
    docNumber: inv.invoiceNumber,
    docDate: inv.invoiceDate,
    financialYear: computeIndianFinancialYear(inv.invoiceDate),
    status: inv.status,
    copyLabel: isProforma ? 'PROFORMA / ESTIMATE' : 'ORIGINAL FOR RECIPIENT',
    allowCopySelector: true,
    allowLayoutSelector: true,
    orientation: 'portrait',
    defaultLayout: 'a4',
    filenamePrefix: isProforma ? 'NOVAN_PROFORMA_INVOICE' : 'NOVAN_SALES_INVOICE',
    party: {
      heading: `Billed To (${inv.partyType})`,
      name: inv.partyName,
      lines: [inv.billingAddress || 'Address not provided'],
      gstin: inv.partyGstin || 'Unregistered / B2C',
    },
    secondaryParty: {
      heading: 'Shipped / Delivered To',
      name: inv.partyName,
      lines: [inv.shippingAddress || inv.billingAddress || 'Same as Billing Address'],
      state: inv.placeOfSupply || undefined,
    },
    metaFields,
    columns: [
      { key: 'sl', label: '#', align: 'center', widthPct: 5, hideThermal: true },
      { key: 'item', label: 'Description of Goods', align: 'left', widthPct: 26 },
      { key: 'hsn', label: 'HSN', align: 'left', widthPct: 10, mono: true, hideThermal: true },
      { key: 'qty', label: 'Qty', align: 'right', widthPct: 9, mono: true },
      { key: 'rate', label: 'Rate', align: 'right', widthPct: 11, mono: true },
      { key: 'disc', label: 'Disc', align: 'right', widthPct: 7, mono: true, hideCompact: true, hideThermal: true },
      { key: 'taxable', label: 'Taxable', align: 'right', widthPct: 11, mono: true, hideThermal: true },
      { key: 'tax', label: inv.isInterState ? 'IGST' : 'GST', align: 'right', widthPct: 10, mono: true, hideThermal: true },
      { key: 'total', label: 'Amount', align: 'right', widthPct: 11, mono: true },
    ],
    rows,
    gstSummary: buildGstSummaryFromItems(inv.items, inv.isInterState),
    totals,
    amountInWords: inv.amountInWords || numberToIndianWords(inv.grandTotal),
    showBankDetails: true,
    showTerms: true,
    showCompanyStamp: true,
    signatures: [
      'Customer / Receiver Signature',
      `For ${opts?.companyLegalName || 'NOVAN MOTORS'} (Authorised Signatory)`,
    ],
    emptyMessage: 'No line items found on this invoice.',
    invoiceDetails: {
      placeOfSupply: inv.placeOfSupply || '—',
      supplyType: inv.isInterState ? 'Inter-State (IGST)' : 'Intra-State (CGST + SGST)',
      invoiceStatus: inv.status,
      branchName: opts?.branchName || undefined,
      warehouseName: opts?.warehouseName || undefined,
      dispatchNumber: inv.dispatchNumber || undefined,
      vehicleSerials:
        serialDetailsSummary ||
        (inv.allocatedSerialIds?.length ? inv.allocatedSerialIds.join(', ') : undefined),
      isInterState: inv.isInterState,
    },
  };
}

// ---------------------------------------------------------------------------
// 2. Proforma Invoice / Sales Order / Quotation
// ---------------------------------------------------------------------------
export function buildSalesOrderDocument(
  order: SalesOrder,
  opts?: { branchName?: string; warehouseName?: string; companyLegalName?: string; asProforma?: boolean },
): PrintableDocument {
  const isProforma = opts?.asProforma || order.status === 'Quotation' || order.status === 'Enquiry';
  const docTitle = isProforma ? 'Proforma Invoice / Quotation' : 'Sales Order';

  const cgst = round2(order.items.reduce((s, i) => s + (i.cgstAmount || 0), 0));
  const sgst = round2(order.items.reduce((s, i) => s + (i.sgstAmount || 0), 0));
  const igst = round2(order.items.reduce((s, i) => s + (i.igstAmount || 0), 0));
  const isInterState = igst > 0 && cgst === 0 && sgst === 0;

  return {
    id: `so-${order.id}`,
    docType: 'proforma_invoice',
    docTitle,
    docNumber: order.orderNumber,
    docDate: order.orderDate,
    financialYear: computeIndianFinancialYear(order.orderDate),
    status: order.status,
    copyLabel: isProforma ? 'PROFORMA / QUOTATION' : 'ORDER CONFIRMATION',
    allowCopySelector: true,
    orientation: 'portrait',
    filenamePrefix: isProforma ? 'NOVAN_PROFORMA_INVOICE' : 'NOVAN_SALES_ORDER',
    party: {
      heading: `Buyer (${order.partyType})`,
      name: order.partyName,
      lines: [],
      gstin: order.partyGstin || undefined,
      state: order.partyState || undefined,
    },
    secondaryParty: {
      heading: 'Dispatch Location',
      name: opts?.branchName || 'NOVAN MOTORS',
      lines: [
        opts?.warehouseName ? `Warehouse: ${opts.warehouseName}` : '',
        order.deliveryDate ? `Expected Delivery: ${order.deliveryDate}` : '',
      ].filter(Boolean),
    },
    columns: [
      { key: 'sl', label: '#', align: 'center', widthPct: 5 },
      { key: 'item', label: 'Product Description', align: 'left', widthPct: 30 },
      { key: 'hsn', label: 'HSN', align: 'left', widthPct: 10, mono: true },
      { key: 'qty', label: 'Qty', align: 'right', widthPct: 10, mono: true },
      { key: 'rate', label: 'Rate', align: 'right', widthPct: 12, mono: true },
      { key: 'disc', label: 'Disc', align: 'right', widthPct: 7, mono: true },
      { key: 'tax', label: 'GST', align: 'right', widthPct: 12, mono: true },
      { key: 'total', label: 'Amount', align: 'right', widthPct: 14, mono: true },
    ],
    rows: order.items.map((it, idx) => ({
      cells: {
        sl: idx + 1,
        item: it.productName,
        hsn: it.hsnCode || '—',
        qty: `${it.quantity} ${it.unit || 'NOS'}`,
        rate: formatInrSymbol(it.rate),
        disc: `${it.discountPercent || 0}%`,
        tax: formatInrSymbol((it.cgstAmount || 0) + (it.sgstAmount || 0) + (it.igstAmount || 0)),
        total: formatInrSymbol(it.totalAmount),
      },
      subtext: it.productCode ? `Code: ${it.productCode} · GST ${it.gstRate || 0}%` : undefined,
      subtextColumnKey: 'item',
    })),
    gstSummary: buildGstSummaryFromItems(order.items, isInterState),
    totals: [
      { label: 'Taxable Subtotal', value: formatInrSymbol(order.subtotal) },
      ...(isInterState
        ? [{ label: 'IGST Total', value: formatInrSymbol(igst) }]
        : [
            { label: 'CGST Total', value: formatInrSymbol(cgst) },
            { label: 'SGST Total', value: formatInrSymbol(sgst) },
          ]),
      { label: 'Grand Total', value: formatInrSymbol(order.grandTotal), bold: true, accent: true, dividerBefore: true },
    ],
    amountInWords: numberToIndianWords(order.grandTotal),
    showBankDetails: true,
    showTerms: true,
    showCompanyStamp: true,
    signatures: [
      'Buyer Acceptance',
      `For ${opts?.companyLegalName || 'NOVAN MOTORS'} (Authorised Signatory)`,
    ],
  };
}

// ---------------------------------------------------------------------------
// 3 & 4. Purchase Order & Purchase Invoice
// ---------------------------------------------------------------------------
export function buildPurchaseOrderDocument(
  po: PurchaseOrder,
  opts?: {
    supplier?: Supplier;
    warehouseName?: string;
    branchName?: string;
    companyLegalName?: string;
    asPurchaseInvoice?: boolean;
  },
): PrintableDocument {
  const isInvoice = Boolean(opts?.asPurchaseInvoice);
  return {
    id: `${isInvoice ? 'pi' : 'po'}-${po.id}`,
    docType: isInvoice ? 'purchase_invoice' : 'purchase_order',
    docTitle: isInvoice ? 'Purchase Invoice' : 'Purchase Order',
    docNumber: po.poNumber,
    docDate: po.poDate,
    financialYear: computeIndianFinancialYear(po.poDate),
    status: po.status,
    copyLabel: isInvoice ? 'SUPPLIER BILL / PURCHASE COPY' : 'VENDOR ORDER COPY',
    allowCopySelector: true,
    orientation: 'portrait',
    filenamePrefix: isInvoice ? 'NOVAN_PURCHASE_INVOICE' : 'NOVAN_PURCHASE_ORDER',
    party: {
      heading: 'Supplier / Vendor',
      name: po.supplierName,
      lines: [opts?.supplier?.address || ''],
      gstin: opts?.supplier?.gstin || undefined,
      pan: opts?.supplier?.pan || undefined,
      phone: opts?.supplier?.phone || undefined,
      state: po.supplierState || opts?.supplier?.state || undefined,
    },
    secondaryParty: {
      heading: 'Deliver To (Buyer Warehouse)',
      name: opts?.warehouseName || po.warehouseId || 'NOVAN MOTORS Store',
      lines: [
        opts?.branchName ? `Branch: ${opts.branchName}` : '',
        po.expectedDeliveryDate ? `Expected Delivery: ${po.expectedDeliveryDate}` : '',
        po.paymentTerms ? `Payment Terms: ${po.paymentTerms}` : '',
      ].filter(Boolean),
    },
    metaFields: [
      { label: 'Payment Terms', value: po.paymentTerms || '—' },
      { label: 'Expected Delivery', value: po.expectedDeliveryDate || '—' },
      ...(po.approvedBy ? [{ label: 'Approved By', value: po.approvedBy }] : []),
    ],
    callout: po.remarks ? { title: 'Purchase Remarks', body: po.remarks } : undefined,
    columns: [
      { key: 'sl', label: '#', align: 'center', widthPct: 5 },
      { key: 'item', label: 'Item Description', align: 'left', widthPct: 28 },
      { key: 'hsn', label: 'HSN', align: 'left', widthPct: 10, mono: true },
      { key: 'qty', label: 'Qty', align: 'right', widthPct: 9, mono: true },
      { key: 'rate', label: 'Unit Rate', align: 'right', widthPct: 11, mono: true },
      { key: 'disc', label: 'Disc', align: 'right', widthPct: 7, mono: true },
      { key: 'taxable', label: 'Taxable', align: 'right', widthPct: 10, mono: true },
      { key: 'gst', label: 'GST', align: 'right', widthPct: 9, mono: true },
      { key: 'total', label: 'Total', align: 'right', widthPct: 11, mono: true },
    ],
    rows: po.items.map((it, idx) => ({
      cells: {
        sl: idx + 1,
        item: it.productName,
        hsn: it.hsnCode || '—',
        qty: it.quantity,
        rate: formatInrSymbol(it.unitRate),
        disc: `${it.discountPercent || 0}%`,
        taxable: formatInrSymbol(it.taxableValue),
        gst: `${formatInrSymbol(it.gstAmount)} (${it.gstRate || 0}%)`,
        total: formatInrSymbol(it.totalAmount),
      },
      subtext: `Code: ${it.productCode || '—'} · Received: ${it.receivedQuantity || 0}`,
      subtextColumnKey: 'item',
    })),
    totals: [
      { label: 'Taxable Subtotal', value: formatInrSymbol(po.subtotal) },
      { label: 'Total GST', value: formatInrSymbol(po.totalGst) },
      { label: 'Grand Total', value: formatInrSymbol(po.grandTotal), bold: true, accent: true, dividerBefore: true },
    ],
    amountInWords: numberToIndianWords(po.grandTotal),
    showBankDetails: isInvoice,
    showTerms: true,
    showCompanyStamp: true,
    signatures: [
      'Prepared By (Purchase)',
      `For ${opts?.companyLegalName || 'NOVAN MOTORS'} (Authorised Signatory)`,
    ],
  };
}

// ---------------------------------------------------------------------------
// 5. Goods Receipt Note (GRN)
// ---------------------------------------------------------------------------
export function buildGrnDocument(
  grn: GrnRecord,
  opts?: { warehouseName?: string; branchName?: string; companyLegalName?: string },
): PrintableDocument {
  const totalOrdered = grn.items.reduce((s, i) => s + (i.orderedQuantity || 0), 0);
  const totalReceived = grn.items.reduce((s, i) => s + (i.receivedQuantity || 0), 0);
  const totalAccepted = grn.items.reduce((s, i) => s + (i.acceptedQuantity || 0), 0);
  const totalRejected = grn.items.reduce((s, i) => s + (i.rejectedQuantity || 0) + (i.damageQuantity || 0), 0);
  const totalValue = grn.items.reduce((s, i) => s + (i.acceptedQuantity || 0) * (i.unitRate || 0), 0);

  const auditTrail: PrintableDocument['auditTrail'] = [];
  if (grn.createdBy) auditTrail.push({ label: 'Created By', value: grn.createdBy });
  if (grn.submittedBy) auditTrail.push({ label: 'Submitted By', value: grn.submittedBy });
  if (grn.postedBy || grn.approvedBy) {
    auditTrail.push({
      label: 'Approved & Stock Posted By',
      value: grn.postedBy || grn.approvedBy || '',
      tone: 'success',
    });
  }
  if (grn.rejectionReason) {
    auditTrail.push({
      label: `Rejected${grn.rejectedBy ? ` (${grn.rejectedBy})` : ''}`,
      value: grn.rejectionReason,
      tone: 'danger',
    });
  }

  return {
    id: `grn-${grn.id}`,
    docType: 'grn',
    docTitle: 'Goods Receipt Note (GRN)',
    docNumber: grn.grnNumber,
    docDate: grn.receivedDate,
    financialYear: computeIndianFinancialYear(grn.receivedDate),
    status: grn.status,
    orientation: 'portrait',
    filenamePrefix: 'NOVAN_GRN',
    party: {
      heading: 'Supplier / Consignor',
      name: grn.supplierName,
      lines: [
        grn.supplierInvoiceNumber ? `Supplier Invoice: ${grn.supplierInvoiceNumber}` : '',
        grn.invoiceDate ? `Invoice Date: ${grn.invoiceDate}` : '',
      ].filter(Boolean),
    },
    secondaryParty: {
      heading: 'Receiving Warehouse',
      name: opts?.warehouseName || grn.warehouseId,
      lines: [
        opts?.branchName ? `Branch: ${opts.branchName}` : '',
        `PO Reference: ${grn.poNumber || '—'}`,
      ].filter(Boolean),
    },
    callout: grn.remarks ? { title: 'Inspection Remarks', body: grn.remarks } : undefined,
    columns: [
      { key: 'sl', label: '#', align: 'center', widthPct: 5 },
      { key: 'item', label: 'Product / SKU', align: 'left', widthPct: 28 },
      { key: 'batch', label: 'Batch No.', align: 'left', widthPct: 14, mono: true },
      { key: 'ord', label: 'Ordered', align: 'right', widthPct: 10, mono: true },
      { key: 'rec', label: 'Received', align: 'right', widthPct: 10, mono: true },
      { key: 'acc', label: 'Accepted', align: 'right', widthPct: 10, mono: true },
      { key: 'rej', label: 'Rej / Dmg', align: 'right', widthPct: 10, mono: true },
      { key: 'rate', label: 'Unit Rate', align: 'right', widthPct: 13, mono: true },
    ],
    rows: grn.items.map((it, idx) => ({
      cells: {
        sl: idx + 1,
        item: it.productName,
        batch: it.batchNumber || '—',
        ord: it.orderedQuantity,
        rec: it.receivedQuantity,
        acc: it.acceptedQuantity,
        rej: (it.rejectedQuantity || 0) + (it.damageQuantity || 0),
        rate: formatInrSymbol(it.unitRate),
      },
      subtext: [
        it.productCode ? `Code: ${it.productCode}` : '',
        it.serialNumbers?.length ? `Serials: ${it.serialNumbers.join(', ')}` : '',
      ]
        .filter(Boolean)
        .join(' · '),
      subtextColumnKey: 'item',
    })),
    tableFooterCells: {
      sl: '',
      item: 'TOTAL QUANTITIES',
      batch: '',
      ord: String(totalOrdered),
      rec: String(totalReceived),
      acc: String(totalAccepted),
      rej: String(totalRejected),
      rate: formatInrSymbol(totalValue),
    },
    totals: [
      { label: 'Total Accepted Units', value: String(totalAccepted), bold: true },
      { label: 'Total Rejected / Damaged', value: String(totalRejected) },
      { label: 'Accepted Stock Value', value: formatInrSymbol(totalValue), bold: true, accent: true, dividerBefore: true },
    ],
    auditTrail,
    showCompanyStamp: true,
    signatures: [
      'Store Keeper',
      'QC Inspector',
      `Authorised Signatory (${opts?.companyLegalName || 'NOVAN MOTORS'})`,
    ],
  };
}

// ---------------------------------------------------------------------------
// 6. Outdoor Challan (from Dispatch Delivery Challan OR Gate Pass)
// ---------------------------------------------------------------------------
export function buildDispatchChallanDocument(
  d: DispatchRecord,
  opts?: { warehouseName?: string; companyLegalName?: string },
): PrintableDocument {
  const hasDetailedVehicles = Boolean(d.vehicles && d.vehicles.length > 0);
  const rows: PrintableRow[] = hasDetailedVehicles
    ? (d.vehicles ?? []).map((v, idx) => ({
        cells: {
          sl: idx + 1,
          model: `${v.vlModelName || '—'}\n${v.colourName || '—'}`,
          chassis: v.chassisNumber || 'MISSING',
          motor: v.motorNumber || 'MISSING',
          controller: v.controllerNumber || 'MISSING',
          battery: v.batteryNumber || 'MISSING',
          charger: v.chargerNumber || 'MISSING',
          qty: v.quantity || 1,
          status: v.readyStatus,
        },
        subtext: [
          v.invoiceNumber ? `Invoice: ${v.invoiceNumber}` : '',
          v.verifiedByStore ? `Verified by ${v.verifiedByName || 'Store'}` : 'Store verification pending',
          v.remarks || '',
        ]
          .filter(Boolean)
          .join(' · '),
        subtextColumnKey: 'model',
      }))
    : d.chassisNumbers && d.chassisNumbers.length > 0
      ? d.chassisNumbers.map((ch, idx) => ({
          cells: {
            sl: idx + 1,
            desc: `Electric Vehicle Chassis: ${ch}`,
            ref: d.invoiceNumber || '—',
            qty: '1 NOS',
          },
        }))
      : [
          {
            cells: {
              sl: 1,
              desc: 'Dispatched Electric Vehicle / Parts Consignment',
              ref: d.invoiceNumber || '—',
              qty: `${d.quantity} NOS`,
            },
          },
        ];

  return {
    id: `disp-${d.id}`,
    docType: 'outdoor_challan',
    docTitle: 'Dispatch Delivery Challan & Serial Sheet',
    docNumber: d.dispatchNumber,
    docDate: d.dispatchDate,
    financialYear: computeIndianFinancialYear(d.dispatchDate),
    status: d.readinessStatus || d.status,
    copyLabel: 'ORIGINAL FOR CONSIGNEE',
    allowCopySelector: true,
    orientation: hasDetailedVehicles ? 'landscape' : 'portrait',
    filenamePrefix: 'NOVAN_DISPATCH_CHALLAN',
    party: {
      heading: d.partyType === 'Customer' ? 'Customer / Consignee' : 'Consignee / Dealer',
      name: d.customerName || d.dealerName || '—',
      lines: [
        d.linkedInvoiceNumbers?.length
          ? `Linked Invoice(s): ${d.linkedInvoiceNumbers.join(', ')}`
          : d.invoiceNumber
            ? `Ref Tax Invoice: ${d.invoiceNumber}`
            : 'Invoice Pending',
      ],
    },
    secondaryParty: {
      heading: 'Transport & Verification Details',
      name: d.transporterName || 'Direct Dispatch',
      lines: [
        `Truck No.: ${d.truckNumber || '—'}`,
        `Driver: ${d.driverName || '—'}`,
        `LR / GR No.: ${d.lrNumber || '—'}`,
        opts?.warehouseName ? `From Warehouse: ${opts.warehouseName}` : '',
        `Store Verified: ${d.storeVerified ? `Yes (${d.storeVerifiedBy || 'Store'})` : 'Pending'}`,
      ].filter(Boolean),
    },
    callout: d.adminOverride
      ? {
          title: 'Admin Override Recorded',
          body: `${d.adminOverrideBy || 'Admin'}: ${d.adminOverrideReason || 'Override applied'}`,
          note: 'Logged permanently in ERP Audit Trail & Serial History.',
        }
      : d.remarks
        ? { title: 'Dispatch Remarks', body: d.remarks }
        : undefined,
    columns: hasDetailedVehicles
      ? [
          { key: 'sl', label: '#', align: 'center', widthPct: 4 },
          { key: 'model', label: 'VL Model / Colour', align: 'left', widthPct: 16 },
          { key: 'chassis', label: 'Chassis No.', align: 'left', widthPct: 13, mono: true },
          { key: 'motor', label: 'Motor No.', align: 'left', widthPct: 12, mono: true },
          { key: 'controller', label: 'Controller No.', align: 'left', widthPct: 12, mono: true },
          { key: 'battery', label: 'Battery No.', align: 'left', widthPct: 12, mono: true },
          { key: 'charger', label: 'Charger No.', align: 'left', widthPct: 11, mono: true },
          { key: 'qty', label: 'Qty', align: 'right', widthPct: 5, mono: true },
          { key: 'status', label: 'Billing Status', align: 'center', widthPct: 15 },
        ]
      : [
          { key: 'sl', label: '#', align: 'center', widthPct: 8 },
          { key: 'desc', label: 'Chassis Number / Consignment Description', align: 'left', widthPct: 54, mono: true },
          { key: 'ref', label: 'Invoice Ref', align: 'left', widthPct: 22, mono: true },
          { key: 'qty', label: 'Qty', align: 'right', widthPct: 16, mono: true },
        ],
    rows,
    tableFooterCells: hasDetailedVehicles
      ? {
          sl: '',
          model: 'TOTAL CONSIGNMENT QTY',
          chassis: '',
          motor: '',
          controller: '',
          battery: '',
          charger: '',
          qty: `${d.quantity} NOS`,
          status: d.readinessStatus || '',
        }
      : {
          sl: '',
          desc: 'TOTAL CONSIGNMENT QUANTITY',
          ref: '',
          qty: `${d.quantity} NOS`,
        },
    showCompanyStamp: true,
    showTerms: true,
    signatures: [
      'Dispatch Dept. Sign',
      'Store Verification Sign',
      'Driver / Transporter Sign',
      `Receiver Sign & Stamp (${opts?.companyLegalName || 'NOVAN MOTORS'})`,
    ],
  };
}

export function buildGatePassChallanDocument(
  gp: GatePass,
  opts?: { warehouseName?: string },
): PrintableDocument {
  return {
    id: `gp-${gp.id}`,
    docType: 'outdoor_challan',
    docTitle: `Outdoor Challan / ${gp.gatePassType} Gate Pass`,
    docNumber: gp.gatePassNumber,
    docDate: gp.gatePassDate,
    financialYear: computeIndianFinancialYear(gp.gatePassDate),
    status: gp.status,
    orientation: 'portrait',
    filenamePrefix: 'NOVAN_OUTDOOR_CHALLAN',
    qrValue: `NOVAN-GP|${gp.gatePassNumber}|${gp.gatePassType}|${gp.chassisNumber || gp.partyName}`,
    qrLabel: 'Scan Gate Pass',
    party: {
      heading: 'Party / Bearer Details',
      name: gp.partyName,
      lines: [gp.address || ''],
    },
    secondaryParty: {
      heading: 'Movement & Carrier Details',
      name: gp.vehicleNumber || '—',
      lines: [
        `Driver: ${gp.driverName || '—'}`,
        opts?.warehouseName ? `Warehouse: ${opts.warehouseName}` : '',
        gp.referenceInvoice ? `Ref Invoice: ${gp.referenceInvoice}` : '',
        gp.expectedReturnDate ? `Expected Return: ${gp.expectedReturnDate}` : '',
      ].filter(Boolean),
    },
    metaFields: [
      { label: 'Pass Type', value: gp.gatePassType },
      { label: 'Chassis No.', value: gp.chassisNumber || '—', mono: true },
      { label: 'Security Check', value: gp.securityVerified ? `Verified (${gp.securityVerifiedBy})` : 'Pending' },
    ],
    callout: {
      title: 'Purpose / Authorization Note',
      body: gp.purpose || gp.remarks || 'Official vehicle/material movement authorized by NOVAN MOTORS.',
    },
    columns: [
      { key: 'sl', label: '#', align: 'center', widthPct: 8 },
      { key: 'details', label: 'Material / Vehicle Particulars', align: 'left', widthPct: 54 },
      { key: 'chassis', label: 'Chassis / Ref', align: 'left', widthPct: 22, mono: true },
      { key: 'qty', label: 'Qty', align: 'right', widthPct: 16, mono: true },
    ],
    rows: [
      {
        cells: {
          sl: 1,
          details: gp.materialDetails || 'Material / Vehicle Consignment',
          chassis: gp.chassisNumber || gp.referenceDispatch || '—',
          qty: gp.quantity,
        },
      },
    ],
    showCompanyStamp: true,
    signatures: [
      `Authorized By (${gp.authorizedBy || '—'})`,
      `Security Guard (${gp.securityVerifiedBy || 'Pending'})`,
      'Bearer / Receiver Sign',
    ],
  };
}

// ---------------------------------------------------------------------------
// 7. Stock Transfer Challan
// ---------------------------------------------------------------------------
export function buildStockTransferDocument(
  tr: StockTransfer,
  opts?: { companyLegalName?: string },
): PrintableDocument {
  return {
    id: `tr-${tr.id}`,
    docType: 'stock_transfer_challan',
    docTitle: 'Stock Transfer Challan',
    docNumber: tr.transferNumber,
    docDate: tr.transferDate,
    financialYear: computeIndianFinancialYear(tr.transferDate),
    status: tr.status,
    copyLabel: 'INTERNAL STOCK TRANSFER',
    allowCopySelector: true,
    orientation: 'portrait',
    filenamePrefix: 'NOVAN_STOCK_TRANSFER',
    party: {
      heading: 'Source Warehouse (Dispatched From)',
      name: tr.sourceWarehouseName || tr.sourceWarehouseId,
      lines: [`Warehouse ID: ${tr.sourceWarehouseId}`],
    },
    secondaryParty: {
      heading: 'Destination Warehouse (Received At)',
      name: tr.destinationWarehouseName || tr.destinationWarehouseId,
      lines: [`Warehouse ID: ${tr.destinationWarehouseId}`],
    },
    callout: tr.remarks ? { title: 'Transfer Remarks', body: tr.remarks } : undefined,
    columns: [
      { key: 'sl', label: '#', align: 'center', widthPct: 8 },
      { key: 'code', label: 'SKU / Code', align: 'left', widthPct: 22, mono: true },
      { key: 'name', label: 'Product / Component Description', align: 'left', widthPct: 50 },
      { key: 'qty', label: 'Transfer Qty', align: 'right', widthPct: 20, mono: true },
    ],
    rows: [
      {
        cells: {
          sl: 1,
          code: tr.productCode || '—',
          name: tr.productName,
          qty: tr.quantity,
        },
      },
    ],
    tableFooterCells: {
      sl: '',
      code: '',
      name: 'TOTAL TRANSFERRED QUANTITY',
      qty: String(tr.quantity),
    },
    showCompanyStamp: true,
    signatures: [
      'Dispatched By (Source Store)',
      'Carrier / Driver',
      `Received By (${opts?.companyLegalName || 'NOVAN MOTORS'})`,
    ],
  };
}

// ---------------------------------------------------------------------------
// 8, 9 & 10. Service Job Card, Service Inward Challan, Service Delivery Challan
// ---------------------------------------------------------------------------
export function buildServiceDocument(
  job: ServiceJob,
  variant: 'job_card' | 'inward' | 'delivery',
  opts?: { warehouseName?: string; companyLegalName?: string },
): PrintableDocument {
  const titleMap = {
    job_card: 'Service Job Card',
    inward: 'Service Inward Challan',
    delivery: 'Service Delivery Challan',
  };
  const prefixMap = {
    job_card: 'NOVAN_SERVICE_JOB_CARD',
    inward: 'NOVAN_SERVICE_INWARD_CHALLAN',
    delivery: 'NOVAN_SERVICE_DELIVERY_CHALLAN',
  };
  const docTypeMap: Record<'job_card' | 'inward' | 'delivery', PrintableDocType> = {
    job_card: 'service_job_card',
    inward: 'service_inward_challan',
    delivery: 'service_delivery_challan',
  };

  const partsRows: PrintableRow[] =
    job.sparePartsIssued.length > 0
      ? job.sparePartsIssued.map((sp, idx) => ({
          cells: {
            sl: idx + 1,
            part: sp.productName,
            qty: sp.quantity,
            rate: formatInrSymbol(sp.rate),
            amount: formatInrSymbol(sp.total),
          },
        }))
      : [];

  return {
    id: `svc-${variant}-${job.id}`,
    docType: docTypeMap[variant],
    docTitle: titleMap[variant],
    docNumber: job.jobCardNumber,
    docDate: job.serviceDate,
    financialYear: computeIndianFinancialYear(job.serviceDate),
    status: job.status,
    orientation: 'portrait',
    filenamePrefix: prefixMap[variant],
    party: {
      heading: 'Customer / Vehicle Owner',
      name: job.customerName,
      lines: [
        job.dealerName ? `Dealer: ${job.dealerName}` : '',
        opts?.warehouseName ? `Service Centre: ${opts.warehouseName}` : '',
      ].filter(Boolean),
      phone: job.customerPhone || undefined,
    },
    secondaryParty: {
      heading: 'Vehicle Particulars',
      name: job.vehicleModel || 'Electric Vehicle',
      lines: [
        `Reg / Vehicle No.: ${job.vehicleNumber || '—'}`,
        `Chassis No.: ${job.chassisNumber || '—'}`,
        `Motor No.: ${job.motorNumber || '—'}`,
        `Technician: ${job.technicianName || 'Unassigned'}`,
      ],
    },
    callout: {
      title: variant === 'inward' ? 'Customer Complaint & Inward Condition' : 'Reported Complaint / Work Scope',
      body: job.complaint || 'Routine inspection & servicing.',
      note: job.feedback ? `Remarks / Feedback: ${job.feedback}` : undefined,
    },
    columns: [
      { key: 'sl', label: '#', align: 'center', widthPct: 7 },
      { key: 'part', label: 'Spare Part / Service Item', align: 'left', widthPct: 48 },
      { key: 'qty', label: 'Qty', align: 'right', widthPct: 12, mono: true },
      { key: 'rate', label: 'Rate', align: 'right', widthPct: 16, mono: true },
      { key: 'amount', label: 'Amount', align: 'right', widthPct: 17, mono: true },
    ],
    rows: partsRows,
    emptyMessage:
      variant === 'inward'
        ? 'Vehicle received for diagnosis — spare parts pending inspection.'
        : 'No spare parts issued on this service job.',
    totals:
      variant === 'inward'
        ? undefined
        : [
            { label: 'Spare Parts Total', value: formatInrSymbol(job.partsTotal) },
            { label: 'Labour & Service Charges', value: formatInrSymbol(job.labourCharges) },
            { label: 'Grand Total', value: formatInrSymbol(job.grandTotal), bold: true, accent: true, dividerBefore: true },
          ],
    amountInWords: variant === 'inward' ? undefined : numberToIndianWords(job.grandTotal),
    showTerms: true,
    showCompanyStamp: variant !== 'inward',
    signatures:
      variant === 'inward'
        ? ['Customer Handover Sign', 'Service Advisor (Received)']
        : [
            'Customer Sign',
            `Technician (${job.technicianName || '—'})`,
            `Service Advisor (${opts?.companyLegalName || 'NOVAN MOTORS'})`,
          ],
  };
}

// ---------------------------------------------------------------------------
// 11, 12 & 13. Payment Voucher, Receipt Voucher, Expense Voucher
// ---------------------------------------------------------------------------
export function buildJournalVoucherDocument(
  entry: JournalEntry,
  opts?: { companyLegalName?: string },
): PrintableDocument {
  const docTypeMap: Record<JournalEntry['voucherType'], PrintableDocType> = {
    Payment: 'payment_voucher',
    Receipt: 'receipt_voucher',
    Expense: 'expense_voucher',
    Journal: 'payment_voucher',
    Sales: 'receipt_voucher',
    Purchase: 'payment_voucher',
    Contra: 'payment_voucher',
    Reversal: 'payment_voucher',
  };
  const prefixMap: Record<JournalEntry['voucherType'], string> = {
    Payment: 'NOVAN_PAYMENT_VOUCHER',
    Receipt: 'NOVAN_RECEIPT_VOUCHER',
    Expense: 'NOVAN_EXPENSE_VOUCHER',
    Journal: 'NOVAN_JOURNAL_VOUCHER',
    Sales: 'NOVAN_SALES_VOUCHER',
    Purchase: 'NOVAN_PURCHASE_VOUCHER',
    Contra: 'NOVAN_CONTRA_VOUCHER',
    Reversal: 'NOVAN_REVERSAL_VOUCHER',
  };

  return {
    id: `jv-${entry.id}`,
    docType: docTypeMap[entry.voucherType],
    docTitle: `${entry.voucherType} Voucher`,
    docNumber: entry.voucherNumber,
    docDate: entry.entryDate,
    financialYear: computeIndianFinancialYear(entry.entryDate),
    status: 'Posted',
    orientation: 'portrait',
    filenamePrefix: prefixMap[entry.voucherType],
    metaFields: [
      { label: 'Voucher Type', value: entry.voucherType },
      { label: 'Reference No.', value: entry.referenceNumber || '—', mono: true },
      { label: 'Reference Type', value: entry.referenceType || 'Manual Entry' },
    ],
    callout: {
      title: 'Narration',
      body: entry.narration || 'Accounting voucher entry.',
    },
    columns: [
      { key: 'sl', label: '#', align: 'center', widthPct: 7 },
      { key: 'code', label: 'A/C Code', align: 'left', widthPct: 16, mono: true },
      { key: 'head', label: 'Account Head / Particulars', align: 'left', widthPct: 43 },
      { key: 'debit', label: 'Debit', align: 'right', widthPct: 17, mono: true },
      { key: 'credit', label: 'Credit', align: 'right', widthPct: 17, mono: true },
    ],
    rows: entry.lines.map((l, idx) => ({
      cells: {
        sl: idx + 1,
        code: l.accountCode || '—',
        head: l.accountName,
        debit: l.debit > 0 ? formatInrSymbol(l.debit) : '—',
        credit: l.credit > 0 ? formatInrSymbol(l.credit) : '—',
      },
      subtext: l.narration,
      subtextColumnKey: 'head',
    })),
    tableFooterCells: {
      sl: '',
      code: '',
      head: 'TOTALS (BALANCED)',
      debit: formatInrSymbol(entry.totalDebit),
      credit: formatInrSymbol(entry.totalCredit),
    },
    totals: [
      { label: 'Total Debit', value: formatInrSymbol(entry.totalDebit), bold: true },
      { label: 'Total Credit', value: formatInrSymbol(entry.totalCredit), bold: true, accent: true, dividerBefore: true },
    ],
    amountInWords: numberToIndianWords(entry.totalDebit),
    showCompanyStamp: true,
    signatures: [
      'Prepared By',
      'Checked / Verified By',
      `Authorised Signatory (${opts?.companyLegalName || 'NOVAN MOTORS'})`,
    ],
  };
}

export function buildExpenseVoucherDocument(
  exp: ExpenseRecord,
  opts?: { branchName?: string; warehouseName?: string; companyLegalName?: string },
): PrintableDocument {
  return {
    id: `exp-${exp.id}`,
    docType: 'expense_voucher',
    docTitle: 'Expense / Payment Voucher',
    docNumber: exp.voucherNumber,
    docDate: exp.expenseDate,
    financialYear: computeIndianFinancialYear(exp.expenseDate),
    status: exp.status,
    orientation: 'portrait',
    filenamePrefix: 'NOVAN_EXPENSE_VOUCHER',
    metaFields: [
      { label: 'Expense Category', value: exp.category },
      { label: 'Payment Mode', value: exp.paymentMode },
      { label: 'Branch / Unit', value: opts?.branchName || exp.branchId || '—' },
      ...(opts?.warehouseName ? [{ label: 'Warehouse', value: opts.warehouseName }] : []),
      ...(exp.approvedBy ? [{ label: 'Approved By', value: exp.approvedBy }] : []),
    ],
    callout: {
      title: 'Expense Description / Particulars',
      body: exp.description || exp.category,
    },
    columns: [
      { key: 'sl', label: '#', align: 'center', widthPct: 8 },
      { key: 'cat', label: 'Category', align: 'left', widthPct: 28 },
      { key: 'desc', label: 'Description', align: 'left', widthPct: 38 },
      { key: 'amt', label: 'Amount', align: 'right', widthPct: 26, mono: true },
    ],
    rows: [
      {
        cells: {
          sl: 1,
          cat: exp.category,
          desc: exp.description,
          amt: formatInrSymbol(exp.amount),
        },
      },
      ...(exp.gstAmount > 0
        ? [
            {
              cells: {
                sl: 2,
                cat: 'Input GST',
                desc: 'GST Component on Expense Voucher',
                amt: formatInrSymbol(exp.gstAmount),
              },
            },
          ]
        : []),
    ],
    totals: [
      { label: 'Base Amount', value: formatInrSymbol(exp.amount) },
      { label: 'GST Amount', value: formatInrSymbol(exp.gstAmount) },
      { label: 'Total Paid / Payable', value: formatInrSymbol(exp.totalAmount), bold: true, accent: true, dividerBefore: true },
    ],
    amountInWords: numberToIndianWords(exp.totalAmount),
    showCompanyStamp: true,
    signatures: [
      'Prepared By',
      'Receiver Signature',
      `Approved By (${opts?.companyLegalName || 'NOVAN MOTORS'})`,
    ],
  };
}

// ---------------------------------------------------------------------------
// 14. Stock Journal
// ---------------------------------------------------------------------------
export function buildStockJournalDocument(
  movements: StockMovement[],
  opts?: { warehouses?: Warehouse[]; filterLabel?: string; companyLegalName?: string },
): PrintableDocument {
  const whName = (id: string) =>
    opts?.warehouses?.find((w) => w.id === id)?.name || id || '—';
  const totalQty = movements.reduce((s, m) => s + (Number(m.quantity) || 0), 0);

  return {
    id: `stock-journal-${Date.now()}`,
    docType: 'stock_journal',
    docTitle: 'Stock Journal Register',
    docNumber: `SJ-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`,
    docDate: new Date().toISOString().slice(0, 10),
    financialYear: computeIndianFinancialYear(),
    status: `${movements.length} Entries`,
    orientation: 'landscape',
    filenamePrefix: 'NOVAN_STOCK_JOURNAL',
    metaFields: [
      { label: 'Total Movements', value: String(movements.length), mono: true },
      { label: 'Total Units Moved', value: String(totalQty), mono: true },
      ...(opts?.filterLabel ? [{ label: 'Filter Applied', value: opts.filterLabel }] : []),
    ],
    columns: [
      { key: 'date', label: 'Date', align: 'left', widthPct: 10, mono: true },
      { key: 'type', label: 'Type', align: 'left', widthPct: 13 },
      { key: 'item', label: 'Product / SKU', align: 'left', widthPct: 24 },
      { key: 'src', label: 'Source WH', align: 'left', widthPct: 14 },
      { key: 'dst', label: 'Dest. WH', align: 'left', widthPct: 14 },
      { key: 'ref', label: 'Ref No.', align: 'left', widthPct: 13, mono: true },
      { key: 'qty', label: 'Qty', align: 'right', widthPct: 12, mono: true },
    ],
    rows: movements.map((m) => ({
      cells: {
        date: m.transactionDate || '—',
        type: m.transactionType.replace(/_/g, ' '),
        item: m.productName,
        src: m.sourceWarehouseId ? whName(m.sourceWarehouseId) : '—',
        dst: m.destinationWarehouseId ? whName(m.destinationWarehouseId) : '—',
        ref: m.referenceNumber || '—',
        qty: m.quantity,
      },
      subtext: m.productCode ? `SKU: ${m.productCode}${m.remarks ? ` · ${m.remarks}` : ''}` : m.remarks,
      subtextColumnKey: 'item',
    })),
    tableFooterCells: {
      date: '',
      type: '',
      item: 'TOTAL STOCK MOVEMENTS',
      src: '',
      dst: '',
      ref: `${movements.length} Entries`,
      qty: String(totalQty),
    },
    showCompanyStamp: true,
    signatures: [
      'Store Keeper',
      `Inventory Manager (${opts?.companyLegalName || 'NOVAN MOTORS'})`,
    ],
  };
}

// ---------------------------------------------------------------------------
// 15. Customer Ledger
// ---------------------------------------------------------------------------
export function buildCustomerLedgerDocument(
  customer: Customer,
  invoices: SalesInvoice[],
  opts?: { companyLegalName?: string },
): PrintableDocument {
  let running = Number(customer.openingBalance) || 0;
  const rows: PrintableRow[] = [
    {
      cells: {
        date: '—',
        ref: 'OPENING',
        desc: 'Opening Balance Brought Forward',
        debit: running >= 0 ? formatInrSymbol(running) : '—',
        credit: running < 0 ? formatInrSymbol(Math.abs(running)) : '—',
        balance: formatInrSymbol(running),
      },
      highlight: true,
    },
  ];

  const sorted = [...invoices].sort((a, b) => a.invoiceDate.localeCompare(b.invoiceDate));
  let totalDebit = running > 0 ? running : 0;
  let totalCredit = running < 0 ? Math.abs(running) : 0;

  for (const inv of sorted) {
    running = round2(running + (inv.grandTotal || 0));
    totalDebit += inv.grandTotal || 0;
    rows.push({
      cells: {
        date: inv.invoiceDate,
        ref: inv.invoiceNumber,
        desc: `${inv.invoiceType} (${inv.status})`,
        debit: formatInrSymbol(inv.grandTotal),
        credit: '—',
        balance: formatInrSymbol(running),
      },
    });
    if ((inv.amountPaid || 0) > 0) {
      running = round2(running - inv.amountPaid);
      totalCredit += inv.amountPaid;
      rows.push({
        cells: {
          date: inv.invoiceDate,
          ref: `RCPT/${inv.invoiceNumber}`,
          desc: 'Payment Received Against Invoice',
          debit: '—',
          credit: formatInrSymbol(inv.amountPaid),
          balance: formatInrSymbol(running),
        },
      });
    }
  }

  return {
    id: `cust-ledger-${customer.id}`,
    docType: 'customer_ledger',
    docTitle: 'Customer Account Ledger',
    docNumber: `LED-${customer.code}`,
    docDate: new Date().toISOString().slice(0, 10),
    financialYear: computeIndianFinancialYear(),
    status: customer.status === 'active' ? 'Active' : 'Inactive',
    orientation: 'portrait',
    filenamePrefix: 'NOVAN_CUSTOMER_LEDGER',
    party: {
      heading: 'Customer Account',
      name: customer.name,
      subtitle: `Code: ${customer.code}`,
      lines: [customer.billingAddress || ''],
      gstin: customer.gstin || undefined,
      phone: customer.phone || undefined,
      state: customer.state || undefined,
    },
    secondaryParty: {
      heading: 'Account Summary',
      name: `Closing Balance: ${formatInrSymbol(customer.currentBalance ?? running)}`,
      lines: [
        `Opening Balance: ${formatInrSymbol(customer.openingBalance)}`,
        `Credit Limit: ${formatInrSymbol(customer.creditLimit)}`,
        `Invoices Listed: ${sorted.length}`,
      ],
    },
    columns: [
      { key: 'date', label: 'Date', align: 'left', widthPct: 14, mono: true },
      { key: 'ref', label: 'Voucher / Inv No.', align: 'left', widthPct: 20, mono: true },
      { key: 'desc', label: 'Particulars', align: 'left', widthPct: 27 },
      { key: 'debit', label: 'Debit', align: 'right', widthPct: 13, mono: true },
      { key: 'credit', label: 'Credit', align: 'right', widthPct: 13, mono: true },
      { key: 'balance', label: 'Balance', align: 'right', widthPct: 13, mono: true },
    ],
    rows,
    tableFooterCells: {
      date: '',
      ref: '',
      desc: 'TOTALS',
      debit: formatInrSymbol(totalDebit),
      credit: formatInrSymbol(totalCredit),
      balance: formatInrSymbol(running),
    },
    totals: [
      { label: 'Total Billed (Debit)', value: formatInrSymbol(totalDebit) },
      { label: 'Total Received (Credit)', value: formatInrSymbol(totalCredit) },
      { label: 'Net Receivable Balance', value: formatInrSymbol(customer.currentBalance ?? running), bold: true, accent: true, dividerBefore: true },
    ],
    showBankDetails: true,
    showCompanyStamp: true,
    signatures: [
      'Customer Confirmation',
      `Accounts Dept. (${opts?.companyLegalName || 'NOVAN MOTORS'})`,
    ],
  };
}

// ---------------------------------------------------------------------------
// 16. Supplier Ledger
// ---------------------------------------------------------------------------
export function buildSupplierLedgerDocument(
  supplier: Supplier,
  pos: PurchaseOrder[],
  opts?: { companyLegalName?: string },
): PrintableDocument {
  let running = Number(supplier.openingBalance) || 0;
  const rows: PrintableRow[] = [
    {
      cells: {
        date: '—',
        ref: 'OPENING',
        desc: 'Opening Payable Balance Brought Forward',
        debit: '—',
        credit: formatInrSymbol(running),
        balance: formatInrSymbol(running),
      },
      highlight: true,
    },
  ];
  const sorted = [...pos].sort((a, b) => a.poDate.localeCompare(b.poDate));
  let totalCredit = running;

  for (const po of sorted) {
    running = round2(running + (po.grandTotal || 0));
    totalCredit += po.grandTotal || 0;
    rows.push({
      cells: {
        date: po.poDate,
        ref: po.poNumber,
        desc: `Purchase Order (${po.status})`,
        debit: '—',
        credit: formatInrSymbol(po.grandTotal),
        balance: formatInrSymbol(running),
      },
    });
  }

  return {
    id: `supp-ledger-${supplier.id}`,
    docType: 'supplier_ledger',
    docTitle: 'Supplier Account Ledger',
    docNumber: `SUP-${supplier.code}`,
    docDate: new Date().toISOString().slice(0, 10),
    financialYear: computeIndianFinancialYear(),
    status: supplier.status === 'active' ? 'Active' : 'Inactive',
    orientation: 'portrait',
    filenamePrefix: 'NOVAN_SUPPLIER_LEDGER',
    party: {
      heading: 'Supplier / Vendor',
      name: supplier.name,
      subtitle: `Code: ${supplier.code}${supplier.isImportSupplier ? ' · Import Vendor' : ''}`,
      lines: [supplier.address || ''],
      gstin: supplier.gstin || undefined,
      pan: supplier.pan || undefined,
      phone: supplier.phone || undefined,
      state: supplier.state || undefined,
    },
    secondaryParty: {
      heading: 'Payable Summary',
      name: `Payable: ${formatInrSymbol(supplier.payableAmount ?? running)}`,
      lines: [
        `Payment Terms: ${supplier.paymentTerms || '—'}`,
        `Opening Balance: ${formatInrSymbol(supplier.openingBalance)}`,
        supplier.bankName ? `Vendor Bank: ${supplier.bankName} (${supplier.bankIfsc || ''})` : '',
      ].filter(Boolean),
    },
    columns: [
      { key: 'date', label: 'Date', align: 'left', widthPct: 14, mono: true },
      { key: 'ref', label: 'PO / Ref No.', align: 'left', widthPct: 20, mono: true },
      { key: 'desc', label: 'Particulars', align: 'left', widthPct: 27 },
      { key: 'debit', label: 'Paid (Dr)', align: 'right', widthPct: 13, mono: true },
      { key: 'credit', label: 'Billed (Cr)', align: 'right', widthPct: 13, mono: true },
      { key: 'balance', label: 'Balance', align: 'right', widthPct: 13, mono: true },
    ],
    rows,
    tableFooterCells: {
      date: '',
      ref: '',
      desc: 'TOTALS',
      debit: formatInrSymbol(0),
      credit: formatInrSymbol(totalCredit),
      balance: formatInrSymbol(supplier.payableAmount ?? running),
    },
    totals: [
      { label: 'Total Orders / Bills', value: formatInrSymbol(totalCredit) },
      { label: 'Current Payable Balance', value: formatInrSymbol(supplier.payableAmount ?? running), bold: true, accent: true, dividerBefore: true },
    ],
    showCompanyStamp: true,
    signatures: [
      'Supplier Confirmation',
      `Accounts Dept. (${opts?.companyLegalName || 'NOVAN MOTORS'})`,
    ],
  };
}

// ---------------------------------------------------------------------------
// 17. Dealer Statement
// ---------------------------------------------------------------------------
export function buildDealerStatementDocument(
  dealer: Dealer,
  invoices: SalesInvoice[],
  opts?: { companyLegalName?: string },
): PrintableDocument {
  let running = Number(dealer.openingBalance) || 0;
  let totalInvoiced = 0;
  let totalPaid = 0;

  const rows: PrintableRow[] = [
    {
      cells: {
        date: '—',
        ref: 'OPENING',
        desc: 'Opening Dealer Balance',
        billed: running > 0 ? formatInrSymbol(running) : '—',
        paid: '—',
        due: formatInrSymbol(running),
      },
      highlight: true,
    },
  ];

  const sorted = [...invoices].sort((a, b) => a.invoiceDate.localeCompare(b.invoiceDate));
  for (const inv of sorted) {
    totalInvoiced += inv.grandTotal || 0;
    totalPaid += inv.amountPaid || 0;
    running = round2(running + (inv.grandTotal || 0) - (inv.amountPaid || 0));
    rows.push({
      cells: {
        date: inv.invoiceDate,
        ref: inv.invoiceNumber,
        desc: `${inv.invoiceType} · ${inv.status}`,
        billed: formatInrSymbol(inv.grandTotal),
        paid: formatInrSymbol(inv.amountPaid),
        due: formatInrSymbol(inv.balanceDue),
      },
      subtext: inv.allocatedSerialIds?.length ? `Chassis: ${inv.allocatedSerialIds.join(', ')}` : undefined,
      subtextColumnKey: 'desc',
    });
  }

  return {
    id: `dealer-stmt-${dealer.id}`,
    docType: 'dealer_statement',
    docTitle: 'Dealer Statement of Account',
    docNumber: `STMT-${dealer.code}`,
    docDate: new Date().toISOString().slice(0, 10),
    financialYear: computeIndianFinancialYear(),
    status: dealer.status === 'active' ? 'Active' : 'Inactive',
    orientation: 'portrait',
    filenamePrefix: 'NOVAN_DEALER_STATEMENT',
    party: {
      heading: 'Authorized Dealer',
      name: dealer.name,
      subtitle: `Code: ${dealer.code}${dealer.contactPerson ? ` · Attn: ${dealer.contactPerson}` : ''}`,
      lines: [dealer.address || ''],
      gstin: dealer.gstin || undefined,
      phone: dealer.phone || undefined,
      state: dealer.state || undefined,
    },
    secondaryParty: {
      heading: 'Credit & Exposure Snapshot',
      name: `Outstanding: ${formatInrSymbol(dealer.outstandingAmount ?? running)}`,
      lines: [
        `Credit Limit: ${formatInrSymbol(dealer.creditLimit)}`,
        `Available Credit: ${formatInrSymbol(Math.max(0, (dealer.creditLimit || 0) - (dealer.outstandingAmount || 0)))}`,
        `Total Invoices: ${sorted.length}`,
      ],
    },
    columns: [
      { key: 'date', label: 'Date', align: 'left', widthPct: 13, mono: true },
      { key: 'ref', label: 'Invoice No.', align: 'left', widthPct: 19, mono: true },
      { key: 'desc', label: 'Particulars', align: 'left', widthPct: 29 },
      { key: 'billed', label: 'Billed', align: 'right', widthPct: 13, mono: true },
      { key: 'paid', label: 'Received', align: 'right', widthPct: 13, mono: true },
      { key: 'due', label: 'Balance Due', align: 'right', widthPct: 13, mono: true },
    ],
    rows,
    tableFooterCells: {
      date: '',
      ref: '',
      desc: 'STATEMENT TOTALS',
      billed: formatInrSymbol(totalInvoiced),
      paid: formatInrSymbol(totalPaid),
      due: formatInrSymbol(dealer.outstandingAmount ?? running),
    },
    totals: [
      { label: 'Opening Balance', value: formatInrSymbol(dealer.openingBalance) },
      { label: 'Total Invoiced', value: formatInrSymbol(totalInvoiced) },
      { label: 'Total Receipts', value: formatInrSymbol(totalPaid) },
      { label: 'Net Outstanding', value: formatInrSymbol(dealer.outstandingAmount ?? running), bold: true, accent: true, dividerBefore: true },
    ],
    amountInWords: numberToIndianWords(Math.max(0, dealer.outstandingAmount ?? running)),
    showBankDetails: true,
    showCompanyStamp: true,
    signatures: [
      'Dealer Authorised Sign',
      `For ${opts?.companyLegalName || 'NOVAN MOTORS'} (Accounts)`,
    ],
  };
}

export function lookupBranchName(branches: Branch[], branchId?: string): string {
  if (!branchId) return '';
  return branches.find((b) => b.id === branchId)?.name || branchId;
}

export function lookupWarehouseName(warehouses: Warehouse[], warehouseId?: string): string {
  if (!warehouseId) return '';
  return warehouses.find((w) => w.id === warehouseId)?.name || warehouseId;
}

// ---------------------------------------------------------------------------
// 18. Centralized Payment Request & Payment Voucher Print Adapters
// ---------------------------------------------------------------------------
export function buildPaymentVoucherRecordDocument(
  voucher: {
    id: string;
    voucherNumber: string;
    voucherDate: string;
    requestNumber: string;
    payeeType: string;
    payeeName: string;
    departmentName: string;
    category: string;
    subcategory: string;
    amount: number;
    paymentMode: string;
    bankOrCashAccount: string;
    utrOrReference: string;
    chequeNumber?: string;
    narration: string;
    preparedBy: string;
    approvedBy: string;
    status: string;
  },
  opts?: { branchName?: string; companyLegalName?: string },
): PrintableDocument {
  return {
    id: `pvch-${voucher.id}`,
    docType: 'payment_voucher',
    docTitle: 'Payment Voucher',
    docNumber: voucher.voucherNumber,
    docDate: voucher.voucherDate,
    financialYear: computeIndianFinancialYear(voucher.voucherDate),
    status: voucher.status,
    orientation: 'portrait',
    filenamePrefix: 'NOVAN_PAYMENT_VOUCHER',
    party: {
      heading: `Paid To (${voucher.payeeType})`,
      name: voucher.payeeName,
      lines: [
        `Department: ${voucher.departmentName}`,
        `Category: ${voucher.category}${voucher.subcategory ? ` / ${voucher.subcategory}` : ''}`,
      ],
    },
    secondaryParty: {
      heading: 'Payment Execution Details',
      name: voucher.paymentMode,
      lines: [
        `Account: ${voucher.bankOrCashAccount}`,
        voucher.utrOrReference ? `UTR / Tx Ref: ${voucher.utrOrReference}` : '',
        voucher.chequeNumber ? `Cheque No.: ${voucher.chequeNumber}` : '',
        `Request Ref: ${voucher.requestNumber}`,
        opts?.branchName ? `Branch: ${opts.branchName}` : '',
      ].filter(Boolean),
    },
    callout: {
      title: 'Narration / Particulars',
      body: voucher.narration || `Payment settled against ${voucher.requestNumber}.`,
    },
    columns: [
      { key: 'sl', label: '#', align: 'center', widthPct: 8 },
      { key: 'cat', label: 'Head / Category', align: 'left', widthPct: 30 },
      { key: 'desc', label: 'Particulars', align: 'left', widthPct: 40 },
      { key: 'amt', label: 'Amount', align: 'right', widthPct: 22, mono: true },
    ],
    rows: [
      {
        cells: {
          sl: 1,
          cat: voucher.category,
          desc: `${voucher.subcategory || 'Payment'} — Ref ${voucher.requestNumber}`,
          amt: formatInrSymbol(voucher.amount),
        },
      },
    ],
    totals: [
      {
        label: 'Net Amount Paid',
        value: formatInrSymbol(voucher.amount),
        bold: true,
        accent: true,
        dividerBefore: true,
      },
    ],
    amountInWords: numberToIndianWords(voucher.amount),
    showCompanyStamp: true,
    signatures: [
      `Prepared By (${voucher.preparedBy || 'Accounts'})`,
      `Approved By (${voucher.approvedBy || 'Admin'})`,
      'Receiver Signature',
    ],
  };
}

export function buildPaymentRequestDocument(
  req: {
    id: string;
    requestNumber: string;
    requestDate: string;
    departmentName: string;
    requestKind: string;
    purchasePaymentType?: string;
    requesterName: string;
    category: string;
    subcategory: string;
    payeeType: string;
    payeeName: string;
    relatedPoNumber?: string;
    relatedGrnNumber?: string;
    relatedInvoiceNumber?: string;
    description: string;
    requestedAmount: number;
    gstAmount: number;
    totalAmount: number;
    approvedAmount: number;
    paidAmount: number;
    remainingAmount: number;
    priority: string;
    preferredPaymentMethod: string;
    requiredPaymentDate: string;
    status: string;
    reason: string;
    items: Array<{ description: string; quantity: number; unitRate: number; gstAmount: number; totalAmount: number }>;
    invoiceRefs: Array<{ supplierInvoiceNumber: string; invoiceDate: string; invoiceAmount: number; previousPaidAmount: number; requestedAmount: number }>;
    deptVerifiedByName?: string;
    adminApprovedByName?: string;
    rejectionReason?: string;
  },
  opts?: { branchName?: string; companyLegalName?: string },
): PrintableDocument {
  const isPurchase = req.requestKind === 'PURCHASE' && req.invoiceRefs.length > 0;
  const rows: PrintableRow[] = isPurchase
    ? req.invoiceRefs.map((r, i) => ({
        cells: {
          sl: i + 1,
          particulars: `Bill ${r.supplierInvoiceNumber} (${r.invoiceDate})`,
          info: `Bill ${formatInrSymbol(r.invoiceAmount)} / Paid ${formatInrSymbol(r.previousPaidAmount)}`,
          amt: formatInrSymbol(r.requestedAmount),
        },
      }))
    : req.items.length > 0
      ? req.items.map((it, i) => ({
          cells: {
            sl: i + 1,
            particulars: it.description || req.subcategory || req.category,
            info: `${it.quantity} × ${formatInrSymbol(it.unitRate)}${it.gstAmount ? ` + GST ${formatInrSymbol(it.gstAmount)}` : ''}`,
            amt: formatInrSymbol(it.totalAmount),
          },
        }))
      : [
          {
            cells: {
              sl: 1,
              particulars: req.description || req.category,
              info: `${req.category}${req.subcategory ? ` / ${req.subcategory}` : ''}`,
              amt: formatInrSymbol(req.totalAmount),
            },
          },
        ];

  const auditTrail: PrintableDocument['auditTrail'] = [
    { label: 'Requested By', value: `${req.requesterName} (${req.departmentName})` },
  ];
  if (req.deptVerifiedByName) auditTrail.push({ label: 'Dept Verified By', value: req.deptVerifiedByName, tone: 'success' });
  if (req.adminApprovedByName) auditTrail.push({ label: 'Admin Approved By', value: req.adminApprovedByName, tone: 'success' });
  if (req.rejectionReason) auditTrail.push({ label: 'Rejection Reason', value: req.rejectionReason, tone: 'danger' });

  return {
    id: `pr-${req.id}`,
    docType: 'expense_voucher',
    docTitle: req.requestKind === 'PURCHASE' ? 'Purchase Payment Request' : 'Department Payment Request',
    docNumber: req.requestNumber,
    docDate: req.requestDate,
    financialYear: computeIndianFinancialYear(req.requestDate),
    status: req.status,
    orientation: 'portrait',
    filenamePrefix: 'NOVAN_PAYMENT_REQUEST',
    party: {
      heading: `Payee (${req.payeeType})`,
      name: req.payeeName,
      lines: [
        `Department: ${req.departmentName}`,
        req.purchasePaymentType ? `Type: ${req.purchasePaymentType}` : `Category: ${req.category} / ${req.subcategory}`,
      ],
    },
    secondaryParty: {
      heading: 'Workflow & Reference',
      name: `Priority: ${req.priority}`,
      lines: [
        `Required By: ${req.requiredPaymentDate}`,
        `Method: ${req.preferredPaymentMethod}`,
        opts?.branchName ? `Branch: ${opts.branchName}` : '',
        req.relatedPoNumber ? `PO: ${req.relatedPoNumber}` : '',
        req.relatedGrnNumber ? `GRN: ${req.relatedGrnNumber}` : '',
      ].filter(Boolean),
    },
    callout: req.reason || req.description ? { title: 'Purpose / Justification', body: req.reason || req.description } : undefined,
    columns: [
      { key: 'sl', label: '#', align: 'center', widthPct: 8 },
      { key: 'particulars', label: 'Particulars / Invoice', align: 'left', widthPct: 40 },
      { key: 'info', label: 'Details', align: 'left', widthPct: 30 },
      { key: 'amt', label: 'Requested', align: 'right', widthPct: 22, mono: true },
    ],
    rows,
    totals: [
      { label: 'Base Requested', value: formatInrSymbol(req.requestedAmount) },
      { label: 'GST Amount', value: formatInrSymbol(req.gstAmount) },
      { label: 'Total Requested', value: formatInrSymbol(req.totalAmount), bold: true },
      ...(req.approvedAmount > 0 ? [{ label: 'Approved Amount', value: formatInrSymbol(req.approvedAmount), bold: true }] : []),
      { label: 'Paid Amount', value: formatInrSymbol(req.paidAmount) },
      { label: 'Remaining Balance', value: formatInrSymbol(req.remainingAmount), bold: true, accent: true, dividerBefore: true },
    ],
    amountInWords: numberToIndianWords(req.approvedAmount > 0 ? req.approvedAmount : req.totalAmount),
    auditTrail,
    showCompanyStamp: true,
    signatures: [
      `Requester (${req.requesterName})`,
      `Dept / Admin Approval`,
      `Accounts (${opts?.companyLegalName || 'NOVAN MOTORS'})`,
    ],
  };
}

export function buildTabularReportDocument(params: {
  id: string;
  title: string;
  subtitle?: string;
  filenamePrefix: string;
  orientation?: 'portrait' | 'landscape';
  metaFields?: PrintableMetaField[];
  columns: PrintableDocument['columns'];
  rows: PrintableRow[];
  tableFooterCells?: Record<string, string>;
  totals?: PrintableTotalLine[];
  companyLegalName?: string;
}): PrintableDocument {
  const today = new Date().toISOString().slice(0, 10);
  return {
    id: params.id,
    docType: 'report',
    docTitle: params.title,
    docSubtitle: params.subtitle,
    docNumber: `RPT-${today.replace(/-/g, '')}`,
    docDate: today,
    financialYear: computeIndianFinancialYear(today),
    status: `${params.rows.length} Rows`,
    orientation: params.orientation ?? 'landscape',
    filenamePrefix: params.filenamePrefix,
    metaFields: params.metaFields,
    columns: params.columns,
    rows: params.rows,
    tableFooterCells: params.tableFooterCells,
    totals: params.totals,
    showCompanyStamp: true,
    signatures: [
      'Prepared By',
      `Verified By (${params.companyLegalName || 'NOVAN MOTORS'})`,
    ],
  };
}

// ---------------------------------------------------------------------------
// 19. Vehicle Model Configuration Sheet
// ---------------------------------------------------------------------------
export function buildVehicleModelConfigDocument(
  model: VehicleModel,
  opts: {
    colours: ColourOption[];
    batteries: BatteryMaster[];
    chargers: ChargerMaster[];
    boms: BillOfMaterials[];
    companyLegalName?: string;
  },
): PrintableDocument {
  const today = new Date().toISOString().slice(0, 10);
  const cfg = model.config;
  const colourMap = new Map(opts.colours.map((c) => [c.id, c]));
  const batteryMap = new Map(opts.batteries.map((b) => [b.id, b]));
  const chargerMap = new Map(opts.chargers.map((ch) => [ch.id, ch]));
  const linkedBom = cfg?.approvedBomId
    ? opts.boms.find((b) => b.id === cfg.approvedBomId)
    : undefined;

  const assignedColours = (cfg?.colourIds ?? [])
    .map((id) => colourMap.get(id))
    .filter((c): c is ColourOption => Boolean(c));
  const assignedBatteries = (cfg?.batteryIds ?? [])
    .map((id) => batteryMap.get(id))
    .filter((b): b is BatteryMaster => Boolean(b));
  const assignedChargers = (cfg?.chargerIds ?? [])
    .map((id) => chargerMap.get(id))
    .filter((ch): ch is ChargerMaster => Boolean(ch));

  const rows: PrintableRow[] = [];
  let sl = 1;

  for (const c of assignedColours) {
    rows.push({
      cells: {
        sl: sl++,
        group: 'Colour',
        code: c.colourCode,
        spec: `${c.colourName} (${c.hexCode})`,
        role: c.id === cfg?.defaultColourId ? 'Default' : 'Optional',
        gst: '-',
      },
      subtext: c.description || undefined,
      subtextColumnKey: 'spec',
    });
  }

  for (const b of assignedBatteries) {
    rows.push({
      cells: {
        sl: sl++,
        group: 'Battery',
        code: b.batteryCode,
        spec: `${b.batteryName} | ${b.chemistry} | ${b.voltage} ${b.capacityAh}Ah | ${b.quantityPerVehicle} qty/EV`,
        role: b.id === cfg?.defaultBatteryId ? 'Default' : 'Compatible',
        gst: `${b.hsnCode || '-'} / ${b.gstRate}%`,
      },
      subtext: `Brand: ${b.brand || '-'} | Warranty: ${b.warrantyMonths} mo | Sell: ${formatInrSymbol(b.sellingPrice)}`,
      subtextColumnKey: 'spec',
    });
  }

  for (const ch of assignedChargers) {
    rows.push({
      cells: {
        sl: sl++,
        group: 'Charger',
        code: ch.chargerCode,
        spec: `${ch.chargerName} | ${ch.inputVoltage} -> ${ch.outputVoltage} ${ch.outputCurrentAmp}A`,
        role: ch.id === cfg?.defaultChargerId ? 'Default' : 'Compatible',
        gst: `${ch.hsnCode || '-'} / ${ch.gstRate}%`,
      },
      subtext: `Compat: ${ch.compatibleBatteryType} | Connector: ${ch.connectorType || '-'} | Warranty: ${ch.warrantyMonths} mo`,
      subtextColumnKey: 'spec',
    });
  }

  return {
    id: `vl-cfg-${model.id}`,
    docType: 'report',
    docTitle: 'Vehicle Model Configuration Sheet',
    docSubtitle: `${model.modelCode} · ${model.modelName}`,
    docNumber: model.modelCode,
    docDate: today,
    financialYear: computeIndianFinancialYear(today),
    status: model.status.toUpperCase(),
    orientation: 'portrait',
    filenamePrefix: 'NOVAN_MODEL_CONFIG',
    metaFields: [
      { label: 'Category', value: model.category || '-' },
      { label: 'Vehicle Type', value: model.vehicleType || '-' },
      { label: 'Brand', value: model.brand || 'NOVAN MOTORS' },
      { label: 'Capacity', value: model.seatingOrLoadCapacity || '-' },
      { label: 'Motor', value: `${model.motorWatt || 0}W ${model.motorType || ''}`.trim() },
      { label: 'Controller', value: model.controllerSpec || '-' },
      { label: 'Approved BOM', value: linkedBom ? `${linkedBom.bomCode} (${linkedBom.revision})` : cfg?.approvedBomVersion || 'Not Linked', mono: true },
      { label: 'HSN / GST', value: `${cfg?.hsnCode || model.hsnCode || '-'} · ${cfg?.gstRate ?? model.gstRate ?? 0}%`, mono: true },
    ],
    callout: {
      title: 'Warranty Policy & Technical Summary',
      body: cfg?.warrantyPolicy || model.warrantyPolicy || 'Standard NOVAN MOTORS EV Warranty Policy applies.',
      note: model.description || undefined,
    },
    columns: [
      { key: 'sl', label: '#', align: 'center', widthPct: 6 },
      { key: 'group', label: 'Type', align: 'left', widthPct: 12 },
      { key: 'code', label: 'Code', align: 'left', widthPct: 14, mono: true },
      { key: 'spec', label: 'Specification / Name', align: 'left', widthPct: 40 },
      { key: 'role', label: 'Option', align: 'center', widthPct: 12 },
      { key: 'gst', label: 'HSN / GST', align: 'right', widthPct: 16, mono: true },
    ],
    rows,
    totals: [
      { label: 'Standard Purchase Price', value: formatInrSymbol(model.standardPurchasePrice) },
      { label: 'Standard Selling Price', value: formatInrSymbol(model.standardSellingPrice), bold: true, accent: true },
      { label: 'Assigned Variants', value: `${assignedColours.length} Colours · ${assignedBatteries.length} Batteries · ${assignedChargers.length} Chargers` },
    ],
    emptyMessage: 'No colours, batteries, or chargers have been assigned to this vehicle model yet.',
    showCompanyStamp: true,
    signatures: [
      'Product Engineering',
      `Approved By (${opts.companyLegalName || 'NOVAN MOTORS'})`,
    ],
  };
}

// ---------------------------------------------------------------------------
// 20. Import Shipment Landed Cost Sheet
// ---------------------------------------------------------------------------
export function buildImportShipmentDocument(
  shipment: ImportShipment,
  opts?: { warehouseName?: string; companyLegalName?: string },
): PrintableDocument {
  const rows: PrintableRow[] = shipment.items.map((it, idx) => ({
    cells: {
      sl: idx + 1,
      item: it.productName,
      qty: it.quantity,
      fxRate: `${shipment.currency} ${it.foreignUnitPrice.toFixed(2)}`,
      landedUnit: formatInrSymbol(it.landedUnitCostInr),
      landedTotal: formatInrSymbol(round2(it.landedUnitCostInr * it.quantity)),
    },
  }));

  const extraCosts = round2(
    (shipment.freightCostInr || 0) +
      (shipment.insuranceCostInr || 0) +
      (shipment.customsDutyInr || 0) +
      (shipment.portClearingInr || 0),
  );
  const fobInr = round2(Math.max(0, (shipment.totalLandedCostInr || 0) - extraCosts));

  return {
    id: `imp-${shipment.id}`,
    docType: 'purchase_invoice',
    docTitle: 'Import Landed Cost Sheet',
    docSubtitle: `${shipment.countryOfOrigin} · ${shipment.portOfDischarge}`,
    docNumber: shipment.shipmentNumber,
    docDate: shipment.etaDate || new Date().toISOString().slice(0, 10),
    financialYear: computeIndianFinancialYear(shipment.etaDate),
    status: shipment.status,
    orientation: 'portrait',
    filenamePrefix: 'NOVAN_IMPORT_COST_SHEET',
    party: {
      heading: 'Foreign Supplier & Origin',
      name: shipment.supplierName,
      lines: [
        `Country of Origin: ${shipment.countryOfOrigin}`,
        shipment.portOfLoading ? `Port of Loading: ${shipment.portOfLoading}` : '',
        `Port of Discharge: ${shipment.portOfDischarge}`,
        opts?.warehouseName ? `Destination Warehouse: ${opts.warehouseName}` : '',
      ].filter(Boolean),
    },
    secondaryParty: {
      heading: 'Shipping & Customs References',
      name: shipment.containerNumber ? `Container: ${shipment.containerNumber}` : 'Container Pending',
      lines: [
        `BL No: ${shipment.billOfLadingNo || '-'}`,
        `BOE No: ${shipment.billOfEntryNo || '-'}`,
        `Commercial Inv: ${shipment.commercialInvoiceNo || '-'}`,
        `Proforma Inv: ${shipment.proformaInvoiceNo || '-'}`,
        `FX Rate: 1 ${shipment.currency} = ${formatInrSymbol(shipment.exchangeRate)}`,
      ],
    },
    metaFields: [
      { label: 'Shipping Line', value: shipment.shippingLine || '-' },
      { label: 'Packing List', value: shipment.packingListNo || '-', mono: true },
      { label: 'ETA Date', value: shipment.etaDate || '-', mono: true },
      { label: 'Arrival Date', value: shipment.actualArrivalDate || 'Pending', mono: true },
      { label: 'Allocation Basis', value: shipment.allocationBasis === 'quantity' ? 'By Quantity' : 'By Value' },
    ],
    columns: [
      { key: 'sl', label: '#', align: 'center', widthPct: 6 },
      { key: 'item', label: 'Imported Component / SKU', align: 'left', widthPct: 38 },
      { key: 'qty', label: 'Qty', align: 'right', widthPct: 10, mono: true },
      { key: 'fxRate', label: `Unit (${shipment.currency})`, align: 'right', widthPct: 14, mono: true },
      { key: 'landedUnit', label: 'Landed Unit', align: 'right', widthPct: 16, mono: true },
      { key: 'landedTotal', label: 'Total Landed', align: 'right', widthPct: 16, mono: true },
    ],
    rows,
    totals: [
      { label: 'Base Material Value (INR)', value: formatInrSymbol(fobInr) },
      { label: 'Freight Charges', value: formatInrSymbol(shipment.freightCostInr) },
      { label: 'Transit Insurance', value: formatInrSymbol(shipment.insuranceCostInr) },
      { label: 'Customs Duty', value: formatInrSymbol(shipment.customsDutyInr) },
      { label: 'Port Clearing & Handling', value: formatInrSymbol(shipment.portClearingInr) },
      {
        label: 'Total Landed Cost (INR)',
        value: formatInrSymbol(shipment.totalLandedCostInr),
        bold: true,
        accent: true,
        dividerBefore: true,
      },
    ],
    amountInWords: numberToIndianWords(shipment.totalLandedCostInr || 0),
    showCompanyStamp: true,
    signatures: [
      'Import / Logistics Officer',
      'Accounts Verification',
      `Authorized Signatory (${opts?.companyLegalName || 'NOVAN MOTORS'})`,
    ],
  };
}

// ---------------------------------------------------------------------------
// 21. Production Order Sheet
// ---------------------------------------------------------------------------
export function buildProductionOrderDocument(
  order: ProductionOrder,
  serials: VehicleSerial[],
  opts?: { branchName?: string; warehouseName?: string; bomCode?: string; companyLegalName?: string },
): PrintableDocument {
  const orderSerials = serials.filter((s) => s.productionOrderId === order.id);
  const rows: PrintableRow[] = orderSerials.map((s, idx) => ({
    cells: {
      sl: idx + 1,
      vehicleNo: s.vehicleNumber,
      chassisNo: s.chassisNumber,
      motorNo: s.motorNumber || '-',
      batteryNo: s.batteryNumber || '-',
      qc: s.qcStatus,
      stage: s.lifecycleStatus,
    },
    subtext: s.controllerNumber ? `Controller: ${s.controllerNumber}` : undefined,
    subtextColumnKey: 'motorNo',
  }));

  return {
    id: `prd-${order.id}`,
    docType: 'report',
    docTitle: 'Production Order Sheet',
    docSubtitle: `${order.vehicleModel} (${order.colour})`,
    docNumber: order.orderNumber,
    docDate: order.productionDate,
    financialYear: computeIndianFinancialYear(order.productionDate),
    status: order.status,
    orientation: 'portrait',
    filenamePrefix: 'NOVAN_PRODUCTION_ORDER',
    metaFields: [
      { label: 'Model / Colour', value: `${order.vehicleModel} (${order.colour})` },
      { label: 'BOM Reference', value: opts?.bomCode || order.bomId || '-', mono: true },
      { label: 'Branch', value: opts?.branchName || '-' },
      { label: 'Assembly WH', value: opts?.warehouseName || '-' },
      { label: 'Planned Qty', value: String(order.plannedQuantity), mono: true },
      { label: 'Completed Qty', value: String(order.completedQuantity), mono: true },
      { label: 'Assembly Operator', value: order.assemblyOperator || '-' },
      { label: 'Registered Serials', value: String(orderSerials.length), mono: true },
    ],
    callout: order.remarks ? { title: 'Production Remarks', body: order.remarks } : undefined,
    columns: [
      { key: 'sl', label: '#', align: 'center', widthPct: 6 },
      { key: 'vehicleNo', label: 'Vehicle No.', align: 'left', widthPct: 16, mono: true },
      { key: 'chassisNo', label: 'Chassis No.', align: 'left', widthPct: 22, mono: true },
      { key: 'motorNo', label: 'Motor / Ctrl', align: 'left', widthPct: 20, mono: true },
      { key: 'batteryNo', label: 'Battery No.', align: 'left', widthPct: 16, mono: true },
      { key: 'qc', label: 'QC', align: 'center', widthPct: 10 },
      { key: 'stage', label: 'Status', align: 'right', widthPct: 10 },
    ],
    rows,
    totals: [
      { label: 'Material Cost (BOM)', value: formatInrSymbol(order.totalMaterialCost) },
      { label: 'Labour & Overhead', value: formatInrSymbol(order.labourOverheadCost) },
      {
        label: 'Total Production Cost',
        value: formatInrSymbol(round2(order.totalMaterialCost + order.labourOverheadCost)),
        bold: true,
        dividerBefore: true,
      },
      { label: 'Unit Production Cost', value: formatInrSymbol(order.unitProductionCost), bold: true, accent: true },
    ],
    emptyMessage: 'No chassis or motor serial numbers have been registered for this production order yet.',
    showCompanyStamp: true,
    signatures: [
      'Assembly Supervisor',
      'Store Manager',
      `Plant Manager (${opts?.companyLegalName || 'NOVAN MOTORS'})`,
    ],
  };
}

// ---------------------------------------------------------------------------
// 22. Quality Control Inspection Certificate
// ---------------------------------------------------------------------------
export function buildQualityCheckDocument(
  qc: QualityCheck,
  opts?: { companyLegalName?: string },
): PrintableDocument {
  const rows: PrintableRow[] = (qc.checklistResults || []).map((c, idx) => ({
    cells: {
      sl: idx + 1,
      param: c.item,
      result: c.passed ? 'PASS' : 'FAIL',
    },
  }));
  const passedCount = (qc.checklistResults || []).filter((c) => c.passed).length;
  const totalCount = (qc.checklistResults || []).length;

  return {
    id: `qc-${qc.id}`,
    docType: 'report',
    docTitle: 'QC Inspection Certificate',
    docSubtitle: `${qc.stage} · ${qc.testResult}`,
    docNumber: qc.inspectionNumber,
    docDate: qc.inspectionDate,
    financialYear: computeIndianFinancialYear(qc.inspectionDate),
    status: qc.testResult,
    orientation: 'portrait',
    filenamePrefix: 'NOVAN_QC_CERTIFICATE',
    metaFields: [
      { label: 'Chassis Number', value: qc.chassisNumber, mono: true },
      { label: 'Vehicle Number', value: qc.vehicleNumber, mono: true },
      { label: 'Vehicle Model', value: qc.vehicleModel },
      { label: 'Inspection Stage', value: qc.stage },
      { label: 'Inspector', value: qc.inspector || '-' },
      { label: 'Checklist Score', value: `${passedCount} / ${totalCount} Passed`, mono: true },
    ],
    callout:
      qc.defects || qc.correctiveAction || qc.remarks
        ? {
            title: 'Defects, Corrective Action & Remarks',
            body: [
              qc.defects ? `Defects Observed: ${qc.defects}` : '',
              qc.correctiveAction ? `Corrective Action: ${qc.correctiveAction}` : '',
              qc.remarks ? `Remarks: ${qc.remarks}` : '',
            ]
              .filter(Boolean)
              .join(' | '),
          }
        : undefined,
    columns: [
      { key: 'sl', label: '#', align: 'center', widthPct: 8 },
      { key: 'param', label: 'Inspection Parameter', align: 'left', widthPct: 72 },
      { key: 'result', label: 'Status', align: 'center', widthPct: 20, mono: true },
    ],
    rows,
    totals: [
      { label: 'Checks Passed', value: `${passedCount} / ${totalCount}` },
      { label: 'Final QC Decision', value: qc.testResult.toUpperCase(), bold: true, accent: true },
    ],
    qrValue: `NOVAN-QC|${qc.inspectionNumber}|${qc.chassisNumber}|${qc.testResult}|${qc.inspectionDate}`,
    qrLabel: 'Scan to Verify QC',
    showCompanyStamp: true,
    signatures: [
      `QC Inspector (${qc.inspector || 'Inspector'})`,
      `QA Manager (${opts?.companyLegalName || 'NOVAN MOTORS'})`,
    ],
  };
}

// ---------------------------------------------------------------------------
// 23. Warranty Certificate
// ---------------------------------------------------------------------------
export function buildWarrantyCertificateDocument(
  warranty: WarrantyRecord,
  opts?: { companyLegalName?: string },
): PrintableDocument {
  const rows: PrintableRow[] = (warranty.claims || []).map((c, idx) => ({
    cells: {
      sl: idx + 1,
      claimId: c.claimId,
      date: c.claimDate,
      issue: c.issue,
      replacement: c.replacementSerial || '-',
      status: c.status,
    },
  }));

  return {
    id: `war-${warranty.id}`,
    docType: 'report',
    docTitle: 'Warranty Certificate',
    docSubtitle: `${warranty.componentType} Coverage · ${warranty.durationMonths} Months`,
    docNumber: warranty.registrationNumber,
    docDate: warranty.startDate,
    financialYear: computeIndianFinancialYear(warranty.startDate),
    status: warranty.status,
    orientation: 'portrait',
    filenamePrefix: 'NOVAN_WARRANTY_CERT',
    party: {
      heading: 'Covered Customer / Owner',
      name: warranty.customerName || 'Registered Owner',
      lines: [
        `Dealer: ${warranty.dealerName || 'Direct Sale'}`,
        `Invoice No: ${warranty.invoiceNumber || '-'}`,
        `Invoice Date: ${warranty.invoiceDate || '-'}`,
      ],
    },
    secondaryParty: {
      heading: 'Covered Asset & Serial',
      name: warranty.componentType,
      lines: [
        `Chassis No: ${warranty.chassisNumber || '-'}`,
        `Component Serial: ${warranty.componentSerialNumber || warranty.chassisNumber || '-'}`,
        `Vehicle No: ${warranty.vehicleNumber || '-'}`,
      ],
    },
    metaFields: [
      { label: 'Valid From', value: warranty.startDate, mono: true },
      { label: 'Valid Until', value: warranty.expiryDate, mono: true },
      { label: 'Duration', value: `${warranty.durationMonths} Months`, mono: true },
      { label: 'Status', value: warranty.status },
    ],
    callout: {
      title: 'Warranty Terms & Conditions',
      body: 'This certificate covers manufacturing defects under normal operating conditions as per NOVAN MOTORS warranty policy. Claims are subject to periodic service compliance, authorized workshop repairs, and intact serial numbers.',
    },
    columns: [
      { key: 'sl', label: '#', align: 'center', widthPct: 6 },
      { key: 'claimId', label: 'Claim ID', align: 'left', widthPct: 16, mono: true },
      { key: 'date', label: 'Date', align: 'left', widthPct: 14, mono: true },
      { key: 'issue', label: 'Reported Issue / Defect', align: 'left', widthPct: 34 },
      { key: 'replacement', label: 'Replacement Serial', align: 'left', widthPct: 16, mono: true },
      { key: 'status', label: 'Status', align: 'right', widthPct: 14 },
    ],
    rows,
    emptyMessage: 'No warranty claims logged against this registration.',
    qrValue: `NOVAN-WAR|${warranty.registrationNumber}|${warranty.chassisNumber}|${warranty.expiryDate}`,
    qrLabel: 'Warranty Verification QR',
    showCompanyStamp: true,
    signatures: [
      'Customer Signature',
      `Authorized Warranty Officer (${opts?.companyLegalName || 'NOVAN MOTORS'})`,
    ],
  };
}

// ---------------------------------------------------------------------------
// 24. Smart Card A4 Verification Sheet (companion to physical CR80 card)
// ---------------------------------------------------------------------------
export function buildSmartCardSheetDocument(
  card: SmartCardRecord,
  opts?: { companyLegalName?: string },
): PrintableDocument {
  return {
    id: `sc-${card.id}`,
    docType: 'report',
    docTitle: 'EV Ownership Smart Card Verification Sheet',
    docSubtitle: `CR80 Companion Copy · ${card.vehicleModel} (${card.colour})`,
    docNumber: card.cardNumber,
    docDate: card.saleDate || card.warrantyStartDate,
    financialYear: computeIndianFinancialYear(card.saleDate || card.warrantyStartDate),
    status: `Reprint #${card.reprintCount || 0}`,
    orientation: 'portrait',
    filenamePrefix: 'NOVAN_SMART_CARD',
    party: {
      heading: 'Registered Owner',
      name: card.customerName || 'Registered Owner',
      lines: [
        `Authorized Dealer: ${card.dealerName || '-'}`,
        `Tax Invoice: ${card.invoiceNumber || '-'}`,
        `Sale Date: ${card.saleDate || '-'}`,
      ],
    },
    secondaryParty: {
      heading: 'Warranty Coverage',
      name: `${card.warrantyStartDate} to ${card.warrantyEndDate}`,
      lines: [
        `Smart Card No: ${card.cardNumber}`,
        `Total Prints Recorded: ${card.reprintCount || 0}`,
      ],
    },
    columns: [
      { key: 'field', label: 'Vehicle Specification', align: 'left', widthPct: 35 },
      { key: 'value', label: 'Verified Detail', align: 'left', widthPct: 65, mono: true },
    ],
    rows: [
      { cells: { field: 'Smart Card Number', value: card.cardNumber } },
      { cells: { field: 'Vehicle Model & Colour', value: `${card.vehicleModel} · ${card.colour}` } },
      { cells: { field: 'Vehicle Registration / Unit No.', value: card.vehicleNumber || '-' } },
      { cells: { field: 'Chassis Number', value: card.chassisNumber } },
      { cells: { field: 'Motor Number', value: card.motorNumber || '-' } },
      { cells: { field: 'Controller Details', value: card.controllerDetails || '-' } },
      { cells: { field: 'Battery Pack Details', value: card.batteryDetails || '-' } },
      { cells: { field: 'Warranty Period', value: `${card.warrantyStartDate} to ${card.warrantyEndDate}` } },
    ],
    qrValue: `NOVAN|${card.cardNumber}|${card.chassisNumber}|${card.motorNumber}|${card.warrantyEndDate}`,
    qrLabel: 'Scan to Verify Ownership',
    showCompanyStamp: true,
    signatures: [
      'Customer Acknowledgement',
      `Issued By (${opts?.companyLegalName || 'NOVAN MOTORS'})`,
    ],
  };
}


