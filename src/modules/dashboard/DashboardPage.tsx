import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import {
  AlertTriangle,
  ArrowRight,
  ClipboardCheck,
  ClipboardList,
  Factory,
  FileText,
  IndianRupee,
  Package,
  Plus,
  RefreshCw,
  ShoppingCart,
  Truck,
  Warehouse as WarehouseIcon,
  Wrench,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { t } from '../../i18n/translations.ts';
import { db, extractFriendlyError } from '../../lib/firebase.ts';
import { hasPermission } from '../../lib/permissions.ts';
import { formatInr, formatTimestamp } from '../../lib/validators.ts';
import {
  listAuditLogs,
  listBranches,
  listProducts,
  listWarehouses,
} from '../../services/erpService.ts';
import { listCustomers, listDealers, listSuppliers } from '../../services/partyService.ts';
import {
  listGrns,
  listPurchaseOrders,
  listStockBalances,
} from '../../services/procurementInventoryService.ts';
import { listProductionOrders } from '../../services/manufacturingService.ts';
import { listExpenses, listSalesInvoices } from '../../services/salesFinanceService.ts';
import {
  listDispatches,
  listGatePasses,
  listServiceJobs,
} from '../../services/dispatchServiceWarrantyService.ts';
import type {
  AuditLog,
  Branch,
  Customer,
  Dealer,
  DispatchRecord,
  ExpenseRecord,
  GatePass,
  GrnRecord,
  Product,
  ProductionOrder,
  PurchaseOrder,
  SalesInvoice,
  ServiceJob,
  StockBalance,
  Supplier,
  Warehouse,
} from '../../types/erp.ts';
import type { NavRoute } from '../../components/layout/Sidebar.tsx';
import { AnimatedCounter } from '../../components/3d/AnimatedCounter.tsx';
import { ThreeDButton } from '../../components/3d/ThreeDButton.tsx';
import { ThreeDDashboardCard } from '../../components/3d/ThreeDDashboardCard.tsx';
import { BrandLogo } from '../../components/common/BrandLogo.tsx';
import { PrintButton } from '../../components/common/PrintButton.tsx';
import { PrintHeader } from '../../components/common/PrintHeader.tsx';
import { StatusBadge } from '../../components/common/StatusBadge.tsx';

interface DashboardPageProps {
  onNavigate: (route: NavRoute, openCreate?: boolean) => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({ onNavigate, onNotify }) => {
  const { actor, company, profile, language } = useAuth();
  const prefersReduced = useReducedMotion();

  const [branches, setBranches] = useState<Branch[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [invoices, setInvoices] = useState<SalesInvoice[]>([]);
  const [pos, setPos] = useState<PurchaseOrder[]>([]);
  const [grns, setGrns] = useState<GrnRecord[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);
  const [balances, setBalances] = useState<StockBalance[]>([]);
  const [prodOrders, setProdOrders] = useState<ProductionOrder[]>([]);
  const [dispatches, setDispatches] = useState<DispatchRecord[]>([]);
  const [gatePasses, setGatePasses] = useState<GatePass[]>([]);
  const [serviceJobs, setServiceJobs] = useState<ServiceJob[]>([]);
  const [dealers, setDealers] = useState<Dealer[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [loading, setLoading] = useState(true);

  const loadDashboard = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    try {
      const [br, wh, pr, lg, inv, poList, grnList, expList, bal, prd, dsp, gp, srv, dlr, cust, sup] =
        await Promise.all([
          hasPermission(profile, 'branches', 'view') ? listBranches(actor) : Promise.resolve([]),
          hasPermission(profile, 'warehouses', 'view') ? listWarehouses(actor) : Promise.resolve([]),
          hasPermission(profile, 'products', 'view') ? listProducts(actor) : Promise.resolve([]),
          hasPermission(profile, 'audit_logs', 'view') ? listAuditLogs(actor, 10) : Promise.resolve([]),
          hasPermission(profile, 'invoices', 'view') ? listSalesInvoices(actor) : Promise.resolve([]),
          hasPermission(profile, 'purchase', 'view') ? listPurchaseOrders(actor) : Promise.resolve([]),
          hasPermission(profile, 'grn', 'view') ? listGrns(actor) : Promise.resolve([]),
          hasPermission(profile, 'expenses', 'view') ? listExpenses(actor) : Promise.resolve([]),
          hasPermission(profile, 'inventory', 'view') ? listStockBalances(actor) : Promise.resolve([]),
          hasPermission(profile, 'manufacturing', 'view') ? listProductionOrders(actor) : Promise.resolve([]),
          hasPermission(profile, 'dispatch', 'view') ? listDispatches(actor) : Promise.resolve([]),
          hasPermission(profile, 'gate_pass', 'view') ? listGatePasses(actor) : Promise.resolve([]),
          hasPermission(profile, 'service', 'view') ? listServiceJobs(actor) : Promise.resolve([]),
          hasPermission(profile, 'dealers', 'view') ? listDealers(actor) : Promise.resolve([]),
          hasPermission(profile, 'customers', 'view') ? listCustomers(actor) : Promise.resolve([]),
          hasPermission(profile, 'suppliers', 'view') ? listSuppliers(actor) : Promise.resolve([]),
        ]);
      setBranches(br);
      setWarehouses(wh);
      setProducts(pr);
      setLogs(lg);
      setInvoices(inv);
      setPos(poList);
      setGrns(grnList);
      setExpenses(expList);
      setBalances(bal);
      setProdOrders(prd);
      setDispatches(dsp);
      setGatePasses(gp);
      setServiceJobs(srv);
      setDealers(dlr);
      setCustomers(cust);
      setSuppliers(sup);
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setLoading(false);
    }
  }, [actor, profile, onNotify]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  // Lightweight real-time Firestore subscription for recent audit activity
  useEffect(() => {
    if (!actor || !hasPermission(profile, 'audit_logs', 'view')) return;
    const constraints = [
      where('companyId', '==', actor.companyId),
      ...(actor.isAdmin ? [] : [where('userId', '==', actor.uid)]),
      limit(10),
    ];
    const q = query(collection(db, 'audit_logs'), ...constraints);
    const unsub = onSnapshot(
      q,
      (snap) => {
        const rows = snap.docs.map((d) => d.data() as AuditLog);
        rows.sort((a, b) => {
          const ta =
            a.createdAt && typeof a.createdAt === 'object' && 'toMillis' in a.createdAt
              ? (a.createdAt as { toMillis: () => number }).toMillis()
              : 0;
          const tb =
            b.createdAt && typeof b.createdAt === 'object' && 'toMillis' in b.createdAt
              ? (b.createdAt as { toMillis: () => number }).toMillis()
              : 0;
          return tb - ta;
        });
        setLogs(rows);
      },
      () => {
        // Ignore transient offline/listener error; manual refresh remains available
      },
    );
    return unsub;
  }, [actor, profile]);

  const metrics = useMemo(() => {
    const totalSales = invoices.reduce((s, i) => s + (i.grandTotal || 0), 0);
    const totalPurchases = pos.reduce((s, p) => s + (p.grandTotal || 0), 0);
    const stockValuation = balances.reduce(
      (s, b) => s + (b.availableQty || 0) * (b.averageCost || 0),
      0,
    );
    const totalUnitsInStock = balances.reduce((s, b) => s + (b.availableQty || 0), 0);
    const activeAssembly = prodOrders.filter(
      (p) => p.status !== 'Finished Goods Approved' && p.status !== 'Rejected',
    ).length;
    const pendingGrn = grns.filter((g) => g.status === 'Draft' || g.status === 'Submitted').length;
    const pendingExpenses = expenses.filter((e) => e.status === 'Pending').length;
    const activeDispatches = dispatches.filter((d) => d.status !== 'Delivered').length;
    const openGatePasses = gatePasses.filter((g) => g.status === 'Issued').length;
    const openService = serviceJobs.filter(
      (s) => s.status !== 'Completed' && s.status !== 'Delivered',
    ).length;
    const completedService = serviceJobs.filter(
      (s) => s.status === 'Completed' || s.status === 'Delivered',
    ).length;
    const totalReceivables =
      dealers.reduce((s, d) => s + (d.outstandingAmount || 0), 0) +
      customers.reduce((s, c) => s + (c.currentBalance || 0), 0);
    const totalPayables = suppliers.reduce((s, p) => s + (p.payableAmount || 0), 0);

    return {
      totalSales,
      totalPurchases,
      stockValuation,
      totalUnitsInStock,
      activeAssembly,
      pendingGrn,
      pendingExpenses,
      activeDispatches,
      openGatePasses,
      openService,
      completedService,
      totalReceivables,
      totalPayables,
      activeBranches: branches.filter((b) => b.status === 'active').length,
      activeWarehouses: warehouses.filter((w) => w.status === 'active').length,
      activeProducts: products.filter((p) => p.status === 'active').length,
    };
  }, [
    invoices,
    pos,
    balances,
    prodOrders,
    grns,
    expenses,
    dispatches,
    gatePasses,
    serviceJobs,
    dealers,
    customers,
    suppliers,
    branches,
    warehouses,
    products,
  ]);

  const financeBars = useMemo(() => {
    const items = [
      { label: 'Sales', value: metrics.totalSales, color: 'from-[#801C3A] to-[#5B1026]' },
      { label: 'Purchases', value: metrics.totalPurchases, color: 'from-[#C89B54] to-[#9C7230]' },
      { label: 'Stock Value', value: metrics.stockValuation, color: 'from-[#5B1026] to-[#320614]' },
      { label: 'Receivables', value: metrics.totalReceivables, color: 'from-[#EAD2A2] to-[#C2974E]' },
      { label: 'Payables', value: metrics.totalPayables, color: 'from-[#9A294B] to-[#69132C]' },
    ];
    const maxVal = Math.max(1, ...items.map((i) => i.value));
    return items.map((item) => ({
      ...item,
      pct: item.value > 0 ? Math.max(8, Math.round((item.value / maxVal) * 100)) : 4,
    }));
  }, [metrics]);

  const warehouseStockChart = useMemo(() => {
    const byWh = new Map<string, { name: string; value: number; units: number }>();
    for (const b of balances) {
      const prev = byWh.get(b.warehouseId) ?? { name: b.warehouseName, value: 0, units: 0 };
      prev.value += (b.availableQty || 0) * (b.averageCost || 0);
      prev.units += b.availableQty || 0;
      byWh.set(b.warehouseId, prev);
    }
    const entries = Array.from(byWh.values()).sort((a, b) => b.value - a.value).slice(0, 6);
    const maxVal = entries.length > 0 ? Math.max(1, entries[0].value) : 1;
    return entries.map((e) => ({ ...e, pct: Math.round((e.value / maxVal) * 100) }));
  }, [balances]);

  const recentTransactions = useMemo(() => {
    const rows = [
      ...invoices.slice(0, 4).map((i) => ({
        id: `inv-${i.id}`,
        title: `Invoice ${i.invoiceNumber} · ${i.partyName}`,
        date: i.invoiceDate,
        amount: i.grandTotal,
        kind: 'Sales',
        route: 'invoices' as NavRoute,
      })),
      ...pos.slice(0, 4).map((p) => ({
        id: `po-${p.id}`,
        title: `PO ${p.poNumber} · ${p.supplierName}`,
        date: p.poDate,
        amount: p.grandTotal,
        kind: 'Purchase',
        route: 'purchase' as NavRoute,
      })),
    ];
    return rows.sort((a, b) => (b.date || '').localeCompare(a.date || '')).slice(0, 6);
  }, [invoices, pos]);

  const lowStockCount = useMemo(() => {
    const qtyByProd = new Map<string, number>();
    for (const b of balances) {
      qtyByProd.set(b.productId, (qtyByProd.get(b.productId) ?? 0) + (b.availableQty || 0));
    }
    return products.filter(
      (p) => p.minimumStock > 0 && (qtyByProd.get(p.id) ?? 0) <= p.minimumStock,
    ).length;
  }, [balances, products]);

  const companyIncomplete =
    !company?.gstin?.trim() || !company?.address?.trim() || !company?.phone?.trim();

  const totalPendingApprovals = metrics.pendingGrn + metrics.pendingExpenses;

  return (
    <div id="print-dashboard-summary" className="space-y-6">
      <PrintHeader
        title="Executive ERP Summary"
        subtitle={`${metrics.activeBranches} Branch(es) · ${metrics.activeWarehouses} Warehouse(s) · ${metrics.activeProducts} Active SKUs`}
      />

      {/* 3D Maroon Hero Command Header */}
      <section className="relative overflow-hidden rounded-3xl novan-maroon-bg border border-[#D4AF75]/35 p-5 sm:p-6 text-white shadow-[0_22px_50px_-22px_rgba(32,4,13,0.6)] no-print">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-14 -top-14 w-56 h-56 rounded-full border border-[#D4AF75]/25"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-6 -top-6 w-40 h-40 rounded-full border border-[#EAD2A2]/20"
        />

        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <div className="rounded-full p-1 border border-[#D4AF75]/50 bg-[#2B0612]/55 shadow-lg shrink-0">
              <BrandLogo src={company?.logoUrl} width={58} height={58} />
            </div>
            <div className="min-w-0">
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight novan-gold-text truncate">
                {company?.name || 'NOVAN MOTORS'} Command Center
              </h1>
              <p className="text-xs text-[#F0DFE3]/85 mt-1">
                {metrics.activeBranches} Branch(es) · {metrics.activeWarehouses} Warehouse(s) ·{' '}
                {metrics.activeProducts} Active SKUs · INR (₹)
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start md:self-auto shrink-0">
            <ThreeDButton
              variant="gold"
              icon={<ClipboardCheck className="w-3.5 h-3.5" />}
              onClick={() => onNavigate('approvals')}
            >
              Approval Centre ({totalPendingApprovals})
            </ThreeDButton>
            {hasPermission(profile, 'dashboard', 'print') && (
              <PrintButton
                targetId="print-dashboard-summary"
                documentTitle="NOVAN-Executive-Dashboard-Summary"
                label="Print Summary"
                orientation="landscape"
                onNotify={onNotify}
              />
            )}
            <button
              type="button"
              onClick={() => void loadDashboard()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#F5E7CA] bg-white/10 hover:bg-white/18 border border-[#D4AF75]/35 rounded-lg transition-colors whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>
      </section>

      {companyIncomplete && hasPermission(profile, 'company', 'edit') && (
        <div className="bg-gradient-to-r from-[#FFF9EC] to-[#FDF3DD] border border-[#D4AF75]/60 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-[#9C7230] shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-semibold text-[#3B0818]">
                Complete Official Company Profile
              </h2>
              <p className="text-xs text-[#6B4E20] mt-0.5">
                Configure GSTIN, factory address, phone, and bank details in Company Settings for GST Invoices, Gate Passes, and Smart Cards.
              </p>
            </div>
          </div>
          <ThreeDButton
            variant="primary"
            onClick={() => onNavigate('company')}
            icon={<ArrowRight className="w-3.5 h-3.5" />}
          >
            Configure Company
          </ThreeDButton>
        </div>
      )}

      {/* Floating 3D KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <ThreeDDashboardCard
          tone="maroon"
          delay={0}
          onClick={() => hasPermission(profile, 'invoices', 'view') && onNavigate('invoices')}
        >
          <div className="flex items-center justify-between text-xs text-[#EAD2A2]/90">
            <span>Total Sales (GST Invoices)</span>
            <IndianRupee className="w-4 h-4 text-[#EAD2A2]" />
          </div>
          <div className="mt-2.5 text-2xl font-bold font-mono-tabular text-white">
            {loading ? '—' : <AnimatedCounter value={metrics.totalSales} formatter={formatInr} />}
          </div>
          <div className="mt-1.5 text-xs text-[#F0DFE3]/75 font-mono-tabular">
            Receivables: {loading ? '—' : formatInr(metrics.totalReceivables)}
          </div>
        </ThreeDDashboardCard>

        <ThreeDDashboardCard
          tone="light"
          delay={0.05}
          onClick={() => hasPermission(profile, 'purchase', 'view') && onNavigate('purchase')}
        >
          <div className="flex items-center justify-between text-xs text-[#6E4F59]">
            <span>Purchase & Payables</span>
            <ShoppingCart className="w-4 h-4 text-[#801C3A]" />
          </div>
          <div className="mt-2.5 text-2xl font-bold font-mono-tabular text-[#3B0818]">
            {loading ? '—' : <AnimatedCounter value={metrics.totalPurchases} formatter={formatInr} />}
          </div>
          <div className="mt-1.5 text-xs text-[#6E4F59] font-mono-tabular">
            Payables: {loading ? '—' : formatInr(metrics.totalPayables)} · Open GRNs: {metrics.pendingGrn}
          </div>
        </ThreeDDashboardCard>

        <ThreeDDashboardCard
          tone="gold"
          delay={0.1}
          onClick={() => hasPermission(profile, 'inventory', 'view') && onNavigate('inventory')}
        >
          <div className="flex items-center justify-between text-xs text-[#5B4016]">
            <span>Live Stock Valuation</span>
            <WarehouseIcon className="w-4 h-4 text-[#5B1026]" />
          </div>
          <div className="mt-2.5 text-2xl font-bold font-mono-tabular text-[#3B0818]">
            {loading ? '—' : <AnimatedCounter value={metrics.stockValuation} formatter={formatInr} />}
          </div>
          <div className="mt-1.5 text-xs text-[#5B4016] font-mono-tabular">
            <AnimatedCounter value={metrics.totalUnitsInStock} /> units · Low-stock: {lowStockCount}
          </div>
        </ThreeDDashboardCard>

        <ThreeDDashboardCard
          tone="light"
          delay={0.15}
          onClick={() => hasPermission(profile, 'manufacturing', 'view') && onNavigate('manufacturing')}
        >
          <div className="flex items-center justify-between text-xs text-[#6E4F59]">
            <span>Manufacturing & Fleet Ops</span>
            <Factory className="w-4 h-4 text-[#801C3A]" />
          </div>
          <div className="mt-2.5 text-2xl font-bold font-mono-tabular text-[#3B0818]">
            {loading ? (
              '—'
            ) : (
              <>
                <AnimatedCounter value={metrics.activeAssembly} /> /{' '}
                <AnimatedCounter value={metrics.openService} />
              </>
            )}
          </div>
          <div className="mt-1.5 text-xs text-[#6E4F59] font-mono-tabular">
            Assembly / Service Open · Dispatches: {metrics.activeDispatches}
          </div>
        </ThreeDDashboardCard>
      </div>

      {/* Animated 3D Sales / Purchase / Stock Chart + Inventory Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <ThreeDDashboardCard className="lg:col-span-7" tiltEnabled={false} delay={0.18}>
          <div className="flex items-center justify-between mb-5">
            <div>
              <h2 className="text-sm font-bold text-[#3B0818]">
                Financial & Stock Overview (INR ₹)
              </h2>
              <p className="text-xs text-[#6E4F59] mt-0.5">
                Live Firestore totals across Sales, Procurement, Inventory, and Ledgers
              </p>
            </div>
            <IndianRupee className="w-4 h-4 text-[#D4AF75]" />
          </div>

          <div className="h-56 flex items-end justify-around gap-3 sm:gap-5 px-2 pt-4 border-b border-[#E8DCE0]">
            {financeBars.map((bar, idx) => (
              <div key={bar.label} className="flex-1 flex flex-col items-center h-full justify-end min-w-0 group">
                <div className="text-[10px] font-mono-tabular font-semibold text-[#5B1026] mb-1.5 truncate max-w-full">
                  {loading ? '—' : formatInr(bar.value).replace('.00', '')}
                </div>
                <motion.div
                  initial={prefersReduced ? false : { scaleY: 0 }}
                  animate={{ scaleY: 1 }}
                  transition={{ duration: 0.55, delay: 0.1 + idx * 0.06, ease: [0.16, 1, 0.3, 1] }}
                  style={{ height: `${bar.pct}%`, transformOrigin: 'bottom center' }}
                  title={`${bar.label}: ${formatInr(bar.value)}`}
                  className={`w-full max-w-[54px] bg-gradient-to-t ${bar.color} novan-bar-3d group-hover:brightness-110 transition-all`}
                />
              </div>
            ))}
          </div>
          <div className="flex items-center justify-around gap-3 sm:gap-5 px-2 pt-2.5">
            {financeBars.map((bar) => (
              <span key={bar.label} className="flex-1 text-center text-[11px] font-medium text-[#5E424C] truncate">
                {bar.label}
              </span>
            ))}
          </div>
        </ThreeDDashboardCard>

        <ThreeDDashboardCard className="lg:col-span-5" tiltEnabled={false} delay={0.22}>
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-bold text-[#3B0818]">Warehouse Stock Value</h2>
            <Package className="w-4 h-4 text-[#801C3A]" />
          </div>
          {warehouseStockChart.length === 0 ? (
            <p className="py-12 text-center text-xs text-[#6E4F59]">
              No inventory balances posted yet. Post Opening Stock or approve a GRN to visualize stock valuation.
            </p>
          ) : (
            <div className="space-y-3.5">
              {warehouseStockChart.map((w, idx) => (
                <div key={w.name} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs gap-2">
                    <span className="font-medium text-[#3B0818] truncate">{w.name}</span>
                    <span className="font-mono-tabular font-semibold text-[#5B1026] shrink-0">
                      {formatInr(w.value)} · {w.units}
                    </span>
                  </div>
                  <div className="w-full h-2.5 bg-[#EFE8EB] rounded-full overflow-hidden shadow-inner">
                    <motion.div
                      initial={prefersReduced ? false : { scaleX: 0 }}
                      animate={{ scaleX: 1 }}
                      transition={{ duration: 0.5, delay: 0.1 + idx * 0.05, ease: [0.16, 1, 0.3, 1] }}
                      style={{ width: `${w.pct}%`, transformOrigin: 'left center' }}
                      className="h-full bg-gradient-to-r from-[#5B1026] via-[#801C3A] to-[#D4AF75] rounded-full"
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </ThreeDDashboardCard>
      </div>

      {/* Quick Actions */}
      <section className="novan-3d-surface rounded-2xl p-5 no-print">
        <h2 className="text-sm font-bold text-[#3B0818] mb-3">{t(language, 'quickActions')}</h2>
        <div className="flex flex-wrap gap-2.5">
          {hasPermission(profile, 'invoices', 'add') && (
            <ThreeDButton
              variant="primary"
              icon={<FileText className="w-3.5 h-3.5" />}
              onClick={() => onNavigate('invoices')}
            >
              New GST Invoice
            </ThreeDButton>
          )}
          {hasPermission(profile, 'purchase', 'add') && (
            <ThreeDButton
              variant="outline"
              icon={<ShoppingCart className="w-3.5 h-3.5" />}
              onClick={() => onNavigate('purchase')}
            >
              Purchase Order
            </ThreeDButton>
          )}
          {hasPermission(profile, 'manufacturing', 'add') && (
            <ThreeDButton
              variant="outline"
              icon={<Factory className="w-3.5 h-3.5" />}
              onClick={() => onNavigate('manufacturing')}
            >
              EV Assembly Order
            </ThreeDButton>
          )}
          {hasPermission(profile, 'dispatch', 'add') && (
            <ThreeDButton
              variant="outline"
              icon={<Truck className="w-3.5 h-3.5" />}
              onClick={() => onNavigate('dispatch')}
            >
              Dispatch & Challan
            </ThreeDButton>
          )}
          {hasPermission(profile, 'service', 'add') && (
            <ThreeDButton
              variant="outline"
              icon={<Wrench className="w-3.5 h-3.5" />}
              onClick={() => onNavigate('service')}
            >
              Service Job Card
            </ThreeDButton>
          )}
          {hasPermission(profile, 'products', 'add') && (
            <ThreeDButton
              variant="outline"
              icon={<Plus className="w-3.5 h-3.5" />}
              onClick={() => onNavigate('products', true)}
            >
              New Product SKU
            </ThreeDButton>
          )}
        </div>
      </section>

      {/* Pending Approvals & Service Snapshot */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
        <ThreeDDashboardCard onClick={() => onNavigate('grn')} delay={0.04}>
          <div className="text-[#6E4F59]">Pending GRN Approvals</div>
          <div className="text-xl font-bold font-mono-tabular text-[#5B1026] mt-1.5">
            <AnimatedCounter value={metrics.pendingGrn} />
          </div>
          <div className="text-[11px] text-[#801C3A] mt-1 inline-flex items-center gap-1 font-medium">
            Review GRNs <ArrowRight className="w-3 h-3" />
          </div>
        </ThreeDDashboardCard>

        <ThreeDDashboardCard onClick={() => onNavigate('expenses')} delay={0.08}>
          <div className="text-[#6E4F59]">Pending Expenses</div>
          <div className="text-xl font-bold font-mono-tabular text-[#5B1026] mt-1.5">
            <AnimatedCounter value={metrics.pendingExpenses} />
          </div>
          <div className="text-[11px] text-[#801C3A] mt-1 inline-flex items-center gap-1 font-medium">
            Approve Vouchers <ArrowRight className="w-3 h-3" />
          </div>
        </ThreeDDashboardCard>

        <ThreeDDashboardCard onClick={() => onNavigate('service')} delay={0.12}>
          <div className="text-[#6E4F59]">Service Job Cards</div>
          <div className="text-xl font-bold font-mono-tabular text-[#5B1026] mt-1.5">
            <AnimatedCounter value={metrics.openService} /> Open
          </div>
          <div className="text-[11px] text-[#6E4F59] mt-1 font-mono-tabular">
            {metrics.completedService} completed / delivered
          </div>
        </ThreeDDashboardCard>

        <ThreeDDashboardCard onClick={() => onNavigate('gate_pass')} delay={0.16}>
          <div className="text-[#6E4F59]">Gate Passes & Dispatch</div>
          <div className="text-xl font-bold font-mono-tabular text-[#5B1026] mt-1.5">
            <AnimatedCounter value={metrics.openGatePasses} /> / <AnimatedCounter value={metrics.activeDispatches} />
          </div>
          <div className="text-[11px] text-[#801C3A] mt-1 inline-flex items-center gap-1 font-medium">
            Open Dispatch <ArrowRight className="w-3 h-3" />
          </div>
        </ThreeDDashboardCard>
      </div>

      {/* Recent Transactions & Real-Time Audit Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <ThreeDDashboardCard className="lg:col-span-5" tiltEnabled={false}>
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-bold text-[#3B0818]">Recent Transactions</h2>
            <FileText className="w-4 h-4 text-[#801C3A]" />
          </div>
          {recentTransactions.length === 0 ? (
            <p className="text-xs text-[#6E4F59] py-8 text-center">
              No sales invoices or purchase orders recorded yet.
            </p>
          ) : (
            <div className="divide-y divide-[#EFE8EB]">
              {recentTransactions.map((tx) => (
                <button
                  key={tx.id}
                  type="button"
                  onClick={() => onNavigate(tx.route)}
                  className="w-full text-left py-2.5 flex items-center justify-between gap-3 text-xs hover:bg-[#FAF5F0] -mx-2 px-2 rounded-lg transition-colors"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-[#2E1A21] truncate">{tx.title}</div>
                    <div className="text-[11px] text-[#6E4F59] mt-0.5 font-mono-tabular">
                      {tx.kind} · {tx.date}
                    </div>
                  </div>
                  <span className="font-mono-tabular font-semibold text-[#5B1026] shrink-0">
                    {formatInr(tx.amount)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </ThreeDDashboardCard>

        <ThreeDDashboardCard className="lg:col-span-7" tiltEnabled={false}>
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <ClipboardList className="w-4 h-4 text-[#801C3A]" />
              <h2 className="text-sm font-bold text-[#3B0818]">Recent Database Audit Activity</h2>
            </div>
            {hasPermission(profile, 'audit_logs', 'view') && (
              <button
                type="button"
                onClick={() => onNavigate('audit_logs')}
                className="text-xs font-semibold text-[#801C3A] hover:underline"
              >
                View All Logs
              </button>
            )}
          </div>
          {logs.length === 0 ? (
            <p className="text-xs text-[#6E4F59] py-8 text-center">No audit events recorded yet.</p>
          ) : (
            <div className="divide-y divide-[#EFE8EB]">
              {logs.slice(0, 6).map((l) => (
                <div key={l.id} className="py-2.5 flex items-start justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="font-medium text-[#2E1A21]">{l.summary}</div>
                    <div className="text-[11px] text-[#6E4F59] mt-0.5">
                      {l.userEmail} · <span className="font-mono-tabular uppercase">{l.module}</span> ·{' '}
                      <span className="font-mono-tabular">{formatTimestamp(l.createdAt)}</span>
                    </div>
                  </div>
                  <StatusBadge status={l.status} />
                </div>
              ))}
            </div>
          )}
        </ThreeDDashboardCard>
      </div>
    </div>
  );
};
