import React, { useCallback, useEffect, useState } from 'react';
import { PrintButton } from '../../components/common/PrintButton.tsx';
import { PrintHeader } from '../../components/common/PrintHeader.tsx';
import { Plus, Edit2, Eye, Download, Printer } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { extractFriendlyError } from '../../lib/firebase.ts';
import {
  buildPermissionsMap,
  hasPermission,
  MODULE_KEYS,
  PERMISSION_ACTIONS,
} from '../../lib/permissions.ts';
import { exportToCsv } from '../../lib/exportUtils.ts';
import {
  listRoles,
  recordAuditEvent,
  saveRole,
} from '../../services/erpService.ts';
import type {
  ModuleKey,
  PermissionAction,
  RecordStatus,
  Role,
  RolePermissionsMap,
} from '../../types/erp.ts';
import { DataTable, type TableColumn } from '../../components/common/DataTable.tsx';
import { Modal } from '../../components/common/Modal.tsx';
import { StatusBadge } from '../../components/common/StatusBadge.tsx';

interface RolesPageProps {
  onNotify: (type: 'success' | 'error', text: string) => void;
}

const MODULE_LABELS: Record<ModuleKey, string> = {
  dashboard: 'Dashboard',
  company: 'Company Settings',
  branches: 'Branch Master',
  warehouses: 'Warehouse Master',
  users: 'User Management',
  roles: 'Roles & Permissions',
  products: 'Product Master',
  vl_models: 'VL Model Master',
  colours: 'Colour Master',
  batteries: 'Battery Master',
  chargers: 'Charger Master',
  customers: 'Customer Master',
  dealers: 'Dealer Master',
  suppliers: 'Supplier Master',
  dealer_ledger: 'Dealer Ledger',
  customer_ledger: 'Customer Ledger',
  vendor_ledger: 'Vendor Ledger',
  employees: 'Employees & HR',
  transport: 'Transport Master',
  purchase: 'Purchase Orders',
  grn: 'GRN Inspection',
  inventory: 'Inventory & Stock',
  transfers: 'Stock Transfers',
  imports: 'Import Shipments',
  bom: 'Bill of Materials',
  manufacturing: 'EV Manufacturing',
  qc: 'Quality Control',
  sales: 'Sales Orders',
  telecalling: 'Telecalling & Leads',
  invoices: 'GST Invoices',
  accounts: 'Accounts & Ledgers',
  expenses: 'Expenses',
  payment_requests: 'Payment Requests',
  expense_categories: 'Expense Categories',
  dispatch: 'Vehicle Dispatch',
  gate_pass: 'Security Gate Pass',
  smart_card: 'Vehicle Smart Card',
  service: 'Service & Job Cards',
  warranty: 'Warranty & Claims',
  spare_parts: 'Spare Parts Counter',
  reports: 'MIS & GST Reports',
  audit_logs: 'Audit Logs',
  settings: 'System Settings',
};

export const RolesPage: React.FC<RolesPageProps> = ({ onNotify }) => {
  const { actor, profile } = useAuth();
  const canAdd = hasPermission(profile, 'roles', 'add');
  const canEdit = hasPermission(profile, 'roles', 'edit');
  const canExport = hasPermission(profile, 'roles', 'export');
  const canPrint = hasPermission(profile, 'roles', 'print');

  const [roles, setRoles] = useState<Role[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<Role | null>(null);
  const [viewingRole, setViewingRole] = useState<Role | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [isAdminRole, setIsAdminRole] = useState(false);
  const [status, setStatus] = useState<RecordStatus>('active');
  const [permissions, setPermissions] = useState<RolePermissionsMap>(
    buildPermissionsMap(),
  );

  const loadData = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    try {
      const rows = await listRoles(actor);
      setRoles(rows);
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setLoading(false);
    }
  }, [actor, onNotify]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openAdd = () => {
    setEditingRole(null);
    setCode('');
    setName('');
    setDescription('');
    setIsAdminRole(false);
    setStatus('active');
    setPermissions(buildPermissionsMap({ dashboard: { view: true } }));
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (r: Role) => {
    setEditingRole(r);
    setCode(r.code);
    setName(r.name);
    setDescription(r.description);
    setIsAdminRole(r.isAdminRole);
    setStatus(r.status);
    setPermissions(buildPermissionsMap(r.permissions));
    setFormError(null);
    setModalOpen(true);
  };

  const togglePerm = (mod: ModuleKey, act: PermissionAction) => {
    setPermissions((prev) => ({
      ...prev,
      [mod]: {
        ...prev[mod],
        [act]: !prev[mod][act],
      },
    }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actor) return;
    setFormError(null);

    if (!code.trim() || !name.trim()) {
      return setFormError('Role Code and Role Name are required.');
    }

    const duplicate = roles.find(
      (r) =>
        r.code.toUpperCase() === code.trim().toUpperCase() &&
        r.id !== editingRole?.id,
    );
    if (duplicate) {
      return setFormError(`Role code "${code.toUpperCase()}" already exists.`);
    }

    setSaving(true);
    try {
      await saveRole(
        actor,
        {
          code,
          name,
          description,
          isSystem: editingRole?.isSystem ?? false,
          isAdminRole,
          permissions,
          status,
        },
        editingRole?.id,
      );
      setModalOpen(false);
      onNotify(
        'success',
        editingRole
          ? `Role "${name}" permissions updated.`
          : `Role "${name}" created.`,
      );
      await loadData();
    } catch (err) {
      setFormError(extractFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleExport = async () => {
    exportToCsv(
      'novan-motors-roles.csv',
      [
        { key: 'code', label: 'Role Code' },
        { key: 'name', label: 'Role Name' },
        { key: 'isAdminRole', label: 'Full Admin' },
        { key: 'isSystem', label: 'System Role' },
        { key: 'status', label: 'Status' },
        { key: 'description', label: 'Description' },
      ],
      roles as unknown as Record<string, unknown>[],
    );
    if (actor) {
      await recordAuditEvent(actor, {
        module: 'roles',
        action: 'EXPORT',
        entityType: 'Role',
        summary: `Exported ${roles.length} RBAC roles to CSV`,
      });
    }
  };

  const columns: TableColumn<Role>[] = [
    {
      key: 'code',
      header: 'Role Code',
      render: (r) => (
        <span className="font-mono-tabular font-semibold text-slate-900">
          {r.code}
        </span>
      ),
    },
    {
      key: 'name',
      header: 'Role Name & Scope',
      render: (r) => (
        <div>
          <div className="font-medium text-slate-900">{r.name}</div>
          <div className="text-xs text-slate-500">
            {r.isAdminRole ? 'Full Administrative Control' : 'Module-Scoped Role'}
            {r.isSystem ? ' · System Standard' : ' · Custom Role'}
          </div>
        </div>
      ),
    },
    {
      key: 'description',
      header: 'Description',
      render: (r) => (
        <span className="text-xs text-slate-600 line-clamp-2 max-w-md">
          {r.description || '—'}
        </span>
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
      render: (r) => (
        <div className="inline-flex items-center justify-end gap-1.5 no-print">
          <button
            type="button"
            onClick={() => setViewingRole(r)}
            title="View Permission Matrix"
            className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md"
          >
            <Eye className="w-4 h-4" />
          </button>
          {canEdit && (
            <button
              type="button"
              onClick={() => openEdit(r)}
              title="Edit Role Permissions"
              className="p-1.5 text-slate-600 hover:text-[#7A0C1B] hover:bg-slate-100 rounded-md"
            >
              <Edit2 className="w-4 h-4" />
            </button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div id="print-roles-register" className="space-y-5">
      <PrintHeader title="Roles & Permissions Matrix" subtitle="Role-Based Access Control Configuration" />
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Roles & Permissions</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Configure role-based module permissions enforced on both client and server.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canExport && (
            <button
              type="button"
              onClick={() => void handleExport()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          )}
          {canPrint && (
            <PrintButton
              targetId="print-roles-register"
              documentTitle="NOVAN-Roles-Permissions-Matrix"
              label="Print"
              orientation="landscape"
              onNotify={onNotify}
            />
          )}
          {canAdd && (
            <button
              type="button"
              onClick={openAdd}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-lg"
            >
              <Plus className="w-4 h-4" />
              New Custom Role
            </button>
          )}
        </div>
      </div>

      <DataTable
        data={roles}
        columns={columns}
        keyExtractor={(r) => r.id}
        loading={loading}
        pageSize={15}
        searchPlaceholder="Search roles by name or code..."
        searchFilter={(r, q) =>
          [r.code, r.name, r.description].join(' ').toLowerCase().includes(q)
        }
      />

      {/* Add / Edit Role Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingRole ? `Edit Role: ${editingRole.name}` : 'Create Custom Role'}
        subtitle="Select View, Add, Edit, Delete, Approve, Print, and Export permissions per module."
        maxWidthClass="max-w-4xl"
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
              form="role-form"
              disabled={saving}
              className="px-4 py-2 text-sm font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-lg disabled:opacity-60"
            >
              {saving ? 'Saving...' : 'Save Role'}
            </button>
          </>
        }
      >
        <form id="role-form" onSubmit={(e) => void handleSave(e)} className="space-y-5">
          {formError && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Role Code *
              </label>
              <input
                type="text"
                required
                disabled={editingRole?.isSystem}
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                className="w-full px-3 py-2 text-sm font-mono-tabular uppercase border border-slate-300 rounded-lg disabled:bg-slate-50"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Role Name *
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Status
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as RecordStatus)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>

            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Description
              </label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <label className="sm:col-span-3 flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={isAdminRole}
                onChange={(e) => setIsAdminRole(e.target.checked)}
                className="rounded border-slate-300 text-[#7A0C1B] focus:ring-[#7A0C1B]"
              />
              <span className="text-sm font-medium text-slate-800">
                Grant full Administrator privileges across all modules & warehouses
              </span>
            </label>
          </div>

          <div className="border border-slate-200 rounded-lg overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="px-3 py-2.5 font-semibold">Module</th>
                  {PERMISSION_ACTIONS.map((act) => (
                    <th key={act} className="px-2.5 py-2.5 font-semibold text-center capitalize">
                      {act}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {MODULE_KEYS.map((mod) => (
                  <tr key={mod} className="hover:bg-slate-50">
                    <td className="px-3 py-2.5 font-medium text-slate-800 whitespace-nowrap">
                      {MODULE_LABELS[mod]}
                    </td>
                    {PERMISSION_ACTIONS.map((act) => (
                      <td key={act} className="px-2.5 py-2.5 text-center">
                        <input
                          type="checkbox"
                          disabled={isAdminRole}
                          checked={isAdminRole ? true : permissions[mod][act]}
                          onChange={() => togglePerm(mod, act)}
                          className="rounded border-slate-300 text-[#7A0C1B] focus:ring-[#7A0C1B]"
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </form>
      </Modal>

      {/* View Permission Matrix */}
      <Modal
        open={Boolean(viewingRole)}
        onClose={() => setViewingRole(null)}
        title={viewingRole ? `${viewingRole.name} (${viewingRole.code})` : 'Role Matrix'}
        subtitle={viewingRole?.description}
        maxWidthClass="max-w-3xl"
      >
        {viewingRole && (
          <div className="border border-slate-200 rounded-lg overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="px-3 py-2.5 font-semibold">Module</th>
                  {PERMISSION_ACTIONS.map((act) => (
                    <th key={act} className="px-2.5 py-2.5 font-semibold text-center capitalize">
                      {act}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {MODULE_KEYS.map((mod) => (
                  <tr key={mod}>
                    <td className="px-3 py-2 font-medium text-slate-800">
                      {MODULE_LABELS[mod]}
                    </td>
                    {PERMISSION_ACTIONS.map((act) => {
                      const allowed =
                        viewingRole.isAdminRole ||
                        Boolean(viewingRole.permissions?.[mod]?.[act]);
                      return (
                        <td key={act} className="px-2.5 py-2 text-center font-mono-tabular">
                          {allowed ? (
                            <span className="text-emerald-700 font-semibold">✓</span>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Modal>
    </div>
  );
};
