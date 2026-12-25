import { describe, expect, it } from 'vitest';
import { buildPermissionsMap, canAccessWarehouse, hasPermission } from '../src/lib/permissions.ts';
import { buildDefaultSystemRoles } from '../src/services/bootstrapService.ts';
import type { UserProfile } from '../src/types/erp.ts';

function makeUser(overrides: Partial<UserProfile>): UserProfile {
  return {
    id: 'user-test',
    uid: 'user-test',
    companyId: 'novan-motors-main',
    displayName: 'Test User',
    email: 'test@example.com',
    phone: '',
    designation: 'Manager',
    isAdmin: false,
    roleIds: [],
    branchIds: ['br-kol-1'],
    warehouseIds: ['wh-kol-main'],
    modulePermissions: buildPermissionsMap({}),
    preferredLanguage: 'en',
    status: 'active',
    createdBy: 'admin',
    updatedBy: 'admin',
    ...overrides,
  };
}

describe('GRN Role Permissions & Workflow Authorization', () => {
  const roles = buildDefaultSystemRoles('novan-motors-main', 'admin-uid');
  const purchaseRole = roles.find((r) => r.id === 'role-purchase')!;
  const storeRole = roles.find((r) => r.id === 'role-store')!;

  it('grants default Purchase role view, add, edit, and print on GRN without approve/post', () => {
    expect(purchaseRole).toBeDefined();
    expect(purchaseRole.permissions.grn.view).toBe(true);
    expect(purchaseRole.permissions.grn.add).toBe(true);
    expect(purchaseRole.permissions.grn.edit).toBe(true);
    expect(purchaseRole.permissions.grn.print).toBe(true);
    expect(purchaseRole.permissions.grn.approve).toBe(false);
    expect(purchaseRole.permissions.grn.post).toBe(false);
    expect(purchaseRole.permissions.grn.reject).toBe(false);
  });

  it('grants default Store role full GRN inspection, approval, rejection, and stock posting permissions', () => {
    expect(storeRole).toBeDefined();
    expect(storeRole.permissions.grn.view).toBe(true);
    expect(storeRole.permissions.grn.add).toBe(true);
    expect(storeRole.permissions.grn.edit).toBe(true);
    expect(storeRole.permissions.grn.approve).toBe(true);
    expect(storeRole.permissions.grn.reject).toBe(true);
    expect(storeRole.permissions.grn.post).toBe(true);
    expect(storeRole.permissions.grn.print).toBe(true);
  });

  it('allows Purchase Manager with explicitly assigned approve/post permissions to approve and post GRN', () => {
    const purchaseWithOverride = makeUser({
      roleIds: ['role-purchase'],
      modulePermissions: buildPermissionsMap({
        ...purchaseRole.permissions,
        grn: { ...purchaseRole.permissions.grn, approve: true, post: true },
      }),
    });

    expect(hasPermission(purchaseWithOverride, 'grn', 'view')).toBe(true);
    expect(hasPermission(purchaseWithOverride, 'grn', 'add')).toBe(true);
    expect(hasPermission(purchaseWithOverride, 'grn', 'edit')).toBe(true);
    expect(hasPermission(purchaseWithOverride, 'grn', 'approve')).toBe(true);
    expect(hasPermission(purchaseWithOverride, 'grn', 'post')).toBe(true);
    expect(canAccessWarehouse(purchaseWithOverride, 'wh-kol-main')).toBe(true);
    expect(canAccessWarehouse(purchaseWithOverride, 'wh-other')).toBe(false);
  });

  it('denies GRN mutations to users without GRN permissions or assigned warehouse access', () => {
    const unauthorizedUser = makeUser({
      roleIds: ['role-sales'],
      warehouseIds: ['wh-branch-b'],
      modulePermissions: buildPermissionsMap({
        sales: { view: true, add: true },
      }),
    });

    expect(hasPermission(unauthorizedUser, 'grn', 'view')).toBe(false);
    expect(hasPermission(unauthorizedUser, 'grn', 'add')).toBe(false);
    expect(hasPermission(unauthorizedUser, 'grn', 'edit')).toBe(false);
    expect(hasPermission(unauthorizedUser, 'grn', 'approve')).toBe(false);
    expect(hasPermission(unauthorizedUser, 'grn', 'post')).toBe(false);
    expect(canAccessWarehouse(unauthorizedUser, 'wh-kol-main')).toBe(false);
  });
});
