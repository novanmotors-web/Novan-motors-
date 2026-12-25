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
  BillOfMaterials,
  Product,
  ProductionOrder,
  ProductionStatus,
  QualityCheck,
  StockBalance,
  VehicleSerial,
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
// Bill of Materials (BOM)
// ---------------------------------------------------------------------------
export async function listBoms(actor: AuditActor): Promise<BillOfMaterials[]> {
  const rows = await listCompanyDocs<BillOfMaterials>('boms', actor);
  return rows.sort((a, b) => a.vehicleModel.localeCompare(b.vehicleModel));
}

export async function saveBom(
  actor: AuditActor,
  data: Omit<BillOfMaterials, 'id' | 'companyId' | 'createdAt' | 'updatedAt' | 'createdBy' | 'updatedBy'>,
  existingId?: string,
): Promise<string> {
  const id = existingId || slugifyId('bom', data.bomCode || data.vehicleModel);
  try {
    const batch = writeBatch(db);
    if (existingId) {
      batch.update(doc(db, 'boms', id), {
        ...data,
        updatedAt: serverTimestamp(),
        updatedBy: actor.uid,
      });
    } else {
      batch.set(doc(db, 'boms', id), {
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
      userId: actor.uid,
      userEmail: actor.email,
      userName: actor.displayName,
      module: 'bom',
      action: existingId ? 'UPDATE' : 'CREATE',
      entityType: 'BillOfMaterials',
      entityId: id,
      entityLabel: `${data.bomCode} · ${data.vehicleModel}`,
      summary: `${existingId ? 'Updated' : 'Created'} BOM ${data.bomCode} for ${data.vehicleModel}`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return id;
  } catch (err) {
    handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `boms/${id}`);
  }
}

// ---------------------------------------------------------------------------
// Production Orders & BOM Material Issue
// ---------------------------------------------------------------------------
export async function listProductionOrders(actor: AuditActor): Promise<ProductionOrder[]> {
  const rows = await listCompanyDocs<ProductionOrder>('production_orders', actor);
  const filtered = actor.isAdmin
    ? rows
    : rows.filter((r) => actor.warehouseIds.includes(r.warehouseId));
  return filtered.sort((a, b) => (b.productionDate || '').localeCompare(a.productionDate || ''));
}

export async function saveProductionOrder(
  actor: AuditActor,
  data: Omit<ProductionOrder, 'id' | 'companyId' | 'createdAt' | 'updatedAt' | 'createdBy' | 'updatedBy'>,
  existingId?: string,
): Promise<string> {
  const id = existingId || slugifyId('prdord', data.orderNumber);
  try {
    const batch = writeBatch(db);
    if (existingId) {
      batch.update(doc(db, 'production_orders', id), {
        ...data,
        updatedAt: serverTimestamp(),
        updatedBy: actor.uid,
      });
    } else {
      batch.set(doc(db, 'production_orders', id), {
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
      module: 'manufacturing',
      action: existingId ? 'UPDATE' : 'CREATE',
      entityType: 'ProductionOrder',
      entityId: id,
      entityLabel: data.orderNumber,
      summary: `${existingId ? 'Updated' : 'Created'} Production Order ${data.orderNumber} (${data.vehicleModel} x ${data.plannedQuantity})`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return id;
  } catch (err) {
    handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `production_orders/${id}`);
  }
}

export async function issueBomMaterialsForProduction(
  actor: AuditActor,
  order: ProductionOrder,
  bom: BillOfMaterials,
  warehouse: Warehouse,
  allowNegativeStock: boolean,
): Promise<void> {
  try {
    const balMap = new Map<string, StockBalance>();
    for (const comp of bom.components) {
      const balId = `${order.warehouseId}__${comp.productId}`;
      const snap = await getDoc(doc(db, 'stock_balances', balId));
      if (snap.exists()) {
        balMap.set(balId, snap.data() as StockBalance);
      }
    }

    const batch = writeBatch(db);
    let totalMaterialCost = 0;
    const today = new Date().toISOString().slice(0, 10);

    for (const comp of bom.components) {
      const needed = comp.requiredQty * order.plannedQuantity;
      const balId = `${order.warehouseId}__${comp.productId}`;
      const bal = balMap.get(balId);
      const avail = bal?.availableQty ?? 0;
      if (!allowNegativeStock && avail < needed) {
        throw new Error(
          `Insufficient ${comp.componentName} in ${warehouse.name}. Required: ${needed}, Available: ${avail}`,
        );
      }
      const unitCost = bal?.averageCost || comp.standardCost || 0;
      totalMaterialCost += needed * unitCost;

      if (bal) {
        batch.update(doc(db, 'stock_balances', balId), {
          availableQty: avail - needed,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(doc(db, 'stock_balances', balId), {
          id: balId,
          companyId: actor.companyId,
          warehouseId: order.warehouseId,
          warehouseName: warehouse.name,
          productId: comp.productId,
          productCode: comp.productCode,
          productName: comp.componentName,
          productType: 'Raw Materials',
          model: '',
          colour: '',
          availableQty: -needed,
          reservedQty: 0,
          inTransitQty: 0,
          damagedQty: 0,
          rejectedQty: 0,
          averageCost: unitCost,
          updatedAt: serverTimestamp(),
        });
      }

      const moveId = makeMoveId();
      batch.set(doc(db, 'stock_movements', moveId), {
        id: moveId,
        companyId: actor.companyId,
        transactionType: 'PRODUCTION_ISSUE',
        productId: comp.productId,
        productCode: comp.productCode,
        productName: comp.componentName,
        quantity: -needed,
        sourceWarehouseId: order.warehouseId,
        destinationWarehouseId: '',
        referenceType: 'ProductionOrder',
        referenceId: order.id,
        referenceNumber: order.orderNumber,
        remarks: `BOM issue for ${order.vehicleModel} (${order.plannedQuantity} units)`,
        approvalStatus: 'Approved',
        transactionDate: today,
        createdBy: actor.uid,
        createdAt: serverTimestamp(),
      });
    }

    const totalCost = Math.round((totalMaterialCost + (order.labourOverheadCost || 0)) * 100) / 100;
    const unitCost =
      order.plannedQuantity > 0
        ? Math.round((totalCost / order.plannedQuantity) * 100) / 100
        : 0;

    batch.update(doc(db, 'production_orders', order.id), {
      status: 'Materials Issued',
      totalMaterialCost: Math.round(totalMaterialCost * 100) / 100,
      unitProductionCost: unitCost,
      updatedAt: serverTimestamp(),
      updatedBy: actor.uid,
    });

    const logId = makeLogId();
    batch.set(doc(db, 'audit_logs', logId), {
      id: logId,
      companyId: actor.companyId,
      branchId: order.branchId,
      warehouseId: order.warehouseId,
      userId: actor.uid,
      userEmail: actor.email,
      userName: actor.displayName,
      module: 'manufacturing',
      action: 'MATERIAL_ISSUE',
      entityType: 'ProductionOrder',
      entityId: order.id,
      entityLabel: order.orderNumber,
      summary: `Issued BOM components for ${order.orderNumber} (Material Cost: ₹${totalMaterialCost.toFixed(2)})`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `production_orders/${order.id}`);
  }
}

export async function updateProductionOrderStatus(
  actor: AuditActor,
  order: ProductionOrder,
  nextStatus: ProductionStatus,
  finishedProduct?: Product,
  warehouse?: Warehouse,
): Promise<void> {
  try {
    const batch = writeBatch(db);
    let completedQty = order.completedQuantity;

    if (
      nextStatus === 'Finished Goods Approved' &&
      order.status !== 'Finished Goods Approved' &&
      finishedProduct &&
      warehouse
    ) {
      completedQty = order.plannedQuantity;
      const balId = `${order.warehouseId}__${finishedProduct.id}`;
      const snap = await getDoc(doc(db, 'stock_balances', balId));
      const existing = snap.exists() ? (snap.data() as StockBalance) : null;
      const prevQty = existing?.availableQty ?? 0;
      const nextQty = prevQty + completedQty;
      const unitCost = order.unitProductionCost || finishedProduct.purchasePrice || 0;

      if (existing) {
        batch.update(doc(db, 'stock_balances', balId), {
          availableQty: nextQty,
          averageCost: unitCost || existing.averageCost,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(doc(db, 'stock_balances', balId), {
          id: balId,
          companyId: actor.companyId,
          warehouseId: order.warehouseId,
          warehouseName: warehouse.name,
          productId: finishedProduct.id,
          productCode: finishedProduct.productCode,
          productName: finishedProduct.name,
          productType: finishedProduct.productType,
          model: finishedProduct.model || order.vehicleModel,
          colour: order.colour || finishedProduct.colour || '',
          availableQty: nextQty,
          reservedQty: 0,
          inTransitQty: 0,
          damagedQty: 0,
          rejectedQty: 0,
          averageCost: unitCost,
          updatedAt: serverTimestamp(),
        });
      }

      const moveId = makeMoveId();
      batch.set(doc(db, 'stock_movements', moveId), {
        id: moveId,
        companyId: actor.companyId,
        transactionType: 'PRODUCTION_FG',
        productId: finishedProduct.id,
        productCode: finishedProduct.productCode,
        productName: finishedProduct.name,
        quantity: completedQty,
        sourceWarehouseId: '',
        destinationWarehouseId: order.warehouseId,
        referenceType: 'ProductionOrder',
        referenceId: order.id,
        referenceNumber: order.orderNumber,
        remarks: `Finished EV assembly receipt (${order.vehicleModel})`,
        approvalStatus: 'Approved',
        transactionDate: new Date().toISOString().slice(0, 10),
        createdBy: actor.uid,
        createdAt: serverTimestamp(),
      });
    }

    batch.update(doc(db, 'production_orders', order.id), {
      status: nextStatus,
      completedQuantity: completedQty,
      updatedAt: serverTimestamp(),
      updatedBy: actor.uid,
    });

    const logId = makeLogId();
    batch.set(doc(db, 'audit_logs', logId), {
      id: logId,
      companyId: actor.companyId,
      branchId: order.branchId,
      warehouseId: order.warehouseId,
      userId: actor.uid,
      userEmail: actor.email,
      userName: actor.displayName,
      module: 'manufacturing',
      action: 'STATUS_CHANGE',
      entityType: 'ProductionOrder',
      entityId: order.id,
      entityLabel: order.orderNumber,
      summary: `Production Order ${order.orderNumber} updated to ${nextStatus}`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `production_orders/${order.id}`);
  }
}

// ---------------------------------------------------------------------------
// Vehicle Serial Traceability & Quality Control
// ---------------------------------------------------------------------------
export async function listVehicleSerials(actor: AuditActor): Promise<VehicleSerial[]> {
  const rows = await listCompanyDocs<VehicleSerial>('vehicle_serials', actor, 500);
  return rows.sort((a, b) => (b.productionDate || '').localeCompare(a.productionDate || ''));
}

export async function registerVehicleSerial(
  actor: AuditActor,
  data: Omit<VehicleSerial, 'id' | 'companyId' | 'createdAt' | 'updatedAt' | 'createdBy'>,
  existingSerials: VehicleSerial[],
): Promise<string> {
  const vNum = data.vehicleNumber.trim().toUpperCase();
  const cNum = data.chassisNumber.trim().toUpperCase();
  const mNum = data.motorNumber.trim().toUpperCase();

  if (existingSerials.some((s) => s.vehicleNumber.toUpperCase() === vNum)) {
    throw new Error(`Duplicate Vehicle Number detected: ${vNum}`);
  }
  if (existingSerials.some((s) => s.chassisNumber.toUpperCase() === cNum)) {
    throw new Error(`Duplicate Chassis Number detected: ${cNum}`);
  }
  if (mNum && existingSerials.some((s) => s.motorNumber.toUpperCase() === mNum)) {
    throw new Error(`Duplicate Motor Number detected: ${mNum}`);
  }

  const id = slugifyId('veh', cNum || vNum);
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'vehicle_serials', id), {
      id,
      companyId: actor.companyId,
      ...data,
      vehicleNumber: vNum,
      chassisNumber: cNum,
      motorNumber: mNum,
      controllerNumber: data.controllerNumber.trim().toUpperCase(),
      batteryNumber: data.batteryNumber.trim().toUpperCase(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: actor.uid,
    });
    const logId = makeLogId();
    batch.set(doc(db, 'audit_logs', logId), {
      id: logId,
      companyId: actor.companyId,
      warehouseId: data.warehouseId,
      userId: actor.uid,
      userEmail: actor.email,
      userName: actor.displayName,
      module: 'manufacturing',
      action: 'REGISTER_VEHICLE',
      entityType: 'VehicleSerial',
      entityId: id,
      entityLabel: `${vNum} / ${cNum}`,
      summary: `Registered EV chassis ${cNum} & motor ${mNum} (${data.vehicleModel})`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `vehicle_serials/${id}`);
  }
}

export async function listQualityChecks(actor: AuditActor): Promise<QualityCheck[]> {
  const rows = await listCompanyDocs<QualityCheck>('quality_checks', actor);
  return rows.sort((a, b) => (b.inspectionDate || '').localeCompare(a.inspectionDate || ''));
}

export async function saveQualityCheck(
  actor: AuditActor,
  data: Omit<QualityCheck, 'id' | 'companyId' | 'createdAt' | 'createdBy'>,
): Promise<string> {
  const id = slugifyId('qc', data.inspectionNumber || data.chassisNumber);
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'quality_checks', id), {
      id,
      companyId: actor.companyId,
      ...data,
      createdAt: serverTimestamp(),
      createdBy: actor.uid,
    });
    if (data.vehicleSerialId) {
      batch.update(doc(db, 'vehicle_serials', data.vehicleSerialId), {
        qcStatus: data.testResult,
        qualityInspector: data.inspector,
        lifecycleStatus: data.testResult === 'Passed' ? 'Available' : 'In Assembly',
        updatedAt: serverTimestamp(),
      });
    }
    const logId = makeLogId();
    batch.set(doc(db, 'audit_logs', logId), {
      id: logId,
      companyId: actor.companyId,
      userId: actor.uid,
      userEmail: actor.email,
      userName: actor.displayName,
      module: 'qc',
      action: 'CREATE',
      entityType: 'QualityCheck',
      entityId: id,
      entityLabel: `${data.inspectionNumber} · ${data.chassisNumber}`,
      summary: `QC ${data.stage} for ${data.chassisNumber}: ${data.testResult}`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `quality_checks/${id}`);
  }
}
