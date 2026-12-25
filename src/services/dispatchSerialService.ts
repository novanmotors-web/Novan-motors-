import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase.ts';
import {
  computeDispatchReadiness,
  evaluateVehicleReadiness,
  isDispatchCompletedStatus,
  normalizeSerial,
  validateDispatchVehicles,
} from '../lib/dispatchSerialRules.ts';
import { slugifyId } from '../lib/validators.ts';
import type { AuditActor } from './erpService.ts';
import type {
  ComponentSerial,
  ComponentSerialType,
  DispatchRecord,
  DispatchVehicleLine,
  SerialHistoryAction,
  SerialHistoryEntry,
  StockBalance,
  VehicleSerial,
} from '../types/erp.ts';

function makeId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function makeCompDocId(companyId: string, type: ComponentSerialType, serial: string): string {
  return slugifyId('cs', `${companyId.slice(0, 10)}-${type}-${normalizeSerial(serial)}`);
}

// ---------------------------------------------------------------------------
// Real-time Subscriptions (bounded with limit() for quota efficiency)
// ---------------------------------------------------------------------------
export function subscribeDispatches(
  actor: AuditActor,
  onData: (rows: DispatchRecord[]) => void,
  onError?: (err: unknown) => void,
): Unsubscribe {
  const q = query(
    collection(db, 'dispatches'),
    where('companyId', '==', actor.companyId),
    limit(300),
  );
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => d.data() as DispatchRecord)
        .sort((a, b) => (b.dispatchDate || '').localeCompare(a.dispatchDate || ''));
      onData(rows);
    },
    (err) => {
      if (onError) onError(err);
      else handleFirestoreError(err, OperationType.LIST, 'dispatches');
    },
  );
}

export function subscribeComponentSerials(
  actor: AuditActor,
  onData: (rows: ComponentSerial[]) => void,
  onError?: (err: unknown) => void,
): Unsubscribe {
  const q = query(
    collection(db, 'component_serials'),
    where('companyId', '==', actor.companyId),
    limit(500),
  );
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => d.data() as ComponentSerial)
        .sort((a, b) => a.componentType.localeCompare(b.componentType) || a.serialNumber.localeCompare(b.serialNumber));
      onData(rows);
    },
    (err) => {
      if (onError) onError(err);
      else handleFirestoreError(err, OperationType.LIST, 'component_serials');
    },
  );
}

export function subscribeSerialHistory(
  actor: AuditActor,
  onData: (rows: SerialHistoryEntry[]) => void,
  onError?: (err: unknown) => void,
): Unsubscribe {
  const q = query(
    collection(db, 'serial_number_history'),
    where('companyId', '==', actor.companyId),
    limit(400),
  );
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => d.data() as SerialHistoryEntry)
        .sort((a, b) => {
          const ta = (a.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
          const tb = (b.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
          return tb - ta;
        });
      onData(rows);
    },
    (err) => {
      if (onError) onError(err);
      else handleFirestoreError(err, OperationType.LIST, 'serial_number_history');
    },
  );
}

export function subscribeVehicleSerials(
  actor: AuditActor,
  onData: (rows: VehicleSerial[]) => void,
  onError?: (err: unknown) => void,
): Unsubscribe {
  const q = query(
    collection(db, 'vehicle_serials'),
    where('companyId', '==', actor.companyId),
    limit(500),
  );
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => d.data() as VehicleSerial)
        .sort((a, b) => (b.productionDate || '').localeCompare(a.productionDate || ''));
      onData(rows);
    },
    (err) => {
      if (onError) onError(err);
      else handleFirestoreError(err, OperationType.LIST, 'vehicle_serials');
    },
  );
}

export async function listComponentSerials(actor: AuditActor): Promise<ComponentSerial[]> {
  try {
    const q = query(
      collection(db, 'component_serials'),
      where('companyId', '==', actor.companyId),
      limit(500),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as ComponentSerial);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'component_serials');
  }
}

// ---------------------------------------------------------------------------
// Component Serial Registration (Linked to Central Inventory & Stock Ledger)
// ---------------------------------------------------------------------------
export async function registerComponentSerial(
  actor: AuditActor,
  input: {
    warehouseId: string;
    warehouseName: string;
    productId: string;
    productCode: string;
    productName: string;
    componentType: ComponentSerialType;
    serialNumber: string;
    grnNumber?: string;
    remarks?: string;
    status?: ComponentSerial['status'];
  },
  existingSerials: ComponentSerial[],
): Promise<string> {
  const norm = normalizeSerial(input.serialNumber);
  if (!norm || norm.length < 3) {
    throw new Error('Serial number must be at least 3 characters.');
  }
  const dup = existingSerials.find(
    (s) => s.componentType === input.componentType && normalizeSerial(s.serialNumber) === norm,
  );
  if (dup) {
    throw new Error(
      `Duplicate ${input.componentType} serial "${norm}" already exists (Status: ${dup.status}).`,
    );
  }

  const id = makeCompDocId(actor.companyId, input.componentType, norm);
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'component_serials', id), {
      id,
      companyId: actor.companyId,
      warehouseId: input.warehouseId,
      warehouseName: input.warehouseName,
      productId: input.productId,
      productCode: input.productCode,
      productName: input.productName,
      componentType: input.componentType,
      serialNumber: norm,
      status: input.status ?? 'AVAILABLE',
      allocatedDispatchId: '',
      allocatedDispatchNumber: '',
      allocatedChassisNumber: '',
      invoiceId: '',
      invoiceNumber: '',
      grnNumber: input.grnNumber?.trim() || '',
      remarks: input.remarks?.trim() || '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: actor.uid,
      updatedBy: actor.uid,
    });

    const histId = makeId('sh');
    batch.set(doc(db, 'serial_number_history', histId), {
      id: histId,
      companyId: actor.companyId,
      warehouseId: input.warehouseId,
      componentType: input.componentType,
      serialNumber: norm,
      chassisNumber: input.componentType === 'Chassis' ? norm : '',
      action: 'REGISTERED' as SerialHistoryAction,
      previousStatus: '',
      nextStatus: input.status ?? 'AVAILABLE',
      referenceType: 'ComponentSerial',
      referenceId: id,
      referenceNumber: input.grnNumber?.trim() || norm,
      remarks: input.remarks?.trim() || `Registered ${input.componentType} serial in ${input.warehouseName}`,
      actorName: actor.displayName,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
    });

    const logId = makeId('log');
    batch.set(doc(db, 'audit_logs', logId), {
      id: logId,
      companyId: actor.companyId,
      warehouseId: input.warehouseId,
      userId: actor.uid,
      userEmail: actor.email,
      userName: actor.displayName,
      module: 'dispatch',
      action: 'REGISTER_COMPONENT_SERIAL',
      entityType: 'ComponentSerial',
      entityId: id,
      entityLabel: `${input.componentType}: ${norm}`,
      summary: `Registered ${input.componentType} serial ${norm} in ${input.warehouseName}`,
      status: 'success',
      createdAt: serverTimestamp(),
    });

    await batch.commit();
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `component_serials/${id}`);
  }
}

export async function updateComponentSerialStatus(
  actor: AuditActor,
  serial: ComponentSerial,
  nextStatus: ComponentSerial['status'],
  remarks: string,
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'component_serials', serial.id), {
      status: nextStatus,
      remarks: remarks.trim() || serial.remarks || '',
      updatedAt: serverTimestamp(),
      updatedBy: actor.uid,
    });
    const histId = makeId('sh');
    batch.set(doc(db, 'serial_number_history', histId), {
      id: histId,
      companyId: actor.companyId,
      warehouseId: serial.warehouseId,
      componentType: serial.componentType,
      serialNumber: serial.serialNumber,
      chassisNumber: serial.allocatedChassisNumber || (serial.componentType === 'Chassis' ? serial.serialNumber : ''),
      action: 'UPDATED' as SerialHistoryAction,
      previousStatus: serial.status,
      nextStatus,
      referenceType: 'ComponentSerial',
      referenceId: serial.id,
      referenceNumber: serial.serialNumber,
      remarks: remarks.trim() || `Status changed from ${serial.status} to ${nextStatus}`,
      actorName: actor.displayName,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `component_serials/${serial.id}`);
  }
}

// ---------------------------------------------------------------------------
// Dispatch Challan Save with Atomic Serial Validation, Stock Reservation/Issue & History
// ---------------------------------------------------------------------------
const COMP_FIELDS: { key: keyof DispatchVehicleLine; type: ComponentSerialType }[] = [
  { key: 'chassisNumber', type: 'Chassis' },
  { key: 'motorNumber', type: 'Motor' },
  { key: 'controllerNumber', type: 'Controller' },
  { key: 'batteryNumber', type: 'Battery' },
  { key: 'chargerNumber', type: 'Charger' },
];

export interface SaveDispatchContext {
  existingId?: string;
  previousDispatch?: DispatchRecord | null;
  allDispatches: DispatchRecord[];
  allVehicleSerials: VehicleSerial[];
  allComponentSerials: ComponentSerial[];
  allowNegativeStock?: boolean;
  adminOverride?: boolean;
  overrideReason?: string;
  warehouseName?: string;
}

export async function saveDispatchWithSerials(
  actor: AuditActor,
  data: Omit<DispatchRecord, 'id' | 'companyId' | 'createdAt' | 'updatedAt' | 'createdBy' | 'updatedBy'>,
  ctx: SaveDispatchContext,
): Promise<{ id: string; readinessStatus: DispatchRecord['readinessStatus'] }> {
  const isAdminOverride = Boolean(ctx.adminOverride && actor.isAdmin);
  if (ctx.adminOverride && !actor.isAdmin) {
    throw new Error('Only Master Admin can perform an override.');
  }
  const overrideReason = (ctx.overrideReason || '').trim();
  const challanDone =
    Boolean(data.challanCompleted) || isDispatchCompletedStatus(data.status);

  // Normalize all vehicle serial fields
  const normalizedVehicles: DispatchVehicleLine[] = (data.vehicles ?? []).map((ln) => {
    const clean: DispatchVehicleLine = {
      ...ln,
      lineId: ln.lineId || makeId('vl'),
      chassisNumber: normalizeSerial(ln.chassisNumber),
      motorNumber: normalizeSerial(ln.motorNumber),
      controllerNumber: normalizeSerial(ln.controllerNumber),
      batteryNumber: normalizeSerial(ln.batteryNumber),
      chargerNumber: normalizeSerial(ln.chargerNumber),
      quantity: Math.max(1, Number(ln.quantity) || 1),
    };
    const r = evaluateVehicleReadiness(clean, {
      dispatchCompleted: challanDone,
      requireStoreVerification: true,
      adminOverride: isAdminOverride,
    });
    if (clean.invoiceId) {
      clean.readyStatus = 'INVOICED';
      clean.missingFields = [];
    } else {
      clean.readyStatus = r.status;
      clean.missingFields = r.missingFields;
    }
    return clean;
  });

  // Strict validation (unique serials, inventory availability, mandatory components)
  const validation = validateDispatchVehicles(
    normalizedVehicles,
    ctx.allDispatches,
    ctx.allVehicleSerials,
    ctx.allComponentSerials,
    {
      currentDispatchId: ctx.existingId,
      requireCompleteComponents: challanDone || data.status === 'In Transit' || data.status === 'Delivered',
      adminOverride: isAdminOverride,
      overrideReason,
    },
  );
  if (!validation.ok) {
    throw new Error(validation.errors[0]);
  }

  const id = ctx.existingId || slugifyId('dsp', data.dispatchNumber);
  const nowIso = new Date().toISOString();

  // Compute component serial lookup map
  const compMap = new Map<string, ComponentSerial>();
  for (const cs of ctx.allComponentSerials) {
    compMap.set(`${cs.componentType}::${normalizeSerial(cs.serialNumber)}`, cs);
  }

  // Track which component serial keys are currently assigned vs previously assigned
  const newAssignedKeys = new Set<string>();
  for (const v of normalizedVehicles) {
    for (const f of COMP_FIELDS) {
      const val = normalizeSerial(String(v[f.key] ?? ''));
      if (val) newAssignedKeys.add(`${f.type}::${val}`);
    }
  }
  const prevAssignedKeys = new Set<string>();
  for (const v of ctx.previousDispatch?.vehicles ?? []) {
    for (const f of COMP_FIELDS) {
      const val = normalizeSerial(String(v[f.key] ?? ''));
      if (val) prevAssignedKeys.add(`${f.type}::${val}`);
    }
  }

  // Target component status: ISSUED once store verified / completed / dispatched / delivered; else RESERVED
  const shouldIssue =
    Boolean(data.storeVerified) ||
    data.status === 'In Transit' ||
    data.status === 'Delivered' ||
    data.status === 'Completed' ||
    data.status === 'Ready for Billing' ||
    data.status === 'Approved';
  const targetCompStatus = shouldIssue ? 'ISSUED' : 'RESERVED';

  // Aggregate stock balance deltas for linked products (single shared central stock_balances!)
  const stockProductIds = new Set<string>();
  for (const v of normalizedVehicles) {
    if (v.productId) stockProductIds.add(v.productId);
    for (const f of COMP_FIELDS) {
      const val = normalizeSerial(String(v[f.key] ?? ''));
      const cs = compMap.get(`${f.type}::${val}`);
      if (cs?.productId) stockProductIds.add(cs.productId);
    }
  }
  const stockBalMap = new Map<string, StockBalance>();
  for (const pid of stockProductIds) {
    const balId = `${data.warehouseId}__${pid}`;
    const snap = await getDoc(doc(db, 'stock_balances', balId));
    if (snap.exists()) {
      stockBalMap.set(balId, snap.data() as StockBalance);
    }
  }

  const batch = writeBatch(db);
  const reserveDelta = new Map<string, { qty: number; code: string; name: string }>();
  const issueDelta = new Map<string, { qty: number; code: string; name: string }>();

  const bumpDelta = (
    map: Map<string, { qty: number; code: string; name: string }>,
    productId: string,
    delta: number,
    code: string,
    name: string,
  ) => {
    if (!productId || delta === 0) return;
    const prev = map.get(productId) ?? { qty: 0, code, name };
    prev.qty += delta;
    map.set(productId, prev);
  };

  // Release removed component serials back to AVAILABLE
  for (const prevKey of prevAssignedKeys) {
    if (newAssignedKeys.has(prevKey)) continue;
    const cs = compMap.get(prevKey);
    if (!cs) continue;
    if (cs.status === 'RESERVED' || (cs.status === 'ISSUED' && isAdminOverride)) {
      batch.update(doc(db, 'component_serials', cs.id), {
        status: 'AVAILABLE',
        allocatedDispatchId: '',
        allocatedDispatchNumber: '',
        allocatedChassisNumber: '',
        updatedAt: serverTimestamp(),
        updatedBy: actor.uid,
      });
      if (cs.status === 'RESERVED' && cs.productId) {
        bumpDelta(reserveDelta, cs.productId, -1, cs.productCode, cs.productName);
      }
      const histId = makeId('sh');
      batch.set(doc(db, 'serial_number_history', histId), {
        id: histId,
        companyId: actor.companyId,
        warehouseId: data.warehouseId,
        componentType: cs.componentType,
        serialNumber: cs.serialNumber,
        chassisNumber: cs.allocatedChassisNumber || '',
        action: 'RELEASED' as SerialHistoryAction,
        previousStatus: cs.status,
        nextStatus: 'AVAILABLE',
        referenceType: 'DispatchChallan',
        referenceId: id,
        referenceNumber: data.dispatchNumber,
        remarks: `Released from Dispatch Challan ${data.dispatchNumber}`,
        actorName: actor.displayName,
        createdBy: actor.uid,
        createdAt: serverTimestamp(),
      });
    }
  }

  // Reserve or Issue every assigned component serial + sync vehicle_serials
  const finalVehicleSerialIds: string[] = [];
  for (const line of normalizedVehicles) {
    const vehId =
      line.vehicleSerialId ||
      (line.chassisNumber ? slugifyId('veh', line.chassisNumber) : '');

    if (vehId && line.chassisNumber) {
      finalVehicleSerialIds.push(vehId);
      line.vehicleSerialId = vehId;
      const existingVeh = ctx.allVehicleSerials.find((vs) => vs.id === vehId);
      const nextLife: VehicleSerial['lifecycleStatus'] =
        data.status === 'Delivered'
          ? 'Delivered'
          : data.status === 'In Transit'
            ? 'Dispatched'
            : line.invoiceId || existingVeh?.invoiceId
              ? 'Allocated'
              : 'Available';

      if (existingVeh) {
        batch.update(doc(db, 'vehicle_serials', vehId), {
          vlModelId: line.vlModelId || existingVeh.vlModelId || '',
          vlModelCode: line.vlModelCode || existingVeh.vlModelCode || '',
          vlModelName: line.vlModelName || existingVeh.vehicleModel || '',
          vehicleModel: line.vlModelName || existingVeh.vehicleModel || '',
          colourId: line.colourId || existingVeh.colourId || '',
          colourCode: line.colourCode || existingVeh.colourCode || '',
          colourName: line.colourName || existingVeh.colour || '',
          colour: line.colourName || existingVeh.colour || '',
          motorNumber: line.motorNumber || existingVeh.motorNumber,
          controllerNumber: line.controllerNumber || existingVeh.controllerNumber,
          batteryNumber: line.batteryNumber || existingVeh.batteryNumber,
          chargerNumber: line.chargerNumber || existingVeh.chargerNumber || '',
          dispatchId: id,
          dispatchNumber: data.dispatchNumber,
          dispatchDate: data.dispatchDate,
          readyStatus: line.readyStatus,
          storeVerified: Boolean(line.verifiedByStore || data.storeVerified),
          storeVerifiedBy: line.verifiedByName || data.storeVerifiedBy || existingVeh.storeVerifiedBy || '',
          storeVerifiedAt: line.verifiedAt || data.storeVerifiedAt || existingVeh.storeVerifiedAt || '',
          lifecycleStatus: nextLife,
          ...(data.partyType === 'Customer'
            ? { customerId: data.customerId || '', customerName: data.customerName || '' }
            : { dealerId: data.dealerId || '', dealerName: data.dealerName || '' }),
          remarks: line.remarks || existingVeh.remarks || '',
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(doc(db, 'vehicle_serials', vehId), {
          id: vehId,
          companyId: actor.companyId,
          warehouseId: data.warehouseId,
          productionOrderId: '',
          productId: line.productId || '',
          vehicleModel: line.vlModelName || '',
          vlModelId: line.vlModelId || '',
          vlModelCode: line.vlModelCode || '',
          vlModelName: line.vlModelName || '',
          colour: line.colourName || '',
          colourId: line.colourId || '',
          colourCode: line.colourCode || '',
          colourName: line.colourName || '',
          vehicleNumber: line.chassisNumber,
          chassisNumber: line.chassisNumber,
          motorNumber: line.motorNumber,
          controllerNumber: line.controllerNumber,
          batteryNumber: line.batteryNumber,
          chargerNumber: line.chargerNumber,
          batteryDetails: '',
          controllerDetails: '',
          productionDate: data.dispatchDate,
          assemblyOperator: '',
          qualityInspector: '',
          qcStatus: 'Pending',
          lifecycleStatus: nextLife,
          readyStatus: line.readyStatus,
          dispatchId: id,
          dispatchNumber: data.dispatchNumber,
          dispatchDate: data.dispatchDate,
          storeVerified: Boolean(line.verifiedByStore || data.storeVerified),
          storeVerifiedBy: line.verifiedByName || data.storeVerifiedBy || '',
          storeVerifiedAt: line.verifiedAt || data.storeVerifiedAt || '',
          ...(data.partyType === 'Customer'
            ? { customerId: data.customerId || '', customerName: data.customerName || '' }
            : { dealerId: data.dealerId || '', dealerName: data.dealerName || '' }),
          remarks: line.remarks || '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          createdBy: actor.uid,
        });
      }

      const vHistId = makeId('sh');
      batch.set(doc(db, 'serial_number_history', vHistId), {
        id: vHistId,
        companyId: actor.companyId,
        warehouseId: data.warehouseId,
        componentType: 'Vehicle',
        serialNumber: line.chassisNumber,
        chassisNumber: line.chassisNumber,
        action: (isAdminOverride
          ? 'ADMIN_OVERRIDE'
          : data.status === 'Delivered'
            ? 'DELIVERED'
            : data.status === 'In Transit'
              ? 'DISPATCHED'
              : line.readyStatus === 'READY FOR BILLING'
                ? 'READY_FOR_BILLING'
                : ctx.existingId
                  ? 'UPDATED'
                  : 'RESERVED') as SerialHistoryAction,
        previousStatus: existingVeh?.readyStatus || existingVeh?.lifecycleStatus || '',
        nextStatus: line.readyStatus,
        referenceType: 'DispatchChallan',
        referenceId: id,
        referenceNumber: data.dispatchNumber,
        remarks: isAdminOverride
          ? `ADMIN OVERRIDE: ${overrideReason}`
          : `${line.vlModelName || 'EV'} (${line.colourName || '—'}) assigned to ${data.customerName || data.dealerName}`,
        isAdminOverride,
        overrideReason: isAdminOverride ? overrideReason : '',
        actorName: actor.displayName,
        createdBy: actor.uid,
        createdAt: serverTimestamp(),
      });
    }

    // Track every component serial (Chassis, Motor, Controller, Battery, Charger)
    for (const f of COMP_FIELDS) {
      const val = normalizeSerial(String(line[f.key] ?? ''));
      if (!val) continue;
      const existingComp = compMap.get(`${f.type}::${val}`);
      const compId = existingComp?.id || makeCompDocId(actor.companyId, f.type, val);

      if (existingComp) {
        const prevStatus = existingComp.status;
        if (prevStatus !== targetCompStatus || existingComp.allocatedDispatchId !== id) {
          batch.update(doc(db, 'component_serials', compId), {
            status: targetCompStatus,
            allocatedDispatchId: id,
            allocatedDispatchNumber: data.dispatchNumber,
            allocatedChassisNumber: line.chassisNumber,
            updatedAt: serverTimestamp(),
            updatedBy: actor.uid,
          });
          if (existingComp.productId) {
            if (prevStatus === 'AVAILABLE' && targetCompStatus === 'RESERVED') {
              bumpDelta(reserveDelta, existingComp.productId, 1, existingComp.productCode, existingComp.productName);
            } else if (prevStatus === 'RESERVED' && targetCompStatus === 'ISSUED') {
              bumpDelta(reserveDelta, existingComp.productId, -1, existingComp.productCode, existingComp.productName);
              bumpDelta(issueDelta, existingComp.productId, 1, existingComp.productCode, existingComp.productName);
            } else if (prevStatus === 'AVAILABLE' && targetCompStatus === 'ISSUED') {
              bumpDelta(issueDelta, existingComp.productId, 1, existingComp.productCode, existingComp.productName);
            }
          }
          const cHistId = makeId('sh');
          batch.set(doc(db, 'serial_number_history', cHistId), {
            id: cHistId,
            companyId: actor.companyId,
            warehouseId: data.warehouseId,
            componentType: f.type,
            serialNumber: val,
            chassisNumber: line.chassisNumber,
            action: (targetCompStatus === 'ISSUED' ? 'ISSUED' : 'RESERVED') as SerialHistoryAction,
            previousStatus: prevStatus,
            nextStatus: targetCompStatus,
            referenceType: 'DispatchChallan',
            referenceId: id,
            referenceNumber: data.dispatchNumber,
            remarks: `${f.type} ${targetCompStatus === 'ISSUED' ? 'issued on verified' : 'reserved on'} challan ${data.dispatchNumber}`,
            isAdminOverride,
            overrideReason: isAdminOverride ? overrideReason : '',
            actorName: actor.displayName,
            createdBy: actor.uid,
            createdAt: serverTimestamp(),
          });
        }
      } else {
        // Auto-register component serial record so uniqueness & history stay complete
        batch.set(doc(db, 'component_serials', compId), {
          id: compId,
          companyId: actor.companyId,
          warehouseId: data.warehouseId,
          warehouseName: ctx.warehouseName || data.warehouseId,
          productId: line.productId || '',
          productCode: line.productCode || f.type.toUpperCase(),
          productName: line.productName || `${f.type} (${line.vlModelName || 'EV'})`,
          componentType: f.type,
          serialNumber: val,
          status: targetCompStatus,
          allocatedDispatchId: id,
          allocatedDispatchNumber: data.dispatchNumber,
          allocatedChassisNumber: line.chassisNumber,
          invoiceId: line.invoiceId || '',
          invoiceNumber: line.invoiceNumber || '',
          remarks: `Auto-tracked from Dispatch Challan ${data.dispatchNumber}`,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          createdBy: actor.uid,
          updatedBy: actor.uid,
        });
        const cHistId = makeId('sh');
        batch.set(doc(db, 'serial_number_history', cHistId), {
          id: cHistId,
          companyId: actor.companyId,
          warehouseId: data.warehouseId,
          componentType: f.type,
          serialNumber: val,
          chassisNumber: line.chassisNumber,
          action: (targetCompStatus === 'ISSUED' ? 'ISSUED' : 'RESERVED') as SerialHistoryAction,
          previousStatus: 'NEW',
          nextStatus: targetCompStatus,
          referenceType: 'DispatchChallan',
          referenceId: id,
          referenceNumber: data.dispatchNumber,
          remarks: `Registered & ${targetCompStatus.toLowerCase()} on Dispatch Challan ${data.dispatchNumber}`,
          actorName: actor.displayName,
          createdBy: actor.uid,
          createdAt: serverTimestamp(),
        });
      }
    }
  }

  // Update central stock_balances (reservedQty / availableQty) & append stock_movements
  for (const [productId, d] of reserveDelta.entries()) {
    const balId = `${data.warehouseId}__${productId}`;
    const bal = stockBalMap.get(balId);
    if (bal) {
      batch.update(doc(db, 'stock_balances', balId), {
        reservedQty: Math.max(0, (bal.reservedQty || 0) + d.qty),
        updatedAt: serverTimestamp(),
      });
    }
    const movId = makeId('mov');
    batch.set(doc(db, 'stock_movements', movId), {
      id: movId,
      companyId: actor.companyId,
      transactionType: d.qty > 0 ? 'DISPATCH_RESERVE' : 'DISPATCH_RELEASE',
      productId,
      productCode: d.code,
      productName: d.name,
      quantity: d.qty > 0 ? 0 : Math.abs(d.qty),
      sourceWarehouseId: d.qty > 0 ? data.warehouseId : '',
      destinationWarehouseId: d.qty > 0 ? '' : data.warehouseId,
      referenceType: 'DispatchChallan',
      referenceId: id,
      referenceNumber: data.dispatchNumber,
      remarks: `${d.qty > 0 ? 'Reserved' : 'Released'} ${Math.abs(d.qty)} serial(s) for Dispatch Challan ${data.dispatchNumber}`,
      approvalStatus: 'Approved',
      transactionDate: data.dispatchDate,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
    });
  }

  for (const [productId, d] of issueDelta.entries()) {
    if (d.qty <= 0) continue;
    const balId = `${data.warehouseId}__${productId}`;
    const bal = stockBalMap.get(balId);
    if (bal) {
      const nextAvail = (bal.availableQty || 0) - d.qty;
      if (!ctx.allowNegativeStock && nextAvail < 0) {
        throw new Error(`Insufficient stock for ${d.name} in selected warehouse. Available: ${bal.availableQty}`);
      }
      const resAdj = reserveDelta.get(productId)?.qty ?? 0;
      batch.update(doc(db, 'stock_balances', balId), {
        availableQty: nextAvail,
        reservedQty: Math.max(0, (bal.reservedQty || 0) + resAdj),
        updatedAt: serverTimestamp(),
      });
    }
    const movId = makeId('mov');
    batch.set(doc(db, 'stock_movements', movId), {
      id: movId,
      companyId: actor.companyId,
      transactionType: 'DISPATCH_ISSUE',
      productId,
      productCode: d.code,
      productName: d.name,
      quantity: -d.qty,
      sourceWarehouseId: data.warehouseId,
      destinationWarehouseId: '',
      referenceType: 'DispatchChallan',
      referenceId: id,
      referenceNumber: data.dispatchNumber,
      remarks: `Issued ${d.qty} verified component serial(s) on Dispatch Challan ${data.dispatchNumber}`,
      approvalStatus: 'Approved',
      transactionDate: data.dispatchDate,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
    });
  }

  const totalQty = normalizedVehicles.reduce((sum, v) => sum + (Number(v.quantity) || 1), 0);
  const readinessStatus = computeDispatchReadiness({
    vehicles: normalizedVehicles,
    status: data.status,
    storeVerified: data.storeVerified,
    challanCompleted: challanDone,
    adminOverride: isAdminOverride,
    invoiceId: data.invoiceId,
    linkedInvoiceIds: data.linkedInvoiceIds,
  });

  const payload: Omit<DispatchRecord, 'id' | 'companyId' | 'createdAt' | 'updatedAt' | 'createdBy' | 'updatedBy'> = {
    ...data,
    vehicles: normalizedVehicles,
    vehicleSerialIds: Array.from(new Set(finalVehicleSerialIds)),
    chassisNumbers: normalizedVehicles.map((v) => v.chassisNumber).filter(Boolean),
    motorNumbers: normalizedVehicles.map((v) => v.motorNumber).filter(Boolean),
    controllerNumbers: normalizedVehicles.map((v) => v.controllerNumber).filter(Boolean),
    batteryNumbers: normalizedVehicles.map((v) => v.batteryNumber).filter(Boolean),
    chargerNumbers: normalizedVehicles.map((v) => v.chargerNumber).filter(Boolean),
    quantity: Math.max(1, totalQty),
    challanCompleted: challanDone,
    completedAt: challanDone ? data.completedAt || nowIso : data.completedAt || '',
    readinessStatus,
    ...(isAdminOverride
      ? {
          adminOverride: true,
          adminOverrideReason: overrideReason,
          adminOverrideBy: actor.displayName,
          adminOverrideAt: nowIso,
        }
      : {}),
  };

  if (ctx.existingId) {
    batch.update(doc(db, 'dispatches', id), {
      ...payload,
      updatedAt: serverTimestamp(),
      updatedBy: actor.uid,
    });
  } else {
    batch.set(doc(db, 'dispatches', id), {
      id,
      companyId: actor.companyId,
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: actor.uid,
      updatedBy: actor.uid,
    });
  }

  // Immutable Audit Log (mandatory override record if Admin override used)
  const logId = makeId('log');
  batch.set(doc(db, 'audit_logs', logId), {
    id: logId,
    companyId: actor.companyId,
    warehouseId: data.warehouseId,
    userId: actor.uid,
    userEmail: actor.email,
    userName: actor.displayName,
    module: 'dispatch',
    action: isAdminOverride ? 'ADMIN_OVERRIDE' : ctx.existingId ? 'UPDATE_CHALLAN' : 'CREATE_CHALLAN',
    entityType: 'DispatchRecord',
    entityId: id,
    entityLabel: data.dispatchNumber,
    summary: isAdminOverride
      ? `ADMIN OVERRIDE on Dispatch ${data.dispatchNumber}: ${overrideReason}`
      : `${ctx.existingId ? 'Updated' : 'Created'} Dispatch Challan ${data.dispatchNumber} (${payload.quantity} EV, ${readinessStatus})`,
    status: 'success',
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return { id, readinessStatus };
  } catch (err) {
    handleFirestoreError(err, ctx.existingId ? OperationType.UPDATE : OperationType.CREATE, `dispatches/${id}`);
  }
}

// ---------------------------------------------------------------------------
// Store Department Verification → Marks Components ISSUED & Vehicles READY FOR BILLING
// ---------------------------------------------------------------------------
export async function verifyDispatchByStore(
  actor: AuditActor,
  dispatch: DispatchRecord,
  verifiedLineIds: string[],
  storeNotes: string,
  allComponentSerials: ComponentSerial[],
): Promise<DispatchRecord['readinessStatus']> {
  const nowIso = new Date().toISOString();
  const verifiedSet = new Set(verifiedLineIds);
  const compMap = new Map<string, ComponentSerial>();
  for (const cs of allComponentSerials) {
    compMap.set(`${cs.componentType}::${normalizeSerial(cs.serialNumber)}`, cs);
  }

  const updatedVehicles = (dispatch.vehicles ?? []).map((ln) => {
    const isVerified = verifiedSet.has(ln.lineId);
    const next: DispatchVehicleLine = {
      ...ln,
      verifiedByStore: isVerified,
      verifiedByName: isVerified ? actor.displayName : ln.verifiedByName || '',
      verifiedAt: isVerified ? nowIso : ln.verifiedAt || '',
      verificationRemarks: storeNotes.trim(),
    };
    const r = evaluateVehicleReadiness(next, {
      dispatchCompleted: true,
      requireStoreVerification: true,
      adminOverride: Boolean(dispatch.adminOverride),
    });
    if (!next.invoiceId) {
      next.readyStatus = r.status;
      next.missingFields = r.missingFields;
    }
    return next;
  });

  const allVerified =
    updatedVehicles.length > 0 &&
    updatedVehicles.every((v) => v.verifiedByStore && v.readyStatus === 'READY FOR BILLING');
  const nextReadiness = computeDispatchReadiness({
    ...dispatch,
    vehicles: updatedVehicles,
    storeVerified: allVerified,
    challanCompleted: allVerified || Boolean(dispatch.challanCompleted),
  });
  const nextStatus: DispatchRecord['status'] =
    allVerified
      ? dispatch.status === 'In Transit' || dispatch.status === 'Delivered'
        ? dispatch.status
        : 'Ready for Billing'
      : 'Pending Component Details';

  // Fetch linked product balances before updating
  const prodIds = new Set<string>();
  for (const v of updatedVehicles) {
    if (!v.verifiedByStore) continue;
    for (const f of COMP_FIELDS) {
      const val = normalizeSerial(String(v[f.key] ?? ''));
      const cs = compMap.get(`${f.type}::${val}`);
      if (cs?.productId && cs.status !== 'ISSUED') prodIds.add(cs.productId);
    }
  }
  const balMap = new Map<string, StockBalance>();
  for (const pid of prodIds) {
    const balId = `${dispatch.warehouseId}__${pid}`;
    const snap = await getDoc(doc(db, 'stock_balances', balId));
    if (snap.exists()) balMap.set(balId, snap.data() as StockBalance);
  }

  const batch = writeBatch(db);
  const issueQtyByProd = new Map<string, { qty: number; resDec: number; code: string; name: string }>();

  for (const v of updatedVehicles) {
    if (v.vehicleSerialId) {
      batch.update(doc(db, 'vehicle_serials', v.vehicleSerialId), {
        readyStatus: v.readyStatus,
        storeVerified: Boolean(v.verifiedByStore),
        storeVerifiedBy: actor.displayName,
        storeVerifiedAt: nowIso,
        updatedAt: serverTimestamp(),
      });
    }
    if (!v.verifiedByStore) continue;

    for (const f of COMP_FIELDS) {
      const val = normalizeSerial(String(v[f.key] ?? ''));
      if (!val) continue;
      const cs = compMap.get(`${f.type}::${val}`);
      if (cs && cs.status !== 'ISSUED') {
        batch.update(doc(db, 'component_serials', cs.id), {
          status: 'ISSUED',
          allocatedDispatchId: dispatch.id,
          allocatedDispatchNumber: dispatch.dispatchNumber,
          allocatedChassisNumber: v.chassisNumber,
          updatedAt: serverTimestamp(),
          updatedBy: actor.uid,
        });
        if (cs.productId) {
          const prev = issueQtyByProd.get(cs.productId) ?? {
            qty: 0,
            resDec: 0,
            code: cs.productCode,
            name: cs.productName,
          };
          prev.qty += 1;
          if (cs.status === 'RESERVED') prev.resDec += 1;
          issueQtyByProd.set(cs.productId, prev);
        }
        const histId = makeId('sh');
        batch.set(doc(db, 'serial_number_history', histId), {
          id: histId,
          companyId: actor.companyId,
          warehouseId: dispatch.warehouseId,
          componentType: f.type,
          serialNumber: val,
          chassisNumber: v.chassisNumber,
          action: 'ISSUED' as SerialHistoryAction,
          previousStatus: cs.status,
          nextStatus: 'ISSUED',
          referenceType: 'DispatchChallan',
          referenceId: dispatch.id,
          referenceNumber: dispatch.dispatchNumber,
          remarks: `Store verified & issued for ${v.chassisNumber}${storeNotes.trim() ? `: ${storeNotes.trim()}` : ''}`,
          actorName: actor.displayName,
          createdBy: actor.uid,
          createdAt: serverTimestamp(),
        });
      }
    }

    const vHistId = makeId('sh');
    batch.set(doc(db, 'serial_number_history', vHistId), {
      id: vHistId,
      companyId: actor.companyId,
      warehouseId: dispatch.warehouseId,
      componentType: 'Vehicle',
      serialNumber: v.chassisNumber,
      chassisNumber: v.chassisNumber,
      action: (v.readyStatus === 'READY FOR BILLING' ? 'READY_FOR_BILLING' : 'VERIFIED') as SerialHistoryAction,
      previousStatus: 'PENDING COMPONENT DETAILS',
      nextStatus: v.readyStatus,
      referenceType: 'DispatchChallan',
      referenceId: dispatch.id,
      referenceNumber: dispatch.dispatchNumber,
      remarks: `Store verified by ${actor.displayName}${storeNotes.trim() ? ` — ${storeNotes.trim()}` : ''}`,
      actorName: actor.displayName,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
    });
  }

  for (const [productId, d] of issueQtyByProd.entries()) {
    const balId = `${dispatch.warehouseId}__${productId}`;
    const bal = balMap.get(balId);
    if (bal) {
      batch.update(doc(db, 'stock_balances', balId), {
        availableQty: Math.max(0, (bal.availableQty || 0) - d.qty),
        reservedQty: Math.max(0, (bal.reservedQty || 0) - d.resDec),
        updatedAt: serverTimestamp(),
      });
    }
    const movId = makeId('mov');
    batch.set(doc(db, 'stock_movements', movId), {
      id: movId,
      companyId: actor.companyId,
      transactionType: 'DISPATCH_ISSUE',
      productId,
      productCode: d.code,
      productName: d.name,
      quantity: -d.qty,
      sourceWarehouseId: dispatch.warehouseId,
      destinationWarehouseId: '',
      referenceType: 'DispatchChallan',
      referenceId: dispatch.id,
      referenceNumber: dispatch.dispatchNumber,
      remarks: `Store verified & issued ${d.qty} serial(s) on ${dispatch.dispatchNumber}`,
      approvalStatus: 'Approved',
      transactionDate: dispatch.dispatchDate,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
    });
  }

  batch.update(doc(db, 'dispatches', dispatch.id), {
    vehicles: updatedVehicles,
    readinessStatus: nextReadiness,
    storeVerified: allVerified,
    storeVerifiedBy: actor.displayName,
    storeVerifiedByUid: actor.uid,
    storeVerifiedAt: nowIso,
    storeNotes: storeNotes.trim(),
    challanCompleted: allVerified || Boolean(dispatch.challanCompleted),
    completedAt: allVerified ? nowIso : dispatch.completedAt || '',
    status: nextStatus,
    updatedAt: serverTimestamp(),
    updatedBy: actor.uid,
  });

  const logId = makeId('log');
  batch.set(doc(db, 'audit_logs', logId), {
    id: logId,
    companyId: actor.companyId,
    warehouseId: dispatch.warehouseId,
    userId: actor.uid,
    userEmail: actor.email,
    userName: actor.displayName,
    module: 'dispatch',
    action: 'STORE_VERIFY',
    entityType: 'DispatchRecord',
    entityId: dispatch.id,
    entityLabel: dispatch.dispatchNumber,
    summary: `Store verified ${verifiedLineIds.length}/${updatedVehicles.length} vehicle(s) on ${dispatch.dispatchNumber} → ${nextReadiness}`,
    status: 'success',
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return nextReadiness;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `dispatches/${dispatch.id}`);
  }
}
