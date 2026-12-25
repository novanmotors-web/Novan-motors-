import type {
  ModuleKey,
  ModulePermissionSet,
  PermissionAction,
  Role,
  RolePermissionsMap,
  UserProfile,
} from '../types/erp.ts';

export const MODULE_KEYS: ModuleKey[] = [
  'dashboard',
  'company',
  'branches',
  'warehouses',
  'users',
  'roles',
  'products',
  'customers',
  'dealers',
  'suppliers',
  'employees',
  'purchase',
  'grn',
  'inventory',
  'transfers',
  'manufacturing',
  'bom',
  'qc',
  'sales',
  'invoices',
  'accounts',
  'dispatch',
  'gate_pass',
  'smart_card',
  'service',
  'warranty',
  'spare_parts',
  'imports',
  'transport',
  'expenses',
  'reports',
  'audit_logs',
  'settings',
  'vl_models',
  'colours',
  'batteries',
  'chargers',
  'dealer_ledger',
  'customer_ledger',
  'vendor_ledger',
  'payment_requests',
  'expense_categories',
  'telecalling',
];

export const PERMISSION_ACTIONS: PermissionAction[] = [
  'view',
  'add',
  'edit',
  'delete',
  'approve',
  'reject',
  'print',
  'export',
  'cancel',
  'post',
];

export function emptyPermissionSet(defaultVal = false): ModulePermissionSet {
  return {
    view: defaultVal,
    add: defaultVal,
    edit: defaultVal,
    delete: defaultVal,
    approve: defaultVal,
    reject: defaultVal,
    print: defaultVal,
    export: defaultVal,
    cancel: defaultVal,
    post: defaultVal,
  };
}

export function buildPermissionsMap(
  overrides: Partial<Record<ModuleKey, Partial<ModulePermissionSet>>> = {},
  defaultVal = false,
): RolePermissionsMap {
  const map = {} as RolePermissionsMap;
  for (const mod of MODULE_KEYS) {
    map[mod] = {
      ...emptyPermissionSet(defaultVal),
      ...(overrides[mod] ?? {}),
    };
  }
  return map;
}

export function fullAdminPermissions(): RolePermissionsMap {
  return buildPermissionsMap({}, true);
}

export function mergeRolePermissions(roles: Role[]): RolePermissionsMap {
  const merged = buildPermissionsMap({}, false);
  for (const role of roles) {
    if (role.status !== 'active') continue;
    if (role.isAdminRole) {
      return fullAdminPermissions();
    }
    for (const mod of MODULE_KEYS) {
      const rp = role.permissions?.[mod];
      if (!rp) continue;
      for (const act of PERMISSION_ACTIONS) {
        if (rp[act]) {
          merged[mod][act] = true;
        }
      }
    }
  }
  return merged;
}

export function hasPermission(
  user: UserProfile | null | undefined,
  module: ModuleKey,
  action: PermissionAction,
): boolean {
  if (!user || user.status !== 'active') return false;
  if (user.isAdmin) return true;
  return Boolean(user.modulePermissions?.[module]?.[action]);
}

/**
 * Checks a module permission, falling back to a legacy module permission only
 * when the user profile was saved before the new module key existed.
 */
export function hasModuleOrFallback(
  user: UserProfile | null | undefined,
  module: ModuleKey,
  fallbackModule: ModuleKey,
  action: PermissionAction,
): boolean {
  if (!user || user.status !== 'active') return false;
  if (user.isAdmin) return true;
  const perms = user.modulePermissions;
  if (perms && module in perms && perms[module]) {
    return Boolean(perms[module][action]);
  }
  return Boolean(perms?.[fallbackModule]?.[action]);
}

export function canAccessBranch(
  user: UserProfile | null | undefined,
  branchId: string,
): boolean {
  if (!user || user.status !== 'active') return false;
  if (user.isAdmin) return true;
  return user.branchIds.includes(branchId);
}

export function canAccessWarehouse(
  user: UserProfile | null | undefined,
  warehouseId: string,
): boolean {
  if (!user || user.status !== 'active') return false;
  if (user.isAdmin) return true;
  if (!warehouseId) return true;
  return user.warehouseIds.includes(warehouseId);
}

export const SUPER_ADMIN_EMAIL = 'novanmotors@gmail.com';
export const SUPER_ADMIN_ROLE_ID = 'role-super-admin';

/**
 * Strictly identifies an authenticated, active, unlocked Super Admin account.
 * Ordinary admins (role-admin / isAdmin without role-super-admin or isSuperAdmin) return false.
 */
export function isSuperAdminUser(user: UserProfile | null | undefined): boolean {
  if (!user || user.status !== 'active' || user.isLocked || user.isDeleted) return false;
  if (user.email?.toLowerCase() === SUPER_ADMIN_EMAIL) return true;
  return Boolean(
    user.isAdmin &&
      (user.isSuperAdmin === true || (user.roleIds ?? []).includes(SUPER_ADMIN_ROLE_ID)),
  );
}

export function isBootstrapSuperAdminEmail(email: string | null | undefined): boolean {
  return (email ?? '').trim().toLowerCase() === SUPER_ADMIN_EMAIL;
}

