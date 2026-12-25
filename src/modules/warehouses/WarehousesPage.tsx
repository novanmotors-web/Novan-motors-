import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { PrintButton } from '../../components/common/PrintButton.tsx';
import { PrintHeader } from '../../components/common/PrintHeader.tsx';
import { Plus, Edit2, Eye, Download, Printer, Power } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { extractFriendlyError } from '../../lib/firebase.ts';
import { hasPermission } from '../../lib/permissions.ts';
import { exportToCsv } from '../../lib/exportUtils.ts';
import {
  listBranches,
  listWarehouses,
  recordAuditEvent,
  saveWarehouse,
  toggleWarehouseStatus,
} from '../../services/erpService.ts';
import type { Branch, RecordStatus, Warehouse } from '../../types/erp.ts';
import { DataTable, type TableColumn } from '../../components/common/DataTable.tsx';
import { ConfirmDialog, Modal } from '../../components/common/Modal.tsx';
import { StatusBadge } from '../../components/common/StatusBadge.tsx';

interface WarehousesPageProps {
  onNotify: (type: 'success' | 'error', text: string) => void;
  openCreateOnMount?: boolean;
  onConsumeCreateFlag?: () => void;
}

const emptyForm = {
  branchId: '',
  code: '',
  name: '',
  address: '',
  managerName: '',
  managerPhone: '',
  capacity: 100,
  capacityUnit: 'Vehicles / Units',
  status: 'active' as RecordStatus,
};

export const WarehousesPage: React.FC<WarehousesPageProps> = ({
  onNotify,
  openCreateOnMount,
  onConsumeCreateFlag,
}) => {
  const { actor, profile } = useAuth();
  const canAdd = hasPermission(profile, 'warehouses', 'add');
  const canEdit = hasPermission(profile, 'warehouses', 'edit');
  const canExport = hasPermission(profile, 'warehouses', 'export');
  const canPrint = hasPermission(profile, 'warehouses', 'print');

  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [loading, setLoading] = useState(true);
  const [branchFilter, setBranchFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | RecordStatus>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingWarehouse, setEditingWarehouse] = useState<Warehouse | null>(null);
  const [viewingWarehouse, setViewingWarehouse] = useState<Warehouse | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<Warehouse | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    try {
      const [whRows, brRows] = await Promise.all([
        listWarehouses(actor),
        listBranches(actor),
      ]);
      setWarehouses(whRows);
      setBranches(brRows);
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setLoading(false);
    }
  }, [actor, onNotify]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (openCreateOnMount && canAdd && !loading) {
      setEditingWarehouse(null);
      setForm({
        ...emptyForm,
        branchId: branches[0]?.id ?? '',
      });
      setFormError(null);
      setModalOpen(true);
      onConsumeCreateFlag?.();
    }
  }, [openCreateOnMount, canAdd, loading, branches, onConsumeCreateFlag]);

  const branchMap = useMemo(() => {
    const m = new Map<string, Branch>();
    for (const b of branches) m.set(b.id, b);
    return m;
  }, [branches]);

  const filtered = useMemo(() => {
    return warehouses.filter((w) => {
      if (branchFilter !== 'all' && w.branchId !== branchFilter) return false;
      if (statusFilter !== 'all' && w.status !== statusFilter) return false;
      return true;
    });
  }, [warehouses, branchFilter, statusFilter]);

  const openAdd = () => {
    if (branches.length === 0) {
      onNotify('error', 'Please create at least one Branch before adding a Warehouse.');
      return;
    }
    setEditingWarehouse(null);
    setForm({
      ...emptyForm,
      branchId: branches[0].id,
    });
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (w: Warehouse) => {
    setEditingWarehouse(w);
    setForm({
      branchId: w.branchId,
      code: w.code,
      name: w.name,
      address: w.address,
      managerName: w.managerName,
      managerPhone: w.managerPhone,
      capacity: w.capacity,
      capacityUnit: w.capacityUnit,
      status: w.status,
    });
    setFormError(null);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actor) return;
    setFormError(null);

    if (!form.branchId) {
      return setFormError('Parent Branch is required.');
    }
    if (!form.code.trim() || !form.name.trim()) {
      return setFormError('Warehouse Code and Name are required.');
    }
    if (Number(form.capacity) < 0 || Number.isNaN(Number(form.capacity))) {
      return setFormError('Capacity must be a valid non-negative number.');
    }

    const duplicate = warehouses.find(
      (w) =>
        w.code.toUpperCase() === form.code.trim().toUpperCase() &&
        w.id !== editingWarehouse?.id,
    );
    if (duplicate) {
      return setFormError(`Warehouse code "${form.code.toUpperCase()}" already exists.`);
    }

    setSaving(true);
    try {
      await saveWarehouse(actor, form, editingWarehouse?.id);
      setModalOpen(false);
      onNotify(
        'success',
        editingWarehouse
          ? `Warehouse ${form.name} updated successfully.`
          : `Warehouse ${form.name} created successfully.`,
      );
      await loadData();
    } catch (err) {
      setFormError(extractFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async () => {
    if (!actor || !confirmTarget) return;
    setSaving(true);
    try {
      await toggleWarehouseStatus(actor, confirmTarget);
      onNotify(
        'success',
        `Warehouse ${confirmTarget.name} marked ${
          confirmTarget.status === 'active' ? 'inactive' : 'active'
        }.`,
      );
      setConfirmTarget(null);
      await loadData();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleExport = async () => {
    exportToCsv(
      'novan-motors-warehouses.csv',
      [
        { key: 'code', label: 'Warehouse Code' },
        { key: 'name', label: 'Warehouse Name' },
        { key: 'branchId', label: 'Branch ID' },
        { key: 'managerName', label: 'Manager' },
        { key: 'managerPhone', label: 'Phone' },
        { key: 'capacity', label: 'Capacity' },
        { key: 'capacityUnit', label: 'Capacity Unit' },
        { key: 'status', label: 'Status' },
      ],
      filtered as unknown as Record<string, unknown>[],
    );
    if (actor) {
      await recordAuditEvent(actor, {
        module: 'warehouses',
        action: 'EXPORT',
        entityType: 'Warehouse',
        summary: `Exported ${filtered.length} warehouse records to CSV`,
      });
    }
  };

  const columns: TableColumn<Warehouse>[] = [
    {
      key: 'code',
      header: 'Warehouse Code',
      render: (w) => (
        <span className="font-mono-tabular font-semibold text-slate-900">
          {w.code}
        </span>
      ),
    },
    {
      key: 'name',
      header: 'Warehouse & Branch',
      render: (w) => {
        const br = branchMap.get(w.branchId);
        return (
          <div>
            <div className="font-medium text-slate-900">{w.name}</div>
            <div className="text-xs text-slate-500">
              Branch: {br ? `${br.code} · ${br.name}` : w.branchId}
            </div>
          </div>
        );
      },
    },
    {
      key: 'manager',
      header: 'Warehouse Manager',
      render: (w) => (
        <div>
          <div className="text-slate-800">{w.managerName || '—'}</div>
          <div className="text-xs text-slate-500 font-mono-tabular">
            {w.managerPhone || '—'}
          </div>
        </div>
      ),
    },
    {
      key: 'capacity',
      header: 'Capacity',
      align: 'right',
      render: (w) => (
        <span className="font-mono-tabular text-slate-900">
          {w.capacity.toLocaleString('en-IN')} {w.capacityUnit}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (w) => <StatusBadge status={w.status} />,
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (w) => (
        <div className="inline-flex items-center justify-end gap-1.5 no-print">
          <button
            type="button"
            onClick={() => setViewingWarehouse(w)}
            title="View Details"
            className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md"
          >
            <Eye className="w-4 h-4" />
          </button>
          {canEdit && (
            <>
              <button
                type="button"
                onClick={() => openEdit(w)}
                title="Edit Warehouse"
                className="p-1.5 text-slate-600 hover:text-[#7A0C1B] hover:bg-slate-100 rounded-md"
              >
                <Edit2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setConfirmTarget(w)}
                title={w.status === 'active' ? 'Deactivate' : 'Activate'}
                className="p-1.5 text-slate-600 hover:text-amber-700 hover:bg-slate-100 rounded-md"
              >
                <Power className="w-4 h-4" />
              </button>
            </>
          )}
        </div>
      ),
    },
  ];

  return (
    <div id="print-warehouses-register" className="space-y-5">
      <PrintHeader title="Warehouse Master Register" subtitle="Storage Locations & Branch Mapping" />
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Warehouse Master</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Branch-linked storage facilities with user-level warehouse isolation.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canExport && (
            <button
              type="button"
              onClick={() => void handleExport()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          )}
          {canPrint && (
            <PrintButton
              targetId="print-warehouses-register"
              documentTitle="NOVAN-Warehouse-Register"
              label="Print"
              orientation="landscape"
              onNotify={onNotify}
            />
          )}
          {canAdd && (
            <button
              type="button"
              onClick={openAdd}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-lg whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Add Warehouse
            </button>
          )}
        </div>
      </div>

      <DataTable
        data={filtered}
        columns={columns}
        keyExtractor={(w) => w.id}
        loading={loading}
        searchPlaceholder="Search by warehouse code, name, manager..."
        searchFilter={(w, q) =>
          [w.code, w.name, w.managerName, w.address]
            .join(' ')
            .toLowerCase()
            .includes(q)
        }
        toolbarExtra={
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
            >
              <option value="all">All Branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code} · {b.name}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1 bg-slate-200/70 p-1 rounded-lg">
              {(['all', 'active', 'inactive'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setStatusFilter(s)}
                  className={`px-3 py-1 text-xs font-medium rounded-md capitalize transition-colors ${
                    statusFilter === s
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        }
        emptyTitle="No warehouses accessible"
        emptyDescription={
          profile?.isAdmin
            ? 'Create a warehouse linked to an active branch.'
            : 'No warehouses are currently assigned to your user profile.'
        }
        emptyAction={
          canAdd ? (
            <button
              type="button"
              onClick={openAdd}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-lg"
            >
              <Plus className="w-4 h-4" />
              Add Warehouse
            </button>
          ) : undefined
        }
      />

      {/* Add / Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingWarehouse ? 'Edit Warehouse' : 'New Warehouse'}
        subtitle="Every warehouse must belong to an active branch."
        footer={
          <>
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="warehouse-form"
              disabled={saving}
              className="px-4 py-2 text-sm font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-lg disabled:opacity-60"
            >
              {saving ? 'Saving...' : editingWarehouse ? 'Update Warehouse' : 'Create Warehouse'}
            </button>
          </>
        }
      >
        <form id="warehouse-form" onSubmit={(e) => void handleSave(e)} className="space-y-4">
          {formError && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Parent Branch *
              </label>
              <select
                required
                value={form.branchId}
                onChange={(e) => setForm({ ...form, branchId: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Select branch...</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.code} · {b.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Warehouse Code *
              </label>
              <input
                type="text"
                required
                placeholder="e.g. WH-EV-MAIN"
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
                className="w-full px-3 py-2 text-sm font-mono-tabular uppercase border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Warehouse Name *
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Main Assembly Store"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Location / Address
              </label>
              <input
                type="text"
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Warehouse Manager
              </label>
              <input
                type="text"
                value={form.managerName}
                onChange={(e) => setForm({ ...form, managerName: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Manager Phone
              </label>
              <input
                type="text"
                value={form.managerPhone}
                onChange={(e) => setForm({ ...form, managerPhone: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Storage Capacity *
              </label>
              <input
                type="number"
                min={0}
                required
                value={form.capacity}
                onChange={(e) => setForm({ ...form, capacity: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Capacity Unit
              </label>
              <input
                type="text"
                value={form.capacityUnit}
                onChange={(e) => setForm({ ...form, capacityUnit: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Status
              </label>
              <select
                value={form.status}
                onChange={(e) =>
                  setForm({ ...form, status: e.target.value as RecordStatus })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(viewingWarehouse)}
        onClose={() => setViewingWarehouse(null)}
        title={viewingWarehouse?.name || 'Warehouse Details'}
        subtitle={viewingWarehouse ? `Code: ${viewingWarehouse.code}` : ''}
      >
        {viewingWarehouse && (
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div>
              <dt className="text-xs text-slate-500">Warehouse Code</dt>
              <dd className="font-mono-tabular font-semibold text-slate-900">
                {viewingWarehouse.code}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Parent Branch</dt>
              <dd className="text-slate-900">
                {branchMap.get(viewingWarehouse.branchId)?.name ?? viewingWarehouse.branchId}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Capacity</dt>
              <dd className="font-mono-tabular text-slate-900">
                {viewingWarehouse.capacity.toLocaleString('en-IN')}{' '}
                {viewingWarehouse.capacityUnit}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Status</dt>
              <dd className="mt-0.5">
                <StatusBadge status={viewingWarehouse.status} />
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-xs text-slate-500">Address</dt>
              <dd className="text-slate-900">{viewingWarehouse.address || '—'}</dd>
            </div>
          </dl>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmTarget)}
        onClose={() => setConfirmTarget(null)}
        onConfirm={() => void handleToggleStatus()}
        loading={saving}
        variant={confirmTarget?.status === 'active' ? 'danger' : 'primary'}
        title={
          confirmTarget?.status === 'active'
            ? 'Deactivate Warehouse'
            : 'Activate Warehouse'
        }
        confirmLabel={
          confirmTarget?.status === 'active' ? 'Deactivate' : 'Activate'
        }
        message={`Are you sure you want to mark warehouse "${confirmTarget?.name}" as ${
          confirmTarget?.status === 'active' ? 'inactive' : 'active'
        }?`}
      />
    </div>
  );
};
