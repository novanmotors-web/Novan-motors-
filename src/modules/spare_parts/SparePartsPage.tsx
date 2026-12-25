import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Cog, Download, Printer } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { usePrintPreview } from '../../context/PrintPreviewContext.tsx';
import { extractFriendlyError } from '../../lib/firebase.ts';
import { hasPermission } from '../../lib/permissions.ts';
import { exportToCsv } from '../../lib/exportUtils.ts';
import { formatInr } from '../../lib/validators.ts';
import { listProducts, listWarehouses } from '../../services/erpService.ts';
import { listStockBalances, listStockMovements } from '../../services/procurementInventoryService.ts';
import { buildTabularReportDocument } from '../../utils/printAdapters.ts';
import type { Product, StockBalance, StockMovement, Warehouse } from '../../types/erp.ts';
import { DataTable, type TableColumn } from '../../components/common/DataTable.tsx';
import { PrintHeader } from '../../components/common/PrintHeader.tsx';
import { StatusBadge } from '../../components/common/StatusBadge.tsx';

interface SparePartsPageProps {
  onNotify: (type: 'success' | 'error', text: string) => void;
}

const SPARE_TYPES = new Set([
  'Spare Parts',
  'Battery',
  'Charger',
  'Motor',
  'Controller',
  'Accessories',
  'Consumables',
]);

interface SpareStockRow {
  id: string;
  productCode: string;
  sku: string;
  name: string;
  productType: string;
  hsnCode: string;
  gstRate: number;
  salesPrice: number;
  minimumStock: number;
  totalAvailable: number;
  warehouseSummary: string;
  lowStock: boolean;
}

export const SparePartsPage: React.FC<SparePartsPageProps> = ({ onNotify }) => {
  const { actor, profile, company } = useAuth();
  const { openPrintPreview } = usePrintPreview();
  const [products, setProducts] = useState<Product[]>([]);
  const [balances, setBalances] = useState<StockBalance[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [warehouseFilter, setWarehouseFilter] = useState('ALL');
  const [loading, setLoading] = useState(true);

  const canExport = hasPermission(profile, 'spare_parts', 'export');
  const canPrint = hasPermission(profile, 'spare_parts', 'print');

  const load = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    try {
      const [pr, wh, bal, mov] = await Promise.all([
        listProducts(actor),
        listWarehouses(actor),
        hasPermission(profile, 'inventory', 'view') ? listStockBalances(actor) : Promise.resolve([]),
        hasPermission(profile, 'inventory', 'view') ? listStockMovements(actor) : Promise.resolve([]),
      ]);
      setProducts(pr);
      setWarehouses(wh);
      setBalances(bal);
      setMovements(mov.filter((m) => m.transactionType === 'SERVICE_ISSUE' || m.transactionType === 'SALES_OUTWARD'));
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setLoading(false);
    }
  }, [actor, profile, onNotify]);

  useEffect(() => {
    void load();
  }, [load]);

  const rows: SpareStockRow[] = useMemo(() => {
    const spareProducts = products.filter((p) => SPARE_TYPES.has(p.productType));
    return spareProducts.map((p) => {
      const matched = balances.filter(
        (b) => b.productId === p.id && (warehouseFilter === 'ALL' || b.warehouseId === warehouseFilter),
      );
      const totalAvailable = matched.reduce((s, b) => s + (b.availableQty || 0), 0);
      const warehouseSummary =
        matched.length > 0
          ? matched.map((m) => `${m.warehouseName}: ${m.availableQty}`).join(' · ')
          : 'Zero stock in selected warehouse(s)';
      return {
        id: p.id,
        productCode: p.productCode,
        sku: p.sku,
        name: p.name,
        productType: p.productType,
        hsnCode: p.hsnCode,
        gstRate: p.gstRate,
        salesPrice: p.salesPrice,
        minimumStock: p.minimumStock,
        totalAvailable,
        warehouseSummary,
        lowStock: totalAvailable <= p.minimumStock,
      };
    });
  }, [products, balances, warehouseFilter]);

  const lowCount = rows.filter((r) => r.lowStock).length;

  const columns: TableColumn<SpareStockRow>[] = [
    {
      key: 'code',
      header: 'SKU & Part Name',
      render: (r) => (
        <div>
          <div className="font-semibold text-slate-900">{r.name}</div>
          <div className="text-xs text-slate-500 font-mono-tabular">
            {r.productCode} · SKU: {r.sku} · {r.productType}
          </div>
        </div>
      ),
    },
    {
      key: 'hsn',
      header: 'HSN / MRP',
      render: (r) => (
        <div className="font-mono-tabular text-xs">
          <div>{formatInr(r.salesPrice)}</div>
          <div className="text-slate-500">HSN: {r.hsnCode} · GST {r.gstRate}%</div>
        </div>
      ),
    },
    {
      key: 'wh',
      header: 'Warehouse Stock Breakdown',
      render: (r) => <span className="text-xs text-slate-600">{r.warehouseSummary}</span>,
    },
    {
      key: 'qty',
      header: 'Available',
      align: 'right',
      render: (r) => (
        <div className="font-mono-tabular">
          <div className={`font-bold ${r.lowStock ? 'text-red-600' : 'text-emerald-700'}`}>
            {r.totalAvailable}
          </div>
          <div className="text-[11px] text-slate-500">Min: {r.minimumStock}</div>
        </div>
      ),
    },
    {
      key: 'st',
      header: 'Stock Alert',
      render: (r) => (
        <StatusBadge status={r.lowStock ? 'failed' : 'accepted'} label={r.lowStock ? 'Reorder' : 'In Stock'} />
      ),
    },
  ];

  return (
    <div id="print-spare-parts-report" className="space-y-5">
      <PrintHeader title="Spare Parts Stock Report" subtitle={`${rows.length} SKUs · ${lowCount} low-stock alerts`} />
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#7A0C1B]/10 text-[#7A0C1B] flex items-center justify-center shrink-0">
            <Cog className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Spare Parts Counter & Stock Lookup</h1>
            <p className="text-xs text-slate-500">
              {rows.length} EV spare parts, batteries, motors, controllers & accessories · {movements.length} outward/service entries
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={warehouseFilter}
            onChange={(e) => setWarehouseFilter(e.target.value)}
            className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
          >
            <option value="ALL">All Warehouses</option>
            {warehouses.map((w) => (
              <option key={w.id} value={w.id}>{w.code} · {w.name}</option>
            ))}
          </select>
          {canPrint && (
            <button
              type="button"
              onClick={() => {
                const whName =
                  warehouseFilter === 'ALL'
                    ? 'All Warehouses'
                    : warehouses.find((w) => w.id === warehouseFilter)?.name || warehouseFilter;
                openPrintPreview(
                  buildTabularReportDocument({
                    id: 'spare-parts-stock-report',
                    title: 'Spare Parts Stock & Reorder Report',
                    subtitle: `${whName} · ${rows.length} SKUs · ${lowCount} Reorder Alerts`,
                    filenamePrefix: 'NOVAN_SPARE_PARTS_STOCK',
                    orientation: 'landscape',
                    columns: [
                      { key: 'code', label: 'Code / SKU', align: 'left', widthPct: 16, mono: true },
                      { key: 'name', label: 'Part Name & Type', align: 'left', widthPct: 24 },
                      { key: 'hsn', label: 'HSN / GST', align: 'center', widthPct: 10, mono: true },
                      { key: 'mrp', label: 'MRP', align: 'right', widthPct: 10, mono: true },
                      { key: 'wh', label: 'Warehouse Breakdown', align: 'left', widthPct: 22 },
                      { key: 'qty', label: 'Avail / Min', align: 'right', widthPct: 10, mono: true },
                      { key: 'st', label: 'Status', align: 'center', widthPct: 8 },
                    ],
                    rows: rows.map((r) => ({
                      cells: {
                        code: `${r.productCode} / ${r.sku}`,
                        name: `${r.name} (${r.productType})`,
                        hsn: `${r.hsnCode || '-'}/${r.gstRate}%`,
                        mrp: formatInr(r.salesPrice),
                        wh: r.warehouseSummary,
                        qty: `${r.totalAvailable} / ${r.minimumStock}`,
                        st: r.lowStock ? 'REORDER' : 'OK',
                      },
                    })),
                    companyLegalName: company?.legalName || company?.name,
                  }),
                );
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#5B1026] bg-[#FAF5F0] border border-[#D4AF75] rounded-lg hover:bg-[#F5EBD9]"
            >
              <Printer className="w-3.5 h-3.5" /> Print Preview
            </button>
          )}
          {canExport && (
            <button
              type="button"
              onClick={() =>
                exportToCsv(
                  'novan-spare-parts-stock',
                  [
                    { key: 'productCode', label: 'Code' },
                    { key: 'sku', label: 'SKU' },
                    { key: 'name', label: 'Part Name' },
                    { key: 'productType', label: 'Type' },
                    { key: 'hsnCode', label: 'HSN' },
                    { key: 'salesPrice', label: 'Sales Price' },
                    { key: 'totalAvailable', label: 'Available Qty' },
                    { key: 'minimumStock', label: 'Min Stock' },
                  ],
                  rows as unknown as Record<string, unknown>[],
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              <Download className="w-3.5 h-3.5" /> Export CSV
            </button>
          )}
        </div>
      </div>

      {lowCount > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-3.5 flex items-center gap-3 text-xs text-amber-900">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
          <span>
            <strong>{lowCount} spare part SKU(s)</strong> are at or below minimum stock level.
          </span>
        </div>
      )}

      <DataTable
        data={rows}
        columns={columns}
        keyExtractor={(r) => r.id}
        loading={loading}
        searchPlaceholder="Search spare part SKU, code, HSN, category..."
        searchFilter={(r, q) =>
          r.name.toLowerCase().includes(q) ||
          r.productCode.toLowerCase().includes(q) ||
          r.sku.toLowerCase().includes(q) ||
          r.hsnCode.toLowerCase().includes(q)
        }
      />
    </div>
  );
};
