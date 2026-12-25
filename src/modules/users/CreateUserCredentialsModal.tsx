import React, { useState } from 'react';
import { Eye, EyeOff, KeyRound } from 'lucide-react';
import { Modal } from '../../components/common/Modal.tsx';
import { fullAdminPermissions, mergeRolePermissions } from '../../lib/permissions.ts';
import { createUserWithCredentials } from '../../services/integrationService.ts';
import { ERP_DEPARTMENTS, type Branch, type Role, type UserProfile, type Warehouse } from '../../types/erp.ts';
import type { AuditActor } from '../../services/erpService.ts';
import { extractFriendlyError } from '../../lib/firebase.ts';

interface CreateUserCredentialsModalProps {
  open: boolean;
  onClose: () => void;
  actor: AuditActor | null;
  roles: Role[];
  branches: Branch[];
  warehouses: Warehouse[];
  existingUsers: UserProfile[];
  onCreated: () => Promise<void>;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

export const CreateUserCredentialsModal: React.FC<CreateUserCredentialsModalProps> = ({
  open,
  onClose,
  actor,
  roles,
  branches,
  warehouses,
  existingUsers,
  onCreated,
  onNotify,
}) => {
  const [displayName, setDisplayName] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [loginUserId, setLoginUserId] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [department, setDepartment] = useState<string>(ERP_DEPARTMENTS[0]);
  const [designation, setDesignation] = useState('');
  const [roleIds, setRoleIds] = useState<string[]>([]);
  const [branchIds, setBranchIds] = useState<string[]>([]);
  const [warehouseIds, setWarehouseIds] = useState<string[]>([]);
  const [status, setStatus] = useState<'active' | 'disabled'>('active');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggle = (list: string[], setter: React.Dispatch<React.SetStateAction<string[]>>, id: string) => {
    setter(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  };

  const reset = () => {
    setDisplayName('');
    setEmployeeId('');
    setLoginUserId('');
    setPassword('');
    setConfirmPassword('');
    setPhone('');
    setEmail('');
    setDepartment(ERP_DEPARTMENTS[0]);
    setDesignation('');
    setRoleIds([]);
    setBranchIds([]);
    setWarehouseIds([]);
    setStatus('active');
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actor) return;
    setError(null);
    if (roleIds.length === 0) {
      setError('Select at least one ERP Role to assign permissions.');
      return;
    }

    const selectedRoles = roles.filter((r) => roleIds.includes(r.id));
    const isAdmin = selectedRoles.some((r) => r.isAdminRole);
    const modulePermissions = isAdmin
      ? fullAdminPermissions()
      : mergeRolePermissions(selectedRoles);

    setSaving(true);
    try {
      const res = await createUserWithCredentials(
        actor,
        {
          displayName,
          employeeId,
          loginUserId,
          password,
          confirmPassword,
          phone,
          email,
          department,
          designation,
          isAdmin,
          roleIds,
          branchIds,
          warehouseIds,
          modulePermissions,
          status,
        },
        existingUsers,
      );
      onNotify(
        'success',
        `User "${res.loginUserId}" created in Firebase Auth. A verification link was sent to ${res.email} (required before first login).`,
      );
      reset();
      onClose();
      await onCreated();
    } catch (err) {
      const msg = extractFriendlyError(err);
      setError(msg);
      onNotify('error', msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        reset();
        onClose();
      }}
      title="Create User Login (User ID & Password)"
      subtitle="Passwords are sent directly to Firebase Authentication and are NEVER stored in Firestore or browser storage."
      maxWidthClass="max-w-3xl"
      footer={
        <>
          <button
            type="button"
            onClick={() => {
              reset();
              onClose();
            }}
            className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="create-cred-user-form"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-[#5B1026] hover:bg-[#460B1D] rounded-lg disabled:opacity-60"
          >
            <KeyRound className="w-4 h-4" />
            {saving ? 'Creating Account...' : 'Create User Account'}
          </button>
        </>
      }
    >
      <form id="create-cred-user-form" onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        {error && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
            {error}
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Employee Name *</label>
            <input
              type="text"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Employee ID</label>
            <input
              type="text"
              placeholder="e.g. EMP-014"
              value={employeeId}
              onChange={(e) => setEmployeeId(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Login User ID *</label>
            <input
              type="text"
              required
              placeholder="e.g. rahul_sales"
              value={loginUserId}
              onChange={(e) => setLoginUserId(e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, ''))}
              className="w-full px-3 py-2 text-sm font-mono-tabular border border-[#D4AF75] bg-[#FAF5F0]/40 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Password *</label>
            <div className="relative">
              <input
                type={showPass ? 'text' : 'password'}
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-3 py-2 pr-9 text-sm border border-slate-300 rounded-lg"
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-700"
              >
                {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Confirm Password *</label>
            <input
              type={showPass ? 'text' : 'password'}
              required
              minLength={6}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Email Address *</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Mobile Number</label>
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Department</label>
            <select
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              {ERP_DEPARTMENTS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Designation</label>
            <input
              type="text"
              value={designation}
              onChange={(e) => setDesignation(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Account Status</label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as 'active' | 'disabled')}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              <option value="active">Active</option>
              <option value="disabled">Disabled</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2">
          <div className="border border-slate-200 rounded-lg p-3 max-h-44 overflow-y-auto space-y-1.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Roles * ({roleIds.length})
            </div>
            {roles.map((r) => (
              <label key={r.id} className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={roleIds.includes(r.id)}
                  onChange={() => toggle(roleIds, setRoleIds, r.id)}
                />
                <span>{r.name}</span>
              </label>
            ))}
          </div>
          <div className="border border-slate-200 rounded-lg p-3 max-h-44 overflow-y-auto space-y-1.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Branches ({branchIds.length})
            </div>
            {branches.map((b) => (
              <label key={b.id} className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={branchIds.includes(b.id)}
                  onChange={() => toggle(branchIds, setBranchIds, b.id)}
                />
                <span>{b.code} · {b.name}</span>
              </label>
            ))}
          </div>
          <div className="border border-slate-200 rounded-lg p-3 max-h-44 overflow-y-auto space-y-1.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Warehouses ({warehouseIds.length})
            </div>
            {warehouses.map((w) => (
              <label key={w.id} className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={warehouseIds.includes(w.id)}
                  onChange={() => toggle(warehouseIds, setWarehouseIds, w.id)}
                />
                <span>{w.code} · {w.name}</span>
              </label>
            ))}
          </div>
        </div>
      </form>
    </Modal>
  );
};
