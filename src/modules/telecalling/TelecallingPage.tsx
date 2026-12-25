import React, { useCallback, useEffect, useState } from 'react';
import { ArrowRightCircle, Download, PhoneCall, Plus, Printer } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { usePrintPreview } from '../../context/PrintPreviewContext.tsx';
import { buildTabularReportDocument } from '../../utils/printAdapters.ts';
import { extractFriendlyError } from '../../lib/firebase.ts';
import { hasModuleOrFallback } from '../../lib/permissions.ts';
import { exportToCsv } from '../../lib/exportUtils.ts';
import { listBranches, listWarehouses } from '../../services/erpService.ts';
import { listCustomers } from '../../services/partyService.ts';
import { listVehicleModels } from '../../services/vehicleConfigService.ts';
import {
  convertLeadToSalesEnquiry,
  listTelecallingLeads,
  saveTelecallingLead,
} from '../../services/integrationService.ts';
import type {
  Branch,
  Customer,
  TelecallingLead,
  TelecallingLeadStatus,
  VehicleModel,
  Warehouse,
} from '../../types/erp.ts';
import { DataTable, type TableColumn } from '../../components/common/DataTable.tsx';
import { Modal } from '../../components/common/Modal.tsx';
import { StatusBadge } from '../../components/common/StatusBadge.tsx';

interface TelecallingPageProps {
  onNotify: (type: 'success' | 'error', text: string) => void;
}

const LEAD_STATUSES: TelecallingLeadStatus[] = [
  'New',
  'Called',
  'Interested',
  'Follow-Up',
  'Converted',
  'Not Interested',
];

export const TelecallingPage: React.FC<TelecallingPageProps> = ({ onNotify }) => {
  const { actor, profile, company } = useAuth();
  const { openPrintPreview } = usePrintPreview();
  const [leads, setLeads] = useState<TelecallingLead[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [models, setModels] = useState<VehicleModel[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<TelecallingLead | null>(null);
  const [saving, setSaving] = useState(false);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');

  const [form, setForm] = useState({
    branchId: '',
    customerName: '',
    phone: '',
    alternatePhone: '',
    email: '',
    city: '',
    state: 'West Bengal',
    source: 'Outbound Call' as TelecallingLead['source'],
    interestedModelId: '',
    interestedModelName: '',
    callStatus: 'New' as TelecallingLeadStatus,
    priority: 'Medium' as TelecallingLead['priority'],
    nextFollowUpDate: new Date().toISOString().slice(0, 10),
    assignedTo: '',
    callNotes: '',
    callAttempts: '1',
  });

  const canAdd =
    Boolean(profile?.isAdmin) ||
    hasModuleOrFallback(profile, 'telecalling', 'sales', 'add');
  const canEdit =
    Boolean(profile?.isAdmin) ||
    hasModuleOrFallback(profile, 'telecalling', 'sales', 'edit');

  const load = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    try {
      const [lRows, bRows, wRows, mRows, cRows] = await Promise.all([
        listTelecallingLeads(actor),
        listBranches(actor),
        listWarehouses(actor),
        listVehicleModels(actor).catch(() => [] as VehicleModel[]),
        listCustomers(actor).catch(() => [] as Customer[]),
      ]);
      setLeads(lRows);
      setBranches(bRows);
      setWarehouses(wRows);
      setModels(mRows);
      setCustomers(cRows);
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
      customerName: '',
      phone: '',
      alternatePhone: '',
      email: '',
      city: '',
      state: company?.state || 'West Bengal',
      source: 'Outbound Call',
      interestedModelId: '',
      interestedModelName: '',
      callStatus: 'New',
      priority: 'Medium',
      nextFollowUpDate: new Date().toISOString().slice(0, 10),
      assignedTo: profile?.displayName || '',
      callNotes: '',
      callAttempts: '1',
    });
    setModalOpen(true);
  };

  const openEdit = (l: TelecallingLead) => {
    setEditing(l);
    setForm({
      branchId: l.branchId,
      customerName: l.customerName,
      phone: l.phone,
      alternatePhone: l.alternatePhone,
      email: l.email,
      city: l.city,
      state: l.state,
      source: l.source,
      interestedModelId: l.interestedModelId,
      interestedModelName: l.interestedModelName,
      callStatus: l.callStatus,
      priority: l.priority,
      nextFollowUpDate: l.nextFollowUpDate,
      assignedTo: l.assignedTo,
      callNotes: l.callNotes,
      callAttempts: String(l.callAttempts || 1),
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actor) return;
    if (!form.customerName.trim() || !form.phone.trim()) {
      return onNotify('error', 'Prospect Name and Phone Number are required.');
    }
    setSaving(true);
    try {
      const id = editing?.id ?? `lead-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
      const leadNumber =
        editing?.leadNumber ?? `TL-${new Date().getFullYear()}-${String(Date.now()).slice(-5)}`;
      await saveTelecallingLead(
        actor,
        {
          id,
          leadNumber,
          leadDate: editing?.leadDate ?? new Date().toISOString().slice(0, 10),
          ...form,
          callAttempts: Math.max(1, Number(form.callAttempts) || 1),
          convertedCustomerId: editing?.convertedCustomerId,
          convertedSalesOrderId: editing?.convertedSalesOrderId,
          convertedSalesOrderNumber: editing?.convertedSalesOrderNumber,
          status: 'active',
        },
        !editing,
      );
      onNotify('success', `Lead ${leadNumber} ${editing ? 'updated' : 'created'}.`);
      setModalOpen(false);
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleConvert = async (lead: TelecallingLead) => {
    if (!actor) return;
    const brId = lead.branchId || branches[0]?.id;
    const whId = warehouses[0]?.id;
    if (!brId || !whId) {
      return onNotify('error', 'Configure at least one branch and warehouse before converting leads.');
    }
    setSaving(true);
    try {
      const res = await convertLeadToSalesEnquiry(actor, lead, {
        branchId: brId,
        warehouseId: whId,
        existingCustomers: customers,
      });
      onNotify(
        'success',
        `Converted ${lead.customerName} to Sales Enquiry ${res.salesOrderNumber} and linked to Customer Master.`,
      );
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const filtered = statusFilter === 'ALL' ? leads : leads.filter((l) => l.callStatus === statusFilter);
  const counts = {
    total: leads.length,
    interested: leads.filter((l) => l.callStatus === 'Interested').length,
    followUp: leads.filter((l) => l.callStatus === 'Follow-Up').length,
    converted: leads.filter((l) => l.callStatus === 'Converted').length,
  };

  const columns: TableColumn<TelecallingLead>[] = [
    {
      key: 'lead',
      header: 'Lead No. & Date',
      render: (r) => (
        <div>
          <div className="font-mono-tabular font-semibold text-slate-900">{r.leadNumber}</div>
          <div className="text-[11px] text-slate-500 font-mono-tabular">
            {r.leadDate} · {r.source}
          </div>
        </div>
      ),
    },
    {
      key: 'prospect',
      header: 'Prospect & Contact',
      render: (r) => (
        <div>
          <div className="font-medium text-slate-900">{r.customerName}</div>
          <div className="text-xs text-slate-500 font-mono-tabular">
            {r.phone} {r.city ? `· ${r.city}` : ''}
          </div>
        </div>
      ),
    },
    {
      key: 'model',
      header: 'Interested Model & Notes',
      render: (r) => (
        <div className="max-w-[240px]">
          <div className="font-medium text-[#5B1026]">{r.interestedModelName || 'General Enquiry'}</div>
          <div className="text-[11px] text-slate-500 truncate">{r.callNotes || '—'}</div>
          {r.convertedSalesOrderNumber && (
            <div className="text-[10px] font-mono-tabular font-semibold text-emerald-700 mt-0.5">
              Enquiry: {r.convertedSalesOrderNumber}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Call Status',
      render: (r) => (
        <div className="space-y-0.5">
          <StatusBadge
            status={
              r.callStatus === 'Converted' || r.callStatus === 'Interested'
                ? 'accepted'
                : r.callStatus === 'Not Interested'
                  ? 'failed'
                  : 'pending'
            }
            label={`${r.callStatus} (${r.priority})`}
          />
          <div className="text-[10px] text-slate-500 font-mono-tabular">
            Follow-up: {r.nextFollowUpDate || '—'} · Attempts: {r.callAttempts || 1}
          </div>
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (r) => (
        <div className="flex items-center justify-end gap-1.5">
          {canEdit && (
            <button
              type="button"
              onClick={() => openEdit(r)}
              className="px-2.5 py-1 text-xs font-medium border border-slate-300 rounded-md hover:bg-slate-50"
            >
              Update Call
            </button>
          )}
          {canAdd && r.callStatus !== 'Converted' && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleConvert(r)}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md"
            >
              <ArrowRightCircle className="w-3.5 h-3.5" /> Convert to Sales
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
          <div className="w-10 h-10 rounded-xl bg-[#5B1026]/10 text-[#5B1026] flex items-center justify-center shrink-0">
            <PhoneCall className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Telecalling Department</h1>
            <p className="text-xs text-slate-500">
              Manage prospects, call follow-ups, and convert qualified leads directly into Customers & Sales Enquiries.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() =>
              openPrintPreview(
                buildTabularReportDocument({
                  id: `telecalling-leads-${Date.now()}`,
                  filenamePrefix: 'NOVAN-Telecalling-Leads',
                  title: 'Telecalling Leads & Follow-Up Register',
                  subtitle: `Filter: ${statusFilter} · ${filtered.length} Leads`,
                  companyLegalName: company?.legalName || company?.name,
                  columns: [
                    { key: 'leadNumber', label: 'Lead No' },
                    { key: 'customerName', label: 'Prospect' },
                    { key: 'phone', label: 'Phone' },
                    { key: 'interestedModelName', label: 'Model' },
                    { key: 'callStatus', label: 'Status' },
                    { key: 'nextFollowUpDate', label: 'Follow-Up' },
                  ],
                  rows: filtered.map((l) => ({
                    cells: {
                      leadNumber: l.leadNumber,
                      customerName: l.customerName,
                      phone: l.phone,
                      interestedModelName: l.interestedModelName || '—',
                      callStatus: l.callStatus,
                      nextFollowUpDate: l.nextFollowUpDate || '—',
                    },
                  })),
                }),
              )
            }
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#5B1026] bg-[#FAF5F0] border border-[#D4AF75] rounded-lg hover:bg-[#F5EBD6]"
          >
            <Printer className="w-3.5 h-3.5" /> Print Preview
          </button>
          <button
            type="button"
            onClick={() =>
              exportToCsv(
                'novan-telecalling-leads',
                [
                  { key: 'leadNumber', label: 'Lead No' },
                  { key: 'leadDate', label: 'Date' },
                  { key: 'customerName', label: 'Prospect' },
                  { key: 'phone', label: 'Phone' },
                  { key: 'city', label: 'City' },
                  { key: 'interestedModelName', label: 'Model' },
                  { key: 'callStatus', label: 'Status' },
                  { key: 'nextFollowUpDate', label: 'Next Follow-Up' },
                  { key: 'assignedTo', label: 'Assigned To' },
                  { key: 'convertedSalesOrderNumber', label: 'Sales Enquiry' },
                ],
                filtered as unknown as Record<string, unknown>[],
              )
            }
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
          >
            <Download className="w-3.5 h-3.5" /> Export CSV
          </button>
          {canAdd && (
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#5B1026] hover:bg-[#460B1D] rounded-lg"
            >
              <Plus className="w-4 h-4" /> New Call Lead
            </button>
          )}
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Total Leads', value: counts.total, color: 'text-[#5B1026]' },
          { label: 'Interested', value: counts.interested, color: 'text-blue-700' },
          { label: 'Pending Follow-Up', value: counts.followUp, color: 'text-amber-700' },
          { label: 'Converted to Sales', value: counts.converted, color: 'text-emerald-700' },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs"
          >
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              {kpi.label}
            </div>
            <div className={`text-2xl font-bold font-mono-tabular mt-1 ${kpi.color}`}>
              {kpi.value}
            </div>
          </div>
        ))}
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap gap-1.5">
        {(['ALL', ...LEAD_STATUSES] as const).map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStatusFilter(st)}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
              statusFilter === st
                ? 'bg-[#5B1026] text-white border-[#5B1026]'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
          >
            {st === 'ALL' ? 'All Leads' : st}
          </button>
        ))}
      </div>

      <DataTable
        data={filtered}
        columns={columns}
        keyExtractor={(r) => r.id}
        loading={loading}
        searchPlaceholder="Search lead number, prospect name, phone, model..."
        searchFilter={(r, q) =>
          [r.leadNumber, r.customerName, r.phone, r.city, r.interestedModelName, r.assignedTo]
            .join(' ')
            .toLowerCase()
            .includes(q)
        }
      />

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Update Lead · ${editing.leadNumber}` : 'New Telecalling Lead'}
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={(e) => void handleSave(e)} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Prospect Name *</label>
              <input
                type="text"
                required
                value={form.customerName}
                onChange={(e) => setForm((f) => ({ ...f, customerName: e.target.value }))}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Phone Number *</label>
              <input
                type="tel"
                required
                value={form.phone}
                onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                className="w-full px-3 py-2 text-xs font-mono-tabular border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">City</label>
                <input
                  type="text"
                  value={form.city}
                  onChange={(e) => setForm((f) => ({ ...f, city: e.target.value }))}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">State</label>
                <input
                  type="text"
                  value={form.state}
                  onChange={(e) => setForm((f) => ({ ...f, state: e.target.value }))}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Lead Source</label>
              <select
                value={form.source}
                onChange={(e) =>
                  setForm((f) => ({ ...f, source: e.target.value as TelecallingLead['source'] }))
                }
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="Outbound Call">Outbound Call</option>
                <option value="Inbound Call">Inbound Call</option>
                <option value="Walk-In">Walk-In</option>
                <option value="Website">Website</option>
                <option value="Referral">Referral</option>
                <option value="Campaign">Campaign</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Interested VL Model</label>
              <select
                value={form.interestedModelId}
                onChange={(e) => {
                  const m = models.find((x) => x.id === e.target.value);
                  setForm((f) => ({
                    ...f,
                    interestedModelId: e.target.value,
                    interestedModelName: m?.modelName ?? '',
                  }));
                }}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="">-- Any / Not decided --</option>
                {models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.modelCode} · {m.modelName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Call Status</label>
              <select
                value={form.callStatus}
                onChange={(e) =>
                  setForm((f) => ({ ...f, callStatus: e.target.value as TelecallingLeadStatus }))
                }
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {LEAD_STATUSES.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Priority</label>
                <select
                  value={form.priority}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, priority: e.target.value as TelecallingLead['priority'] }))
                  }
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="Low">Low</option>
                  <option value="Medium">Medium</option>
                  <option value="High">High</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Attempts</label>
                <input
                  type="number"
                  min={1}
                  value={form.callAttempts}
                  onChange={(e) => setForm((f) => ({ ...f, callAttempts: e.target.value }))}
                  className="w-full px-3 py-2 text-xs font-mono-tabular border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Next Follow-Up Date</label>
              <input
                type="date"
                value={form.nextFollowUpDate}
                onChange={(e) => setForm((f) => ({ ...f, nextFollowUpDate: e.target.value }))}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Assigned Caller</label>
              <input
                type="text"
                value={form.assignedTo}
                onChange={(e) => setForm((f) => ({ ...f, assignedTo: e.target.value }))}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Call Summary / Notes</label>
              <textarea
                rows={2}
                value={form.callNotes}
                onChange={(e) => setForm((f) => ({ ...f, callNotes: e.target.value }))}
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
              {saving ? 'Saving...' : 'Save Lead'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
