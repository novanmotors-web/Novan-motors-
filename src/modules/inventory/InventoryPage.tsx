import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Boxes, Download, Printer, SlidersHorizontal } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { usePrintPreview } from '../../context/PrintPreviewContext.tsx';
import { buildStockJournalDocument } from '../../utils/printAdapters.ts';
import { extractFriendlyError } from '../../lib/firebase.ts';
import { hasPermission } from '../../lib/permissions.ts';
import { exportToCsv } from '../../lib/exportUtils.ts';
import { formatInr } from '../../lib/validators.ts';
import { listProducts, listWarehouses } from '../../services/erpService.ts';
import {
  listStockBalances,
  listStockMovements,
  postStockAdjustmentOrOpening,
} from '../../services/procurementInventoryService.ts';
import { buildVariantLabel } from '../../lib/modelAndLedger.ts';
import type { Product, StockBalance, StockMovement, Warehouse } from '../../types/erp.ts';
import { DataTable, type TableColumn } from '../../components/common/DataTable.tsx';
import { Modal } from '../../components/common/Modal.tsx';
import { PrintButton } from '../../components/common/PrintButton.tsx';
import { PrintHeader } from '../../components/common/PrintHeader.tsx';
import { StatusBadge } from '../../components/common/StatusBadge.tsx';

interface InventoryPageProps {
  onNotify: (type: 'success' | 'error', text: string) => void;
}

export const InventoryPage: React.FC<InventoryPageProps> = ({ onNotify }) => {
  const { actor, profile, company } = useAuth();
  const { openPrintPreview } = usePrintPreview();
  const [tab, setTab] = useState<'balances' | 'ledger'>('balances');
  const [balances, setBalances] = useState<StockBalance[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [warehouseFilter, setWarehouseFilter] = useState('');
  const [modelFilter, setModelFilter] = useState('');
  const [loading, setLoading] = useState(true);

  const [adjOpen, setAdjOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [adjForm, setAdjForm] = useState({
    warehouseId: '',
    productId: '',
    transactionType: 'OPENING' as 'OPENING' | 'ADJUSTMENT',
    deltaQty: '1',
    unitCost: '0',
    remarks: '',
  });

  const canAdjust = hasPermission(profile, 'inventory', 'add');
  const canExport = hasPermission(profile, 'inventory', 'export');
  const canPrint = hasPermission(profile, 'inventory', 'print');

  const load = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    try {
      const [bal, mov, wh, pr] = await Promise.all([
        listStockBalances(actor),
        listStockMovements(actor),
        listWarehouses(actor),
        listProducts(actor),
      ]);
      setBalances(bal);
      setMovements(mov);
      setWarehouses(wh);
      setProducts(pr);
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setLoading(false);
    }
  }, [actor, onNotify]);

  useEffect(() => {
    void load();
  }, [load]);

  const availableModels = Array.from(
    new Set(balances.map((b) => b.vlModelName || b.model).filter(Boolean)),
  ).sort();

  const filteredBalances = balances.filter((b) => {
    if (warehouseFilter && b.warehouseId !== warehouseFilter) return false;
    if (modelFilter && (b.vlModelName || b.model) !== modelFilter) return false;
    return true;
  });

  const prodMap = new Map(products.map((p) => [p.id, p]));
  const totalValuation = filteredBalances.reduce(
    (s, b) => s + Math.max(0, b.availableQty) * (b.averageCost || 0),
    0,
  );
  const lowStockItems = filteredBalances.filter((b) => {
    const p = prodMap.get(b.productId);
    return p && p.minimumStock > 0 && b.availableQty <= p.minimumStock;
  });

  const handleAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actor) return;
    const wh = warehouses.find((w) => w.id === adjForm.warehouseId);
    const pr = products.find((p) => p.id === adjForm.productId);
    if (!wh || !pr) return onNotify('error', 'Select both warehouse and product.');
    setSaving(true);
    try {
      await postStockAdjustmentOrOpening(actor, {
        warehouse: wh,
        product: pr,
        transactionType: adjForm.transactionType,
        deltaQty: Number(adjForm.deltaQty) || 0,
        unitCost: Number(adjForm.unitCost) || pr.purchasePrice || 0,
        remarks: adjForm.remarks || adjForm.transactionType,
        allowNegativeStock: Boolean(company?.allowNegativeStock),
      });
      onNotify('success', `Stock ${adjForm.transactionType.toLowerCase()} posted to ledger.`);
      setAdjOpen(false);
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const balColumns: TableColumn<StockBalance>[] = [
    {
      key: 'wh',
      header: 'Warehouse',
      render: (r) => <span className="text-xs font-medium text-slate-700">{r.warehouseName}</span>,
    },
    {
      key: 'prod',
      header: 'Product / VL Model / Variant',
      render: (r) => (
        <div>
          <div className="font-medium text-slate-900">{r.productName}</div>
          <div className="text-xs text-slate-500 font-mono-tabular">
            {r.productCode} · {r.productType}
            {r.vlModelCode ? ` · ${r.vlModelCode}` : r.model ? ` · ${r.model}` : ''}
            {r.colourName || r.colour ? ` · ${r.colourName || r.colour}` : ''}
          </div>
          {(r.batteryName || r.chargerName || r.bomVersion) && (
            <div className="text-[10px] text-[#5B1026] mt-0.5">
              {buildVariantLabel(r)}
              {r.bomVersion ? ` · BOM ${r.bomVersion}` : ''}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'avail',
      header: 'Available',
      align: 'right',
      render: (r) => {
        const min = prodMap.get(r.productId)?.minimumStock ?? 0;
        const low = min > 0 && r.availableQty <= min;
        return (
          <span className={`font-mono-tabular font-bold ${low ? 'text-red-700' : 'text-slate-900'}`}>
            {r.availableQty}
          </span>
        );
      },
    },
    {
      key: 'transit',
      header: 'Reserved / Transit',
      align: 'right',
      render: (r) => (
        <span className="font-mono-tabular text-xs text-slate-600">
          {r.reservedQty} / {r.inTransitQty}
        </span>
      ),
    },
    {
      key: 'dmg',
      header: 'Dmg / Rej',
      align: 'right',
      render: (r) => (
        <span className="font-mono-tabular text-xs text-slate-500">
          {r.damagedQty} / {r.rejectedQty}
        </span>
      ),
    },
    {
      key: 'val',
      header: 'Valuation (Avg Cost)',
      align: 'right',
      render: (r) => (
        <span className="font-mono-tabular font-semibold">
          {formatInr(Math.max(0, r.availableQty) * (r.averageCost || 0))}
        </span>
      ),
    },
  ];

  const movColumns: TableColumn<StockMovement>[] = [
    {
      key: 'dt',
      header: 'Date & Ref',
      render: (r) => (
        <div>
          <div className="font-mono-tabular font-semibold text-slate-900">{r.referenceNumber}</div>
          <div className="text-xs text-slate-500 font-mono-tabular">{r.transactionDate}</div>
        </div>
      ),
    },
    {
      key: 'type',
      header: 'Transaction Type',
      render: (r) => (
        <StatusBadge
          status={r.quantity >= 0 ? 'accepted' : 'pending'}
          label={r.transactionType}
        />
      ),
    },
    {
      key: 'item',
      header: 'Product',
      render: (r) => (
        <div>
          <div className="font-medium text-slate-900">{r.productName}</div>
          <div className="text-xs text-slate-500">{r.remarks}</div>
        </div>
      ),
    },
    {
      key: 'qty',
      header: 'Qty Delta',
      align: 'right',
      render: (r) => (
        <span className={`font-mono-tabular font-bold ${r.quantity >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>
          {r.quantity >= 0 ? `+${r.quantity}` : r.quantity}
        </span>
      ),
    },
  ];

  return (
    <div id="print-inventory-report" className="space-y-5">
      <PrintHeader
        title={tab === 'balances' ? 'Inventory Stock Balance Report' : 'Stock Movement Ledger'}
        subtitle={`Valuation: ${formatInr(totalValuation)}`}
      />
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#7A0C1B]/10 text-[#7A0C1B] flex items-center justify-center shrink-0">
            <Boxes className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Warehouse Inventory & Stock Ledger</h1>
            <p className="text-xs text-slate-500">
              {filteredBalances.length} stock SKUs · Total Valuation:{' '}
              <span className="font-mono-tabular font-semibold text-slate-900">
                {formatInr(totalValuation)}
              </span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canPrint && (
            <>
              <button
                type="button"
                onClick={() =>
                  openPrintPreview(
                    buildStockJournalDocument(
                      warehouseFilter
                        ? movements.filter(
                            (m) =>
                              m.sourceWarehouseId === warehouseFilter ||
                              m.destinationWarehouseId === warehouseFilter,
                          )
                        : movements,
                      {
                        warehouses,
                        filterLabel: warehouseFilter
                          ? warehouses.find((w) => w.id === warehouseFilter)?.name || warehouseFilter
                          : 'All Warehouses',
                        companyLegalName: company?.legalName || company?.name,
                      },
                    ),
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#5B1026] bg-white border border-[#D4AF75]/70 rounded-lg hover:bg-[#FAF5F0]"
              >
                <Printer className="w-3.5 h-3.5" /> Stock Journal Preview
              </button>
              <PrintButton
                targetId="print-inventory-report"
                documentTitle="NOVAN-Inventory-Stock-Report"
                label="Print"
                orientation="landscape"
                onNotify={onNotify}
              />
            </>
          )}
          {canExport && (
            <button
              type="button"
              onClick={() =>
                exportToCsv(
                  'novan-stock-balances',
                  [
                    { key: 'warehouseName', label: 'Warehouse' },
                    { key: 'productCode', label: 'Product Code' },
                    { key: 'productName', label: 'Product Name' },
                    { key: 'availableQty', label: 'Available Qty' },
                    { key: 'averageCost', label: 'Avg Cost' },
                  ],
                  filteredBalances as unknown as Record<string, unknown>[],
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              <Download className="w-3.5 h-3.5" /> Export Stock CSV
            </button>
          )}
          {canAdjust && (
            <button
              type="button"
              onClick={() => {
                setAdjForm({
                  warehouseId: warehouses[0]?.id ?? '',
                  productId: products[0]?.id ?? '',
                  transactionType: 'OPENING',
                  deltaQty: '1',
                  unitCost: String(products[0]?.purchasePrice ?? 0),
                  remarks: '',
                });
                setAdjOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-lg"
            >
              <SlidersHorizontal className="w-4 h-4" /> Opening / Adjustment
            </button>
          )}
        </div>
      </div>

      {lowStockItems.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 flex items-center gap-3 text-xs text-amber-900">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
          <span>
            <strong>{lowStockItems.length} item(s)</strong> at or below minimum stock level:{' '}
            {lowStockItems.slice(0, 4).map((i) => `${i.productName} (${i.availableQty})`).join(', ')}
          </span>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-2">
        <div className="flex gap-4 text-sm">
          <button
            type="button"
            onClick={() => setTab('balances')}
            className={`pb-2 font-medium border-b-2 transition-colors ${
              tab === 'balances' ? 'border-[#7A0C1B] text-[#7A0C1B]' : 'border-transparent text-slate-500'
            }`}
          >
            Warehouse Stock Balances ({filteredBalances.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('ledger')}
            className={`pb-2 font-medium border-b-2 transition-colors ${
              tab === 'ledger' ? 'border-[#7A0C1B] text-[#7A0C1B]' : 'border-transparent text-slate-500'
            }`}
          >
            Permanent Stock Ledger ({movements.length})
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          <select
            value={modelFilter}
            onChange={(e) => setModelFilter(e.target.value)}
            className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
          >
            <option value="">All VL Models</option>
            {availableModels.map((m) => (
              <option key={m} value={m}>{m}</option>
            ))}
          </select>
          <select
            value={warehouseFilter}
            onChange={(e) => setWarehouseFilter(e.target.value)}
            className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
          >
            <option value="">All Accessible Warehouses</option>
            {warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.code} · {w.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {tab === 'balances' ? (
        <DataTable
          data={filteredBalances}
          columns={balColumns}
          keyExtractor={(r) => r.id}
          loading={loading}
          searchPlaceholder="Search product, SKU, model, colour..."
          searchFilter={(r, q) =>
            r.productName.toLowerCase().includes(q) ||
            r.productCode.toLowerCase().includes(q) ||
            r.warehouseName.toLowerCase().includes(q) ||
            r.model.toLowerCase().includes(q)
          }
        />
      ) : (
        <DataTable
          data={movements}
          columns={movColumns}
          keyExtractor={(r) => r.id}
          loading={loading}
          searchPlaceholder="Search movement ref, product, type..."
          searchFilter={(r, q) =>
            r.referenceNumber.toLowerCase().includes(q) ||
            r.productName.toLowerCase().includes(q) ||
            r.transactionType.toLowerCase().includes(q)
          }
        />
      )}

      <Modal open={adjOpen} onClose={() => setAdjOpen(false)} title="Opening Stock / Stock Adjustment">
        <form onSubmit={handleAdjust} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Entry Type *</label>
              <select
                value={adjForm.transactionType}
                onChange={(e) => setAdjForm({ ...adjForm, transactionType: e.target.value as 'OPENING' | 'ADJUSTMENT' })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="OPENING">Opening Stock</option>
                <option value="ADJUSTMENT">Stock Adjustment (+/-)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Warehouse *</label>
              <select
                required
                value={adjForm.warehouseId}
                onChange={(e) => setAdjForm({ ...adjForm, warehouseId: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="">Select Warehouse</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>{w.code} · {w.name}</option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Product *</label>
              <select
                required
                value={adjForm.productId}
                onChange={(e) => {
                  const p = products.find((x) => x.id === e.target.value);
                  setAdjForm({
                    ...adjForm,
                    productId: e.target.value,
                    unitCost: String(p?.purchasePrice ?? 0),
                  });
                }}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="">Select Product</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>{p.productCode} · {p.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Quantity Change *</label>
              <input
                type="number"
                required
                value={adjForm.deltaQty}
                onChange={(e) => setAdjForm({ ...adjForm, deltaQty: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Unit Cost (INR)</label>
              <input
                type="number"
                min={0}
                step="0.01"
                value={adjForm.unitCost}
                onChange={(e) => setAdjForm({ ...adjForm, unitCost: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Audit Remarks *</label>
              <input
                type="text"
                required
                value={adjForm.remarks}
                onChange={(e) => setAdjForm({ ...adjForm, remarks: e.target.value })}
                placeholder="Reason for physical stock count / opening balance"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setAdjOpen(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-sm font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-lg disabled:opacity-60"
            >
              {saving ? 'Posting...' : 'Post to Stock Ledger'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
