import React, { useCallback, useEffect, useState } from 'react';
import { Edit3, Plus, Printer, Truck } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { extractFriendlyError } from '../../lib/firebase.ts';
import { hasPermission } from '../../lib/permissions.ts';
import { validateGstin } from '../../lib/validators.ts';
import { listTransporters, saveTransporter } from '../../services/partyService.ts';
import type { RecordStatus, Transporter } from '../../types/erp.ts';
import { DataTable, type TableColumn } from '../../components/common/DataTable.tsx';
import { Modal } from '../../components/common/Modal.tsx';
import { PrintButton } from '../../components/common/PrintButton.tsx';
import { PrintHeader } from '../../components/common/PrintHeader.tsx';
import { StatusBadge } from '../../components/common/StatusBadge.tsx';

interface TransportPageProps {
  onNotify: (type: 'success' | 'error', text: string) => void;
}

const EMPTY_FORM = {
  code: '',
  name: '',
  contactPerson: '',
  phone: '',
  gstin: '',
  vehicleNumbers: '',
  driverName: '',
  driverPhone: '',
  driverLicense: '',
  status: 'active' as RecordStatus,
};

export const TransportPage: React.FC<TransportPageProps> = ({ onNotify }) => {
  const { actor, profile } = useAuth();
  const [rows, setRows] = useState<Transporter[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<Transporter | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);

  const canAdd = hasPermission(profile, 'transport', 'add');
  const canEdit = hasPermission(profile, 'transport', 'edit');
  const canPrint = hasPermission(profile, 'transport', 'print');

  const load = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    try {
      setRows(await listTransporters(actor));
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
    setForm({ ...EMPTY_FORM, code: `TRN-${String(rows.length + 1).padStart(3, '0')}` });
    setModalOpen(true);
  };

  const openEdit = (row: Transporter) => {
    setEditing(row);
    setForm({
      code: row.code,
      name: row.name,
      contactPerson: row.contactPerson,
      phone: row.phone,
      gstin: row.gstin,
      vehicleNumbers: row.vehicleNumbers,
      driverName: row.driverName,
      driverPhone: row.driverPhone,
      driverLicense: row.driverLicense,
      status: row.status,
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actor) return;
    const gstErr = validateGstin(form.gstin);
    if (gstErr) return onNotify('error', gstErr);
    setSaving(true);
    try {
      await saveTransporter(actor, form, editing?.id);
      onNotify('success', editing ? 'Transporter updated.' : 'Transporter added.');
      setModalOpen(false);
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const columns: TableColumn<Transporter>[] = [
    {
      key: 'code',
      header: 'Code',
      render: (r) => <span className="font-mono-tabular font-semibold">{r.code}</span>,
    },
    {
      key: 'name',
      header: 'Transporter / Fleet',
      render: (r) => (
        <div>
          <div className="font-medium text-slate-900">{r.name}</div>
          <div className="text-xs text-slate-500">
            {r.contactPerson || '—'} · {r.phone}
          </div>
        </div>
      ),
    },
    {
      key: 'vehicles',
      header: 'Truck / Vehicle No.',
      render: (r) => <span className="font-mono-tabular text-xs">{r.vehicleNumbers || '—'}</span>,
    },
    {
      key: 'driver',
      header: 'Driver & License',
      render: (r) => (
        <div className="text-xs">
          <div className="font-medium text-slate-800">{r.driverName || '—'}</div>
          <div className="text-slate-500 font-mono-tabular">{r.driverPhone} · {r.driverLicense || '—'}</div>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => <StatusBadge status={r.status} />,
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (r) =>
        canEdit ? (
          <button
            type="button"
            onClick={() => openEdit(r)}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50"
          >
            <Edit3 className="w-3.5 h-3.5" /> Edit
          </button>
        ) : null,
    },
  ];

  return (
    <div id="print-transport-register" className="space-y-5">
      <PrintHeader title="Transport & Fleet Register" subtitle={`${rows.length} Registered Transporters`} />
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#7A0C1B]/10 text-[#7A0C1B] flex items-center justify-center shrink-0">
            <Truck className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Transport & Fleet Management</h1>
            <p className="text-xs text-slate-500">
              {rows.length} transport partners · Registered trucks and verified drivers for dispatch
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canPrint && (
            <PrintButton
              targetId="print-transport-register"
              documentTitle="NOVAN-Transport-Directory"
              label="Print"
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
              <Plus className="w-4 h-4" /> Add Transporter
            </button>
          )}
        </div>
      </div>

      <DataTable
        data={rows}
        columns={columns}
        keyExtractor={(r) => r.id}
        loading={loading}
        searchPlaceholder="Search transporter, truck number, driver..."
        searchFilter={(r, q) =>
          r.code.toLowerCase().includes(q) ||
          r.name.toLowerCase().includes(q) ||
          r.vehicleNumbers.toLowerCase().includes(q) ||
          r.driverName.toLowerCase().includes(q)
        }
      />

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit Transporter · ${editing.code}` : 'New Transporter'}
      >
        <form onSubmit={handleSave} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Code *</label>
            <input
              type="text"
              required
              value={form.code}
              onChange={(e) => setForm({ ...form, code: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular uppercase"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Transporter Name *</label>
            <input
              type="text"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Contact Person</label>
            <input
              type="text"
              value={form.contactPerson}
              onChange={(e) => setForm({ ...form, contactPerson: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Phone *</label>
            <input
              type="text"
              required
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">GSTIN</label>
            <input
              type="text"
              value={form.gstin}
              onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular uppercase"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Truck / Vehicle No.(s)</label>
            <input
              type="text"
              value={form.vehicleNumbers}
              onChange={(e) => setForm({ ...form, vehicleNumbers: e.target.value.toUpperCase() })}
              placeholder="e.g., WB02AB1234"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular uppercase"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Driver Name</label>
            <input
              type="text"
              value={form.driverName}
              onChange={(e) => setForm({ ...form, driverName: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Driver Phone & License</label>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                placeholder="Phone"
                value={form.driverPhone}
                onChange={(e) => setForm({ ...form, driverPhone: e.target.value })}
                className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <input
                type="text"
                placeholder="DL No."
                value={form.driverLicense}
                onChange={(e) => setForm({ ...form, driverLicense: e.target.value.toUpperCase() })}
                className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular uppercase"
              />
            </div>
          </div>
          <div className="sm:col-span-2 flex justify-end gap-2 pt-3 border-t border-slate-200">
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
              {saving ? 'Saving...' : 'Save Transporter'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
