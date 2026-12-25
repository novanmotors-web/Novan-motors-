import React, { useMemo, useState } from 'react';
import {
  KeyRound,
  Lock,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  Trash2,
  Unlock,
  UserCog,
  UserPlus,
  UserX,
} from 'lucide-react';
import { Modal } from '../../components/common/Modal.tsx';
import {
  isBootstrapSuperAdminEmail,
  isSuperAdminUser,
  MODULE_KEYS,
  PERMISSION_ACTIONS,
} from '../../lib/permissions.ts';
import type { AuditActor } from '../../services/erpService.ts';
import {
  superAdminManageUser,
  toggleModulePermInMap,
} from '../../services/superAdminService.ts';
import type {
  Branch,
  LoginHistoryEntry,
  Role,
  RolePermissionsMap,
  UserProfile,
  Warehouse,
} from '../../types/erp.ts';
import type { NavRoute } from '../../components/layout/Sidebar.tsx';

interface SuperAdminUsersTabProps {
  actor: AuditActor;
  users: UserProfile[];
  roles: Role[];
  branches: Branch[];
  warehouses: Warehouse[];
  loginHistory: LoginHistoryEntry[];
  loading: boolean;
  onRefresh: () => void;
  onNavigate: (route: NavRoute, openCreate?: boolean) => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

function formatTs(ts: unknown): string {
  if (!ts) return '—';
  if (typeof ts === 'string') return ts.slice(0, 19).replace('T', ' ');
  if (typeof ts === 'object' && 'toDate' in ts && typeof (ts as { toDate: unknown }).toDate === 'function') {
    return (ts as { toDate: () => Date }).toDate().toISOString().slice(0, 19).replace('T', ' ');
  }
  return '—';
}

export const SuperAdminUsersTab: React.FC<SuperAdminUsersTabProps> = ({
  actor,
  users,
  roles,
  branches,
  warehouses,
  loginHistory,
  loading,
  onRefresh,
  onNavigate,
  onNotify,
}) => {
  const [subTab, setSubTab] = useState<'users' | 'logins'>('users');
  const [search, setSearch] = useState('');
  const [editUser, setEditUser] = useState<UserProfile | null>(null);
  const [draftName, setDraftName] = useState('');
  const [draftPhone, setDraftPhone] = useState('');
  const [draftDesignation, setDraftDesignation] = useState('');
  const [draftIsAdmin, setDraftIsAdmin] = useState(false);
  const [draftIsSuperAdmin, setDraftIsSuperAdmin] = useState(false);
  const [draftRoleIds, setDraftRoleIds] = useState<string[]>([]);
  const [draftBranchIds, setDraftBranchIds] = useState<string[]>([]);
  const [draftWarehouseIds, setDraftWarehouseIds] = useState<string[]>([]);
  const [draftPerms, setDraftPerms] = useState<RolePermissionsMap>({} as RolePermissionsMap);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const [quickAction, setQuickAction] = useState<{
    user: UserProfile;
    action: 'lock' | 'unlock' | 'disable' | 'enable' | 'soft_delete' | 'restore' | 'send_password_reset';
  } | null>(null);
  const [quickReason, setQuickReason] = useState('');

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (!q) return true;
      return `${u.displayName} ${u.email} ${u.designation} ${(u.roleIds ?? []).join(' ')}`.toLowerCase().includes(q);
    });
  }, [users, search]);

  const filteredLogins = useMemo(() => {
    const q = search.trim().toLowerCase();
    return loginHistory.filter((lh) => {
      if (!q) return true;
      return `${lh.userName} ${lh.userEmail} ${lh.eventType} ${lh.clientDeviceInfo}`.toLowerCase().includes(q);
    });
  }, [loginHistory, search]);

  const openEditor = (u: UserProfile) => {
    setEditUser(u);
    setDraftName(u.displayName || '');
    setDraftPhone(u.phone || '');
    setDraftDesignation(u.designation || '');
    setDraftIsAdmin(Boolean(u.isAdmin));
    setDraftIsSuperAdmin(Boolean(u.isSuperAdmin || (u.roleIds ?? []).includes('role-super-admin')));
    setDraftRoleIds([...(u.roleIds ?? [])]);
    setDraftBranchIds([...(u.branchIds ?? [])]);
    setDraftWarehouseIds([...(u.warehouseIds ?? [])]);
    setDraftPerms(JSON.parse(JSON.stringify(u.modulePermissions ?? {})));
    setReason('');
  };

  const toggleItem = (list: string[], id: string) =>
    list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

  const handleSaveUser = async () => {
    if (!editUser) return;
    if (!reason.trim()) {
      onNotify('error', 'Please enter a reason for updating user permissions/access.');
      return;
    }
    setBusy(true);
    try {
      const nextRoleIds = draftIsSuperAdmin && !draftRoleIds.includes('role-super-admin')
        ? [...draftRoleIds, 'role-super-admin']
        : !draftIsSuperAdmin
          ? draftRoleIds.filter((r) => r !== 'role-super-admin')
          : draftRoleIds;

      await superAdminManageUser(
        actor,
        users,
        editUser,
        'update_access',
        {
          displayName: draftName,
          phone: draftPhone,
          designation: draftDesignation,
          isAdmin: draftIsSuperAdmin ? true : draftIsAdmin,
          isSuperAdmin: draftIsSuperAdmin,
          roleIds: nextRoleIds,
          branchIds: draftBranchIds,
          warehouseIds: draftWarehouseIds,
          modulePermissions: draftPerms,
        },
        reason.trim(),
      );
      onNotify('success', `Updated access & permissions for ${editUser.displayName}.`);
      setEditUser(null);
      onRefresh();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to update user.');
    } finally {
      setBusy(false);
    }
  };

  const handleQuickAction = async () => {
    if (!quickAction) return;
    if (!quickReason.trim()) {
      onNotify('error', 'Reason is required for audit compliance.');
      return;
    }
    setBusy(true);
    try {
      await superAdminManageUser(
        actor,
        users,
        quickAction.user,
        quickAction.action,
        {},
        quickReason.trim(),
      );
      onNotify('success', `Completed ${quickAction.action.replace(/_/g, ' ')} for ${quickAction.user.displayName}.`);
      setQuickAction(null);
      setQuickReason('');
      onRefresh();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Action blocked.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 flex-wrap">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
            <button
              type="button"
              onClick={() => setSubTab('users')}
              className={`px-3 py-1 text-xs font-medium rounded-md ${
                subTab === 'users' ? 'bg-white text-[#812238] border border-slate-200' : 'text-slate-600'
              }`}
            >
              Accounts &amp; Permissions ({users.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('logins')}
              className={`px-3 py-1 text-xs font-medium rounded-md ${
                subTab === 'logins' ? 'bg-white text-[#812238] border border-slate-200' : 'text-slate-600'
              }`}
            >
              Login History ({loginHistory.length})
            </button>
          </div>
          <div className="relative min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={subTab === 'users' ? 'Search user, email, role...' : 'Search login event, device...'}
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-300 focus:outline-none focus:border-[#812238]"
            />
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('users', true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#812238] text-white hover:bg-[#6A1B2E]"
          >
            <UserPlus className="w-3.5 h-3.5" />
            Create User / Credentials
          </button>
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 hover:bg-slate-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {subTab === 'users' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#812238] text-white text-[11px] uppercase tracking-wider">
                  <th className="py-2.5 px-3 font-semibold">User</th>
                  <th className="py-2.5 px-3 font-semibold">Authority Tier</th>
                  <th className="py-2.5 px-3 font-semibold">Access Scope</th>
                  <th className="py-2.5 px-3 font-semibold">State</th>
                  <th className="py-2.5 px-3 font-semibold">Last Login</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Controls</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredUsers.map((u) => {
                  const isBoot = isBootstrapSuperAdminEmail(u.email);
                  const isSA = isSuperAdminUser(u);
                  return (
                    <tr key={u.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                          {u.displayName}
                          {isBoot && <Shield className="w-3.5 h-3.5 text-[#812238]" />}
                        </div>
                        <div className="text-[11px] text-slate-500">{u.email}</div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-slate-800">
                          {isBoot
                            ? 'Primary Super Admin'
                            : isSA
                              ? 'Super Admin'
                              : u.isAdmin
                                ? 'Admin (Standard)'
                                : 'Department User'}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {(u.roleIds ?? []).length} role(s)
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 font-mono-tabular">
                        {(u.branchIds ?? []).length} Branch · {(u.warehouseIds ?? []).length} Warehouse
                      </td>
                      <td className="py-2.5 px-3">
                        <span className={`font-semibold ${
                          u.isDeleted
                            ? 'text-red-700'
                            : u.isLocked
                              ? 'text-amber-700'
                              : u.status === 'active'
                                ? 'text-emerald-700'
                                : 'text-slate-500'
                        }`}>
                          {u.isDeleted ? 'Deleted' : u.isLocked ? 'Locked' : u.status === 'active' ? 'Active' : 'Disabled'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-mono-tabular text-slate-600 whitespace-nowrap">
                        {formatTs(u.lastLoginAt)}
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditor(u)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-slate-300 hover:bg-slate-50"
                            title="Edit roles & module permissions"
                          >
                            <UserCog className="w-3 h-3" />
                            Access
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setQuickAction({ user: u, action: 'send_password_reset' });
                              setQuickReason('Super Admin password reset request');
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-slate-300 hover:bg-slate-50"
                            title="Send password reset email"
                          >
                            <KeyRound className="w-3 h-3" />
                            Reset
                          </button>
                          <button
                            type="button"
                            disabled={isBoot && !u.isLocked}
                            onClick={() => {
                              setQuickAction({ user: u, action: u.isLocked ? 'unlock' : 'lock' });
                              setQuickReason('');
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 disabled:opacity-40"
                            title={u.isLocked ? 'Unlock account' : 'Lock account'}
                          >
                            {u.isLocked ? <Unlock className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
                          </button>
                          {!u.isDeleted ? (
                            <>
                              <button
                                type="button"
                                disabled={isBoot && u.status === 'active'}
                                onClick={() => {
                                  setQuickAction({
                                    user: u,
                                    action: u.status === 'active' ? 'disable' : 'enable',
                                  });
                                  setQuickReason('');
                                }}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-slate-300 hover:bg-slate-50 disabled:opacity-40"
                                title={u.status === 'active' ? 'Deactivate user' : 'Reactivate user'}
                              >
                                <UserX className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                disabled={isBoot}
                                onClick={() => {
                                  setQuickAction({ user: u, action: 'soft_delete' });
                                  setQuickReason('');
                                }}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-red-300 text-red-700 hover:bg-red-50 disabled:opacity-40"
                                title="Delete user (soft delete)"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setQuickAction({ user: u, action: 'restore' });
                                setQuickReason('Restored user account');
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                            >
                              <RotateCcw className="w-3 h-3" />
                              Restore
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#812238] text-white text-[11px] uppercase tracking-wider">
                  <th className="py-2.5 px-3 font-semibold">Timestamp</th>
                  <th className="py-2.5 px-3 font-semibold">User</th>
                  <th className="py-2.5 px-3 font-semibold">Event</th>
                  <th className="py-2.5 px-3 font-semibold">Auth Provider</th>
                  <th className="py-2.5 px-3 font-semibold">Device / Browser</th>
                  <th className="py-2.5 px-3 font-semibold">Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredLogins.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-500">
                      No login history events recorded yet.
                    </td>
                  </tr>
                ) : (
                  filteredLogins.map((lh) => (
                    <tr key={lh.id} className="hover:bg-slate-50/70">
                      <td className="py-2 px-3 font-mono-tabular text-slate-700 whitespace-nowrap">
                        {formatTs(lh.createdAt)}
                      </td>
                      <td className="py-2 px-3">
                        <div className="font-semibold text-slate-900">{lh.userName}</div>
                        <div className="text-[11px] text-slate-500">{lh.userEmail}</div>
                      </td>
                      <td className="py-2 px-3 font-semibold">
                        <span className={
                          lh.eventType === 'LOGIN'
                            ? 'text-emerald-700'
                            : lh.eventType === 'LOGOUT'
                              ? 'text-slate-600'
                              : 'text-red-700'
                        }>
                          {lh.eventType}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-slate-700">{lh.authProvider}</td>
                      <td className="py-2 px-3 font-mono-tabular text-[11px] text-slate-600">
                        {lh.clientDeviceInfo || '—'}
                      </td>
                      <td className="py-2 px-3 text-slate-600">—</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* User Access & Module Permission Matrix Editor */}
      <Modal
        open={Boolean(editUser)}
        onClose={() => setEditUser(null)}
        title={editUser ? `Edit Access & Permissions · ${editUser.displayName}` : ''}
        subtitle={editUser?.email}
        maxWidthClass="max-w-4xl"
        footer={
          <>
            <button
              type="button"
              onClick={() => setEditUser(null)}
              className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 text-slate-700"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy || !reason.trim()}
              onClick={() => void handleSaveUser()}
              className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-[#812238] text-white hover:bg-[#6A1B2E] disabled:opacity-40"
            >
              {busy ? 'Saving...' : 'Save User Access'}
            </button>
          </>
        }
      >
        {editUser && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Display Name</label>
                <input
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Phone</label>
                <input
                  value={draftPhone}
                  onChange={(e) => setDraftPhone(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Designation</label>
                <input
                  value={draftDesignation}
                  onChange={(e) => setDraftDesignation(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-6 p-3 rounded-lg bg-slate-50 border border-slate-200">
              <label className="inline-flex items-center gap-2 font-medium text-slate-800">
                <input
                  type="checkbox"
                  checked={draftIsAdmin}
                  onChange={(e) => setDraftIsAdmin(e.target.checked)}
                />
                Standard Admin Flag (`isAdmin`)
              </label>
              <label className="inline-flex items-center gap-2 font-semibold text-[#812238]">
                <input
                  type="checkbox"
                  disabled={isBootstrapSuperAdminEmail(editUser.email)}
                  checked={draftIsSuperAdmin}
                  onChange={(e) => {
                    setDraftIsSuperAdmin(e.target.checked);
                    if (e.target.checked) setDraftIsAdmin(true);
                  }}
                />
                Unrestricted Super Admin Authority
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="border border-slate-200 rounded-lg p-2.5 max-h-40 overflow-y-auto">
                <div className="font-semibold text-slate-800 mb-1.5">Assigned Roles</div>
                {roles.map((r) => (
                  <label key={r.id} className="flex items-center gap-2 py-0.5 text-slate-700">
                    <input
                      type="checkbox"
                      checked={draftRoleIds.includes(r.id)}
                      onChange={() => setDraftRoleIds((prev) => toggleItem(prev, r.id))}
                    />
                    {r.name}
                  </label>
                ))}
              </div>
              <div className="border border-slate-200 rounded-lg p-2.5 max-h-40 overflow-y-auto">
                <div className="font-semibold text-slate-800 mb-1.5">Branch Access</div>
                {branches.map((b) => (
                  <label key={b.id} className="flex items-center gap-2 py-0.5 text-slate-700">
                    <input
                      type="checkbox"
                      checked={draftBranchIds.includes(b.id)}
                      onChange={() => setDraftBranchIds((prev) => toggleItem(prev, b.id))}
                    />
                    {b.name}
                  </label>
                ))}
              </div>
              <div className="border border-slate-200 rounded-lg p-2.5 max-h-40 overflow-y-auto">
                <div className="font-semibold text-slate-800 mb-1.5">Warehouse Access</div>
                {warehouses.map((w) => (
                  <label key={w.id} className="flex items-center gap-2 py-0.5 text-slate-700">
                    <input
                      type="checkbox"
                      checked={draftWarehouseIds.includes(w.id)}
                      onChange={() => setDraftWarehouseIds((prev) => toggleItem(prev, w.id))}
                    />
                    {w.name}
                  </label>
                ))}
              </div>
            </div>

            <div className="border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-3 py-1.5 bg-slate-100 border-b border-slate-200 font-semibold text-slate-800">
                Module-Wise Permissions Matrix
              </div>
              <div className="max-h-56 overflow-auto">
                <table className="w-full text-left border-collapse text-[11px]">
                  <thead className="bg-slate-50 sticky top-0">
                    <tr>
                      <th className="py-1.5 px-2 font-semibold text-slate-700">Module</th>
                      {PERMISSION_ACTIONS.map((a) => (
                        <th key={a} className="py-1.5 px-1.5 text-center font-semibold text-slate-600 uppercase">
                          {a.slice(0, 4)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {MODULE_KEYS.map((mod) => (
                      <tr key={mod} className="hover:bg-slate-50">
                        <td className="py-1 px-2 font-medium text-slate-800 whitespace-nowrap">{mod}</td>
                        {PERMISSION_ACTIONS.map((act) => (
                          <td key={act} className="py-1 px-1.5 text-center">
                            <input
                              type="checkbox"
                              checked={Boolean(draftPerms[mod]?.[act])}
                              onChange={(e) =>
                                setDraftPerms((prev) => toggleModulePermInMap(prev, mod, act, e.target.checked))
                              }
                            />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div>
              <label className="block font-semibold text-slate-800 mb-1">
                Audit Reason <span className="text-red-600">*</span>
              </label>
              <input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Reason for role/permission modification..."
                className="w-full px-3 py-2 rounded-lg border border-slate-300"
              />
            </div>
          </div>
        )}
      </Modal>

      {/* Quick User Action Modal */}
      <Modal
        open={Boolean(quickAction)}
        onClose={() => setQuickAction(null)}
        title={quickAction ? `Confirm ${quickAction.action.replace(/_/g, ' ')}` : ''}
        subtitle={quickAction ? `${quickAction.user.displayName} (${quickAction.user.email})` : ''}
        maxWidthClass="max-w-md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setQuickAction(null)}
              className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 text-slate-700"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy || !quickReason.trim()}
              onClick={() => void handleQuickAction()}
              className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-[#812238] text-white hover:bg-[#6A1B2E] disabled:opacity-40"
            >
              {busy ? 'Processing...' : 'Confirm'}
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <p className="text-slate-600">
            This action is logged immutably and enforced by backend security rules.
          </p>
          <div>
            <label className="block font-semibold text-slate-800 mb-1">
              Reason <span className="text-red-600">*</span>
            </label>
            <input
              value={quickReason}
              onChange={(e) => setQuickReason(e.target.value)}
              placeholder="Enter mandatory audit reason..."
              className="w-full px-3 py-2 rounded-lg border border-slate-300"
            />
          </div>
        </div>
      </Modal>
    </div>
  );
};
