import { describe, expect, it } from 'vitest';
import {
  buildPermissionsMap,
  canAccessBranch,
  canAccessWarehouse,
  fullAdminPermissions,
  hasPermission,
  mergeRolePermissions,
} from '../src/lib/permissions.ts';
import type { Role, UserProfile } from '../src/types/erp.ts';

function makeRole(id: string, isAdminRole: boolean, overrides: Parameters<typeof buildPermissionsMap>[0]): Role {
  return {
    id,
    companyId: 'novan-motors-main',
    code: id.toUpperCase(),
    name: id,
    description: '',
    isSystem: true,
    isAdminRole,
    permissions: buildPermissionsMap(overrides),
    status: 'active',
    createdBy: 'u1',
    updatedBy: 'u1',
  };
}

describe('RBAC Permissions & Isolation', () => {
  it('merges permissions across multiple roles without elevating admin', () => {
    const storeRole = makeRole('store', false, {
      warehouses: { view: true, edit: true },
      products: { view: true, add: true },
    });
    const salesRole = makeRole('sales', false, {
      products: { view: true, print: true, export: true },
    });

    const merged = mergeRolePermissions([storeRole, salesRole]);
    expect(merged.warehouses.view).toBe(true);
    expect(merged.warehouses.edit).toBe(true);
    expect(merged.warehouses.delete).toBe(false);
    expect(merged.products.add).toBe(true);
    expect(merged.products.print).toBe(true);
    expect(merged.products.export).toBe(true);
    expect(merged.users.view).toBe(false);
  });

  it('denies all permissions for disabled users', () => {
    const disabledAdmin: UserProfile = {
      id: 'u2',
      uid: 'u2',
      companyId: 'novan-motors-main',
      displayName: 'Disabled Admin',
      email: 'disabled@example.com',
      phone: '',
      designation: 'Admin',
      isAdmin: true,
      roleIds: ['role-admin'],
      branchIds: [],
      warehouseIds: [],
      modulePermissions: fullAdminPermissions(),
      preferredLanguage: 'en',
      status: 'disabled',
      createdBy: 'u1',
      updatedBy: 'u1',
    };

    expect(hasPermission(disabledAdmin, 'company', 'edit')).toBe(false);
    expect(canAccessBranch(disabledAdmin, 'br-1')).toBe(false);
    expect(canAccessWarehouse(disabledAdmin, 'wh-1')).toBe(false);
  });

  it('enforces branch and warehouse isolation for non-admin users', () => {
    const storeUser: UserProfile = {
      id: 'u3',
      uid: 'u3',
      companyId: 'novan-motors-main',
      displayName: 'Store Keeper',
      email: 'store@example.com',
      phone: '',
      designation: 'Store Keeper',
      isAdmin: false,
      roleIds: ['role-store'],
      branchIds: ['br-kol-1'],
      warehouseIds: ['wh-kol-main'],
      modulePermissions: buildPermissionsMap({
        warehouses: { view: true },
        products: { view: true, add: true },
      }),
      preferredLanguage: 'en',
      status: 'active',
      createdBy: 'u1',
      updatedBy: 'u1',
    };

    expect(canAccessBranch(storeUser, 'br-kol-1')).toBe(true);
    expect(canAccessBranch(storeUser, 'br-del-2')).toBe(false);
    expect(canAccessWarehouse(storeUser, 'wh-kol-main')).toBe(true);
    expect(canAccessWarehouse(storeUser, 'wh-del-2')).toBe(false);
    // Global company-wide catalog items (empty warehouseId) remain accessible
    expect(canAccessWarehouse(storeUser, '')).toBe(true);
    expect(hasPermission(storeUser, 'products', 'add')).toBe(true);
    expect(hasPermission(storeUser, 'users', 'view')).toBe(false);
  });
});
