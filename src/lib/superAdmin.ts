import { isBootstrapSuperAdminEmail, isSuperAdminUser } from './permissions.ts';
import type { RecordFieldDiff, UserProfile } from '../types/erp.ts';

export interface ErpCollectionMeta {
  collection: string;
  label: string;
  group:
    | 'Sales & Billing'
    | 'Purchase & Store'
    | 'Parties & Masters'
    | 'Inventory & EV'
    | 'Service & Warranty'
    | 'Accounts & Payments'
    | 'Organization & HR';
  moduleKey: string;
  /** Field names used to show human-readable reference label */
  labelFields: string[];
  /** Field name used to infer/filter date & financial year */
  dateFields: string[];
  /** Field name storing workflow status */
  statusField?: string;
  /** Legally required tax/accounting records cannot be hard-deleted permanently */
  isLegallyProtectedFinancial: boolean;
  /** Requires mandatory reason text for any edit/override/delete */
  requiresEditReason: boolean;
  /** Default status values for Cancel / Reopen controls */
  cancelStatus?: string;
  reopenStatus?: string;
}

export const ERP_COLLECTIONS_REGISTRY: ErpCollectionMeta[] = [
  {
    collection: 'sales_invoices',
    label: 'Sales / Tax Invoices',
    group: 'Sales & Billing',
    moduleKey: 'invoices',
    labelFields: ['invoiceNumber', 'partyName'],
    dateFields: ['invoiceDate', 'date'],
    statusField: 'status',
    isLegallyProtectedFinancial: true,
    requiresEditReason: true,
    cancelStatus: 'Cancelled',
    reopenStatus: 'Draft',
  },
  {
    collection: 'sales_orders',
    label: 'Sales Orders',
    group: 'Sales & Billing',
    moduleKey: 'sales',
    labelFields: ['orderNumber', 'partyName'],
    dateFields: ['orderDate', 'date'],
    statusField: 'status',
    isLegallyProtectedFinancial: false,
    requiresEditReason: true,
    cancelStatus: 'Cancelled',
    reopenStatus: 'Pending Approval',
  },
  {
    collection: 'dispatches',
    label: 'Dispatch Challans',
    group: 'Sales & Billing',
    moduleKey: 'dispatch',
    labelFields: ['challanNumber', 'dispatchNumber', 'partyName'],
    dateFields: ['dispatchDate', 'date'],
    statusField: 'status',
    isLegallyProtectedFinancial: false,
    requiresEditReason: true,
    cancelStatus: 'Cancelled',
    reopenStatus: 'Pending',
  },
  {
    collection: 'telecalling_leads',
    label: 'Telecalling Leads',
    group: 'Sales & Billing',
    moduleKey: 'telecalling',
    labelFields: ['leadName', 'customerName', 'phone'],
    dateFields: ['followUpDate', 'leadDate'],
    statusField: 'status',
    isLegallyProtectedFinancial: false,
    requiresEditReason: false,
    cancelStatus: 'Closed',
    reopenStatus: 'New',
  },
  {
    collection: 'purchase_orders',
    label: 'Purchase Orders',
    group: 'Purchase & Store',
    moduleKey: 'purchase',
    labelFields: ['poNumber', 'supplierName'],
    dateFields: ['poDate', 'orderDate', 'date'],
    statusField: 'status',
    isLegallyProtectedFinancial: false,
    requiresEditReason: true,
    cancelStatus: 'Cancelled',
    reopenStatus: 'Draft',
  },
  {
    collection: 'grns',
    label: 'GRN Records',
    group: 'Purchase & Store',
    moduleKey: 'grn',
    labelFields: ['grnNumber', 'supplierName'],
    dateFields: ['grnDate', 'receivedDate', 'date'],
    statusField: 'status',
    isLegallyProtectedFinancial: false,
    requiresEditReason: true,
    cancelStatus: 'Rejected',
    reopenStatus: 'Draft',
  },
  {
    collection: 'purchase_invoices',
    label: 'Purchase Invoices',
    group: 'Purchase & Store',
    moduleKey: 'vendor_ledger',
    labelFields: ['invoiceNumber', 'supplierName'],
    dateFields: ['invoiceDate', 'date'],
    statusField: 'status',
    isLegallyProtectedFinancial: true,
    requiresEditReason: true,
    cancelStatus: 'Cancelled',
    reopenStatus: 'Unpaid',
  },
  {
    collection: 'import_shipments',
    label: 'Import Shipments',
    group: 'Purchase & Store',
    moduleKey: 'imports',
    labelFields: ['shipmentNumber', 'containerNumber', 'supplierName'],
    dateFields: ['shipmentDate', 'eta'],
    statusField: 'status',
    isLegallyProtectedFinancial: false,
    requiresEditReason: true,
    cancelStatus: 'Cancelled',
    reopenStatus: 'In Transit',
  },
  {
    collection: 'customers',
    label: 'Customers',
    group: 'Parties & Masters',
    moduleKey: 'customers',
    labelFields: ['code', 'name', 'phone'],
    dateFields: [],
    statusField: 'status',
    isLegallyProtectedFinancial: false,
    requiresEditReason: false,
    cancelStatus: 'inactive',
    reopenStatus: 'active',
  },
  {
    collection: 'dealers',
    label: 'Dealers',
    group: 'Parties & Masters',
    moduleKey: 'dealers',
    labelFields: ['code', 'name', 'ownerName'],
    dateFields: [],
    statusField: 'status',
    isLegallyProtectedFinancial: false,
    requiresEditReason: false,
    cancelStatus: 'inactive',
    reopenStatus: 'active',
  },
  {
    collection: 'suppliers',
    label: 'Suppliers / Vendors',
    group: 'Parties & Masters',
    moduleKey: 'suppliers',
    labelFields: ['code', 'name'],
    dateFields: [],
    statusField: 'status',
    isLegallyProtectedFinancial: false,
    requiresEditReason: false,
    cancelStatus: 'inactive',
    reopenStatus: 'active',
  },
  {
    collection: 'products',
    label: 'Products',
    group: 'Parties & Masters',
    moduleKey: 'products',
    labelFields: ['productCode', 'name', 'sku'],
    dateFields: [],
    statusField: 'status',
    isLegallyProtectedFinancial: false,
    requiresEditReason: false,
    cancelStatus: 'inactive',
    reopenStatus: 'active',
  },
  {
    collection: 'vl_models',
    label: 'VL Models',
    group: 'Parties & Masters',
    moduleKey: 'vl_models',
    labelFields: ['modelCode', 'modelName', 'name'],
    dateFields: [],
    statusField: 'status',
    isLegallyProtectedFinancial: false,
    requiresEditReason: false,
    cancelStatus: 'inactive',
    reopenStatus: 'active',
  },
  {
    collection: 'boms',
    label: 'BOM Configurations',
    group: 'Inventory & EV',
    moduleKey: 'bom',
    labelFields: ['bomCode', 'modelName', 'name'],
    dateFields: ['effectiveDate'],
    statusField: 'bomStatus',
    isLegallyProtectedFinancial: false,
    requiresEditReason: true,
    cancelStatus: 'Obsolete',
    reopenStatus: 'Draft',
  },
  {
    collection: 'stock_balances',
    label: 'Stock Balances',
    group: 'Inventory & EV',
    moduleKey: 'inventory',
    labelFields: ['productCode', 'productName', 'warehouseId'],
    dateFields: [],
    isLegallyProtectedFinancial: false,
    requiresEditReason: true,
  },
  {
    collection: 'stock_transfers',
    label: 'Stock Transfers',
    group: 'Inventory & EV',
    moduleKey: 'transfers',
    labelFields: ['transferNumber', 'fromWarehouseId'],
    dateFields: ['transferDate', 'date'],
    statusField: 'status',
    isLegallyProtectedFinancial: false,
    requiresEditReason: true,
    cancelStatus: 'Cancelled',
    reopenStatus: 'Pending',
  },
  {
    collection: 'production_orders',
    label: 'Production Orders',
    group: 'Inventory & EV',
    moduleKey: 'manufacturing',
    labelFields: ['orderNumber', 'vehicleModel'],
    dateFields: ['startDate', 'orderDate'],
    statusField: 'status',
    isLegallyProtectedFinancial: false,
    requiresEditReason: true,
    cancelStatus: 'Cancelled',
    reopenStatus: 'Planned',
  },
  {
    collection: 'vehicle_serials',
    label: 'Vehicle Serials',
    group: 'Inventory & EV',
    moduleKey: 'manufacturing',
    labelFields: ['chassisNumber', 'vehicleModel', 'motorNumber'],
    dateFields: ['manufacturingDate', 'saleDate'],
    statusField: 'lifecycleStatus',
    isLegallyProtectedFinancial: false,
    requiresEditReason: true,
  },
  {
    collection: 'component_serials',
    label: 'Component Serials',
    group: 'Inventory & EV',
    moduleKey: 'inventory',
    labelFields: ['serialNumber', 'componentType', 'productName'],
    dateFields: [],
    statusField: 'status',
    isLegallyProtectedFinancial: false,
    requiresEditReason: true,
  },
  {
    collection: 'service_jobs',
    label: 'Service Job Cards',
    group: 'Service & Warranty',
    moduleKey: 'service',
    labelFields: ['jobCardNumber', 'customerName', 'chassisNumber'],
    dateFields: ['jobDate', 'date'],
    statusField: 'status',
    isLegallyProtectedFinancial: false,
    requiresEditReason: true,
    cancelStatus: 'Cancelled',
    reopenStatus: 'Open',
  },
  {
    collection: 'warranty_records',
    label: 'Warranty Records',
    group: 'Service & Warranty',
    moduleKey: 'warranty',
    labelFields: ['registrationNumber', 'chassisNumber', 'customerName'],
    dateFields: ['purchaseDate', 'expiryDate'],
    statusField: 'status',
    isLegallyProtectedFinancial: false,
    requiresEditReason: true,
    cancelStatus: 'Void',
    reopenStatus: 'Active',
  },
  {
    collection: 'repair_replacement_requests',
    label: 'Repair & Replacement Requests',
    group: 'Service & Warranty',
    moduleKey: 'service',
    labelFields: ['requestNumber', 'partProductName', 'oldSerialNumber'],
    dateFields: ['requestDate'],
    statusField: 'status',
    isLegallyProtectedFinancial: false,
    requiresEditReason: true,
    cancelStatus: 'Rejected',
    reopenStatus: 'Pending',
  },
  {
    collection: 'payment_requests',
    label: 'Payment Requests',
    group: 'Accounts & Payments',
    moduleKey: 'payment_requests',
    labelFields: ['requestNumber', 'vendorName', 'department'],
    dateFields: ['requestDate', 'date'],
    statusField: 'status',
    isLegallyProtectedFinancial: true,
    requiresEditReason: true,
    cancelStatus: 'Rejected',
    reopenStatus: 'Pending Admin Approval',
  },
  {
    collection: 'expenses',
    label: 'Expenses',
    group: 'Accounts & Payments',
    moduleKey: 'expenses',
    labelFields: ['voucherNumber', 'category', 'description'],
    dateFields: ['expenseDate', 'date'],
    statusField: 'status',
    isLegallyProtectedFinancial: true,
    requiresEditReason: true,
    cancelStatus: 'Cancelled',
    reopenStatus: 'Pending',
  },
  {
    collection: 'payment_vouchers',
    label: 'Payment Vouchers',
    group: 'Accounts & Payments',
    moduleKey: 'accounts',
    labelFields: ['voucherNumber', 'payeeName'],
    dateFields: ['paymentDate', 'date'],
    statusField: 'status',
    isLegallyProtectedFinancial: true,
    requiresEditReason: true,
  },
  {
    collection: 'payment_transactions',
    label: 'Payment Transactions',
    group: 'Accounts & Payments',
    moduleKey: 'accounts',
    labelFields: ['referenceNumber', 'requestNumber', 'paymentMode'],
    dateFields: ['paymentDate', 'date'],
    statusField: 'status',
    isLegallyProtectedFinancial: true,
    requiresEditReason: true,
  },
  {
    collection: 'journal_entries',
    label: 'Journal Entries',
    group: 'Accounts & Payments',
    moduleKey: 'accounts',
    labelFields: ['entryNumber', 'narration', 'reference'],
    dateFields: ['entryDate', 'date'],
    statusField: 'status',
    isLegallyProtectedFinancial: true,
    requiresEditReason: true,
  },
  {
    collection: 'ledger_transactions',
    label: 'Party Ledger Transactions',
    group: 'Accounts & Payments',
    moduleKey: 'accounts',
    labelFields: ['voucherNumber', 'partyName', 'txType'],
    dateFields: ['txDate', 'date'],
    isLegallyProtectedFinancial: true,
    requiresEditReason: true,
  },
  {
    collection: 'costing_sheets',
    label: 'Costing Sheets',
    group: 'Accounts & Payments',
    moduleKey: 'accounts',
    labelFields: ['modelName', 'name'],
    dateFields: ['effectiveDate'],
    isLegallyProtectedFinancial: false,
    requiresEditReason: false,
  },
  {
    collection: 'employees',
    label: 'Employees',
    group: 'Organization & HR',
    moduleKey: 'employees',
    labelFields: ['employeeCode', 'name', 'designation'],
    dateFields: ['joiningDate'],
    statusField: 'status',
    isLegallyProtectedFinancial: false,
    requiresEditReason: false,
    cancelStatus: 'inactive',
    reopenStatus: 'active',
  },
  {
    collection: 'payroll_records',
    label: 'Payroll Records',
    group: 'Organization & HR',
    moduleKey: 'employees',
    labelFields: ['employeeName', 'month'],
    dateFields: ['payDate'],
    statusField: 'status',
    isLegallyProtectedFinancial: true,
    requiresEditReason: true,
  },
  {
    collection: 'gate_passes',
    label: 'Gate Passes',
    group: 'Organization & HR',
    moduleKey: 'gate_pass',
    labelFields: ['gatePassNumber', 'personName', 'vehicleNumber'],
    dateFields: ['passDate', 'date'],
    statusField: 'status',
    isLegallyProtectedFinancial: false,
    requiresEditReason: true,
    cancelStatus: 'Cancelled',
    reopenStatus: 'Open',
  },
  {
    collection: 'transporters',
    label: 'Transporters',
    group: 'Organization & HR',
    moduleKey: 'transport',
    labelFields: ['code', 'name', 'vehicleNumber'],
    dateFields: [],
    statusField: 'status',
    isLegallyProtectedFinancial: false,
    requiresEditReason: false,
    cancelStatus: 'inactive',
    reopenStatus: 'active',
  },
  {
    collection: 'branches',
    label: 'Branches',
    group: 'Organization & HR',
    moduleKey: 'branches',
    labelFields: ['code', 'name', 'city'],
    dateFields: [],
    statusField: 'status',
    isLegallyProtectedFinancial: false,
    requiresEditReason: true,
    cancelStatus: 'inactive',
    reopenStatus: 'active',
  },
  {
    collection: 'warehouses',
    label: 'Warehouses',
    group: 'Organization & HR',
    moduleKey: 'warehouses',
    labelFields: ['code', 'name', 'branchId'],
    dateFields: [],
    statusField: 'status',
    isLegallyProtectedFinancial: false,
    requiresEditReason: true,
    cancelStatus: 'inactive',
    reopenStatus: 'active',
  },
  {
    collection: 'roles',
    label: 'Roles & Permissions',
    group: 'Organization & HR',
    moduleKey: 'roles',
    labelFields: ['code', 'name'],
    dateFields: [],
    statusField: 'status',
    isLegallyProtectedFinancial: false,
    requiresEditReason: true,
    cancelStatus: 'inactive',
    reopenStatus: 'active',
  },
];

export const LEGALLY_PROTECTED_COLLECTIONS = new Set(
  ERP_COLLECTIONS_REGISTRY.filter((c) => c.isLegallyProtectedFinancial).map((c) => c.collection),
);

export const IMMUTABLE_AUDIT_COLLECTIONS = new Set([
  'audit_logs',
  'record_edit_history',
  'login_history',
  'serial_number_history',
  'payment_approvals',
  'backup_snapshots',
]);

export function getCollectionMeta(collectionName: string): ErpCollectionMeta | undefined {
  return ERP_COLLECTIONS_REGISTRY.find((c) => c.collection === collectionName);
}

export function isLegallyProtectedCollection(collectionName: string): boolean {
  return LEGALLY_PROTECTED_COLLECTIONS.has(collectionName);
}

export function extractRecordLabel(
  collectionName: string,
  record: Record<string, unknown>,
): string {
  const meta = getCollectionMeta(collectionName);
  if (meta) {
    const parts = meta.labelFields
      .map((f) => {
        const val = record[f];
        return typeof val === 'string' || typeof val === 'number' ? String(val).trim() : '';
      })
      .filter(Boolean);
    if (parts.length > 0) return parts.join(' · ');
  }
  return String(record.name || record.invoiceNumber || record.poNumber || record.id || 'Record');
}

export function inferFinancialYearFromDate(dateStr?: unknown): string {
  if (!dateStr || typeof dateStr !== 'string') return '';
  const match = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return '';
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) return '';
  const startYear = month >= 4 ? year : year - 1;
  const endShort = String(startYear + 1).slice(-2);
  return `${startYear}-${endShort}`;
}

export function extractRecordDate(
  collectionName: string,
  record: Record<string, unknown>,
): string {
  const meta = getCollectionMeta(collectionName);
  if (meta) {
    for (const f of meta.dateFields) {
      const val = record[f];
      if (typeof val === 'string' && val.trim()) {
        return val.trim().slice(0, 10);
      }
    }
  }
  const created = record.createdAt;
  if (created && typeof created === 'object' && 'toDate' in created) {
    try {
      return (created as { toDate: () => Date }).toDate().toISOString().slice(0, 10);
    } catch {
      return '';
    }
  }
  return '';
}

export function extractRecordFinancialYear(
  collectionName: string,
  record: Record<string, unknown>,
): string {
  if (typeof record.financialYear === 'string' && record.financialYear.trim()) {
    return record.financialYear.trim();
  }
  const dateStr = extractRecordDate(collectionName, record);
  return inferFinancialYearFromDate(dateStr);
}

/**
 * Strips Firestore Timestamp/non-serializable prototypes for safe diffing, snapshots & JSON backup.
 */
export function normalizeForSnapshot(value: unknown, depth = 0): unknown {
  if (depth > 8) return '[Nested Object]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'object') {
    if ('toDate' in value && typeof (value as { toDate: unknown }).toDate === 'function') {
      try {
        return (value as { toDate: () => Date }).toDate().toISOString();
      } catch {
        return String(value);
      }
    }
    if (Array.isArray(value)) {
      return value.map((item) => normalizeForSnapshot(item, depth + 1));
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = normalizeForSnapshot(v, depth + 1);
    }
    return out;
  }
  return String(value);
}

const IGNORED_DIFF_KEYS = new Set(['updatedAt', 'updatedBy', 'createdAt', 'createdBy']);

export function computeRecordDiff(
  oldObj: Record<string, unknown> | null | undefined,
  newObj: Record<string, unknown> | null | undefined,
): RecordFieldDiff[] {
  const before = (normalizeForSnapshot(oldObj ?? {}) as Record<string, unknown>) || {};
  const after = (normalizeForSnapshot(newObj ?? {}) as Record<string, unknown>) || {};
  const keys = Array.from(new Set([...Object.keys(before), ...Object.keys(after)])).sort();
  const diffs: RecordFieldDiff[] = [];

  for (const key of keys) {
    if (IGNORED_DIFF_KEYS.has(key)) continue;
    const oldVal = before[key];
    const newVal = after[key];
    if (JSON.stringify(oldVal) !== JSON.stringify(newVal)) {
      diffs.push({
        field: key,
        oldValue: oldVal === undefined ? null : oldVal,
        newValue: newVal === undefined ? null : newVal,
      });
    }
  }
  return diffs;
}

/**
 * Protects the primary bootstrap Super Admin and the last active Super Admin from
 * accidental deletion, deactivation, locking, or demotion.
 */
export function checkSuperAdminProtection(
  allUsers: UserProfile[],
  targetUser: UserProfile,
  intent: 'delete' | 'disable' | 'lock' | 'demote',
): { allowed: boolean; reason?: string } {
  if (isBootstrapSuperAdminEmail(targetUser.email)) {
    return {
      allowed: false,
      reason: `The primary bootstrap Super Admin account (${targetUser.email}) is permanently protected and cannot be ${intent}d.`,
    };
  }

  const targetIsActiveSuperAdmin = isSuperAdminUser(targetUser);
  if (!targetIsActiveSuperAdmin) {
    return { allowed: true };
  }

  const activeSuperAdmins = allUsers.filter((u) => isSuperAdminUser(u));
  if (activeSuperAdmins.length <= 1) {
    return {
      allowed: false,
      reason:
        'At least one active, unlocked Super Admin account must exist in the system. Promote another Super Admin before performing this action.',
    };
  }
  return { allowed: true };
}

export function extractClientDeviceInfo(): string {
  if (typeof navigator === 'undefined') return 'Server / Test Environment';
  try {
    const ua = navigator.userAgent || '';
    const platform = navigator.platform || 'Unknown OS';
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    const browser = /Edg\//.test(ua)
      ? 'Edge'
      : /Chrome\//.test(ua)
        ? 'Chrome'
        : /Firefox\//.test(ua)
          ? 'Firefox'
          : /Safari\//.test(ua)
            ? 'Safari'
            : 'Browser';
    const screenRes =
      typeof window !== 'undefined' && window.screen
        ? `${window.screen.width}x${window.screen.height}`
        : '';
    return [browser, platform, screenRes, tz].filter(Boolean).join(' · ').slice(0, 180);
  } catch {
    return 'Unknown Browser';
  }
}

/**
 * Lightweight deterministic integrity checksum for backup manifests (non-cryptographic).
 */
export function computeBackupChecksum(jsonString: string): string {
  let hash = 2166136261;
  for (let i = 0; i < jsonString.length; i++) {
    hash ^= jsonString.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `FNV1A-${(hash >>> 0).toString(16).toUpperCase().padStart(8, '0')}`;
}

export const PERMANENT_DELETE_CONFIRM_PHRASE = 'PERMANENTLY DELETE';
