import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Cog, Plus, Printer, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { usePrintPreview } from '../../context/PrintPreviewContext.tsx';
import { extractFriendlyError } from '../../lib/firebase.ts';
import { hasPermission } from '../../lib/permissions.ts';
import { formatInr } from '../../lib/validators.ts';
import { listBranches, listProducts, listWarehouses } from '../../services/erpService.ts';
import {
  issueBomMaterialsForProduction,
  listBoms,
  listProductionOrders,
  listVehicleSerials,
  registerVehicleSerial,
  saveProductionOrder,
  updateProductionOrderStatus,
} from '../../services/manufacturingService.ts';
import { getOrInitCatalogConfig } from '../../services/partyService.ts';
import {
  buildProductionOrderDocument,
  buildTabularReportDocument,
} from '../../utils/printAdapters.ts';
import type {
  BillOfMaterials,
  Branch,
  Product,
  ProductionOrder,
  VehicleSerial,
  Warehouse,
} from '../../types/erp.ts';
import { DataTable, type TableColumn } from '../../components/common/DataTable.tsx';
import { Modal } from '../../components/common/Modal.tsx';
import { PrintHeader } from '../../components/common/PrintHeader.tsx';
import { StatusBadge } from '../../components/common/StatusBadge.tsx';

interface ManufacturingPageProps {
  onNotify: (type: 'success' | 'error', text: string) => void;
}

export const ManufacturingPage: React.FC<ManufacturingPageProps> = ({ onNotify }) => {
  const { actor, profile, company } = useAuth();
  const { openPrintPreview } = usePrintPreview();
  const [tab, setTab] = useState<'orders' | 'serials'>('orders');
  const [orders, setOrders] = useState<ProductionOrder[]>([]);
  const [serials, setSerials] = useState<VehicleSerial[]>([]);
  const [boms, setBoms] = useState<BillOfMaterials[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [colours, setColours] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  const [orderModal, setOrderModal] = useState(false);
  const [serialModal, setSerialModal] = useState(false);
  const [saving, setSaving] = useState(false);

  const [orderForm, setOrderForm] = useState({
    orderNumber: '',
    productionDate: new Date().toISOString().slice(0, 10),
    branchId: '',
    warehouseId: '',
    bomId: '',
    colour: 'Deep Maroon',
    plannedQuantity: '5',
    assemblyOperator: '',
    labourOverheadCost: '1500',
    remarks: '',
  });

  const [serialForm, setSerialForm] = useState({
    productionOrderId: '',
    vehicleNumber: '',
    chassisNumber: '',
    motorNumber: '',
    controllerNumber: '',
    batteryNumber: '',
    batteryDetails: '48V Lithium / Lead-Acid',
    controllerDetails: '24-Tube Brushless Controller',
    assemblyOperator: '',
  });

  const canAdd = hasPermission(profile, 'manufacturing', 'add');
  const canApprove = hasPermission(profile, 'manufacturing', 'approve');
  const canPrint = hasPermission(profile, 'manufacturing', 'print');

  const load = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    try {
      const [ord, ser, bm, br, wh, pr, cfg] = await Promise.all([
        listProductionOrders(actor),
        listVehicleSerials(actor),
        listBoms(actor),
        listBranches(actor),
        listWarehouses(actor),
        listProducts(actor),
        getOrInitCatalogConfig(actor),
      ]);
      setOrders(ord);
      setSerials(ser);
      setBoms(bm);
      setBranches(br);
      setWarehouses(wh);
      setProducts(pr);
      setColours(cfg.colours);
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setLoading(false);
    }
  }, [actor, onNotify]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreateOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actor) return;
    const bom = boms.find((b) => b.id === orderForm.bomId);
    if (!bom) return onNotify('error', 'Select an active BOM first.');
    if (!orderForm.branchId || !orderForm.warehouseId) {
      return onNotify('error', 'Select branch and assembly warehouse.');
    }
    const qty = Math.max(1, Number(orderForm.plannedQuantity) || 1);
    const labour = Number(orderForm.labourOverheadCost) || 0;
    const matCost = bom.totalStandardCost * qty;
    const unitCost = Math.round(((matCost + labour) / qty) * 100) / 100;

    setSaving(true);
    try {
      await saveProductionOrder(actor, {
        branchId: orderForm.branchId,
        warehouseId: orderForm.warehouseId,
        orderNumber: orderForm.orderNumber.trim().toUpperCase(),
        productionDate: orderForm.productionDate,
        bomId: bom.id,
        vehicleModel: bom.vehicleModel,
        colour: orderForm.colour,
        finishedProductId: bom.finishedProductId,
        plannedQuantity: qty,
        completedQuantity: 0,
        assemblyOperator: orderForm.assemblyOperator.trim(),
        totalMaterialCost: matCost,
        labourOverheadCost: labour,
        unitProductionCost: unitCost,
        status: 'Planned',
        remarks: orderForm.remarks,
      });
      onNotify('success', `Production Order ${orderForm.orderNumber} created.`);
      setOrderModal(false);
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleIssueMaterials = async (ord: ProductionOrder) => {
    if (!actor) return;
    const bom = boms.find((b) => b.id === ord.bomId);
    const wh = warehouses.find((w) => w.id === ord.warehouseId);
    if (!bom || !wh) return onNotify('error', 'BOM or warehouse missing.');
    try {
      await issueBomMaterialsForProduction(actor, ord, bom, wh, Boolean(company?.allowNegativeStock));
      onNotify('success', `BOM components issued from ${wh.name} for ${ord.orderNumber}.`);
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    }
  };

  const handleAdvanceStatus = async (ord: ProductionOrder, next: ProductionOrder['status']) => {
    if (!actor) return;
    const fp = products.find((p) => p.id === ord.finishedProductId);
    const wh = warehouses.find((w) => w.id === ord.warehouseId);
    try {
      await updateProductionOrderStatus(actor, ord, next, fp, wh);
      onNotify('success', `Order ${ord.orderNumber} moved to ${next}.`);
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    }
  };

  const handleRegisterSerial = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actor) return;
    const ord = orders.find((o) => o.id === serialForm.productionOrderId);
    if (!ord) return onNotify('error', 'Select a production order.');
    setSaving(true);
    try {
      await registerVehicleSerial(
        actor,
        {
          warehouseId: ord.warehouseId,
          productionOrderId: ord.id,
          productId: ord.finishedProductId,
          vehicleModel: ord.vehicleModel,
          colour: ord.colour,
          vehicleNumber: serialForm.vehicleNumber,
          chassisNumber: serialForm.chassisNumber,
          motorNumber: serialForm.motorNumber,
          controllerNumber: serialForm.controllerNumber,
          batteryNumber: serialForm.batteryNumber,
          batteryDetails: serialForm.batteryDetails,
          controllerDetails: serialForm.controllerDetails,
          productionDate: new Date().toISOString().slice(0, 10),
          assemblyOperator: serialForm.assemblyOperator || ord.assemblyOperator,
          qualityInspector: '',
          qcStatus: 'Pending',
          lifecycleStatus: 'In Assembly',
        },
        serials,
      );
      onNotify('success', `Vehicle ${serialForm.chassisNumber.toUpperCase()} registered for traceability.`);
      setSerialModal(false);
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const orderColumns: TableColumn<ProductionOrder>[] = [
    {
      key: 'ord',
      header: 'Order No. & Date',
      render: (r) => (
        <div>
          <div className="font-mono-tabular font-semibold">{r.orderNumber}</div>
          <div className="text-xs text-slate-500 font-mono-tabular">{r.productionDate}</div>
        </div>
      ),
    },
    {
      key: 'model',
      header: 'EV Model & Colour',
      render: (r) => (
        <div>
          <div className="font-medium text-slate-900">{r.vehicleModel} ({r.colour})</div>
          <div className="text-xs text-slate-500">Operator: {r.assemblyOperator || '—'}</div>
        </div>
      ),
    },
    {
      key: 'qty',
      header: 'Qty (Done / Plan)',
      align: 'right',
      render: (r) => (
        <span className="font-mono-tabular font-semibold">
          {r.completedQuantity} / {r.plannedQuantity}
        </span>
      ),
    },
    {
      key: 'cost',
      header: 'Unit Cost',
      align: 'right',
      render: (r) => <span className="font-mono-tabular">{formatInr(r.unitProductionCost)}</span>,
    },
    {
      key: 'st',
      header: 'Stage',
      render: (r) => (
        <StatusBadge
          status={r.status === 'Finished Goods Approved' || r.status === 'QC Approved' ? 'accepted' : 'pending'}
          label={r.status}
        />
      ),
    },
    {
      key: 'act',
      header: 'Workflow',
      align: 'right',
      hideOnPrint: true,
      render: (r) => {
        const actionBtn = !canApprove
          ? null
          : r.status === 'Planned' || r.status === 'Approved' ? (
              <button
                type="button"
                onClick={() => void handleIssueMaterials(r)}
                className="px-2.5 py-1 text-xs font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-md"
              >
                Issue BOM Stock
              </button>
            ) : r.status === 'Materials Issued' ? (
              <button
                type="button"
                onClick={() => void handleAdvanceStatus(r, 'Assembling')}
                className="px-2.5 py-1 text-xs font-medium text-blue-700 border border-blue-300 rounded-md hover:bg-blue-50"
              >
                Start Assembly
              </button>
            ) : r.status === 'Assembling' ? (
              <button
                type="button"
                onClick={() => void handleAdvanceStatus(r, 'QC Pending')}
                className="px-2.5 py-1 text-xs font-medium text-amber-800 border border-amber-300 rounded-md hover:bg-amber-50"
              >
                Send to QC
              </button>
            ) : r.status === 'QC Pending' || r.status === 'QC Approved' ? (
              <button
                type="button"
                onClick={() => void handleAdvanceStatus(r, 'Finished Goods Approved')}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md"
              >
                <CheckCircle2 className="w-3.5 h-3.5" /> Approve FG Stock
              </button>
            ) : null;
        return (
          <div className="inline-flex items-center gap-1.5 justify-end">
            {canPrint && (
              <button
                type="button"
                onClick={() => {
                  const br = branches.find((b) => b.id === r.branchId);
                  const wh = warehouses.find((w) => w.id === r.warehouseId);
                  const bm = boms.find((b) => b.id === r.bomId);
                  openPrintPreview(
                    buildProductionOrderDocument(r, serials, {
                      branchName: br?.name,
                      warehouseName: wh?.name,
                      bomCode: bm ? `${bm.bomCode} (${bm.revision})` : undefined,
                      companyLegalName: company?.legalName || company?.name,
                    }),
                  );
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#5B1026] border border-[#D4AF75] rounded-md hover:bg-[#FAF5F0]"
              >
                <Printer className="w-3.5 h-3.5" /> Print Preview
              </button>
            )}
            {actionBtn}
          </div>
        );
      },
    },
  ];

  const serialColumns: TableColumn<VehicleSerial>[] = [
    {
      key: 'veh',
      header: 'Vehicle / Chassis No.',
      render: (r) => (
        <div>
          <div className="font-mono-tabular font-semibold text-slate-900">{r.chassisNumber}</div>
          <div className="text-xs text-slate-500 font-mono-tabular">Veh: {r.vehicleNumber}</div>
        </div>
      ),
    },
    {
      key: 'parts',
      header: 'Motor / Battery / Controller',
      render: (r) => (
        <div className="text-xs font-mono-tabular">
          <div>Motor: {r.motorNumber || '—'}</div>
          <div className="text-slate-500">Bat: {r.batteryNumber || '—'} · Ctrl: {r.controllerNumber || '—'}</div>
        </div>
      ),
    },
    {
      key: 'mod',
      header: 'Model & Colour',
      render: (r) => (
        <span className="text-xs font-medium">
          {r.vehicleModel} · {r.colour}
        </span>
      ),
    },
    {
      key: 'qc',
      header: 'QC Status',
      render: (r) => (
        <StatusBadge
          status={r.qcStatus === 'Passed' ? 'accepted' : r.qcStatus === 'Rejected' ? 'failed' : 'pending'}
          label={r.qcStatus}
        />
      ),
    },
    {
      key: 'life',
      header: 'Lifecycle',
      render: (r) => <StatusBadge status={r.lifecycleStatus === 'Available' || r.lifecycleStatus === 'Delivered' ? 'active' : 'pending'} label={r.lifecycleStatus} />,
    },
  ];

  return (
    <div id="print-manufacturing-register" className="space-y-5">
      <PrintHeader
        title={tab === 'orders' ? 'Production Orders Register' : 'Vehicle & Chassis Serial Register'}
        subtitle="E-Rickshaw Manufacturing & Traceability"
      />
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#7A0C1B]/10 text-[#7A0C1B] flex items-center justify-center shrink-0">
            <Cog className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">E-Rickshaw Manufacturing & Traceability</h1>
            <p className="text-xs text-slate-500">
              {orders.length} assembly orders · {serials.length} chassis/motor serial records
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {canPrint && (
            <button
              type="button"
              onClick={() => {
                if (tab === 'orders') {
                  openPrintPreview(
                    buildTabularReportDocument({
                      id: 'production-orders-register',
                      title: 'Production Orders Register',
                      subtitle: `${orders.length} Assembly Orders`,
                      filenamePrefix: 'NOVAN_PRODUCTION_ORDERS',
                      orientation: 'landscape',
                      columns: [
                        { key: 'ord', label: 'Order No.', align: 'left', widthPct: 16, mono: true },
                        { key: 'date', label: 'Date', align: 'center', widthPct: 11, mono: true },
                        { key: 'model', label: 'EV Model & Colour', align: 'left', widthPct: 24 },
                        { key: 'op', label: 'Operator', align: 'left', widthPct: 14 },
                        { key: 'qty', label: 'Done / Plan', align: 'center', widthPct: 11, mono: true },
                        { key: 'cost', label: 'Unit Cost', align: 'right', widthPct: 12, mono: true },
                        { key: 'st', label: 'Stage', align: 'center', widthPct: 12 },
                      ],
                      rows: orders.map((o) => ({
                        cells: {
                          ord: o.orderNumber,
                          date: o.productionDate,
                          model: `${o.vehicleModel} (${o.colour})`,
                          op: o.assemblyOperator || '-',
                          qty: `${o.completedQuantity} / ${o.plannedQuantity}`,
                          cost: formatInr(o.unitProductionCost),
                          st: o.status,
                        },
                      })),
                      companyLegalName: company?.legalName || company?.name,
                    }),
                  );
                } else {
                  openPrintPreview(
                    buildTabularReportDocument({
                      id: 'vehicle-serials-register',
                      title: 'Vehicle & Chassis Serial Register',
                      subtitle: `${serials.length} Registered Units`,
                      filenamePrefix: 'NOVAN_VEHICLE_SERIALS',
                      orientation: 'landscape',
                      columns: [
                        { key: 'veh', label: 'Vehicle No.', align: 'left', widthPct: 13, mono: true },
                        { key: 'ch', label: 'Chassis No.', align: 'left', widthPct: 18, mono: true },
                        { key: 'mot', label: 'Motor / Ctrl', align: 'left', widthPct: 20, mono: true },
                        { key: 'bat', label: 'Battery No.', align: 'left', widthPct: 15, mono: true },
                        { key: 'mod', label: 'Model / Colour', align: 'left', widthPct: 16 },
                        { key: 'qc', label: 'QC', align: 'center', widthPct: 9 },
                        { key: 'life', label: 'Lifecycle', align: 'center', widthPct: 9 },
                      ],
                      rows: serials.map((s) => ({
                        cells: {
                          veh: s.vehicleNumber,
                          ch: s.chassisNumber,
                          mot: `${s.motorNumber || '-'} / ${s.controllerNumber || '-'}`,
                          bat: s.batteryNumber || '-',
                          mod: `${s.vehicleModel} · ${s.colour}`,
                          qc: s.qcStatus,
                          life: s.lifecycleStatus,
                        },
                      })),
                      companyLegalName: company?.legalName || company?.name,
                    }),
                  );
                }
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#5B1026] bg-[#FAF5F0] border border-[#D4AF75] rounded-lg hover:bg-[#F5EBD9]"
            >
              <Printer className="w-3.5 h-3.5" /> Print {tab === 'orders' ? 'Orders' : 'Serials'}
            </button>
          )}
          {canAdd && (
            <>
              <button
                type="button"
                onClick={() => {
                  setSerialForm({
                    productionOrderId: orders[0]?.id ?? '',
                    vehicleNumber: `NM-EV-${String(serials.length + 101)}`,
                    chassisNumber: `NVMCH${new Date().getFullYear()}${String(serials.length + 1).padStart(5, '0')}`,
                    motorNumber: `NVMMTR${String(serials.length + 1).padStart(5, '0')}`,
                    controllerNumber: `NVMCTL${String(serials.length + 1).padStart(5, '0')}`,
                    batteryNumber: `NVMBAT${String(serials.length + 1).padStart(5, '0')}`,
                    batteryDetails: '48V Battery Pack',
                    controllerDetails: '24-Tube Controller',
                    assemblyOperator: orders[0]?.assemblyOperator || '',
                  });
                  setSerialModal(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
              >
                <ShieldCheck className="w-4 h-4" /> Register Vehicle Serial
              </button>
              <button
                type="button"
                onClick={() => {
                  setOrderForm({
                    orderNumber: `NM/PRD/${String(orders.length + 1).padStart(4, '0')}`,
                    productionDate: new Date().toISOString().slice(0, 10),
                    branchId: branches[0]?.id ?? '',
                    warehouseId: warehouses[0]?.id ?? '',
                    bomId: boms[0]?.id ?? '',
                    colour: colours[0] || 'Deep Maroon',
                    plannedQuantity: '5',
                    assemblyOperator: '',
                    labourOverheadCost: '1500',
                    remarks: '',
                  });
                  setOrderModal(true);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-lg"
              >
                <Plus className="w-4 h-4" /> New Production Order
              </button>
            </>
          )}
        </div>
      </div>

      <div className="flex border-b border-slate-200 gap-4 text-sm no-print">
        <button
          type="button"
          onClick={() => setTab('orders')}
          className={`pb-2.5 font-medium border-b-2 transition-colors ${
            tab === 'orders' ? 'border-[#7A0C1B] text-[#7A0C1B]' : 'border-transparent text-slate-500'
          }`}
        >
          Production Orders ({orders.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('serials')}
          className={`pb-2.5 font-medium border-b-2 transition-colors ${
            tab === 'serials' ? 'border-[#7A0C1B] text-[#7A0C1B]' : 'border-transparent text-slate-500'
          }`}
        >
          Vehicle & Chassis Traceability ({serials.length})
        </button>
      </div>

      {tab === 'orders' ? (
        <DataTable
          data={orders}
          columns={orderColumns}
          keyExtractor={(r) => r.id}
          loading={loading}
          searchPlaceholder="Search order no, model, operator..."
          searchFilter={(r, q) =>
            r.orderNumber.toLowerCase().includes(q) ||
            r.vehicleModel.toLowerCase().includes(q) ||
            r.assemblyOperator.toLowerCase().includes(q)
          }
        />
      ) : (
        <DataTable
          data={serials}
          columns={serialColumns}
          keyExtractor={(r) => r.id}
          loading={loading}
          searchPlaceholder="Search chassis, motor, vehicle no..."
          searchFilter={(r, q) =>
            r.chassisNumber.toLowerCase().includes(q) ||
            r.vehicleNumber.toLowerCase().includes(q) ||
            r.motorNumber.toLowerCase().includes(q) ||
            r.batteryNumber.toLowerCase().includes(q)
          }
        />
      )}

      <Modal open={orderModal} onClose={() => setOrderModal(false)} title="Create E-Rickshaw Production Order">
        <form onSubmit={handleCreateOrder} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Order Number *</label>
            <input
              type="text"
              required
              value={orderForm.orderNumber}
              onChange={(e) => setOrderForm({ ...orderForm, orderNumber: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Date *</label>
            <input
              type="date"
              required
              value={orderForm.productionDate}
              onChange={(e) => setOrderForm({ ...orderForm, productionDate: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">BOM / EV Model *</label>
            <select
              required
              value={orderForm.bomId}
              onChange={(e) => setOrderForm({ ...orderForm, bomId: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            >
              <option value="">Select BOM</option>
              {boms.map((b) => (
                <option key={b.id} value={b.id}>{b.bomCode} · {b.vehicleModel} ({b.finishedProductName})</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Colour</label>
            <select
              value={orderForm.colour}
              onChange={(e) => setOrderForm({ ...orderForm, colour: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            >
              {colours.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Branch *</label>
            <select
              required
              value={orderForm.branchId}
              onChange={(e) => setOrderForm({ ...orderForm, branchId: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            >
              <option value="">Select Branch</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Assembly Warehouse *</label>
            <select
              required
              value={orderForm.warehouseId}
              onChange={(e) => setOrderForm({ ...orderForm, warehouseId: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            >
              <option value="">Select Warehouse</option>
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>{w.code} · {w.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Planned Quantity *</label>
            <input
              type="number"
              min={1}
              required
              value={orderForm.plannedQuantity}
              onChange={(e) => setOrderForm({ ...orderForm, plannedQuantity: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Labour & Overhead (INR)</label>
            <input
              type="number"
              min={0}
              value={orderForm.labourOverheadCost}
              onChange={(e) => setOrderForm({ ...orderForm, labourOverheadCost: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">Assembly Operator / Line Lead</label>
            <input
              type="text"
              value={orderForm.assemblyOperator}
              onChange={(e) => setOrderForm({ ...orderForm, assemblyOperator: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div className="sm:col-span-2 flex justify-end gap-2 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setOrderModal(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-sm font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-lg disabled:opacity-60"
            >
              {saving ? 'Creating...' : 'Create Production Order'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={serialModal} onClose={() => setSerialModal(false)} title="Register Assembled EV Serial Numbers">
        <form onSubmit={handleRegisterSerial} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">Production Order *</label>
            <select
              required
              value={serialForm.productionOrderId}
              onChange={(e) => setSerialForm({ ...serialForm, productionOrderId: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            >
              <option value="">Select Order</option>
              {orders.map((o) => (
                <option key={o.id} value={o.id}>{o.orderNumber} · {o.vehicleModel} ({o.colour})</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Unique Vehicle Number *</label>
            <input
              type="text"
              required
              value={serialForm.vehicleNumber}
              onChange={(e) => setSerialForm({ ...serialForm, vehicleNumber: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular uppercase"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Unique Chassis Number *</label>
            <input
              type="text"
              required
              value={serialForm.chassisNumber}
              onChange={(e) => setSerialForm({ ...serialForm, chassisNumber: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular uppercase"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Unique Motor Number *</label>
            <input
              type="text"
              required
              value={serialForm.motorNumber}
              onChange={(e) => setSerialForm({ ...serialForm, motorNumber: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular uppercase"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Controller Serial</label>
            <input
              type="text"
              value={serialForm.controllerNumber}
              onChange={(e) => setSerialForm({ ...serialForm, controllerNumber: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular uppercase"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Battery Serial / Pack No.</label>
            <input
              type="text"
              value={serialForm.batteryNumber}
              onChange={(e) => setSerialForm({ ...serialForm, batteryNumber: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular uppercase"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Battery Specification</label>
            <input
              type="text"
              value={serialForm.batteryDetails}
              onChange={(e) => setSerialForm({ ...serialForm, batteryDetails: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div className="sm:col-span-2 flex justify-end gap-2 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setSerialModal(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-sm font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-lg disabled:opacity-60"
            >
              {saving ? 'Registering...' : 'Register Vehicle Serial'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
