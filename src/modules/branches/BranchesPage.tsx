import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { PrintButton } from '../../components/common/PrintButton.tsx';
import { PrintHeader } from '../../components/common/PrintHeader.tsx';
import { Plus, Edit2, Eye, Download, Printer, Power } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { extractFriendlyError } from '../../lib/firebase.ts';
import { hasPermission } from '../../lib/permissions.ts';
import { exportToCsv } from '../../lib/exportUtils.ts';
import { validateEmail, validatePincode } from '../../lib/validators.ts';
import {
  listBranches,
  recordAuditEvent,
  saveBranch,
  toggleBranchStatus,
} from '../../services/erpService.ts';
import type { Branch, RecordStatus } from '../../types/erp.ts';
import { DataTable, type TableColumn } from '../../components/common/DataTable.tsx';
import { ConfirmDialog, Modal } from '../../components/common/Modal.tsx';
import { StatusBadge } from '../../components/common/StatusBadge.tsx';

interface BranchesPageProps {
  onNotify: (type: 'success' | 'error', text: string) => void;
  openCreateOnMount?: boolean;
  onConsumeCreateFlag?: () => void;
}

const emptyForm = {
  code: '',
  name: '',
  address: '',
  city: '',
  state: '',
  pincode: '',
  contactPhone: '',
  contactEmail: '',
  managerName: '',
  isHeadOffice: false,
  status: 'active' as RecordStatus,
};

export const BranchesPage: React.FC<BranchesPageProps> = ({
  onNotify,
  openCreateOnMount,
  onConsumeCreateFlag,
}) => {
  const { actor, profile } = useAuth();
  const canAdd = hasPermission(profile, 'branches', 'add');
  const canEdit = hasPermission(profile, 'branches', 'edit');
  const canExport = hasPermission(profile, 'branches', 'export');
  const canPrint = hasPermission(profile, 'branches', 'print');

  const [branches, setBranches] = useState<Branch[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'all' | RecordStatus>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingBranch, setEditingBranch] = useState<Branch | null>(null);
  const [viewingBranch, setViewingBranch] = useState<Branch | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<Branch | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    try {
      const rows = await listBranches(actor);
      setBranches(rows);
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
    if (openCreateOnMount && canAdd) {
      setEditingBranch(null);
      setForm(emptyForm);
      setFormError(null);
      setModalOpen(true);
      onConsumeCreateFlag?.();
    }
  }, [openCreateOnMount, canAdd, onConsumeCreateFlag]);

  const filtered = useMemo(() => {
    if (statusFilter === 'all') return branches;
    return branches.filter((b) => b.status === statusFilter);
  }, [branches, statusFilter]);

  const openAdd = () => {
    setEditingBranch(null);
    setForm(emptyForm);
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (branch: Branch) => {
    setEditingBranch(branch);
    setForm({
      code: branch.code,
      name: branch.name,
      address: branch.address,
      city: branch.city,
      state: branch.state,
      pincode: branch.pincode,
      contactPhone: branch.contactPhone,
      contactEmail: branch.contactEmail,
      managerName: branch.managerName,
      isHeadOffice: branch.isHeadOffice,
      status: branch.status,
    });
    setFormError(null);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actor) return;
    setFormError(null);

    if (!form.code.trim() || !form.name.trim()) {
      setFormError('Branch Code and Branch Name are required.');
      return;
    }
    const pinErr = validatePincode(form.pincode);
    if (pinErr) return setFormError(pinErr);
    if (form.contactEmail.trim() && !validateEmail(form.contactEmail)) {
      return setFormError('Contact email format is invalid.');
    }

    const duplicateCode = branches.find(
      (b) =>
        b.code.toUpperCase() === form.code.trim().toUpperCase() &&
        b.id !== editingBranch?.id,
    );
    if (duplicateCode) {
      return setFormError(`Branch code "${form.code.toUpperCase()}" already exists.`);
    }

    setSaving(true);
    try {
      await saveBranch(actor, form, editingBranch?.id);
      setModalOpen(false);
      onNotify(
        'success',
        editingBranch
          ? `Branch ${form.name} updated successfully.`
          : `Branch ${form.name} created successfully.`,
      );
      await loadData();
    } catch (err) {
      const msg = extractFriendlyError(err);
      setFormError(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async () => {
    if (!actor || !confirmTarget) return;
    setSaving(true);
    try {
      await toggleBranchStatus(actor, confirmTarget);
      onNotify(
        'success',
        `Branch ${confirmTarget.name} marked ${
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
      'novan-motors-branches.csv',
      [
        { key: 'code', label: 'Branch Code' },
        { key: 'name', label: 'Branch Name' },
        { key: 'city', label: 'City' },
        { key: 'state', label: 'State' },
        { key: 'pincode', label: 'PIN' },
        { key: 'managerName', label: 'Manager' },
        { key: 'contactPhone', label: 'Phone' },
        { key: 'status', label: 'Status' },
      ],
      filtered as unknown as Record<string, unknown>[],
    );
    if (actor) {
      await recordAuditEvent(actor, {
        module: 'branches',
        action: 'EXPORT',
        entityType: 'Branch',
        summary: `Exported ${filtered.length} branch records to CSV`,
      });
    }
  };

  const columns: TableColumn<Branch>[] = [
    {
      key: 'code',
      header: 'Branch Code',
      render: (b) => (
        <span className="font-mono-tabular font-semibold text-slate-900">
          {b.code}
        </span>
      ),
    },
    {
      key: 'name',
      header: 'Branch Name',
      render: (b) => (
        <div>
          <div className="font-medium text-slate-900">{b.name}</div>
          <div className="text-xs text-slate-500">
            {b.isHeadOffice ? 'Head Office' : 'Regional Branch'}
            {b.city ? ` · ${b.city}` : ''}
            {b.state ? `, ${b.state}` : ''}
          </div>
        </div>
      ),
    },
    {
      key: 'manager',
      header: 'Branch Manager',
      render: (b) => (
        <div>
          <div className="text-slate-800">{b.managerName || '—'}</div>
          <div className="text-xs text-slate-500 font-mono-tabular">
            {b.contactPhone || '—'}
          </div>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (b) => <StatusBadge status={b.status} />,
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (b) => (
        <div className="inline-flex items-center justify-end gap-1.5 no-print">
          <button
            type="button"
            onClick={() => setViewingBranch(b)}
            title="View Details"
            className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md"
          >
            <Eye className="w-4 h-4" />
          </button>
          {canEdit && (
            <>
              <button
                type="button"
                onClick={() => openEdit(b)}
                title="Edit Branch"
                className="p-1.5 text-slate-600 hover:text-[#7A0C1B] hover:bg-slate-100 rounded-md"
              >
                <Edit2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setConfirmTarget(b)}
                title={b.status === 'active' ? 'Deactivate' : 'Activate'}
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
    <div id="print-branches-register" className="space-y-5">
      <PrintHeader title="Branch Master Register" subtitle="Company Branches & Showrooms" />
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Branch Master</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Manage assembly plants, regional offices, and sales branches.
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
              targetId="print-branches-register"
              documentTitle="NOVAN-Branch-Register"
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
              Add Branch
            </button>
          )}
        </div>
      </div>

      <DataTable
        data={filtered}
        columns={columns}
        keyExtractor={(b) => b.id}
        loading={loading}
        searchPlaceholder="Search by branch code, name, city, manager..."
        searchFilter={(b, q) =>
          [b.code, b.name, b.city, b.state, b.managerName]
            .join(' ')
            .toLowerCase()
            .includes(q)
        }
        toolbarExtra={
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
        }
        emptyTitle="No branches configured"
        emptyDescription="Create your first NOVAN MOTORS manufacturing plant or regional branch."
        emptyAction={
          canAdd ? (
            <button
              type="button"
              onClick={openAdd}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-lg"
            >
              <Plus className="w-4 h-4" />
              Add First Branch
            </button>
          ) : undefined
        }
      />

      {/* Add / Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingBranch ? 'Edit Branch' : 'New Branch'}
        subtitle="Branches isolate warehouses, production lines, and regional operations."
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
              form="branch-form"
              disabled={saving}
              className="px-4 py-2 text-sm font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-lg disabled:opacity-60"
            >
              {saving ? 'Saving...' : editingBranch ? 'Update Branch' : 'Create Branch'}
            </button>
          </>
        }
      >
        <form id="branch-form" onSubmit={(e) => void handleSave(e)} className="space-y-4">
          {formError && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Branch Code *
              </label>
              <input
                type="text"
                required
                placeholder="e.g. BR-KOL-01"
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
                className="w-full px-3 py-2 text-sm font-mono-tabular uppercase border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Branch Name *
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Kolkata Assembly Plant"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Address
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
                City
              </label>
              <input
                type="text"
                value={form.city}
                onChange={(e) => setForm({ ...form, city: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                State
              </label>
              <input
                type="text"
                value={form.state}
                onChange={(e) => setForm({ ...form, state: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                PIN Code
              </label>
              <input
                type="text"
                maxLength={6}
                value={form.pincode}
                onChange={(e) => setForm({ ...form, pincode: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Branch Manager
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
                Contact Phone
              </label>
              <input
                type="text"
                value={form.contactPhone}
                onChange={(e) => setForm({ ...form, contactPhone: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Contact Email
              </label>
              <input
                type="email"
                value={form.contactEmail}
                onChange={(e) => setForm({ ...form, contactEmail: e.target.value })}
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

            <label className="flex items-center gap-2.5 pt-5 cursor-pointer">
              <input
                type="checkbox"
                checked={form.isHeadOffice}
                onChange={(e) => setForm({ ...form, isHeadOffice: e.target.checked })}
                className="rounded border-slate-300 text-[#7A0C1B] focus:ring-[#7A0C1B]"
              />
              <span className="text-sm text-slate-700 font-medium">
                Designate as Head Office
              </span>
            </label>
          </div>
        </form>
      </Modal>

      {/* View Details Modal */}
      <Modal
        open={Boolean(viewingBranch)}
        onClose={() => setViewingBranch(null)}
        title={viewingBranch?.name || 'Branch Details'}
        subtitle={viewingBranch ? `Code: ${viewingBranch.code}` : ''}
      >
        {viewingBranch && (
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div>
              <dt className="text-xs text-slate-500">Branch Code</dt>
              <dd className="font-mono-tabular font-semibold text-slate-900">
                {viewingBranch.code}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Status</dt>
              <dd className="mt-0.5">
                <StatusBadge status={viewingBranch.status} />
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-xs text-slate-500">Address</dt>
              <dd className="text-slate-900">
                {[
                  viewingBranch.address,
                  viewingBranch.city,
                  viewingBranch.state,
                  viewingBranch.pincode,
                ]
                  .filter(Boolean)
                  .join(', ') || '—'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Manager</dt>
              <dd className="text-slate-900">{viewingBranch.managerName || '—'}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Contact</dt>
              <dd className="text-slate-900 font-mono-tabular">
                {viewingBranch.contactPhone || '—'}
                {viewingBranch.contactEmail ? ` · ${viewingBranch.contactEmail}` : ''}
              </dd>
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
            ? 'Deactivate Branch'
            : 'Activate Branch'
        }
        confirmLabel={
          confirmTarget?.status === 'active' ? 'Deactivate' : 'Activate'
        }
        message={`Are you sure you want to mark branch "${confirmTarget?.name}" as ${
          confirmTarget?.status === 'active' ? 'inactive' : 'active'
        }?`}
      />
    </div>
  );
};
