import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase.ts';
import {
  checkModelUniqueness,
  checkUniqueMasterCode,
  computeNextBomVersion,
  getEffectiveBomStatus,
  validateModelConfigCompatibility,
} from '../lib/modelAndLedger.ts';
import { slugifyId } from '../lib/validators.ts';
import type { AuditActor } from './erpService.ts';
import type {
  BatteryMaster,
  BillOfMaterials,
  BomComponent,
  ChargerMaster,
  ColourOption,
  VehicleModel,
  VehicleModelConfig,
} from '../types/erp.ts';

function makeLogId(): string {
  return `log-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

async function listByCompany<T>(col: string, actor: AuditActor, maxRows = 300): Promise<T[]> {
  try {
    const q = query(collection(db, col), where('companyId', '==', actor.companyId), limit(maxRows));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as T);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, col);
  }
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Colour Master
// ---------------------------------------------------------------------------
export const listColours = (actor: AuditActor) => listByCompany<ColourOption>('colours', actor);

export async function saveColour(
  actor: AuditActor,
  data: Omit<ColourOption, 'id' | 'companyId' | 'createdAt' | 'updatedAt' | 'createdBy' | 'updatedBy'>,
  existingColours: ColourOption[],
  existingId?: string,
): Promise<string> {
  const unique = checkUniqueMasterCode(
    existingColours,
    actor.companyId,
    (c) => c.colourCode,
    (c) => c.colourName,
    data.colourCode,
    data.colourName,
    'Colour',
    existingId,
  );
  if (!unique.ok) throw new Error(unique.error);

  const id = existingId || slugifyId('clr', data.colourCode || data.colourName);
  const payload = {
    colourCode: data.colourCode.trim().toUpperCase(),
    colourName: data.colourName.trim(),
    hexCode: data.hexCode.trim() || '#5B1026',
    description: data.description.trim(),
    status: data.status,
  };
  try {
    const batch = writeBatch(db);
    if (existingId) {
      batch.update(doc(db, 'colours', id), { ...payload, updatedAt: serverTimestamp(), updatedBy: actor.uid });
    } else {
      batch.set(doc(db, 'colours', id), {
        id,
        companyId: actor.companyId,
        ...payload,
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
      module: 'colours',
      action: existingId ? 'UPDATE' : 'CREATE',
      entityType: 'ColourOption',
      entityId: id,
      entityLabel: `${payload.colourCode} · ${payload.colourName}`,
      summary: `${existingId ? 'Updated' : 'Created'} colour ${payload.colourName}`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return id;
  } catch (err) {
    handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `colours/${id}`);
  }
}

// ---------------------------------------------------------------------------
// Battery Master
// ---------------------------------------------------------------------------
export const listBatteries = (actor: AuditActor) => listByCompany<BatteryMaster>('batteries', actor);

export async function saveBattery(
  actor: AuditActor,
  data: Omit<BatteryMaster, 'id' | 'companyId' | 'createdAt' | 'updatedAt' | 'createdBy' | 'updatedBy'>,
  existingBatteries: BatteryMaster[],
  existingId?: string,
): Promise<string> {
  const unique = checkUniqueMasterCode(
    existingBatteries,
    actor.companyId,
    (b) => b.batteryCode,
    (b) => b.batteryName,
    data.batteryCode,
    data.batteryName,
    'Battery',
    existingId,
  );
  if (!unique.ok) throw new Error(unique.error);

  const id = existingId || slugifyId('bat', data.batteryCode || data.batteryName);
  const payload = {
    batteryCode: data.batteryCode.trim().toUpperCase(),
    batteryName: data.batteryName.trim(),
    brand: data.brand.trim(),
    batteryType: data.batteryType.trim(),
    voltage: data.voltage.trim(),
    capacityAh: Math.max(0, Number(data.capacityAh) || 0),
    chemistry: data.chemistry,
    quantityPerVehicle: Math.max(1, Number(data.quantityPerVehicle) || 1),
    warrantyMonths: Math.max(0, Number(data.warrantyMonths) || 0),
    hsnCode: data.hsnCode.trim(),
    gstRate: Math.max(0, Math.min(28, Number(data.gstRate) || 0)),
    purchasePrice: Math.max(0, Number(data.purchasePrice) || 0),
    sellingPrice: Math.max(0, Number(data.sellingPrice) || 0),
    description: data.description.trim(),
    status: data.status,
  };
  try {
    const batch = writeBatch(db);
    if (existingId) {
      batch.update(doc(db, 'batteries', id), { ...payload, updatedAt: serverTimestamp(), updatedBy: actor.uid });
    } else {
      batch.set(doc(db, 'batteries', id), {
        id,
        companyId: actor.companyId,
        ...payload,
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
      module: 'batteries',
      action: existingId ? 'UPDATE' : 'CREATE',
      entityType: 'BatteryMaster',
      entityId: id,
      entityLabel: `${payload.batteryCode} · ${payload.batteryName}`,
      summary: `${existingId ? 'Updated' : 'Created'} battery ${payload.batteryName} (${payload.chemistry})`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return id;
  } catch (err) {
    handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `batteries/${id}`);
  }
}

// ---------------------------------------------------------------------------
// Charger Master
// ---------------------------------------------------------------------------
export const listChargers = (actor: AuditActor) => listByCompany<ChargerMaster>('chargers', actor);

export async function saveCharger(
  actor: AuditActor,
  data: Omit<ChargerMaster, 'id' | 'companyId' | 'createdAt' | 'updatedAt' | 'createdBy' | 'updatedBy'>,
  existingChargers: ChargerMaster[],
  existingId?: string,
): Promise<string> {
  const unique = checkUniqueMasterCode(
    existingChargers,
    actor.companyId,
    (c) => c.chargerCode,
    (c) => c.chargerName,
    data.chargerCode,
    data.chargerName,
    'Charger',
    existingId,
  );
  if (!unique.ok) throw new Error(unique.error);

  const id = existingId || slugifyId('chg', data.chargerCode || data.chargerName);
  const payload = {
    chargerCode: data.chargerCode.trim().toUpperCase(),
    chargerName: data.chargerName.trim(),
    brand: data.brand.trim(),
    chargerType: data.chargerType.trim(),
    inputVoltage: data.inputVoltage.trim(),
    outputVoltage: data.outputVoltage.trim(),
    outputCurrentAmp: Math.max(0, Number(data.outputCurrentAmp) || 0),
    connectorType: data.connectorType.trim(),
    compatibleBatteryType: data.compatibleBatteryType,
    warrantyMonths: Math.max(0, Number(data.warrantyMonths) || 0),
    hsnCode: data.hsnCode.trim(),
    gstRate: Math.max(0, Math.min(28, Number(data.gstRate) || 0)),
    purchasePrice: Math.max(0, Number(data.purchasePrice) || 0),
    sellingPrice: Math.max(0, Number(data.sellingPrice) || 0),
    description: data.description.trim(),
    status: data.status,
  };
  try {
    const batch = writeBatch(db);
    if (existingId) {
      batch.update(doc(db, 'chargers', id), { ...payload, updatedAt: serverTimestamp(), updatedBy: actor.uid });
    } else {
      batch.set(doc(db, 'chargers', id), {
        id,
        companyId: actor.companyId,
        ...payload,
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
      module: 'chargers',
      action: existingId ? 'UPDATE' : 'CREATE',
      entityType: 'ChargerMaster',
      entityId: id,
      entityLabel: `${payload.chargerCode} · ${payload.chargerName}`,
      summary: `${existingId ? 'Updated' : 'Created'} charger ${payload.chargerName}`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return id;
  } catch (err) {
    handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `chargers/${id}`);
  }
}

// ---------------------------------------------------------------------------
// Vehicle Model Master (VL Models) + Embedded Model Configuration
// ---------------------------------------------------------------------------
export const listVehicleModels = (actor: AuditActor) =>
  listByCompany<VehicleModel>('vl_models', actor);

export async function saveVehicleModel(
  actor: AuditActor,
  data: Omit<VehicleModel, 'id' | 'companyId' | 'createdAt' | 'updatedAt' | 'createdBy' | 'updatedBy'>,
  existingModels: VehicleModel[],
  existingId?: string,
): Promise<string> {
  const unique = checkModelUniqueness(
    existingModels,
    actor.companyId,
    data.modelCode,
    data.modelName,
    existingId,
  );
  if (!unique.ok) throw new Error(unique.error);

  const id = existingId || slugifyId('vlm', data.modelCode || data.modelName);
  const payload = stripUndefined({
    modelCode: data.modelCode.trim().toUpperCase(),
    modelName: data.modelName.trim(),
    category: data.category.trim(),
    vehicleType: data.vehicleType.trim(),
    brand: data.brand.trim(),
    description: data.description.trim(),
    seatingOrLoadCapacity: data.seatingOrLoadCapacity.trim(),
    motorWatt: Math.max(0, Number(data.motorWatt) || 0),
    motorType: data.motorType.trim(),
    controllerSpec: data.controllerSpec.trim(),
    batteryConfigSpec: data.batteryConfigSpec.trim(),
    chargerSpec: data.chargerSpec.trim(),
    warrantyPolicy: data.warrantyPolicy.trim(),
    hsnCode: data.hsnCode.trim(),
    gstRate: Math.max(0, Math.min(28, Number(data.gstRate) || 0)),
    standardPurchasePrice: Math.max(0, Number(data.standardPurchasePrice) || 0),
    standardSellingPrice: Math.max(0, Number(data.standardSellingPrice) || 0),
    linkedProductId: data.linkedProductId?.trim() || '',
    config: data.config,
    status: data.status,
  });

  try {
    const batch = writeBatch(db);
    if (existingId) {
      batch.update(doc(db, 'vl_models', id), {
        ...payload,
        updatedAt: serverTimestamp(),
        updatedBy: actor.uid,
      });
    } else {
      batch.set(doc(db, 'vl_models', id), {
        id,
        companyId: actor.companyId,
        ...payload,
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
      module: 'vl_models',
      action: existingId ? 'UPDATE' : 'CREATE',
      entityType: 'VehicleModel',
      entityId: id,
      entityLabel: `${payload.modelCode} · ${payload.modelName}`,
      summary: `${existingId ? 'Updated' : 'Created'} VL Model ${payload.modelName} (${payload.modelCode})`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return id;
  } catch (err) {
    handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `vl_models/${id}`);
  }
}

export async function saveVehicleModelConfig(
  actor: AuditActor,
  model: VehicleModel,
  nextConfig: VehicleModelConfig,
  deps: {
    colours: ColourOption[];
    batteries: BatteryMaster[];
    chargers: ChargerMaster[];
    boms: BillOfMaterials[];
  },
): Promise<{ warnings: string[] }> {
  const check = validateModelConfigCompatibility({
    modelId: model.id,
    colourIds: nextConfig.colourIds,
    batteryIds: nextConfig.batteryIds,
    chargerIds: nextConfig.chargerIds,
    defaultColourId: nextConfig.defaultColourId,
    defaultBatteryId: nextConfig.defaultBatteryId,
    defaultChargerId: nextConfig.defaultChargerId,
    approvedBomId: nextConfig.approvedBomId,
    colours: deps.colours,
    batteries: deps.batteries,
    chargers: deps.chargers,
    boms: deps.boms,
  });
  if (!check.ok) {
    throw new Error(check.errors.join(' '));
  }

  const bom = nextConfig.approvedBomId
    ? deps.boms.find((b) => b.id === nextConfig.approvedBomId)
    : undefined;

  const cleanConfig: VehicleModelConfig = {
    colourIds: Array.from(new Set(nextConfig.colourIds)),
    batteryIds: Array.from(new Set(nextConfig.batteryIds)),
    chargerIds: Array.from(new Set(nextConfig.chargerIds)),
    defaultColourId: nextConfig.defaultColourId || '',
    defaultBatteryId: nextConfig.defaultBatteryId || '',
    defaultChargerId: nextConfig.defaultChargerId || '',
    approvedBomId: nextConfig.approvedBomId || '',
    approvedBomVersion: bom?.revision || '',
    warrantyPolicy: nextConfig.warrantyPolicy.trim(),
    hsnCode: nextConfig.hsnCode.trim(),
    gstRate: Math.max(0, Math.min(28, Number(nextConfig.gstRate) || 0)),
    updatedAt: new Date().toISOString(),
    updatedBy: actor.displayName,
  };

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'vl_models', model.id), {
      config: cleanConfig,
      warrantyPolicy: cleanConfig.warrantyPolicy,
      hsnCode: cleanConfig.hsnCode,
      gstRate: cleanConfig.gstRate,
      updatedAt: serverTimestamp(),
      updatedBy: actor.uid,
    });
    const logId = makeLogId();
    batch.set(doc(db, 'audit_logs', logId), {
      id: logId,
      companyId: actor.companyId,
      userId: actor.uid,
      userEmail: actor.email,
      userName: actor.displayName,
      module: 'vl_models',
      action: 'CONFIGURE_MODEL',
      entityType: 'VehicleModel',
      entityId: model.id,
      entityLabel: `${model.modelCode} · ${model.modelName}`,
      summary: `Configured ${model.modelCode}: ${cleanConfig.colourIds.length} colours, ${cleanConfig.batteryIds.length} batteries, ${cleanConfig.chargerIds.length} chargers${cleanConfig.approvedBomVersion ? `, BOM ${cleanConfig.approvedBomVersion}` : ''}`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return { warnings: check.warnings };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `vl_models/${model.id}`);
  }
}

// ---------------------------------------------------------------------------
// BOM Revision & Approval Lifecycle (immutable once Approved)
// ---------------------------------------------------------------------------
export async function saveBomDraft(
  actor: AuditActor,
  data: {
    bomCode: string;
    bomNumber?: string;
    vlModelId?: string;
    vlModelCode?: string;
    vlModelName?: string;
    vehicleModel: string;
    finishedProductId: string;
    finishedProductName: string;
    revision: string;
    versionNumber: number;
    effectiveDate: string;
    revisionDate: string;
    parentBomId?: string;
    notes?: string;
    components: BomComponent[];
  },
  existingBom?: BillOfMaterials,
): Promise<string> {
  if (existingBom) {
    const curStatus = getEffectiveBomStatus(existingBom);
    if (curStatus === 'Approved' || curStatus === 'Obsolete') {
      throw new Error(
        `BOM ${existingBom.bomCode} (${existingBom.revision}) is ${curStatus} and cannot be edited directly. Create a new revision instead.`,
      );
    }
  }

  const totalStandardCost = Math.round(
    data.components.reduce((s, c) => s + Number(c.requiredQty) * Number(c.standardCost), 0) * 100,
  ) / 100;
  const id = existingBom?.id || slugifyId('bom', `${data.bomCode}-${data.revision}`);
  const payload = stripUndefined({
    bomCode: data.bomCode.trim().toUpperCase(),
    bomNumber: (data.bomNumber || data.bomCode).trim().toUpperCase(),
    vlModelId: data.vlModelId || '',
    vlModelCode: data.vlModelCode || '',
    vlModelName: data.vlModelName || '',
    vehicleModel: data.vehicleModel.trim(),
    finishedProductId: data.finishedProductId || '',
    finishedProductName: data.finishedProductName || '',
    revision: data.revision.trim().toUpperCase(),
    versionNumber: data.versionNumber,
    effectiveDate: data.effectiveDate,
    revisionDate: data.revisionDate,
    bomStatus: 'Draft' as const,
    parentBomId: data.parentBomId || '',
    notes: data.notes?.trim() || '',
    components: data.components,
    totalStandardCost,
    status: 'active' as const,
  });

  try {
    const batch = writeBatch(db);
    if (existingBom) {
      batch.update(doc(db, 'boms', id), {
        ...payload,
        updatedAt: serverTimestamp(),
        updatedBy: actor.uid,
      });
    } else {
      batch.set(doc(db, 'boms', id), {
        id,
        companyId: actor.companyId,
        ...payload,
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
      action: existingBom ? 'UPDATE_DRAFT' : 'CREATE_DRAFT',
      entityType: 'BillOfMaterials',
      entityId: id,
      entityLabel: `${payload.bomCode} · ${payload.revision}`,
      summary: `${existingBom ? 'Updated' : 'Created'} BOM draft ${payload.bomCode} (${payload.revision}) for ${payload.vehicleModel}`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return id;
  } catch (err) {
    handleFirestoreError(err, existingBom ? OperationType.UPDATE : OperationType.CREATE, `boms/${id}`);
  }
}

export async function createBomRevisionFrom(
  actor: AuditActor,
  source: BillOfMaterials,
  allBoms: BillOfMaterials[],
): Promise<string> {
  const family = allBoms.filter(
    (b) =>
      (source.vlModelId && b.vlModelId === source.vlModelId) ||
      b.vehicleModel.toLowerCase() === source.vehicleModel.toLowerCase(),
  );
  const { versionNumber, revision } = computeNextBomVersion(family);
  const today = new Date().toISOString().slice(0, 10);
  return saveBomDraft(actor, {
    bomCode: source.bomCode,
    bomNumber: `${source.bomNumber || source.bomCode}-${revision}`,
    vlModelId: source.vlModelId,
    vlModelCode: source.vlModelCode,
    vlModelName: source.vlModelName,
    vehicleModel: source.vehicleModel,
    finishedProductId: source.finishedProductId,
    finishedProductName: source.finishedProductName,
    revision,
    versionNumber,
    effectiveDate: today,
    revisionDate: today,
    parentBomId: source.id,
    notes: `Revision created from ${source.bomCode} (${source.revision})`,
    components: source.components.map((c) => ({ ...c })),
  });
}

export async function duplicateBomAsDraft(
  actor: AuditActor,
  source: BillOfMaterials,
  targetModel?: VehicleModel,
): Promise<string> {
  const today = new Date().toISOString().slice(0, 10);
  const suffix = Math.random().toString(36).slice(2, 5).toUpperCase();
  const baseCode = targetModel
    ? `BOM-${targetModel.modelCode}`
    : `${source.bomCode}-COPY-${suffix}`;
  return saveBomDraft(actor, {
    bomCode: baseCode,
    bomNumber: `${baseCode}-V1`,
    vlModelId: targetModel?.id || source.vlModelId,
    vlModelCode: targetModel?.modelCode || source.vlModelCode,
    vlModelName: targetModel?.modelName || source.vlModelName,
    vehicleModel: targetModel?.modelName || `${source.vehicleModel} (Copy)`,
    finishedProductId: targetModel?.linkedProductId || source.finishedProductId,
    finishedProductName: targetModel?.modelName || source.finishedProductName,
    revision: 'V1.0',
    versionNumber: 1,
    effectiveDate: today,
    revisionDate: today,
    notes: `Duplicated from ${source.bomCode} (${source.revision})`,
    components: source.components.map((c) => ({ ...c })),
  });
}

export async function submitBomForApproval(actor: AuditActor, bom: BillOfMaterials): Promise<void> {
  const cur = getEffectiveBomStatus(bom);
  if (cur !== 'Draft') {
    throw new Error(`Only Draft BOMs can be submitted for approval (current: ${cur}).`);
  }
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'boms', bom.id), {
      bomStatus: 'Pending Approval',
      submittedBy: actor.displayName,
      submittedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      updatedBy: actor.uid,
    });
    const logId = makeLogId();
    batch.set(doc(db, 'audit_logs', logId), {
      id: logId,
      companyId: actor.companyId,
      userId: actor.uid,
      userEmail: actor.email,
      userName: actor.displayName,
      module: 'bom',
      action: 'SUBMIT',
      entityType: 'BillOfMaterials',
      entityId: bom.id,
      entityLabel: `${bom.bomCode} · ${bom.revision}`,
      summary: `Submitted BOM ${bom.bomCode} (${bom.revision}) for approval`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `boms/${bom.id}`);
  }
}

export async function approveBom(actor: AuditActor, bom: BillOfMaterials): Promise<void> {
  const cur = getEffectiveBomStatus(bom);
  if (cur !== 'Pending Approval' && cur !== 'Draft') {
    throw new Error(`BOM ${bom.bomCode} (${bom.revision}) cannot be approved from status ${cur}.`);
  }
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'boms', bom.id), {
      bomStatus: 'Approved',
      status: 'active',
      approvedBy: actor.displayName,
      approvedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      updatedBy: actor.uid,
    });
    const logId = makeLogId();
    batch.set(doc(db, 'audit_logs', logId), {
      id: logId,
      companyId: actor.companyId,
      userId: actor.uid,
      userEmail: actor.email,
      userName: actor.displayName,
      module: 'bom',
      action: 'APPROVE',
      entityType: 'BillOfMaterials',
      entityId: bom.id,
      entityLabel: `${bom.bomCode} · ${bom.revision}`,
      summary: `Approved BOM ${bom.bomCode} (${bom.revision}) — locked as immutable revision`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `boms/${bom.id}`);
  }
}

export async function rejectBom(
  actor: AuditActor,
  bom: BillOfMaterials,
  reason: string,
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'boms', bom.id), {
      bomStatus: 'Draft',
      rejectedBy: actor.displayName,
      rejectionReason: reason.trim() || 'Returned for correction',
      updatedAt: serverTimestamp(),
      updatedBy: actor.uid,
    });
    const logId = makeLogId();
    batch.set(doc(db, 'audit_logs', logId), {
      id: logId,
      companyId: actor.companyId,
      userId: actor.uid,
      userEmail: actor.email,
      userName: actor.displayName,
      module: 'bom',
      action: 'REJECT',
      entityType: 'BillOfMaterials',
      entityId: bom.id,
      entityLabel: `${bom.bomCode} · ${bom.revision}`,
      summary: `Returned BOM ${bom.bomCode} (${bom.revision}) to Draft: ${reason.trim() || 'Needs revision'}`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `boms/${bom.id}`);
  }
}

export async function markBomObsolete(actor: AuditActor, bom: BillOfMaterials): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'boms', bom.id), {
      bomStatus: 'Obsolete',
      status: 'inactive',
      updatedAt: serverTimestamp(),
      updatedBy: actor.uid,
    });
    const logId = makeLogId();
    batch.set(doc(db, 'audit_logs', logId), {
      id: logId,
      companyId: actor.companyId,
      userId: actor.uid,
      userEmail: actor.email,
      userName: actor.displayName,
      module: 'bom',
      action: 'OBSOLETE',
      entityType: 'BillOfMaterials',
      entityId: bom.id,
      entityLabel: `${bom.bomCode} · ${bom.revision}`,
      summary: `Marked BOM ${bom.bomCode} (${bom.revision}) as Obsolete`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `boms/${bom.id}`);
  }
}
