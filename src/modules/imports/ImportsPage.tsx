import React, { useCallback, useEffect, useState } from 'react';
import { Anchor, CheckCircle2, Plus, Printer, Trash2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { usePrintPreview } from '../../context/PrintPreviewContext.tsx';
import { extractFriendlyError } from '../../lib/firebase.ts';
import { hasPermission } from '../../lib/permissions.ts';
import { allocateImportLandedCosts } from '../../lib/gstEngine.ts';
import { formatInr } from '../../lib/validators.ts';
import { listProducts, listWarehouses } from '../../services/erpService.ts';
import { listSuppliers } from '../../services/partyService.ts';
import {
  listImportShipments,
  receiveImportShipmentToStock,
  saveImportShipment,
} from '../../services/procurementInventoryService.ts';
import {
  buildImportShipmentDocument,
  buildTabularReportDocument,
} from '../../utils/printAdapters.ts';
import type { ImportShipment, Product, Supplier, Warehouse } from '../../types/erp.ts';
import { DataTable, type TableColumn } from '../../components/common/DataTable.tsx';
import { Modal } from '../../components/common/Modal.tsx';
import { PrintHeader } from '../../components/common/PrintHeader.tsx';
import { StatusBadge } from '../../components/common/StatusBadge.tsx';

interface ImportsPageProps {
  onNotify: (type: 'success' | 'error', text: string) => void;
}

export const ImportsPage: React.FC<ImportsPageProps> = ({ onNotify }) => {
  const { actor, profile, company } = useAuth();
  const { openPrintPreview } = usePrintPreview();
  const [shipments, setShipments] = useState<ImportShipment[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    shipmentNumber: '',
    warehouseId: '',
    supplierId: '',
    countryOfOrigin: 'China',
    currency: 'USD',
    exchangeRate: '84.50',
    proformaInvoiceNo: '',
    commercialInvoiceNo: '',
    packingListNo: '',
    billOfLadingNo: '',
    containerNumber: '',
    shippingLine: '',
    portOfLoading: '',
    portOfDischarge: 'Kolkata Port',
    etaDate: new Date().toISOString().slice(0, 10),
    actualArrivalDate: '',
    billOfEntryNo: '',
    allocationBasis: 'value' as 'quantity' | 'value',
    freightCostInr: '0',
    insuranceCostInr: '0',
    customsDutyInr: '0',
    portClearingInr: '0',
    status: 'In Transit' as ImportShipment['status'],
  });
  const [rawItems, setRawItems] = useState<
    { productId: string; productName: string; quantity: number; foreignUnitPrice: number }[]
  >([]);

  const canAdd = hasPermission(profile, 'imports', 'add');
  const canEdit = hasPermission(profile, 'imports', 'edit');
  const canPrint = hasPermission(profile, 'imports', 'print');

  const load = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    try {
      const [imp, sup, wh, pr] = await Promise.all([
        listImportShipments(actor),
        listSuppliers(actor),
        listWarehouses(actor),
        listProducts(actor),
      ]);
      setShipments(imp);
      setSuppliers(sup);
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

  const landedPreview = allocateImportLandedCosts({
    exchangeRate: Number(form.exchangeRate) || 1,
    freightCostInr: Number(form.freightCostInr) || 0,
    insuranceCostInr: Number(form.insuranceCostInr) || 0,
    customsDutyInr: Number(form.customsDutyInr) || 0,
    portClearingInr: Number(form.portClearingInr) || 0,
    allocationBasis: form.allocationBasis,
    items: rawItems,
  });

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actor) return;
    if (rawItems.length === 0) return onNotify('error', 'Add at least one imported SKU.');
    const sup = suppliers.find((s) => s.id === form.supplierId);
    if (!sup || !form.warehouseId) return onNotify('error', 'Select supplier and destination warehouse.');

    setSaving(true);
    try {
      await saveImportShipment(actor, {
        warehouseId: form.warehouseId,
        shipmentNumber: form.shipmentNumber.trim().toUpperCase(),
        supplierId: sup.id,
        supplierName: sup.name,
        countryOfOrigin: form.countryOfOrigin,
        currency: form.currency,
        exchangeRate: Number(form.exchangeRate) || 1,
        proformaInvoiceNo: form.proformaInvoiceNo,
        commercialInvoiceNo: form.commercialInvoiceNo,
        packingListNo: form.packingListNo,
        billOfLadingNo: form.billOfLadingNo,
        containerNumber: form.containerNumber.toUpperCase(),
        shippingLine: form.shippingLine,
        portOfLoading: form.portOfLoading,
        portOfDischarge: form.portOfDischarge,
        etaDate: form.etaDate,
        actualArrivalDate: form.actualArrivalDate,
        billOfEntryNo: form.billOfEntryNo,
        allocationBasis: form.allocationBasis,
        freightCostInr: Number(form.freightCostInr) || 0,
        insuranceCostInr: Number(form.insuranceCostInr) || 0,
        customsDutyInr: Number(form.customsDutyInr) || 0,
        portClearingInr: Number(form.portClearingInr) || 0,
        items: landedPreview.items,
        totalLandedCostInr: landedPreview.totalLandedCostInr,
        status: form.status,
      });
      onNotify('success', `Import shipment ${form.shipmentNumber} saved.`);
      setModalOpen(false);
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleReceiveToStock = async (sh: ImportShipment) => {
    if (!actor) return;
    const wh = warehouses.find((w) => w.id === sh.warehouseId);
    if (!wh) return onNotify('error', 'Target warehouse not found.');
    try {
      await receiveImportShipmentToStock(
        actor,
        sh,
        wh,
        new Map(products.map((p) => [p.id, p])),
      );
      onNotify('success', `Import ${sh.shipmentNumber} received into ${wh.name} at landed unit costs.`);
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    }
  };

  const columns: TableColumn<ImportShipment>[] = [
    {
      key: 'sh',
      header: 'Shipment / Container',
      render: (r) => (
        <div>
          <div className="font-mono-tabular font-semibold text-slate-900">{r.shipmentNumber}</div>
          <div className="text-xs text-slate-500 font-mono-tabular">
            Container: {r.containerNumber || '—'} · BL: {r.billOfLadingNo || '—'}
          </div>
        </div>
      ),
    },
    {
      key: 'sup',
      header: 'Origin & Supplier',
      render: (r) => (
        <div>
          <div className="font-medium text-slate-900">{r.supplierName}</div>
          <div className="text-xs text-slate-500">{r.countryOfOrigin} · {r.portOfDischarge} · ETA {r.etaDate}</div>
        </div>
      ),
    },
    {
      key: 'landed',
      header: 'Total Landed Cost',
      align: 'right',
      render: (r) => (
        <div>
          <div className="font-mono-tabular font-semibold">{formatInr(r.totalLandedCostInr)}</div>
          <div className="text-[11px] text-slate-500 font-mono-tabular">
            FX: {r.currency} @ ₹{r.exchangeRate}
          </div>
        </div>
      ),
    },
    {
      key: 'st',
      header: 'Status',
      render: (r) => (
        <StatusBadge status={r.status === 'Received' || r.status === 'Cleared' ? 'accepted' : 'pending'} label={r.status} />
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
              onClick={() => {
                const wh = warehouses.find((w) => w.id === r.warehouseId);
                openPrintPreview(
                  buildImportShipmentDocument(r, {
                    warehouseName: wh?.name,
                    companyLegalName: company?.legalName || company?.name,
                  }),
                );
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#5B1026] border border-[#D4AF75] rounded-md hover:bg-[#FAF5F0]"
            >
              <Printer className="w-3.5 h-3.5" /> Print Preview
            </button>
          )}
          {canEdit && r.status !== 'Received' && (
            <button
              type="button"
              onClick={() => void handleReceiveToStock(r)}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md"
            >
              <CheckCircle2 className="w-3.5 h-3.5" /> Receive to Stock
            </button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div id="print-imports-register" className="space-y-5">
      <PrintHeader title="Import Shipments Register" subtitle="Containers, Bill of Entry & Landed Cost Summary" />
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#7A0C1B]/10 text-[#7A0C1B] flex items-center justify-center shrink-0">
            <Anchor className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Import Shipments & Landed Cost</h1>
            <p className="text-xs text-slate-500">
              Container tracking, Bill of Entry, Customs Duty allocation · Direct ICEGATE API integration not configured
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canPrint && (
            <button
              type="button"
              onClick={() =>
                openPrintPreview(
                  buildTabularReportDocument({
                    id: 'imports-register',
                    title: 'Import Shipments Register',
                    subtitle: `${shipments.length} Containers & Landed Cost Summary`,
                    filenamePrefix: 'NOVAN_IMPORTS_REGISTER',
                    orientation: 'landscape',
                    columns: [
                      { key: 'sh', label: 'Shipment No.', align: 'left', widthPct: 16, mono: true },
                      { key: 'sup', label: 'Supplier / Origin', align: 'left', widthPct: 24 },
                      { key: 'ctr', label: 'Container / BL / BOE', align: 'left', widthPct: 24, mono: true },
                      { key: 'eta', label: 'ETA', align: 'center', widthPct: 10, mono: true },
                      { key: 'cost', label: 'Landed Cost', align: 'right', widthPct: 14, mono: true },
                      { key: 'status', label: 'Status', align: 'center', widthPct: 12 },
                    ],
                    rows: shipments.map((s) => ({
                      cells: {
                        sh: s.shipmentNumber,
                        sup: `${s.supplierName} (${s.countryOfOrigin})`,
                        ctr: `${s.containerNumber || '-'} / ${s.billOfLadingNo || '-'} / ${s.billOfEntryNo || '-'}`,
                        eta: s.etaDate || '-',
                        cost: formatInr(s.totalLandedCostInr),
                        status: s.status,
                      },
                    })),
                    companyLegalName: company?.legalName || company?.name,
                  }),
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#5B1026] bg-[#FAF5F0] border border-[#D4AF75] rounded-lg hover:bg-[#F5EBD9]"
            >
              <Printer className="w-3.5 h-3.5" /> Print Preview
            </button>
          )}
          {canAdd && (
            <button
              type="button"
              onClick={() => {
                const p = products[0];
                setForm((f) => ({
                  ...f,
                  shipmentNumber: `NM/IMP/${String(shipments.length + 1).padStart(4, '0')}`,
                  warehouseId: warehouses[0]?.id ?? '',
                  supplierId: suppliers[0]?.id ?? '',
                }));
                setRawItems(p ? [{ productId: p.id, productName: p.name, quantity: 10, foreignUnitPrice: 100 }] : []);
                setModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-lg"
            >
              <Plus className="w-4 h-4" /> New Import Shipment
            </button>
          )}
        </div>
      </div>

      <DataTable
        data={shipments}
        columns={columns}
        keyExtractor={(r) => r.id}
        loading={loading}
        searchPlaceholder="Search shipment no, container, BL, BOE..."
        searchFilter={(r, q) =>
          r.shipmentNumber.toLowerCase().includes(q) ||
          r.containerNumber.toLowerCase().includes(q) ||
          r.billOfLadingNo.toLowerCase().includes(q) ||
          r.supplierName.toLowerCase().includes(q)
        }
      />

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Record Import Container & Landed Cost" maxWidthClass="max-w-4xl">
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Shipment No. *</label>
              <input
                type="text"
                required
                value={form.shipmentNumber}
                onChange={(e) => setForm({ ...form, shipmentNumber: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Import Supplier *</label>
              <select
                required
                value={form.supplierId}
                onChange={(e) => setForm({ ...form, supplierId: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="">Select</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Target Warehouse *</label>
              <select
                required
                value={form.warehouseId}
                onChange={(e) => setForm({ ...form, warehouseId: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="">Select</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>{w.code} · {w.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Currency & FX Rate</label>
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  type="text"
                  value={form.currency}
                  onChange={(e) => setForm({ ...form, currency: e.target.value.toUpperCase() })}
                  className="px-2 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
                />
                <input
                  type="number"
                  step="0.01"
                  value={form.exchangeRate}
                  onChange={(e) => setForm({ ...form, exchangeRate: e.target.value })}
                  className="px-2 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Container No.</label>
              <input
                type="text"
                value={form.containerNumber}
                onChange={(e) => setForm({ ...form, containerNumber: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular uppercase"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Bill of Lading (BL)</label>
              <input
                type="text"
                value={form.billOfLadingNo}
                onChange={(e) => setForm({ ...form, billOfLadingNo: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Bill of Entry (BOE)</label>
              <input
                type="text"
                value={form.billOfEntryNo}
                onChange={(e) => setForm({ ...form, billOfEntryNo: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Allocation Basis</label>
              <select
                value={form.allocationBasis}
                onChange={(e) => setForm({ ...form, allocationBasis: e.target.value as 'quantity' | 'value' })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="value">By Value (Proportional INR)</option>
                <option value="quantity">By Quantity</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Freight (INR)</label>
              <input
                type="number"
                min={0}
                value={form.freightCostInr}
                onChange={(e) => setForm({ ...form, freightCostInr: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Insurance (INR)</label>
              <input
                type="number"
                min={0}
                value={form.insuranceCostInr}
                onChange={(e) => setForm({ ...form, insuranceCostInr: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Customs Duty (INR)</label>
              <input
                type="number"
                min={0}
                value={form.customsDutyInr}
                onChange={(e) => setForm({ ...form, customsDutyInr: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Port Clearing (INR)</label>
              <input
                type="number"
                min={0}
                value={form.portClearingInr}
                onChange={(e) => setForm({ ...form, portClearingInr: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
              />
            </div>
          </div>

          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <div className="bg-slate-50 px-4 py-2 border-b border-slate-200 flex items-center justify-between text-xs font-semibold">
              <span>Imported Components & Landed Cost Preview</span>
              <button
                type="button"
                onClick={() => {
                  const p = products[0];
                  if (p) setRawItems((prev) => [...prev, { productId: p.id, productName: p.name, quantity: 10, foreignUnitPrice: 50 }]);
                }}
                className="text-[#7A0C1B] hover:underline"
              >
                + Add Component
              </button>
            </div>
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200">
                <tr>
                  <th className="p-2 text-left">Product</th>
                  <th className="p-2 text-right">Qty</th>
                  <th className="p-2 text-right">Unit ({form.currency})</th>
                  <th className="p-2 text-right">Landed Unit (INR)</th>
                  <th className="p-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {rawItems.map((it, idx) => (
                  <tr key={idx}>
                    <td className="p-2">
                      <select
                        value={it.productId}
                        onChange={(e) => {
                          const p = products.find((x) => x.id === e.target.value);
                          setRawItems((prev) =>
                            prev.map((x, i) =>
                              i === idx ? { ...x, productId: e.target.value, productName: p?.name ?? '' } : x,
                            ),
                          );
                        }}
                        className="w-48 px-2 py-1 border border-slate-300 rounded"
                      >
                        {products.map((p) => (
                          <option key={p.id} value={p.id}>{p.productCode} · {p.name}</option>
                        ))}
                      </select>
                    </td>
                    <td className="p-2 text-right">
                      <input
                        type="number"
                        min={1}
                        value={it.quantity}
                        onChange={(e) =>
                          setRawItems((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, quantity: Number(e.target.value) || 1 } : x)),
                          )
                        }
                        className="w-20 px-2 py-1 border border-slate-300 rounded text-right font-mono-tabular"
                      />
                    </td>
                    <td className="p-2 text-right">
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={it.foreignUnitPrice}
                        onChange={(e) =>
                          setRawItems((prev) =>
                            prev.map((x, i) =>
                              i === idx ? { ...x, foreignUnitPrice: Number(e.target.value) || 0 } : x,
                            ),
                          )
                        }
                        className="w-24 px-2 py-1 border border-slate-300 rounded text-right font-mono-tabular"
                      />
                    </td>
                    <td className="p-2 text-right font-mono-tabular font-semibold text-[#7A0C1B]">
                      {formatInr(landedPreview.items[idx]?.landedUnitCostInr ?? 0)}
                    </td>
                    <td className="p-2 text-right">
                      <button
                        type="button"
                        onClick={() => setRawItems((prev) => prev.filter((_, i) => i !== idx))}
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
            <div className="text-sm font-bold font-mono-tabular text-slate-900">
              Total Landed Cost: {formatInr(landedPreview.totalLandedCostInr)}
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
                {saving ? 'Saving...' : 'Save Shipment'}
              </button>
            </div>
          </div>
        </form>
      </Modal>
    </div>
  );
};
