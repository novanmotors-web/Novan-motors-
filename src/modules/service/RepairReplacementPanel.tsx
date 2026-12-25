import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Plus, ShieldCheck, XCircle } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { extractFriendlyError } from '../../lib/firebase.ts';
import { hasPermission } from '../../lib/permissions.ts';
import { formatInr } from '../../lib/validators.ts';
import { listWarrantyRecords } from '../../services/dispatchServiceWarrantyService.ts';
import {
  listRepairReplacementRequests,
  processRepairReplacementApproval,
  saveRepairReplacementRequest,
} from '../../services/integrationService.ts';
import type {
  Branch,
  Product,
  RepairReplacementRequest,
  RepairReplacementType,
  ServiceJob,
  Warehouse,
  WarrantyRecord,
} from '../../types/erp.ts';
import { Modal } from '../../components/common/Modal.tsx';
import { StatusBadge } from '../../components/common/StatusBadge.tsx';

interface RepairReplacementPanelProps {
  branches: Branch[];
  warehouses: Warehouse[];
  products: Product[];
  jobs: ServiceJob[];
  onNotify: (type: 'success' | 'error', text: string) => void;
}

export const RepairReplacementPanel: React.FC<RepairReplacementPanelProps> = ({
  branches,
  warehouses,
  products,
  jobs,
  onNotify,
}) => {
  const { actor, profile, company } = useAuth();
  const [requests, setRequests] = useState<RepairReplacementRequest[]>([]);
  const [warranties, setWarranties] = useState<WarrantyRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    branchId: '',
    warehouseId: '',
    requestType: 'Warranty Replacement' as RepairReplacementType,
    serviceJobId: '',
    warrantyRecordId: '',
    customerName: '',
    chassisNumber: '',
    partProductId: '',
    quantity: '1',
    estimatedCost: '0',
    oldSerialNumber: '',
    newSerialNumber: '',
    reason: '',
  });

  const canAdd =
    hasPermission(profile, 'service', 'add') ||
    hasPermission(profile, 'warranty', 'add') ||
    Boolean(profile?.isAdmin);
  const canApprove =
    Boolean(profile?.isAdmin) ||
    hasPermission(profile, 'service', 'approve') ||
    hasPermission(profile, 'warranty', 'approve') ||
    hasPermission(profile, 'inventory', 'approve');

  const spareParts = products.filter((p) => p.productType !== 'Finished Vehicle');

  const load = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    try {
      const [reqs, warrs] = await Promise.all([
        listRepairReplacementRequests(actor),
        listWarrantyRecords(actor).catch(() => [] as WarrantyRecord[]),
      ]);
      setRequests(reqs);
      setWarranties(warrs);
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
      branchId: branches[0]?.id ?? '',
      warehouseId: warehouses[0]?.id ?? '',
      requestType: 'Warranty Replacement',
      serviceJobId: '',
      warrantyRecordId: '',
      customerName: '',
      chassisNumber: '',
      partProductId: spareParts[0]?.id ?? '',
      quantity: '1',
      estimatedCost: String(spareParts[0]?.purchasePrice ?? 0),
      oldSerialNumber: '',
      newSerialNumber: '',
      reason: '',
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actor) return;
    if (!form.customerName.trim() || !form.reason.trim()) {
      return onNotify('error', 'Customer Name and Reason are required.');
    }
    const part = spareParts.find((p) => p.id === form.partProductId);
    const job = jobs.find((j) => j.id === form.serviceJobId);
    setSaving(true);
    try {
      const id = `rr-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
      const requestNumber = `RPR-${new Date().getFullYear()}-${String(Date.now()).slice(-5)}`;
      await saveRepairReplacementRequest(
        actor,
        {
          id,
          requestNumber,
          requestDate: new Date().toISOString().slice(0, 10),
          branchId: form.branchId,
          warehouseId: form.warehouseId,
          requestType: form.requestType,
          serviceJobId: form.serviceJobId,
          jobCardNumber: job?.jobCardNumber ?? '',
          warrantyRecordId: form.warrantyRecordId || undefined,
          customerName: form.customerName.trim(),
          chassisNumber: form.chassisNumber.trim().toUpperCase(),
          partProductId: part?.id ?? '',
          partProductCode: part?.productCode ?? '',
          partProductName: part?.name ?? '',
          quantity: Math.max(1, Number(form.quantity) || 1),
          estimatedCost: Math.max(0, Number(form.estimatedCost) || 0),
          oldSerialNumber: form.oldSerialNumber.trim(),
          newSerialNumber: form.newSerialNumber.trim(),
          reason: form.reason.trim(),
          status: 'Pending',
        },
        true,
      );
      onNotify('success', `Repair / Replacement request ${requestNumber} submitted for approval.`);
      setModalOpen(false);
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDecision = async (req: RepairReplacementRequest, decision: 'APPROVED' | 'REJECTED') => {
    if (!actor) return;
    setSaving(true);
    try {
      await processRepairReplacementApproval(
        actor,
        req,
        decision,
        decision === 'APPROVED' ? 'Approved — part issued from central store' : 'Rejected by reviewer',
        Boolean(company?.allowNegativeStock),
      );
      onNotify(
        'success',
        decision === 'APPROVED'
          ? `${req.requestNumber} approved! Spare part stock deducted & warranty history updated.`
          : `${req.requestNumber} rejected.`,
      );
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#5B1026]" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Repairing & Replacement Approvals ({requests.length})
              </h2>
              <p className="text-xs text-slate-500">
                Approving automatically deducts spare parts inventory & updates linked Warranty History.
              </p>
            </div>
          </div>
          {canAdd && (
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#5B1026] hover:bg-[#460B1D] rounded-lg"
            >
              <Plus className="w-3.5 h-3.5" /> New Request
            </button>
          )}
        </div>

        {loading ? (
          <div className="p-6 text-xs text-slate-500 text-center">Loading requests...</div>
        ) : requests.length === 0 ? (
          <div className="p-8 text-xs text-slate-500 text-center">
            No repair or warranty replacement requests yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-2.5 text-left">Request No.</th>
                  <th className="px-4 py-2.5 text-left">Type & Customer</th>
                  <th className="px-4 py-2.5 text-left">Spare Part & Serials</th>
                  <th className="px-4 py-2.5 text-right">Est. Cost</th>
                  <th className="px-4 py-2.5 text-left">Status</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {requests.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-mono-tabular font-semibold">
                      {r.requestNumber}
                      <div className="text-[10px] text-slate-500 font-normal">{r.requestDate}</div>
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="font-semibold text-[#5B1026]">{r.requestType}</div>
                      <div className="text-slate-800">{r.customerName}</div>
                      <div className="text-[10px] text-slate-500 font-mono-tabular">
                        CH: {r.chassisNumber || '—'} {r.jobCardNumber ? `· ${r.jobCardNumber}` : ''}
                      </div>
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-slate-900">
                        {r.partProductName} × {r.quantity}
                      </div>
                      <div className="text-[10px] text-slate-500 font-mono-tabular">
                        Old: {r.oldSerialNumber || '—'} → New: {r.newSerialNumber || '—'}
                      </div>
                      <div className="text-[10px] text-slate-500 truncate max-w-[200px]">{r.reason}</div>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-tabular font-semibold">
                      {formatInr(r.estimatedCost)}
                    </td>
                    <td className="px-4 py-2.5">
                      <StatusBadge
                        status={
                          r.status === 'Issued' || r.status === 'Approved'
                            ? 'accepted'
                            : r.status === 'Rejected'
                              ? 'failed'
                              : 'pending'
                        }
                        label={r.status}
                      />
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      {canApprove && r.status === 'Pending' && (
                        <div className="inline-flex gap-1.5">
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void handleDecision(r, 'APPROVED')}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold bg-emerald-700 text-white rounded hover:bg-emerald-800"
                          >
                            <CheckCircle2 className="w-3 h-3" /> Approve & Issue
                          </button>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void handleDecision(r, 'REJECTED')}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold bg-red-600 text-white rounded hover:bg-red-700"
                          >
                            <XCircle className="w-3 h-3" /> Reject
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="New Repair / Warranty Replacement Request"
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={(e) => void handleSave(e)} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Request Type</label>
              <select
                value={form.requestType}
                onChange={(e) =>
                  setForm((f) => ({ ...f, requestType: e.target.value as RepairReplacementType }))
                }
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="Warranty Replacement">Warranty Replacement</option>
                <option value="Repair">Repair</option>
                <option value="Goodwill Replacement">Goodwill Replacement</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Store Warehouse *</label>
              <select
                required
                value={form.warehouseId}
                onChange={(e) => setForm((f) => ({ ...f, warehouseId: e.target.value }))}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>{w.code} · {w.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Link Job Card</label>
              <select
                value={form.serviceJobId}
                onChange={(e) => {
                  const job = jobs.find((j) => j.id === e.target.value);
                  setForm((f) => ({
                    ...f,
                    serviceJobId: e.target.value,
                    customerName: job?.customerName ?? f.customerName,
                    chassisNumber: job?.chassisNumber ?? f.chassisNumber,
                  }));
                }}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="">-- Optional Job Card --</option>
                {jobs.map((j) => (
                  <option key={j.id} value={j.id}>{j.jobCardNumber} — {j.customerName}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Link Warranty Record</label>
              <select
                value={form.warrantyRecordId}
                onChange={(e) => {
                  const w = warranties.find((x) => x.id === e.target.value);
                  setForm((f) => ({
                    ...f,
                    warrantyRecordId: e.target.value,
                    customerName: f.customerName || w?.customerName || '',
                    chassisNumber: f.chassisNumber || w?.chassisNumber || '',
                  }));
                }}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="">-- Optional Warranty --</option>
                {warranties.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.registrationNumber} · {w.componentType} ({w.status})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Customer Name *</label>
              <input
                type="text"
                required
                value={form.customerName}
                onChange={(e) => setForm((f) => ({ ...f, customerName: e.target.value }))}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Chassis Number</label>
              <input
                type="text"
                value={form.chassisNumber}
                onChange={(e) => setForm((f) => ({ ...f, chassisNumber: e.target.value }))}
                className="w-full px-3 py-2 text-xs font-mono-tabular uppercase border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Spare Part *</label>
              <select
                required
                value={form.partProductId}
                onChange={(e) => {
                  const p = spareParts.find((x) => x.id === e.target.value);
                  setForm((f) => ({
                    ...f,
                    partProductId: e.target.value,
                    estimatedCost: String((p?.purchasePrice ?? 0) * Math.max(1, Number(f.quantity) || 1)),
                  }));
                }}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {spareParts.map((p) => (
                  <option key={p.id} value={p.id}>{p.productCode} · {p.name}</option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Qty</label>
                <input
                  type="number"
                  min={1}
                  value={form.quantity}
                  onChange={(e) => setForm((f) => ({ ...f, quantity: e.target.value }))}
                  className="w-full px-3 py-2 text-xs font-mono-tabular border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Est. Cost (₹)</label>
                <input
                  type="number"
                  min={0}
                  value={form.estimatedCost}
                  onChange={(e) => setForm((f) => ({ ...f, estimatedCost: e.target.value }))}
                  className="w-full px-3 py-2 text-xs font-mono-tabular border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Faulty / Old Serial No.</label>
              <input
                type="text"
                value={form.oldSerialNumber}
                onChange={(e) => setForm((f) => ({ ...f, oldSerialNumber: e.target.value }))}
                className="w-full px-3 py-2 text-xs font-mono-tabular border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Replacement Serial No.</label>
              <input
                type="text"
                value={form.newSerialNumber}
                onChange={(e) => setForm((f) => ({ ...f, newSerialNumber: e.target.value }))}
                className="w-full px-3 py-2 text-xs font-mono-tabular border border-slate-300 rounded-lg"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Reason / Defect Diagnosis *</label>
              <textarea
                rows={2}
                required
                value={form.reason}
                onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 text-xs font-medium border border-slate-300 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#5B1026] hover:bg-[#460B1D] rounded-lg"
            >
              {saving ? 'Submitting...' : 'Submit for Approval'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
