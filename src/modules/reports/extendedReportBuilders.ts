import { round2 } from '../../lib/gstEngine.ts';
import { computeLedgerStatement, getEffectiveBomStatus } from '../../lib/modelAndLedger.ts';
import { isPaymentOverdue } from '../../lib/paymentRequestRules.ts';
import { formatInr } from '../../lib/validators.ts';
import type {
  BatteryMaster,
  BillOfMaterials,
  Branch,
  ChargerMaster,
  ColourOption,
  Customer,
  Dealer,
  LedgerTransaction,
  PaymentRequest,
  PaymentTransaction,
  PurchaseInvoice,
  StockBalance,
  Supplier,
  VehicleModel,
} from '../../types/erp.ts';
import type { PrintableDocument, PrintableMetaField, PrintableRow, PrintableTotalLine } from '../../types/printDocument.ts';

export type ExtendedReportKey =
  // 14 Vehicle / BOM / Ledger Reports
  | 'dealer_ledger_stmt'
  | 'customer_ledger_stmt'
  | 'vendor_ledger_stmt'
  | 'dealer_outstanding'
  | 'customer_outstanding'
  | 'vendor_payable'
  | 'vl_model_master'
  | 'colour_wise_model'
  | 'battery_master'
  | 'charger_master'
  | 'bom_report'
  | 'model_battery_config'
  | 'model_charger_config'
  | 'model_stock'
  // 14 Payment Request Reports
  | 'pr_dept_wise'
  | 'pr_purchase_payment'
  | 'pr_supplier_outstanding'
  | 'pr_general_expense'
  | 'pr_employee_advance'
  | 'pr_branch_expense'
  | 'pr_company_expense'
  | 'pr_monthly_expense'
  | 'pr_pending_approval'
  | 'pr_approved_unpaid'
  | 'pr_partial_payment'
  | 'pr_bank_payment'
  | 'pr_cash_payment'
  | 'pr_category_expense';

export interface ReportMeta {
  key: ExtendedReportKey;
  group: 'model_ledger' | 'payment_requests';
  label: string;
}

export const MODEL_LEDGER_REPORTS: ReportMeta[] = [
  { key: 'dealer_ledger_stmt', group: 'model_ledger', label: 'Dealer Ledger Statement' },
  { key: 'customer_ledger_stmt', group: 'model_ledger', label: 'Customer Ledger Statement' },
  { key: 'vendor_ledger_stmt', group: 'model_ledger', label: 'Vendor Ledger Statement' },
  { key: 'dealer_outstanding', group: 'model_ledger', label: 'Dealer Outstanding' },
  { key: 'customer_outstanding', group: 'model_ledger', label: 'Customer Outstanding' },
  { key: 'vendor_payable', group: 'model_ledger', label: 'Vendor Payable' },
  { key: 'vl_model_master', group: 'model_ledger', label: 'VL Model Master' },
  { key: 'colour_wise_model', group: 'model_ledger', label: 'Colour-wise Model' },
  { key: 'battery_master', group: 'model_ledger', label: 'Battery Master' },
  { key: 'charger_master', group: 'model_ledger', label: 'Charger Master' },
  { key: 'bom_report', group: 'model_ledger', label: 'BOM Report' },
  { key: 'model_battery_config', group: 'model_ledger', label: 'Model-wise Battery Config' },
  { key: 'model_charger_config', group: 'model_ledger', label: 'Model-wise Charger Config' },
  { key: 'model_stock', group: 'model_ledger', label: 'Model-wise Stock' },
];

export const PAYMENT_REQUEST_REPORTS: ReportMeta[] = [
  { key: 'pr_dept_wise', group: 'payment_requests', label: 'Department-wise PR' },
  { key: 'pr_purchase_payment', group: 'payment_requests', label: 'Purchase Payment' },
  { key: 'pr_supplier_outstanding', group: 'payment_requests', label: 'Supplier Outstanding' },
  { key: 'pr_general_expense', group: 'payment_requests', label: 'General Expense' },
  { key: 'pr_employee_advance', group: 'payment_requests', label: 'Employee Advance' },
  { key: 'pr_branch_expense', group: 'payment_requests', label: 'Branch-wise Expense' },
  { key: 'pr_company_expense', group: 'payment_requests', label: 'Company-wise Expense' },
  { key: 'pr_monthly_expense', group: 'payment_requests', label: 'Monthly Expense' },
  { key: 'pr_pending_approval', group: 'payment_requests', label: 'Pending Approval' },
  { key: 'pr_approved_unpaid', group: 'payment_requests', label: 'Approved Unpaid' },
  { key: 'pr_partial_payment', group: 'payment_requests', label: 'Partial Payment' },
  { key: 'pr_bank_payment', group: 'payment_requests', label: 'Bank-wise Payment' },
  { key: 'pr_cash_payment', group: 'payment_requests', label: 'Cash Payment' },
  { key: 'pr_category_expense', group: 'payment_requests', label: 'Expense Category-wise' },
];

export interface ExtendedReportColumn {
  key: string;
  label: string;
  align?: 'left' | 'right' | 'center';
  mono?: boolean;
  widthPct?: number;
}

export interface ExtendedReportSpec {
  id: string;
  title: string;
  subtitle: string;
  filenamePrefix: string;
  orientation: 'portrait' | 'landscape';
  columns: ExtendedReportColumn[];
  rows: Record<string, string | number>[];
  csvRows: Record<string, unknown>[];
  metaFields: PrintableMetaField[];
  totals?: PrintableTotalLine[];
  footerCells?: Record<string, string>;
}

export interface ExtendedReportData {
  companyName: string;
  fromDate: string;
  toDate: string;
  branchId: string;
  warehouseId: string;
  modelFilter: string;
  dealerId: string;
  supplierId: string;
  departmentFilter: string;
  branches: Branch[];
  dealers: Dealer[];
  customers: Customer[];
  suppliers: Supplier[];
  ledgerTxs: LedgerTransaction[];
  purchaseInvoices: PurchaseInvoice[];
  vlModels: VehicleModel[];
  colours: ColourOption[];
  batteries: BatteryMaster[];
  chargers: ChargerMaster[];
  boms: BillOfMaterials[];
  balances: StockBalance[];
  paymentRequests: PaymentRequest[];
  paymentTransactions: PaymentTransaction[];
}

function inRange(dateStr: string | undefined, from: string, to: string): boolean {
  if (!dateStr) return true;
  if (from && dateStr < from) return false;
  if (to && dateStr > to) return false;
  return true;
}

function branchLabel(branches: Branch[], id: string): string {
  if (!id) return 'All / Head Office';
  return branches.find((b) => b.id === id)?.name || id;
}

export function buildExtendedReport(
  key: ExtendedReportKey,
  data: ExtendedReportData,
): ExtendedReportSpec {
  const {
    fromDate,
    toDate,
    branchId,
    warehouseId,
    modelFilter,
    dealerId,
    supplierId,
    departmentFilter,
    branches,
    dealers,
    customers,
    suppliers,
    ledgerTxs,
    purchaseInvoices,
    vlModels,
    colours,
    batteries,
    chargers,
    boms,
    balances,
    paymentRequests,
    paymentTransactions,
  } = data;

  const periodStr = `${fromDate || 'Beginning'} to ${toDate || 'Today'}`;
  const baseMeta: PrintableMetaField[] = [{ label: 'Period', value: periodStr }];
  if (branchId !== 'ALL') baseMeta.push({ label: 'Branch', value: branchLabel(branches, branchId) });
  if (departmentFilter !== 'ALL') baseMeta.push({ label: 'Department', value: departmentFilter });

  const colourMap = new Map(colours.map((c) => [c.id, c]));
  const batteryMap = new Map(batteries.map((b) => [b.id, b]));
  const chargerMap = new Map(chargers.map((c) => [c.id, c]));

  const filteredPrs = paymentRequests.filter(
    (r) =>
      inRange(r.requestDate, fromDate, toDate) &&
      (branchId === 'ALL' || r.branchId === branchId) &&
      (departmentFilter === 'ALL' || r.departmentName === departmentFilter) &&
      (supplierId === 'ALL' || r.payeeId === supplierId),
  );

  const filteredPayTx = paymentTransactions.filter(
    (t) =>
      inRange(t.paymentDate, fromDate, toDate) &&
      (branchId === 'ALL' || t.branchId === branchId),
  );

  // Build helper for party ledger statement reports
  const buildLedgerStmtReport = (
    partyType: 'Dealer' | 'Customer' | 'Vendor',
    selectedPartyId: string,
    title: string,
    prefix: string,
  ): ExtendedReportSpec => {
    const txs = ledgerTxs.filter(
      (tx) =>
        tx.partyType === partyType &&
        (selectedPartyId === 'ALL' || tx.partyId === selectedPartyId) &&
        inRange(tx.txDate, fromDate, toDate),
    );
    const totalDr = round2(txs.reduce((s, t) => s + (t.debit || 0), 0));
    const totalCr = round2(txs.reduce((s, t) => s + (t.credit || 0), 0));

    let stmtNote = `${txs.length} transactions`;
    if (selectedPartyId !== 'ALL') {
      const partyObj =
        partyType === 'Dealer'
          ? dealers.find((d) => d.id === selectedPartyId)
          : partyType === 'Customer'
            ? customers.find((c) => c.id === selectedPartyId)
            : suppliers.find((s) => s.id === selectedPartyId);
      const stmt = computeLedgerStatement(
        partyType,
        ledgerTxs.filter((tx) => tx.partyType === partyType && tx.partyId === selectedPartyId),
        {
          fromDate,
          toDate,
          baseOpeningBalance: partyObj?.openingBalance || 0,
        },
      );
      stmtNote = `Opening ${formatInr(stmt.openingBalance)} · Closing ${formatInr(stmt.closingBalance)} · Overdue ${formatInr(stmt.overdueAmount)}`;
    }

    const rows = txs.map((t) => ({
      date: t.txDate,
      party: `${t.partyCode ? `${t.partyCode} · ` : ''}${t.partyName}`,
      type: t.txType.replace(/_/g, ' '),
      ref: t.referenceNumber || t.voucherNumber || '—',
      mode: t.paymentMode || '—',
      debit: formatInr(t.debit || 0),
      credit: formatInr(t.credit || 0),
      notes: t.notes || '—',
    }));

    return {
      id: `rpt-${key}`,
      title,
      subtitle: stmtNote,
      filenamePrefix: prefix,
      orientation: 'landscape',
      metaFields: [...baseMeta, { label: 'Entries', value: String(txs.length), mono: true }],
      columns: [
        { key: 'date', label: 'Date', align: 'left', mono: true, widthPct: 10 },
        { key: 'party', label: partyType, align: 'left', widthPct: 20 },
        { key: 'type', label: 'Type', align: 'left', widthPct: 14 },
        { key: 'ref', label: 'Ref / Voucher', align: 'left', mono: true, widthPct: 14 },
        { key: 'mode', label: 'Mode', align: 'left', widthPct: 8 },
        { key: 'debit', label: 'Debit (Dr)', align: 'right', mono: true, widthPct: 11 },
        { key: 'credit', label: 'Credit (Cr)', align: 'right', mono: true, widthPct: 11 },
        { key: 'notes', label: 'Notes', align: 'left', widthPct: 12 },
      ],
      rows,
      csvRows: txs.map((t) => ({
        date: t.txDate,
        partyCode: t.partyCode,
        partyName: t.partyName,
        type: t.txType,
        ref: t.referenceNumber || t.voucherNumber || '',
        mode: t.paymentMode || '',
        debit: t.debit || 0,
        credit: t.credit || 0,
        notes: t.notes || '',
      })),
      footerCells: {
        date: '',
        party: 'PERIOD TOTALS',
        type: '',
        ref: '',
        mode: '',
        debit: formatInr(totalDr),
        credit: formatInr(totalCr),
        notes: '',
      },
      totals: [
        { label: 'Total Debit (Dr)', value: formatInr(totalDr) },
        { label: 'Total Credit (Cr)', value: formatInr(totalCr) },
        {
          label: partyType === 'Vendor' ? 'Net Movement (Cr - Dr)' : 'Net Movement (Dr - Cr)',
          value: formatInr(round2(partyType === 'Vendor' ? totalCr - totalDr : totalDr - totalCr)),
          bold: true,
          accent: true,
          dividerBefore: true,
        },
      ],
    };
  };

  switch (key) {
    case 'dealer_ledger_stmt':
      return buildLedgerStmtReport('Dealer', dealerId, 'Dealer Ledger Statement Report', 'NOVAN_DEALER_LEDGER_RPT');
    case 'customer_ledger_stmt':
      return buildLedgerStmtReport('Customer', 'ALL', 'Customer Ledger Statement Report', 'NOVAN_CUSTOMER_LEDGER_RPT');
    case 'vendor_ledger_stmt':
      return buildLedgerStmtReport('Vendor', supplierId, 'Vendor Ledger Statement Report', 'NOVAN_VENDOR_LEDGER_RPT');

    case 'dealer_outstanding': {
      const list = dealers.filter((d) => dealerId === 'ALL' || d.id === dealerId);
      const totalOut = round2(list.reduce((s, d) => s + (d.outstandingAmount || 0), 0));
      const totalLim = round2(list.reduce((s, d) => s + (d.creditLimit || 0), 0));
      return {
        id: 'rpt-dealer-out',
        title: 'Dealer Outstanding Report',
        subtitle: `${list.length} Dealers`,
        filenamePrefix: 'NOVAN_DEALER_OUTSTANDING',
        orientation: 'landscape',
        metaFields: baseMeta,
        columns: [
          { key: 'code', label: 'Dealer Code', mono: true, widthPct: 12 },
          { key: 'name', label: 'Dealer Name', widthPct: 24 },
          { key: 'phone', label: 'Mobile', mono: true, widthPct: 12 },
          { key: 'state', label: 'State', widthPct: 12 },
          { key: 'terms', label: 'Terms', widthPct: 10 },
          { key: 'limit', label: 'Credit Limit', align: 'right', mono: true, widthPct: 15 },
          { key: 'outstanding', label: 'Outstanding', align: 'right', mono: true, widthPct: 15 },
        ],
        rows: list.map((d) => ({
          code: d.code,
          name: d.name,
          phone: d.phone || '—',
          state: d.state || '—',
          terms: d.paymentTerms || '—',
          limit: formatInr(d.creditLimit || 0),
          outstanding: formatInr(d.outstandingAmount || 0),
        })),
        csvRows: list.map((d) => ({
          code: d.code,
          name: d.name,
          phone: d.phone,
          state: d.state,
          terms: d.paymentTerms || '',
          creditLimit: d.creditLimit || 0,
          outstanding: d.outstandingAmount || 0,
          status: d.status,
        })),
        footerCells: { code: '', name: 'TOTAL', phone: '', state: '', terms: '', limit: formatInr(totalLim), outstanding: formatInr(totalOut) },
        totals: [
          { label: 'Total Credit Limit', value: formatInr(totalLim) },
          { label: 'Total Dealer Receivables', value: formatInr(totalOut), bold: true, accent: true, dividerBefore: true },
        ],
      };
    }

    case 'customer_outstanding': {
      const totalOut = round2(customers.reduce((s, c) => s + (c.currentBalance || 0), 0));
      return {
        id: 'rpt-cust-out',
        title: 'Customer Outstanding Report',
        subtitle: `${customers.length} Customers`,
        filenamePrefix: 'NOVAN_CUSTOMER_OUTSTANDING',
        orientation: 'landscape',
        metaFields: baseMeta,
        columns: [
          { key: 'code', label: 'Customer Code', mono: true, widthPct: 13 },
          { key: 'name', label: 'Customer Name', widthPct: 24 },
          { key: 'phone', label: 'Mobile', mono: true, widthPct: 13 },
          { key: 'state', label: 'State', widthPct: 13 },
          { key: 'opening', label: 'Opening Bal', align: 'right', mono: true, widthPct: 18 },
          { key: 'balance', label: 'Current Receivable', align: 'right', mono: true, widthPct: 19 },
        ],
        rows: customers.map((c) => ({
          code: c.code,
          name: c.name,
          phone: c.phone || '—',
          state: c.state || '—',
          opening: formatInr(c.openingBalance || 0),
          balance: formatInr(c.currentBalance || 0),
        })),
        csvRows: customers.map((c) => ({
          code: c.code,
          name: c.name,
          phone: c.phone,
          state: c.state,
          openingBalance: c.openingBalance || 0,
          currentBalance: c.currentBalance || 0,
          status: c.status,
        })),
        totals: [{ label: 'Total Customer Receivables', value: formatInr(totalOut), bold: true, accent: true }],
      };
    }

    case 'vendor_payable': {
      const list = suppliers.filter((s) => supplierId === 'ALL' || s.id === supplierId);
      const totalPay = round2(list.reduce((s, p) => s + (p.payableAmount || 0), 0));
      return {
        id: 'rpt-vendor-pay',
        title: 'Vendor Payable Report',
        subtitle: `${list.length} Suppliers / Vendors`,
        filenamePrefix: 'NOVAN_VENDOR_PAYABLE',
        orientation: 'landscape',
        metaFields: baseMeta,
        columns: [
          { key: 'code', label: 'Vendor Code', mono: true, widthPct: 12 },
          { key: 'name', label: 'Supplier Name', widthPct: 26 },
          { key: 'gstin', label: 'GSTIN', mono: true, widthPct: 16 },
          { key: 'terms', label: 'Payment Terms', widthPct: 14 },
          { key: 'opening', label: 'Opening', align: 'right', mono: true, widthPct: 15 },
          { key: 'payable', label: 'Payable Balance', align: 'right', mono: true, widthPct: 17 },
        ],
        rows: list.map((s) => ({
          code: s.code,
          name: s.name,
          gstin: s.gstin || '—',
          terms: s.paymentTerms || '—',
          opening: formatInr(s.openingBalance || 0),
          payable: formatInr(s.payableAmount || 0),
        })),
        csvRows: list.map((s) => ({
          code: s.code,
          name: s.name,
          gstin: s.gstin,
          terms: s.paymentTerms,
          openingBalance: s.openingBalance || 0,
          payableAmount: s.payableAmount || 0,
          status: s.status,
        })),
        totals: [{ label: 'Total Vendor Payables', value: formatInr(totalPay), bold: true, accent: true }],
      };
    }

    case 'vl_model_master': {
      const list = vlModels.filter((m) => modelFilter === 'ALL' || m.modelName === modelFilter || m.modelCode === modelFilter);
      return {
        id: 'rpt-vl-models',
        title: 'VL Model Master Report',
        subtitle: `${list.length} Vehicle Models`,
        filenamePrefix: 'NOVAN_VL_MODEL_MASTER',
        orientation: 'landscape',
        metaFields: baseMeta,
        columns: [
          { key: 'code', label: 'Model Code', mono: true, widthPct: 12 },
          { key: 'name', label: 'Model Name', widthPct: 20 },
          { key: 'type', label: 'Type / Category', widthPct: 16 },
          { key: 'motor', label: 'Motor (W)', align: 'right', mono: true, widthPct: 10 },
          { key: 'hsn', label: 'HSN / GST', mono: true, widthPct: 12 },
          { key: 'purchase', label: 'Std Purchase', align: 'right', mono: true, widthPct: 10 },
          { key: 'selling', label: 'Std Selling', align: 'right', mono: true, widthPct: 10 },
          { key: 'status', label: 'Status', widthPct: 10 },
        ],
        rows: list.map((m) => ({
          code: m.modelCode,
          name: m.modelName,
          type: `${m.vehicleType} / ${m.category}`,
          motor: `${m.motorWatt}W`,
          hsn: `${m.hsnCode || '—'} (${m.gstRate}%)`,
          purchase: formatInr(m.standardPurchasePrice || 0),
          selling: formatInr(m.standardSellingPrice || 0),
          status: m.status,
        })),
        csvRows: list.map((m) => ({
          modelCode: m.modelCode,
          modelName: m.modelName,
          category: m.category,
          vehicleType: m.vehicleType,
          brand: m.brand,
          motorWatt: m.motorWatt,
          hsnCode: m.hsnCode,
          gstRate: m.gstRate,
          standardPurchasePrice: m.standardPurchasePrice,
          standardSellingPrice: m.standardSellingPrice,
          approvedBomVersion: m.config?.approvedBomVersion || '',
          status: m.status,
        })),
      };
    }

    case 'colour_wise_model': {
      const flat: { modelCode: string; modelName: string; colourCode: string; colourName: string; hexCode: string; isDefault: string; status: string }[] = [];
      for (const m of vlModels) {
        if (modelFilter !== 'ALL' && m.modelName !== modelFilter && m.modelCode !== modelFilter) continue;
        for (const cid of m.config?.colourIds || []) {
          const c = colourMap.get(cid);
          flat.push({
            modelCode: m.modelCode,
            modelName: m.modelName,
            colourCode: c?.colourCode || cid,
            colourName: c?.colourName || cid,
            hexCode: c?.hexCode || '',
            isDefault: m.config?.defaultColourId === cid ? 'Yes' : 'No',
            status: c?.status || m.status,
          });
        }
      }
      return {
        id: 'rpt-colour-model',
        title: 'Colour-wise Model Configuration Report',
        subtitle: `${flat.length} Model-Colour Mappings`,
        filenamePrefix: 'NOVAN_COLOUR_WISE_MODEL',
        orientation: 'portrait',
        metaFields: baseMeta,
        columns: [
          { key: 'modelCode', label: 'Model Code', mono: true, widthPct: 16 },
          { key: 'modelName', label: 'VL Model', widthPct: 26 },
          { key: 'colourCode', label: 'Colour Code', mono: true, widthPct: 14 },
          { key: 'colourName', label: 'Colour Name', widthPct: 22 },
          { key: 'isDefault', label: 'Default', align: 'center', widthPct: 10 },
          { key: 'status', label: 'Status', widthPct: 12 },
        ],
        rows: flat,
        csvRows: flat,
      };
    }

    case 'battery_master':
      return {
        id: 'rpt-battery-master',
        title: 'Battery Master Report',
        subtitle: `${batteries.length} Battery Specifications`,
        filenamePrefix: 'NOVAN_BATTERY_MASTER',
        orientation: 'landscape',
        metaFields: baseMeta,
        columns: [
          { key: 'code', label: 'Code', mono: true, widthPct: 12 },
          { key: 'name', label: 'Battery Name', widthPct: 22 },
          { key: 'chemistry', label: 'Chemistry', widthPct: 12 },
          { key: 'spec', label: 'Voltage / Ah', mono: true, widthPct: 14 },
          { key: 'warranty', label: 'Warranty', align: 'right', widthPct: 10 },
          { key: 'purchase', label: 'Purchase', align: 'right', mono: true, widthPct: 10 },
          { key: 'selling', label: 'Selling', align: 'right', mono: true, widthPct: 10 },
          { key: 'status', label: 'Status', widthPct: 10 },
        ],
        rows: batteries.map((b) => ({
          code: b.batteryCode,
          name: `${b.batteryName}${b.brand ? ` (${b.brand})` : ''}`,
          chemistry: b.chemistry,
          spec: `${b.voltage} / ${b.capacityAh}Ah ×${b.quantityPerVehicle}`,
          warranty: `${b.warrantyMonths}m`,
          purchase: formatInr(b.purchasePrice || 0),
          selling: formatInr(b.sellingPrice || 0),
          status: b.status,
        })),
        csvRows: batteries.map((b) => ({
          code: b.batteryCode,
          name: b.batteryName,
          brand: b.brand,
          chemistry: b.chemistry,
          voltage: b.voltage,
          capacityAh: b.capacityAh,
          quantityPerVehicle: b.quantityPerVehicle,
          warrantyMonths: b.warrantyMonths,
          hsnCode: b.hsnCode,
          gstRate: b.gstRate,
          purchasePrice: b.purchasePrice,
          sellingPrice: b.sellingPrice,
          status: b.status,
        })),
      };

    case 'charger_master':
      return {
        id: 'rpt-charger-master',
        title: 'Charger Master Report',
        subtitle: `${chargers.length} Charger Specifications`,
        filenamePrefix: 'NOVAN_CHARGER_MASTER',
        orientation: 'landscape',
        metaFields: baseMeta,
        columns: [
          { key: 'code', label: 'Code', mono: true, widthPct: 12 },
          { key: 'name', label: 'Charger Name', widthPct: 22 },
          { key: 'compat', label: 'Compat. Battery', widthPct: 14 },
          { key: 'spec', label: 'Output V / A', mono: true, widthPct: 14 },
          { key: 'connector', label: 'Connector', widthPct: 12 },
          { key: 'purchase', label: 'Purchase', align: 'right', mono: true, widthPct: 10 },
          { key: 'selling', label: 'Selling', align: 'right', mono: true, widthPct: 10 },
          { key: 'status', label: 'Status', widthPct: 6 },
        ],
        rows: chargers.map((c) => ({
          code: c.chargerCode,
          name: `${c.chargerName}${c.brand ? ` (${c.brand})` : ''}`,
          compat: c.compatibleBatteryType,
          spec: `${c.outputVoltage} / ${c.outputCurrentAmp}A`,
          connector: c.connectorType || '—',
          purchase: formatInr(c.purchasePrice || 0),
          selling: formatInr(c.sellingPrice || 0),
          status: c.status,
        })),
        csvRows: chargers.map((c) => ({
          code: c.chargerCode,
          name: c.chargerName,
          brand: c.brand,
          compatibleBatteryType: c.compatibleBatteryType,
          outputVoltage: c.outputVoltage,
          outputCurrentAmp: c.outputCurrentAmp,
          connectorType: c.connectorType,
          warrantyMonths: c.warrantyMonths,
          purchasePrice: c.purchasePrice,
          sellingPrice: c.sellingPrice,
          status: c.status,
        })),
      };

    case 'bom_report': {
      const list = boms.filter((b) => modelFilter === 'ALL' || b.vehicleModel === modelFilter || b.vlModelCode === modelFilter);
      return {
        id: 'rpt-bom',
        title: 'Bill of Materials (BOM) Revision Report',
        subtitle: `${list.length} BOM Revisions`,
        filenamePrefix: 'NOVAN_BOM_REPORT',
        orientation: 'landscape',
        metaFields: baseMeta,
        columns: [
          { key: 'code', label: 'BOM Code', mono: true, widthPct: 15 },
          { key: 'model', label: 'VL Model', widthPct: 22 },
          { key: 'rev', label: 'Revision', mono: true, widthPct: 10 },
          { key: 'date', label: 'Effective Date', mono: true, widthPct: 12 },
          { key: 'items', label: 'Parts', align: 'right', mono: true, widthPct: 8 },
          { key: 'cost', label: 'Std Cost', align: 'right', mono: true, widthPct: 15 },
          { key: 'status', label: 'Workflow Status', widthPct: 18 },
        ],
        rows: list.map((b) => ({
          code: b.bomNumber || b.bomCode,
          model: b.vlModelName || b.vehicleModel,
          rev: b.revision,
          date: b.effectiveDate || '—',
          items: b.components?.length || 0,
          cost: formatInr(b.totalStandardCost || 0),
          status: getEffectiveBomStatus(b),
        })),
        csvRows: list.map((b) => ({
          bomCode: b.bomNumber || b.bomCode,
          model: b.vlModelName || b.vehicleModel,
          revision: b.revision,
          effectiveDate: b.effectiveDate,
          partsCount: b.components?.length || 0,
          totalStandardCost: b.totalStandardCost || 0,
          status: getEffectiveBomStatus(b),
          approvedBy: b.approvedBy || '',
        })),
      };
    }

    case 'model_battery_config': {
      const flat: Record<string, string | number>[] = [];
      for (const m of vlModels) {
        if (modelFilter !== 'ALL' && m.modelName !== modelFilter && m.modelCode !== modelFilter) continue;
        for (const bid of m.config?.batteryIds || []) {
          const b = batteryMap.get(bid);
          flat.push({
            modelCode: m.modelCode,
            modelName: m.modelName,
            batteryCode: b?.batteryCode || bid,
            batteryName: b?.batteryName || bid,
            chemistry: b?.chemistry || '—',
            spec: b ? `${b.voltage} / ${b.capacityAh}Ah` : '—',
            isDefault: m.config?.defaultBatteryId === bid ? 'Yes' : 'No',
          });
        }
      }
      return {
        id: 'rpt-model-bat',
        title: 'Model-wise Battery Configuration Report',
        subtitle: `${flat.length} Mappings`,
        filenamePrefix: 'NOVAN_MODEL_BATTERY_CONFIG',
        orientation: 'landscape',
        metaFields: baseMeta,
        columns: [
          { key: 'modelCode', label: 'Model Code', mono: true, widthPct: 14 },
          { key: 'modelName', label: 'VL Model', widthPct: 22 },
          { key: 'batteryCode', label: 'Battery Code', mono: true, widthPct: 14 },
          { key: 'batteryName', label: 'Battery Name', widthPct: 22 },
          { key: 'chemistry', label: 'Chemistry', widthPct: 10 },
          { key: 'spec', label: 'Voltage / Ah', mono: true, widthPct: 10 },
          { key: 'isDefault', label: 'Default', align: 'center', widthPct: 8 },
        ],
        rows: flat,
        csvRows: flat,
      };
    }

    case 'model_charger_config': {
      const flat: Record<string, string | number>[] = [];
      for (const m of vlModels) {
        if (modelFilter !== 'ALL' && m.modelName !== modelFilter && m.modelCode !== modelFilter) continue;
        for (const cid of m.config?.chargerIds || []) {
          const c = chargerMap.get(cid);
          flat.push({
            modelCode: m.modelCode,
            modelName: m.modelName,
            chargerCode: c?.chargerCode || cid,
            chargerName: c?.chargerName || cid,
            compat: c?.compatibleBatteryType || '—',
            spec: c ? `${c.outputVoltage} / ${c.outputCurrentAmp}A` : '—',
            isDefault: m.config?.defaultChargerId === cid ? 'Yes' : 'No',
          });
        }
      }
      return {
        id: 'rpt-model-chg',
        title: 'Model-wise Charger Configuration Report',
        subtitle: `${flat.length} Mappings`,
        filenamePrefix: 'NOVAN_MODEL_CHARGER_CONFIG',
        orientation: 'landscape',
        metaFields: baseMeta,
        columns: [
          { key: 'modelCode', label: 'Model Code', mono: true, widthPct: 14 },
          { key: 'modelName', label: 'VL Model', widthPct: 22 },
          { key: 'chargerCode', label: 'Charger Code', mono: true, widthPct: 14 },
          { key: 'chargerName', label: 'Charger Name', widthPct: 22 },
          { key: 'compat', label: 'Compat. Type', widthPct: 10 },
          { key: 'spec', label: 'Output V / A', mono: true, widthPct: 10 },
          { key: 'isDefault', label: 'Default', align: 'center', widthPct: 8 },
        ],
        rows: flat,
        csvRows: flat,
      };
    }

    case 'model_stock': {
      const list = balances.filter(
        (b) =>
          (warehouseId === 'ALL' || b.warehouseId === warehouseId) &&
          (modelFilter === 'ALL' || b.vlModelName === modelFilter || b.model === modelFilter),
      );
      const totalQty = list.reduce((s, b) => s + (b.availableQty || 0), 0);
      const totalVal = round2(list.reduce((s, b) => s + (b.availableQty || 0) * (b.averageCost || 0), 0));
      return {
        id: 'rpt-model-stock',
        title: 'Model-wise & Variant Stock Report',
        subtitle: `${list.length} Stock Rows`,
        filenamePrefix: 'NOVAN_MODEL_STOCK',
        orientation: 'landscape',
        metaFields: baseMeta,
        columns: [
          { key: 'wh', label: 'Warehouse', widthPct: 14 },
          { key: 'model', label: 'VL Model', widthPct: 16 },
          { key: 'colour', label: 'Colour', widthPct: 12 },
          { key: 'battery', label: 'Battery', widthPct: 14 },
          { key: 'charger', label: 'Charger', widthPct: 14 },
          { key: 'bom', label: 'BOM', mono: true, widthPct: 8 },
          { key: 'qty', label: 'Avail Qty', align: 'right', mono: true, widthPct: 10 },
          { key: 'val', label: 'Stock Value', align: 'right', mono: true, widthPct: 12 },
        ],
        rows: list.map((b) => ({
          wh: b.warehouseName || b.warehouseId,
          model: b.vlModelName || b.model || b.productName,
          colour: b.colourName || '—',
          battery: b.batteryName || '—',
          charger: b.chargerName || '—',
          bom: b.bomVersion || '—',
          qty: b.availableQty,
          val: formatInr(round2(b.availableQty * b.averageCost)),
        })),
        csvRows: list.map((b) => ({
          warehouse: b.warehouseName,
          productCode: b.productCode,
          productName: b.productName,
          vlModel: b.vlModelName || b.model || '',
          colour: b.colourName || '',
          battery: b.batteryName || '',
          charger: b.chargerName || '',
          bomVersion: b.bomVersion || '',
          availableQty: b.availableQty,
          avgCost: b.averageCost,
          value: round2(b.availableQty * b.averageCost),
        })),
        totals: [
          { label: 'Total Available Units', value: String(totalQty) },
          { label: 'Total Valuation', value: formatInr(totalVal), bold: true, accent: true, dividerBefore: true },
        ],
      };
    }

    // -----------------------------------------------------------------------
    // 14 Payment Request & Expense Reports
    // -----------------------------------------------------------------------
    case 'pr_dept_wise': {
      const map = new Map<string, { count: number; req: number; app: number; paid: number; rem: number }>();
      for (const r of filteredPrs) {
        const cur = map.get(r.departmentName) || { count: 0, req: 0, app: 0, paid: 0, rem: 0 };
        cur.count += 1;
        cur.req = round2(cur.req + (r.totalAmount || 0));
        cur.app = round2(cur.app + (r.approvedAmount || 0));
        cur.paid = round2(cur.paid + (r.paidAmount || 0));
        cur.rem = round2(cur.rem + (r.remainingAmount || 0));
        map.set(r.departmentName, cur);
      }
      const entries = Array.from(map.entries());
      const totReq = round2(entries.reduce((s, [, v]) => s + v.req, 0));
      const totPaid = round2(entries.reduce((s, [, v]) => s + v.paid, 0));
      return {
        id: 'rpt-pr-dept',
        title: 'Department-wise Payment Request Report',
        subtitle: `${filteredPrs.length} Requests across ${entries.length} Departments`,
        filenamePrefix: 'NOVAN_PR_DEPARTMENT_WISE',
        orientation: 'landscape',
        metaFields: baseMeta,
        columns: [
          { key: 'dept', label: 'Department', widthPct: 28 },
          { key: 'count', label: 'Count', align: 'right', mono: true, widthPct: 10 },
          { key: 'req', label: 'Requested', align: 'right', mono: true, widthPct: 16 },
          { key: 'app', label: 'Approved', align: 'right', mono: true, widthPct: 16 },
          { key: 'paid', label: 'Paid', align: 'right', mono: true, widthPct: 15 },
          { key: 'rem', label: 'Remaining', align: 'right', mono: true, widthPct: 15 },
        ],
        rows: entries.map(([dept, v]) => ({
          dept,
          count: v.count,
          req: formatInr(v.req),
          app: formatInr(v.app),
          paid: formatInr(v.paid),
          rem: formatInr(v.rem),
        })),
        csvRows: entries.map(([dept, v]) => ({ department: dept, count: v.count, requested: v.req, approved: v.app, paid: v.paid, remaining: v.rem })),
        totals: [
          { label: 'Total Requested', value: formatInr(totReq) },
          { label: 'Total Paid', value: formatInr(totPaid), bold: true, accent: true, dividerBefore: true },
        ],
      };
    }

    case 'pr_purchase_payment': {
      const list = filteredPrs.filter((r) => r.requestKind === 'PURCHASE');
      return buildPrListReport('rpt-pr-purchase', 'Purchase Payment Report', 'NOVAN_PR_PURCHASE_PAYMENT', list, baseMeta);
    }

    case 'pr_supplier_outstanding': {
      const openInvoices = purchaseInvoices.filter(
        (pi) => pi.balanceDue > 0.01 && (supplierId === 'ALL' || pi.supplierId === supplierId),
      );
      const totalDue = round2(openInvoices.reduce((s, p) => s + p.balanceDue, 0));
      return {
        id: 'rpt-pr-sup-out',
        title: 'Supplier Outstanding (Unpaid Purchase Invoices)',
        subtitle: `${openInvoices.length} Unpaid / Partially Paid Bills`,
        filenamePrefix: 'NOVAN_SUPPLIER_OUTSTANDING_BILLS',
        orientation: 'landscape',
        metaFields: baseMeta,
        columns: [
          { key: 'inv', label: 'ERP Bill #', mono: true, widthPct: 14 },
          { key: 'supInv', label: 'Supplier Bill #', mono: true, widthPct: 14 },
          { key: 'sup', label: 'Supplier', widthPct: 22 },
          { key: 'dueDate', label: 'Due Date', mono: true, widthPct: 12 },
          { key: 'total', label: 'Bill Total', align: 'right', mono: true, widthPct: 13 },
          { key: 'paid', label: 'Paid', align: 'right', mono: true, widthPct: 12 },
          { key: 'due', label: 'Balance Due', align: 'right', mono: true, widthPct: 13 },
        ],
        rows: openInvoices.map((pi) => ({
          inv: pi.invoiceNumber,
          supInv: pi.supplierInvoiceNumber || '—',
          sup: pi.supplierName,
          dueDate: pi.dueDate || '—',
          total: formatInr(pi.grandTotal),
          paid: formatInr(pi.amountPaid),
          due: formatInr(pi.balanceDue),
        })),
        csvRows: openInvoices.map((pi) => ({
          invoiceNumber: pi.invoiceNumber,
          supplierInvoiceNumber: pi.supplierInvoiceNumber,
          supplierName: pi.supplierName,
          invoiceDate: pi.invoiceDate,
          dueDate: pi.dueDate,
          grandTotal: pi.grandTotal,
          amountPaid: pi.amountPaid,
          balanceDue: pi.balanceDue,
          paymentStatus: pi.paymentStatus,
        })),
        totals: [{ label: 'Total Outstanding Supplier Bills', value: formatInr(totalDue), bold: true, accent: true }],
      };
    }

    case 'pr_general_expense': {
      const list = filteredPrs.filter((r) => r.requestKind === 'EXPENSE');
      return buildPrListReport('rpt-pr-general', 'General Expense Payment Request Report', 'NOVAN_PR_GENERAL_EXPENSE', list, baseMeta);
    }

    case 'pr_employee_advance': {
      const list = filteredPrs.filter(
        (r) =>
          r.payeeType === 'Employee' ||
          r.category.toLowerCase().includes('employee') ||
          r.subcategory.toLowerCase().includes('advance'),
      );
      return buildPrListReport('rpt-pr-emp-adv', 'Employee Advance & Reimbursement Report', 'NOVAN_PR_EMPLOYEE_ADVANCE', list, baseMeta);
    }

    case 'pr_branch_expense': {
      const map = new Map<string, { count: number; req: number; paid: number; rem: number }>();
      for (const r of filteredPrs) {
        const keyLabel = branchLabel(branches, r.branchId);
        const cur = map.get(keyLabel) || { count: 0, req: 0, paid: 0, rem: 0 };
        cur.count += 1;
        cur.req = round2(cur.req + (r.totalAmount || 0));
        cur.paid = round2(cur.paid + (r.paidAmount || 0));
        cur.rem = round2(cur.rem + (r.remainingAmount || 0));
        map.set(keyLabel, cur);
      }
      const entries = Array.from(map.entries());
      return {
        id: 'rpt-pr-branch',
        title: 'Branch-wise Expense & Payment Report',
        subtitle: `${entries.length} Branches`,
        filenamePrefix: 'NOVAN_PR_BRANCH_EXPENSE',
        orientation: 'portrait',
        metaFields: baseMeta,
        columns: [
          { key: 'branch', label: 'Branch', widthPct: 32 },
          { key: 'count', label: 'Requests', align: 'right', mono: true, widthPct: 14 },
          { key: 'req', label: 'Requested', align: 'right', mono: true, widthPct: 18 },
          { key: 'paid', label: 'Paid', align: 'right', mono: true, widthPct: 18 },
          { key: 'rem', label: 'Remaining', align: 'right', mono: true, widthPct: 18 },
        ],
        rows: entries.map(([branch, v]) => ({
          branch,
          count: v.count,
          req: formatInr(v.req),
          paid: formatInr(v.paid),
          rem: formatInr(v.rem),
        })),
        csvRows: entries.map(([branch, v]) => ({ branch, count: v.count, requested: v.req, paid: v.paid, remaining: v.rem })),
      };
    }

    case 'pr_company_expense': {
      const totalReq = round2(filteredPrs.reduce((s, r) => s + r.totalAmount, 0));
      const totalApp = round2(filteredPrs.reduce((s, r) => s + r.approvedAmount, 0));
      const totalPaid = round2(filteredPrs.reduce((s, r) => s + r.paidAmount, 0));
      const totalRem = round2(filteredPrs.reduce((s, r) => s + r.remainingAmount, 0));
      const purchaseReq = round2(filteredPrs.filter((r) => r.requestKind === 'PURCHASE').reduce((s, r) => s + r.totalAmount, 0));
      const expReq = round2(filteredPrs.filter((r) => r.requestKind === 'EXPENSE').reduce((s, r) => s + r.totalAmount, 0));
      const summaryRows = [
        { metric: 'Company', value: data.companyName, notes: periodStr },
        { metric: 'Total Payment Requests', value: String(filteredPrs.length), notes: 'Purchase + Department Expense' },
        { metric: 'Purchase Payment Requests Value', value: formatInr(purchaseReq), notes: 'Suppliers / Freight / PO / GRN' },
        { metric: 'Operating Expense Requests Value', value: formatInr(expReq), notes: 'All 11 Departments' },
        { metric: 'Total Approved Value', value: formatInr(totalApp), notes: 'Approved by Admin' },
        { metric: 'Total Disbursed (Paid)', value: formatInr(totalPaid), notes: 'Posted via Accounts' },
        { metric: 'Total Pending / Remaining', value: formatInr(totalRem), notes: 'Unpaid approved balance' },
      ];
      return {
        id: 'rpt-pr-company',
        title: 'Company-wise Expense & Payment Summary',
        subtitle: data.companyName,
        filenamePrefix: 'NOVAN_PR_COMPANY_SUMMARY',
        orientation: 'portrait',
        metaFields: baseMeta,
        columns: [
          { key: 'metric', label: 'Metric', widthPct: 40 },
          { key: 'value', label: 'Value', align: 'right', mono: true, widthPct: 28 },
          { key: 'notes', label: 'Notes', widthPct: 32 },
        ],
        rows: summaryRows,
        csvRows: summaryRows,
        totals: [
          { label: 'Total Requested', value: formatInr(totalReq) },
          { label: 'Total Paid', value: formatInr(totalPaid), bold: true, accent: true, dividerBefore: true },
        ],
      };
    }

    case 'pr_monthly_expense': {
      const map = new Map<string, { count: number; req: number; paid: number; gst: number }>();
      for (const r of filteredPrs) {
        const ym = (r.requestDate || '').slice(0, 7) || 'Unknown';
        const cur = map.get(ym) || { count: 0, req: 0, paid: 0, gst: 0 };
        cur.count += 1;
        cur.req = round2(cur.req + (r.totalAmount || 0));
        cur.paid = round2(cur.paid + (r.paidAmount || 0));
        cur.gst = round2(cur.gst + (r.gstAmount || 0));
        map.set(ym, cur);
      }
      const entries = Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
      return {
        id: 'rpt-pr-monthly',
        title: 'Monthly Expense & Payment Trend Report',
        subtitle: `${entries.length} Month(s)`,
        filenamePrefix: 'NOVAN_PR_MONTHLY_EXPENSE',
        orientation: 'portrait',
        metaFields: baseMeta,
        columns: [
          { key: 'month', label: 'Month (YYYY-MM)', mono: true, widthPct: 22 },
          { key: 'count', label: 'Requests', align: 'right', mono: true, widthPct: 14 },
          { key: 'gst', label: 'GST', align: 'right', mono: true, widthPct: 20 },
          { key: 'req', label: 'Requested', align: 'right', mono: true, widthPct: 22 },
          { key: 'paid', label: 'Paid', align: 'right', mono: true, widthPct: 22 },
        ],
        rows: entries.map(([month, v]) => ({
          month,
          count: v.count,
          gst: formatInr(v.gst),
          req: formatInr(v.req),
          paid: formatInr(v.paid),
        })),
        csvRows: entries.map(([month, v]) => ({ month, count: v.count, gst: v.gst, requested: v.req, paid: v.paid })),
      };
    }

    case 'pr_pending_approval': {
      const list = filteredPrs.filter((r) =>
        ['Submitted', 'Department Verification', 'Pending Admin Approval'].includes(r.status),
      );
      return buildPrListReport('rpt-pr-pending', 'Pending Approval Payment Requests', 'NOVAN_PR_PENDING_APPROVAL', list, baseMeta);
    }

    case 'pr_approved_unpaid': {
      const today = new Date().toISOString().slice(0, 10);
      const list = filteredPrs.filter(
        (r) =>
          ['Approved', 'Sent to Accounts', 'Payment Processing', 'Partially Paid'].includes(r.status) &&
          r.remainingAmount > 0.01,
      );
      const overdueCount = list.filter((r) => isPaymentOverdue(r, today)).length;
      const spec = buildPrListReport('rpt-pr-app-unpaid', 'Approved Unpaid Payment Requests', 'NOVAN_PR_APPROVED_UNPAID', list, baseMeta);
      spec.subtitle = `${list.length} Open Requests (${overdueCount} Overdue)`;
      return spec;
    }

    case 'pr_partial_payment': {
      const list = filteredPrs.filter((r) => r.status === 'Partially Paid');
      return buildPrListReport('rpt-pr-partial', 'Partially Paid Requests Report', 'NOVAN_PR_PARTIAL_PAYMENT', list, baseMeta);
    }

    case 'pr_bank_payment': {
      const list = filteredPayTx.filter((t) => t.paymentMode !== 'Cash');
      const total = round2(list.reduce((s, t) => s + t.amount, 0));
      return {
        id: 'rpt-pr-bank',
        title: 'Bank-wise Payment Disbursement Report',
        subtitle: `${list.length} Non-Cash Payment Transactions`,
        filenamePrefix: 'NOVAN_PR_BANK_PAYMENTS',
        orientation: 'landscape',
        metaFields: baseMeta,
        columns: [
          { key: 'date', label: 'Date', mono: true, widthPct: 11 },
          { key: 'voucher', label: 'Voucher #', mono: true, widthPct: 14 },
          { key: 'req', label: 'PR #', mono: true, widthPct: 13 },
          { key: 'payee', label: 'Payee', widthPct: 18 },
          { key: 'account', label: 'Bank Account', widthPct: 18 },
          { key: 'mode', label: 'Mode / UTR', mono: true, widthPct: 14 },
          { key: 'amt', label: 'Amount', align: 'right', mono: true, widthPct: 12 },
        ],
        rows: list.map((t) => ({
          date: t.paymentDate,
          voucher: t.voucherNumber,
          req: t.requestNumber,
          payee: t.payeeName,
          account: `${t.accountCode} · ${t.accountName}`,
          mode: `${t.paymentMode}${t.utrOrReference ? ` / ${t.utrOrReference}` : ''}`,
          amt: formatInr(t.amount),
        })),
        csvRows: list.map((t) => ({
          paymentDate: t.paymentDate,
          voucherNumber: t.voucherNumber,
          requestNumber: t.requestNumber,
          payeeName: t.payeeName,
          accountCode: t.accountCode,
          accountName: t.accountName,
          paymentMode: t.paymentMode,
          utrOrReference: t.utrOrReference,
          amount: t.amount,
        })),
        totals: [{ label: 'Total Bank / Electronic Payments', value: formatInr(total), bold: true, accent: true }],
      };
    }

    case 'pr_cash_payment': {
      const list = filteredPayTx.filter((t) => t.paymentMode === 'Cash');
      const total = round2(list.reduce((s, t) => s + t.amount, 0));
      return {
        id: 'rpt-pr-cash',
        title: 'Cash Payment Disbursement Report',
        subtitle: `${list.length} Cash Transactions`,
        filenamePrefix: 'NOVAN_PR_CASH_PAYMENTS',
        orientation: 'landscape',
        metaFields: baseMeta,
        columns: [
          { key: 'date', label: 'Date', mono: true, widthPct: 12 },
          { key: 'voucher', label: 'Voucher #', mono: true, widthPct: 15 },
          { key: 'req', label: 'PR #', mono: true, widthPct: 14 },
          { key: 'payee', label: 'Payee', widthPct: 22 },
          { key: 'account', label: 'Cash Book', widthPct: 15 },
          { key: 'remarks', label: 'Remarks', widthPct: 10 },
          { key: 'amt', label: 'Amount', align: 'right', mono: true, widthPct: 12 },
        ],
        rows: list.map((t) => ({
          date: t.paymentDate,
          voucher: t.voucherNumber,
          req: t.requestNumber,
          payee: t.payeeName,
          account: t.accountName,
          remarks: t.remarks || '—',
          amt: formatInr(t.amount),
        })),
        csvRows: list.map((t) => ({
          paymentDate: t.paymentDate,
          voucherNumber: t.voucherNumber,
          requestNumber: t.requestNumber,
          payeeName: t.payeeName,
          cashAccount: t.accountName,
          remarks: t.remarks,
          amount: t.amount,
        })),
        totals: [{ label: 'Total Cash Payments', value: formatInr(total), bold: true, accent: true }],
      };
    }

    case 'pr_category_expense': {
      const map = new Map<string, { count: number; req: number; paid: number; rem: number }>();
      for (const r of filteredPrs) {
        const keyLabel = r.category || 'Uncategorized';
        const cur = map.get(keyLabel) || { count: 0, req: 0, paid: 0, rem: 0 };
        cur.count += 1;
        cur.req = round2(cur.req + (r.totalAmount || 0));
        cur.paid = round2(cur.paid + (r.paidAmount || 0));
        cur.rem = round2(cur.rem + (r.remainingAmount || 0));
        map.set(keyLabel, cur);
      }
      const entries = Array.from(map.entries()).sort((a, b) => b[1].req - a[1].req);
      return {
        id: 'rpt-pr-cat',
        title: 'Expense Category-wise Payment Report',
        subtitle: `${entries.length} Categories`,
        filenamePrefix: 'NOVAN_PR_CATEGORY_EXPENSE',
        orientation: 'portrait',
        metaFields: baseMeta,
        columns: [
          { key: 'cat', label: 'Expense Category', widthPct: 34 },
          { key: 'count', label: 'Count', align: 'right', mono: true, widthPct: 12 },
          { key: 'req', label: 'Requested', align: 'right', mono: true, widthPct: 18 },
          { key: 'paid', label: 'Paid', align: 'right', mono: true, widthPct: 18 },
          { key: 'rem', label: 'Remaining', align: 'right', mono: true, widthPct: 18 },
        ],
        rows: entries.map(([cat, v]) => ({
          cat,
          count: v.count,
          req: formatInr(v.req),
          paid: formatInr(v.paid),
          rem: formatInr(v.rem),
        })),
        csvRows: entries.map(([cat, v]) => ({ category: cat, count: v.count, requested: v.req, paid: v.paid, remaining: v.rem })),
      };
    }
  }
}

function buildPrListReport(
  id: string,
  title: string,
  filenamePrefix: string,
  list: PaymentRequest[],
  metaFields: PrintableMetaField[],
): ExtendedReportSpec {
  const totReq = round2(list.reduce((s, r) => s + (r.totalAmount || 0), 0));
  const totPaid = round2(list.reduce((s, r) => s + (r.paidAmount || 0), 0));
  const totRem = round2(list.reduce((s, r) => s + (r.remainingAmount || 0), 0));
  return {
    id,
    title,
    subtitle: `${list.length} Payment Requests`,
    filenamePrefix,
    orientation: 'landscape',
    metaFields,
    columns: [
      { key: 'reqNo', label: 'PR #', mono: true, widthPct: 12 },
      { key: 'date', label: 'Date', mono: true, widthPct: 10 },
      { key: 'dept', label: 'Department', widthPct: 15 },
      { key: 'payee', label: 'Payee', widthPct: 17 },
      { key: 'type', label: 'Type / Category', widthPct: 15 },
      { key: 'status', label: 'Status', widthPct: 10 },
      { key: 'req', label: 'Total', align: 'right', mono: true, widthPct: 7 },
      { key: 'paid', label: 'Paid', align: 'right', mono: true, widthPct: 7 },
      { key: 'rem', label: 'Remaining', align: 'right', mono: true, widthPct: 7 },
    ],
    rows: list.map((r) => ({
      reqNo: r.requestNumber,
      date: r.requestDate,
      dept: r.departmentName,
      payee: r.payeeName,
      type: r.purchasePaymentType || r.category,
      status: r.status,
      req: formatInr(r.totalAmount),
      paid: formatInr(r.paidAmount),
      rem: formatInr(r.remainingAmount),
    })),
    csvRows: list.map((r) => ({
      requestNumber: r.requestNumber,
      requestDate: r.requestDate,
      department: r.departmentName,
      payee: r.payeeName,
      kind: r.requestKind,
      type: r.purchasePaymentType || r.category,
      priority: r.priority,
      status: r.status,
      totalAmount: r.totalAmount,
      approvedAmount: r.approvedAmount,
      paidAmount: r.paidAmount,
      remainingAmount: r.remainingAmount,
    })),
    totals: [
      { label: 'Total Requested', value: formatInr(totReq) },
      { label: 'Total Paid', value: formatInr(totPaid) },
      { label: 'Total Remaining', value: formatInr(totRem), bold: true, accent: true, dividerBefore: true },
    ],
  };
}

export function specToPrintableRows(spec: ExtendedReportSpec): PrintableRow[] {
  return spec.rows.map((row) => ({ cells: row }));
}

export type { PrintableDocument };
