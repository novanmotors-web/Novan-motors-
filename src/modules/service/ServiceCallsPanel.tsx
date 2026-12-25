import React, { useCallback, useEffect, useState } from 'react';
import { PhoneCall, Plus, Wrench } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { extractFriendlyError } from '../../lib/firebase.ts';
import { hasPermission } from '../../lib/permissions.ts';
import { listCustomers } from '../../services/partyService.ts';
import {
  convertCallToServiceJob,
  listServiceCalls,
  saveServiceCall,
} from '../../services/integrationService.ts';
import type {
  Branch,
  Customer,
  CustomerServiceCall,
  ServiceCallStatus,
  VehicleSerial,
  Warehouse,
} from '../../types/erp.ts';
import { Modal } from '../../components/common/Modal.tsx';
import { StatusBadge } from '../../components/common/StatusBadge.tsx';

interface ServiceCallsPanelProps {
  branches: Branch[];
  warehouses: Warehouse[];
  serials: VehicleSerial[];
  onJobCardCreated: () => Promise<void>;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

const CATEGORIES: CustomerServiceCall['issueCategory'][] = [
  'Battery',
  'Motor',
  'Controller',
  'Charger',
  'Body / Frame',
  'Electrical',
  'Tyre / Brake',
  'General Service',
  'Warranty Enquiry',
];

export const ServiceCallsPanel: React.FC<ServiceCallsPanelProps> = ({
  branches,
  warehouses,
  serials,
  onJobCardCreated,
  onNotify,
}) => {
  const { actor, profile } = useAuth();
  const [calls, setCalls] = useState<CustomerServiceCall[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CustomerServiceCall | null>(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    branchId: '',
    customerId: '',
    customerName: '',
    customerPhone: '',
    vehicleSerialId: '',
    chassisNumber: '',
    vehicleModel: '',
    issueCategory: 'General Service' as CustomerServiceCall['issueCategory'],
    issueSummary: '',
    priority: 'Medium' as CustomerServiceCall['priority'],
    callStatus: 'Open' as ServiceCallStatus,
    followUpDate: new Date().toISOString().slice(0, 10),
    assignedTo: '',
    resolutionNotes: '',
  });

  const canAdd = hasPermission(profile, 'service', 'add') || Boolean(profile?.isAdmin);
  const canEdit = hasPermission(profile, 'service', 'edit') || Boolean(profile?.isAdmin);

  const load = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    try {
      const [cRows, custRows] = await Promise.all([
        listServiceCalls(actor),
        listCustomers(actor).catch(() => [] as Customer[]),
      ]);
      setCalls(cRows);
      setCustomers(custRows);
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
    setEditing(null);
    setForm({
      branchId: branches[0]?.id ?? '',
      customerId: '',
      customerName: '',
      customerPhone: '',
      vehicleSerialId: '',
      chassisNumber: '',
      vehicleModel: '',
      issueCategory: 'General Service',
      issueSummary: '',
      priority: 'Medium',
      callStatus: 'Open',
      followUpDate: new Date().toISOString().slice(0, 10),
      assignedTo: '',
      resolutionNotes: '',
    });
    setModalOpen(true);
  };

  const openEdit = (call: CustomerServiceCall) => {
    setEditing(call);
    setForm({
      branchId: call.branchId,
      customerId: call.customerId,
      customerName: call.customerName,
      customerPhone: call.customerPhone,
      vehicleSerialId: call.vehicleSerialId,
      chassisNumber: call.chassisNumber,
      vehicleModel: call.vehicleModel,
      issueCategory: call.issueCategory,
      issueSummary: call.issueSummary,
      priority: call.priority,
      callStatus: call.callStatus,
      followUpDate: call.followUpDate,
      assignedTo: call.assignedTo,
      resolutionNotes: call.resolutionNotes,
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actor) return;
    if (!form.customerName.trim() || !form.issueSummary.trim()) {
      return onNotify('error', 'Customer Name and Issue Summary are required.');
    }
    setSaving(true);
    try {
      const id = editing?.id ?? `sc-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
      const callNumber =
        editing?.callNumber ?? `CALL-${new Date().getFullYear()}-${String(Date.now()).slice(-5)}`;
      await saveServiceCall(
        actor,
        {
          id,
          callNumber,
          callDate: editing?.callDate ?? new Date().toISOString().slice(0, 10),
          ...form,
          linkedJobCardId: editing?.linkedJobCardId,
          linkedJobCardNumber: editing?.linkedJobCardNumber,
          status: 'active',
        },
        !editing,
      );
      onNotify('success', `Service call ${callNumber} ${editing ? 'updated' : 'logged'}.`);
      setModalOpen(false);
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleCreateJob = async (call: CustomerServiceCall) => {
    if (!actor) return;
    const whId = warehouses[0]?.id;
    if (!whId) return onNotify('error', 'No warehouse configured to create a Job Card.');
    setSaving(true);
    try {
      const res = await convertCallToServiceJob(actor, call, whId);
      onNotify('success', `Job Card ${res.jobCardNumber} created from Service Call ${call.callNumber}.`);
      await load();
      await onJobCardCreated();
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
            <PhoneCall className="w-4 h-4 text-[#5B1026]" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Existing Customer Service Call Management ({calls.length})
              </h2>
              <p className="text-xs text-slate-500">
                Linked to Customer Ledger, Vehicle Chassis Serials, and Job Cards.
              </p>
            </div>
          </div>
          {canAdd && (
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#5B1026] hover:bg-[#460B1D] rounded-lg"
            >
              <Plus className="w-3.5 h-3.5" /> Log Service Call
            </button>
          )}
        </div>

        {loading ? (
          <div className="p-6 text-xs text-slate-500 text-center">Loading service calls...</div>
        ) : calls.length === 0 ? (
          <div className="p-8 text-xs text-slate-500 text-center">
            No customer service calls logged yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-2.5 text-left">Call No. & Date</th>
                  <th className="px-4 py-2.5 text-left">Customer & Vehicle</th>
                  <th className="px-4 py-2.5 text-left">Issue</th>
                  <th className="px-4 py-2.5 text-left">Priority / Status</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {calls.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-mono-tabular font-semibold">
                      {c.callNumber}
                      <div className="text-[10px] text-slate-500 font-normal">{c.callDate}</div>
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-slate-900">{c.customerName}</div>
                      <div className="text-[10px] text-slate-500 font-mono-tabular">
                        {c.customerPhone} · {c.chassisNumber || 'No chassis'}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 max-w-[260px]">
                      <div className="font-semibold text-[#5B1026]">{c.issueCategory}</div>
                      <div className="text-[11px] text-slate-600 truncate">{c.issueSummary}</div>
                      {c.linkedJobCardNumber && (
                        <div className="text-[10px] font-mono-tabular text-emerald-700 font-semibold mt-0.5">
                          Linked Job: {c.linkedJobCardNumber}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex flex-col gap-1 items-start">
                        <StatusBadge
                          status={
                            c.callStatus === 'Resolved' || c.callStatus === 'Closed' || c.callStatus === 'Job Card Created'
                              ? 'accepted'
                              : c.priority === 'Urgent'
                                ? 'failed'
                                : 'pending'
                          }
                          label={`${c.callStatus} · ${c.priority}`}
                        />
                        {c.followUpDate && (
                          <span className="text-[10px] text-slate-500 font-mono-tabular">
                            Follow-up: {c.followUpDate}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-right space-x-1.5 whitespace-nowrap">
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => openEdit(c)}
                          className="px-2 py-1 text-[11px] font-medium border border-slate-300 rounded hover:bg-slate-100"
                        >
                          Update
                        </button>
                      )}
                      {canAdd && !c.linkedJobCardId && c.callStatus !== 'Closed' && (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void handleCreateJob(c)}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold bg-[#FAF5F0] text-[#5B1026] border border-[#D4AF75] rounded hover:bg-[#F5EBD6]"
                        >
                          <Wrench className="w-3 h-3" /> Create Job Card
                        </button>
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
        title={editing ? `Update Service Call · ${editing.callNumber}` : 'Log Customer Service Call'}
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={(e) => void handleSave(e)} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Existing Customer</label>
              <select
                value={form.customerId}
                onChange={(e) => {
                  const cust = customers.find((x) => x.id === e.target.value);
                  setForm((f) => ({
                    ...f,
                    customerId: e.target.value,
                    customerName: cust?.name ?? f.customerName,
                    customerPhone: cust?.phone ?? f.customerPhone,
                  }));
                }}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="">-- Select or enter manually --</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.phone})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Vehicle / Chassis</label>
              <select
                value={form.vehicleSerialId}
                onChange={(e) => {
                  const s = serials.find((x) => x.id === e.target.value);
                  setForm((f) => ({
                    ...f,
                    vehicleSerialId: e.target.value,
                    chassisNumber: s?.chassisNumber ?? f.chassisNumber,
                    vehicleModel: s?.vehicleModel ?? f.vehicleModel,
                    customerName: f.customerName || s?.customerName || '',
                  }));
                }}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="">-- Link vehicle serial --</option>
                {serials.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.chassisNumber} · {s.vehicleModel}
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
              <label className="block text-xs font-medium text-slate-700 mb-1">Customer Phone</label>
              <input
                type="tel"
                value={form.customerPhone}
                onChange={(e) => setForm((f) => ({ ...f, customerPhone: e.target.value }))}
                className="w-full px-3 py-2 text-xs font-mono-tabular border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Issue Category</label>
              <select
                value={form.issueCategory}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    issueCategory: e.target.value as CustomerServiceCall['issueCategory'],
                  }))
                }
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Priority</label>
              <select
                value={form.priority}
                onChange={(e) =>
                  setForm((f) => ({ ...f, priority: e.target.value as CustomerServiceCall['priority'] }))
                }
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="Low">Low</option>
                <option value="Medium">Medium</option>
                <option value="High">High</option>
                <option value="Urgent">Urgent</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Call Status</label>
              <select
                value={form.callStatus}
                onChange={(e) =>
                  setForm((f) => ({ ...f, callStatus: e.target.value as ServiceCallStatus }))
                }
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="Open">Open</option>
                <option value="Assigned">Assigned</option>
                <option value="Job Card Created">Job Card Created</option>
                <option value="Resolved">Resolved</option>
                <option value="Closed">Closed</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Follow-Up Date</label>
              <input
                type="date"
                value={form.followUpDate}
                onChange={(e) => setForm((f) => ({ ...f, followUpDate: e.target.value }))}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Issue Summary *</label>
              <textarea
                rows={2}
                required
                value={form.issueSummary}
                onChange={(e) => setForm((f) => ({ ...f, issueSummary: e.target.value }))}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Assigned Staff</label>
              <input
                type="text"
                value={form.assignedTo}
                onChange={(e) => setForm((f) => ({ ...f, assignedTo: e.target.value }))}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Resolution Notes</label>
              <input
                type="text"
                value={form.resolutionNotes}
                onChange={(e) => setForm((f) => ({ ...f, resolutionNotes: e.target.value }))}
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
              {saving ? 'Saving...' : 'Save Service Call'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
