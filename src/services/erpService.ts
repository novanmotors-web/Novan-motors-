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
import {
  db,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase.ts';
import { slugifyId } from '../lib/validators.ts';
import type {
  AuditLog,
  Branch,
  Company,
  Product,
  Role,
  UserInvite,
  UserProfile,
  Warehouse,
} from '../types/erp.ts';

export interface AuditActor {
  uid: string;
  email: string;
  displayName: string;
  companyId: string;
  isAdmin: boolean;
  branchIds: string[];
  warehouseIds: string[];
}

function makeLogId(): string {
  return `log-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export async function recordAuditEvent(
  actor: AuditActor,
  params: {
    module: string;
    action: string;
    entityType: string;
    entityId?: string;
    entityLabel?: string;
    summary: string;
    branchId?: string;
    warehouseId?: string;
    changes?: Record<string, unknown>;
    status?: 'success' | 'denied' | 'failed';
  },
): Promise<void> {
  const id = makeLogId();
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'audit_logs', id), {
      id,
      companyId: actor.companyId,
      branchId: params.branchId ?? '',
      warehouseId: params.warehouseId ?? '',
      userId: actor.uid,
      userEmail: actor.email,
      userName: actor.displayName,
      module: params.module,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId ?? '',
      entityLabel: params.entityLabel ?? '',
      summary: params.summary.slice(0, 490),
      ...(params.changes ? { changes: params.changes } : {}),
      status: params.status ?? 'success',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    console.warn('Audit log write skipped:', err);
  }
}

// ---------------------------------------------------------------------------
// Company Service
// ---------------------------------------------------------------------------
export async function updateCompanySettings(
  actor: AuditActor,
  companyId: string,
  updates: Partial<Company>,
): Promise<void> {
  const path = `companies/${companyId}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'companies', companyId), {
      name: updates.name,
      legalName: updates.legalName ?? '',
      businessType: updates.businessType ?? '',
      country: updates.country ?? 'India',
      currency: updates.currency ?? 'INR',
      logoUrl: updates.logoUrl ?? '',
      logoWidth: Number(updates.logoWidth) || 120,
      logoHeight: Number(updates.logoHeight) || 120,
      address: updates.address ?? '',
      city: updates.city ?? '',
      state: updates.state ?? '',
      stateCode: updates.stateCode ?? '',
      pincode: updates.pincode ?? '',
      gstin: (updates.gstin ?? '').toUpperCase(),
      pan: (updates.pan ?? '').toUpperCase(),
      phone: updates.phone ?? '',
      email: updates.email ?? '',
      website: updates.website ?? '',
      bankName: updates.bankName ?? '',
      bankAccountNumber: updates.bankAccountNumber ?? '',
      bankIfsc: (updates.bankIfsc ?? '').toUpperCase(),
      bankBranch: updates.bankBranch ?? '',
      invoiceTerms: updates.invoiceTerms ?? '',
      invoicePrefix: updates.invoicePrefix ?? 'NM/INV/',
      allowNegativeStock: Boolean(updates.allowNegativeStock),
      defaultLanguage: updates.defaultLanguage ?? 'en',
      ...(updates.invoiceTemplate !== undefined ? { invoiceTemplate: updates.invoiceTemplate } : {}),
      ...(updates.invoiceAccentColor !== undefined ? { invoiceAccentColor: updates.invoiceAccentColor } : {}),
      ...(updates.invoiceHeaderBg !== undefined ? { invoiceHeaderBg: updates.invoiceHeaderBg } : {}),
      ...(updates.invoiceShowBank !== undefined ? { invoiceShowBank: Boolean(updates.invoiceShowBank) } : {}),
      ...(updates.invoiceShowStamp !== undefined ? { invoiceShowStamp: Boolean(updates.invoiceShowStamp) } : {}),
      ...(updates.invoiceShowSerials !== undefined ? { invoiceShowSerials: Boolean(updates.invoiceShowSerials) } : {}),
      ...(updates.invoiceFooterNote !== undefined ? { invoiceFooterNote: updates.invoiceFooterNote } : {}),
      ...(updates.invoicePaperSize !== undefined ? { invoicePaperSize: updates.invoicePaperSize } : {}),
      ...(updates.defaultOverheadPercent !== undefined ? { defaultOverheadPercent: Number(updates.defaultOverheadPercent) || 0 } : {}),
      ...(updates.defaultLaborCostPerUnit !== undefined ? { defaultLaborCostPerUnit: Number(updates.defaultLaborCostPerUnit) || 0 } : {}),
      ...(updates.defaultTransportCostPerUnit !== undefined ? { defaultTransportCostPerUnit: Number(updates.defaultTransportCostPerUnit) || 0 } : {}),
      ...(updates.defaultWarrantyReservePercent !== undefined ? { defaultWarrantyReservePercent: Number(updates.defaultWarrantyReservePercent) || 0 } : {}),
      ...(updates.defaultDealerMarginPercent !== undefined ? { defaultDealerMarginPercent: Number(updates.defaultDealerMarginPercent) || 0 } : {}),
      ...(updates.defaultTargetProfitPercent !== undefined ? { defaultTargetProfitPercent: Number(updates.defaultTargetProfitPercent) || 0 } : {}),
      ...(updates.maxAutoDiscountPercent !== undefined ? { maxAutoDiscountPercent: Number(updates.maxAutoDiscountPercent) || 0 } : {}),
      status: updates.status ?? 'active',
      updatedAt: serverTimestamp(),
      updatedBy: actor.uid,
    });

    const logId = makeLogId();
    batch.set(doc(db, 'audit_logs', logId), {
      id: logId,
      companyId,
      userId: actor.uid,
      userEmail: actor.email,
      userName: actor.displayName,
      module: 'company',
      action: 'UPDATE',
      entityType: 'Company',
      entityId: companyId,
      entityLabel: updates.name ?? 'Company Settings',
      summary: `Updated company master settings for ${updates.name ?? companyId}`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// ---------------------------------------------------------------------------
// Branch Service (Company & Branch Isolated)
// ---------------------------------------------------------------------------
export async function listBranches(actor: AuditActor): Promise<Branch[]> {
  try {
    if (!actor.isAdmin) {
      if (actor.branchIds.length === 0) return [];
      const q = query(
        collection(db, 'branches'),
        where('companyId', '==', actor.companyId),
        where('id', 'in', actor.branchIds.slice(0, 30)),
        limit(100),
      );
      const snap = await getDocs(q);
      return snap.docs.map((d) => d.data() as Branch);
    }
    const q = query(
      collection(db, 'branches'),
      where('companyId', '==', actor.companyId),
      limit(100),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as Branch);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'branches');
  }
}

export async function saveBranch(
  actor: AuditActor,
  data: Omit<Branch, 'id' | 'companyId' | 'createdAt' | 'updatedAt' | 'createdBy' | 'updatedBy'>,
  existingId?: string,
): Promise<string> {
  const id = existingId || slugifyId('br', data.code);
  const path = `branches/${id}`;
  try {
    const batch = writeBatch(db);
    if (existingId) {
      batch.update(doc(db, 'branches', id), {
        code: data.code.trim().toUpperCase(),
        name: data.name.trim(),
        address: data.address.trim(),
        city: data.city.trim(),
        state: data.state.trim(),
        pincode: data.pincode.trim(),
        contactPhone: data.contactPhone.trim(),
        contactEmail: data.contactEmail.trim(),
        managerName: data.managerName.trim(),
        isHeadOffice: Boolean(data.isHeadOffice),
        status: data.status,
        updatedAt: serverTimestamp(),
        updatedBy: actor.uid,
      });
    } else {
      batch.set(doc(db, 'branches', id), {
        id,
        companyId: actor.companyId,
        code: data.code.trim().toUpperCase(),
        name: data.name.trim(),
        address: data.address.trim(),
        city: data.city.trim(),
        state: data.state.trim(),
        pincode: data.pincode.trim(),
        contactPhone: data.contactPhone.trim(),
        contactEmail: data.contactEmail.trim(),
        managerName: data.managerName.trim(),
        isHeadOffice: Boolean(data.isHeadOffice),
        status: data.status,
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
      branchId: id,
      userId: actor.uid,
      userEmail: actor.email,
      userName: actor.displayName,
      module: 'branches',
      action: existingId ? 'UPDATE' : 'CREATE',
      entityType: 'Branch',
      entityId: id,
      entityLabel: `${data.code.toUpperCase()} · ${data.name}`,
      summary: `${existingId ? 'Updated' : 'Created'} branch ${data.name} (${data.code.toUpperCase()})`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return id;
  } catch (err) {
    handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function toggleBranchStatus(
  actor: AuditActor,
  branch: Branch,
): Promise<void> {
  const nextStatus = branch.status === 'active' ? 'inactive' : 'active';
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'branches', branch.id), {
      status: nextStatus,
      updatedAt: serverTimestamp(),
      updatedBy: actor.uid,
    });
    const logId = makeLogId();
    batch.set(doc(db, 'audit_logs', logId), {
      id: logId,
      companyId: actor.companyId,
      branchId: branch.id,
      userId: actor.uid,
      userEmail: actor.email,
      userName: actor.displayName,
      module: 'branches',
      action: nextStatus === 'active' ? 'ACTIVATE' : 'DEACTIVATE',
      entityType: 'Branch',
      entityId: branch.id,
      entityLabel: `${branch.code} · ${branch.name}`,
      summary: `${nextStatus === 'active' ? 'Activated' : 'Deactivated'} branch ${branch.name}`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `branches/${branch.id}`);
  }
}

// ---------------------------------------------------------------------------
// Warehouse Service (Company & Warehouse Isolated)
// ---------------------------------------------------------------------------
export async function listWarehouses(actor: AuditActor): Promise<Warehouse[]> {
  try {
    if (!actor.isAdmin) {
      if (actor.warehouseIds.length === 0) return [];
      const q = query(
        collection(db, 'warehouses'),
        where('companyId', '==', actor.companyId),
        where('id', 'in', actor.warehouseIds.slice(0, 30)),
        limit(100),
      );
      const snap = await getDocs(q);
      return snap.docs.map((d) => d.data() as Warehouse);
    }
    const q = query(
      collection(db, 'warehouses'),
      where('companyId', '==', actor.companyId),
      limit(100),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as Warehouse);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'warehouses');
  }
}

export async function saveWarehouse(
  actor: AuditActor,
  data: Omit<Warehouse, 'id' | 'companyId' | 'createdAt' | 'updatedAt' | 'createdBy' | 'updatedBy'>,
  existingId?: string,
): Promise<string> {
  const id = existingId || slugifyId('wh', data.code);
  const path = `warehouses/${id}`;
  try {
    const batch = writeBatch(db);
    if (existingId) {
      batch.update(doc(db, 'warehouses', id), {
        branchId: data.branchId,
        code: data.code.trim().toUpperCase(),
        name: data.name.trim(),
        address: data.address.trim(),
        managerName: data.managerName.trim(),
        managerPhone: data.managerPhone.trim(),
        capacity: Number(data.capacity) || 0,
        capacityUnit: data.capacityUnit.trim() || 'Vehicles / Units',
        status: data.status,
        updatedAt: serverTimestamp(),
        updatedBy: actor.uid,
      });
    } else {
      batch.set(doc(db, 'warehouses', id), {
        id,
        companyId: actor.companyId,
        branchId: data.branchId,
        code: data.code.trim().toUpperCase(),
        name: data.name.trim(),
        address: data.address.trim(),
        managerName: data.managerName.trim(),
        managerPhone: data.managerPhone.trim(),
        capacity: Number(data.capacity) || 0,
        capacityUnit: data.capacityUnit.trim() || 'Vehicles / Units',
        status: data.status,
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
      warehouseId: id,
      userId: actor.uid,
      userEmail: actor.email,
      userName: actor.displayName,
      module: 'warehouses',
      action: existingId ? 'UPDATE' : 'CREATE',
      entityType: 'Warehouse',
      entityId: id,
      entityLabel: `${data.code.toUpperCase()} · ${data.name}`,
      summary: `${existingId ? 'Updated' : 'Created'} warehouse ${data.name} (${data.code.toUpperCase()})`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return id;
  } catch (err) {
    handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function toggleWarehouseStatus(
  actor: AuditActor,
  warehouse: Warehouse,
): Promise<void> {
  const nextStatus = warehouse.status === 'active' ? 'inactive' : 'active';
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'warehouses', warehouse.id), {
      status: nextStatus,
      updatedAt: serverTimestamp(),
      updatedBy: actor.uid,
    });
    const logId = makeLogId();
    batch.set(doc(db, 'audit_logs', logId), {
      id: logId,
      companyId: actor.companyId,
      branchId: warehouse.branchId,
      warehouseId: warehouse.id,
      userId: actor.uid,
      userEmail: actor.email,
      userName: actor.displayName,
      module: 'warehouses',
      action: nextStatus === 'active' ? 'ACTIVATE' : 'DEACTIVATE',
      entityType: 'Warehouse',
      entityId: warehouse.id,
      entityLabel: `${warehouse.code} · ${warehouse.name}`,
      summary: `${nextStatus === 'active' ? 'Activated' : 'Deactivated'} warehouse ${warehouse.name}`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `warehouses/${warehouse.id}`);
  }
}

// ---------------------------------------------------------------------------
// Roles Service
// ---------------------------------------------------------------------------
export async function listRoles(actor: AuditActor): Promise<Role[]> {
  try {
    const q = query(
      collection(db, 'roles'),
      where('companyId', '==', actor.companyId),
      limit(100),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as Role);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'roles');
  }
}

export async function saveRole(
  actor: AuditActor,
  data: Omit<Role, 'id' | 'companyId' | 'createdAt' | 'updatedAt' | 'createdBy' | 'updatedBy'>,
  existingId?: string,
): Promise<string> {
  const id = existingId || slugifyId('role', data.code);
  const path = `roles/${id}`;
  try {
    const batch = writeBatch(db);
    if (existingId) {
      batch.update(doc(db, 'roles', id), {
        code: data.code.trim().toUpperCase(),
        name: data.name.trim(),
        description: data.description.trim(),
        isAdminRole: Boolean(data.isAdminRole),
        permissions: data.permissions,
        status: data.status,
        updatedAt: serverTimestamp(),
        updatedBy: actor.uid,
      });
    } else {
      batch.set(doc(db, 'roles', id), {
        id,
        companyId: actor.companyId,
        code: data.code.trim().toUpperCase(),
        name: data.name.trim(),
        description: data.description.trim(),
        isSystem: false,
        isAdminRole: Boolean(data.isAdminRole),
        permissions: data.permissions,
        status: data.status,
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
      module: 'roles',
      action: existingId ? 'UPDATE' : 'CREATE',
      entityType: 'Role',
      entityId: id,
      entityLabel: `${data.code.toUpperCase()} · ${data.name}`,
      summary: `${existingId ? 'Updated' : 'Created'} role permissions for ${data.name}`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return id;
  } catch (err) {
    handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

// ---------------------------------------------------------------------------
// Users & Invites Service
// ---------------------------------------------------------------------------
export async function listUsers(actor: AuditActor): Promise<UserProfile[]> {
  if (!actor.isAdmin) return [];
  try {
    const q = query(
      collection(db, 'users'),
      where('companyId', '==', actor.companyId),
      limit(100),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as UserProfile);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'users');
  }
}

export async function listUserInvites(actor: AuditActor): Promise<UserInvite[]> {
  if (!actor.isAdmin) return [];
  try {
    const q = query(
      collection(db, 'user_invites'),
      where('companyId', '==', actor.companyId),
      limit(100),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as UserInvite);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'user_invites');
  }
}

export async function createUserInvite(
  actor: AuditActor,
  data: Omit<UserInvite, 'id' | 'companyId' | 'status' | 'createdAt' | 'updatedAt' | 'createdBy' | 'updatedBy'>,
): Promise<string> {
  const id = slugifyId('inv', data.email.split('@')[0]);
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'user_invites', id), {
      id,
      companyId: actor.companyId,
      email: data.email.trim().toLowerCase(),
      displayName: data.displayName.trim(),
      phone: data.phone.trim(),
      designation: data.designation.trim(),
      isAdmin: Boolean(data.isAdmin),
      roleIds: data.roleIds,
      branchIds: data.branchIds,
      warehouseIds: data.warehouseIds,
      modulePermissions: data.modulePermissions,
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: actor.uid,
      updatedBy: actor.uid,
    });
    const logId = makeLogId();
    batch.set(doc(db, 'audit_logs', logId), {
      id: logId,
      companyId: actor.companyId,
      userId: actor.uid,
      userEmail: actor.email,
      userName: actor.displayName,
      module: 'users',
      action: 'CREATE',
      entityType: 'UserInvite',
      entityId: id,
      entityLabel: data.email.trim().toLowerCase(),
      summary: `Invited ${data.displayName} (${data.email.trim().toLowerCase()}) with ${data.roleIds.length} role(s)`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `user_invites/${id}`);
  }
}

export async function updateUserAccess(
  actor: AuditActor,
  targetUserId: string,
  updates: Pick<
    UserProfile,
    'displayName' | 'phone' | 'designation' | 'isAdmin' | 'roleIds' | 'branchIds' | 'warehouseIds' | 'modulePermissions' | 'status'
  >,
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', targetUserId), {
      displayName: updates.displayName.trim(),
      phone: updates.phone.trim(),
      designation: updates.designation.trim(),
      isAdmin: Boolean(updates.isAdmin),
      roleIds: updates.roleIds,
      branchIds: updates.branchIds,
      warehouseIds: updates.warehouseIds,
      modulePermissions: updates.modulePermissions,
      status: updates.status,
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
      module: 'users',
      action: 'UPDATE',
      entityType: 'UserProfile',
      entityId: targetUserId,
      entityLabel: updates.displayName,
      summary: `Updated roles, warehouse access, and status (${updates.status}) for ${updates.displayName}`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${targetUserId}`);
  }
}

export async function revokeInvite(
  actor: AuditActor,
  invite: UserInvite,
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'user_invites', invite.id), {
      status: 'revoked',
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
      module: 'users',
      action: 'DEACTIVATE',
      entityType: 'UserInvite',
      entityId: invite.id,
      entityLabel: invite.email,
      summary: `Revoked pending invitation for ${invite.email}`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `user_invites/${invite.id}`);
  }
}

// ---------------------------------------------------------------------------
// Product Master Service
// ---------------------------------------------------------------------------
export async function listProducts(actor: AuditActor): Promise<Product[]> {
  try {
    if (!actor.isAdmin) {
      const allowedWarehouses = ['', ...actor.warehouseIds].slice(0, 30);
      const q = query(
        collection(db, 'products'),
        where('companyId', '==', actor.companyId),
        where('defaultWarehouseId', 'in', allowedWarehouses),
        limit(200),
      );
      const snap = await getDocs(q);
      return snap.docs.map((d) => d.data() as Product);
    }
    const q = query(
      collection(db, 'products'),
      where('companyId', '==', actor.companyId),
      limit(200),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as Product);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'products');
  }
}

export async function saveProduct(
  actor: AuditActor,
  data: Omit<Product, 'id' | 'companyId' | 'createdAt' | 'updatedAt' | 'createdBy' | 'updatedBy'>,
  existingId?: string,
): Promise<string> {
  const id = existingId || slugifyId('prd', data.productCode);
  const path = `products/${id}`;
  try {
    const batch = writeBatch(db);
    const payload = {
      productCode: data.productCode.trim().toUpperCase(),
      sku: data.sku.trim().toUpperCase(),
      name: data.name.trim(),
      category: data.category.trim(),
      brand: data.brand.trim(),
      model: data.model.trim(),
      colour: data.colour.trim(),
      unit: data.unit.trim().toUpperCase(),
      hsnCode: data.hsnCode.trim(),
      gstRate: Number(data.gstRate) || 0,
      purchasePrice: Number(data.purchasePrice) || 0,
      salesPrice: Number(data.salesPrice) || 0,
      minimumStock: Number(data.minimumStock) || 0,
      productType: data.productType,
      serialNumberRequired: Boolean(data.serialNumberRequired),
      barcode: data.barcode.trim(),
      defaultWarehouseId: data.defaultWarehouseId || '',
      description: data.description.trim(),
      status: data.status,
    };

    if (existingId) {
      batch.update(doc(db, 'products', id), {
        ...payload,
        updatedAt: serverTimestamp(),
        updatedBy: actor.uid,
      });
    } else {
      batch.set(doc(db, 'products', id), {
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
      warehouseId: payload.defaultWarehouseId,
      userId: actor.uid,
      userEmail: actor.email,
      userName: actor.displayName,
      module: 'products',
      action: existingId ? 'UPDATE' : 'CREATE',
      entityType: 'Product',
      entityId: id,
      entityLabel: `${payload.sku} · ${payload.name}`,
      summary: `${existingId ? 'Updated' : 'Created'} product ${payload.name} (SKU: ${payload.sku}, HSN: ${payload.hsnCode})`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return id;
  } catch (err) {
    handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function toggleProductStatus(
  actor: AuditActor,
  product: Product,
): Promise<void> {
  const nextStatus = product.status === 'active' ? 'inactive' : 'active';
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'products', product.id), {
      status: nextStatus,
      updatedAt: serverTimestamp(),
      updatedBy: actor.uid,
    });
    const logId = makeLogId();
    batch.set(doc(db, 'audit_logs', logId), {
      id: logId,
      companyId: actor.companyId,
      warehouseId: product.defaultWarehouseId || '',
      userId: actor.uid,
      userEmail: actor.email,
      userName: actor.displayName,
      module: 'products',
      action: nextStatus === 'active' ? 'ACTIVATE' : 'DEACTIVATE',
      entityType: 'Product',
      entityId: product.id,
      entityLabel: `${product.sku} · ${product.name}`,
      summary: `${nextStatus === 'active' ? 'Activated' : 'Deactivated'} product ${product.name} (${product.sku})`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `products/${product.id}`);
  }
}

// ---------------------------------------------------------------------------
// Audit Log Service
// ---------------------------------------------------------------------------
export async function listAuditLogs(actor: AuditActor, maxRows = 150): Promise<AuditLog[]> {
  try {
    const constraints = [
      where('companyId', '==', actor.companyId),
      ...(actor.isAdmin ? [] : [where('userId', '==', actor.uid)]),
      limit(maxRows),
    ];
    const q = query(collection(db, 'audit_logs'), ...constraints);
    const snap = await getDocs(q);
    const rows = snap.docs.map((d) => d.data() as AuditLog);
    rows.sort((a, b) => {
      const ta =
        a.createdAt && typeof a.createdAt === 'object' && 'toMillis' in a.createdAt
          ? (a.createdAt as { toMillis: () => number }).toMillis()
          : 0;
      const tb =
        b.createdAt && typeof b.createdAt === 'object' && 'toMillis' in b.createdAt
          ? (b.createdAt as { toMillis: () => number }).toMillis()
          : 0;
      return tb - ta;
    });
    return rows;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'audit_logs');
  }
}
