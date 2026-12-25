import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase.ts';
import { slugifyId } from '../lib/validators.ts';
import type { AuditActor } from './erpService.ts';
import type {
  DispatchRecord,
  GatePass,
  ServiceJob,
  SmartCardRecord,
  StockBalance,
  WarrantyRecord,
} from '../types/erp.ts';

function makeLogId(): string {
  return `log-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function makeMoveId(): string {
  return `mov-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

async function listCompanyDocs<T>(col: string, actor: AuditActor, maxRows = 300): Promise<T[]> {
  try {
    const q = query(collection(db, col), where('companyId', '==', actor.companyId), limit(maxRows));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as T);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, col);
  }
}

// ---------------------------------------------------------------------------
// Dispatch Management
// ---------------------------------------------------------------------------
export async function listDispatches(actor: AuditActor): Promise<DispatchRecord[]> {
  const rows = await listCompanyDocs<DispatchRecord>('dispatches', actor);
  return rows.sort((a, b) => (b.dispatchDate || '').localeCompare(a.dispatchDate || ''));
}

export async function saveDispatch(
  actor: AuditActor,
  data: Omit<DispatchRecord, 'id' | 'companyId' | 'createdAt' | 'updatedAt' | 'createdBy' | 'updatedBy'>,
  existingId?: string,
): Promise<string> {
  const id = existingId || slugifyId('dsp', data.dispatchNumber);
  try {
    const batch = writeBatch(db);
    if (existingId) {
      batch.update(doc(db, 'dispatches', id), {
        ...data,
        updatedAt: serverTimestamp(),
        updatedBy: actor.uid,
      });
    } else {
      batch.set(doc(db, 'dispatches', id), {
        id,
        companyId: actor.companyId,
        ...data,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: actor.uid,
        updatedBy: actor.uid,
      });
    }

    if (data.status === 'In Transit' || data.status === 'Delivered') {
      const nextLife = data.status === 'Delivered' ? 'Delivered' : 'Dispatched';
      for (const sid of data.vehicleSerialIds) {
        batch.update(doc(db, 'vehicle_serials', sid), {
          lifecycleStatus: nextLife,
          updatedAt: serverTimestamp(),
        });
      }
    }

    const logId = makeLogId();
    batch.set(doc(db, 'audit_logs', logId), {
      id: logId,
      companyId: actor.companyId,
      warehouseId: data.warehouseId,
      userId: actor.uid,
      userEmail: actor.email,
      userName: actor.displayName,
      module: 'dispatch',
      action: existingId ? 'UPDATE' : 'CREATE',
      entityType: 'DispatchRecord',
      entityId: id,
      entityLabel: data.dispatchNumber,
      summary: `${existingId ? 'Updated' : 'Created'} dispatch ${data.dispatchNumber} (${data.quantity} EV(s), ${data.status})`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return id;
  } catch (err) {
    handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `dispatches/${id}`);
  }
}

// ---------------------------------------------------------------------------
// Security Gate Pass
// ---------------------------------------------------------------------------
export async function listGatePasses(actor: AuditActor): Promise<GatePass[]> {
  const rows = await listCompanyDocs<GatePass>('gate_passes', actor);
  return rows.sort((a, b) => (b.gatePassDate || '').localeCompare(a.gatePassDate || ''));
}

export async function saveGatePass(
  actor: AuditActor,
  data: Omit<GatePass, 'id' | 'companyId' | 'createdAt' | 'updatedAt' | 'createdBy'>,
  existingId?: string,
): Promise<string> {
  const id = existingId || slugifyId('gp', data.gatePassNumber);
  try {
    const batch = writeBatch(db);
    if (existingId) {
      batch.update(doc(db, 'gate_passes', id), {
        ...data,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(doc(db, 'gate_passes', id), {
        id,
        companyId: actor.companyId,
        ...data,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: actor.uid,
      });
    }
    const logId = makeLogId();
    batch.set(doc(db, 'audit_logs', logId), {
      id: logId,
      companyId: actor.companyId,
      warehouseId: data.warehouseId,
      userId: actor.uid,
      userEmail: actor.email,
      userName: actor.displayName,
      module: 'gate_pass',
      action: existingId ? 'UPDATE' : 'CREATE',
      entityType: 'GatePass',
      entityId: id,
      entityLabel: data.gatePassNumber,
      summary: `${existingId ? 'Updated' : 'Issued'} ${data.gatePassType} Gate Pass ${data.gatePassNumber} (${data.status})`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return id;
  } catch (err) {
    handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `gate_passes/${id}`);
  }
}

// ---------------------------------------------------------------------------
// CR80 Smart Cards
// ---------------------------------------------------------------------------
export async function listSmartCards(actor: AuditActor): Promise<SmartCardRecord[]> {
  const rows = await listCompanyDocs<SmartCardRecord>('smart_cards', actor);
  return rows.sort((a, b) => (b.cardNumber || '').localeCompare(a.cardNumber || ''));
}

export async function createSmartCard(
  actor: AuditActor,
  data: Omit<SmartCardRecord, 'id' | 'companyId' | 'createdAt' | 'createdBy'>,
): Promise<string> {
  const id = slugifyId('sc', data.cardNumber || data.chassisNumber);
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'smart_cards', id), {
      id,
      companyId: actor.companyId,
      ...data,
      createdAt: serverTimestamp(),
      createdBy: actor.uid,
    });
    const logId = makeLogId();
    batch.set(doc(db, 'audit_logs', logId), {
      id: logId,
      companyId: actor.companyId,
      userId: actor.uid,
      userEmail: actor.email,
      userName: actor.displayName,
      module: 'smart_card',
      action: 'CREATE',
      entityType: 'SmartCardRecord',
      entityId: id,
      entityLabel: `${data.cardNumber} · ${data.chassisNumber}`,
      summary: `Issued CR80 Smart Card ${data.cardNumber} for chassis ${data.chassisNumber}`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `smart_cards/${id}`);
  }
}

export async function recordSmartCardPrint(actor: AuditActor, card: SmartCardRecord): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'smart_cards', card.id), {
      reprintCount: (card.reprintCount || 0) + 1,
      lastPrintedAt: serverTimestamp(),
    });
    const logId = makeLogId();
    batch.set(doc(db, 'audit_logs', logId), {
      id: logId,
      companyId: actor.companyId,
      userId: actor.uid,
      userEmail: actor.email,
      userName: actor.displayName,
      module: 'smart_card',
      action: 'PRINT',
      entityType: 'SmartCardRecord',
      entityId: card.id,
      entityLabel: card.cardNumber,
      summary: `Printed CR80 Smart Card ${card.cardNumber} (Print #${(card.reprintCount || 0) + 1})`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `smart_cards/${card.id}`);
  }
}

// ---------------------------------------------------------------------------
// Service Jobs & Spare Parts Consumption
// ---------------------------------------------------------------------------
export async function listServiceJobs(actor: AuditActor): Promise<ServiceJob[]> {
  const rows = await listCompanyDocs<ServiceJob>('service_jobs', actor);
  return rows.sort((a, b) => (b.serviceDate || '').localeCompare(a.serviceDate || ''));
}

export async function saveServiceJob(
  actor: AuditActor,
  data: Omit<ServiceJob, 'id' | 'companyId' | 'createdAt' | 'updatedAt' | 'createdBy' | 'updatedBy'>,
  existingId?: string,
  previousPartsIssued: ServiceJob['sparePartsIssued'] = [],
  allowNegativeStock = false,
): Promise<string> {
  const id = existingId || slugifyId('srv', data.jobCardNumber);
  try {
    // Determine newly issued spare part deltas
    const prevQtyMap = new Map<string, number>();
    for (const p of previousPartsIssued) {
      prevQtyMap.set(p.productId, (prevQtyMap.get(p.productId) ?? 0) + p.quantity);
    }

    const deltas: { productId: string; productName: string; delta: number }[] = [];
    for (const part of data.sparePartsIssued) {
      const prev = prevQtyMap.get(part.productId) ?? 0;
      const diff = part.quantity - prev;
      if (diff > 0) {
        deltas.push({ productId: part.productId, productName: part.productName, delta: diff });
      }
    }

    const balMap = new Map<string, StockBalance>();
    for (const d of deltas) {
      const balId = `${data.warehouseId}__${d.productId}`;
      const snap = await getDoc(doc(db, 'stock_balances', balId));
      if (snap.exists()) balMap.set(balId, snap.data() as StockBalance);
    }

    const batch = writeBatch(db);
    for (const d of deltas) {
      const balId = `${data.warehouseId}__${d.productId}`;
      const bal = balMap.get(balId);
      const avail = bal?.availableQty ?? 0;
      if (!allowNegativeStock && avail < d.delta) {
        throw new Error(`Insufficient spare part stock for ${d.productName}. Available: ${avail}`);
      }
      if (bal) {
        batch.update(doc(db, 'stock_balances', balId), {
          availableQty: avail - d.delta,
          updatedAt: serverTimestamp(),
        });
      }
      const moveId = makeMoveId();
      batch.set(doc(db, 'stock_movements', moveId), {
        id: moveId,
        companyId: actor.companyId,
        transactionType: 'SERVICE_ISSUE',
        productId: d.productId,
        productCode: d.productId,
        productName: d.productName,
        quantity: -d.delta,
        sourceWarehouseId: data.warehouseId,
        destinationWarehouseId: '',
        referenceType: 'ServiceJob',
        referenceId: id,
        referenceNumber: data.jobCardNumber,
        remarks: `Issued for service job ${data.jobCardNumber}`,
        approvalStatus: 'Approved',
        transactionDate: data.serviceDate,
        createdBy: actor.uid,
        createdAt: serverTimestamp(),
      });
    }

    if (existingId) {
      batch.update(doc(db, 'service_jobs', id), {
        ...data,
        updatedAt: serverTimestamp(),
        updatedBy: actor.uid,
      });
    } else {
      batch.set(doc(db, 'service_jobs', id), {
        id,
        companyId: actor.companyId,
        ...data,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: actor.uid,
        updatedBy: actor.uid,
      });
    }

    const logId = makeLogId();
    batch.set(doc(db, 'audit_logs', logId), {
      id: logId,
      companyId: actor.companyId,
      branchId: data.branchId,
      warehouseId: data.warehouseId,
      userId: actor.uid,
      userEmail: actor.email,
      userName: actor.displayName,
      module: 'service',
      action: existingId ? 'UPDATE' : 'CREATE',
      entityType: 'ServiceJob',
      entityId: id,
      entityLabel: data.jobCardNumber,
      summary: `${existingId ? 'Updated' : 'Registered'} service job ${data.jobCardNumber} (${data.status})`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return id;
  } catch (err) {
    handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `service_jobs/${id}`);
  }
}

// ---------------------------------------------------------------------------
// Warranty Management
// ---------------------------------------------------------------------------
export async function listWarrantyRecords(actor: AuditActor): Promise<WarrantyRecord[]> {
  const rows = await listCompanyDocs<WarrantyRecord>('warranty_records', actor);
  return rows.sort((a, b) => (b.startDate || '').localeCompare(a.startDate || ''));
}

export async function saveWarrantyRecord(
  actor: AuditActor,
  data: Omit<WarrantyRecord, 'id' | 'companyId' | 'createdAt' | 'updatedAt' | 'createdBy'>,
  existingId?: string,
): Promise<string> {
  const id = existingId || slugifyId('war', data.registrationNumber || data.chassisNumber);
  try {
    const batch = writeBatch(db);
    if (existingId) {
      batch.update(doc(db, 'warranty_records', id), {
        ...data,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(doc(db, 'warranty_records', id), {
        id,
        companyId: actor.companyId,
        ...data,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: actor.uid,
      });
    }
    const logId = makeLogId();
    batch.set(doc(db, 'audit_logs', logId), {
      id: logId,
      companyId: actor.companyId,
      userId: actor.uid,
      userEmail: actor.email,
      userName: actor.displayName,
      module: 'warranty',
      action: existingId ? 'UPDATE' : 'CREATE',
      entityType: 'WarrantyRecord',
      entityId: id,
      entityLabel: `${data.registrationNumber} · ${data.componentType}`,
      summary: `${existingId ? 'Updated' : 'Registered'} ${data.componentType} warranty ${data.registrationNumber}`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return id;
  } catch (err) {
    handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `warranty_records/${id}`);
  }
}
