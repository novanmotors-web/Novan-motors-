import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Edit2, Download, Ban, KeyRound, Printer, UserPlus } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { extractFriendlyError } from '../../lib/firebase.ts';
import {
  fullAdminPermissions,
  hasPermission,
  mergeRolePermissions,
} from '../../lib/permissions.ts';
import { exportToCsv } from '../../lib/exportUtils.ts';
import { validateEmail } from '../../lib/validators.ts';
import {
  createUserInvite,
  listBranches,
  listRoles,
  listUserInvites,
  listUsers,
  listWarehouses,
  recordAuditEvent,
  revokeInvite,
  updateUserAccess,
} from '../../services/erpService.ts';
import { syncLoginUserMapStatus } from '../../services/integrationService.ts';
import { CreateUserCredentialsModal } from './CreateUserCredentialsModal.tsx';
import type {
  Branch,
  Role,
  UserInvite,
  UserProfile,
  Warehouse,
} from '../../types/erp.ts';
import { DataTable, type TableColumn } from '../../components/common/DataTable.tsx';
import { ConfirmDialog, Modal } from '../../components/common/Modal.tsx';
import { PrintButton } from '../../components/common/PrintButton.tsx';
import { PrintHeader } from '../../components/common/PrintHeader.tsx';
import { StatusBadge } from '../../components/common/StatusBadge.tsx';

interface UsersPageProps {
  onNotify: (type: 'success' | 'error', text: string) => void;
  openInviteOnMount?: boolean;
  onConsumeInviteFlag?: () => void;
}

export const UsersPage: React.FC<UsersPageProps> = ({
  onNotify,
  openInviteOnMount,
  onConsumeInviteFlag,
}) => {
  const { actor, profile } = useAuth();
  const canAdd = hasPermission(profile, 'users', 'add');
  const canEdit = hasPermission(profile, 'users', 'edit');
  const canExport = hasPermission(profile, 'users', 'export');
  const canPrint = hasPermission(profile, 'users', 'print');

  const [users, setUsers] = useState<UserProfile[]>([]);
  const [invites, setInvites] = useState<UserInvite[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'users' | 'invites'>('users');

  const [inviteModalOpen, setInviteModalOpen] = useState(false);
  const [credModalOpen, setCredModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserProfile | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<UserInvite | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Form fields
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [phone, setPhone] = useState('');
  const [designation, setDesignation] = useState('');
  const [roleIds, setRoleIds] = useState<string[]>([]);
  const [branchIds, setBranchIds] = useState<string[]>([]);
  const [warehouseIds, setWarehouseIds] = useState<string[]>([]);
  const [userStatus, setUserStatus] = useState<'active' | 'disabled'>('active');

  const loadData = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    try {
      const [uRows, iRows, rRows, bRows, wRows] = await Promise.all([
        listUsers(actor),
        listUserInvites(actor),
        listRoles(actor),
        listBranches(actor),
        listWarehouses(actor),
      ]);
      setUsers(uRows);
      setInvites(iRows);
      setRoles(rRows);
      setBranches(bRows);
      setWarehouses(wRows);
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
    if (openInviteOnMount && canAdd && !loading) {
      openInviteModal();
      onConsumeInviteFlag?.();
    }
  }, [openInviteOnMount, canAdd, loading, onConsumeInviteFlag]);

  const roleMap = useMemo(() => {
    const m = new Map<string, Role>();
    for (const r of roles) m.set(r.id, r);
    return m;
  }, [roles]);

  const openInviteModal = () => {
    setEditingUser(null);
    setEmail('');
    setDisplayName('');
    setPhone('');
    setDesignation('');
    setRoleIds([]);
    setBranchIds([]);
    setWarehouseIds([]);
    setUserStatus('active');
    setFormError(null);
    setInviteModalOpen(true);
  };

  const openEditUser = (u: UserProfile) => {
    setEditingUser(u);
    setEmail(u.email);
    setDisplayName(u.displayName);
    setPhone(u.phone);
    setDesignation(u.designation);
    setRoleIds(u.roleIds);
    setBranchIds(u.branchIds);
    setWarehouseIds(u.warehouseIds);
    setUserStatus(u.status);
    setFormError(null);
    setInviteModalOpen(true);
  };

  const toggleSelection = (
    list: string[],
    setter: React.Dispatch<React.SetStateAction<string[]>>,
    id: string,
  ) => {
    setter(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actor) return;
    setFormError(null);

    if (!displayName.trim()) {
      return setFormError('Full name is required.');
    }
    if (!editingUser && !validateEmail(email)) {
      return setFormError('Valid Google account email is required.');
    }
    if (roleIds.length === 0) {
      return setFormError('Assign at least one ERP role.');
    }

    const selectedRoles = roleIds
      .map((id) => roleMap.get(id))
      .filter((r): r is Role => Boolean(r));
    const isAdmin = selectedRoles.some((r) => r.isAdminRole);
    const modulePermissions = isAdmin
      ? fullAdminPermissions()
      : mergeRolePermissions(selectedRoles);

    setSaving(true);
    try {
      if (editingUser) {
        await updateUserAccess(actor, editingUser.uid, {
          displayName,
          phone,
          designation,
          isAdmin,
          roleIds,
          branchIds,
          warehouseIds,
          modulePermissions,
          status: userStatus,
        });
        await syncLoginUserMapStatus(actor, editingUser.loginUserId, userStatus);
        onNotify('success', `Updated access controls for ${displayName}.`);
      } else {
        const normalizedEmail = email.trim().toLowerCase();
        if (users.some((u) => u.email.toLowerCase() === normalizedEmail)) {
          setSaving(false);
          return setFormError('A user with this email already exists.');
        }
        await createUserInvite(actor, {
          email: normalizedEmail,
          displayName,
          phone,
          designation,
          isAdmin,
          roleIds,
          branchIds,
          warehouseIds,
          modulePermissions,
        });
        onNotify(
          'success',
          `Invitation created for ${normalizedEmail}. They can now sign in with Google.`,
        );
        setActiveTab('invites');
      }
      setInviteModalOpen(false);
      await loadData();
    } catch (err) {
      setFormError(extractFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleRevokeInvite = async () => {
    if (!actor || !revokeTarget) return;
    setSaving(true);
    try {
      await revokeInvite(actor, revokeTarget);
      onNotify('success', `Invitation for ${revokeTarget.email} revoked.`);
      setRevokeTarget(null);
      await loadData();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleExport = async () => {
    exportToCsv(
      'novan-motors-users.csv',
      [
        { key: 'displayName', label: 'Name' },
        { key: 'email', label: 'Email' },
        { key: 'designation', label: 'Designation' },
        { key: 'isAdmin', label: 'Admin' },
        { key: 'status', label: 'Status' },
      ],
      users as unknown as Record<string, unknown>[],
    );
    if (actor) {
      await recordAuditEvent(actor, {
        module: 'users',
        action: 'EXPORT',
        entityType: 'UserProfile',
        summary: `Exported ${users.length} user profiles to CSV`,
      });
    }
  };

  const userColumns: TableColumn<UserProfile>[] = [
    {
      key: 'name',
      header: 'User & Login ID',
      render: (u) => (
        <div>
          <div className="font-medium text-slate-900">
            {u.displayName}
            {u.employeeId && (
              <span className="ml-1.5 text-[10px] font-mono-tabular px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                {u.employeeId}
              </span>
            )}
          </div>
          <div className="text-xs text-slate-500 font-mono-tabular">{u.email}</div>
          <div className="flex flex-wrap gap-1.5 mt-0.5">
            {u.loginUserId && (
              <span className="text-[10px] font-mono-tabular font-semibold text-[#5B1026] bg-[#FAF5F0] border border-[#D4AF75]/70 px-1.5 py-0.5 rounded">
                ID: {u.loginUserId}
              </span>
            )}
            {u.department && (
              <span className="text-[10px] text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded">
                {u.department}
              </span>
            )}
          </div>
        </div>
      ),
    },
    {
      key: 'roles',
      header: 'Assigned Roles',
      render: (u) => (
        <div className="text-xs text-slate-700">
          {u.roleIds
            .map((id) => roleMap.get(id)?.name ?? id)
            .join(', ') || '—'}
        </div>
      ),
    },
    {
      key: 'scope',
      header: 'Branch & Warehouse Scope',
      render: (u) => (
        <div className="text-xs text-slate-600 tabular-nums">
          {u.isAdmin
            ? 'All Branches · All Warehouses'
            : `${u.branchIds.length} Branch(es) · ${u.warehouseIds.length} Warehouse(s)`}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (u) => <StatusBadge status={u.status} />,
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (u) =>
        canEdit ? (
          <button
            type="button"
            onClick={() => openEditUser(u)}
            title="Edit User Roles & Access"
            className="p-1.5 text-slate-600 hover:text-[#7A0C1B] hover:bg-slate-100 rounded-md"
          >
            <Edit2 className="w-4 h-4" />
          </button>
        ) : null,
    },
  ];

  const inviteColumns: TableColumn<UserInvite>[] = [
    {
      key: 'email',
      header: 'Invited User',
      render: (inv) => (
        <div>
          <div className="font-medium text-slate-900">{inv.displayName}</div>
          <div className="text-xs text-slate-500 font-mono-tabular">{inv.email}</div>
        </div>
      ),
    },
    {
      key: 'roles',
      header: 'Assigned Roles',
      render: (inv) => (
        <span className="text-xs text-slate-700">
          {inv.roleIds.map((id) => roleMap.get(id)?.name ?? id).join(', ')}
        </span>
      ),
    },
    {
      key: 'scope',
      header: 'Warehouse Access',
      render: (inv) => (
        <span className="text-xs text-slate-600 tabular-nums">
          {inv.isAdmin
            ? 'Unrestricted (Admin)'
            : `${inv.branchIds.length} Branch(es) · ${inv.warehouseIds.length} Warehouse(s)`}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Invite Status',
      render: (inv) => <StatusBadge status={inv.status} />,
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (inv) =>
        canEdit && inv.status === 'pending' ? (
          <button
            type="button"
            onClick={() => setRevokeTarget(inv)}
            title="Revoke Invite"
            className="p-1.5 text-slate-600 hover:text-red-700 hover:bg-slate-100 rounded-md"
          >
            <Ban className="w-4 h-4" />
          </button>
        ) : null,
    },
  ];

  return (
    <div id="print-users-register" className="space-y-5">
      <PrintHeader
        title={activeTab === 'users' ? 'User Access Directory' : 'Pending User Invitations'}
        subtitle="ERP Personnel, Roles & Branch Isolation"
      />
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div>
          <h1 className="text-xl font-bold text-slate-900">User Management</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Provision ERP personnel, assign multiple roles, and enforce branch & warehouse isolation.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canPrint && (
            <PrintButton
              targetId="print-users-register"
              documentTitle="NOVAN-User-Access-Directory"
              label="Print"
              orientation="landscape"
              onNotify={onNotify}
            />
          )}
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
          {canAdd && (
            <>
              <button
                type="button"
                onClick={() => setCredModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#5B1026] bg-[#FAF5F0] border border-[#D4AF75] hover:bg-[#F5EBD6] rounded-lg"
              >
                <KeyRound className="w-4 h-4" />
                Create User ID & Password
              </button>
              <button
                type="button"
                onClick={openInviteModal}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-lg"
              >
                <UserPlus className="w-4 h-4" />
                Invite User
              </button>
            </>
          )}
        </div>
      </div>

      {/* Tab Switcher */}
      <div className="flex items-center gap-1 bg-slate-200/70 p-1 rounded-lg w-fit no-print">
        <button
          type="button"
          onClick={() => setActiveTab('users')}
          className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors ${
            activeTab === 'users'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Active Users ({users.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('invites')}
          className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors ${
            activeTab === 'invites'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          User Invitations ({invites.length})
        </button>
      </div>

      {activeTab === 'users' ? (
        <DataTable
          data={users}
          columns={userColumns}
          keyExtractor={(u) => u.uid}
          loading={loading}
          searchPlaceholder="Search users by name or email..."
          searchFilter={(u, q) =>
            [u.displayName, u.email, u.designation].join(' ').toLowerCase().includes(q)
          }
          emptyTitle="No active users found"
          emptyDescription="Invite team members by Google email and assign their roles and warehouses."
        />
      ) : (
        <DataTable
          data={invites}
          columns={inviteColumns}
          keyExtractor={(i) => i.id}
          loading={loading}
          searchPlaceholder="Search invitations by email or name..."
          searchFilter={(i, q) =>
            [i.displayName, i.email].join(' ').toLowerCase().includes(q)
          }
          emptyTitle="No invitations issued"
          emptyDescription="Invite team members so they can activate their ERP account on first Google Sign-In."
          emptyAction={
            canAdd ? (
              <button
                type="button"
                onClick={openInviteModal}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-lg"
              >
                <Plus className="w-4 h-4" />
                Invite First User
              </button>
            ) : undefined
          }
        />
      )}

      {/* Invite / Edit User Modal */}
      <Modal
        open={inviteModalOpen}
        onClose={() => setInviteModalOpen(false)}
        title={editingUser ? `Edit Access: ${editingUser.displayName}` : 'Invite ERP User'}
        subtitle="Assigned roles and warehouse IDs are enforced server-side via Firestore security rules."
        maxWidthClass="max-w-3xl"
        footer={
          <>
            <button
              type="button"
              onClick={() => setInviteModalOpen(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="user-access-form"
              disabled={saving}
              className="px-4 py-2 text-sm font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-lg disabled:opacity-60"
            >
              {saving ? 'Saving...' : editingUser ? 'Save User Access' : 'Send ERP Invitation'}
            </button>
          </>
        }
      >
        <form id="user-access-form" onSubmit={(e) => void handleSubmit(e)} className="space-y-5">
          {formError && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Google Account Email *
              </label>
              <input
                type="email"
                required
                disabled={Boolean(editingUser)}
                placeholder="staff.member@gmail.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg disabled:bg-slate-50"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Full Name *
              </label>
              <input
                type="text"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Designation
              </label>
              <input
                type="text"
                placeholder="e.g. Store Supervisor"
                value={designation}
                onChange={(e) => setDesignation(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Phone
              </label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-lg"
              />
            </div>

            {editingUser && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Account Status
                </label>
                <select
                  value={userStatus}
                  onChange={(e) =>
                    setUserStatus(e.target.value as 'active' | 'disabled')
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="active">Active</option>
                  <option value="disabled">Disabled</option>
                </select>
              </div>
            )}
          </div>

          {/* Multi-Role Assignment */}
          <div>
            <div className="text-xs font-semibold text-slate-700 mb-2">
              Assign Roles * (Permissions combine across selected roles)
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {roles
                .filter((r) => r.status === 'active')
                .map((r) => (
                  <label
                    key={r.id}
                    className={`flex items-center gap-2 p-2.5 border rounded-lg cursor-pointer text-xs ${
                      roleIds.includes(r.id)
                        ? 'border-[#7A0C1B] bg-[#7A0C1B]/5 text-slate-900 font-medium'
                        : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={roleIds.includes(r.id)}
                      onChange={() => toggleSelection(roleIds, setRoleIds, r.id)}
                      className="rounded border-slate-300 text-[#7A0C1B] focus:ring-[#7A0C1B]"
                    />
                    <span className="truncate">{r.name}</span>
                  </label>
                ))}
            </div>
          </div>

          {/* Branch & Warehouse Isolation */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <div className="text-xs font-semibold text-slate-700 mb-2">
                Authorized Branches ({branchIds.length})
              </div>
              <div className="border border-slate-200 rounded-lg p-2.5 max-h-40 overflow-y-auto space-y-1.5">
                {branches.length === 0 ? (
                  <p className="text-xs text-slate-400">No branches created yet.</p>
                ) : (
                  branches.map((b) => (
                    <label
                      key={b.id}
                      className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={branchIds.includes(b.id)}
                        onChange={() => toggleSelection(branchIds, setBranchIds, b.id)}
                        className="rounded border-slate-300 text-[#7A0C1B]"
                      />
                      <span>
                        {b.code} · {b.name}
                      </span>
                    </label>
                  ))
                )}
              </div>
            </div>

            <div>
              <div className="text-xs font-semibold text-slate-700 mb-2">
                Authorized Warehouses ({warehouseIds.length})
              </div>
              <div className="border border-slate-200 rounded-lg p-2.5 max-h-40 overflow-y-auto space-y-1.5">
                {warehouses.length === 0 ? (
                  <p className="text-xs text-slate-400">No warehouses created yet.</p>
                ) : (
                  warehouses.map((w) => (
                    <label
                      key={w.id}
                      className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={warehouseIds.includes(w.id)}
                        onChange={() =>
                          toggleSelection(warehouseIds, setWarehouseIds, w.id)
                        }
                        className="rounded border-slate-300 text-[#7A0C1B]"
                      />
                      <span>
                        {w.code} · {w.name}
                      </span>
                    </label>
                  ))
                )}
              </div>
            </div>
          </div>
        </form>
      </Modal>

      <CreateUserCredentialsModal
        open={credModalOpen}
        onClose={() => setCredModalOpen(false)}
        actor={actor}
        roles={roles}
        branches={branches}
        warehouses={warehouses}
        existingUsers={users}
        onCreated={loadData}
        onNotify={onNotify}
      />

      <ConfirmDialog
        open={Boolean(revokeTarget)}
        onClose={() => setRevokeTarget(null)}
        onConfirm={() => void handleRevokeInvite()}
        loading={saving}
        variant="danger"
        title="Revoke User Invitation"
        confirmLabel="Revoke Invite"
        message={`Revoke pending ERP invitation for ${revokeTarget?.email}?`}
      />
    </div>
  );
};
