import { describe, expect, it } from 'vitest';
import {
  isBootstrapSuperAdminEmail,
  isSuperAdminUser,
  SUPER_ADMIN_EMAIL,
  SUPER_ADMIN_ROLE_ID,
} from '../src/lib/permissions.ts';
import {
  checkSuperAdminProtection,
  computeBackupChecksum,
  computeRecordDiff,
  extractRecordLabel,
  inferFinancialYearFromDate,
  isLegallyProtectedCollection,
} from '../src/lib/superAdmin.ts';
import type { UserProfile } from '../src/types/erp.ts';

function makeUser(overrides: Partial<UserProfile> = {}): UserProfile {
  return {
    id: overrides.uid ?? 'u1',
    uid: overrides.uid ?? 'u1',
    companyId: 'novan-motors',
    displayName: 'Test User',
    email: 'user@novanmotors.com',
    phone: '',
    designation: 'Staff',
    isAdmin: false,
    isSuperAdmin: false,
    roleIds: [],
    branchIds: [],
    warehouseIds: [],
    modulePermissions: {} as UserProfile['modulePermissions'],
    preferredLanguage: 'en',
    status: 'active',
    createdBy: 'system',
    updatedBy: 'system',
    ...overrides,
  };
}

describe('Super Admin RBAC & Protection Rules', () => {
  it('recognizes bootstrap Super Admin email case-insensitively', () => {
    expect(isBootstrapSuperAdminEmail(SUPER_ADMIN_EMAIL)).toBe(true);
    expect(isBootstrapSuperAdminEmail('NOVANMOTORS@GMAIL.COM')).toBe(true);
    expect(isBootstrapSuperAdminEmail('admin@novanmotors.com')).toBe(false);
  });

  it('distinguishes ordinary Admin from Super Admin strictly', () => {
    const regularAdmin = makeUser({ isAdmin: true, roleIds: ['role-admin'], email: 'ops@novanmotors.com' });
    const superByRole = makeUser({ isAdmin: true, roleIds: [SUPER_ADMIN_ROLE_ID], email: 'director@novanmotors.com' });
    const superByFlag = makeUser({ isAdmin: true, isSuperAdmin: true, email: 'owner@novanmotors.com' });
    const lockedSuper = makeUser({ isAdmin: true, isSuperAdmin: true, isLocked: true, email: 'owner@novanmotors.com' });
    const deletedSuper = makeUser({ isAdmin: true, isSuperAdmin: true, isDeleted: true, email: 'owner@novanmotors.com' });
    const bootstrapUser = makeUser({ email: SUPER_ADMIN_EMAIL, isAdmin: true });

    expect(isSuperAdminUser(regularAdmin)).toBe(false);
    expect(isSuperAdminUser(superByRole)).toBe(true);
    expect(isSuperAdminUser(superByFlag)).toBe(true);
    expect(isSuperAdminUser(lockedSuper)).toBe(false);
    expect(isSuperAdminUser(deletedSuper)).toBe(false);
    expect(isSuperAdminUser(bootstrapUser)).toBe(true);
  });

  it('blocks deleting, locking, disabling, or demoting bootstrap Super Admin', () => {
    const boot = makeUser({ uid: 'boot', email: SUPER_ADMIN_EMAIL, isAdmin: true, isSuperAdmin: true });
    const second = makeUser({ uid: 'sa2', email: 'sa2@novanmotors.com', isAdmin: true, isSuperAdmin: true });
    expect(checkSuperAdminProtection([boot, second], boot, 'delete').allowed).toBe(false);
    expect(checkSuperAdminProtection([boot, second], boot, 'disable').allowed).toBe(false);
    expect(checkSuperAdminProtection([boot, second], boot, 'lock').allowed).toBe(false);
    expect(checkSuperAdminProtection([boot, second], boot, 'demote').allowed).toBe(false);
  });

  it('protects the last active Super Admin while allowing changes when another exists', () => {
    const sole = makeUser({ uid: 'sa1', email: 'sa1@novanmotors.com', isAdmin: true, isSuperAdmin: true });
    const other = makeUser({ uid: 'sa2', email: 'sa2@novanmotors.com', isAdmin: true, isSuperAdmin: true });
    const staff = makeUser({ uid: 'st1', email: 'staff@novanmotors.com' });

    expect(checkSuperAdminProtection([sole, staff], sole, 'delete').allowed).toBe(false);
    expect(checkSuperAdminProtection([sole, other, staff], sole, 'delete').allowed).toBe(true);
    expect(checkSuperAdminProtection([sole, staff], staff, 'delete').allowed).toBe(true);
  });
});

describe('Super Admin Helpers & Statutory Guards', () => {
  it('enforces statutory protection flags on financial collections', () => {
    expect(isLegallyProtectedCollection('sales_invoices')).toBe(true);
    expect(isLegallyProtectedCollection('purchase_invoices')).toBe(true);
    expect(isLegallyProtectedCollection('journal_entries')).toBe(true);
    expect(isLegallyProtectedCollection('payment_requests')).toBe(true);
    expect(isLegallyProtectedCollection('expenses')).toBe(true);
    expect(isLegallyProtectedCollection('customers')).toBe(false);
    expect(isLegallyProtectedCollection('telecalling_leads')).toBe(false);
  });

  it('computes accurate field diffs ignoring audit metadata keys', () => {
    const oldDoc = { invoiceNumber: 'NM/001', grandTotal: 57750, status: 'Issued', updatedAt: 'old', updatedBy: 'a' };
    const newDoc = { invoiceNumber: 'NM/001', grandTotal: 58000, status: 'Cancelled', updatedAt: 'new', updatedBy: 'b' };
    const diffs = computeRecordDiff(oldDoc, newDoc);
    expect(diffs).toEqual([
      { field: 'grandTotal', oldValue: 57750, newValue: 58000 },
      { field: 'status', oldValue: 'Issued', newValue: 'Cancelled' },
    ]);
  });

  it('infers Indian financial years correctly (April-March)', () => {
    expect(inferFinancialYearFromDate('2026-03-31')).toBe('2025-26');
    expect(inferFinancialYearFromDate('2026-04-01')).toBe('2026-27');
    expect(inferFinancialYearFromDate('2026-12-25')).toBe('2026-27');
    expect(inferFinancialYearFromDate('')).toBe('');
  });

  it('extracts human-readable record labels and deterministic backup checksums', () => {
    expect(extractRecordLabel('sales_invoices', { invoiceNumber: 'NM/INV/0002', partyName: 'Nirupam Koley' })).toBe(
      'NM/INV/0002 · Nirupam Koley',
    );
    const c1 = computeBackupChecksum('{"sales_invoices":[]}');
    const c2 = computeBackupChecksum('{"sales_invoices":[]}');
    const c3 = computeBackupChecksum('{"sales_invoices":[1]}');
    expect(c1).toBe(c2);
    expect(c1).not.toBe(c3);
    expect(c1.startsWith('FNV1A-')).toBe(true);
  });
});
