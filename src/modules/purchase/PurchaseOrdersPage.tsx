import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, FileSpreadsheet, Plus, Printer, Trash2, XCircle } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { usePrintPreview } from '../../context/PrintPreviewContext.tsx';
import {
  buildPurchaseOrderDocument,
  lookupBranchName,
  lookupWarehouseName,
} from '../../utils/printAdapters.ts';
import { extractFriendlyError } from '../../lib/firebase.ts';
import { hasPermission } from '../../lib/permissions.ts';
import { round2 } from '../../lib/gstEngine.ts';
import { formatInr } from '../../lib/validators.ts';
import { listBranches, listProducts, listWarehouses } from '../../services/erpService.ts';
import { listSuppliers } from '../../services/partyService.ts';
import {
  listPurchaseOrders,
  savePurchaseOrder,
  updatePurchaseOrderStatus,
} from '../../services/procurementInventoryService.ts';
import { approveOrRejectPurchaseOrder } from '../../services/integrationService.ts';
import {
  listBatteries,
  listChargers,
  listColours,
  listVehicleModels,
} from '../../services/vehicleConfigService.ts';
import { VariantPicker } from '../../components/common/VariantPicker.tsx';
import { buildVariantLabel } from '../../lib/modelAndLedger.ts';
import type {
  BatteryMaster,
  Branch,
  ChargerMaster,
  ColourOption,
  Product,
  PurchaseOrder,
  PurchaseOrderItem,
  PurchaseOrderStatus,
  Supplier,
  VehicleModel,
  Warehouse,
} from '../../types/erp.ts';
import { DataTable, type TableColumn } from '../../components/common/DataTable.tsx';
import { Modal } from '../../components/common/Modal.tsx';
import { StatusBadge } from '../../components/common/StatusBadge.tsx';

interface PurchaseOrdersPageProps {
  onNotify: (type: 'success' | 'error', text: string) => void;
}

export const PurchaseOrdersPage: React.FC<PurchaseOrdersPageProps> = ({ onNotify }) => {
  const { actor, profile, company } = useAuth();
  const { openPrintPreview } = usePrintPreview();
  const [orders, setOrders] = useState<PurchaseOrder[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [vlModels, setVlModels] = useState<VehicleModel[]>([]);
  const [colours, setColours] = useState<ColourOption[]>([]);
  const [batteries, setBatteries] = useState<BatteryMaster[]>([]);
  const [chargers, setChargers] = useState<ChargerMaster[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    poNumber: '',
    poDate: new Date().toISOString().slice(0, 10),
    expectedDeliveryDate: '',
    branchId: '',
    warehouseId: '',
    supplierId: '',
    paymentTerms: '30 Days Net',
    remarks: '',
  });
  const [lines, setLines] = useState<PurchaseOrderItem[]>([]);

  const canAdd = hasPermission(profile, 'purchase', 'add');
  const canApprove = hasPermission(profile, 'purchase', 'approve');
  const canPrint = hasPermission(profile, 'purchase', 'print');

  const load = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    try {
      const [po, sup, br, wh, pr, vm, col, bat, chg] = await Promise.all([
        listPurchaseOrders(actor),
        listSuppliers(actor),
        listBranches(actor),
        listWarehouses(actor),
        listProducts(actor),
        listVehicleModels(actor).catch(() => []),
        listColours(actor).catch(() => []),
        listBatteries(actor).catch(() => []),
        listChargers(actor).catch(() => []),
      ]);
      setOrders(po);
      setSuppliers(sup);
      setBranches(br);
      setWarehouses(wh);
      setProducts(pr);
      setVlModels(vm);
      setColours(col);
      setBatteries(bat);
      setChargers(chg);
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setLoading(false);
    }
  }, [actor, onNotify]);

  useEffect(() => {
    void load();
  }, [load]);

  const openCreate = () => {
    const firstProd = products[0];
    setForm({
      poNumber: `NM/PO/${new Date().getFullYear()}/${String(orders.length + 1).padStart(4, '0')}`,
      poDate: new Date().toISOString().slice(0, 10),
      expectedDeliveryDate: '',
      branchId: branches[0]?.id ?? '',
      warehouseId: warehouses[0]?.id ?? '',
      supplierId: suppliers[0]?.id ?? '',
      paymentTerms: suppliers[0]?.paymentTerms || '30 Days Net',
      remarks: '',
    });
    setLines(
      firstProd
        ? [
            {
              productId: firstProd.id,
              productCode: firstProd.productCode,
              productName: firstProd.name,
              hsnCode: firstProd.hsnCode,
              quantity: 1,
              receivedQuantity: 0,
              unitRate: firstProd.purchasePrice,
              discountPercent: 0,
              gstRate: firstProd.gstRate,
              taxableValue: firstProd.purchasePrice,
              gstAmount: round2((firstProd.purchasePrice * firstProd.gstRate) / 100),
              totalAmount: round2(firstProd.purchasePrice * (1 + firstProd.gstRate / 100)),
            },
          ]
        : [],
    );
    setModalOpen(true);
  };

  const recalcLine = (idx: number, patch: Partial<PurchaseOrderItem>) => {
    setLines((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        const next = { ...item, ...patch };
        if (patch.productId) {
          const p = products.find((x) => x.id === patch.productId);
          if (p) {
            next.productCode = p.productCode;
            next.productName = p.name;
            next.hsnCode = p.hsnCode;
            next.unitRate = p.purchasePrice;
            next.gstRate = p.gstRate;
          }
        }
        const taxable = round2(next.quantity * next.unitRate * (1 - (next.discountPercent || 0) / 100));
        const gst = round2((taxable * next.gstRate) / 100);
        return {
          ...next,
          taxableValue: taxable,
          gstAmount: gst,
          totalAmount: round2(taxable + gst),
        };
      }),
    );
  };

  const addLine = () => {
    const p = products[0];
    if (!p) return onNotify('error', 'Create products in Product Master first.');
    setLines((prev) => [
      ...prev,
      {
        productId: p.id,
        productCode: p.productCode,
        productName: p.name,
        hsnCode: p.hsnCode,
        quantity: 1,
        receivedQuantity: 0,
        unitRate: p.purchasePrice,
        discountPercent: 0,
        gstRate: p.gstRate,
        taxableValue: p.purchasePrice,
        gstAmount: round2((p.purchasePrice * p.gstRate) / 100),
        totalAmount: round2(p.purchasePrice * (1 + p.gstRate / 100)),
      },
    ]);
  };

  const subtotal = round2(lines.reduce((s, l) => s + l.taxableValue, 0));
  const totalGst = round2(lines.reduce((s, l) => s + l.gstAmount, 0));
  const grandTotal = round2(subtotal + totalGst);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actor) return;
    if (lines.length === 0) return onNotify('error', 'Add at least one line item.');
    const sup = suppliers.find((s) => s.id === form.supplierId);
    if (!sup) return onNotify('error', 'Select a supplier.');
    if (!form.warehouseId || !form.branchId) return onNotify('error', 'Select branch and warehouse.');

    setSaving(true);
    try {
      await savePurchaseOrder(actor, {
        branchId: form.branchId,
        warehouseId: form.warehouseId,
        poNumber: form.poNumber.trim().toUpperCase(),
        poDate: form.poDate,
        expectedDeliveryDate: form.expectedDeliveryDate,
        supplierId: sup.id,
        supplierName: sup.name,
        supplierState: sup.state,
        paymentTerms: form.paymentTerms,
        remarks: form.remarks,
        items: lines,
        subtotal,
        totalGst,
        grandTotal,
        status: 'Submitted',
      });
      onNotify('success', `Purchase Order ${form.poNumber} submitted for approval.`);
      setModalOpen(false);
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const changeStatus = async (po: PurchaseOrder, next: PurchaseOrderStatus) => {
    if (!actor) return;
    try {
      await updatePurchaseOrderStatus(actor, po, next);
      onNotify('success', `PO ${po.poNumber} marked as ${next}.`);
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    }
  };

  const columns: TableColumn<PurchaseOrder>[] = [
    {
      key: 'po',
      header: 'PO Number & Date',
      render: (r) => (
        <div>
          <div className="font-mono-tabular font-semibold text-slate-900">{r.poNumber}</div>
          <div className="text-xs text-slate-500 font-mono-tabular">{r.poDate}</div>
        </div>
      ),
    },
    {
      key: 'sup',
      header: 'Supplier',
      render: (r) => (
        <div>
          <div className="font-medium text-slate-900">{r.supplierName}</div>
          <div className="text-xs text-slate-500">{r.items.length} item(s) · {r.paymentTerms}</div>
        </div>
      ),
    },
    {
      key: 'total',
      header: 'Grand Total',
      align: 'right',
      render: (r) => <span className="font-mono-tabular font-semibold">{formatInr(r.grandTotal)}</span>,
    },
    {
      key: 'status',
      header: 'Workflow Status',
      render: (r) => (
        <div className="space-y-0.5">
          <StatusBadge
            status={
              r.status === 'Approved' || r.status === 'Fully Received' || r.status === 'Closed'
                ? 'accepted'
                : r.status === 'Cancelled' || r.status === 'Rejected'
                  ? 'failed'
                  : 'pending'
            }
            label={r.status}
          />
          {r.approvalRemarks && (
            <div className="text-[10px] text-slate-500 max-w-[160px] truncate" title={r.approvalRemarks}>
              {r.approvalRemarks}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (r) => (
        <div className="flex items-center justify-end gap-1.5">
          {canApprove && (r.status === 'Draft' || r.status === 'Submitted') && (
            <>
              <button
                type="button"
                onClick={async () => {
                  if (!actor) return;
                  try {
                    await approveOrRejectPurchaseOrder(actor, r, 'APPROVED', 'Approved from Purchase Orders');
                    onNotify('success', `PO ${r.poNumber} approved.`);
                    await load();
                  } catch (err) {
                    onNotify('error', extractFriendlyError(err));
                  }
                }}
                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-emerald-700 border border-emerald-300 rounded-md hover:bg-emerald-50"
              >
                <CheckCircle2 className="w-3.5 h-3.5" /> Approve
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (!actor) return;
                  try {
                    await approveOrRejectPurchaseOrder(actor, r, 'REJECTED', 'Rejected from Purchase Orders');
                    onNotify('success', `PO ${r.poNumber} rejected.`);
                    await load();
                  } catch (err) {
                    onNotify('error', extractFriendlyError(err));
                  }
                }}
                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-red-700 border border-red-300 rounded-md hover:bg-red-50"
              >
                <XCircle className="w-3.5 h-3.5" /> Reject
              </button>
            </>
          )}
          {canApprove && r.status === 'Approved' && (
            <button
              type="button"
              onClick={() => void changeStatus(r, 'Ordered')}
              className="px-2 py-1 text-xs font-medium text-blue-700 border border-blue-300 rounded-md hover:bg-blue-50"
            >
              Mark Ordered
            </button>
          )}
          {canPrint && (
            <>
              <button
                type="button"
                onClick={() =>
                  openPrintPreview(
                    buildPurchaseOrderDocument(r, {
                      supplier: suppliers.find((s) => s.id === r.supplierId),
                      warehouseName: lookupWarehouseName(warehouses, r.warehouseId),
                      branchName: lookupBranchName(branches, r.branchId),
                      companyLegalName: company?.legalName || company?.name,
                    }),
                  )
                }
                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-[#5B1026] border border-[#D4AF75]/70 bg-white rounded-md hover:bg-[#FAF5F0]"
                title="Open Purchase Order Print Preview"
              >
                <Printer className="w-3.5 h-3.5" /> PO Preview
              </button>
              <button
                type="button"
                onClick={() =>
                  openPrintPreview(
                    buildPurchaseOrderDocument(r, {
                      supplier: suppliers.find((s) => s.id === r.supplierId),
                      warehouseName: lookupWarehouseName(warehouses, r.warehouseId),
                      branchName: lookupBranchName(branches, r.branchId),
                      companyLegalName: company?.legalName || company?.name,
                      asPurchaseInvoice: true,
                    }),
                  )
                }
                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 border border-slate-300 bg-white rounded-md hover:bg-slate-50"
                title="Open Purchase Invoice Print Preview"
              >
                Invoice
              </button>
            </>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#7A0C1B]/10 text-[#7A0C1B] flex items-center justify-center shrink-0">
            <FileSpreadsheet className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Purchase Orders & Procurement</h1>
            <p className="text-xs text-slate-500">
              {orders.length} purchase orders · Total Value:{' '}
              <span className="font-mono-tabular font-semibold text-slate-900">
                {formatInr(orders.reduce((s, o) => s + (o.grandTotal || 0), 0))}
              </span>
            </p>
          </div>
        </div>

        {canAdd && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-lg"
          >
            <Plus className="w-4 h-4" /> New Purchase Order
          </button>
        )}
      </div>

      <DataTable
        data={orders}
        columns={columns}
        keyExtractor={(r) => r.id}
        loading={loading}
        searchPlaceholder="Search PO number, supplier..."
        searchFilter={(r, q) =>
          r.poNumber.toLowerCase().includes(q) || r.supplierName.toLowerCase().includes(q)
        }
      />

      {/* Create PO Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Create Purchase Order"
        maxWidthClass="max-w-4xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">PO Number *</label>
              <input
                type="text"
                required
                value={form.poNumber}
                onChange={(e) => setForm({ ...form, poNumber: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">PO Date *</label>
              <input
                type="date"
                required
                value={form.poDate}
                onChange={(e) => setForm({ ...form, poDate: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Expected Delivery</label>
              <input
                type="date"
                value={form.expectedDeliveryDate}
                onChange={(e) => setForm({ ...form, expectedDeliveryDate: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Supplier *</label>
              <select
                required
                value={form.supplierId}
                onChange={(e) => setForm({ ...form, supplierId: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="">Select Supplier</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} · {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Branch *</label>
              <select
                required
                value={form.branchId}
                onChange={(e) => setForm({ ...form, branchId: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="">Select Branch</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Receiving Warehouse *</label>
              <select
                required
                value={form.warehouseId}
                onChange={(e) => setForm({ ...form, warehouseId: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="">Select Warehouse</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>{w.code} · {w.name}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <div className="bg-slate-50 px-4 py-2.5 border-b border-slate-200 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700">Order Line Items</span>
              <button
                type="button"
                onClick={addLine}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#7A0C1B] hover:underline"
              >
                <Plus className="w-3.5 h-3.5" /> Add Item
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-3 py-2 text-left">Product</th>
                    <th className="px-2 py-2 text-right">Qty</th>
                    <th className="px-2 py-2 text-right">Rate (₹)</th>
                    <th className="px-2 py-2 text-right">Disc %</th>
                    <th className="px-2 py-2 text-right">GST %</th>
                    <th className="px-3 py-2 text-right">Line Total</th>
                    <th className="px-2 py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {lines.map((line, idx) => (
                    <tr key={idx}>
                      <td className="px-3 py-2">
                        <select
                          value={line.productId}
                          onChange={(e) => recalcLine(idx, { productId: e.target.value })}
                          className="w-48 px-2 py-1 border border-slate-300 rounded"
                        >
                          {products.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.productCode} · {p.name}
                            </option>
                          ))}
                        </select>
                        <VariantPicker
                          value={line}
                          models={vlModels}
                          colours={colours}
                          batteries={batteries}
                          chargers={chargers}
                          onChange={(v) =>
                            recalcLine(idx, {
                              vlModelId: v.vlModelId,
                              vlModelCode: v.vlModelCode,
                              vlModelName: v.vlModelName,
                              colourId: v.colourId,
                              colourCode: v.colourCode,
                              colourName: v.colourName,
                              batteryId: v.batteryId,
                              batteryCode: v.batteryCode,
                              batteryName: v.batteryName,
                              chargerId: v.chargerId,
                              chargerCode: v.chargerCode,
                              chargerName: v.chargerName,
                              bomId: v.bomId,
                              bomVersion: v.bomVersion,
                              ...(v.suggestedHsn ? { hsnCode: v.suggestedHsn } : {}),
                              ...(v.suggestedGstRate !== undefined ? { gstRate: v.suggestedGstRate } : {}),
                              ...(v.suggestedPurchasePrice ? { unitRate: v.suggestedPurchasePrice } : {}),
                            })
                          }
                        />
                        {buildVariantLabel(line) && (
                          <div className="text-[10px] text-[#5B1026] mt-0.5">{buildVariantLabel(line)}</div>
                        )}
                      </td>
                      <td className="px-2 py-2 text-right">
                        <input
                          type="number"
                          min={1}
                          value={line.quantity}
                          onChange={(e) => recalcLine(idx, { quantity: Math.max(1, Number(e.target.value) || 1) })}
                          className="w-16 px-2 py-1 border border-slate-300 rounded text-right font-mono-tabular"
                        />
                      </td>
                      <td className="px-2 py-2 text-right">
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          value={line.unitRate}
                          onChange={(e) => recalcLine(idx, { unitRate: Number(e.target.value) || 0 })}
                          className="w-24 px-2 py-1 border border-slate-300 rounded text-right font-mono-tabular"
                        />
                      </td>
                      <td className="px-2 py-2 text-right">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={line.discountPercent}
                          onChange={(e) => recalcLine(idx, { discountPercent: Number(e.target.value) || 0 })}
                          className="w-16 px-2 py-1 border border-slate-300 rounded text-right font-mono-tabular"
                        />
                      </td>
                      <td className="px-2 py-2 text-right font-mono-tabular">{line.gstRate}%</td>
                      <td className="px-3 py-2 text-right font-mono-tabular font-semibold">
                        {formatInr(line.totalAmount)}
                      </td>
                      <td className="px-2 py-2 text-right">
                        <button
                          type="button"
                          onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-slate-400 hover:text-red-600 p-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2">
            <div className="text-xs text-slate-600 space-y-0.5 font-mono-tabular">
              <div>Taxable Subtotal: {formatInr(subtotal)}</div>
              <div>Total GST: {formatInr(totalGst)}</div>
              <div className="text-sm font-bold text-slate-900">Grand Total: {formatInr(grandTotal)}</div>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-sm font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-lg disabled:opacity-60"
              >
                {saving ? 'Submitting...' : 'Submit Purchase Order'}
              </button>
            </div>
          </div>
        </form>
      </Modal>
    </div>
  );
};
