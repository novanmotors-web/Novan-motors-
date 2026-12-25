import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Plus, Printer, ShoppingCart, Trash2, XCircle } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { usePrintPreview } from '../../context/PrintPreviewContext.tsx';
import {
  buildSalesOrderDocument,
  lookupBranchName,
  lookupWarehouseName,
} from '../../utils/printAdapters.ts';
import { extractFriendlyError } from '../../lib/firebase.ts';
import { hasPermission } from '../../lib/permissions.ts';
import { calculateInvoiceItemGst, isInterStateSupply, summarizeInvoiceTotals } from '../../lib/gstEngine.ts';
import { formatInr } from '../../lib/validators.ts';
import { listBranches, listProducts, listWarehouses } from '../../services/erpService.ts';
import { listCustomers, listDealers } from '../../services/partyService.ts';
import { listSalesOrders, saveSalesOrder } from '../../services/salesFinanceService.ts';
import {
  evaluateSalesDiscountApproval,
  resolveCostingSettings,
} from '../../lib/integrationRules.ts';
import { approveOrRejectSalesDiscount } from '../../services/integrationService.ts';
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
  Customer,
  Dealer,
  InvoiceItem,
  Product,
  SalesOrder,
  VehicleModel,
  Warehouse,
} from '../../types/erp.ts';
import { DataTable, type TableColumn } from '../../components/common/DataTable.tsx';
import { Modal } from '../../components/common/Modal.tsx';
import { PrintButton } from '../../components/common/PrintButton.tsx';
import { PrintHeader } from '../../components/common/PrintHeader.tsx';
import { StatusBadge } from '../../components/common/StatusBadge.tsx';

interface SalesOrdersPageProps {
  onNotify: (type: 'success' | 'error', text: string) => void;
}

export const SalesOrdersPage: React.FC<SalesOrdersPageProps> = ({ onNotify }) => {
  const { actor, profile, company } = useAuth();
  const { openPrintPreview } = usePrintPreview();
  const [orders, setOrders] = useState<SalesOrder[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [dealers, setDealers] = useState<Dealer[]>([]);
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
    orderNumber: '',
    orderDate: new Date().toISOString().slice(0, 10),
    deliveryDate: '',
    branchId: '',
    warehouseId: '',
    partyType: 'Dealer' as 'Customer' | 'Dealer',
    partyId: '',
    status: 'Confirmed' as SalesOrder['status'],
  });
  const [items, setItems] = useState<InvoiceItem[]>([]);

  const canAdd = hasPermission(profile, 'sales', 'add');
  const canEdit = hasPermission(profile, 'sales', 'edit');
  const canPrint = hasPermission(profile, 'sales', 'print');

  const load = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    try {
      const [so, cust, dlr, br, wh, pr, vm, col, bat, chg] = await Promise.all([
        listSalesOrders(actor),
        listCustomers(actor),
        listDealers(actor),
        listBranches(actor),
        listWarehouses(actor),
        listProducts(actor),
        listVehicleModels(actor).catch(() => []),
        listColours(actor).catch(() => []),
        listBatteries(actor).catch(() => []),
        listChargers(actor).catch(() => []),
      ]);
      setOrders(so);
      setCustomers(cust);
      setDealers(dlr);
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

  const currentParty =
    form.partyType === 'Dealer'
      ? dealers.find((d) => d.id === form.partyId)
      : customers.find((c) => c.id === form.partyId);
  const interState = isInterStateSupply(company?.state || '', currentParty?.state || '');

  const openCreate = () => {
    const p = products[0];
    const d = dealers[0];
    setForm({
      orderNumber: `NM/SO/${String(orders.length + 1).padStart(4, '0')}`,
      orderDate: new Date().toISOString().slice(0, 10),
      deliveryDate: '',
      branchId: branches[0]?.id ?? '',
      warehouseId: warehouses[0]?.id ?? '',
      partyType: d ? 'Dealer' : 'Customer',
      partyId: d?.id ?? customers[0]?.id ?? '',
      status: 'Confirmed',
    });
    setItems(
      p
        ? [
            calculateInvoiceItemGst({
              productId: p.id,
              productCode: p.productCode,
              productName: p.name,
              hsnCode: p.hsnCode,
              unit: p.unit,
              quantity: 1,
              rate: p.salesPrice,
              discountPercent: 0,
              gstRate: p.gstRate,
              isInterState: false,
            }),
          ]
        : [],
    );
    setModalOpen(true);
  };

  const updateItem = (idx: number, patch: Partial<InvoiceItem>) => {
    setItems((prev) =>
      prev.map((it, i) => {
        if (i !== idx) return it;
        const p = patch.productId ? products.find((x) => x.id === patch.productId) : undefined;
        const calc = calculateInvoiceItemGst({
          productId: p?.id ?? it.productId,
          productCode: p?.productCode ?? it.productCode,
          productName: p?.name ?? it.productName,
          hsnCode: patch.hsnCode ?? p?.hsnCode ?? it.hsnCode,
          unit: p?.unit ?? it.unit,
          quantity: patch.quantity ?? it.quantity,
          rate: p ? p.salesPrice : patch.rate ?? it.rate,
          discountPercent: patch.discountPercent ?? it.discountPercent,
          gstRate: patch.gstRate ?? p?.gstRate ?? it.gstRate,
          isInterState: interState,
        });
        return {
          ...it,
          ...patch,
          ...calc,
        };
      }),
    );
  };

  const summary = summarizeInvoiceTotals(items);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actor) return;
    if (!currentParty) return onNotify('error', 'Select a customer or dealer.');
    if (items.length === 0) return onNotify('error', 'Add at least one line item.');
    if (!form.branchId || !form.warehouseId) return onNotify('error', 'Select branch and warehouse.');

    setSaving(true);
    try {
      const threshold = resolveCostingSettings(company).maxAutoDiscountPercent;
      const discEval = evaluateSalesDiscountApproval(items, threshold);
      const nextStatus: SalesOrder['status'] = discEval.requiresApproval
        ? 'Pending Discount Approval'
        : form.status;

      await saveSalesOrder(actor, {
        branchId: form.branchId,
        warehouseId: form.warehouseId,
        orderNumber: form.orderNumber.trim().toUpperCase(),
        orderDate: form.orderDate,
        deliveryDate: form.deliveryDate,
        partyType: form.partyType,
        partyId: currentParty.id,
        partyName: currentParty.name,
        partyState: currentParty.state,
        partyGstin: currentParty.gstin,
        items,
        subtotal: summary.taxableTotal,
        totalTax: summary.cgstTotal + summary.sgstTotal + summary.igstTotal,
        grandTotal: summary.grandTotal,
        status: nextStatus,
        maxDiscountPercent: discEval.maxDiscountPercent,
        discountApprovalStatus: discEval.discountApprovalStatus,
      });
      onNotify(
        'success',
        discEval.requiresApproval
          ? `Sales Order ${form.orderNumber} held for HQ Discount Approval (${discEval.maxDiscountPercent}% exceeds ${threshold}% limit).`
          : `Sales Order ${form.orderNumber} saved.`,
      );
      setModalOpen(false);
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const confirmOrder = async (so: SalesOrder) => {
    if (!actor) return;
    try {
      await saveSalesOrder(actor, { ...so, status: 'Confirmed' }, so.id);
      onNotify('success', `Order ${so.orderNumber} confirmed.`);
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    }
  };

  const columns: TableColumn<SalesOrder>[] = [
    {
      key: 'so',
      header: 'Order No. & Date',
      render: (r) => (
        <div>
          <div className="font-mono-tabular font-semibold">{r.orderNumber}</div>
          <div className="text-xs text-slate-500 font-mono-tabular">{r.orderDate}</div>
        </div>
      ),
    },
    {
      key: 'party',
      header: 'Customer / Dealer',
      render: (r) => (
        <div>
          <div className="font-medium text-slate-900">{r.partyName}</div>
          <div className="text-xs text-slate-500">{r.partyType} · {r.partyState || '—'}</div>
        </div>
      ),
    },
    {
      key: 'total',
      header: 'Order Value',
      align: 'right',
      render: (r) => <span className="font-mono-tabular font-semibold">{formatInr(r.grandTotal)}</span>,
    },
    {
      key: 'st',
      header: 'Stage',
      render: (r) => (
        <div className="space-y-0.5">
          <StatusBadge
            status={
              r.status === 'Confirmed' || r.status === 'Invoiced'
                ? 'accepted'
                : r.status === 'Cancelled' || r.status === 'Discount Rejected'
                  ? 'failed'
                  : 'pending'
            }
            label={r.status}
          />
          {typeof r.maxDiscountPercent === 'number' && r.maxDiscountPercent > 0 && (
            <div className="text-[10px] font-mono-tabular text-[#5B1026]">
              Max Disc: {r.maxDiscountPercent}% ({r.discountApprovalStatus || 'Auto'})
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'act',
      header: 'Action',
      align: 'right',
      hideOnPrint: true,
      render: (r) => (
        <div className="inline-flex items-center gap-1.5 justify-end">
          {canPrint && (
            <button
              type="button"
              onClick={() =>
                openPrintPreview(
                  buildSalesOrderDocument(r, {
                    companyLegalName: company?.legalName || company?.name,
                    branchName: lookupBranchName(branches, r.branchId),
                    warehouseName: lookupWarehouseName(warehouses, r.warehouseId),
                  }),
                )
              }
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#5B1026] border border-[#D4AF75]/70 bg-white rounded-md hover:bg-[#FAF5F0]"
            >
              <Printer className="w-3.5 h-3.5" /> Print Preview
            </button>
          )}
          {(profile?.isAdmin || hasPermission(profile, 'sales', 'approve')) &&
            r.status === 'Pending Discount Approval' && (
              <>
                <button
                  type="button"
                  onClick={async () => {
                    if (!actor) return;
                    try {
                      await approveOrRejectSalesDiscount(actor, r, 'APPROVED', 'Discount approved');
                      onNotify('success', `Discount approved for ${r.orderNumber}.`);
                      await load();
                    } catch (err) {
                      onNotify('error', extractFriendlyError(err));
                    }
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold text-white bg-emerald-700 rounded-md hover:bg-emerald-800"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" /> Approve Disc.
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (!actor) return;
                    try {
                      await approveOrRejectSalesDiscount(actor, r, 'REJECTED', 'Discount rejected');
                      onNotify('success', `Discount rejected for ${r.orderNumber}.`);
                      await load();
                    } catch (err) {
                      onNotify('error', extractFriendlyError(err));
                    }
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold text-white bg-red-600 rounded-md hover:bg-red-700"
                >
                  <XCircle className="w-3.5 h-3.5" /> Reject
                </button>
              </>
            )}
          {canEdit && (r.status === 'Enquiry' || r.status === 'Quotation') && (
            <button
              type="button"
              onClick={() => void confirmOrder(r)}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-emerald-700 border border-emerald-300 rounded-md hover:bg-emerald-50"
            >
              <CheckCircle2 className="w-3.5 h-3.5" /> Confirm Order
            </button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div id="print-sales-orders-register" className="space-y-5">
      <PrintHeader
        title="Sales Orders Register"
        subtitle={`${orders.length} Orders · Total Booked ${formatInr(orders.reduce((s, o) => s + (o.grandTotal || 0), 0))}`}
      />
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#7A0C1B]/10 text-[#7A0C1B] flex items-center justify-center shrink-0">
            <ShoppingCart className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Sales Enquiries, Quotations & Orders</h1>
            <p className="text-xs text-slate-500">
              {orders.length} orders · Total Booked:{' '}
              <span className="font-mono-tabular font-semibold text-slate-900">
                {formatInr(orders.reduce((s, o) => s + (o.grandTotal || 0), 0))}
              </span>
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canPrint && (
            <PrintButton
              targetId="print-sales-orders-register"
              documentTitle="Sales-Orders-Register"
              label="Print List"
              orientation="landscape"
              onNotify={onNotify}
            />
          )}
          {canAdd && (
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-lg"
            >
              <Plus className="w-4 h-4" /> New Sales Order
            </button>
          )}
        </div>
      </div>

      <DataTable
        data={orders}
        columns={columns}
        keyExtractor={(r) => r.id}
        loading={loading}
        searchPlaceholder="Search order no, dealer, customer..."
        searchFilter={(r, q) =>
          r.orderNumber.toLowerCase().includes(q) || r.partyName.toLowerCase().includes(q)
        }
      />

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Create Sales Quotation / Order" maxWidthClass="max-w-4xl">
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Order Number *</label>
              <input
                type="text"
                required
                value={form.orderNumber}
                onChange={(e) => setForm({ ...form, orderNumber: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Stage</label>
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value as SalesOrder['status'] })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="Enquiry">Enquiry</option>
                <option value="Quotation">Quotation</option>
                <option value="Confirmed">Confirmed Order</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Date</label>
              <input
                type="date"
                value={form.orderDate}
                onChange={(e) => setForm({ ...form, orderDate: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Buyer Type</label>
              <select
                value={form.partyType}
                onChange={(e) => {
                  const pt = e.target.value as 'Customer' | 'Dealer';
                  setForm({
                    ...form,
                    partyType: pt,
                    partyId: pt === 'Dealer' ? dealers[0]?.id ?? '' : customers[0]?.id ?? '',
                  });
                }}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="Dealer">Dealer (B2B)</option>
                <option value="Customer">Retail Customer (B2C)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Select Party *</label>
              <select
                required
                value={form.partyId}
                onChange={(e) => setForm({ ...form, partyId: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="">Select</option>
                {(form.partyType === 'Dealer' ? dealers : customers).map((p) => (
                  <option key={p.id} value={p.id}>{p.code} · {p.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Branch & Warehouse *</label>
              <div className="grid grid-cols-2 gap-1.5">
                <select
                  required
                  value={form.branchId}
                  onChange={(e) => setForm({ ...form, branchId: e.target.value })}
                  className="px-2 py-2 text-xs border border-slate-300 rounded-lg"
                >
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>{b.code}</option>
                  ))}
                </select>
                <select
                  required
                  value={form.warehouseId}
                  onChange={(e) => setForm({ ...form, warehouseId: e.target.value })}
                  className="px-2 py-2 text-xs border border-slate-300 rounded-lg"
                >
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>{w.code}</option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <div className="bg-slate-50 px-4 py-2 border-b border-slate-200 flex items-center justify-between text-xs font-semibold">
              <span>Line Items ({interState ? 'IGST Inter-State' : 'CGST + SGST Intra-State'})</span>
              <button
                type="button"
                onClick={() => {
                  const p = products[0];
                  if (p)
                    setItems((prev) => [
                      ...prev,
                      calculateInvoiceItemGst({
                        productId: p.id,
                        productCode: p.productCode,
                        productName: p.name,
                        hsnCode: p.hsnCode,
                        unit: p.unit,
                        quantity: 1,
                        rate: p.salesPrice,
                        discountPercent: 0,
                        gstRate: p.gstRate,
                        isInterState: interState,
                      }),
                    ]);
                }}
                className="text-[#7A0C1B] hover:underline"
              >
                + Add Item
              </button>
            </div>
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200">
                <tr>
                  <th className="p-2 text-left">Product</th>
                  <th className="p-2 text-right">Qty</th>
                  <th className="p-2 text-right">Rate (₹)</th>
                  <th className="p-2 text-right">Disc %</th>
                  <th className="p-2 text-right">Total (incl. GST)</th>
                  <th className="p-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {items.map((it, idx) => (
                  <tr key={idx}>
                    <td className="p-2">
                      <select
                        value={it.productId}
                        onChange={(e) => updateItem(idx, { productId: e.target.value })}
                        className="w-56 px-2 py-1 border border-slate-300 rounded"
                      >
                        {products.map((p) => (
                          <option key={p.id} value={p.id}>{p.productCode} · {p.name}</option>
                        ))}
                      </select>
                      <VariantPicker
                        value={it}
                        models={vlModels}
                        colours={colours}
                        batteries={batteries}
                        chargers={chargers}
                        onChange={(v) =>
                          updateItem(idx, {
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
                            ...(v.suggestedSellingPrice ? { rate: v.suggestedSellingPrice } : {}),
                          })
                        }
                      />
                      {buildVariantLabel(it) && (
                        <div className="text-[10px] text-[#5B1026] mt-0.5">{buildVariantLabel(it)}</div>
                      )}
                    </td>
                    <td className="p-2 text-right">
                      <input
                        type="number"
                        min={1}
                        value={it.quantity}
                        onChange={(e) => updateItem(idx, { quantity: Math.max(1, Number(e.target.value) || 1) })}
                        className="w-16 px-2 py-1 border border-slate-300 rounded text-right font-mono-tabular"
                      />
                    </td>
                    <td className="p-2 text-right">
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={it.rate}
                        onChange={(e) => updateItem(idx, { rate: Number(e.target.value) || 0 })}
                        className="w-24 px-2 py-1 border border-slate-300 rounded text-right font-mono-tabular"
                      />
                    </td>
                    <td className="p-2 text-right">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={it.discountPercent}
                        onChange={(e) => updateItem(idx, { discountPercent: Number(e.target.value) || 0 })}
                        className="w-16 px-2 py-1 border border-slate-300 rounded text-right font-mono-tabular"
                      />
                    </td>
                    <td className="p-2 text-right font-mono-tabular font-semibold">{formatInr(it.totalAmount)}</td>
                    <td className="p-2 text-right">
                      <button
                        type="button"
                        onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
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

          <div className="flex items-center justify-between pt-2">
            <div className="text-sm font-bold font-mono-tabular">
              Order Total: {formatInr(summary.grandTotal)}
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
                {saving ? 'Saving...' : 'Save Sales Order'}
              </button>
            </div>
          </div>
        </form>
      </Modal>
    </div>
  );
};
