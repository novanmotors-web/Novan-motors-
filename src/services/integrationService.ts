import { deleteApp, initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  sendEmailVerification,
  signOut,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { db, handleFirestoreError, OperationType } from '../lib/firebase.ts';
import { normalizeLoginUserId, validateNewUserCredentialInput } from '../lib/integrationRules.ts';
import { recordAuditEvent, type AuditActor } from './erpService.ts';

async function listCompanyDocs<T>(collectionName: string, actor: AuditActor): Promise<T[]> {
  try {
    const q = query(
      collection(db, collectionName),
      where('companyId', '==', actor.companyId),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as T);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, collectionName);
    return [];
  }
}
import type {
  ApprovalHistoryEntry,
  CostingSheet,
  Customer,
  CustomerServiceCall,
  LoginUserMap,
  PurchaseOrder,
  RepairReplacementRequest,
  RolePermissionsMap,
  SalesOrder,
  ServiceJob,
  StockBalance,
  TelecallingLead,
  UserProfile,
  WarrantyRecord,
} from '../types/erp.ts';

// ---------------------------------------------------------------------------
// 1. Manual User ID & Password Creation (NO plaintext passwords stored!)
// ---------------------------------------------------------------------------
export async function resolveLoginEmailFromUserId(loginUserId: string): Promise<{
  email: string;
  status: 'active' | 'disabled';
} | null> {
  const normalized = normalizeLoginUserId(loginUserId);
  if (normalized.length < 3) return null;
  try {
    const snap = await getDoc(doc(db, 'login_user_map', normalized));
    if (!snap.exists()) return null;
    const data = snap.data() as LoginUserMap;
    return {
      email: data.email,
      status: data.status,
    };
  } catch (err) {
    console.warn('Could not resolve Login User ID:', err);
    return null;
  }
}

export async function createUserWithCredentials(
  actor: AuditActor,
  params: {
    displayName: string;
    employeeId: string;
    loginUserId: string;
    password: string;
    confirmPassword: string;
    phone: string;
    email: string;
    department: string;
    designation: string;
    isAdmin: boolean;
    roleIds: string[];
    branchIds: string[];
    warehouseIds: string[];
    modulePermissions: RolePermissionsMap;
    status: 'active' | 'disabled';
  },
  existingUsers: UserProfile[],
): Promise<{ uid: string; loginUserId: string; email: string }> {
  const normalizedId = normalizeLoginUserId(params.loginUserId);
  const existingIds = existingUsers
    .map((u) => u.loginUserId || '')
    .filter(Boolean);
  const existingEmails = existingUsers.map((u) => u.email);

  const validationError = validateNewUserCredentialInput(
    {
      displayName: params.displayName,
      employeeId: params.employeeId,
      loginUserId: params.loginUserId,
      password: params.password,
      confirmPassword: params.confirmPassword,
      phone: params.phone,
      email: params.email,
      department: params.department,
      designation: params.designation,
    },
    existingIds,
    existingEmails,
  );
  if (validationError) throw new Error(validationError);

  // Double-check Firestore login_user_map for duplicates
  const mapRef = doc(db, 'login_user_map', normalizedId);
  const existingMapSnap = await getDoc(mapRef);
  if (existingMapSnap.exists()) {
    throw new Error(`Login User ID "${normalizedId}" is already taken.`);
  }

  const email = params.email.trim().toLowerCase();
  const tempAppName = `novan-user-creator-${Date.now()}`;
  const tempApp = initializeApp(firebaseConfig, tempAppName);
  const tempAuth = getAuth(tempApp);

  let createdUid = '';
  try {
    const cred = await createUserWithEmailAndPassword(tempAuth, email, params.password);
    createdUid = cred.user.uid;
    try {
      await sendEmailVerification(cred.user);
    } catch {
      // Non-fatal; admin is notified to ask user to verify email
    }
    await signOut(tempAuth);
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code: unknown }).code)
        : '';
    if (code === 'auth/operation-not-allowed') {
      throw new Error(
        'Email/Password sign-in is disabled in Firebase Console. Enable it under Authentication → Sign-in method → Email/Password (project: gen-lang-client-0156699661), then try again. Meanwhile, you can use Invite User with Google Sign-In.',
      );
    }
    if (code === 'auth/email-already-in-use') {
      throw new Error(`The email "${email}" already has a Firebase Auth account. Use Invite User instead or enter a different email.`);
    }
    if (code === 'auth/weak-password') {
      throw new Error('Password is too weak. Please use at least 6 characters.');
    }
    if (code === 'auth/invalid-email') {
      throw new Error(`"${email}" is not a valid email address.`);
    }
    throw err;
  } finally {
    await deleteApp(tempApp);
  }

  const batch = writeBatch(db);
  const userProfile: UserProfile = {
    id: createdUid,
    uid: createdUid,
    companyId: actor.companyId,
    displayName: params.displayName.trim(),
    email,
    phone: params.phone.trim(),
    designation: params.designation.trim(),
    loginUserId: normalizedId,
    employeeId: params.employeeId.trim(),
    department: params.department.trim(),
    isAdmin: params.isAdmin,
    roleIds: params.roleIds,
    branchIds: params.branchIds,
    warehouseIds: params.warehouseIds,
    modulePermissions: params.modulePermissions,
    preferredLanguage: 'en',
    status: params.status,
    createdBy: actor.uid,
    updatedBy: actor.uid,
  };

  batch.set(doc(db, 'users', createdUid), {
    ...userProfile,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // Store ONLY non-secret mapping (NEVER plaintext password or password hash)
  const mapDoc: LoginUserMap = {
    id: normalizedId,
    companyId: actor.companyId,
    loginUserId: normalizedId,
    email,
    uid: createdUid,
    status: params.status,
    createdBy: actor.uid,
    updatedBy: actor.uid,
  };
  batch.set(mapRef, {
    ...mapDoc,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${createdUid}`);
  }

  await recordAuditEvent(actor, {
    module: 'users',
    action: 'CREATE',
    entityType: 'UserProfile',
    entityId: createdUid,
    entityLabel: `${params.displayName} (${normalizedId})`,
    summary: `Created user login "${normalizedId}" (${email}) in ${params.department || 'General'}`,
  });

  return { uid: createdUid, loginUserId: normalizedId, email };
}

export async function syncLoginUserMapStatus(
  actor: AuditActor,
  loginUserId: string | undefined,
  status: 'active' | 'disabled',
): Promise<void> {
  if (!loginUserId) return;
  const normalized = normalizeLoginUserId(loginUserId);
  if (!normalized) return;
  try {
    const ref = doc(db, 'login_user_map', normalized);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    await updateDoc(ref, {
      status,
      updatedAt: serverTimestamp(),
      updatedBy: actor.uid,
    });
  } catch (err) {
    console.warn('Could not sync login_user_map status:', err);
  }
}

// ---------------------------------------------------------------------------
// 2. Costing Calculator Sheets
// ---------------------------------------------------------------------------
export async function listCostingSheets(actor: AuditActor): Promise<CostingSheet[]> {
  const rows = await listCompanyDocs<CostingSheet>('costing_sheets', actor);
  return rows.sort((a, b) => (b.costingDate || '').localeCompare(a.costingDate || ''));
}

export async function saveCostingSheet(
  actor: AuditActor,
  sheet: Omit<CostingSheet, 'companyId' | 'createdAt' | 'updatedAt' | 'createdBy' | 'updatedBy'>,
  isNew: boolean,
): Promise<void> {
  const ref = doc(db, 'costing_sheets', sheet.id);
  try {
    if (isNew) {
      await setDoc(ref, {
        ...sheet,
        companyId: actor.companyId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: actor.uid,
        updatedBy: actor.uid,
      });
    } else {
      await updateDoc(ref, {
        ...sheet,
        updatedAt: serverTimestamp(),
        updatedBy: actor.uid,
      });
    }
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, `costing_sheets/${sheet.id}`);
  }
  await recordAuditEvent(actor, {
    module: 'accounts',
    action: isNew ? 'CREATE' : 'UPDATE',
    entityType: 'CostingSheet',
    entityId: sheet.id,
    entityLabel: `${sheet.sheetNumber} (${sheet.vlModelName})`,
    summary: `${isNew ? 'Saved' : 'Updated'} costing sheet for ${sheet.vlModelName} — Selling Price ₹${sheet.finalSellingPrice}`,
  });
}

// ---------------------------------------------------------------------------
// 3. Purchase Order / Sales Discount / Service Bill Approvals
// ---------------------------------------------------------------------------
function makeApprovalEntry(
  actor: AuditActor,
  action: ApprovalHistoryEntry['action'],
  remarks: string,
): ApprovalHistoryEntry {
  return {
    action,
    byUid: actor.uid,
    byName: actor.displayName || actor.email,
    remarks: remarks.trim() || `${action} by ${actor.displayName || actor.email}`,
    timestamp: new Date().toISOString(),
  };
}

export async function approveOrRejectPurchaseOrder(
  actor: AuditActor,
  po: PurchaseOrder,
  decision: 'APPROVED' | 'REJECTED',
  remarks: string,
): Promise<void> {
  const entry = makeApprovalEntry(actor, decision, remarks);
  const nowIso = new Date().toISOString();
  const nextHistory = [...(po.approvalHistory ?? []), entry];
  try {
    await updateDoc(doc(db, 'purchase_orders', po.id), {
      status: decision === 'APPROVED' ? 'Approved' : 'Rejected',
      ...(decision === 'APPROVED'
        ? { approvedBy: actor.displayName || actor.email, approvedAt: nowIso }
        : { rejectedBy: actor.displayName || actor.email, rejectedAt: nowIso }),
      approvalRemarks: remarks.trim(),
      approvalHistory: nextHistory,
      updatedAt: serverTimestamp(),
      updatedBy: actor.uid,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `purchase_orders/${po.id}`);
  }
  await recordAuditEvent(actor, {
    module: 'purchase',
    action: decision === 'APPROVED' ? 'APPROVE' : 'REJECT',
    entityType: 'PurchaseOrder',
    entityId: po.id,
    entityLabel: po.poNumber,
    summary: `${decision === 'APPROVED' ? 'Approved' : 'Rejected'} PO ${po.poNumber} (${po.supplierName})${remarks ? ` — ${remarks}` : ''}`,
  });
}

export async function approveOrRejectSalesDiscount(
  actor: AuditActor,
  order: SalesOrder,
  decision: 'APPROVED' | 'REJECTED',
  remarks: string,
): Promise<void> {
  const entry = makeApprovalEntry(actor, decision, remarks);
  const nowIso = new Date().toISOString();
  const nextHistory = [...(order.approvalHistory ?? []), entry];
  try {
    await updateDoc(doc(db, 'sales_orders', order.id), {
      discountApprovalStatus: decision === 'APPROVED' ? 'Approved' : 'Rejected',
      status: decision === 'APPROVED' ? 'Confirmed' : 'Discount Rejected',
      discountApprovedBy: actor.displayName || actor.email,
      discountApprovedAt: nowIso,
      discountApprovalRemarks: remarks.trim(),
      approvalHistory: nextHistory,
      updatedAt: serverTimestamp(),
      updatedBy: actor.uid,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `sales_orders/${order.id}`);
  }
  await recordAuditEvent(actor, {
    module: 'sales',
    action: decision === 'APPROVED' ? 'APPROVE' : 'REJECT',
    entityType: 'SalesOrder',
    entityId: order.id,
    entityLabel: order.orderNumber,
    summary: `${decision === 'APPROVED' ? 'Approved' : 'Rejected'} ${order.maxDiscountPercent ?? 0}% discount on SO ${order.orderNumber}`,
  });
}

export async function approveOrRejectServiceBill(
  actor: AuditActor,
  job: ServiceJob,
  decision: 'APPROVED' | 'REJECTED',
  remarks: string,
): Promise<void> {
  const entry = makeApprovalEntry(actor, decision, remarks);
  const nowIso = new Date().toISOString();
  const nextHistory = [...(job.approvalHistory ?? []), entry];
  try {
    await updateDoc(doc(db, 'service_jobs', job.id), {
      billApprovalStatus: decision === 'APPROVED' ? 'Approved' : 'Rejected',
      billApprovedBy: actor.displayName || actor.email,
      billApprovedAt: nowIso,
      billApprovalRemarks: remarks.trim(),
      approvalHistory: nextHistory,
      updatedAt: serverTimestamp(),
      updatedBy: actor.uid,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `service_jobs/${job.id}`);
  }
  await recordAuditEvent(actor, {
    module: 'service',
    action: decision === 'APPROVED' ? 'APPROVE' : 'REJECT',
    entityType: 'ServiceJob',
    entityId: job.id,
    entityLabel: job.jobCardNumber,
    summary: `${decision === 'APPROVED' ? 'Approved' : 'Rejected'} service bill ${job.jobCardNumber} (₹${job.grandTotal})`,
  });
}

// ---------------------------------------------------------------------------
// 4. Telecalling Department (Connected to Customers & Sales Orders)
// ---------------------------------------------------------------------------
export async function listTelecallingLeads(actor: AuditActor): Promise<TelecallingLead[]> {
  const rows = await listCompanyDocs<TelecallingLead>('telecalling_leads', actor);
  return rows.sort((a, b) => (b.leadDate || '').localeCompare(a.leadDate || ''));
}

export async function saveTelecallingLead(
  actor: AuditActor,
  lead: Omit<TelecallingLead, 'companyId' | 'createdAt' | 'updatedAt' | 'createdBy' | 'updatedBy'>,
  isNew: boolean,
): Promise<void> {
  const ref = doc(db, 'telecalling_leads', lead.id);
  try {
    if (isNew) {
      await setDoc(ref, {
        ...lead,
        companyId: actor.companyId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: actor.uid,
        updatedBy: actor.uid,
      });
    } else {
      await updateDoc(ref, {
        ...lead,
        updatedAt: serverTimestamp(),
        updatedBy: actor.uid,
      });
    }
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, `telecalling_leads/${lead.id}`);
  }
  await recordAuditEvent(actor, {
    module: 'telecalling',
    action: isNew ? 'CREATE' : 'UPDATE',
    entityType: 'TelecallingLead',
    entityId: lead.id,
    entityLabel: `${lead.leadNumber} — ${lead.customerName}`,
    summary: `${isNew ? 'Logged' : 'Updated'} telecalling lead ${lead.leadNumber} (${lead.callStatus})`,
  });
}

export async function convertLeadToSalesEnquiry(
  actor: AuditActor,
  lead: TelecallingLead,
  params: {
    branchId: string;
    warehouseId: string;
    existingCustomers: Customer[];
  },
): Promise<{ customerId: string; salesOrderId: string; salesOrderNumber: string }> {
  const existingCustomer = params.existingCustomers.find(
    (c) =>
      c.phone &&
      lead.phone &&
      c.phone.replace(/\D/g, '').slice(-10) === lead.phone.replace(/\D/g, '').slice(-10),
  );
  const customerId = existingCustomer?.id ?? `cust-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
  const customerName = existingCustomer?.name ?? lead.customerName;
  const customerState = existingCustomer?.state ?? (lead.state || 'West Bengal');

  const salesOrderId = `so-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
  const salesOrderNumber = `ENQ-${new Date().getFullYear()}-${String(Date.now()).slice(-5)}`;
  const today = new Date().toISOString().slice(0, 10);

  const batch = writeBatch(db);
  if (!existingCustomer) {
    batch.set(doc(db, 'customers', customerId), {
      id: customerId,
      companyId: actor.companyId,
      code: `C-${String(Date.now()).slice(-5)}`,
      name: lead.customerName,
      phone: lead.phone,
      email: lead.email || '',
      address: lead.city || '',
      city: lead.city || '',
      state: customerState,
      pincode: '',
      gstin: '',
      openingBalance: 0,
      currentBalance: 0,
      creditLimit: 0,
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: actor.uid,
      updatedBy: actor.uid,
    });
  }

  batch.set(doc(db, 'sales_orders', salesOrderId), {
    id: salesOrderId,
    companyId: actor.companyId,
    branchId: params.branchId,
    warehouseId: params.warehouseId,
    orderNumber: salesOrderNumber,
    orderDate: today,
    deliveryDate: today,
    partyType: 'Customer',
    partyId: customerId,
    partyName: customerName,
    partyState: customerState,
    partyGstin: existingCustomer?.gstin || '',
    items: [],
    subtotal: 0,
    totalTax: 0,
    grandTotal: 0,
    status: 'Enquiry',
    discountApprovalStatus: 'Not Required',
    maxDiscountPercent: 0,
    sourceLeadId: lead.id,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: actor.uid,
    updatedBy: actor.uid,
  });

  batch.update(doc(db, 'telecalling_leads', lead.id), {
    callStatus: 'Converted',
    convertedCustomerId: customerId,
    convertedSalesOrderId: salesOrderId,
    convertedSalesOrderNumber: salesOrderNumber,
    updatedAt: serverTimestamp(),
    updatedBy: actor.uid,
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `telecalling_leads/${lead.id}`);
  }

  await recordAuditEvent(actor, {
    module: 'telecalling',
    action: 'CREATE',
    entityType: 'SalesOrder',
    entityId: salesOrderId,
    entityLabel: salesOrderNumber,
    summary: `Converted lead ${lead.leadNumber} (${lead.customerName}) to Sales Enquiry ${salesOrderNumber}`,
  });

  return { customerId, salesOrderId, salesOrderNumber };
}

// ---------------------------------------------------------------------------
// 5. Existing Customer Service Call Management
// ---------------------------------------------------------------------------
export async function listServiceCalls(actor: AuditActor): Promise<CustomerServiceCall[]> {
  const rows = await listCompanyDocs<CustomerServiceCall>('service_calls', actor);
  return rows.sort((a, b) => (b.callDate || '').localeCompare(a.callDate || ''));
}

export async function saveServiceCall(
  actor: AuditActor,
  call: Omit<CustomerServiceCall, 'companyId' | 'createdAt' | 'updatedAt' | 'createdBy' | 'updatedBy'>,
  isNew: boolean,
): Promise<void> {
  const ref = doc(db, 'service_calls', call.id);
  try {
    if (isNew) {
      await setDoc(ref, {
        ...call,
        companyId: actor.companyId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: actor.uid,
        updatedBy: actor.uid,
      });
    } else {
      await updateDoc(ref, {
        ...call,
        updatedAt: serverTimestamp(),
        updatedBy: actor.uid,
      });
    }
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, `service_calls/${call.id}`);
  }
  await recordAuditEvent(actor, {
    module: 'service',
    action: isNew ? 'CREATE' : 'UPDATE',
    entityType: 'CustomerServiceCall',
    entityId: call.id,
    entityLabel: `${call.callNumber} — ${call.customerName}`,
    summary: `${isNew ? 'Logged' : 'Updated'} service call ${call.callNumber} (${call.issueCategory})`,
  });
}

export async function convertCallToServiceJob(
  actor: AuditActor,
  call: CustomerServiceCall,
  warehouseId: string,
): Promise<{ jobId: string; jobCardNumber: string }> {
  const jobId = `job-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
  const jobCardNumber = `JC-${new Date().getFullYear()}-${String(Date.now()).slice(-5)}`;
  const today = new Date().toISOString().slice(0, 10);

  const batch = writeBatch(db);
  batch.set(doc(db, 'service_jobs', jobId), {
    id: jobId,
    companyId: actor.companyId,
    branchId: call.branchId,
    warehouseId,
    jobCardNumber,
    serviceDate: today,
    vehicleSerialId: call.vehicleSerialId || '',
    vehicleNumber: '',
    chassisNumber: call.chassisNumber || '',
    motorNumber: '',
    vehicleModel: call.vehicleModel || '',
    customerName: call.customerName,
    customerPhone: call.customerPhone,
    dealerName: '',
    complaint: `[${call.issueCategory}] ${call.issueSummary}`,
    technicianName: call.assignedTo || '',
    sparePartsIssued: [],
    labourCharges: 0,
    partsTotal: 0,
    grandTotal: 0,
    feedback: '',
    status: 'Open',
    billApprovalStatus: 'Not Required',
    serviceCallId: call.id,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: actor.uid,
    updatedBy: actor.uid,
  });

  batch.update(doc(db, 'service_calls', call.id), {
    callStatus: 'Job Card Created',
    linkedJobCardId: jobId,
    linkedJobCardNumber: jobCardNumber,
    updatedAt: serverTimestamp(),
    updatedBy: actor.uid,
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `service_calls/${call.id}`);
  }

  await recordAuditEvent(actor, {
    module: 'service',
    action: 'CREATE',
    entityType: 'ServiceJob',
    entityId: jobId,
    entityLabel: jobCardNumber,
    summary: `Created Job Card ${jobCardNumber} from Service Call ${call.callNumber}`,
  });

  return { jobId, jobCardNumber };
}

// ---------------------------------------------------------------------------
// 6. Repairing & Replacement Approval (Connected to Spare Parts & Warranty)
// ---------------------------------------------------------------------------
export async function listRepairReplacementRequests(
  actor: AuditActor,
): Promise<RepairReplacementRequest[]> {
  const rows = await listCompanyDocs<RepairReplacementRequest>(
    'repair_replacement_requests',
    actor,
  );
  return rows.sort((a, b) => (b.requestDate || '').localeCompare(a.requestDate || ''));
}

export async function saveRepairReplacementRequest(
  actor: AuditActor,
  req: Omit<RepairReplacementRequest, 'companyId' | 'createdAt' | 'updatedAt' | 'createdBy' | 'updatedBy'>,
  isNew: boolean,
): Promise<void> {
  const ref = doc(db, 'repair_replacement_requests', req.id);
  try {
    if (isNew) {
      await setDoc(ref, {
        ...req,
        companyId: actor.companyId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: actor.uid,
        updatedBy: actor.uid,
      });
    } else {
      await updateDoc(ref, {
        ...req,
        updatedAt: serverTimestamp(),
        updatedBy: actor.uid,
      });
    }
  } catch (err) {
    handleFirestoreError(
      err,
      isNew ? OperationType.CREATE : OperationType.UPDATE,
      `repair_replacement_requests/${req.id}`,
    );
  }
  await recordAuditEvent(actor, {
    module: 'service',
    action: isNew ? 'CREATE' : 'UPDATE',
    entityType: 'RepairReplacementRequest',
    entityId: req.id,
    entityLabel: req.requestNumber,
    summary: `${isNew ? 'Submitted' : 'Updated'} ${req.requestType} request ${req.requestNumber} for ${req.partProductName} × ${req.quantity}`,
  });
}

export async function processRepairReplacementApproval(
  actor: AuditActor,
  req: RepairReplacementRequest,
  decision: 'APPROVED' | 'REJECTED',
  remarks: string,
  allowNegativeStock = false,
): Promise<void> {
  const entry = makeApprovalEntry(actor, decision, remarks);
  const nowIso = new Date().toISOString();
  const nextHistory = [...(req.approvalHistory ?? []), entry];
  const batch = writeBatch(db);

  if (decision === 'APPROVED') {
    // 1. Deduct spare part from central stock_balances if linked
    if (req.partProductId && req.warehouseId && req.quantity > 0) {
      const balId = `${req.warehouseId}__${req.partProductId}`;
      const balSnap = await getDoc(doc(db, 'stock_balances', balId));
      const bal = balSnap.exists() ? (balSnap.data() as StockBalance) : null;
      const availableQty = bal?.availableQty ?? 0;
      const nextQty = availableQty - req.quantity;
      if (!allowNegativeStock && nextQty < 0) {
        throw new Error(
          `Insufficient spare part stock for ${req.partProductName}. Available: ${availableQty}, Requested: ${req.quantity}.`,
        );
      }
      if (balSnap.exists()) {
        batch.update(doc(db, 'stock_balances', balId), {
          availableQty: nextQty,
          updatedAt: serverTimestamp(),
          updatedBy: actor.uid,
        });
      }
      const movId = `mov-rr-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
      batch.set(doc(db, 'stock_movements', movId), {
        id: movId,
        companyId: actor.companyId,
        branchId: req.branchId,
        warehouseId: req.warehouseId,
        productId: req.partProductId,
        productCode: req.partProductCode,
        productName: req.partProductName,
        transactionDate: nowIso.slice(0, 10),
        transactionType: 'SERVICE_ISSUE',
        quantity: -req.quantity,
        balanceAfter: nextQty,
        referenceType: 'RepairReplacement',
        referenceId: req.id,
        referenceNumber: req.requestNumber,
        unitCost: req.quantity > 0 ? req.estimatedCost / req.quantity : 0,
        remarks: `${req.requestType} approved for ${req.customerName} (${req.chassisNumber || req.jobCardNumber})`,
        createdAt: serverTimestamp(),
        createdBy: actor.uid,
      });
    }

    // 2. Append warranty claim history if linked to WarrantyRecord
    if (req.warrantyRecordId) {
      const wRef = doc(db, 'warranty_records', req.warrantyRecordId);
      const wSnap = await getDoc(wRef);
      if (wSnap.exists()) {
        const wr = wSnap.data() as WarrantyRecord;
        const claims = [
          ...(wr.claims ?? []),
          {
            claimId: req.requestNumber,
            claimDate: req.requestDate,
            issue: req.reason,
            status: 'Replaced' as const,
            replacementSerial: req.newSerialNumber || req.partProductCode,
          },
        ];
        batch.update(wRef, {
          claims,
          status: 'Claimed',
          updatedAt: serverTimestamp(),
        });
      }
    }
  }

  batch.update(doc(db, 'repair_replacement_requests', req.id), {
    status: decision === 'APPROVED' ? 'Issued' : 'Rejected',
    ...(decision === 'APPROVED'
      ? { approvedBy: actor.displayName || actor.email, approvedAt: nowIso }
      : { rejectedBy: actor.displayName || actor.email, rejectedAt: nowIso }),
    approvalRemarks: remarks.trim(),
    approvalHistory: nextHistory,
    updatedAt: serverTimestamp(),
    updatedBy: actor.uid,
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `repair_replacement_requests/${req.id}`);
  }

  await recordAuditEvent(actor, {
    module: 'service',
    action: decision === 'APPROVED' ? 'APPROVE' : 'REJECT',
    entityType: 'RepairReplacementRequest',
    entityId: req.id,
    entityLabel: req.requestNumber,
    summary: `${decision === 'APPROVED' ? 'Approved & issued' : 'Rejected'} ${req.requestType} ${req.requestNumber} (${req.partProductName} × ${req.quantity})`,
  });
}
