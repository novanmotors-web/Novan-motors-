import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Download,
  FilePlus2,
  Plus,
  Printer,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { usePrintPreview } from '../../context/PrintPreviewContext.tsx';
import { extractFriendlyError } from '../../lib/firebase.ts';
import { exportToCsv } from '../../lib/exportUtils.ts';
import { computeLedgerStatement } from '../../lib/modelAndLedger.ts';
import { hasModuleOrFallback } from '../../lib/permissions.ts';
import { formatInr } from '../../lib/validators.ts';
import { listCustomers, listDealers, listSuppliers } from '../../services/partyService.ts';
import { listBranches, listWarehouses } from '../../services/erpService.ts';
import {
  listLedgerTransactions,
  listPurchaseInvoices,
  postPartyLedgerEntry,
  postPurchaseInvoiceAndLedger,
} from '../../services/ledgerService.ts';
import { listPurchaseOrders } from '../../services/procurementInventoryService.ts';
import { listServiceCalls } from '../../services/integrationService.ts';
import type {
  Branch,
  Customer,
  CustomerServiceCall,
  Dealer,
  LedgerPartyType,
  LedgerTransaction,
  LedgerTxType,
  PurchaseInvoice,
  PurchaseOrder,
  Supplier,
  Warehouse,
} from '../../types/erp.ts';
import { computeIndianFinancialYear, type PrintableDocument, type PrintableRow } from '../../types/printDocument.ts';
import { Modal } from '../../components/common/Modal.tsx';

interface PartyLedgerPageProps {
  partyType: LedgerPartyType;
  initialPartyId?: string;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

const TX_LABELS: Record<LedgerTxType, string> = {
  OPENING: 'Opening Balance',
  SALES_INVOICE: 'Sales Invoice',
  PROFORMA_REF: 'Proforma Ref',
  PURCHASE_INVOICE: 'Purchase Invoice',
  GRN_REF: 'GRN Reference',
  PAYMENT_RECEIVED: 'Payment Received',
  ADVANCE_PAYMENT: 'Advance Payment',
  PARTIAL_PAYMENT: 'Partial Payment',
  PAYMENT_VOUCHER: 'Payment Voucher',
  CREDIT_NOTE: 'Credit Note',
  DEBIT_NOTE: 'Debit Note',
  SALES_RETURN: 'Sales Return',
  PURCHASE_RETURN: 'Purchase Return',
  DISCOUNT_ADJUSTMENT: 'Discount Adjustment',
  REFUND: 'Refund',
};

export const PartyLedgerPage: React.FC<PartyLedgerPageProps> = ({
  partyType,
  initialPartyId,
  onNotify,
}) => {
  const { actor, profile, company } = useAuth();
  const { openPrintPreview } = usePrintPreview();

  const [dealers, setDealers] = useState<Dealer[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [ledgerTxs, setLedgerTxs] = useState<LedgerTransaction[]>([]);
  const [purchaseInvoices, setPurchaseInvoices] = useState<PurchaseInvoice[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [serviceCalls, setServiceCalls] = useState<CustomerServiceCall[]>([]);
  const [loading, setLoading] = useState(true);

  const [selectedPartyId, setSelectedPartyId] = useState<string>(initialPartyId || '');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const [txModalOpen, setTxModalOpen] = useState(false);
  const [piModalOpen, setPiModalOpen] = useState(false);
  const [posting, setPosting] = useState(false);

  const defaultTxType: LedgerTxType =
    partyType === 'Vendor' ? 'PAYMENT_VOUCHER' : 'PAYMENT_RECEIVED';

  const [txForm, setTxForm] = useState({
    txType: defaultTxType as LedgerTxType,
    txDate: new Date().toISOString().slice(0, 10),
    dueDate: '',
    amount: '',
    referenceNumber: '',
    paymentMode: 'Bank' as NonNullable<LedgerTransaction['paymentMode']>,
    linkedPurchaseInvoiceId: '',
    notes: '',
  });

  const [piForm, setPiForm] = useState({
    invoiceNumber: '',
    supplierInvoiceNumber: '',
    invoiceDate: new Date().toISOString().slice(0, 10),
    dueDate: '',
    poId: '',
    taxableTotal: '',
    gstTotal: '',
    remarks: '',
  });

  const modKey =
    partyType === 'Dealer'
      ? 'dealer_ledger'
      : partyType === 'Customer'
        ? 'customer_ledger'
        : 'vendor_ledger';
  const fallbackMod =
    partyType === 'Dealer'
      ? 'dealers'
      : partyType === 'Customer'
        ? 'customers'
        : 'suppliers';

  const canPost =
    hasModuleOrFallback(profile, modKey, 'accounts', 'post') ||
    hasModuleOrFallback(profile, 'accounts', 'accounts', 'post');
  const canPrint = hasModuleOrFallback(profile, modKey, fallbackMod, 'print');
  const canExport = hasModuleOrFallback(profile, modKey, fallbackMod, 'export');

  useEffect(() => {
    if (initialPartyId) setSelectedPartyId(initialPartyId);
  }, [initialPartyId]);

  const load = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    try {
      const [dlr, cust, sup, txs, br, wh] = await Promise.all([
        partyType === 'Dealer' ? listDealers(actor) : Promise.resolve([]),
        partyType === 'Customer' ? listCustomers(actor) : Promise.resolve([]),
        partyType === 'Vendor' ? listSuppliers(actor) : Promise.resolve([]),
        listLedgerTransactions(actor, partyType),
        listBranches(actor),
        listWarehouses(actor),
      ]);
      setDealers(dlr);
      setCustomers(cust);
      setSuppliers(sup);
      setLedgerTxs(txs);
      setBranches(br);
      setWarehouses(wh);

      if (partyType === 'Vendor') {
        const [pis, pos] = await Promise.all([
          listPurchaseInvoices(actor),
          listPurchaseOrders(actor),
        ]);
        setPurchaseInvoices(pis);
        setPurchaseOrders(pos);
      }

      if (partyType === 'Customer') {
        setServiceCalls(await listServiceCalls(actor).catch(() => []));
      }

      const list = partyType === 'Dealer' ? dlr : partyType === 'Customer' ? cust : sup;
      setSelectedPartyId((prev) => {
        if (prev && list.some((x) => x.id === prev)) return prev;
        return list[0]?.id || '';
      });
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setLoading(false);
    }
  }, [actor, partyType, onNotify]);

  useEffect(() => {
    void load();
  }, [load]);

  const parties = useMemo(() => {
    if (partyType === 'Dealer') {
      return dealers.map((d) => ({
        id: d.id,
        code: d.code,
        name: d.name,
        phone: d.phone,
        gstin: d.gstin,
        state: d.state,
        district: d.district || '',
        address: d.address,
        openingBalance: d.openingBalance || 0,
        liveBalance: d.outstandingAmount || 0,
        creditLimit: d.creditLimit || 0,
        paymentTerms: d.paymentTerms || '',
      }));
    }
    if (partyType === 'Customer') {
      return customers.map((c) => ({
        id: c.id,
        code: c.code,
        name: c.name,
        phone: c.phone,
        gstin: c.gstin,
        state: c.state,
        district: c.district || '',
        address: c.billingAddress,
        openingBalance: c.openingBalance || 0,
        liveBalance: c.currentBalance || 0,
        creditLimit: c.creditLimit || 0,
        paymentTerms: c.paymentTerms || '',
      }));
    }
    return suppliers.map((s) => ({
      id: s.id,
      code: s.code,
      name: s.name,
      phone: s.phone,
      gstin: s.gstin,
      state: s.state,
      district: s.district || '',
      address: s.address,
      openingBalance: s.openingBalance || 0,
      liveBalance: s.payableAmount || 0,
      creditLimit: s.creditLimit || 0,
      paymentTerms: s.paymentTerms || '',
    }));
  }, [partyType, dealers, customers, suppliers]);

  const selectedParty = useMemo(
    () => parties.find((p) => p.id === selectedPartyId) || null,
    [parties, selectedPartyId],
  );

  const partyTxs = useMemo(
    () => ledgerTxs.filter((tx) => tx.partyId === selectedPartyId),
    [ledgerTxs, selectedPartyId],
  );

  const summary = useMemo(
    () =>
      computeLedgerStatement(partyType, partyTxs, {
        fromDate,
        toDate,
        baseOpeningBalance: selectedParty?.openingBalance || 0,
      }),
    [partyType, partyTxs, fromDate, toDate, selectedParty],
  );

  const unpaidVendorBills = useMemo(
    () =>
      purchaseInvoices.filter(
        (pi) => pi.supplierId === selectedPartyId && pi.balanceDue > 0.01,
      ),
    [purchaseInvoices, selectedPartyId],
  );

  const handlePostEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actor || !selectedParty) return;
    setPosting(true);
    try {
      const refNum =
        txForm.referenceNumber.trim() ||
        `${txForm.txType.slice(0, 3)}-${selectedParty.code}-${Date.now().toString().slice(-4)}`;
      const isLinkedPi = Boolean(txForm.linkedPurchaseInvoiceId);
      await postPartyLedgerEntry(actor, {
        partyType,
        partyId: selectedParty.id,
        partyCode: selectedParty.code,
        partyName: selectedParty.name,
        txType: txForm.txType,
        txDate: txForm.txDate,
        dueDate: txForm.dueDate || undefined,
        amount: Number(txForm.amount) || 0,
        referenceType: isLinkedPi ? 'PurchaseInvoice' : txForm.txType,
        referenceId: isLinkedPi ? txForm.linkedPurchaseInvoiceId : refNum,
        referenceNumber: refNum,
        paymentMode: txForm.paymentMode,
        notes: txForm.notes,
        branchId: branches[0]?.id || '',
      });
      onNotify('success', `Posted ${TX_LABELS[txForm.txType]} to ${selectedParty.name} ledger.`);
      setTxModalOpen(false);
      setTxForm({
        txType: defaultTxType,
        txDate: new Date().toISOString().slice(0, 10),
        dueDate: '',
        amount: '',
        referenceNumber: '',
        paymentMode: 'Bank',
        linkedPurchaseInvoiceId: '',
        notes: '',
      });
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setPosting(false);
    }
  };

  const handlePostPurchaseInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actor || partyType !== 'Vendor' || !selectedPartyId) return;
    const supplier = suppliers.find((s) => s.id === selectedPartyId);
    if (!supplier) return;
    setPosting(true);
    try {
      const po = purchaseOrders.find((p) => p.id === piForm.poId);
      const taxable = Number(piForm.taxableTotal) || 0;
      const gst = Number(piForm.gstTotal) || 0;
      await postPurchaseInvoiceAndLedger(actor, {
        branchId: po?.branchId || branches[0]?.id || 'main',
        warehouseId: po?.warehouseId || warehouses[0]?.id || 'main',
        invoiceNumber: piForm.invoiceNumber.trim() || `PINV-${Date.now().toString().slice(-5)}`,
        supplierInvoiceNumber: piForm.supplierInvoiceNumber.trim(),
        invoiceDate: piForm.invoiceDate,
        dueDate: piForm.dueDate || piForm.invoiceDate,
        poId: po?.id,
        poNumber: po?.poNumber,
        supplier,
        taxableTotal: taxable,
        gstTotal: gst,
        grandTotal: taxable + gst,
        remarks: piForm.remarks,
        items: po?.items || [],
      });
      onNotify('success', `Purchase invoice posted to ${supplier.name}'s Vendor Ledger.`);
      setPiModalOpen(false);
      setPiForm({
        invoiceNumber: '',
        supplierInvoiceNumber: '',
        invoiceDate: new Date().toISOString().slice(0, 10),
        dueDate: '',
        poId: '',
        taxableTotal: '',
        gstTotal: '',
        remarks: '',
      });
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setPosting(false);
    }
  };

  const openPrintStatement = () => {
    if (!selectedParty) return;
    const docRows: PrintableRow[] = [
      {
        cells: {
          date: fromDate || '—',
          type: 'OPENING',
          ref: 'OB',
          notes: 'Opening Balance',
          debit: summary.openingBalance > 0 && partyType !== 'Vendor' ? formatInr(summary.openingBalance) : '—',
          credit: summary.openingBalance > 0 && partyType === 'Vendor' ? formatInr(summary.openingBalance) : '—',
          balance: formatInr(summary.openingBalance),
        },
        highlight: true,
      },
      ...summary.rows.map((r) => ({
        cells: {
          date: r.txDate,
          type: TX_LABELS[r.txType] || r.txType,
          ref: r.referenceNumber || r.voucherNumber || '—',
          notes: `${r.notes || ''}${r.isOverdue ? ' [OVERDUE]' : ''}`.trim() || '—',
          debit: r.debit > 0 ? formatInr(r.debit) : '—',
          credit: r.credit > 0 ? formatInr(r.credit) : '—',
          balance: formatInr(r.runningBalance),
        },
      })),
    ];

    const printable: PrintableDocument = {
      id: `ledger-${partyType}-${selectedParty.id}`,
      docType:
        partyType === 'Dealer'
          ? 'dealer_statement'
          : partyType === 'Vendor'
            ? 'supplier_ledger'
            : 'customer_ledger',
      docTitle: `${partyType} Ledger Statement`,
      docNumber: `LDG-${selectedParty.code}`,
      docDate: new Date().toISOString().slice(0, 10),
      financialYear: computeIndianFinancialYear(),
      status: summary.overdueCount > 0 ? `${summary.overdueCount} Overdue` : 'Settled / Current',
      orientation: 'portrait',
      filenamePrefix: `NOVAN_${partyType.toUpperCase()}_LEDGER`,
      party: {
        heading: partyType === 'Vendor' ? 'Vendor / Supplier' : partyType,
        name: selectedParty.name,
        subtitle: `Code: ${selectedParty.code}${selectedParty.paymentTerms ? ` · Terms: ${selectedParty.paymentTerms}` : ''}`,
        lines: [selectedParty.address || '', selectedParty.district || ''].filter(Boolean),
        gstin: selectedParty.gstin || undefined,
        phone: selectedParty.phone || undefined,
        state: selectedParty.state || undefined,
      },
      secondaryParty: {
        heading: 'Period Summary',
        name: `Closing Balance: ${formatInr(summary.closingBalance)}`,
        lines: [
          `Period: ${fromDate || 'Beginning'} to ${toDate || 'Today'}`,
          `Credit Limit: ${formatInr(selectedParty.creditLimit)}`,
          `Overdue: ${formatInr(summary.overdueAmount)} (${summary.overdueCount} items)`,
        ],
      },
      columns: [
        { key: 'date', label: 'Date', align: 'left', widthPct: 12, mono: true },
        { key: 'type', label: 'Type', align: 'left', widthPct: 16 },
        { key: 'ref', label: 'Ref / Voucher', align: 'left', widthPct: 16, mono: true },
        { key: 'notes', label: 'Particulars', align: 'left', widthPct: 20 },
        { key: 'debit', label: 'Debit (Dr)', align: 'right', widthPct: 12, mono: true },
        { key: 'credit', label: 'Credit (Cr)', align: 'right', widthPct: 12, mono: true },
        { key: 'balance', label: 'Balance', align: 'right', widthPct: 12, mono: true },
      ],
      rows: docRows,
      tableFooterCells: {
        date: '',
        type: '',
        ref: '',
        notes: 'PERIOD TOTALS',
        debit: formatInr(summary.periodDebit),
        credit: formatInr(summary.periodCredit),
        balance: formatInr(summary.closingBalance),
      },
      totals: [
        { label: 'Opening Balance', value: formatInr(summary.openingBalance) },
        { label: 'Total Debit (Dr)', value: formatInr(summary.periodDebit) },
        { label: 'Total Credit (Cr)', value: formatInr(summary.periodCredit) },
        { label: 'Overdue Amount', value: formatInr(summary.overdueAmount) },
        {
          label: partyType === 'Vendor' ? 'Closing Payable' : 'Closing Receivable',
          value: formatInr(summary.closingBalance),
          bold: true,
          accent: true,
          dividerBefore: true,
        },
      ],
      showCompanyStamp: true,
      signatures: [
        `${partyType} Confirmation`,
        `For ${company?.legalName || company?.name || 'NOVAN MOTORS'} (Accounts)`,
      ],
    };
    openPrintPreview(printable);
  };

  const handleExportCsv = () => {
    if (!selectedParty) return;
    const csvRows = summary.rows.map((r) => ({
      txDate: r.txDate,
      dueDate: r.dueDate || '',
      txType: TX_LABELS[r.txType] || r.txType,
      referenceNumber: r.referenceNumber,
      voucherNumber: r.voucherNumber || '',
      paymentMode: r.paymentMode || '',
      debit: r.debit,
      credit: r.credit,
      runningBalance: r.runningBalance,
      overdue: r.isOverdue ? 'YES' : 'NO',
      notes: r.notes,
    }));
    exportToCsv(
      `novan-${partyType.toLowerCase()}-ledger-${selectedParty.code}`,
      [
        { key: 'txDate', label: 'Date' },
        { key: 'dueDate', label: 'Due Date' },
        { key: 'txType', label: 'Type' },
        { key: 'referenceNumber', label: 'Reference No' },
        { key: 'voucherNumber', label: 'Voucher No' },
        { key: 'paymentMode', label: 'Mode' },
        { key: 'debit', label: 'Debit (INR)' },
        { key: 'credit', label: 'Credit (INR)' },
        { key: 'runningBalance', label: 'Running Balance (INR)' },
        { key: 'overdue', label: 'Overdue' },
        { key: 'notes', label: 'Notes' },
      ],
      csvRows,
    );
  };

  const allowedTxTypes: LedgerTxType[] =
    partyType === 'Vendor'
      ? ['PAYMENT_VOUCHER', 'ADVANCE_PAYMENT', 'PARTIAL_PAYMENT', 'DEBIT_NOTE', 'CREDIT_NOTE', 'PURCHASE_RETURN', 'DISCOUNT_ADJUSTMENT', 'REFUND', 'GRN_REF', 'OPENING']
      : ['PAYMENT_RECEIVED', 'ADVANCE_PAYMENT', 'PARTIAL_PAYMENT', 'CREDIT_NOTE', 'DEBIT_NOTE', 'SALES_RETURN', 'DISCOUNT_ADJUSTMENT', 'REFUND', 'PROFORMA_REF', 'OPENING'];

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#5B1026]/10 text-[#5B1026] flex items-center justify-center shrink-0">
            <BookOpen className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">{partyType} Ledger</h1>
            <p className="text-xs text-slate-500">
              Append-only, double-entry integrated ledger with idempotent posting &amp; overdue tracking
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
          {canPrint && selectedParty && (
            <button
              type="button"
              onClick={openPrintStatement}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#5B1026] bg-[#FAF5F0] border border-[#D4AF75] rounded-lg hover:bg-[#F5EBD9]"
            >
              <Printer className="w-3.5 h-3.5" /> Print / PDF
            </button>
          )}
          {canExport && selectedParty && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              <Download className="w-3.5 h-3.5" /> Export CSV
            </button>
          )}
          {canPost && partyType === 'Vendor' && selectedParty && (
            <button
              type="button"
              onClick={() => {
                setPiForm({
                  ...piForm,
                  invoiceNumber: `PINV-${Date.now().toString().slice(-5)}`,
                });
                setPiModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#5B1026] bg-white border border-[#5B1026] rounded-lg hover:bg-[#FAF5F0]"
            >
              <FilePlus2 className="w-4 h-4" /> Post Purchase Bill
            </button>
          )}
          {canPost && selectedParty && (
            <button
              type="button"
              onClick={() => setTxModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#5B1026] hover:bg-[#801C3A] rounded-lg shadow-sm"
            >
              <Plus className="w-4 h-4" /> Record Entry
            </button>
          )}
        </div>
      </div>

      {/* Filters Bar */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 grid grid-cols-1 md:grid-cols-4 gap-3 shadow-xs">
        <div className="md:col-span-2">
          <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">
            Select {partyType}
          </label>
          <select
            value={selectedPartyId}
            onChange={(e) => setSelectedPartyId(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
          >
            {parties.length === 0 && <option value="">No {partyType.toLowerCase()} records found</option>}
            {parties.map((p) => (
              <option key={p.id} value={p.id}>
                {p.code} · {p.name} ({formatInr(p.liveBalance)})
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">
            From Date
          </label>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">
            To Date
          </label>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
        </div>
      </div>

      {/* Summary Cards */}
      {selectedParty && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <div className="text-[11px] font-medium uppercase text-slate-500">Opening Balance</div>
            <div className="mt-1 text-lg font-bold font-mono-tabular text-slate-900">
              {formatInr(summary.openingBalance)}
            </div>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <div className="text-[11px] font-medium uppercase text-slate-500">Period Debit (Dr)</div>
            <div className="mt-1 text-lg font-bold font-mono-tabular text-slate-900">
              {formatInr(summary.periodDebit)}
            </div>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <div className="text-[11px] font-medium uppercase text-slate-500">Period Credit (Cr)</div>
            <div className="mt-1 text-lg font-bold font-mono-tabular text-slate-900">
              {formatInr(summary.periodCredit)}
            </div>
          </div>
          <div className="bg-white rounded-xl border border-[#D4AF75] p-4 bg-gradient-to-br from-[#FAF5F0] to-white">
            <div className="text-[11px] font-semibold uppercase text-[#5B1026]">
              {partyType === 'Vendor' ? 'Closing Payable' : 'Closing Balance'}
            </div>
            <div className="mt-1 text-lg font-bold font-mono-tabular text-[#5B1026]">
              {formatInr(summary.closingBalance)}
            </div>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <div className="text-[11px] font-medium uppercase text-slate-500 flex items-center gap-1">
              {summary.overdueCount > 0 && <AlertCircle className="w-3.5 h-3.5 text-red-600" />}
              Overdue ({summary.overdueCount})
            </div>
            <div
              className={`mt-1 text-lg font-bold font-mono-tabular ${
                summary.overdueAmount > 0 ? 'text-red-700' : 'text-emerald-700'
              }`}
            >
              {formatInr(summary.overdueAmount)}
            </div>
          </div>
        </div>
      )}

      {/* Ledger Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-[#5B1026] text-white text-xs uppercase tracking-wider">
              <tr>
                <th className="px-4 py-3 text-left font-semibold">Date</th>
                <th className="px-4 py-3 text-left font-semibold">Type</th>
                <th className="px-4 py-3 text-left font-semibold">Ref / Voucher</th>
                <th className="px-4 py-3 text-left font-semibold">Particulars / Mode</th>
                <th className="px-4 py-3 text-right font-semibold">Debit (Dr)</th>
                <th className="px-4 py-3 text-right font-semibold">Credit (Cr)</th>
                <th className="px-4 py-3 text-right font-semibold">Running Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                    Loading ledger entries...
                  </td>
                </tr>
              ) : !selectedParty ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                    Select a {partyType.toLowerCase()} to inspect ledger statement.
                  </td>
                </tr>
              ) : (
                <>
                  <tr className="bg-[#FAF5F0]">
                    <td className="px-4 py-2.5 font-mono-tabular text-xs">{fromDate || '—'}</td>
                    <td className="px-4 py-2.5 font-semibold text-xs text-[#5B1026]">Opening</td>
                    <td className="px-4 py-2.5 font-mono-tabular text-xs">OB</td>
                    <td className="px-4 py-2.5 text-xs text-slate-700">Opening Balance Brought Forward</td>
                    <td className="px-4 py-2.5 text-right font-mono-tabular text-xs">—</td>
                    <td className="px-4 py-2.5 text-right font-mono-tabular text-xs">—</td>
                    <td className="px-4 py-2.5 text-right font-mono-tabular font-bold text-[#5B1026]">
                      {formatInr(summary.openingBalance)}
                    </td>
                  </tr>
                  {summary.rows.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-slate-400 text-xs">
                        No transactions in the selected period.
                      </td>
                    </tr>
                  ) : (
                    summary.rows.map((r) => (
                      <tr key={r.id} className="hover:bg-slate-50">
                        <td className="px-4 py-2.5 font-mono-tabular text-xs whitespace-nowrap">
                          <div>{r.txDate}</div>
                          {r.dueDate && (
                            <div className={`text-[10px] ${r.isOverdue ? 'text-red-600 font-semibold' : 'text-slate-400'}`}>
                              Due {r.dueDate}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-xs font-medium text-slate-800">
                          {TX_LABELS[r.txType] || r.txType}
                          {r.isOverdue && (
                            <span className="ml-1.5 text-[10px] font-bold text-red-700 uppercase">Overdue</span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 font-mono-tabular text-xs">
                          <div className="font-medium text-slate-900">{r.referenceNumber || '—'}</div>
                          {r.voucherNumber && <div className="text-[10px] text-slate-500">{r.voucherNumber}</div>}
                        </td>
                        <td className="px-4 py-2.5 text-xs text-slate-600">
                          <div>{r.notes || '—'}</div>
                          {r.paymentMode && <div className="text-[10px] text-slate-400">{r.paymentMode}</div>}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono-tabular text-xs">
                          {r.debit > 0 ? formatInr(r.debit) : '—'}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono-tabular text-xs">
                          {r.credit > 0 ? formatInr(r.credit) : '—'}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono-tabular text-xs font-semibold text-slate-900">
                          {formatInr(r.runningBalance)}
                        </td>
                      </tr>
                    ))
                  )}
                </>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Customer Service Call & Support History */}
      {partyType === 'Customer' && selectedParty && (() => {
        const custPhoneDigits = (selectedParty.phone || '').replace(/\D/g, '').slice(-10);
        const relatedCalls = serviceCalls.filter(
          (sc) =>
            sc.customerId === selectedParty.id ||
            (custPhoneDigits.length >= 6 &&
              (sc.customerPhone || '').replace(/\D/g, '').slice(-10) === custPhoneDigits),
        );
        return (
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between bg-[#FAF6F5]">
              <div>
                <h3 className="text-sm font-bold text-[#5B1026]">
                  Customer Service Call & Support History ({relatedCalls.length})
                </h3>
                <p className="text-[11px] text-slate-500">
                  Live support tickets synced from Service Department.
                </p>
              </div>
            </div>
            {relatedCalls.length === 0 ? (
              <div className="p-5 text-xs text-slate-500 text-center">
                No service calls logged for this customer yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="px-4 py-2 text-left">Call No. & Date</th>
                      <th className="px-4 py-2 text-left">Category & Summary</th>
                      <th className="px-4 py-2 text-left">Chassis</th>
                      <th className="px-4 py-2 text-left">Status</th>
                      <th className="px-4 py-2 text-left">Job Card</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {relatedCalls.map((sc) => (
                      <tr key={sc.id}>
                        <td className="px-4 py-2 font-mono-tabular font-semibold">
                          {sc.callNumber}
                          <div className="text-[10px] font-normal text-slate-500">{sc.callDate}</div>
                        </td>
                        <td className="px-4 py-2">
                          <div className="font-medium text-slate-900">{sc.issueCategory}</div>
                          <div className="text-[11px] text-slate-500 truncate max-w-[240px]">{sc.issueSummary}</div>
                        </td>
                        <td className="px-4 py-2 font-mono-tabular">{sc.chassisNumber || '—'}</td>
                        <td className="px-4 py-2 font-semibold text-[#5B1026]">{sc.callStatus}</td>
                        <td className="px-4 py-2 font-mono-tabular text-emerald-700 font-semibold">
                          {sc.linkedJobCardNumber || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        );
      })()}

      {/* Record Ledger Transaction Modal */}
      <Modal
        open={txModalOpen}
        onClose={() => setTxModalOpen(false)}
        title={`Post ${partyType} Ledger Entry · ${selectedParty?.name ?? ''}`}
      >
        <form onSubmit={handlePostEntry} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Transaction Type *</label>
            <select
              value={txForm.txType}
              onChange={(e) => setTxForm({ ...txForm, txType: e.target.value as LedgerTxType })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            >
              {allowedTxTypes.map((tt) => (
                <option key={tt} value={tt}>
                  {TX_LABELS[tt]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Payment Mode</label>
            <select
              value={txForm.paymentMode}
              onChange={(e) =>
                setTxForm({
                  ...txForm,
                  paymentMode: e.target.value as NonNullable<LedgerTransaction['paymentMode']>,
                })
              }
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            >
              <option value="Bank">Bank Transfer</option>
              <option value="NEFT/RTGS">NEFT / RTGS</option>
              <option value="UPI">UPI</option>
              <option value="Cheque">Cheque</option>
              <option value="Cash">Cash</option>
              <option value="Adjustment">Adjustment</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Transaction Date *</label>
            <input
              type="date"
              required
              value={txForm.txDate}
              onChange={(e) => setTxForm({ ...txForm, txDate: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Due Date (Optional)</label>
            <input
              type="date"
              value={txForm.dueDate}
              onChange={(e) => setTxForm({ ...txForm, dueDate: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          {partyType === 'Vendor' && unpaidVendorBills.length > 0 && (
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Link to Unpaid Purchase Bill (Optional)
              </label>
              <select
                value={txForm.linkedPurchaseInvoiceId}
                onChange={(e) => {
                  const bill = unpaidVendorBills.find((b) => b.id === e.target.value);
                  setTxForm({
                    ...txForm,
                    linkedPurchaseInvoiceId: e.target.value,
                    amount: bill ? String(bill.balanceDue) : txForm.amount,
                    referenceNumber: bill ? bill.supplierInvoiceNumber || bill.invoiceNumber : txForm.referenceNumber,
                  });
                }}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="">On-account / General</option>
                {unpaidVendorBills.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.invoiceNumber} (Bill {b.supplierInvoiceNumber || 'N/A'}) · Due {formatInr(b.balanceDue)}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Amount (INR) {txForm.txType === 'PROFORMA_REF' || txForm.txType === 'GRN_REF' ? '(Ref only)' : '*'}
            </label>
            <input
              type="number"
              min={0}
              step="0.01"
              required={txForm.txType !== 'PROFORMA_REF' && txForm.txType !== 'GRN_REF'}
              value={txForm.amount}
              onChange={(e) => setTxForm({ ...txForm, amount: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Reference / Receipt No.</label>
            <input
              type="text"
              value={txForm.referenceNumber}
              onChange={(e) => setTxForm({ ...txForm, referenceNumber: e.target.value })}
              placeholder="UTR / Cheque / Bill Ref"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">Narration / Notes</label>
            <textarea
              rows={2}
              value={txForm.notes}
              onChange={(e) => setTxForm({ ...txForm, notes: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div className="sm:col-span-2 flex justify-end gap-2 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setTxModalOpen(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={posting}
              className="px-4 py-2 text-sm font-semibold text-white bg-[#5B1026] hover:bg-[#801C3A] rounded-lg disabled:opacity-60"
            >
              {posting ? 'Posting...' : 'Post to Ledger & GL'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Vendor Purchase Invoice Modal */}
      {partyType === 'Vendor' && (
        <Modal
          open={piModalOpen}
          onClose={() => setPiModalOpen(false)}
          title={`Post Purchase Invoice · ${selectedParty?.name ?? ''}`}
        >
          <form onSubmit={handlePostPurchaseInvoice} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">ERP Voucher No. *</label>
              <input
                type="text"
                required
                value={piForm.invoiceNumber}
                onChange={(e) => setPiForm({ ...piForm, invoiceNumber: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular uppercase"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Supplier Bill No. *</label>
              <input
                type="text"
                required
                value={piForm.supplierInvoiceNumber}
                onChange={(e) => setPiForm({ ...piForm, supplierInvoiceNumber: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular uppercase"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Link Purchase Order (Optional)</label>
              <select
                value={piForm.poId}
                onChange={(e) => {
                  const po = purchaseOrders.find((p) => p.id === e.target.value);
                  setPiForm({
                    ...piForm,
                    poId: e.target.value,
                    taxableTotal: po ? String(po.subtotal) : piForm.taxableTotal,
                    gstTotal: po ? String(po.totalGst) : piForm.gstTotal,
                  });
                }}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="">Direct Supplier Bill</option>
                {purchaseOrders
                  .filter((p) => p.supplierId === selectedPartyId)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.poNumber} · {formatInr(p.grandTotal)} ({p.status})
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Invoice Date *</label>
              <input
                type="date"
                required
                value={piForm.invoiceDate}
                onChange={(e) => setPiForm({ ...piForm, invoiceDate: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Due Date *</label>
              <input
                type="date"
                required
                value={piForm.dueDate}
                onChange={(e) => setPiForm({ ...piForm, dueDate: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Taxable Amount (INR) *</label>
              <input
                type="number"
                min={0.01}
                step="0.01"
                required
                value={piForm.taxableTotal}
                onChange={(e) => setPiForm({ ...piForm, taxableTotal: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Input GST (INR)</label>
              <input
                type="number"
                min={0}
                step="0.01"
                value={piForm.gstTotal}
                onChange={(e) => setPiForm({ ...piForm, gstTotal: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Remarks</label>
              <input
                type="text"
                value={piForm.remarks}
                onChange={(e) => setPiForm({ ...piForm, remarks: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div className="sm:col-span-2 flex justify-end gap-2 pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setPiModalOpen(false)}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={posting}
                className="px-4 py-2 text-sm font-semibold text-white bg-[#5B1026] hover:bg-[#801C3A] rounded-lg disabled:opacity-60"
              >
                {posting ? 'Posting...' : 'Post Purchase Invoice'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
};
