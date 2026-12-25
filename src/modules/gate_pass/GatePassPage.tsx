import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Download, Plus, Printer, RotateCcw, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { usePrintPreview } from '../../context/PrintPreviewContext.tsx';
import {
  buildGatePassChallanDocument,
  lookupWarehouseName,
} from '../../utils/printAdapters.ts';
import { extractFriendlyError } from '../../lib/firebase.ts';
import { hasPermission } from '../../lib/permissions.ts';
import { exportToCsv } from '../../lib/exportUtils.ts';
import { listWarehouses } from '../../services/erpService.ts';
import { listGatePasses, saveGatePass } from '../../services/dispatchServiceWarrantyService.ts';
import type { GatePass, GatePassType, Warehouse } from '../../types/erp.ts';
import { DataTable, type TableColumn } from '../../components/common/DataTable.tsx';
import { Modal } from '../../components/common/Modal.tsx';
import { StatusBadge } from '../../components/common/StatusBadge.tsx';

interface GatePassPageProps {
  onNotify: (type: 'success' | 'error', text: string) => void;
}

const GATE_PASS_TYPES: GatePassType[] = [
  'Sales Dispatch',
  'Material Inward',
  'Material Outward',
  'Returnable',
  'Non-Returnable',
  'Vehicle Movement',
  'Service Movement',
  'Internal Transfer',
];

export const GatePassPage: React.FC<GatePassPageProps> = ({ onNotify }) => {
  const { actor, profile } = useAuth();
  const { openPrintPreview } = usePrintPreview();
  const [passes, setPasses] = useState<GatePass[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    gatePassNumber: '',
    gatePassDate: new Date().toISOString().slice(0, 10),
    gatePassType: 'Sales Dispatch' as GatePassType,
    warehouseId: '',
    partyName: '',
    address: '',
    vehicleNumber: '',
    driverName: '',
    materialDetails: '',
    quantity: '1',
    chassisNumber: '',
    referenceInvoice: '',
    referenceDispatch: '',
    purpose: '',
    expectedReturnDate: '',
    remarks: '',
  });

  const canAdd = hasPermission(profile, 'gate_pass', 'add');
  const canVerify =
    hasPermission(profile, 'gate_pass', 'approve') || hasPermission(profile, 'gate_pass', 'edit');
  const canPrint = hasPermission(profile, 'gate_pass', 'print');
  const canExport = hasPermission(profile, 'gate_pass', 'export');

  const load = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    try {
      const [gp, wh] = await Promise.all([listGatePasses(actor), listWarehouses(actor)]);
      setPasses(gp);
      setWarehouses(wh);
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
    setForm({
      gatePassNumber: `GP-${new Date().getFullYear()}-${String(passes.length + 1).padStart(4, '0')}`,
      gatePassDate: new Date().toISOString().slice(0, 10),
      gatePassType: 'Sales Dispatch',
      warehouseId: warehouses[0]?.id ?? '',
      partyName: '',
      address: '',
      vehicleNumber: '',
      driverName: '',
      materialDetails: '',
      quantity: '1',
      chassisNumber: '',
      referenceInvoice: '',
      referenceDispatch: '',
      purpose: '',
      expectedReturnDate: '',
      remarks: '',
    });
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actor) return;
    if (!form.partyName.trim() || !form.materialDetails.trim()) {
      return onNotify('error', 'Party name and material/vehicle details are required.');
    }
    setSaving(true);
    try {
      await saveGatePass(actor, {
        warehouseId: form.warehouseId,
        gatePassNumber: form.gatePassNumber.trim().toUpperCase(),
        gatePassDate: form.gatePassDate,
        gatePassType: form.gatePassType,
        partyName: form.partyName.trim(),
        address: form.address.trim(),
        vehicleNumber: form.vehicleNumber.trim().toUpperCase(),
        driverName: form.driverName.trim(),
        materialDetails: form.materialDetails.trim(),
        quantity: Math.max(1, Number(form.quantity) || 1),
        chassisNumber: form.chassisNumber.trim().toUpperCase(),
        referenceInvoice: form.referenceInvoice.trim().toUpperCase(),
        referenceDispatch: form.referenceDispatch.trim().toUpperCase(),
        purpose: form.purpose.trim(),
        authorizedBy: actor.displayName,
        securityVerified: false,
        securityVerifiedBy: '',
        expectedReturnDate: form.expectedReturnDate,
        actualReturnDate: '',
        remarks: form.remarks.trim(),
        status: 'Issued',
      });
      onNotify('success', `Gate Pass ${form.gatePassNumber} issued.`);
      setModalOpen(false);
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const updatePassStatus = async (gp: GatePass, nextStatus: GatePass['status']) => {
    if (!actor) return;
    try {
      await saveGatePass(
        actor,
        {
          warehouseId: gp.warehouseId,
          gatePassNumber: gp.gatePassNumber,
          gatePassDate: gp.gatePassDate,
          gatePassType: gp.gatePassType,
          partyName: gp.partyName,
          address: gp.address,
          vehicleNumber: gp.vehicleNumber,
          driverName: gp.driverName,
          materialDetails: gp.materialDetails,
          quantity: gp.quantity,
          chassisNumber: gp.chassisNumber,
          referenceInvoice: gp.referenceInvoice,
          referenceDispatch: gp.referenceDispatch,
          purpose: gp.purpose,
          authorizedBy: gp.authorizedBy,
          securityVerified: nextStatus === 'Verified' || gp.securityVerified,
          securityVerifiedBy:
            nextStatus === 'Verified' ? actor.displayName : gp.securityVerifiedBy,
          expectedReturnDate: gp.expectedReturnDate,
          actualReturnDate:
            nextStatus === 'Returned' ? new Date().toISOString().slice(0, 10) : gp.actualReturnDate,
          remarks: gp.remarks,
          status: nextStatus,
        },
        gp.id,
      );
      onNotify('success', `Gate Pass ${gp.gatePassNumber} marked ${nextStatus}.`);
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    }
  };

  const columns: TableColumn<GatePass>[] = [
    {
      key: 'gp',
      header: 'Gate Pass No.',
      render: (r) => (
        <div>
          <div className="font-mono-tabular font-semibold text-slate-900">{r.gatePassNumber}</div>
          <div className="text-xs text-slate-500">
            {r.gatePassDate} · {r.gatePassType}
          </div>
        </div>
      ),
    },
    {
      key: 'party',
      header: 'Party & Vehicle',
      render: (r) => (
        <div>
          <div className="font-medium text-slate-900">{r.partyName}</div>
          <div className="text-xs text-slate-500 font-mono-tabular">
            {r.vehicleNumber || 'Hand Carry'} · {r.driverName || '—'}
          </div>
        </div>
      ),
    },
    {
      key: 'mat',
      header: 'Material / EV Details',
      render: (r) => (
        <div>
          <div className="text-slate-900 truncate max-w-[220px]">{r.materialDetails}</div>
          <div className="text-xs text-slate-500 font-mono-tabular">
            Qty: {r.quantity} {r.chassisNumber ? `· Chassis: ${r.chassisNumber}` : ''}
          </div>
        </div>
      ),
    },
    {
      key: 'st',
      header: 'Status',
      render: (r) => (
        <StatusBadge
          status={
            r.status === 'Verified' || r.status === 'Returned' || r.status === 'Closed'
              ? 'accepted'
              : 'pending'
          }
          label={r.status}
        />
      ),
    },
    {
      key: 'act',
      header: 'Actions',
      align: 'right',
      render: (r) => (
        <div className="flex items-center justify-end gap-1.5">
          {canVerify && r.status === 'Issued' && (
            <button
              type="button"
              onClick={() => void updatePassStatus(r, 'Verified')}
              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-emerald-700 border border-emerald-300 rounded-md hover:bg-emerald-50"
            >
              <CheckCircle2 className="w-3.5 h-3.5" /> Security Verify
            </button>
          )}
          {canVerify && r.gatePassType === 'Returnable' && r.status === 'Verified' && (
            <button
              type="button"
              onClick={() => void updatePassStatus(r, 'Returned')}
              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-sky-700 border border-sky-300 rounded-md hover:bg-sky-50"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Mark Returned
            </button>
          )}
          {canPrint && (
            <button
              type="button"
              onClick={() =>
                openPrintPreview(
                  buildGatePassChallanDocument(r, {
                    warehouseName: lookupWarehouseName(warehouses, r.warehouseId),
                  }),
                )
              }
              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-[#5B1026] border border-[#D4AF75]/70 bg-white rounded-md hover:bg-[#FAF5F0]"
            >
              <Printer className="w-3.5 h-3.5" /> Print Preview
            </button>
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
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Security Gate Pass & Material Control</h1>
            <p className="text-xs text-slate-500">
              {passes.length} gate passes · 8 movement types, QR verification & returnable tracking
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          {canExport && (
            <button
              type="button"
              onClick={() =>
                exportToCsv(
                  'novan-gate-passes',
                  [
                    { key: 'gatePassNumber', label: 'Gate Pass No' },
                    { key: 'gatePassDate', label: 'Date' },
                    { key: 'gatePassType', label: 'Type' },
                    { key: 'partyName', label: 'Party' },
                    { key: 'vehicleNumber', label: 'Vehicle No' },
                    { key: 'materialDetails', label: 'Material' },
                    { key: 'quantity', label: 'Qty' },
                    { key: 'status', label: 'Status' },
                  ],
                  passes as unknown as Record<string, unknown>[],
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              <Download className="w-3.5 h-3.5" /> Export CSV
            </button>
          )}
          {canAdd && (
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-lg"
            >
              <Plus className="w-4 h-4" /> Issue Gate Pass
            </button>
          )}
        </div>
      </div>

      <DataTable
        data={passes}
        columns={columns}
        keyExtractor={(r) => r.id}
        loading={loading}
        searchPlaceholder="Search gate pass no, type, party, chassis..."
        searchFilter={(r, q) =>
          r.gatePassNumber.toLowerCase().includes(q) ||
          r.gatePassType.toLowerCase().includes(q) ||
          r.partyName.toLowerCase().includes(q) ||
          r.chassisNumber.toLowerCase().includes(q)
        }
      />

      {/* Issue Gate Pass Modal */}
      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Issue Security Gate Pass" maxWidthClass="max-w-3xl">
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Gate Pass No. *</label>
              <input
                type="text"
                required
                value={form.gatePassNumber}
                onChange={(e) => setForm({ ...form, gatePassNumber: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Gate Pass Type *</label>
              <select
                value={form.gatePassType}
                onChange={(e) => setForm({ ...form, gatePassType: e.target.value as GatePassType })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                {GATE_PASS_TYPES.map((gt) => (
                  <option key={gt} value={gt}>{gt}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Date</label>
              <input
                type="date"
                value={form.gatePassDate}
                onChange={(e) => setForm({ ...form, gatePassDate: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Warehouse Gate</label>
              <select
                value={form.warehouseId}
                onChange={(e) => setForm({ ...form, warehouseId: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="">Main Factory Gate</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>{w.code} · {w.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Party / Bearer Name *</label>
              <input
                type="text"
                required
                value={form.partyName}
                onChange={(e) => setForm({ ...form, partyName: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Carrier / Vehicle No.</label>
              <input
                type="text"
                value={form.vehicleNumber}
                onChange={(e) => setForm({ ...form, vehicleNumber: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular uppercase"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Material / EV Description *</label>
              <input
                type="text"
                required
                value={form.materialDetails}
                onChange={(e) => setForm({ ...form, materialDetails: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Quantity</label>
              <input
                type="number"
                min={1}
                value={form.quantity}
                onChange={(e) => setForm({ ...form, quantity: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Chassis Number (If EV)</label>
              <input
                type="text"
                value={form.chassisNumber}
                onChange={(e) => setForm({ ...form, chassisNumber: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular uppercase"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Ref Invoice / Dispatch</label>
              <input
                type="text"
                value={form.referenceInvoice}
                onChange={(e) => setForm({ ...form, referenceInvoice: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular uppercase"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Expected Return Date</label>
              <input
                type="date"
                value={form.expectedReturnDate}
                onChange={(e) => setForm({ ...form, expectedReturnDate: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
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
              {saving ? 'Issuing...' : 'Issue Gate Pass'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
