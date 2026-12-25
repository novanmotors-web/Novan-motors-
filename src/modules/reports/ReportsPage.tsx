import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BarChart3, Download, Eye, FileDown } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { usePrintPreview } from '../../context/PrintPreviewContext.tsx';
import { extractFriendlyError } from '../../lib/firebase.ts';
import { hasModuleOrFallback, hasPermission } from '../../lib/permissions.ts';
import { exportToCsv } from '../../lib/exportUtils.ts';
import { round2 } from '../../lib/gstEngine.ts';
import { formatInr } from '../../lib/validators.ts';
import { listBranches, listProducts, listWarehouses } from '../../services/erpService.ts';
import { listCustomers, listDealers, listSuppliers } from '../../services/partyService.ts';
import { listPurchaseOrders, listStockBalances } from '../../services/procurementInventoryService.ts';
import { listBoms, listProductionOrders, listVehicleSerials } from '../../services/manufacturingService.ts';
import { listExpenses, listSalesInvoices } from '../../services/salesFinanceService.ts';
import { listDispatches, listServiceJobs, listWarrantyRecords } from '../../services/dispatchServiceWarrantyService.ts';
import { listComponentSerials } from '../../services/dispatchSerialService.ts';
import {
  buildDispatchReport,
  DISPATCH_REPORT_META,
  type DispatchReportKey,
} from '../../lib/dispatchSerialRules.ts';
import {
  listBatteries,
  listChargers,
  listColours,
  listVehicleModels,
} from '../../services/vehicleConfigService.ts';
import { listLedgerTransactions, listPurchaseInvoices } from '../../services/ledgerService.ts';
import {
  listPaymentRequests,
  listPaymentTransactions,
} from '../../services/paymentRequestService.ts';
import { buildTabularReportDocument } from '../../utils/printAdapters.ts';
import { generateDocumentPdf } from '../../utils/pdfExport.ts';
import {
  ERP_DEPARTMENTS,
  type BatteryMaster,
  type BillOfMaterials,
  type Branch,
  type ChargerMaster,
  type ColourOption,
  type ComponentSerial,
  type Customer,
  type Dealer,
  type DispatchRecord,
  type ExpenseRecord,
  type LedgerTransaction,
  type PaymentRequest,
  type PaymentTransaction,
  type Product,
  type ProductionOrder,
  type PurchaseInvoice,
  type PurchaseOrder,
  type SalesInvoice,
  type ServiceJob,
  type StockBalance,
  type Supplier,
  type VehicleModel,
  type VehicleSerial,
  type Warehouse,
  type WarrantyRecord,
} from '../../types/erp.ts';
import { BrandLogo } from '../../components/common/BrandLogo.tsx';
import {
  buildExtendedReport,
  MODEL_LEDGER_REPORTS,
  PAYMENT_REQUEST_REPORTS,
  specToPrintableRows,
  type ExtendedReportKey,
} from './extendedReportBuilders.ts';

interface ReportsPageProps {
  onNotify: (type: 'success' | 'error', text: string) => void;
}

type ReportCategory = 'core' | 'model_ledger' | 'payment_requests' | 'dispatch';

type CoreReportTab =
  | 'sales'
  | 'purchase'
  | 'stock'
  | 'production'
  | 'service_warranty'
  | 'gst'
  | 'outstanding'
  | 'pnl';

export const ReportsPage: React.FC<ReportsPageProps> = ({ onNotify }) => {
  const { actor, profile, company } = useAuth();
  const { openPrintPreview } = usePrintPreview();

  const [category, setCategory] = useState<ReportCategory>('core');
  const [tab, setTab] = useState<CoreReportTab>('sales');
  const [extKey, setExtKey] = useState<ExtendedReportKey>('dealer_ledger_stmt');
  const [dispatchReportKey, setDispatchReportKey] = useState<DispatchReportKey>('pending_challans');
  const [loading, setLoading] = useState(true);
  const [pdfBusy, setPdfBusy] = useState(false);

  const [branches, setBranches] = useState<Branch[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [dealers, setDealers] = useState<Dealer[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [invoices, setInvoices] = useState<SalesInvoice[]>([]);
  const [pos, setPos] = useState<PurchaseOrder[]>([]);
  const [balances, setBalances] = useState<StockBalance[]>([]);
  const [prodOrders, setProdOrders] = useState<ProductionOrder[]>([]);
  const [serviceJobs, setServiceJobs] = useState<ServiceJob[]>([]);
  const [warranties, setWarranties] = useState<WarrantyRecord[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);

  // Extended datasets (Vehicle/BOM/Ledger + Payment Requests)
  const [vlModels, setVlModels] = useState<VehicleModel[]>([]);
  const [colours, setColours] = useState<ColourOption[]>([]);
  const [batteries, setBatteries] = useState<BatteryMaster[]>([]);
  const [chargers, setChargers] = useState<ChargerMaster[]>([]);
  const [boms, setBoms] = useState<BillOfMaterials[]>([]);
  const [ledgerTxs, setLedgerTxs] = useState<LedgerTransaction[]>([]);
  const [purchaseInvoices, setPurchaseInvoices] = useState<PurchaseInvoice[]>([]);
  const [paymentRequests, setPaymentRequests] = useState<PaymentRequest[]>([]);
  const [paymentTransactions, setPaymentTransactions] = useState<PaymentTransaction[]>([]);
  const [dispatches, setDispatches] = useState<DispatchRecord[]>([]);
  const [vehicleSerials, setVehicleSerials] = useState<VehicleSerial[]>([]);
  const [componentSerials, setComponentSerials] = useState<ComponentSerial[]>([]);

  // Interactive Filters
  const [fromDate, setFromDate] = useState(() => {
    const d = new Date();
    d.setDate(1);
    return d.toISOString().slice(0, 10);
  });
  const [toDate, setToDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [branchId, setBranchId] = useState('ALL');
  const [warehouseId, setWarehouseId] = useState('ALL');
  const [modelFilter, setModelFilter] = useState('ALL');
  const [dealerId, setDealerId] = useState('ALL');
  const [supplierId, setSupplierId] = useState('ALL');
  const [departmentFilter, setDepartmentFilter] = useState('ALL');

  const canExport = hasPermission(profile, 'reports', 'export');
  const canPrint = hasPermission(profile, 'reports', 'print');

  const load = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    try {
      const [
        br,
        wh,
        pr,
        dlr,
        cust,
        sup,
        inv,
        poList,
        bal,
        poProd,
        srv,
        war,
        exp,
        vlm,
        clrs,
        bats,
        chgs,
        bomList,
        ldg,
        pis,
        prs,
        ptxs,
        dspList,
        vehList,
        compList,
      ] = await Promise.all([
        listBranches(actor).catch(() => []),
        listWarehouses(actor).catch(() => []),
        listProducts(actor).catch(() => []),
        hasPermission(profile, 'dealers', 'view') ? listDealers(actor).catch(() => []) : Promise.resolve([]),
        hasPermission(profile, 'customers', 'view') ? listCustomers(actor).catch(() => []) : Promise.resolve([]),
        hasPermission(profile, 'suppliers', 'view') ? listSuppliers(actor).catch(() => []) : Promise.resolve([]),
        hasPermission(profile, 'invoices', 'view') ? listSalesInvoices(actor).catch(() => []) : Promise.resolve([]),
        hasPermission(profile, 'purchase', 'view') ? listPurchaseOrders(actor).catch(() => []) : Promise.resolve([]),
        hasPermission(profile, 'inventory', 'view') ? listStockBalances(actor).catch(() => []) : Promise.resolve([]),
        hasPermission(profile, 'manufacturing', 'view') ? listProductionOrders(actor).catch(() => []) : Promise.resolve([]),
        hasPermission(profile, 'service', 'view') ? listServiceJobs(actor).catch(() => []) : Promise.resolve([]),
        hasPermission(profile, 'warranty', 'view') ? listWarrantyRecords(actor).catch(() => []) : Promise.resolve([]),
        hasPermission(profile, 'expenses', 'view') ? listExpenses(actor).catch(() => []) : Promise.resolve([]),
        hasModuleOrFallback(profile, 'vl_models', 'products', 'view') ? listVehicleModels(actor).catch(() => []) : Promise.resolve([]),
        hasModuleOrFallback(profile, 'colours', 'products', 'view') ? listColours(actor).catch(() => []) : Promise.resolve([]),
        hasModuleOrFallback(profile, 'batteries', 'products', 'view') ? listBatteries(actor).catch(() => []) : Promise.resolve([]),
        hasModuleOrFallback(profile, 'chargers', 'products', 'view') ? listChargers(actor).catch(() => []) : Promise.resolve([]),
        hasPermission(profile, 'bom', 'view') ? listBoms(actor).catch(() => []) : Promise.resolve([]),
        hasModuleOrFallback(profile, 'dealer_ledger', 'dealers', 'view') ||
        hasModuleOrFallback(profile, 'customer_ledger', 'customers', 'view') ||
        hasModuleOrFallback(profile, 'vendor_ledger', 'suppliers', 'view')
          ? listLedgerTransactions(actor).catch(() => [])
          : Promise.resolve([]),
        hasModuleOrFallback(profile, 'vendor_ledger', 'suppliers', 'view')
          ? listPurchaseInvoices(actor).catch(() => [])
          : Promise.resolve([]),
        hasModuleOrFallback(profile, 'payment_requests', 'expenses', 'view')
          ? listPaymentRequests(actor).catch(() => [])
          : Promise.resolve([]),
        hasModuleOrFallback(profile, 'payment_requests', 'expenses', 'view')
          ? listPaymentTransactions(actor).catch(() => [])
          : Promise.resolve([]),
        hasPermission(profile, 'dispatch', 'view') || hasPermission(profile, 'invoices', 'view') || profile?.isAdmin
          ? listDispatches(actor).catch(() => [])
          : Promise.resolve([]),
        listVehicleSerials(actor).catch(() => []),
        listComponentSerials(actor).catch(() => []),
      ]);
      setBranches(br);
      setWarehouses(wh);
      setProducts(pr);
      setDealers(dlr);
      setCustomers(cust);
      setSuppliers(sup);
      setInvoices(inv);
      setPos(poList);
      setBalances(bal);
      setProdOrders(poProd);
      setServiceJobs(srv);
      setWarranties(war);
      setExpenses(exp);
      setVlModels(vlm);
      setColours(clrs);
      setBatteries(bats);
      setChargers(chgs);
      setBoms(bomList);
      setLedgerTxs(ldg);
      setPurchaseInvoices(pis);
      setPaymentRequests(prs);
      setPaymentTransactions(ptxs);
      setDispatches(dspList);
      setVehicleSerials(vehList);
      setComponentSerials(compList);
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setLoading(false);
    }
  }, [actor, profile, onNotify]);

  useEffect(() => {
    void load();
  }, [load]);

  const distinctModels = useMemo(() => {
    const s = new Set<string>();
    products.forEach((p) => {
      if (p.model) s.add(p.model);
    });
    vlModels.forEach((m) => {
      if (m.modelName) s.add(m.modelName);
    });
    return Array.from(s).sort();
  }, [products, vlModels]);

  const inRange = useCallback(
    (dateStr: string) => {
      if (!dateStr) return true;
      if (fromDate && dateStr < fromDate) return false;
      if (toDate && dateStr > toDate) return false;
      return true;
    },
    [fromDate, toDate],
  );

  const filteredInvoices = useMemo(
    () =>
      invoices.filter(
        (i) =>
          inRange(i.invoiceDate) &&
          (branchId === 'ALL' || i.branchId === branchId) &&
          (warehouseId === 'ALL' || i.warehouseId === warehouseId) &&
          (dealerId === 'ALL' || i.partyId === dealerId),
      ),
    [invoices, inRange, branchId, warehouseId, dealerId],
  );

  const filteredPos = useMemo(
    () =>
      pos.filter(
        (p) =>
          inRange(p.poDate) &&
          (branchId === 'ALL' || p.branchId === branchId) &&
          (warehouseId === 'ALL' || p.warehouseId === warehouseId) &&
          (supplierId === 'ALL' || p.supplierId === supplierId),
      ),
    [pos, inRange, branchId, warehouseId, supplierId],
  );

  const filteredBalances = useMemo(
    () =>
      balances.filter(
        (b) =>
          (warehouseId === 'ALL' || b.warehouseId === warehouseId) &&
          (modelFilter === 'ALL' || b.model === modelFilter || b.vlModelName === modelFilter),
      ),
    [balances, warehouseId, modelFilter],
  );

  const filteredProd = useMemo(
    () =>
      prodOrders.filter(
        (o) =>
          inRange(o.productionDate) &&
          (branchId === 'ALL' || o.branchId === branchId) &&
          (warehouseId === 'ALL' || o.warehouseId === warehouseId) &&
          (modelFilter === 'ALL' || o.vehicleModel === modelFilter),
      ),
    [prodOrders, inRange, branchId, warehouseId, modelFilter],
  );

  const filteredService = useMemo(
    () =>
      serviceJobs.filter(
        (j) =>
          inRange(j.serviceDate) &&
          (branchId === 'ALL' || j.branchId === branchId) &&
          (warehouseId === 'ALL' || j.warehouseId === warehouseId),
      ),
    [serviceJobs, inRange, branchId, warehouseId],
  );

  const filteredExpenses = useMemo(
    () =>
      expenses.filter(
        (e) =>
          e.status === 'Approved' &&
          inRange(e.expenseDate) &&
          (branchId === 'ALL' || e.branchId === branchId) &&
          (warehouseId === 'ALL' || e.warehouseId === warehouseId),
      ),
    [expenses, inRange, branchId, warehouseId],
  );

  const salesSum = round2(filteredInvoices.reduce((s, i) => s + i.grandTotal, 0));
  const taxableSalesSum = round2(filteredInvoices.reduce((s, i) => s + i.taxableTotal, 0));
  const outputGstSum = round2(
    filteredInvoices.reduce((s, i) => s + i.cgstTotal + i.sgstTotal + i.igstTotal, 0),
  );
  const purchaseSum = round2(filteredPos.reduce((s, p) => s + p.grandTotal, 0));
  const inputGstSum = round2(filteredPos.reduce((s, p) => s + p.totalGst, 0));
  const stockValuation = round2(
    filteredBalances.reduce((s, b) => s + b.availableQty * b.averageCost, 0),
  );
  const serviceRevenue = round2(filteredService.reduce((s, j) => s + j.grandTotal, 0));
  const approvedExpenseTotal = round2(filteredExpenses.reduce((s, e) => s + e.totalAmount, 0));

  const dealerReceivables = round2(dealers.reduce((s, d) => s + (d.outstandingAmount || 0), 0));
  const custReceivables = round2(customers.reduce((s, c) => s + (c.currentBalance || 0), 0));
  const supplierPayables = round2(suppliers.reduce((s, p) => s + (p.payableAmount || 0), 0));

  const activeExtendedSpec = useMemo(() => {
    if (category === 'core') return null;
    return buildExtendedReport(extKey, {
      companyName: company?.legalName || company?.name || 'NOVAN MOTORS',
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
    });
  }, [
    category,
    extKey,
    company,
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
  ]);

  const makePrintableFromCore = () => {
    const companyLegalName = company?.legalName || company?.name;
    const periodMeta = [
      { label: 'Period', value: `${fromDate} to ${toDate}`, mono: true },
      { label: 'Branch', value: branchId === 'ALL' ? 'All Branches' : branches.find((b) => b.id === branchId)?.name || branchId },
      { label: 'Warehouse', value: warehouseId === 'ALL' ? 'All Warehouses' : warehouses.find((w) => w.id === warehouseId)?.name || warehouseId },
    ];

    if (tab === 'sales') {
      return buildTabularReportDocument({
        id: 'core-report-sales',
        title: 'Sales Summary Report',
        subtitle: `Period: ${fromDate} to ${toDate}`,
        filenamePrefix: 'NOVAN_REPORT_SALES',
        orientation: 'landscape',
        metaFields: periodMeta,
        columns: [
          { key: 'inv', label: 'Invoice No.', align: 'left', widthPct: 16, mono: true },
          { key: 'date', label: 'Date', align: 'center', widthPct: 11, mono: true },
          { key: 'buyer', label: 'Buyer', align: 'left', widthPct: 25 },
          { key: 'taxable', label: 'Taxable', align: 'right', widthPct: 12, mono: true },
          { key: 'gst', label: 'GST', align: 'right', widthPct: 12, mono: true },
          { key: 'grand', label: 'Grand Total', align: 'right', widthPct: 12, mono: true },
          { key: 'bal', label: 'Balance Due', align: 'right', widthPct: 12, mono: true },
        ],
        rows: filteredInvoices.map((i) => ({
          cells: {
            inv: i.invoiceNumber,
            date: i.invoiceDate,
            buyer: i.partyName,
            taxable: formatInr(i.taxableTotal),
            gst: formatInr(i.cgstTotal + i.sgstTotal + i.igstTotal),
            grand: formatInr(i.grandTotal),
            bal: formatInr(i.balanceDue),
          },
        })),
        totals: [
          { label: 'Invoices', value: String(filteredInvoices.length) },
          { label: 'Taxable Sales', value: formatInr(taxableSalesSum) },
          { label: 'Output GST', value: formatInr(outputGstSum) },
          { label: 'Gross Sales', value: formatInr(salesSum), bold: true, accent: true },
        ],
        companyLegalName,
      });
    }

    if (tab === 'purchase') {
      return buildTabularReportDocument({
        id: 'core-report-purchase',
        title: 'Purchase Summary Report',
        subtitle: `Period: ${fromDate} to ${toDate}`,
        filenamePrefix: 'NOVAN_REPORT_PURCHASE',
        orientation: 'landscape',
        metaFields: periodMeta,
        columns: [
          { key: 'po', label: 'PO No.', align: 'left', widthPct: 16, mono: true },
          { key: 'date', label: 'Date', align: 'center', widthPct: 11, mono: true },
          { key: 'sup', label: 'Supplier', align: 'left', widthPct: 27 },
          { key: 'sub', label: 'Subtotal', align: 'right', widthPct: 12, mono: true },
          { key: 'gst', label: 'GST', align: 'right', widthPct: 11, mono: true },
          { key: 'tot', label: 'Total', align: 'right', widthPct: 12, mono: true },
          { key: 'st', label: 'Status', align: 'center', widthPct: 11 },
        ],
        rows: filteredPos.map((p) => ({
          cells: {
            po: p.poNumber,
            date: p.poDate,
            sup: p.supplierName,
            sub: formatInr(p.subtotal),
            gst: formatInr(p.totalGst),
            tot: formatInr(p.grandTotal),
            st: p.status,
          },
        })),
        totals: [
          { label: 'Purchase Orders', value: String(filteredPos.length) },
          { label: 'Input GST', value: formatInr(inputGstSum) },
          { label: 'Total Purchases', value: formatInr(purchaseSum), bold: true, accent: true },
        ],
        companyLegalName,
      });
    }

    if (tab === 'stock') {
      return buildTabularReportDocument({
        id: 'core-report-stock',
        title: 'Stock Valuation Report',
        subtitle: `Weighted Average Cost · ${filteredBalances.length} Balance Rows`,
        filenamePrefix: 'NOVAN_REPORT_STOCK_VALUATION',
        orientation: 'landscape',
        metaFields: periodMeta,
        columns: [
          { key: 'wh', label: 'Warehouse', align: 'left', widthPct: 22 },
          { key: 'sku', label: 'Code / Product', align: 'left', widthPct: 34 },
          { key: 'qty', label: 'Available', align: 'right', widthPct: 12, mono: true },
          { key: 'avg', label: 'Avg Cost', align: 'right', widthPct: 15, mono: true },
          { key: 'val', label: 'Stock Value', align: 'right', widthPct: 17, mono: true },
        ],
        rows: filteredBalances.map((b) => ({
          cells: {
            wh: b.warehouseName,
            sku: `${b.productCode} · ${b.productName}`,
            qty: b.availableQty,
            avg: formatInr(b.averageCost),
            val: formatInr(round2(b.availableQty * b.averageCost)),
          },
        })),
        totals: [
          { label: 'Total Stock Valuation', value: formatInr(stockValuation), bold: true, accent: true },
        ],
        companyLegalName,
      });
    }

    if (tab === 'production') {
      return buildTabularReportDocument({
        id: 'core-report-production',
        title: 'Production Summary Report',
        subtitle: `Period: ${fromDate} to ${toDate}`,
        filenamePrefix: 'NOVAN_REPORT_PRODUCTION',
        orientation: 'landscape',
        metaFields: periodMeta,
        columns: [
          { key: 'ord', label: 'Order No.', align: 'left', widthPct: 16, mono: true },
          { key: 'date', label: 'Date', align: 'center', widthPct: 12, mono: true },
          { key: 'model', label: 'Model / Colour', align: 'left', widthPct: 24 },
          { key: 'plan', label: 'Planned', align: 'right', widthPct: 10, mono: true },
          { key: 'done', label: 'Completed', align: 'right', widthPct: 10, mono: true },
          { key: 'cost', label: 'Unit Cost', align: 'right', widthPct: 14, mono: true },
          { key: 'st', label: 'Status', align: 'center', widthPct: 14 },
        ],
        rows: filteredProd.map((o) => ({
          cells: {
            ord: o.orderNumber,
            date: o.productionDate,
            model: `${o.vehicleModel} (${o.colour})`,
            plan: o.plannedQuantity,
            done: o.completedQuantity,
            cost: formatInr(o.unitProductionCost),
            st: o.status,
          },
        })),
        companyLegalName,
      });
    }

    if (tab === 'service_warranty') {
      return buildTabularReportDocument({
        id: 'core-report-service-warranty',
        title: 'Service & Warranty Summary',
        subtitle: `Period: ${fromDate} to ${toDate}`,
        filenamePrefix: 'NOVAN_REPORT_SERVICE_WARRANTY',
        orientation: 'landscape',
        metaFields: periodMeta,
        columns: [
          { key: 'type', label: 'Type', align: 'left', widthPct: 12 },
          { key: 'ref', label: 'Reference No.', align: 'left', widthPct: 18, mono: true },
          { key: 'party', label: 'Customer / Component', align: 'left', widthPct: 30 },
          { key: 'date', label: 'Date / Expiry', align: 'center', widthPct: 14, mono: true },
          { key: 'status', label: 'Status', align: 'center', widthPct: 12 },
          { key: 'amt', label: 'Amount', align: 'right', widthPct: 14, mono: true },
        ],
        rows: [
          ...filteredService.map((j) => ({
            cells: {
              type: 'Service Job',
              ref: j.jobCardNumber,
              party: j.customerName,
              date: j.serviceDate,
              status: j.status,
              amt: formatInr(j.grandTotal),
            },
          })),
          ...warranties.map((w) => ({
            cells: {
              type: 'Warranty',
              ref: w.registrationNumber,
              party: `${w.componentType} (${w.customerName || '-'})`,
              date: w.expiryDate,
              status: w.status,
              amt: '-',
            },
          })),
        ],
        totals: [
          { label: 'Service Jobs', value: String(filteredService.length) },
          { label: 'Service Revenue', value: formatInr(serviceRevenue), bold: true, accent: true },
          { label: 'Warranties', value: String(warranties.length) },
        ],
        companyLegalName,
      });
    }

    if (tab === 'gst') {
      const cgstSum = round2(filteredInvoices.reduce((s, i) => s + i.cgstTotal, 0));
      const sgstSum = round2(filteredInvoices.reduce((s, i) => s + i.sgstTotal, 0));
      const igstSum = round2(filteredInvoices.reduce((s, i) => s + i.igstTotal, 0));
      return buildTabularReportDocument({
        id: 'core-report-gst',
        title: 'GST Output vs Input Summary',
        subtitle: `Period: ${fromDate} to ${toDate}`,
        filenamePrefix: 'NOVAN_REPORT_GST',
        orientation: 'portrait',
        metaFields: periodMeta,
        columns: [
          { key: 'head', label: 'GST Component', align: 'left', widthPct: 55 },
          { key: 'basis', label: 'Source', align: 'left', widthPct: 20 },
          { key: 'amt', label: 'Amount (INR)', align: 'right', widthPct: 25, mono: true },
        ],
        rows: [
          { cells: { head: 'Output CGST', basis: 'Sales Invoices', amt: formatInr(cgstSum) } },
          { cells: { head: 'Output SGST', basis: 'Sales Invoices', amt: formatInr(sgstSum) } },
          { cells: { head: 'Output IGST', basis: 'Sales Invoices', amt: formatInr(igstSum) } },
          { cells: { head: 'Total Output GST', basis: 'Sales Total', amt: formatInr(outputGstSum) }, highlight: true },
          { cells: { head: 'Input GST Credit', basis: 'Purchase Orders', amt: formatInr(inputGstSum) } },
          { cells: { head: 'Net GST Liability (Output - Input)', basis: 'Net Payable', amt: formatInr(round2(outputGstSum - inputGstSum)) }, highlight: true },
        ],
        companyLegalName,
      });
    }

    if (tab === 'outstanding') {
      return buildTabularReportDocument({
        id: 'core-report-outstanding',
        title: 'Receivables & Payables Summary',
        subtitle: `As of ${toDate}`,
        filenamePrefix: 'NOVAN_REPORT_OUTSTANDING',
        orientation: 'portrait',
        metaFields: periodMeta,
        columns: [
          { key: 'cat', label: 'Party Group', align: 'left', widthPct: 45 },
          { key: 'cnt', label: 'Accounts', align: 'center', widthPct: 15, mono: true },
          { key: 'bal', label: 'Outstanding (INR)', align: 'right', widthPct: 40, mono: true },
        ],
        rows: [
          { cells: { cat: 'Dealer Receivables', cnt: dealers.length, bal: formatInr(dealerReceivables) } },
          { cells: { cat: 'Direct Customer Receivables', cnt: customers.length, bal: formatInr(custReceivables) } },
          { cells: { cat: 'Total Receivables', cnt: dealers.length + customers.length, bal: formatInr(round2(dealerReceivables + custReceivables)) }, highlight: true },
          { cells: { cat: 'Supplier / Vendor Payables', cnt: suppliers.length, bal: formatInr(supplierPayables) } },
          { cells: { cat: 'Net Working Position (Rec - Pay)', cnt: '-', bal: formatInr(round2(dealerReceivables + custReceivables - supplierPayables)) }, highlight: true },
        ],
        companyLegalName,
      });
    }

    // pnl
    const totalIncome = round2(taxableSalesSum + serviceRevenue);
    const totalOutflow = round2(purchaseSum - inputGstSum + approvedExpenseTotal);
    return buildTabularReportDocument({
      id: 'core-report-pnl',
      title: 'Operating Profit & Loss Statement',
      subtitle: `Period: ${fromDate} to ${toDate}`,
      filenamePrefix: 'NOVAN_REPORT_PNL',
      orientation: 'portrait',
      metaFields: periodMeta,
      columns: [
        { key: 'head', label: 'Particulars', align: 'left', widthPct: 68 },
        { key: 'amt', label: 'Amount (INR)', align: 'right', widthPct: 32, mono: true },
      ],
      rows: [
        { cells: { head: 'Net Taxable Sales Revenue', amt: formatInr(taxableSalesSum) } },
        { cells: { head: 'Service & Workshop Revenue', amt: formatInr(serviceRevenue) } },
        { cells: { head: 'Total Operating Revenue', amt: formatInr(totalIncome) }, highlight: true },
        { cells: { head: 'Purchases (Excl. Input GST)', amt: formatInr(round2(purchaseSum - inputGstSum)) } },
        { cells: { head: 'Approved Operating Expenses', amt: formatInr(approvedExpenseTotal) } },
        { cells: { head: 'Total Operating Cost', amt: formatInr(totalOutflow) }, highlight: true },
        { cells: { head: 'Operating Margin (Period)', amt: formatInr(round2(totalIncome - totalOutflow)) }, highlight: true },
      ],
      companyLegalName,
    });
  };

  const makePrintableFromExtended = () => {
    if (!activeExtendedSpec) return null;
    return buildTabularReportDocument({
      id: activeExtendedSpec.id,
      title: activeExtendedSpec.title,
      subtitle: activeExtendedSpec.subtitle,
      filenamePrefix: activeExtendedSpec.filenamePrefix,
      orientation: activeExtendedSpec.orientation,
      metaFields: activeExtendedSpec.metaFields,
      columns: activeExtendedSpec.columns.map((c) => ({
        key: c.key,
        label: c.label,
        align: c.align ?? 'left',
        widthPct: c.widthPct,
        mono: c.mono,
      })),
      rows: specToPrintableRows(activeExtendedSpec),
      tableFooterCells: activeExtendedSpec.footerCells,
      totals: activeExtendedSpec.totals,
      companyLegalName: company?.legalName || company?.name,
    });
  };

  const activeDispatchSpec = useMemo(() => {
    const filteredDsp = dispatches.filter(
      (d) =>
        inRange(d.dispatchDate) &&
        (warehouseId === 'ALL' || d.warehouseId === warehouseId),
    );
    const filteredComp = componentSerials.filter(
      (c) => warehouseId === 'ALL' || c.warehouseId === warehouseId,
    );
    const filteredVeh = vehicleSerials.filter(
      (v) => warehouseId === 'ALL' || v.warehouseId === warehouseId,
    );
    return buildDispatchReport(dispatchReportKey, filteredDsp, filteredVeh, filteredComp, filteredInvoices);
  }, [dispatchReportKey, dispatches, componentSerials, vehicleSerials, filteredInvoices, inRange, warehouseId]);

  const makePrintableFromDispatch = () =>
    buildTabularReportDocument({
      id: `dispatch-report-${activeDispatchSpec.key}`,
      title: activeDispatchSpec.title,
      subtitle: `${activeDispatchSpec.summary} · Period: ${fromDate} to ${toDate}`,
      filenamePrefix: `NOVAN_${activeDispatchSpec.key.toUpperCase()}`,
      orientation: 'landscape',
      metaFields: [
        { label: 'Period', value: `${fromDate} to ${toDate}` },
        { label: 'Warehouse', value: warehouseId === 'ALL' ? 'All Warehouses' : warehouses.find((w) => w.id === warehouseId)?.name || warehouseId },
      ],
      columns: activeDispatchSpec.columns.map((c) => ({
        key: c.key,
        label: c.label,
        align: c.align ?? 'left',
        mono: c.mono,
      })),
      rows: activeDispatchSpec.rows.map((r) => ({
        cells: Object.fromEntries(Object.entries(r).map(([k, v]) => [k, String(v ?? '—')])),
      })),
      companyLegalName: company?.legalName || company?.name,
    });

  const makeActivePrintableReport = () =>
    category === 'core'
      ? makePrintableFromCore()
      : category === 'dispatch'
        ? makePrintableFromDispatch()
        : makePrintableFromExtended();

  const handleExportCurrent = () => {
    if (category === 'dispatch') {
      exportToCsv(
        `novan-${activeDispatchSpec.key}-${fromDate}-to-${toDate}`,
        activeDispatchSpec.columns.map((c) => ({ key: c.key, label: c.label })),
        activeDispatchSpec.rows as unknown as Record<string, unknown>[],
      );
      return;
    }

    if (category !== 'core' && activeExtendedSpec) {
      const sample = activeExtendedSpec.csvRows[0];
      const headers = sample
        ? Object.keys(sample).map((k) => ({ key: k, label: k }))
        : activeExtendedSpec.columns.map((c) => ({ key: c.key, label: c.label }));
      exportToCsv(
        `${activeExtendedSpec.filenamePrefix.toLowerCase()}-${fromDate}-to-${toDate}`,
        headers,
        activeExtendedSpec.csvRows,
      );
      return;
    }

    if (tab === 'sales') {
      exportToCsv(
        'novan-report-sales',
        [
          { key: 'invoiceNumber', label: 'Invoice No' },
          { key: 'invoiceDate', label: 'Date' },
          { key: 'partyName', label: 'Buyer' },
          { key: 'taxableTotal', label: 'Taxable' },
          { key: 'cgstTotal', label: 'CGST' },
          { key: 'sgstTotal', label: 'SGST' },
          { key: 'igstTotal', label: 'IGST' },
          { key: 'grandTotal', label: 'Grand Total' },
          { key: 'balanceDue', label: 'Balance Due' },
        ],
        filteredInvoices as unknown as Record<string, unknown>[],
      );
    } else if (tab === 'purchase') {
      exportToCsv(
        'novan-report-purchase',
        [
          { key: 'poNumber', label: 'PO No' },
          { key: 'poDate', label: 'Date' },
          { key: 'supplierName', label: 'Supplier' },
          { key: 'subtotal', label: 'Subtotal' },
          { key: 'totalGst', label: 'GST' },
          { key: 'grandTotal', label: 'Total' },
          { key: 'status', label: 'Status' },
        ],
        filteredPos as unknown as Record<string, unknown>[],
      );
    } else if (tab === 'stock') {
      exportToCsv(
        'novan-report-stock-valuation',
        [
          { key: 'warehouseName', label: 'Warehouse' },
          { key: 'productCode', label: 'Code' },
          { key: 'productName', label: 'Product' },
          { key: 'availableQty', label: 'Available' },
          { key: 'averageCost', label: 'Avg Cost' },
        ],
        filteredBalances as unknown as Record<string, unknown>[],
      );
    } else if (tab === 'production') {
      exportToCsv(
        'novan-report-production',
        [
          { key: 'orderNumber', label: 'Order No' },
          { key: 'productionDate', label: 'Date' },
          { key: 'vehicleModel', label: 'Model' },
          { key: 'plannedQuantity', label: 'Planned' },
          { key: 'completedQuantity', label: 'Completed' },
          { key: 'unitProductionCost', label: 'Unit Cost' },
          { key: 'status', label: 'Status' },
        ],
        filteredProd as unknown as Record<string, unknown>[],
      );
    } else {
      exportToCsv(
        'novan-report-service',
        [
          { key: 'jobCardNumber', label: 'Job Card' },
          { key: 'serviceDate', label: 'Date' },
          { key: 'customerName', label: 'Customer' },
          { key: 'chassisNumber', label: 'Chassis' },
          { key: 'grandTotal', label: 'Amount' },
          { key: 'status', label: 'Status' },
        ],
        filteredService as unknown as Record<string, unknown>[],
      );
    }
  };

  const handleExtendedPdf = async () => {
    const doc = makeActivePrintableReport();
    if (!doc) return;
    setPdfBusy(true);
    try {
      const res = await generateDocumentPdf(doc, company);
      if (res.ok) {
        onNotify('success', `Downloaded ${res.filename}`);
      } else {
        onNotify('error', res.error || 'PDF generation failed.');
      }
    } finally {
      setPdfBusy(false);
    }
  };

  const handleExtendedPrintPreview = () => {
    const doc = makeActivePrintableReport();
    if (doc) openPrintPreview(doc);
  };

  const activeCategoryReports =
    category === 'model_ledger' ? MODEL_LEDGER_REPORTS : PAYMENT_REQUEST_REPORTS;

  return (
    <div id="print-mis-report" className="space-y-5">
      {/* Print Header */}
      <div className="hidden print-only border-b border-slate-300 pb-4 mb-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <BrandLogo src={company?.logoUrl} width={56} height={56} />
            <div>
              <div className="text-lg font-bold">{company?.legalName || company?.name || 'NOVAN MOTORS'}</div>
              <div className="text-xs text-slate-600">{company?.address || ''} · GSTIN: {company?.gstin || '—'}</div>
            </div>
          </div>
          <div className="text-right text-xs font-mono-tabular">
            <div className="font-bold uppercase">
              MIS REPORT: {category === 'core' ? tab.replace('_', ' / ') : category === 'dispatch' ? activeDispatchSpec.title : activeExtendedSpec?.title}
            </div>
            <div>Period: {fromDate} to {toDate}</div>
          </div>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#5B1026]/10 text-[#5B1026] flex items-center justify-center shrink-0">
            <BarChart3 className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">MIS, Ledger, Model, Payment &amp; Dispatch Reports</h1>
            <p className="text-xs text-slate-500">
              43 live ERP reports with Print Preview, vector A4 PDF download &amp; Excel CSV export
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {canExport && (
            <button
              type="button"
              onClick={handleExportCurrent}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              <Download className="w-3.5 h-3.5" /> Export CSV
            </button>
          )}
          {canPrint && (
            <>
              <button
                type="button"
                onClick={handleExtendedPrintPreview}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#5B1026] bg-[#FAF5F0] border border-[#D4AF75] rounded-lg hover:bg-[#F5EBD9]"
              >
                <Eye className="w-3.5 h-3.5" /> Print Preview
              </button>
              <button
                type="button"
                disabled={pdfBusy}
                onClick={() => void handleExtendedPdf()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#5B1026] hover:bg-[#801C3A] rounded-lg disabled:opacity-60"
              >
                <FileDown className="w-3.5 h-3.5" /> {pdfBusy ? 'Generating...' : 'Download PDF'}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Category Switcher */}
      <div className="flex flex-wrap gap-2 bg-white border border-[#E5D5DA] rounded-2xl p-1.5 no-print">
        <button
          type="button"
          onClick={() => setCategory('core')}
          className={`px-4 py-2 text-xs font-semibold rounded-xl transition-all ${
            category === 'core'
              ? 'bg-gradient-to-r from-[#5B1026] to-[#801C3A] text-[#F5E7C4] shadow-sm'
              : 'text-[#5B1026] hover:bg-[#FAF5F0]'
          }`}
        >
          Core ERP MIS (8)
        </button>
        <button
          type="button"
          onClick={() => {
            setCategory('model_ledger');
            setExtKey('dealer_ledger_stmt');
          }}
          className={`px-4 py-2 text-xs font-semibold rounded-xl transition-all ${
            category === 'model_ledger'
              ? 'bg-gradient-to-r from-[#5B1026] to-[#801C3A] text-[#F5E7C4] shadow-sm'
              : 'text-[#5B1026] hover:bg-[#FAF5F0]'
          }`}
        >
          Vehicle, BOM &amp; Ledger Reports (14)
        </button>
        <button
          type="button"
          onClick={() => {
            setCategory('payment_requests');
            setExtKey('pr_dept_wise');
          }}
          className={`px-4 py-2 text-xs font-semibold rounded-xl transition-all ${
            category === 'payment_requests'
              ? 'bg-gradient-to-r from-[#5B1026] to-[#801C3A] text-[#F5E7C4] shadow-sm'
              : 'text-[#5B1026] hover:bg-[#FAF5F0]'
          }`}
        >
          Payment Request Reports (14)
        </button>
        <button
          type="button"
          onClick={() => setCategory('dispatch')}
          className={`px-4 py-2 text-xs font-semibold rounded-xl transition-all ${
            category === 'dispatch'
              ? 'bg-gradient-to-r from-[#5B1026] to-[#801C3A] text-[#F5E7C4] shadow-sm'
              : 'text-[#5B1026] hover:bg-[#FAF5F0]'
          }`}
        >
          Dispatch &amp; Serial Reports (7)
        </button>
      </div>

      {/* Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-3 no-print">
        <div>
          <label className="block text-[11px] font-medium text-slate-500 mb-1">From Date</label>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
          />
        </div>
        <div>
          <label className="block text-[11px] font-medium text-slate-500 mb-1">To Date</label>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
          />
        </div>
        <div>
          <label className="block text-[11px] font-medium text-slate-500 mb-1">Branch</label>
          <select
            value={branchId}
            onChange={(e) => setBranchId(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
          >
            <option value="ALL">All Branches</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-medium text-slate-500 mb-1">Warehouse</label>
          <select
            value={warehouseId}
            onChange={(e) => setWarehouseId(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
          >
            <option value="ALL">All Warehouses</option>
            {warehouses.map((w) => (
              <option key={w.id} value={w.id}>{w.name}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-medium text-slate-500 mb-1">Model / Dealer</label>
          <select
            value={tab === 'sales' && category === 'core' || extKey === 'dealer_ledger_stmt' || extKey === 'dealer_outstanding' ? dealerId : modelFilter}
            onChange={(e) =>
              (tab === 'sales' && category === 'core') || extKey === 'dealer_ledger_stmt' || extKey === 'dealer_outstanding'
                ? setDealerId(e.target.value)
                : setModelFilter(e.target.value)
            }
            className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
          >
            <option value="ALL">
              {(tab === 'sales' && category === 'core') || extKey === 'dealer_ledger_stmt' || extKey === 'dealer_outstanding'
                ? 'All Dealers'
                : 'All Models'}
            </option>
            {(tab === 'sales' && category === 'core') || extKey === 'dealer_ledger_stmt' || extKey === 'dealer_outstanding'
              ? dealers.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)
              : distinctModels.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-medium text-slate-500 mb-1">Supplier</label>
          <select
            value={supplierId}
            onChange={(e) => setSupplierId(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
          >
            <option value="ALL">All Suppliers</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-medium text-slate-500 mb-1">Department</label>
          <select
            value={departmentFilter}
            onChange={(e) => setDepartmentFilter(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
          >
            <option value="ALL">All Departments</option>
            {ERP_DEPARTMENTS.map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Report Sub-Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-2 no-print">
        {category === 'core'
          ? (
              [
                ['sales', 'Sales Summary'],
                ['purchase', 'Purchase Summary'],
                ['stock', 'Stock Valuation'],
                ['production', 'Production Summary'],
                ['service_warranty', 'Service & Warranty'],
                ['gst', 'GST Output / Input'],
                ['outstanding', 'Receivables / Payables'],
                ['pnl', 'Operating P&L'],
              ] as [CoreReportTab, string][]
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setTab(k)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg ${
                  tab === k
                    ? 'bg-[#5B1026] text-white'
                    : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                {label}
              </button>
            ))
          : category === 'dispatch'
            ? DISPATCH_REPORT_META.map((meta) => (
                <button
                  key={meta.key}
                  type="button"
                  onClick={() => setDispatchReportKey(meta.key)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg ${
                    dispatchReportKey === meta.key
                      ? 'bg-[#5B1026] text-[#F5E7C4]'
                      : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {meta.label}
                </button>
              ))
            : activeCategoryReports.map((meta) => (
              <button
                key={meta.key}
                type="button"
                onClick={() => setExtKey(meta.key)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg ${
                  extKey === meta.key
                    ? 'bg-[#5B1026] text-[#F5E7C4]'
                    : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                {meta.label}
              </button>
            ))}
      </div>

      {loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-xs text-slate-500">
          Compiling live ERP report data...
        </div>
      ) : category === 'dispatch' ? (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-base font-bold text-[#3B0818]">{activeDispatchSpec.title}</h2>
              <p className="text-xs text-slate-500">{activeDispatchSpec.summary}</p>
            </div>
            <div className="px-3 py-1.5 rounded-lg border bg-[#FAF5F0] border-[#D4AF75] text-[#5B1026] text-xs font-bold font-mono-tabular">
              {activeDispatchSpec.rows.length} Record(s)
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#FAF6F7] border-y border-[#E5D5DA] text-[#5B1026]">
                <tr>
                  {activeDispatchSpec.columns.map((c) => (
                    <th
                      key={c.key}
                      className={`p-2 font-semibold whitespace-nowrap ${
                        c.align === 'right' ? 'text-right' : c.align === 'center' ? 'text-center' : 'text-left'
                      }`}
                    >
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {activeDispatchSpec.rows.length === 0 ? (
                  <tr>
                    <td colSpan={activeDispatchSpec.columns.length} className="p-8 text-center text-slate-400">
                      No records match the selected filters.
                    </td>
                  </tr>
                ) : (
                  activeDispatchSpec.rows.map((row, rIdx) => (
                    <tr key={rIdx} className="hover:bg-slate-50">
                      {activeDispatchSpec.columns.map((c) => (
                        <td
                          key={c.key}
                          className={`p-2 ${c.mono ? 'font-mono-tabular' : ''} ${
                            c.align === 'right' ? 'text-right' : c.align === 'center' ? 'text-center' : 'text-left'
                          }`}
                        >
                          {row[c.key] ?? '—'}
                        </td>
                      ))}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : category !== 'core' && activeExtendedSpec ? (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-base font-bold text-[#3B0818]">{activeExtendedSpec.title}</h2>
              <p className="text-xs text-slate-500">{activeExtendedSpec.subtitle}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {activeExtendedSpec.totals?.map((tot) => (
                <div
                  key={tot.label}
                  className={`px-3 py-1.5 rounded-lg border text-xs ${
                    tot.accent
                      ? 'bg-[#FAF5F0] border-[#D4AF75] text-[#5B1026] font-bold'
                      : 'bg-slate-50 border-slate-200 text-slate-700'
                  }`}
                >
                  <span className="text-[10px] uppercase mr-1.5 text-slate-500">{tot.label}:</span>
                  <span className="font-mono-tabular">{tot.value}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#FAF6F7] border-y border-[#E5D5DA] text-[#5B1026]">
                <tr>
                  {activeExtendedSpec.columns.map((c) => (
                    <th
                      key={c.key}
                      className={`p-2 font-semibold whitespace-nowrap ${
                        c.align === 'right'
                          ? 'text-right'
                          : c.align === 'center'
                            ? 'text-center'
                            : 'text-left'
                      }`}
                    >
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {activeExtendedSpec.rows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={activeExtendedSpec.columns.length}
                      className="p-8 text-center text-slate-400"
                    >
                      No records match the selected filters.
                    </td>
                  </tr>
                ) : (
                  activeExtendedSpec.rows.map((row, rIdx) => (
                    <tr key={rIdx} className="hover:bg-slate-50">
                      {activeExtendedSpec.columns.map((c) => (
                        <td
                          key={c.key}
                          className={`p-2 ${c.mono ? 'font-mono-tabular' : ''} ${
                            c.align === 'right'
                              ? 'text-right'
                              : c.align === 'center'
                                ? 'text-center'
                                : 'text-left'
                          }`}
                        >
                          {row[c.key] ?? '—'}
                        </td>
                      ))}
                    </tr>
                  ))
                )}
              </tbody>
              {activeExtendedSpec.footerCells && (
                <tfoot className="bg-[#FAF5F0] border-t-2 border-[#D4AF75] font-bold text-[#3B0818]">
                  <tr>
                    {activeExtendedSpec.columns.map((c) => (
                      <td
                        key={c.key}
                        className={`p-2 ${c.mono ? 'font-mono-tabular' : ''} ${
                          c.align === 'right'
                            ? 'text-right'
                            : c.align === 'center'
                              ? 'text-center'
                              : 'text-left'
                        }`}
                      >
                        {activeExtendedSpec.footerCells?.[c.key] ?? ''}
                      </td>
                    ))}
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          {tab === 'sales' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                <div className="p-3 bg-slate-50 rounded-lg">
                  <div className="text-slate-500">Invoices Count</div>
                  <div className="text-lg font-bold font-mono-tabular">{filteredInvoices.length}</div>
                </div>
                <div className="p-3 bg-slate-50 rounded-lg">
                  <div className="text-slate-500">Taxable Sales Value</div>
                  <div className="text-lg font-bold font-mono-tabular">{formatInr(taxableSalesSum)}</div>
                </div>
                <div className="p-3 bg-slate-50 rounded-lg">
                  <div className="text-slate-500">Gross Invoice Total</div>
                  <div className="text-lg font-bold font-mono-tabular text-[#5B1026]">{formatInr(salesSum)}</div>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-y border-slate-200">
                    <tr>
                      <th className="p-2 text-left">Invoice No</th>
                      <th className="p-2 text-left">Date</th>
                      <th className="p-2 text-left">Buyer</th>
                      <th className="p-2 text-right">Taxable</th>
                      <th className="p-2 text-right">GST</th>
                      <th className="p-2 text-right">Grand Total</th>
                      <th className="p-2 text-right">Balance Due</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {filteredInvoices.map((i) => (
                      <tr key={i.id}>
                        <td className="p-2 font-mono-tabular font-semibold">{i.invoiceNumber}</td>
                        <td className="p-2 font-mono-tabular">{i.invoiceDate}</td>
                        <td className="p-2">{i.partyName}</td>
                        <td className="p-2 text-right font-mono-tabular">{formatInr(i.taxableTotal)}</td>
                        <td className="p-2 text-right font-mono-tabular">{formatInr(i.cgstTotal + i.sgstTotal + i.igstTotal)}</td>
                        <td className="p-2 text-right font-mono-tabular font-semibold">{formatInr(i.grandTotal)}</td>
                        <td className="p-2 text-right font-mono-tabular">{formatInr(i.balanceDue)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'purchase' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                <div className="p-3 bg-slate-50 rounded-lg">
                  <div className="text-slate-500">Purchase Orders</div>
                  <div className="text-lg font-bold font-mono-tabular">{filteredPos.length}</div>
                </div>
                <div className="p-3 bg-slate-50 rounded-lg">
                  <div className="text-slate-500">Input GST Total</div>
                  <div className="text-lg font-bold font-mono-tabular">{formatInr(inputGstSum)}</div>
                </div>
                <div className="p-3 bg-slate-50 rounded-lg">
                  <div className="text-slate-500">Total Purchase Value</div>
                  <div className="text-lg font-bold font-mono-tabular text-[#5B1026]">{formatInr(purchaseSum)}</div>
                </div>
              </div>
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-y border-slate-200">
                  <tr>
                    <th className="p-2 text-left">PO No</th>
                    <th className="p-2 text-left">Date</th>
                    <th className="p-2 text-left">Supplier</th>
                    <th className="p-2 text-right">Subtotal</th>
                    <th className="p-2 text-right">GST</th>
                    <th className="p-2 text-right">Total</th>
                    <th className="p-2 text-left">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredPos.map((p) => (
                    <tr key={p.id}>
                      <td className="p-2 font-mono-tabular font-semibold">{p.poNumber}</td>
                      <td className="p-2 font-mono-tabular">{p.poDate}</td>
                      <td className="p-2">{p.supplierName}</td>
                      <td className="p-2 text-right font-mono-tabular">{formatInr(p.subtotal)}</td>
                      <td className="p-2 text-right font-mono-tabular">{formatInr(p.totalGst)}</td>
                      <td className="p-2 text-right font-mono-tabular font-semibold">{formatInr(p.grandTotal)}</td>
                      <td className="p-2">{p.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'stock' && (
            <div className="space-y-4">
              <div className="p-3 bg-slate-50 rounded-lg text-xs flex items-center justify-between">
                <span className="text-slate-600">Total Warehouse Stock Valuation (Weighted Avg Cost)</span>
                <span className="text-lg font-bold font-mono-tabular text-[#5B1026]">{formatInr(stockValuation)}</span>
              </div>
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-y border-slate-200">
                  <tr>
                    <th className="p-2 text-left">Warehouse</th>
                    <th className="p-2 text-left">SKU / Product</th>
                    <th className="p-2 text-right">Available</th>
                    <th className="p-2 text-right">Avg Cost</th>
                    <th className="p-2 text-right">Stock Value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredBalances.map((b) => (
                    <tr key={b.id}>
                      <td className="p-2">{b.warehouseName}</td>
                      <td className="p-2">{b.productCode} · {b.productName}</td>
                      <td className="p-2 text-right font-mono-tabular">{b.availableQty}</td>
                      <td className="p-2 text-right font-mono-tabular">{formatInr(b.averageCost)}</td>
                      <td className="p-2 text-right font-mono-tabular font-semibold">
                        {formatInr(b.availableQty * b.averageCost)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'production' && (
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-y border-slate-200">
                <tr>
                  <th className="p-2 text-left">Order No</th>
                  <th className="p-2 text-left">Date</th>
                  <th className="p-2 text-left">Model</th>
                  <th className="p-2 text-right">Planned</th>
                  <th className="p-2 text-right">Completed</th>
                  <th className="p-2 text-right">Unit Cost</th>
                  <th className="p-2 text-left">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredProd.map((o) => (
                  <tr key={o.id}>
                    <td className="p-2 font-mono-tabular font-semibold">{o.orderNumber}</td>
                    <td className="p-2 font-mono-tabular">{o.productionDate}</td>
                    <td className="p-2">{o.vehicleModel} ({o.colour})</td>
                    <td className="p-2 text-right font-mono-tabular">{o.plannedQuantity}</td>
                    <td className="p-2 text-right font-mono-tabular">{o.completedQuantity}</td>
                    <td className="p-2 text-right font-mono-tabular">{formatInr(o.unitProductionCost)}</td>
                    <td className="p-2">{o.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {tab === 'service_warranty' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
              <div>
                <h3 className="font-semibold text-slate-900 mb-2">
                  Service Jobs ({filteredService.length}) · Revenue: {formatInr(serviceRevenue)}
                </h3>
                <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
                  {filteredService.map((j) => (
                    <div key={j.id} className="p-2.5 flex justify-between">
                      <div>
                        <span className="font-mono-tabular font-semibold">{j.jobCardNumber}</span> · {j.customerName}
                      </div>
                      <span className="font-mono-tabular font-semibold">{formatInr(j.grandTotal)}</span>
                    </div>
                  ))}
                </div>
              </div>
              <div>
                <h3 className="font-semibold text-slate-900 mb-2">
                  Warranty Registrations ({warranties.length})
                </h3>
                <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
                  {warranties.map((w) => (
                    <div key={w.id} className="p-2.5 flex justify-between">
                      <div>
                        <span className="font-mono-tabular font-semibold">{w.registrationNumber}</span> · {w.componentType}
                      </div>
                      <span className="font-mono-tabular">{w.status} (Exp: {w.expiryDate})</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === 'gst' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
              <div className="p-4 border border-slate-200 rounded-xl">
                <div className="text-slate-500">Output GST (Sales Invoices)</div>
                <div className="text-xl font-bold font-mono-tabular text-slate-900 mt-1">{formatInr(outputGstSum)}</div>
                <div className="text-slate-500 mt-1 font-mono-tabular">
                  CGST: {formatInr(filteredInvoices.reduce((s, i) => s + i.cgstTotal, 0))} · SGST:{' '}
                  {formatInr(filteredInvoices.reduce((s, i) => s + i.sgstTotal, 0))} · IGST:{' '}
                  {formatInr(filteredInvoices.reduce((s, i) => s + i.igstTotal, 0))}
                </div>
              </div>
              <div className="p-4 border border-slate-200 rounded-xl">
                <div className="text-slate-500">Input GST Credit (Purchase Orders)</div>
                <div className="text-xl font-bold font-mono-tabular text-emerald-700 mt-1">{formatInr(inputGstSum)}</div>
              </div>
              <div className="p-4 border border-slate-200 rounded-xl">
                <div className="text-slate-500">Net GST Liability (Output - Input)</div>
                <div className="text-xl font-bold font-mono-tabular text-[#5B1026] mt-1">
                  {formatInr(round2(outputGstSum - inputGstSum))}
                </div>
              </div>
            </div>
          )}

          {tab === 'outstanding' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
              <div className="p-4 border border-slate-200 rounded-xl">
                <div className="text-slate-500">Dealer Receivables</div>
                <div className="text-xl font-bold font-mono-tabular text-amber-700 mt-1">{formatInr(dealerReceivables)}</div>
              </div>
              <div className="p-4 border border-slate-200 rounded-xl">
                <div className="text-slate-500">Direct Customer Receivables</div>
                <div className="text-xl font-bold font-mono-tabular text-amber-700 mt-1">{formatInr(custReceivables)}</div>
              </div>
              <div className="p-4 border border-slate-200 rounded-xl">
                <div className="text-slate-500">Supplier Payables</div>
                <div className="text-xl font-bold font-mono-tabular text-red-700 mt-1">{formatInr(supplierPayables)}</div>
              </div>
            </div>
          )}

          {tab === 'pnl' && (
            <div className="max-w-xl space-y-2 text-xs">
              <div className="flex justify-between py-2 border-b border-slate-200">
                <span>Net Taxable Sales + Service Revenue</span>
                <span className="font-mono-tabular font-semibold">{formatInr(taxableSalesSum + serviceRevenue)}</span>
              </div>
              <div className="flex justify-between py-2 border-b border-slate-200">
                <span>Less: Approved Purchases &amp; Expenses</span>
                <span className="font-mono-tabular text-red-700">
                  {formatInr(round2(purchaseSum - inputGstSum + approvedExpenseTotal))}
                </span>
              </div>
              <div className="flex justify-between py-2.5 text-sm font-bold">
                <span>Operating Margin (Period)</span>
                <span className="font-mono-tabular text-[#5B1026]">
                  {formatInr(round2(taxableSalesSum + serviceRevenue - (purchaseSum - inputGstSum + approvedExpenseTotal)))}
                </span>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
