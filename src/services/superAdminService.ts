import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  db,
  handleFirestoreError,
  OperationType,
  sendPasswordReset,
} from '../lib/firebase.ts';
import {
  checkSuperAdminProtection,
  computeBackupChecksum,
  computeRecordDiff,
  ERP_COLLECTIONS_REGISTRY,
  extractClientDeviceInfo,
  extractRecordDate,
  extractRecordFinancialYear,
  extractRecordLabel,
  getCollectionMeta,
  isLegallyProtectedCollection,
  normalizeForSnapshot,
  PERMANENT_DELETE_CONFIRM_PHRASE,
} from '../lib/superAdmin.ts';
import { isSuperAdminUser } from '../lib/permissions.ts';
import type { AuditActor } from './erpService.ts';
import type {
  BackupSnapshotRecord,
  Company,
  FinancialYearRecord,
  LoginHistoryEntry,
  ModuleKey,
  PermissionAction,
  RecordEditHistoryEntry,
  RecycleBinItem,
  RolePermissionsMap,
  UserProfile,
} from '../types/erp.ts';

function genId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

export interface SuperAdminManagedRecord {
  id: string;
  collection: string;
  label: string;
  date: string;
  financialYear: string;
  status: string;
  isDeleted: boolean;
  raw: Record<string, unknown>;
}

/**
 * Lists records in any registered ERP collection for a Super Admin (including old FY & soft-deleted records).
 */
export async function listCollectionRecords(
  actor: AuditActor,
  collectionName: string,
  opts?: {
    search?: string;
    financialYear?: string;
    includeDeleted?: boolean;
    maxRows?: number;
  },
): Promise<SuperAdminManagedRecord[]> {
  const maxRows = opts?.maxRows ?? 250;
  try {
    const q = query(
      collection(db, collectionName),
      where('companyId', '==', actor.companyId),
      limit(maxRows),
    );
    const snap = await getDocs(q);
    const meta = getCollectionMeta(collectionName);
    let rows: SuperAdminManagedRecord[] = snap.docs.map((d) => {
      const raw: Record<string, unknown> = { ...(d.data() as Record<string, unknown>), id: d.id };
      const statusField = meta?.statusField ?? 'status';
      return {
        id: d.id,
        collection: collectionName,
        label: extractRecordLabel(collectionName, raw),
        date: extractRecordDate(collectionName, raw),
        financialYear: extractRecordFinancialYear(collectionName, raw),
        status: String(raw[statusField] ?? ''),
        isDeleted: Boolean(raw.isDeleted),
        raw,
      };
    });

    if (!opts?.includeDeleted) {
      rows = rows.filter((r) => !r.isDeleted);
    }
    if (opts?.financialYear && opts.financialYear !== 'ALL') {
      rows = rows.filter((r) => r.financialYear === opts.financialYear);
    }
    if (opts?.search?.trim()) {
      const needle = opts.search.trim().toLowerCase();
      rows = rows.filter(
        (r) =>
          r.id.toLowerCase().includes(needle) ||
          r.label.toLowerCase().includes(needle) ||
          r.status.toLowerCase().includes(needle) ||
          JSON.stringify(normalizeForSnapshot(r.raw)).toLowerCase().includes(needle),
      );
    }

    rows.sort((a, b) => (b.date || '').localeCompare(a.date || '') || a.label.localeCompare(b.label));
    return rows;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, collectionName);
  }
}

/**
 * Updates any record across any financial year as Super Admin and atomically writes
 * an immutable field-level diff entry in record_edit_history + audit_logs.
 */
export async function superAdminUpdateRecord(
  actor: AuditActor,
  collectionName: string,
  docId: string,
  updates: Record<string, unknown>,
  oldSnapshot: Record<string, unknown>,
  reason: string,
  action: RecordEditHistoryEntry['action'] = 'UPDATE',
): Promise<void> {
  const cleanReason = reason.trim();
  const meta = getCollectionMeta(collectionName);
  if ((meta?.requiresEditReason || action !== 'UPDATE') && !cleanReason) {
    throw new Error('A clear edit reason is mandatory for this action.');
  }

  const protectedKeys = new Set(['id', 'companyId', 'createdAt', 'createdBy']);
  const sanitizedUpdates: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(updates)) {
    if (!protectedKeys.has(k) && v !== undefined) {
      sanitizedUpdates[k] = v;
    }
  }

  const newPreview: Record<string, unknown> = { ...oldSnapshot, ...sanitizedUpdates };
  const diffs = computeRecordDiff(oldSnapshot, newPreview);
  if (diffs.length === 0 && action === 'UPDATE') {
    throw new Error('No field changes detected.');
  }

  const recordLabel = extractRecordLabel(collectionName, newPreview);
  const historyId = genId('reh');
  const auditId = genId('log-sa');
  const clientDeviceInfo = extractClientDeviceInfo();
  const nowReason = cleanReason || 'Super Admin unrestricted record update';
  const fy = extractRecordFinancialYear(collectionName, newPreview);

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, collectionName, docId), {
      ...sanitizedUpdates,
      updatedAt: serverTimestamp(),
      updatedBy: actor.uid,
    });

    batch.set(doc(db, 'record_edit_history', historyId), {
      id: historyId,
      companyId: actor.companyId,
      module: meta?.moduleKey ?? collectionName,
      collectionName,
      recordId: docId,
      recordLabel,
      action,
      changedFields: diffs.slice(0, 120),
      oldValue: normalizeForSnapshot(oldSnapshot),
      newValue: normalizeForSnapshot(newPreview),
      financialYear: fy,
      reason: nowReason,
      editedByUid: actor.uid,
      editedByName: actor.displayName,
      editedByEmail: actor.email,
      clientDeviceInfo,
      createdAt: serverTimestamp(),
    });

    batch.set(doc(db, 'audit_logs', auditId), {
      id: auditId,
      companyId: actor.companyId,
      userId: actor.uid,
      userEmail: actor.email,
      userName: actor.displayName,
      module: 'super_admin',
      action: `SUPER_ADMIN_${action}`,
      entityType: collectionName,
      entityId: docId,
      entityLabel: recordLabel,
      summary: `Super Admin ${action.toLowerCase()} on ${meta?.label ?? collectionName} (${recordLabel}). Reason: ${nowReason}`,
      status: 'success',
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `${collectionName}/${docId}`);
  }
}

/**
 * Soft-deletes any record into the Recycle Bin with full snapshot and immutable edit history.
 * Legally protected financial records are soft-deleted/flagged only and never purged from Firestore.
 */
export async function superAdminSoftDeleteRecord(
  actor: AuditActor,
  collectionName: string,
  record: Record<string, unknown>,
  reason: string,
): Promise<RecycleBinItem> {
  const cleanReason = reason.trim();
  if (!cleanReason) {
    throw new Error('Please provide a reason before moving this record to the Recycle Bin.');
  }
  const docId = String(record.id || '');
  if (!docId) throw new Error('Missing record ID.');

  const meta = getCollectionMeta(collectionName);
  const label = extractRecordLabel(collectionName, record);
  const binId = genId('bin');
  const historyId = genId('reh');
  const auditId = genId('log-sad');
  const isProtected = isLegallyProtectedCollection(collectionName);
  const clientDeviceInfo = extractClientDeviceInfo();
  const normalizedSnapshot = (normalizeForSnapshot(record) as Record<string, unknown>) ?? {};
  const fy = extractRecordFinancialYear(collectionName, record);

  const binRecord: Omit<RecycleBinItem, 'deletedAt'> = {
    id: binId,
    companyId: actor.companyId,
    originalCollection: collectionName,
    originalDocId: docId,
    moduleName: meta?.label ?? collectionName,
    recordLabel: label,
    financialYear: fy,
    isLegallyProtectedFinancial: isProtected,
    recordSnapshot: normalizedSnapshot,
    deletedByUid: actor.uid,
    deletedByEmail: actor.email,
    deletedByName: actor.displayName,
    deleteReason: cleanReason,
    status: 'deleted',
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'recycle_bin', binId), {
      ...binRecord,
      deletedAt: serverTimestamp(),
    });

    const softPatch: Record<string, unknown> = {
      isDeleted: true,
      deletedAt: serverTimestamp(),
      deletedBy: actor.uid,
      deletedReason: cleanReason,
      updatedAt: serverTimestamp(),
      updatedBy: actor.uid,
    };
    if (meta?.statusField && meta?.cancelStatus) {
      softPatch[meta.statusField] = meta.cancelStatus;
    }
    batch.update(doc(db, collectionName, docId), softPatch);

    batch.set(doc(db, 'record_edit_history', historyId), {
      id: historyId,
      companyId: actor.companyId,
      module: meta?.moduleKey ?? collectionName,
      collectionName,
      recordId: docId,
      recordLabel: label,
      action: 'SOFT_DELETE',
      changedFields: [{ field: 'isDeleted', oldValue: Boolean(record.isDeleted), newValue: true }],
      oldValue: normalizedSnapshot,
      newValue: { ...normalizedSnapshot, isDeleted: true, deletedReason: cleanReason },
      financialYear: fy,
      reason: cleanReason,
      editedByUid: actor.uid,
      editedByName: actor.displayName,
      editedByEmail: actor.email,
      clientDeviceInfo,
      createdAt: serverTimestamp(),
    });

    batch.set(doc(db, 'audit_logs', auditId), {
      id: auditId,
      companyId: actor.companyId,
      userId: actor.uid,
      userEmail: actor.email,
      userName: actor.displayName,
      module: 'super_admin',
      action: 'SUPER_ADMIN_SOFT_DELETE',
      entityType: collectionName,
      entityId: docId,
      entityLabel: label,
      summary: `Moved ${meta?.label ?? collectionName} (${label}) to Recycle Bin. Reason: ${cleanReason}`,
      status: 'success',
      createdAt: serverTimestamp(),
    });

    await batch.commit();
    return binRecord as RecycleBinItem;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `${collectionName}/${docId}`);
  }
}

export async function listRecycleBin(actor: AuditActor): Promise<RecycleBinItem[]> {
  try {
    const q = query(
      collection(db, 'recycle_bin'),
      where('companyId', '==', actor.companyId),
      orderBy('deletedAt', 'desc'),
      limit(300),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...(d.data() as RecycleBinItem), id: d.id }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'recycle_bin');
  }
}

export async function restoreRecycleBinItem(
  actor: AuditActor,
  item: RecycleBinItem,
  reason: string,
): Promise<void> {
  const cleanReason = reason.trim() || 'Restored from Recycle Bin by Super Admin';
  const meta = getCollectionMeta(item.originalCollection);
  const statusField = meta?.statusField;
  const originalStatus = statusField ? item.recordSnapshot[statusField] : undefined;
  const historyId = genId('reh');
  const auditId = genId('log-sar');
  const clientDeviceInfo = extractClientDeviceInfo();

  try {
    const targetRef = doc(db, item.originalCollection, item.originalDocId);
    const targetSnap = await getDoc(targetRef);
    const batch = writeBatch(db);

    if (targetSnap.exists()) {
      const restorePatch: Record<string, unknown> = {
        isDeleted: false,
        deletedAt: null,
        deletedBy: null,
        deletedReason: null,
        updatedAt: serverTimestamp(),
        updatedBy: actor.uid,
      };
      if (statusField && originalStatus !== undefined) {
        restorePatch[statusField] = originalStatus;
      }
      batch.update(targetRef, restorePatch);
    } else {
      const cleanRestore = stripUndefined({
        ...item.recordSnapshot,
        id: item.originalDocId,
        companyId: actor.companyId,
        isDeleted: false,
        updatedAt: serverTimestamp(),
        updatedBy: actor.uid,
        createdAt: serverTimestamp(),
        createdBy: String(item.recordSnapshot.createdBy || actor.uid),
      });
      batch.set(targetRef, cleanRestore);
    }

    batch.update(doc(db, 'recycle_bin', item.id), {
      status: 'restored',
      restoredAt: serverTimestamp(),
      restoredBy: actor.uid,
      restoredByName: actor.displayName,
    });

    batch.set(doc(db, 'record_edit_history', historyId), {
      id: historyId,
      companyId: actor.companyId,
      module: meta?.moduleKey ?? item.originalCollection,
      collectionName: item.originalCollection,
      recordId: item.originalDocId,
      recordLabel: item.recordLabel,
      action: 'RESTORE',
      changedFields: [{ field: 'isDeleted', oldValue: true, newValue: false }],
      oldValue: { isDeleted: true },
      newValue: item.recordSnapshot,
      financialYear: item.financialYear ?? '',
      reason: cleanReason,
      editedByUid: actor.uid,
      editedByName: actor.displayName,
      editedByEmail: actor.email,
      clientDeviceInfo,
      createdAt: serverTimestamp(),
    });

    batch.set(doc(db, 'audit_logs', auditId), {
      id: auditId,
      companyId: actor.companyId,
      userId: actor.uid,
      userEmail: actor.email,
      userName: actor.displayName,
      module: 'super_admin',
      action: 'SUPER_ADMIN_RESTORE',
      entityType: item.originalCollection,
      entityId: item.originalDocId,
      entityLabel: item.recordLabel,
      summary: `Restored ${item.moduleName} (${item.recordLabel}) from Recycle Bin. Reason: ${cleanReason}`,
      status: 'success',
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `recycle_bin/${item.id}`);
  }
}

export async function permanentDeleteRecycleBinItem(
  actor: AuditActor,
  item: RecycleBinItem,
  confirmPhrase: string,
  reason: string,
): Promise<void> {
  if (confirmPhrase.trim().toUpperCase() !== PERMANENT_DELETE_CONFIRM_PHRASE) {
    throw new Error(`Type "${PERMANENT_DELETE_CONFIRM_PHRASE}" exactly to confirm permanent deletion.`);
  }
  const cleanReason = reason.trim();
  if (!cleanReason) {
    throw new Error('A mandatory reason is required for permanent deletion.');
  }
  if (item.isLegallyProtectedFinancial || isLegallyProtectedCollection(item.originalCollection)) {
    throw new Error(
      `Statutory restriction: ${item.moduleName} records are legally required financial documents and cannot be permanently purged. Use Cancel or Reverse instead.`,
    );
  }

  const historyId = genId('reh');
  const auditId = genId('log-sapd');
  const clientDeviceInfo = extractClientDeviceInfo();

  try {
    try {
      await deleteDoc(doc(db, item.originalCollection, item.originalDocId));
    } catch (delErr) {
      handleFirestoreError(delErr, OperationType.DELETE, `${item.originalCollection}/${item.originalDocId}`);
    }

    const batch = writeBatch(db);
    batch.update(doc(db, 'recycle_bin', item.id), {
      status: 'permanently_deleted',
      permanentlyDeletedAt: serverTimestamp(),
      permanentlyDeletedBy: actor.uid,
      permanentlyDeletedByName: actor.displayName,
      permanentDeleteReason: cleanReason,
    });

    batch.set(doc(db, 'record_edit_history', historyId), {
      id: historyId,
      companyId: actor.companyId,
      module: item.originalCollection,
      collectionName: item.originalCollection,
      recordId: item.originalDocId,
      recordLabel: item.recordLabel,
      action: 'PERMANENT_DELETE',
      changedFields: [{ field: '_document', oldValue: 'soft_deleted', newValue: 'permanently_deleted' }],
      oldValue: item.recordSnapshot,
      newValue: null,
      financialYear: item.financialYear ?? '',
      reason: cleanReason,
      editedByUid: actor.uid,
      editedByName: actor.displayName,
      editedByEmail: actor.email,
      clientDeviceInfo,
      createdAt: serverTimestamp(),
    });

    batch.set(doc(db, 'audit_logs', auditId), {
      id: auditId,
      companyId: actor.companyId,
      userId: actor.uid,
      userEmail: actor.email,
      userName: actor.displayName,
      module: 'super_admin',
      action: 'SUPER_ADMIN_PERMANENT_DELETE',
      entityType: item.originalCollection,
      entityId: item.originalDocId,
      entityLabel: item.recordLabel,
      summary: `Permanently deleted ${item.moduleName} (${item.recordLabel}). Reason: ${cleanReason}`,
      status: 'success',
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `${item.originalCollection}/${item.originalDocId}`);
  }
}

export async function listRecordEditHistory(
  actor: AuditActor,
  maxRows = 250,
): Promise<RecordEditHistoryEntry[]> {
  try {
    const q = query(
      collection(db, 'record_edit_history'),
      where('companyId', '==', actor.companyId),
      orderBy('createdAt', 'desc'),
      limit(maxRows),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...(d.data() as RecordEditHistoryEntry), id: d.id }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'record_edit_history');
  }
}

export async function listLoginHistory(
  actor: AuditActor,
  maxRows = 250,
): Promise<LoginHistoryEntry[]> {
  try {
    const q = query(
      collection(db, 'login_history'),
      where('companyId', '==', actor.companyId),
      orderBy('createdAt', 'desc'),
      limit(maxRows),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...(d.data() as LoginHistoryEntry), id: d.id }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'login_history');
  }
}

export async function recordLoginHistoryEvent(
  companyId: string,
  user: { uid: string; email: string; displayName: string },
  eventType: LoginHistoryEntry['eventType'],
  authProvider: string,
  _note?: string,
): Promise<void> {
  const id = genId('lh');
  try {
    await setDoc(doc(db, 'login_history', id), {
      id,
      companyId,
      userId: user.uid,
      userEmail: user.email,
      userName: user.displayName,
      eventType,
      authProvider,
      clientDeviceInfo: extractClientDeviceInfo(),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Could not record login history:', err);
  }
}

export interface ApprovalQueueItem {
  id: string;
  collectionName: string;
  moduleLabel: string;
  reference: string;
  partyOrDept: string;
  date: string;
  amount: number;
  status: string;
  raw: Record<string, unknown>;
}

const APPROVAL_SOURCES: Array<{
  collectionName: string;
  moduleLabel: string;
  refField: string[];
  partyField: string[];
  dateField: string[];
  amountField: string[];
  statusField: string;
  approveStatus: string;
  rejectStatus: string;
  cancelStatus: string;
  reopenStatus: string;
}> = [
  {
    collectionName: 'purchase_orders',
    moduleLabel: 'Purchase Order',
    refField: ['poNumber'],
    partyField: ['supplierName'],
    dateField: ['poDate', 'orderDate'],
    amountField: ['grandTotal', 'totalAmount'],
    statusField: 'status',
    approveStatus: 'Approved',
    rejectStatus: 'Rejected',
    cancelStatus: 'Cancelled',
    reopenStatus: 'Pending Approval',
  },
  {
    collectionName: 'payment_requests',
    moduleLabel: 'Payment Request',
    refField: ['requestNumber'],
    partyField: ['vendorName', 'department'],
    dateField: ['requestDate'],
    amountField: ['requestedAmount', 'totalAmount'],
    statusField: 'status',
    approveStatus: 'Approved',
    rejectStatus: 'Rejected',
    cancelStatus: 'Cancelled',
    reopenStatus: 'Pending Admin Approval',
  },
  {
    collectionName: 'sales_orders',
    moduleLabel: 'Sales / Discount',
    refField: ['orderNumber'],
    partyField: ['partyName'],
    dateField: ['orderDate'],
    amountField: ['grandTotal', 'totalAmount'],
    statusField: 'status',
    approveStatus: 'Confirmed',
    rejectStatus: 'Rejected',
    cancelStatus: 'Cancelled',
    reopenStatus: 'Pending Approval',
  },
  {
    collectionName: 'service_jobs',
    moduleLabel: 'Service Bill',
    refField: ['jobCardNumber'],
    partyField: ['customerName'],
    dateField: ['jobDate'],
    amountField: ['totalAmount', 'billAmount', 'estimatedCost'],
    statusField: 'status',
    approveStatus: 'Approved',
    rejectStatus: 'Rejected',
    cancelStatus: 'Cancelled',
    reopenStatus: 'Open',
  },
  {
    collectionName: 'repair_replacement_requests',
    moduleLabel: 'Repair / Replacement',
    refField: ['requestNumber'],
    partyField: ['partProductName', 'customerName'],
    dateField: ['requestDate'],
    amountField: ['estimatedCost', 'claimAmount'],
    statusField: 'status',
    approveStatus: 'Approved',
    rejectStatus: 'Rejected',
    cancelStatus: 'Cancelled',
    reopenStatus: 'Pending',
  },
  {
    collectionName: 'grns',
    moduleLabel: 'GRN',
    refField: ['grnNumber'],
    partyField: ['supplierName'],
    dateField: ['grnDate', 'receivedDate'],
    amountField: ['totalValue', 'grandTotal'],
    statusField: 'status',
    approveStatus: 'Approved',
    rejectStatus: 'Rejected',
    cancelStatus: 'Cancelled',
    reopenStatus: 'Draft',
  },
  {
    collectionName: 'expenses',
    moduleLabel: 'Expense',
    refField: ['voucherNumber'],
    partyField: ['category', 'description'],
    dateField: ['expenseDate'],
    amountField: ['totalAmount', 'amount'],
    statusField: 'status',
    approveStatus: 'Approved',
    rejectStatus: 'Rejected',
    cancelStatus: 'Cancelled',
    reopenStatus: 'Pending',
  },
  {
    collectionName: 'stock_transfers',
    moduleLabel: 'Stock Transfer',
    refField: ['transferNumber'],
    partyField: ['fromWarehouseId', 'toWarehouseId'],
    dateField: ['transferDate'],
    amountField: ['totalQty'],
    statusField: 'status',
    approveStatus: 'Approved',
    rejectStatus: 'Rejected',
    cancelStatus: 'Cancelled',
    reopenStatus: 'Pending',
  },
];

export async function listUnifiedApprovalsForOverride(
  actor: AuditActor,
): Promise<ApprovalQueueItem[]> {
  const results = await Promise.all(
    APPROVAL_SOURCES.map(async (src) => {
      try {
        const snap = await getDocs(
          query(
            collection(db, src.collectionName),
            where('companyId', '==', actor.companyId),
            limit(100),
          ),
        );
        return snap.docs
          .map((d) => {
            const raw: Record<string, unknown> = { ...(d.data() as Record<string, unknown>), id: d.id };
            if (raw.isDeleted) return null;
            const pick = (keys: string[]) =>
              keys
                .map((k) => raw[k])
                .find((v) => v !== undefined && v !== null && String(v).trim() !== '');
            return {
              id: d.id,
              collectionName: src.collectionName,
              moduleLabel: src.moduleLabel,
              reference: String(pick(src.refField) ?? d.id),
              partyOrDept: String(pick(src.partyField) ?? '—'),
              date: String(pick(src.dateField) ?? '').slice(0, 10),
              amount: Number(pick(src.amountField) ?? 0) || 0,
              status: String(raw[src.statusField] ?? 'Pending'),
              raw,
            } as ApprovalQueueItem;
          })
          .filter(Boolean) as ApprovalQueueItem[];
      } catch {
        return [];
      }
    }),
  );

  return results
    .flat()
    .sort((a, b) => (b.date || '').localeCompare(a.date || '') || a.reference.localeCompare(b.reference));
}

export async function superAdminOverrideApproval(
  actor: AuditActor,
  params: {
    item: ApprovalQueueItem;
    decision: 'approve' | 'reject' | 'cancel' | 'reopen';
    reason: string;
  },
): Promise<void> {
  const cleanReason = params.reason.trim();
  if (!cleanReason) {
    throw new Error('An override reason is mandatory for all approval overrides.');
  }
  const src = APPROVAL_SOURCES.find((s) => s.collectionName === params.item.collectionName);
  if (!src) throw new Error('Unknown approval collection.');

  const nextStatus =
    params.decision === 'approve'
      ? src.approveStatus
      : params.decision === 'reject'
        ? src.rejectStatus
        : params.decision === 'cancel'
          ? src.cancelStatus
          : src.reopenStatus;

  const historyAction: RecordEditHistoryEntry['action'] =
    params.decision === 'cancel'
      ? 'CANCEL_DOC'
      : params.decision === 'reopen'
        ? 'REOPEN_DOC'
        : 'APPROVAL_OVERRIDE';

  const updates: Record<string, unknown> = {
    [src.statusField]: nextStatus,
    superAdminOverride: true,
    superAdminOverrideBy: actor.displayName,
    superAdminOverrideReason: cleanReason,
    superAdminOverrideAt: serverTimestamp(),
  };

  if (params.item.collectionName === 'payment_requests') {
    updates.adminApprovalStatus =
      params.decision === 'approve'
        ? 'Approved'
        : params.decision === 'reject'
          ? 'Rejected'
          : 'Pending';
    updates.adminApprovalNotes = `[Super Admin Override] ${cleanReason}`;
  }
  if (params.item.collectionName === 'sales_orders') {
    updates.discountApprovalStatus =
      params.decision === 'approve'
        ? 'Approved'
        : params.decision === 'reject'
          ? 'Rejected'
          : 'Pending';
  }
  if (params.item.collectionName === 'repair_replacement_requests') {
    updates.approvalRemarks = `[Super Admin Override] ${cleanReason}`;
  }
  if (params.decision === 'approve') {
    updates.approvedBy = actor.displayName;
    updates.approvedByUid = actor.uid;
    updates.approvedAt = serverTimestamp();
  }

  await superAdminUpdateRecord(
    actor,
    params.item.collectionName,
    params.item.id,
    updates,
    params.item.raw,
    cleanReason,
    historyAction,
  );
}

export async function superAdminManageUser(
  actor: AuditActor,
  allUsers: UserProfile[],
  target: UserProfile,
  action:
    | 'update_access'
    | 'lock'
    | 'unlock'
    | 'disable'
    | 'enable'
    | 'soft_delete'
    | 'restore'
    | 'send_password_reset',
  payload: {
    displayName?: string;
    phone?: string;
    designation?: string;
    isAdmin?: boolean;
    isSuperAdmin?: boolean;
    roleIds?: string[];
    branchIds?: string[];
    warehouseIds?: string[];
    modulePermissions?: RolePermissionsMap;
  },
  reason: string,
): Promise<void> {
  const cleanReason = reason.trim();
  if (!cleanReason) {
    throw new Error('Please enter a reason for this user management action.');
  }

  if (action === 'lock' || action === 'disable' || action === 'soft_delete') {
    const intent = action === 'lock' ? 'lock' : action === 'disable' ? 'disable' : 'delete';
    const check = checkSuperAdminProtection(allUsers, target, intent);
    if (!check.allowed) {
      throw new Error(check.reason || 'Protected Super Admin account cannot be modified this way.');
    }
  }

  if (action === 'update_access') {
    const demoting =
      isSuperAdminUser(target) &&
      (payload.isSuperAdmin === false || payload.isAdmin === false);
    if (demoting) {
      const check = checkSuperAdminProtection(allUsers, target, 'demote');
      if (!check.allowed) {
        throw new Error(check.reason || 'Cannot demote protected Super Admin.');
      }
    }
  }

  if (action === 'send_password_reset') {
    await sendPasswordReset(target.email);
    await superAdminUpdateRecord(
      actor,
      'users',
      target.id,
      { passwordResetRequestedAt: serverTimestamp() },
      target as unknown as Record<string, unknown>,
      cleanReason,
      'USER_CONTROL',
    );
    return;
  }

  const updates: Record<string, unknown> = {};
  switch (action) {
    case 'update_access':
      if (payload.displayName !== undefined) updates.displayName = payload.displayName.trim();
      if (payload.phone !== undefined) updates.phone = payload.phone.trim();
      if (payload.designation !== undefined) updates.designation = payload.designation.trim();
      if (payload.isAdmin !== undefined) updates.isAdmin = payload.isAdmin;
      if (payload.isSuperAdmin !== undefined) updates.isSuperAdmin = payload.isSuperAdmin;
      if (payload.roleIds !== undefined) updates.roleIds = payload.roleIds;
      if (payload.branchIds !== undefined) updates.branchIds = payload.branchIds;
      if (payload.warehouseIds !== undefined) updates.warehouseIds = payload.warehouseIds;
      if (payload.modulePermissions !== undefined) {
        updates.modulePermissions = payload.modulePermissions;
      }
      break;
    case 'lock':
      updates.isLocked = true;
      updates.lockedReason = cleanReason;
      updates.lockedAt = serverTimestamp();
      break;
    case 'unlock':
      updates.isLocked = false;
      updates.lockedReason = '';
      updates.lockedAt = null;
      break;
    case 'disable':
      updates.status = 'disabled';
      break;
    case 'enable':
      updates.status = 'active';
      updates.isDeleted = false;
      break;
    case 'soft_delete':
      updates.status = 'disabled';
      updates.isDeleted = true;
      updates.deletedAt = serverTimestamp();
      break;
    case 'restore':
      updates.status = 'active';
      updates.isDeleted = false;
      updates.deletedAt = null;
      break;
  }

  await superAdminUpdateRecord(
    actor,
    'users',
    target.id,
    updates,
    target as unknown as Record<string, unknown>,
    cleanReason,
    action === 'soft_delete' ? 'SOFT_DELETE' : action === 'restore' ? 'RESTORE' : 'USER_CONTROL',
  );
}

export function toggleModulePermInMap(
  current: RolePermissionsMap,
  moduleKey: ModuleKey,
  perm: PermissionAction,
  enabled: boolean,
): RolePermissionsMap {
  return {
    ...current,
    [moduleKey]: {
      ...(current[moduleKey] ?? {}),
      [perm]: enabled,
    },
  };
}

export async function listFinancialYears(actor: AuditActor): Promise<FinancialYearRecord[]> {
  try {
    const q = query(
      collection(db, 'financial_years'),
      where('companyId', '==', actor.companyId),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ ...(d.data() as FinancialYearRecord), id: d.id }))
      .sort((a, b) => b.code.localeCompare(a.code));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'financial_years');
  }
}

export async function saveFinancialYear(
  actor: AuditActor,
  data: {
    id?: string;
    code: string;
    label: string;
    startDate: string;
    endDate: string;
    status: FinancialYearRecord['status'];
    isCurrent: boolean;
    allowOrdinaryEdits: boolean;
    notes?: string;
  },
  reason: string,
): Promise<void> {
  const id = data.id || `fy-${data.code.replace(/[^a-zA-Z0-9]/g, '-')}`;
  const isNew = !data.id;
  const payload = {
    id,
    companyId: actor.companyId,
    code: data.code.trim(),
    label: data.label.trim() || `FY ${data.code.trim()}`,
    startDate: data.startDate,
    endDate: data.endDate,
    status: data.status,
    isCurrent: data.isCurrent,
    allowOrdinaryEdits: data.allowOrdinaryEdits,
    notes: data.notes?.trim() ?? '',
  };

  try {
    if (isNew) {
      await setDoc(doc(db, 'financial_years', id), {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: actor.uid,
        updatedBy: actor.uid,
      });
    } else {
      await updateDoc(doc(db, 'financial_years', id), {
        ...payload,
        updatedAt: serverTimestamp(),
        updatedBy: actor.uid,
      });
    }

    const logId = genId('log-fy');
    await setDoc(doc(db, 'audit_logs', logId), {
      id: logId,
      companyId: actor.companyId,
      userId: actor.uid,
      userEmail: actor.email,
      userName: actor.displayName,
      module: 'super_admin',
      action: isNew ? 'CREATE_FINANCIAL_YEAR' : 'UPDATE_FINANCIAL_YEAR',
      entityType: 'financial_years',
      entityId: id,
      entityLabel: payload.code,
      summary: `${isNew ? 'Created' : 'Updated'} Financial Year ${payload.code} (${payload.status}). ${reason.trim()}`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, `financial_years/${id}`);
  }
}

export async function listAllCompaniesForSuperAdmin(): Promise<Company[]> {
  try {
    const snap = await getDocs(collection(db, 'companies'));
    return snap.docs.map((d) => ({ ...(d.data() as Company), id: d.id }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'companies');
  }
}

export async function saveCompanyBySuperAdmin(
  actor: AuditActor,
  data: Partial<Company> & { name: string; country: string; currency: string },
  existingId: string | undefined,
  reason: string,
): Promise<string> {
  const id = existingId || genId('cmp');
  const isNew = !existingId;
  const payload = stripUndefined({
    ...data,
    id,
    status: data.status ?? 'active',
  });
  try {
    if (isNew) {
      await setDoc(doc(db, 'companies', id), {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: actor.uid,
        updatedBy: actor.uid,
      });
    } else {
      await updateDoc(doc(db, 'companies', id), {
        ...payload,
        updatedAt: serverTimestamp(),
        updatedBy: actor.uid,
      });
    }
    const logId = genId('log-cmp');
    await setDoc(doc(db, 'audit_logs', logId), {
      id: logId,
      companyId: actor.companyId,
      userId: actor.uid,
      userEmail: actor.email,
      userName: actor.displayName,
      module: 'super_admin',
      action: isNew ? 'CREATE_COMPANY' : 'UPDATE_COMPANY',
      entityType: 'companies',
      entityId: id,
      entityLabel: data.name,
      summary: `${isNew ? 'Created' : 'Updated'} company ${data.name}. Reason: ${reason.trim() || 'Super Admin action'}`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, `companies/${id}`);
  }
}

export interface BackupPayloadFile {
  meta: {
    app: 'NOVAN_MOTORS_ERP';
    version: 1;
    companyId: string;
    exportedAt: string;
    exportedBy: string;
    snapshotType: BackupSnapshotRecord['snapshotType'];
    checksum: string;
    totalRecords: number;
    collections: Record<string, number>;
  };
  data: Record<string, Record<string, unknown>[]>;
}

const BACKUP_EXTRA_COLLECTIONS = ['companies', 'users', 'financial_years', 'invoice_settings'];

export async function listBackupSnapshots(actor: AuditActor): Promise<BackupSnapshotRecord[]> {
  try {
    const q = query(
      collection(db, 'backup_snapshots'),
      where('companyId', '==', actor.companyId),
      orderBy('createdAt', 'desc'),
      limit(50),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...(d.data() as BackupSnapshotRecord), id: d.id }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'backup_snapshots');
  }
}

export async function exportFullDatabaseBackup(
  actor: AuditActor,
  snapshotType: BackupSnapshotRecord['snapshotType'] = 'manual_export',
  notes = '',
): Promise<{ file: BackupPayloadFile; snapshot: BackupSnapshotRecord }> {
  const targetCollections = Array.from(
    new Set([
      ...ERP_COLLECTIONS_REGISTRY.map((c) => c.collection),
      ...BACKUP_EXTRA_COLLECTIONS,
    ]),
  );

  const data: Record<string, Record<string, unknown>[]> = {};
  const counts: Record<string, number> = {};
  let totalRecords = 0;

  await Promise.all(
    targetCollections.map(async (colName) => {
      try {
        const snap =
          colName === 'companies'
            ? await getDocs(collection(db, colName))
            : await getDocs(
                query(collection(db, colName), where('companyId', '==', actor.companyId)),
              );
        const docs = snap.docs.map(
          (d) => normalizeForSnapshot({ ...d.data(), id: d.id }) as Record<string, unknown>,
        );
        data[colName] = docs;
        counts[colName] = docs.length;
        totalRecords += docs.length;
      } catch {
        data[colName] = [];
        counts[colName] = 0;
      }
    }),
  );

  const rawJson = JSON.stringify(data);
  const checksum = computeBackupChecksum(rawJson);
  const exportedAt = new Date().toISOString();

  const file: BackupPayloadFile = {
    meta: {
      app: 'NOVAN_MOTORS_ERP',
      version: 1,
      companyId: actor.companyId,
      exportedAt,
      exportedBy: actor.email,
      snapshotType,
      checksum,
      totalRecords,
      collections: counts,
    },
    data,
  };

  const snapId = genId('bkp');
  const snapshot: BackupSnapshotRecord = {
    id: snapId,
    companyId: actor.companyId,
    snapshotName: `novan-erp-${snapshotType}-${exportedAt.slice(0, 10)}`,
    snapshotType,
    collectionsIncluded: Object.keys(counts).filter((k) => counts[k] > 0),
    totalRecords,
    checksum,
    notes: notes.trim(),
    createdByUid: actor.uid,
    createdByEmail: actor.email,
    createdByName: actor.displayName,
  };

  try {
    await setDoc(doc(db, 'backup_snapshots', snapId), {
      ...snapshot,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Backup snapshot manifest could not be saved:', err);
  }

  return { file, snapshot };
}

export async function restoreBackupCollections(
  actor: AuditActor,
  backupFile: BackupPayloadFile,
  selectedCollections: string[],
  reason: string,
): Promise<{ restoredCount: number; safetyBackupId: string }> {
  const cleanReason = reason.trim();
  if (!cleanReason) {
    throw new Error('Please provide a reason for restoring backup data.');
  }
  if (!backupFile?.data || typeof backupFile.data !== 'object') {
    throw new Error('Invalid backup file format.');
  }
  if (selectedCollections.length === 0) {
    throw new Error('Select at least one collection to restore.');
  }

  const safety = await exportFullDatabaseBackup(
    actor,
    'pre_restore',
    `Auto pre-restore backup before restoring: ${selectedCollections.join(', ')}`,
  );

  let restoredCount = 0;
  for (const colName of selectedCollections) {
    const records = backupFile.data[colName];
    if (!Array.isArray(records) || records.length === 0) continue;
    if (
      colName === 'audit_logs' ||
      colName === 'record_edit_history' ||
      colName === 'login_history' ||
      colName === 'backup_snapshots' ||
      colName === 'users'
    ) {
      continue;
    }

    for (let i = 0; i < records.length; i += 400) {
      const chunk = records.slice(i, i + 400);
      const batch = writeBatch(db);
      for (const rec of chunk) {
        const docId = String(rec.id || '').trim();
        if (!docId || !/^[a-zA-Z0-9_-]+$/.test(docId)) continue;
        const clean = stripUndefined({
          ...rec,
          id: docId,
          companyId: colName === 'companies' ? docId : actor.companyId,
          updatedAt: serverTimestamp(),
          updatedBy: actor.uid,
          createdAt: serverTimestamp(),
          createdBy: String(rec.createdBy || actor.uid),
        });
        batch.set(doc(db, colName, docId), clean, { merge: true });
        restoredCount++;
      }
      await batch.commit();
    }
  }

  const historyId = genId('reh');
  const auditId = genId('log-bkr');
  await setDoc(doc(db, 'record_edit_history', historyId), {
    id: historyId,
    companyId: actor.companyId,
    module: 'super_admin',
    collectionName: 'backup_snapshots',
    recordId: safety.snapshot.id,
    recordLabel: `Restore (${selectedCollections.length} collections)`,
    action: 'BACKUP_RESTORE',
    changedFields: [
      { field: 'restoredCount', oldValue: 0, newValue: restoredCount },
      { field: 'collections', oldValue: [], newValue: selectedCollections },
    ],
    oldValue: { safetyBackupId: safety.snapshot.id },
    newValue: { restoredCount, selectedCollections },
    reason: cleanReason,
    editedByUid: actor.uid,
    editedByName: actor.displayName,
    editedByEmail: actor.email,
    clientDeviceInfo: extractClientDeviceInfo(),
    createdAt: serverTimestamp(),
  });
  await setDoc(doc(db, 'audit_logs', auditId), {
    id: auditId,
    companyId: actor.companyId,
    userId: actor.uid,
    userEmail: actor.email,
    userName: actor.displayName,
    module: 'super_admin',
    action: 'SUPER_ADMIN_BACKUP_RESTORE',
    entityType: 'backup_snapshots',
    entityId: safety.snapshot.id,
    entityLabel: backupFile.meta?.exportedAt || 'Backup Restore',
    summary: `Restored ${restoredCount} records across ${selectedCollections.join(', ')}. Safety backup: ${safety.snapshot.id}. Reason: ${cleanReason}`,
    status: 'success',
    createdAt: serverTimestamp(),
  });

  return { restoredCount, safetyBackupId: safety.snapshot.id };
}
