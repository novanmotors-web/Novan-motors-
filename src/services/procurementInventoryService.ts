import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase.ts';
import { slugifyId } from '../lib/validators.ts';
import type { AuditActor } from './erpService.ts';
import type {
  GrnRecord,
  ImportShipment,
  Product,
  PurchaseOrder,
  PurchaseOrderStatus,
  StockBalance,
  StockMovement,
  StockTransfer,
  StockTransferStatus,
  Warehouse,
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
// Purchase Orders
// ---------------------------------------------------------------------------
export async function listPurchaseOrders(actor: AuditActor): Promise<PurchaseOrder[]> {
  const rows = await listCompanyDocs<PurchaseOrder>('purchase_orders', actor);
  const filtered = actor.isAdmin
    ? rows
    : rows.filter((r) => actor.warehouseIds.includes(r.warehouseId));
  return filtered.sort((a, b) => (b.poDate || '').localeCompare(a.poDate || ''));
}

export async function savePurchaseOrder(
  actor: AuditActor,
  data: Omit<PurchaseOrder, 'id' | 'companyId' | 'createdAt' | 'updatedAt' | 'createdBy' | 'updatedBy'>,
  existingId?: string,
): Promise<string> {
  const id = existingId || slugifyId('po', data.poNumber);
  try {
    const batch = writeBatch(db);
    if (existingId) {
      batch.update(doc(db, 'purchase_orders', id), {
        ...data,
        updatedAt: serverTimestamp(),
        updatedBy: actor.uid,
      });
    } else {
      batch.set(doc(db, 'purchase_orders', id), {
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
      module: 'purchase',
      action: existingId ? 'UPDATE' : 'CREATE',
      entityType: 'PurchaseOrder',
      entityId: id,
      entityLabel: data.poNumber,
      summary: `${existingId ? 'Updated' : 'Created'} Purchase Order ${data.poNumber} for ${data.supplierName} (₹${data.grandTotal.toFixed(2)})`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return id;
  } catch (err) {
    handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `purchase_orders/${id}`);
  }
}

export async function updatePurchaseOrderStatus(
  actor: AuditActor,
  po: PurchaseOrder,
  nextStatus: PurchaseOrderStatus,
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'purchase_orders', po.id), {
      status: nextStatus,
      ...(nextStatus === 'Approved' ? { approvedBy: actor.displayName } : {}),
      updatedAt: serverTimestamp(),
      updatedBy: actor.uid,
    });
    const logId = makeLogId();
    batch.set(doc(db, 'audit_logs', logId), {
      id: logId,
      companyId: actor.companyId,
      branchId: po.branchId,
      warehouseId: po.warehouseId,
      userId: actor.uid,
      userEmail: actor.email,
      userName: actor.displayName,
      module: 'purchase',
      action: 'STATUS_CHANGE',
      entityType: 'PurchaseOrder',
      entityId: po.id,
      entityLabel: po.poNumber,
      summary: `PO ${po.poNumber} status changed from ${po.status} to ${nextStatus}`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `purchase_orders/${po.id}`);
  }
}

// ---------------------------------------------------------------------------
// Stock Balances & Permanent Stock Movements
// ---------------------------------------------------------------------------
export async function listStockBalances(actor: AuditActor): Promise<StockBalance[]> {
  const rows = await listCompanyDocs<StockBalance>('stock_balances', actor);
  return actor.isAdmin ? rows : rows.filter((r) => actor.warehouseIds.includes(r.warehouseId));
}

export async function listStockMovements(actor: AuditActor): Promise<StockMovement[]> {
  const rows = await listCompanyDocs<StockMovement>('stock_movements', actor);
  return rows.sort((a, b) => (b.transactionDate || '').localeCompare(a.transactionDate || ''));
}

export async function postStockAdjustmentOrOpening(
  actor: AuditActor,
  params: {
    warehouse: Warehouse;
    product: Product;
    transactionType: 'OPENING' | 'ADJUSTMENT';
    deltaQty: number;
    unitCost: number;
    remarks: string;
    allowNegativeStock: boolean;
  },
): Promise<void> {
  const balId = `${params.warehouse.id}__${params.product.id}`;
  try {
    const existingSnap = await getDoc(doc(db, 'stock_balances', balId));
    const current = existingSnap.exists() ? (existingSnap.data() as StockBalance) : null;
    const nextQty = (current?.availableQty ?? 0) + params.deltaQty;
    if (!params.allowNegativeStock && nextQty < 0) {
      throw new Error(`Insufficient stock in ${params.warehouse.name}. Available: ${current?.availableQty ?? 0}`);
    }

    const batch = writeBatch(db);
    if (current) {
      batch.update(doc(db, 'stock_balances', balId), {
        availableQty: nextQty,
        averageCost: params.unitCost > 0 ? params.unitCost : current.averageCost,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(doc(db, 'stock_balances', balId), {
        id: balId,
        companyId: actor.companyId,
        warehouseId: params.warehouse.id,
        warehouseName: params.warehouse.name,
        productId: params.product.id,
        productCode: params.product.productCode,
        productName: params.product.name,
        productType: params.product.productType,
        model: params.product.model || '',
        colour: params.product.colour || '',
        availableQty: nextQty,
        reservedQty: 0,
        inTransitQty: 0,
        damagedQty: 0,
        rejectedQty: 0,
        averageCost: params.unitCost || params.product.purchasePrice || 0,
        updatedAt: serverTimestamp(),
      });
    }

    const moveId = makeMoveId();
    const today = new Date().toISOString().slice(0, 10);
    batch.set(doc(db, 'stock_movements', moveId), {
      id: moveId,
      companyId: actor.companyId,
      transactionType: params.transactionType,
      productId: params.product.id,
      productCode: params.product.productCode,
      productName: params.product.name,
      quantity: params.deltaQty,
      sourceWarehouseId: params.deltaQty < 0 ? params.warehouse.id : '',
      destinationWarehouseId: params.deltaQty >= 0 ? params.warehouse.id : '',
      referenceType: params.transactionType,
      referenceId: balId,
      referenceNumber: `${params.transactionType}-${today}`,
      remarks: params.remarks.trim(),
      approvalStatus: 'Approved',
      transactionDate: today,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
    });

    const logId = makeLogId();
    batch.set(doc(db, 'audit_logs', logId), {
      id: logId,
      companyId: actor.companyId,
      warehouseId: params.warehouse.id,
      userId: actor.uid,
      userEmail: actor.email,
      userName: actor.displayName,
      module: 'inventory',
      action: params.transactionType,
      entityType: 'StockBalance',
      entityId: balId,
      entityLabel: `${params.product.sku} @ ${params.warehouse.code}`,
      summary: `${params.transactionType} ${params.deltaQty >= 0 ? '+' : ''}${params.deltaQty} ${params.product.unit} for ${params.product.name}`,
      status: 'success',
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `stock_balances/${balId}`);
  }
}

// ---------------------------------------------------------------------------
// GRN Inspection & Atomic Stock Receipt
// ---------------------------------------------------------------------------
export async function listGrns(actor: AuditActor): Promise<GrnRecord[]> {
  const rows = await listCompanyDocs<GrnRecord>('grns', actor);
  const filtered = actor.isAdmin
    ? rows
    : rows.filter((r) => actor.warehouseIds.includes(r.warehouseId));
  return filtered.sort((a, b) => (b.receivedDate || '').localeCompare(a.receivedDate || ''));
}

function isFirestoreError(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err;
}

export async function saveGrnDraft(
  actor: AuditActor,
  data: Omit<GrnRecord, 'id' | 'companyId' | 'createdAt' | 'updatedAt' | 'createdBy' | 'updatedBy'>,
  existingId?: string,
): Promise<string> {
  const id = existingId || slugifyId('grn', data.grnNumber);
  try {
    if (existingId) {
      await runTransaction(db, async (tx) => {
        const grnRef = doc(db, 'grns', id);
        const grnSnap = await tx.get(grnRef);
        if (!grnSnap.exists()) {
          throw new Error(`GRN ${data.grnNumber} was not found.`);
        }
        const live = grnSnap.data() as GrnRecord;
        if (live.status !== 'Draft') {
          throw new Error(`Only Draft GRNs can be edited. Current status: ${live.status}.`);
        }
        // Only update permitted mutable fields; immutable keys stay untouched
        tx.update(grnRef, {
          supplierInvoiceNumber: data.supplierInvoiceNumber,
          invoiceDate: data.invoiceDate,
          receivedDate: data.receivedDate,
          items: data.items,
          remarks: data.remarks,
          status: 'Draft',
          updatedAt: serverTimestamp(),
          updatedBy: actor.uid,
        });
        const logId = makeLogId();
        tx.set(doc(db, 'audit_logs', logId), {
          id: logId,
          companyId: actor.companyId,
          branchId: live.branchId,
          warehouseId: live.warehouseId,
          userId: actor.uid,
          userEmail: actor.email,
          userName: actor.displayName,
          module: 'grn',
          action: 'UPDATE',
          entityType: 'GRN',
          entityId: id,
          entityLabel: live.grnNumber,
          summary: `Updated Draft GRN ${live.grnNumber} against PO ${live.poNumber}`,
          status: 'success',
          createdAt: serverTimestamp(),
        });
      });
      return id;
    }

    const batch = writeBatch(db);
    batch.set(doc(db, 'grns', id), {
      id,
      companyId: actor.companyId,
      ...data,
      status: 'Draft',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: actor.uid,
      updatedBy: actor.uid,
    });
    const logId = makeLogId();
    batch.set(doc(db, 'audit_logs', logId), {
      id: logId,
      companyId: actor.companyId,
      branchId: data.branchId,
      warehouseId: data.warehouseId,
      userId: actor.uid,
      userEmail: actor.email,
      userName: actor.displayName,
      module: 'grn',
      action: 'CREATE',
      entityType: 'GRN',
      entityId: id,
      entityLabel: data.grnNumber,
      summary: `Created Draft GRN ${data.grnNumber} against PO ${data.poNumber}`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return id;
  } catch (err) {
    if (err instanceof Error && !isFirestoreError(err)) {
      throw err;
    }
    handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `grns/${id}`);
  }
}

export async function submitGrnForApproval(
  actor: AuditActor,
  grn: GrnRecord,
): Promise<void> {
  if (!grn.items || grn.items.length === 0) {
    throw new Error(`GRN ${grn.grnNumber} has no line items to submit.`);
  }
  try {
    await runTransaction(db, async (tx) => {
      const grnRef = doc(db, 'grns', grn.id);
      const grnSnap = await tx.get(grnRef);
      if (!grnSnap.exists()) {
        throw new Error(`GRN ${grn.grnNumber} was not found.`);
      }
      const live = grnSnap.data() as GrnRecord;
      if (live.status !== 'Draft') {
        throw new Error(`Only Draft GRNs can be submitted for approval. Current status: ${live.status}.`);
      }
      tx.update(grnRef, {
        status: 'Submitted',
        submittedBy: actor.displayName,
        submittedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        updatedBy: actor.uid,
      });
      const logId = makeLogId();
      tx.set(doc(db, 'audit_logs', logId), {
        id: logId,
        companyId: actor.companyId,
        branchId: live.branchId,
        warehouseId: live.warehouseId,
        userId: actor.uid,
        userEmail: actor.email,
        userName: actor.displayName,
        module: 'grn',
        action: 'SUBMIT',
        entityType: 'GRN',
        entityId: live.id,
        entityLabel: live.grnNumber,
        summary: `Submitted GRN ${live.grnNumber} for approval and stock posting`,
        status: 'success',
        createdAt: serverTimestamp(),
      });
    });
  } catch (err) {
    if (err instanceof Error && !isFirestoreError(err)) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, `grns/${grn.id}`);
  }
}

export async function rejectGrn(
  actor: AuditActor,
  grn: GrnRecord,
  reason: string,
): Promise<void> {
  const cleanReason = reason.trim() || 'Rejected during verification';
  try {
    await runTransaction(db, async (tx) => {
      const grnRef = doc(db, 'grns', grn.id);
      const grnSnap = await tx.get(grnRef);
      if (!grnSnap.exists()) {
        throw new Error(`GRN ${grn.grnNumber} was not found.`);
      }
      const live = grnSnap.data() as GrnRecord;
      if (live.status !== 'Draft' && live.status !== 'Submitted') {
        throw new Error(`GRN ${live.grnNumber} cannot be rejected from status ${live.status}.`);
      }
      tx.update(grnRef, {
        status: 'Rejected',
        rejectedBy: actor.displayName,
        rejectionReason: cleanReason,
        updatedAt: serverTimestamp(),
        updatedBy: actor.uid,
      });
      const logId = makeLogId();
      tx.set(doc(db, 'audit_logs', logId), {
        id: logId,
        companyId: actor.companyId,
        branchId: live.branchId,
        warehouseId: live.warehouseId,
        userId: actor.uid,
        userEmail: actor.email,
        userName: actor.displayName,
        module: 'grn',
        action: 'REJECT',
        entityType: 'GRN',
        entityId: live.id,
        entityLabel: live.grnNumber,
        summary: `Rejected GRN ${live.grnNumber}: ${cleanReason}`.slice(0, 490),
        status: 'success',
        createdAt: serverTimestamp(),
      });
    });
  } catch (err) {
    if (err instanceof Error && !isFirestoreError(err)) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, `grns/${grn.id}`);
  }
}

export async function approveAndPostGrn(
  actor: AuditActor,
  grn: GrnRecord,
  warehouse: Warehouse,
  productsMap: Map<string, Product>,
  po?: PurchaseOrder,
): Promise<void> {
  if (grn.status === 'POSTED' || grn.status === 'Approved') {
    throw new Error(`GRN ${grn.grnNumber} is already approved and posted to stock.`);
  }
  if (grn.status === 'Rejected') {
    throw new Error(`GRN ${grn.grnNumber} is Rejected and cannot be posted to stock.`);
  }
  try {
    await runTransaction(db, async (tx) => {
      // Phase 1: All reads must happen before any writes inside a Firestore transaction
      const grnRef = doc(db, 'grns', grn.id);
      const grnSnap = await tx.get(grnRef);
      if (!grnSnap.exists()) {
        throw new Error(`GRN ${grn.grnNumber} was not found.`);
      }
      const liveGrn = grnSnap.data() as GrnRecord;
      if (liveGrn.status === 'POSTED' || liveGrn.status === 'Approved') {
        throw new Error(`GRN ${liveGrn.grnNumber} has already been posted to stock.`);
      }
      if (liveGrn.status === 'Rejected') {
        throw new Error(`GRN ${liveGrn.grnNumber} is Rejected and cannot be posted to stock.`);
      }
      if (liveGrn.warehouseId !== warehouse.id) {
        throw new Error(`Warehouse mismatch for GRN ${liveGrn.grnNumber}.`);
      }

      const uniqueBalIds = Array.from(
        new Set(liveGrn.items.map((item) => `${liveGrn.warehouseId}__${item.productId}`)),
      );
      const existingBalMap = new Map<string, StockBalance>();
      for (const balId of uniqueBalIds) {
        const snap = await tx.get(doc(db, 'stock_balances', balId));
        if (snap.exists()) {
          existingBalMap.set(balId, snap.data() as StockBalance);
        }
      }

      const poIdToRead = liveGrn.poId || po?.id;
      let livePo: PurchaseOrder | null = null;
      if (poIdToRead) {
        const poSnap = await tx.get(doc(db, 'purchase_orders', poIdToRead));
        if (poSnap.exists()) {
          livePo = poSnap.data() as PurchaseOrder;
        }
      }

      // Aggregate stock balance deltas per unique product/warehouse key so duplicate lines never overwrite each other
      const nextBalMap = new Map<
        string,
        {
          exists: boolean;
          productId: string;
          productCode: string;
          productName: string;
          availableQty: number;
          damagedQty: number;
          rejectedQty: number;
          averageCost: number;
        }
      >();

      const acceptedByProduct = new Map<string, number>();

      for (const item of liveGrn.items) {
        const accepted = Math.max(0, Number(item.acceptedQuantity) || 0);
        const rejected = Math.max(0, Number(item.rejectedQuantity) || 0);
        const damaged = Math.max(0, Number(item.damageQuantity) || 0);
        const unitRate = Math.max(0, Number(item.unitRate) || 0);
        const balId = `${liveGrn.warehouseId}__${item.productId}`;
        const existingBal = existingBalMap.get(balId);
        const running = nextBalMap.get(balId);

        const prevQty = running ? running.availableQty : (existingBal?.availableQty ?? 0);
        const prevCost = running ? running.averageCost : (existingBal?.averageCost ?? unitRate);
        const nextQty = prevQty + accepted;
        const avgCost =
          nextQty > 0
            ? Math.round(((prevQty * prevCost + accepted * unitRate) / nextQty) * 100) / 100
            : unitRate;

        nextBalMap.set(balId, {
          exists: Boolean(existingBal),
          productId: item.productId,
          productCode: item.productCode,
          productName: item.productName,
          availableQty: nextQty,
          damagedQty: (running ? running.damagedQty : (existingBal?.damagedQty ?? 0)) + damaged,
          rejectedQty: (running ? running.rejectedQty : (existingBal?.rejectedQty ?? 0)) + rejected,
          averageCost: avgCost,
        });

        acceptedByProduct.set(
          item.productId,
          (acceptedByProduct.get(item.productId) ?? 0) + accepted,
        );
      }

      // Phase 2: All writes execute atomically
      tx.update(grnRef, {
        status: 'POSTED',
        approvedBy: actor.displayName,
        approvedAt: serverTimestamp(),
        postedBy: actor.displayName,
        postedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        updatedBy: actor.uid,
      });

      const firstItemByBal = new Map<string, (typeof liveGrn.items)[number]>();
      for (const item of liveGrn.items) {
        const key = `${liveGrn.warehouseId}__${item.productId}`;
        if (!firstItemByBal.has(key)) firstItemByBal.set(key, item);
      }

      for (const [balId, state] of nextBalMap.entries()) {
        const sample = firstItemByBal.get(balId);
        const variantFields = {
          ...(sample?.vlModelId ? { vlModelId: sample.vlModelId, vlModelCode: sample.vlModelCode || '', vlModelName: sample.vlModelName || '' } : {}),
          ...(sample?.colourId ? { colourId: sample.colourId, colourCode: sample.colourCode || '', colourName: sample.colourName || '', colour: sample.colourName || '' } : {}),
          ...(sample?.batteryId ? { batteryId: sample.batteryId, batteryCode: sample.batteryCode || '', batteryName: sample.batteryName || '' } : {}),
          ...(sample?.chargerId ? { chargerId: sample.chargerId, chargerCode: sample.chargerCode || '', chargerName: sample.chargerName || '' } : {}),
          ...(sample?.bomVersion ? { bomVersion: sample.bomVersion } : {}),
        };
        if (state.exists) {
          tx.update(doc(db, 'stock_balances', balId), {
            availableQty: state.availableQty,
            damagedQty: state.damagedQty,
            rejectedQty: state.rejectedQty,
            averageCost: state.averageCost,
            ...variantFields,
            updatedAt: serverTimestamp(),
          });
        } else {
          const prod = productsMap.get(state.productId);
          tx.set(doc(db, 'stock_balances', balId), {
            id: balId,
            companyId: actor.companyId,
            warehouseId: liveGrn.warehouseId,
            warehouseName: warehouse.name,
            productId: state.productId,
            productCode: state.productCode,
            productName: state.productName,
            productType: prod?.productType ?? 'Raw Materials',
            model: sample?.vlModelName || prod?.model || '',
            colour: sample?.colourName || prod?.colour || '',
            sellingPrice: prod?.salesPrice ?? 0,
            availableQty: state.availableQty,
            reservedQty: 0,
            inTransitQty: 0,
            damagedQty: state.damagedQty,
            rejectedQty: state.rejectedQty,
            averageCost: state.averageCost,
            ...variantFields,
            updatedAt: serverTimestamp(),
          });
        }
      }

      liveGrn.items.forEach((item, idx) => {
        const accepted = Math.max(0, Number(item.acceptedQuantity) || 0);
        const rejected = Math.max(0, Number(item.rejectedQuantity) || 0);
        const damaged = Math.max(0, Number(item.damageQuantity) || 0);
        if (accepted > 0) {
          const moveId = `${makeMoveId()}-${idx}`;
          tx.set(doc(db, 'stock_movements', moveId), {
            id: moveId,
            companyId: actor.companyId,
            transactionType: 'GRN_INWARD',
            productId: item.productId,
            productCode: item.productCode,
            productName: item.productName,
            ...(item.vlModelId ? { vlModelId: item.vlModelId, vlModelCode: item.vlModelCode || '', vlModelName: item.vlModelName || '' } : {}),
            ...(item.colourId ? { colourId: item.colourId, colourCode: item.colourCode || '', colourName: item.colourName || '' } : {}),
            ...(item.batteryId ? { batteryId: item.batteryId, batteryCode: item.batteryCode || '', batteryName: item.batteryName || '' } : {}),
            ...(item.chargerId ? { chargerId: item.chargerId, chargerCode: item.chargerCode || '', chargerName: item.chargerName || '' } : {}),
            ...(item.bomVersion ? { bomVersion: item.bomVersion } : {}),
            quantity: accepted,
            sourceWarehouseId: '',
            destinationWarehouseId: liveGrn.warehouseId,
            referenceType: 'GRN',
            referenceId: liveGrn.id,
            referenceNumber: liveGrn.grnNumber,
            remarks: `GRN posted against PO ${liveGrn.poNumber} (Rejected: ${rejected}, Damaged: ${damaged})`,
            approvalStatus: 'Approved',
            transactionDate: liveGrn.receivedDate,
            createdBy: actor.uid,
            createdAt: serverTimestamp(),
          });
        }
      });

      if (livePo) {
        const updatedItems = livePo.items.map((poItem) => {
          const rec = (poItem.receivedQuantity || 0) + (acceptedByProduct.get(poItem.productId) || 0);
          return { ...poItem, receivedQuantity: rec };
        });
        const allFull = updatedItems.every((i) => i.receivedQuantity >= i.quantity);
        const anyRec = updatedItems.some((i) => i.receivedQuantity > 0);
        const nextPoStatus: PurchaseOrderStatus = allFull
          ? 'Fully Received'
          : anyRec
            ? 'Partially Received'
            : livePo.status;
        tx.update(doc(db, 'purchase_orders', livePo.id), {
          items: updatedItems,
          status: nextPoStatus,
          updatedAt: serverTimestamp(),
          updatedBy: actor.uid,
        });
      }

      const logId = makeLogId();
      tx.set(doc(db, 'audit_logs', logId), {
        id: logId,
        companyId: actor.companyId,
        branchId: liveGrn.branchId,
        warehouseId: liveGrn.warehouseId,
        userId: actor.uid,
        userEmail: actor.email,
        userName: actor.displayName,
        module: 'grn',
        action: 'APPROVE_POST',
        entityType: 'GRN',
        entityId: liveGrn.id,
        entityLabel: liveGrn.grnNumber,
        summary: `Approved & posted GRN ${liveGrn.grnNumber} (POSTED) and updated stock in ${warehouse.name}`,
        status: 'success',
        createdAt: serverTimestamp(),
      });
    });
  } catch (err) {
    if (err instanceof Error && !isFirestoreError(err)) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, `grns/${grn.id}`);
  }
}

// ---------------------------------------------------------------------------
// Inter-Warehouse Stock Transfers
// ---------------------------------------------------------------------------
export async function listStockTransfers(actor: AuditActor): Promise<StockTransfer[]> {
  const rows = await listCompanyDocs<StockTransfer>('stock_transfers', actor);
  return rows.sort((a, b) => (b.transferDate || '').localeCompare(a.transferDate || ''));
}

export async function createStockTransfer(
  actor: AuditActor,
  data: Omit<StockTransfer, 'id' | 'companyId' | 'status' | 'createdAt' | 'updatedAt' | 'createdBy' | 'updatedBy'>,
): Promise<string> {
  if (data.sourceWarehouseId === data.destinationWarehouseId) {
    throw new Error('Source and destination warehouses cannot be the same.');
  }
  const id = slugifyId('trf', data.transferNumber);
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'stock_transfers', id), {
      id,
      companyId: actor.companyId,
      ...data,
      status: 'Requested',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: actor.uid,
      updatedBy: actor.uid,
    });
    const logId = makeLogId();
    batch.set(doc(db, 'audit_logs', logId), {
      id: logId,
      companyId: actor.companyId,
      warehouseId: data.sourceWarehouseId,
      userId: actor.uid,
      userEmail: actor.email,
      userName: actor.displayName,
      module: 'transfers',
      action: 'CREATE',
      entityType: 'StockTransfer',
      entityId: id,
      entityLabel: data.transferNumber,
      summary: `Requested transfer ${data.transferNumber}: ${data.quantity} of ${data.productName}`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `stock_transfers/${id}`);
  }
}

export async function advanceStockTransfer(
  actor: AuditActor,
  transfer: StockTransfer,
  nextStatus: StockTransferStatus,
  allowNegativeStock: boolean,
): Promise<void> {
  try {
    const srcBalId = `${transfer.sourceWarehouseId}__${transfer.productId}`;
    const dstBalId = `${transfer.destinationWarehouseId}__${transfer.productId}`;
    const srcSnap = await getDoc(doc(db, 'stock_balances', srcBalId));
    const dstSnap = await getDoc(doc(db, 'stock_balances', dstBalId));
    const srcBal = srcSnap.exists() ? (srcSnap.data() as StockBalance) : null;
    const dstBal = dstSnap.exists() ? (dstSnap.data() as StockBalance) : null;

    const batch = writeBatch(db);

    if (nextStatus === 'Dispatched') {
      const avail = srcBal?.availableQty ?? 0;
      if (!allowNegativeStock && avail < transfer.quantity) {
        throw new Error(`Insufficient stock in ${transfer.sourceWarehouseName}. Available: ${avail}`);
      }
      batch.update(doc(db, 'stock_balances', srcBalId), {
        availableQty: avail - transfer.quantity,
        updatedAt: serverTimestamp(),
      });
      if (dstBal) {
        batch.update(doc(db, 'stock_balances', dstBalId), {
          inTransitQty: (dstBal.inTransitQty ?? 0) + transfer.quantity,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(doc(db, 'stock_balances', dstBalId), {
          id: dstBalId,
          companyId: actor.companyId,
          warehouseId: transfer.destinationWarehouseId,
          warehouseName: transfer.destinationWarehouseName,
          productId: transfer.productId,
          productCode: transfer.productCode,
          productName: transfer.productName,
          productType: srcBal?.productType ?? 'Spare Parts',
          model: srcBal?.model ?? '',
          colour: srcBal?.colour ?? '',
          availableQty: 0,
          reservedQty: 0,
          inTransitQty: transfer.quantity,
          damagedQty: 0,
          rejectedQty: 0,
          averageCost: srcBal?.averageCost ?? 0,
          updatedAt: serverTimestamp(),
        });
      }
      const moveId = makeMoveId();
      batch.set(doc(db, 'stock_movements', moveId), {
        id: moveId,
        companyId: actor.companyId,
        transactionType: 'TRANSFER_OUT',
        productId: transfer.productId,
        productCode: transfer.productCode,
        productName: transfer.productName,
        quantity: -transfer.quantity,
        sourceWarehouseId: transfer.sourceWarehouseId,
        destinationWarehouseId: transfer.destinationWarehouseId,
        referenceType: 'StockTransfer',
        referenceId: transfer.id,
        referenceNumber: transfer.transferNumber,
        remarks: `Dispatched to ${transfer.destinationWarehouseName}`,
        approvalStatus: 'Approved',
        transactionDate: new Date().toISOString().slice(0, 10),
        createdBy: actor.uid,
        createdAt: serverTimestamp(),
      });
    } else if (nextStatus === 'Received' || nextStatus === 'Completed') {
      if (transfer.status === 'Dispatched' || transfer.status === 'In Transit') {
        if (dstBal) {
          batch.update(doc(db, 'stock_balances', dstBalId), {
            availableQty: (dstBal.availableQty ?? 0) + transfer.quantity,
            inTransitQty: Math.max(0, (dstBal.inTransitQty ?? 0) - transfer.quantity),
            updatedAt: serverTimestamp(),
          });
        }
        const moveId = makeMoveId();
        batch.set(doc(db, 'stock_movements', moveId), {
          id: moveId,
          companyId: actor.companyId,
          transactionType: 'TRANSFER_IN',
          productId: transfer.productId,
          productCode: transfer.productCode,
          productName: transfer.productName,
          quantity: transfer.quantity,
          sourceWarehouseId: transfer.sourceWarehouseId,
          destinationWarehouseId: transfer.destinationWarehouseId,
          referenceType: 'StockTransfer',
          referenceId: transfer.id,
          referenceNumber: transfer.transferNumber,
          remarks: `Received at ${transfer.destinationWarehouseName}`,
          approvalStatus: 'Approved',
          transactionDate: new Date().toISOString().slice(0, 10),
          createdBy: actor.uid,
          createdAt: serverTimestamp(),
        });
      }
    }

    batch.update(doc(db, 'stock_transfers', transfer.id), {
      status: nextStatus,
      updatedAt: serverTimestamp(),
      updatedBy: actor.uid,
    });

    const logId = makeLogId();
    batch.set(doc(db, 'audit_logs', logId), {
      id: logId,
      companyId: actor.companyId,
      warehouseId: transfer.sourceWarehouseId,
      userId: actor.uid,
      userEmail: actor.email,
      userName: actor.displayName,
      module: 'transfers',
      action: 'STATUS_CHANGE',
      entityType: 'StockTransfer',
      entityId: transfer.id,
      entityLabel: transfer.transferNumber,
      summary: `Transfer ${transfer.transferNumber} updated to ${nextStatus}`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `stock_transfers/${transfer.id}`);
  }
}

// ---------------------------------------------------------------------------
// Import Shipments & Landed Cost
// ---------------------------------------------------------------------------
export async function listImportShipments(actor: AuditActor): Promise<ImportShipment[]> {
  const rows = await listCompanyDocs<ImportShipment>('import_shipments', actor);
  return rows.sort((a, b) => (b.etaDate || '').localeCompare(a.etaDate || ''));
}

export async function saveImportShipment(
  actor: AuditActor,
  data: Omit<ImportShipment, 'id' | 'companyId' | 'createdAt' | 'updatedAt' | 'createdBy' | 'updatedBy'>,
  existingId?: string,
): Promise<string> {
  const id = existingId || slugifyId('imp', data.shipmentNumber);
  try {
    const batch = writeBatch(db);
    if (existingId) {
      batch.update(doc(db, 'import_shipments', id), {
        ...data,
        updatedAt: serverTimestamp(),
        updatedBy: actor.uid,
      });
    } else {
      batch.set(doc(db, 'import_shipments', id), {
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
      warehouseId: data.warehouseId,
      userId: actor.uid,
      userEmail: actor.email,
      userName: actor.displayName,
      module: 'imports',
      action: existingId ? 'UPDATE' : 'CREATE',
      entityType: 'ImportShipment',
      entityId: id,
      entityLabel: data.shipmentNumber,
      summary: `${existingId ? 'Updated' : 'Recorded'} import shipment ${data.shipmentNumber} (Landed: ₹${data.totalLandedCostInr.toFixed(2)})`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return id;
  } catch (err) {
    handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `import_shipments/${id}`);
  }
}

export async function receiveImportShipmentToStock(
  actor: AuditActor,
  shipment: ImportShipment,
  warehouse: Warehouse,
  productsMap: Map<string, Product>,
): Promise<void> {
  if (shipment.status === 'Received') {
    throw new Error('This import shipment has already been posted to warehouse stock.');
  }
  try {
    const balMap = new Map<string, StockBalance>();
    for (const item of shipment.items) {
      const balId = `${shipment.warehouseId}__${item.productId}`;
      const snap = await getDoc(doc(db, 'stock_balances', balId));
      if (snap.exists()) balMap.set(balId, snap.data() as StockBalance);
    }

    const batch = writeBatch(db);
    batch.update(doc(db, 'import_shipments', shipment.id), {
      status: 'Received',
      updatedAt: serverTimestamp(),
      updatedBy: actor.uid,
    });

    const today = new Date().toISOString().slice(0, 10);
    for (const item of shipment.items) {
      const balId = `${shipment.warehouseId}__${item.productId}`;
      const existing = balMap.get(balId);
      const prod = productsMap.get(item.productId);
      const prevQty = existing?.availableQty ?? 0;
      const nextQty = prevQty + item.quantity;
      const avgCost =
        nextQty > 0
          ? Math.round(
              ((prevQty * (existing?.averageCost ?? item.landedUnitCostInr) +
                item.quantity * item.landedUnitCostInr) /
                nextQty) *
                100,
            ) / 100
          : item.landedUnitCostInr;

      if (existing) {
        batch.update(doc(db, 'stock_balances', balId), {
          availableQty: nextQty,
          averageCost: avgCost,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(doc(db, 'stock_balances', balId), {
          id: balId,
          companyId: actor.companyId,
          warehouseId: shipment.warehouseId,
          warehouseName: warehouse.name,
          productId: item.productId,
          productCode: prod?.productCode ?? item.productId,
          productName: item.productName,
          productType: prod?.productType ?? 'Raw Materials',
          model: prod?.model ?? '',
          colour: prod?.colour ?? '',
          availableQty: nextQty,
          reservedQty: 0,
          inTransitQty: 0,
          damagedQty: 0,
          rejectedQty: 0,
          averageCost: avgCost,
          updatedAt: serverTimestamp(),
        });
      }

      const moveId = makeMoveId();
      batch.set(doc(db, 'stock_movements', moveId), {
        id: moveId,
        companyId: actor.companyId,
        transactionType: 'GRN_INWARD',
        productId: item.productId,
        productCode: prod?.productCode ?? item.productId,
        productName: item.productName,
        quantity: item.quantity,
        sourceWarehouseId: '',
        destinationWarehouseId: shipment.warehouseId,
        referenceType: 'ImportShipment',
        referenceId: shipment.id,
        referenceNumber: shipment.shipmentNumber,
        remarks: `Import landed receipt @ ₹${item.landedUnitCostInr}/unit (BOE: ${shipment.billOfEntryNo || 'N/A'})`,
        approvalStatus: 'Approved',
        transactionDate: today,
        createdBy: actor.uid,
        createdAt: serverTimestamp(),
      });
    }

    const logId = makeLogId();
    batch.set(doc(db, 'audit_logs', logId), {
      id: logId,
      companyId: actor.companyId,
      warehouseId: shipment.warehouseId,
      userId: actor.uid,
      userEmail: actor.email,
      userName: actor.displayName,
      module: 'imports',
      action: 'RECEIVE_STOCK',
      entityType: 'ImportShipment',
      entityId: shipment.id,
      entityLabel: shipment.shipmentNumber,
      summary: `Received import shipment ${shipment.shipmentNumber} into ${warehouse.name} with landed cost`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `import_shipments/${shipment.id}`);
  }
}
