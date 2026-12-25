import {
  arrayUnion,
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase.ts';
import { round2 } from '../lib/gstEngine.ts';
import { buildLedgerIdempotencyKey } from '../lib/modelAndLedger.ts';
import {
  DEFAULT_EXPENSE_CATEGORIES,
  buildPaymentIdempotencyKey,
  canApprovePaymentRequest,
  canExecuteAccountsPayment,
  computePostPaymentState,
  nextStatusAfterApprovalAction,
  resolveApprovalRule,
  resolveFinancialYearId,
  slugifyDepartment,
  sumExpenseItems,
  sumInvoiceRefs,
  validatePurchasePaymentEligibility,
} from '../lib/paymentRequestRules.ts';
import { slugifyId } from '../lib/validators.ts';
import type { AuditActor } from './erpService.ts';
import { listAccountsAndInit } from './salesFinanceService.ts';
import type {
  AccountHead,
  Customer,
  Dealer,
  ErpDepartment,
  ErpNotification,
  ExpenseCategoryConfig,
  JournalEntryLine,
  PaymentApprovalRecord,
  PaymentApprovalRule,
  PaymentAttachmentMeta,
  PaymentExecutionMode,
  PaymentInvoiceRef,
  PaymentPayeeType,
  PaymentPriority,
  PaymentRequest,
  PaymentRequestItem,
  PaymentRequestKind,
  PaymentRequestStatus,
  PaymentTransaction,
  PaymentVoucher,
  PurchaseInvoice,
  PurchasePaymentType,
  Supplier,
  UserProfile,
} from '../types/erp.ts';

function makeId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function isFirestoreError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    typeof (err as { code: unknown }).code === 'string'
  );
}

// ---------------------------------------------------------------------------
// 1. Expense Categories & Subcategories (with safe default initialization)
// ---------------------------------------------------------------------------
export async function listExpenseCategories(
  actor: AuditActor,
  canSeed = false,
): Promise<ExpenseCategoryConfig[]> {
  try {
    const q = query(
      collection(db, 'expense_categories'),
      where('companyId', '==', actor.companyId),
      limit(100),
    );
    const snap = await getDocs(q);
    if (snap.empty && canSeed) {
      const fy = resolveFinancialYearId();
      const batch = writeBatch(db);
      const seeded: ExpenseCategoryConfig[] = [];
      for (const seed of DEFAULT_EXPENSE_CATEGORIES) {
        const id = slugifyId(`expcat-${actor.companyId}`, seed.code);
        const docData: Omit<ExpenseCategoryConfig, 'createdAt' | 'updatedAt'> = {
          id,
          companyId: actor.companyId,
          branchId: '',
          departmentId: 'all',
          financialYearId: fy,
          requestNumber: seed.code,
          name: seed.name,
          subcategories: [...seed.subcategories],
          defaultExpenseAccountCode: seed.defaultExpenseAccountCode,
          isSystemDefault: true,
          status: 'active',
          createdBy: actor.uid,
          updatedBy: actor.uid,
        };
        batch.set(doc(db, 'expense_categories', id), {
          ...docData,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        seeded.push(docData);
      }
      await batch.commit();
      return seeded.sort((a, b) => a.name.localeCompare(b.name));
    }

    if (snap.empty) {
      // Return read-only default definitions in memory when non-admin views before admin seeds
      const fy = resolveFinancialYearId();
      return DEFAULT_EXPENSE_CATEGORIES.map((seed) => ({
        id: slugifyId(`expcat-${actor.companyId}`, seed.code),
        companyId: actor.companyId,
        branchId: '',
        departmentId: 'all',
        financialYearId: fy,
        requestNumber: seed.code,
        name: seed.name,
        subcategories: [...seed.subcategories],
        defaultExpenseAccountCode: seed.defaultExpenseAccountCode,
        isSystemDefault: true,
        status: 'active',
        createdBy: 'system',
        updatedBy: 'system',
      }));
    }

    return snap.docs
      .map((d) => d.data() as ExpenseCategoryConfig)
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'expense_categories');
  }
}

export async function saveExpenseCategory(
  actor: AuditActor,
  data: {
    id?: string;
    code: string;
    name: string;
    subcategories: string[];
    defaultExpenseAccountCode: string;
    status: 'active' | 'inactive';
  },
): Promise<string> {
  const cleanName = data.name.trim();
  const cleanCode = (data.code.trim() || cleanName).toUpperCase().replace(/[^A-Z0-9]+/g, '-').slice(0, 32);
  if (!cleanName) throw new Error('Category name is required.');
  const subs = Array.from(new Set(data.subcategories.map((s) => s.trim()).filter(Boolean)));
  const id = data.id || slugifyId(`expcat-${actor.companyId}`, cleanCode);
  const fy = resolveFinancialYearId();

  try {
    if (data.id) {
      await updateDoc(doc(db, 'expense_categories', id), {
        requestNumber: cleanCode,
        name: cleanName,
        subcategories: subs,
        defaultExpenseAccountCode: data.defaultExpenseAccountCode || '5101',
        status: data.status,
        updatedAt: serverTimestamp(),
        updatedBy: actor.uid,
      });
    } else {
      await setDoc(doc(db, 'expense_categories', id), {
        id,
        companyId: actor.companyId,
        branchId: '',
        departmentId: 'all',
        financialYearId: fy,
        requestNumber: cleanCode,
        name: cleanName,
        subcategories: subs,
        defaultExpenseAccountCode: data.defaultExpenseAccountCode || '5101',
        isSystemDefault: false,
        status: data.status,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: actor.uid,
        updatedBy: actor.uid,
      });
    }
    return id;
  } catch (err) {
    handleFirestoreError(err, data.id ? OperationType.UPDATE : OperationType.CREATE, `expense_categories/${id}`);
  }
}

// ---------------------------------------------------------------------------
// 2. Configurable Approval Matrix Rules
// ---------------------------------------------------------------------------
export async function listApprovalRules(actor: AuditActor): Promise<PaymentApprovalRule[]> {
  try {
    const q = query(
      collection(db, 'payment_approval_rules'),
      where('companyId', '==', actor.companyId),
      limit(100),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as PaymentApprovalRule)
      .sort((a, b) => (a.minAmount || 0) - (b.minAmount || 0));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'payment_approval_rules');
  }
}

export async function saveApprovalRule(
  actor: AuditActor,
  data: {
    id?: string;
    code: string;
    branchId: string;
    departmentName: string;
    minAmount: number;
    maxAmount: number;
    levelsRequired: 1 | 2;
    deptApproverRoleIds: string[];
    adminApproverRoleIds: string[];
    allowEmergencyBypassDept: boolean;
    blockSelfApproval: boolean;
    status: 'active' | 'inactive';
  },
): Promise<string> {
  const cleanCode = data.code.trim().toUpperCase() || `RULE-${Date.now().toString().slice(-4)}`;
  const id = data.id || slugifyId(`parule-${actor.companyId}`, cleanCode);
  const deptId = data.departmentName ? slugifyDepartment(data.departmentName) : '';
  const fy = resolveFinancialYearId();

  try {
    if (data.id) {
      await updateDoc(doc(db, 'payment_approval_rules', id), {
        requestNumber: cleanCode,
        branchId: data.branchId || '',
        departmentId: deptId,
        departmentName: data.departmentName || '',
        minAmount: Math.max(0, Number(data.minAmount) || 0),
        maxAmount: Math.max(0, Number(data.maxAmount) || 0),
        levelsRequired: data.levelsRequired,
        deptApproverRoleIds: data.deptApproverRoleIds,
        adminApproverRoleIds: data.adminApproverRoleIds,
        allowEmergencyBypassDept: data.allowEmergencyBypassDept,
        blockSelfApproval: data.blockSelfApproval,
        status: data.status,
        updatedAt: serverTimestamp(),
        updatedBy: actor.uid,
      });
    } else {
      await setDoc(doc(db, 'payment_approval_rules', id), {
        id,
        companyId: actor.companyId,
        branchId: data.branchId || '',
        departmentId: deptId,
        departmentName: data.departmentName || '',
        financialYearId: fy,
        requestNumber: cleanCode,
        minAmount: Math.max(0, Number(data.minAmount) || 0),
        maxAmount: Math.max(0, Number(data.maxAmount) || 0),
        levelsRequired: data.levelsRequired,
        deptApproverRoleIds: data.deptApproverRoleIds,
        adminApproverRoleIds: data.adminApproverRoleIds,
        allowEmergencyBypassDept: data.allowEmergencyBypassDept,
        blockSelfApproval: data.blockSelfApproval,
        status: data.status,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: actor.uid,
        updatedBy: actor.uid,
      });
    }
    return id;
  } catch (err) {
    handleFirestoreError(err, data.id ? OperationType.UPDATE : OperationType.CREATE, `payment_approval_rules/${id}`);
  }
}

// ---------------------------------------------------------------------------
// 3. Payment Requests, Approvals, Transactions & Vouchers Listing
// ---------------------------------------------------------------------------
export async function listPaymentRequests(actor: AuditActor): Promise<PaymentRequest[]> {
  try {
    const q = query(
      collection(db, 'payment_requests'),
      where('companyId', '==', actor.companyId),
      limit(400),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as PaymentRequest)
      .sort((a, b) => (b.requestDate || '').localeCompare(a.requestDate || '') || (b.requestNumber || '').localeCompare(a.requestNumber || ''));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'payment_requests');
  }
}

export async function listPaymentApprovals(
  actor: AuditActor,
  requestId?: string,
): Promise<PaymentApprovalRecord[]> {
  try {
    const constraints = [where('companyId', '==', actor.companyId)];
    if (requestId) constraints.push(where('requestId', '==', requestId));
    const q = query(collection(db, 'payment_approvals'), ...constraints, limit(300));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as PaymentApprovalRecord);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'payment_approvals');
  }
}

export async function listPaymentTransactions(
  actor: AuditActor,
  requestId?: string,
): Promise<PaymentTransaction[]> {
  try {
    const constraints = [where('companyId', '==', actor.companyId)];
    if (requestId) constraints.push(where('requestId', '==', requestId));
    const q = query(collection(db, 'payment_transactions'), ...constraints, limit(400));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as PaymentTransaction)
      .sort((a, b) => (b.paymentDate || '').localeCompare(a.paymentDate || ''));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'payment_transactions');
  }
}

export async function listPaymentVouchers(actor: AuditActor): Promise<PaymentVoucher[]> {
  try {
    const q = query(
      collection(db, 'payment_vouchers'),
      where('companyId', '==', actor.companyId),
      limit(400),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as PaymentVoucher)
      .sort((a, b) => (b.voucherDate || '').localeCompare(a.voucherDate || ''));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'payment_vouchers');
  }
}

// ---------------------------------------------------------------------------
// 4. Create / Update / Submit Payment Request
// ---------------------------------------------------------------------------
export interface SavePaymentRequestInput {
  id?: string;
  requestNumber?: string;
  requestDate: string;
  branchId: string;
  departmentName: ErpDepartment;
  requestKind: PaymentRequestKind;
  purchasePaymentType?: PurchasePaymentType;
  category: string;
  subcategory: string;
  payeeType: PaymentPayeeType;
  payeeId?: string;
  payeeCode?: string;
  payeeName: string;
  relatedPartyType?: PaymentRequest['relatedPartyType'];
  relatedPartyId?: string;
  relatedPartyName?: string;
  relatedPoNumber?: string;
  relatedGrnNumber?: string;
  relatedInvoiceNumber?: string;
  relatedJobCardNumber?: string;
  description: string;
  expenseDate: string;
  requestedAmount: number;
  gstAmount: number;
  priority: PaymentPriority;
  preferredPaymentMethod: PaymentExecutionMode;
  requiredPaymentDate: string;
  preferredAccountId?: string;
  preferredAccountName?: string;
  reason: string;
  remarks: string;
  items: PaymentRequestItem[];
  invoiceRefs: PaymentInvoiceRef[];
  attachments: PaymentAttachmentMeta[];
  advanceAuthorized?: boolean;
  submitNow?: boolean;
}

export async function savePaymentRequest(
  actor: AuditActor,
  input: SavePaymentRequestInput,
  existingRequests: PaymentRequest[],
  rules: PaymentApprovalRule[],
): Promise<{ id: string; requestNumber: string; status: PaymentRequestStatus }> {
  const deptId = slugifyDepartment(input.departmentName);
  const fy = resolveFinancialYearId(input.requestDate);
  const requestNumber =
    input.requestNumber?.trim() ||
    `PR-${fy.replace('FY', '')}-${Date.now().toString().slice(-5)}`;
  const id = input.id || slugifyId('pr', requestNumber);

  if (!input.payeeName.trim()) {
    throw new Error('Payee name is required.');
  }

  // Compute totals strictly from line items or invoice refs when supplied
  let requestedAmount = round2(Math.max(0, Number(input.requestedAmount) || 0));
  let gstAmount = round2(Math.max(0, Number(input.gstAmount) || 0));
  if (input.requestKind === 'EXPENSE' && input.items.length > 0) {
    const s = sumExpenseItems(input.items);
    requestedAmount = s.taxable;
    gstAmount = s.gst;
  } else if (input.requestKind === 'PURCHASE' && input.invoiceRefs.length > 0) {
    const s = sumInvoiceRefs(input.invoiceRefs);
    requestedAmount = round2(Math.max(0, s.requested - s.gst));
    gstAmount = s.gst;
    if (requestedAmount <= 0 && s.requested > 0) {
      requestedAmount = s.requested;
      gstAmount = 0;
    }
  }
  const totalAmount =
    input.requestKind === 'PURCHASE' && input.invoiceRefs.length > 0
      ? sumInvoiceRefs(input.invoiceRefs).requested
      : round2(requestedAmount + gstAmount);

  if (totalAmount <= 0) {
    throw new Error('Total requested amount must be greater than zero.');
  }

  if (input.requestKind === 'PURCHASE') {
    const check = validatePurchasePaymentEligibility({
      supplierId: input.payeeId || '',
      purchasePaymentType: input.purchasePaymentType || 'Purchase Invoice Payment',
      poNumber: input.relatedPoNumber,
      advanceAuthorized: input.advanceAuthorized,
      invoiceRefs: input.invoiceRefs,
      requestedAmount: totalAmount,
      existingRequests,
      currentRequestId: input.id,
    });
    if (!check.valid) throw new Error(check.error);
  }

  const rule = resolveApprovalRule(rules, {
    departmentId: deptId,
    branchId: input.branchId,
    amount: totalAmount,
  });
  const levelsRequired = rule?.levelsRequired ?? 2;

  const baseStatus: PaymentRequestStatus = input.submitNow
    ? nextStatusAfterApprovalAction(
        { priority: input.priority } as PaymentRequest,
        'SUBMIT',
        rule,
      )
    : 'Draft';

  const payload = {
    id,
    companyId: actor.companyId,
    branchId: input.branchId || '',
    departmentId: deptId,
    departmentName: input.departmentName,
    financialYearId: fy,
    requestNumber,
    requestDate: input.requestDate,
    requestKind: input.requestKind,
    purchasePaymentType: input.requestKind === 'PURCHASE' ? input.purchasePaymentType || 'Purchase Invoice Payment' : '',
    requesterName: actor.displayName,
    requesterUid: actor.uid,
    category: input.category || (input.requestKind === 'PURCHASE' ? 'Purchase Payment' : 'General Expense'),
    subcategory: input.subcategory || (input.requestKind === 'PURCHASE' ? input.purchasePaymentType || '' : ''),
    payeeType: input.payeeType,
    payeeId: input.payeeId || '',
    payeeCode: input.payeeCode || '',
    payeeName: input.payeeName.trim(),
    relatedPartyType: input.relatedPartyType || (input.payeeType === 'Supplier' || input.payeeType === 'Vendor' ? 'Vendor' : 'Other'),
    relatedPartyId: input.relatedPartyId || input.payeeId || '',
    relatedPartyName: input.relatedPartyName || input.payeeName.trim(),
    relatedPoNumber: input.relatedPoNumber?.trim() || '',
    relatedGrnNumber: input.relatedGrnNumber?.trim() || '',
    relatedInvoiceNumber:
      input.relatedInvoiceNumber?.trim() ||
      input.invoiceRefs.map((r) => r.supplierInvoiceNumber).join(', '),
    relatedJobCardNumber: input.relatedJobCardNumber?.trim() || '',
    description: input.description.trim() || input.reason.trim() || requestNumber,
    expenseDate: input.expenseDate || input.requestDate,
    requestedAmount: round2(requestedAmount),
    gstAmount: round2(gstAmount),
    totalAmount,
    approvedAmount: 0,
    paidAmount: 0,
    remainingAmount: totalAmount,
    priority: input.priority,
    preferredPaymentMethod: input.preferredPaymentMethod,
    requiredPaymentDate: input.requiredPaymentDate || input.requestDate,
    preferredAccountId: input.preferredAccountId || '',
    preferredAccountName: input.preferredAccountName || '',
    reason: input.reason.trim(),
    remarks: input.remarks.trim(),
    items: input.items,
    invoiceRefs: input.invoiceRefs,
    attachments: input.attachments,
    status: baseStatus,
    approvalLevelRequired: levelsRequired,
    currentApprovalLevel: 0,
    advanceAuthorized: Boolean(input.advanceAuthorized),
    updatedAt: serverTimestamp(),
    updatedBy: actor.uid,
  };

  try {
    const batch = writeBatch(db);
    const reqRef = doc(db, 'payment_requests', id);

    if (input.id) {
      batch.update(reqRef, payload);
    } else {
      batch.set(reqRef, {
        ...payload,
        createdAt: serverTimestamp(),
        createdBy: actor.uid,
      });
    }

    // Mirror individual expense line items into payment_request_items
    for (const item of input.items) {
      const itemId = slugifyId(`pri-${id}`, item.id || makeId('li'));
      batch.set(doc(db, 'payment_request_items', itemId), {
        ...item,
        id: itemId,
        requestId: id,
        requestNumber,
        companyId: actor.companyId,
        branchId: input.branchId || '',
        departmentId: deptId,
        financialYearId: fy,
        status: baseStatus,
        createdAt: serverTimestamp(),
        createdBy: actor.uid,
        updatedAt: serverTimestamp(),
        updatedBy: actor.uid,
      });
    }

    if (input.submitNow) {
      const appId = makeId('papp');
      batch.set(doc(db, 'payment_approvals', appId), {
        id: appId,
        companyId: actor.companyId,
        branchId: input.branchId || '',
        departmentId: deptId,
        financialYearId: fy,
        requestId: id,
        requestNumber,
        action: 'SUBMIT',
        level: 0,
        previousStatus: 'Draft',
        newStatus: baseStatus,
        actorUid: actor.uid,
        actorName: actor.displayName,
        actorRole: 'Requester',
        comment: input.reason.trim() || 'Submitted for approval',
        status: baseStatus,
        createdAt: serverTimestamp(),
        createdBy: actor.uid,
        updatedAt: serverTimestamp(),
        updatedBy: actor.uid,
      });

      const notifId = makeId('notif');
      batch.set(doc(db, 'erp_notifications', notifId), {
        id: notifId,
        companyId: actor.companyId,
        branchId: input.branchId || '',
        departmentId: deptId,
        financialYearId: fy,
        requestNumber,
        title: `New Payment Request: ${requestNumber}`,
        message: `${actor.displayName} (${input.departmentName}) submitted ₹${totalAmount.toLocaleString('en-IN')} for ${input.payeeName}.`,
        eventType: 'PR_SUBMITTED',
        targetRoles: baseStatus === 'Department Verification' ? ['MANAGEMENT', 'ADMIN', 'PURCHASE'] : ['ADMIN', 'MANAGEMENT'],
        entityType: 'PaymentRequest',
        entityId: id,
        readByUids: [],
        status: 'unread',
        createdAt: serverTimestamp(),
        createdBy: actor.uid,
        updatedAt: serverTimestamp(),
        updatedBy: actor.uid,
      });
    }

    const logId = makeId('log');
    batch.set(doc(db, 'audit_logs', logId), {
      id: logId,
      companyId: actor.companyId,
      branchId: input.branchId || '',
      userId: actor.uid,
      userEmail: actor.email,
      userName: actor.displayName,
      module: 'payment_requests',
      action: input.submitNow ? 'SUBMIT_PAYMENT_REQUEST' : 'SAVE_PAYMENT_REQUEST_DRAFT',
      entityType: 'PaymentRequest',
      entityId: id,
      entityLabel: `${requestNumber} · ${input.payeeName}`,
      summary: `${input.submitNow ? 'Submitted' : 'Saved draft'} ${input.requestKind} payment request ${requestNumber} (₹${totalAmount.toFixed(2)}) for ${input.departmentName}`,
      status: 'success',
      createdAt: serverTimestamp(),
    });

    await batch.commit();
    return { id, requestNumber, status: baseStatus };
  } catch (err) {
    if (err instanceof Error && !isFirestoreError(err)) throw err;
    handleFirestoreError(err, input.id ? OperationType.UPDATE : OperationType.CREATE, `payment_requests/${id}`);
  }
}

export async function submitDraftPaymentRequest(
  actor: AuditActor,
  req: PaymentRequest,
  rules: PaymentApprovalRule[],
): Promise<PaymentRequestStatus> {
  const rule = resolveApprovalRule(rules, {
    departmentId: req.departmentId,
    branchId: req.branchId,
    amount: req.totalAmount,
  });
  const nextStatus = nextStatusAfterApprovalAction(req, 'SUBMIT', rule);
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'payment_requests', req.id), {
      status: nextStatus,
      rejectionReason: '',
      returnedReason: '',
      updatedAt: serverTimestamp(),
      updatedBy: actor.uid,
    });

    const appId = makeId('papp');
    batch.set(doc(db, 'payment_approvals', appId), {
      id: appId,
      companyId: actor.companyId,
      branchId: req.branchId,
      departmentId: req.departmentId,
      financialYearId: req.financialYearId,
      requestId: req.id,
      requestNumber: req.requestNumber,
      action: 'SUBMIT',
      level: 0,
      previousStatus: req.status,
      newStatus: nextStatus,
      actorUid: actor.uid,
      actorName: actor.displayName,
      actorRole: 'Requester',
      comment: 'Submitted for verification and approval',
      status: nextStatus,
      createdAt: serverTimestamp(),
      createdBy: actor.uid,
      updatedAt: serverTimestamp(),
      updatedBy: actor.uid,
    });

    const notifId = makeId('notif');
    batch.set(doc(db, 'erp_notifications', notifId), {
      id: notifId,
      companyId: actor.companyId,
      branchId: req.branchId,
      departmentId: req.departmentId,
      financialYearId: req.financialYearId,
      requestNumber: req.requestNumber,
      title: `Payment Request Submitted: ${req.requestNumber}`,
      message: `${actor.displayName} submitted ₹${req.totalAmount.toLocaleString('en-IN')} (${req.payeeName}) for approval.`,
      eventType: 'PR_SUBMITTED',
      targetRoles: ['ADMIN', 'MANAGEMENT'],
      entityType: 'PaymentRequest',
      entityId: req.id,
      readByUids: [],
      status: 'unread',
      createdAt: serverTimestamp(),
      createdBy: actor.uid,
      updatedAt: serverTimestamp(),
      updatedBy: actor.uid,
    });

    await batch.commit();
    return nextStatus;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `payment_requests/${req.id}`);
  }
}

// ---------------------------------------------------------------------------
// 5. Department Verification / Admin Approval / Reject / Return
//    Invariant: Approval NEVER marks a request as Paid!
// ---------------------------------------------------------------------------
export async function processPaymentApprovalAction(
  actor: AuditActor,
  user: UserProfile,
  req: PaymentRequest,
  action: 'DEPT_VERIFY' | 'ADMIN_APPROVE' | 'REJECT' | 'RETURN' | 'SEND_TO_ACCOUNTS',
  comment: string,
  rules: PaymentApprovalRule[],
  approvedAmountOverride?: number,
): Promise<PaymentRequestStatus> {
  const perm = canApprovePaymentRequest({ user, request: req, action, rules });
  if (!perm.allowed) throw new Error(perm.reason);

  if ((action === 'REJECT' || action === 'RETURN') && !comment.trim()) {
    throw new Error(`Please provide a reason before ${action === 'REJECT' ? 'rejecting' : 'returning'} this request.`);
  }

  const rule = resolveApprovalRule(rules, {
    departmentId: req.departmentId,
    branchId: req.branchId,
    amount: req.totalAmount,
  });
  const newStatus = nextStatusAfterApprovalAction(req, action, rule);

  const approvedAmount =
    action === 'ADMIN_APPROVE'
      ? round2(Math.min(req.totalAmount, Math.max(0.01, approvedAmountOverride ?? req.totalAmount)))
      : req.approvedAmount;

  const updates: Record<string, unknown> = {
    status: newStatus,
    updatedAt: serverTimestamp(),
    updatedBy: actor.uid,
  };

  if (action === 'DEPT_VERIFY') {
    updates.currentApprovalLevel = 1;
    updates.deptVerifiedBy = actor.uid;
    updates.deptVerifiedByName = actor.displayName;
    updates.deptVerifiedAt = new Date().toISOString();
  } else if (action === 'ADMIN_APPROVE') {
    updates.currentApprovalLevel = req.approvalLevelRequired || 2;
    updates.approvedAmount = approvedAmount;
    updates.remainingAmount = round2(Math.max(0, approvedAmount - (req.paidAmount || 0)));
    updates.adminApprovedBy = actor.uid;
    updates.adminApprovedByName = actor.displayName;
    updates.adminApprovedAt = new Date().toISOString();
  } else if (action === 'REJECT') {
    updates.rejectedBy = actor.uid;
    updates.rejectedByName = actor.displayName;
    updates.rejectionReason = comment.trim();
  } else if (action === 'RETURN') {
    updates.returnedReason = comment.trim();
  }

  const eventTypeMap: Record<typeof action, ErpNotification['eventType']> = {
    DEPT_VERIFY: 'PR_DEPT_VERIFIED',
    ADMIN_APPROVE: 'PR_APPROVED',
    SEND_TO_ACCOUNTS: 'PR_APPROVED',
    REJECT: 'PR_REJECTED',
    RETURN: 'PR_RETURNED',
  };

  const targetRoles =
    action === 'DEPT_VERIFY'
      ? ['ADMIN', 'MANAGEMENT']
      : action === 'ADMIN_APPROVE' || action === 'SEND_TO_ACCOUNTS'
        ? ['ACCOUNTS', 'ADMIN']
        : ['ADMIN'];

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'payment_requests', req.id), updates);

    const appId = makeId('papp');
    batch.set(doc(db, 'payment_approvals', appId), {
      id: appId,
      companyId: actor.companyId,
      branchId: req.branchId,
      departmentId: req.departmentId,
      financialYearId: req.financialYearId,
      requestId: req.id,
      requestNumber: req.requestNumber,
      action,
      level: action === 'DEPT_VERIFY' ? 1 : action === 'ADMIN_APPROVE' ? 2 : req.currentApprovalLevel,
      previousStatus: req.status,
      newStatus,
      actorUid: actor.uid,
      actorName: actor.displayName,
      actorRole: user.isAdmin ? 'Master Admin' : user.designation || 'Approver',
      comment: comment.trim() || action.replace(/_/g, ' '),
      ...(action === 'ADMIN_APPROVE' ? { approvedAmount } : {}),
      status: newStatus,
      createdAt: serverTimestamp(),
      createdBy: actor.uid,
      updatedAt: serverTimestamp(),
      updatedBy: actor.uid,
    });

    const notifId = makeId('notif');
    batch.set(doc(db, 'erp_notifications', notifId), {
      id: notifId,
      companyId: actor.companyId,
      branchId: req.branchId,
      departmentId: req.departmentId,
      financialYearId: req.financialYearId,
      requestNumber: req.requestNumber,
      title: `PR ${req.requestNumber}: ${newStatus}`,
      message: `${actor.displayName} ${action === 'ADMIN_APPROVE' ? `approved ₹${approvedAmount.toLocaleString('en-IN')} and sent to Accounts` : action === 'DEPT_VERIFY' ? 'verified department request' : action === 'REJECT' ? `rejected: ${comment.trim()}` : action === 'RETURN' ? `returned for correction: ${comment.trim()}` : 'forwarded to Accounts'}.`,
      eventType: eventTypeMap[action],
      targetRoles,
      targetUserUid: req.requesterUid,
      entityType: 'PaymentRequest',
      entityId: req.id,
      readByUids: [],
      status: 'unread',
      createdAt: serverTimestamp(),
      createdBy: actor.uid,
      updatedAt: serverTimestamp(),
      updatedBy: actor.uid,
    });

    const logId = makeId('log');
    batch.set(doc(db, 'audit_logs', logId), {
      id: logId,
      companyId: actor.companyId,
      branchId: req.branchId,
      userId: actor.uid,
      userEmail: actor.email,
      userName: actor.displayName,
      module: 'payment_requests',
      action: `PR_${action}`,
      entityType: 'PaymentRequest',
      entityId: req.id,
      entityLabel: `${req.requestNumber} · ${req.payeeName}`,
      summary: `${action} on ${req.requestNumber} → ${newStatus}${comment.trim() ? ` (${comment.trim()})` : ''}`,
      status: 'success',
      createdAt: serverTimestamp(),
    });

    await batch.commit();
    return newStatus;
  } catch (err) {
    if (err instanceof Error && !isFirestoreError(err)) throw err;
    handleFirestoreError(err, OperationType.UPDATE, `payment_requests/${req.id}`);
  }
}

// ---------------------------------------------------------------------------
// 6. Accounts Payment Execution (Atomic Partial / Full Payment + Ledger + GL)
// ---------------------------------------------------------------------------
export interface ExecutePaymentInput {
  requestId: string;
  voucherNumber: string;
  paymentDate: string;
  amount: number;
  paymentMode: PaymentExecutionMode;
  account: AccountHead; // Bank or Cash COA account
  utrOrReference: string;
  chequeNumber?: string;
  proofRef?: PaymentAttachmentMeta;
  remarks: string;
}

export async function executeAccountsPayment(
  actor: AuditActor,
  user: UserProfile,
  reqSnapshot: PaymentRequest,
  input: ExecutePaymentInput,
): Promise<{ transactionId: string; voucherId: string; voucherNumber: string; newStatus: PaymentRequestStatus }> {
  const perm = canExecuteAccountsPayment(user, reqSnapshot);
  if (!perm.allowed) throw new Error(perm.reason);

  const amount = round2(Number(input.amount) || 0);
  if (amount <= 0) throw new Error('Payment amount must be greater than zero.');
  const voucherNumber = input.voucherNumber.trim() || `PV-${Date.now().toString().slice(-6)}`;
  const refKey = input.utrOrReference.trim() || voucherNumber;
  const idempotencyKey = buildPaymentIdempotencyKey(reqSnapshot.id, refKey);
  const voucherId = slugifyId('pvch', voucherNumber);
  const jId = slugifyId('jprp', voucherNumber);

  const accounts = await listAccountsAndInit(actor);
  const findAcc = (code: string, fallbackName: string) =>
    accounts.find((a) => a.code === code) ?? {
      id: `coa-${actor.companyId}-${code}`,
      code,
      name: fallbackName,
    };

  try {
    let finalStatus: PaymentRequestStatus = 'Partially Paid';

    await runTransaction(db, async (tx) => {
      // Phase 1: Reads
      const txRef = doc(db, 'payment_transactions', idempotencyKey);
      const existingTx = await tx.get(txRef);
      if (existingTx.exists()) {
        throw new Error(
          `Duplicate payment blocked: reference "${refKey}" has already been posted for request ${reqSnapshot.requestNumber}.`,
        );
      }

      const prRef = doc(db, 'payment_requests', reqSnapshot.id);
      const prSnap = await tx.get(prRef);
      if (!prSnap.exists()) throw new Error('Payment request not found.');
      const livePr = prSnap.data() as PaymentRequest;

      const postCheck = computePostPaymentState(
        livePr.approvedAmount || livePr.totalAmount,
        livePr.paidAmount || 0,
        amount,
      );
      if (!postCheck.valid) throw new Error(postCheck.error);
      finalStatus = postCheck.newStatus;

      // Check linked party for Vendor/Dealer/Customer Ledger sync
      const isVendorPayee =
        (livePr.payeeType === 'Vendor' || livePr.payeeType === 'Supplier') &&
        Boolean(livePr.payeeId);
      const isDealerPayee = livePr.payeeType === 'Dealer' && Boolean(livePr.payeeId);
      const isCustomerPayee = livePr.payeeType === 'Customer' && Boolean(livePr.payeeId);

      const supRef = isVendorPayee ? doc(db, 'suppliers', livePr.payeeId!) : null;
      const supSnap = supRef ? await tx.get(supRef) : null;

      const dealerRef = isDealerPayee ? doc(db, 'dealers', livePr.payeeId!) : null;
      const dealerSnap = dealerRef ? await tx.get(dealerRef) : null;

      const custRef = isCustomerPayee ? doc(db, 'customers', livePr.payeeId!) : null;
      const custSnap = custRef ? await tx.get(custRef) : null;

      // Check linked purchase invoices (read up to 5 invoices inside txn)
      const piSnapshots: { ref: ReturnType<typeof doc>; data: PurchaseInvoice; applyAmt: number }[] = [];
      let remainingToAllocate = amount;
      if (isVendorPayee && livePr.invoiceRefs?.length) {
        for (const iref of livePr.invoiceRefs.slice(0, 5)) {
          if (!iref.purchaseInvoiceId || remainingToAllocate <= 0.01) continue;
          const pRef = doc(db, 'purchase_invoices', iref.purchaseInvoiceId);
          const pSnap = await tx.get(pRef);
          if (pSnap.exists()) {
            const pData = pSnap.data() as PurchaseInvoice;
            const applyAmt = round2(Math.min(remainingToAllocate, pData.balanceDue || 0));
            if (applyAmt > 0) {
              piSnapshots.push({ ref: pRef, data: pData, applyAmt });
              remainingToAllocate = round2(remainingToAllocate - applyAmt);
            }
          }
        }
      }

      // Optional ledger doc idempotency
      let ledgerTransactionId = '';
      let ledgerRef: ReturnType<typeof doc> | null = null;
      const partyLedgerType = isVendorPayee
        ? 'Vendor'
        : isDealerPayee
          ? 'Dealer'
          : isCustomerPayee
            ? 'Customer'
            : null;

      if (partyLedgerType && livePr.payeeId) {
        const ledgerTxType =
          livePr.purchasePaymentType === 'Supplier Advance Payment'
            ? 'ADVANCE_PAYMENT'
            : finalStatus === 'Partially Paid'
              ? 'PARTIAL_PAYMENT'
              : 'PAYMENT_VOUCHER';
        ledgerTransactionId = buildLedgerIdempotencyKey(
          partyLedgerType,
          livePr.payeeId,
          ledgerTxType,
          voucherNumber,
        );
        ledgerRef = doc(db, 'ledger_transactions', ledgerTransactionId);
        const ldgSnap = await tx.get(ledgerRef);
        if (ldgSnap.exists()) {
          throw new Error(`Duplicate ledger posting blocked for voucher "${voucherNumber}".`);
        }
      }

      // Phase 2: Atomic writes
      const gstRatio =
        livePr.totalAmount > 0 ? (livePr.gstAmount || 0) / livePr.totalAmount : 0;
      const gstPortion = round2(amount * gstRatio);

      // Determine debit COA head (never double-posts expense across split payments: each installment posts only `amount`)
      let debitHead = findAcc('5200', 'Operating Expenses');
      if (isVendorPayee) {
        debitHead = findAcc('2001', 'Accounts Payable');
      } else if (livePr.payeeType === 'Employee') {
        debitHead = findAcc('1300', 'Employee Advances & Reimbursements');
      } else if (livePr.payeeType === 'Dealer' || livePr.payeeType === 'Customer') {
        debitHead = findAcc('1100', 'Accounts Receivable');
      }

      const creditHead = {
        id: input.account.id,
        code: input.account.code,
        name: input.account.name,
      };

      const journalLines: JournalEntryLine[] = [
        {
          accountId: debitHead.id,
          accountCode: debitHead.code,
          accountName: debitHead.name,
          debit: amount,
          credit: 0,
          narration: `${livePr.departmentName} — ${livePr.category} (${livePr.payeeName})`,
        },
        {
          accountId: creditHead.id,
          accountCode: creditHead.code,
          accountName: creditHead.name,
          debit: 0,
          credit: amount,
          narration: `${input.paymentMode} Ref: ${refKey}`,
        },
      ];

      tx.set(doc(db, 'journal_entries', jId), {
        id: jId,
        companyId: actor.companyId,
        voucherNumber,
        voucherType: 'Payment',
        entryDate: input.paymentDate,
        referenceType: 'PaymentRequest',
        referenceId: livePr.id,
        referenceNumber: livePr.requestNumber,
        narration: `Payment Voucher ${voucherNumber} for ${livePr.requestNumber} — ${livePr.payeeName} (${input.paymentMode}${input.utrOrReference ? ` / ${input.utrOrReference}` : ''})`,
        lines: journalLines,
        totalDebit: amount,
        totalCredit: amount,
        createdAt: serverTimestamp(),
        createdBy: actor.uid,
      });

      tx.set(txRef, {
        id: idempotencyKey,
        companyId: actor.companyId,
        branchId: livePr.branchId,
        departmentId: livePr.departmentId,
        financialYearId: livePr.financialYearId,
        requestId: livePr.id,
        requestNumber: livePr.requestNumber,
        voucherId,
        voucherNumber,
        paymentDate: input.paymentDate,
        payeeType: livePr.payeeType,
        payeeId: livePr.payeeId || '',
        payeeName: livePr.payeeName,
        amount,
        gstPortion,
        paymentMode: input.paymentMode,
        accountId: creditHead.id,
        accountCode: creditHead.code,
        accountName: creditHead.name,
        utrOrReference: input.utrOrReference.trim(),
        chequeNumber: input.chequeNumber?.trim() || '',
        ...(input.proofRef ? { proofRef: input.proofRef } : {}),
        remarks: input.remarks.trim(),
        journalEntryId: jId,
        ledgerTransactionId,
        idempotencyKey,
        status: 'Posted',
        createdAt: serverTimestamp(),
        createdBy: actor.uid,
        updatedAt: serverTimestamp(),
        updatedBy: actor.uid,
      });

      tx.set(doc(db, 'payment_vouchers', voucherId), {
        id: voucherId,
        companyId: actor.companyId,
        branchId: livePr.branchId,
        departmentId: livePr.departmentId,
        financialYearId: livePr.financialYearId,
        voucherNumber,
        voucherDate: input.paymentDate,
        requestId: livePr.id,
        requestNumber: livePr.requestNumber,
        transactionId: idempotencyKey,
        payeeType: livePr.payeeType,
        payeeName: livePr.payeeName,
        departmentName: livePr.departmentName,
        category: livePr.category,
        subcategory: livePr.subcategory,
        amount,
        paymentMode: input.paymentMode,
        bankOrCashAccount: `${creditHead.code} · ${creditHead.name}`,
        utrOrReference: input.utrOrReference.trim(),
        chequeNumber: input.chequeNumber?.trim() || '',
        narration: input.remarks.trim() || `${livePr.category} — ${livePr.description}`,
        preparedBy: actor.displayName,
        approvedBy: livePr.adminApprovedByName || livePr.deptVerifiedByName || 'Master Admin',
        status: 'Posted',
        createdAt: serverTimestamp(),
        createdBy: actor.uid,
        updatedAt: serverTimestamp(),
        updatedBy: actor.uid,
      });

      tx.update(prRef, {
        paidAmount: postCheck.newPaidAmount,
        remainingAmount: postCheck.newRemainingAmount,
        status: finalStatus,
        lastPaymentDate: input.paymentDate,
        lastVoucherNumber: voucherNumber,
        updatedAt: serverTimestamp(),
        updatedBy: actor.uid,
      });

      // Update linked party ledger + party balance atomically
      if (ledgerRef && partyLedgerType && livePr.payeeId) {
        const ledgerTxType =
          livePr.purchasePaymentType === 'Supplier Advance Payment'
            ? 'ADVANCE_PAYMENT'
            : finalStatus === 'Partially Paid'
              ? 'PARTIAL_PAYMENT'
              : 'PAYMENT_VOUCHER';
        const ldgMode: 'Cash' | 'Bank' | 'UPI' | 'Cheque' | 'NEFT/RTGS' =
          input.paymentMode === 'Cash'
            ? 'Cash'
            : input.paymentMode === 'UPI'
              ? 'UPI'
              : input.paymentMode === 'Cheque'
                ? 'Cheque'
                : input.paymentMode === 'NEFT' || input.paymentMode === 'RTGS' || input.paymentMode === 'IMPS'
                  ? 'NEFT/RTGS'
                  : 'Bank';

        tx.set(ledgerRef, {
          id: ledgerTransactionId,
          companyId: actor.companyId,
          branchId: livePr.branchId,
          partyType: partyLedgerType,
          partyId: livePr.payeeId,
          partyCode: livePr.payeeCode || '',
          partyName: livePr.payeeName,
          txType: ledgerTxType,
          txDate: input.paymentDate,
          dueDate: '',
          referenceType: 'PaymentRequest',
          referenceId: livePr.id,
          referenceNumber: livePr.requestNumber,
          voucherId: jId,
          voucherNumber,
          paymentMode: ldgMode,
          debit: isVendorPayee ? amount : amount,
          credit: 0,
          notes: `${livePr.departmentName} · ${input.paymentMode}${input.utrOrReference ? ` (${input.utrOrReference})` : ''}`,
          idempotencyKey: ledgerTransactionId,
          createdBy: actor.uid,
          createdAt: serverTimestamp(),
        });

        if (supRef && supSnap && supSnap.exists()) {
          const s = supSnap.data() as Supplier;
          tx.update(supRef, {
            payableAmount: round2((s.payableAmount || 0) - amount),
            updatedAt: serverTimestamp(),
            updatedBy: actor.uid,
          });
        } else if (dealerRef && dealerSnap && dealerSnap.exists()) {
          const d = dealerSnap.data() as Dealer;
          tx.update(dealerRef, {
            outstandingAmount: round2((d.outstandingAmount || 0) + amount),
            updatedAt: serverTimestamp(),
            updatedBy: actor.uid,
          });
        } else if (custRef && custSnap && custSnap.exists()) {
          const c = custSnap.data() as Customer;
          tx.update(custRef, {
            currentBalance: round2((c.currentBalance || 0) + amount),
            updatedAt: serverTimestamp(),
            updatedBy: actor.uid,
          });
        }
      }

      // Settle linked purchase invoices
      for (const item of piSnapshots) {
        const nextPaid = round2((item.data.amountPaid || 0) + item.applyAmt);
        const nextDue = round2(Math.max(0, item.data.grandTotal - nextPaid));
        tx.update(item.ref, {
          amountPaid: nextPaid,
          balanceDue: nextDue,
          paymentStatus: nextDue <= 0.01 ? 'Paid' : 'Partially Paid',
          updatedAt: serverTimestamp(),
          updatedBy: actor.uid,
        });
      }

      // Real-time completion notification
      const notifId = makeId('notif');
      tx.set(doc(db, 'erp_notifications', notifId), {
        id: notifId,
        companyId: actor.companyId,
        branchId: livePr.branchId,
        departmentId: livePr.departmentId,
        financialYearId: livePr.financialYearId,
        requestNumber: livePr.requestNumber,
        title:
          finalStatus === 'Paid'
            ? `Payment Completed: ${livePr.requestNumber}`
            : `Partial Payment Posted: ${livePr.requestNumber}`,
        message: `${actor.displayName} posted ₹${amount.toLocaleString('en-IN')} via ${input.paymentMode} (${voucherNumber}). Remaining: ₹${postCheck.newRemainingAmount.toLocaleString('en-IN')}.`,
        eventType: finalStatus === 'Paid' ? 'PR_PAID' : 'PR_PARTIALLY_PAID',
        targetRoles: ['ADMIN', 'MANAGEMENT', 'ACCOUNTS'],
        targetUserUid: livePr.requesterUid,
        entityType: 'PaymentRequest',
        entityId: livePr.id,
        readByUids: [],
        status: 'unread',
        createdAt: serverTimestamp(),
        createdBy: actor.uid,
        updatedAt: serverTimestamp(),
        updatedBy: actor.uid,
      });

      const logId = makeId('log');
      tx.set(doc(db, 'audit_logs', logId), {
        id: logId,
        companyId: actor.companyId,
        branchId: livePr.branchId,
        userId: actor.uid,
        userEmail: actor.email,
        userName: actor.displayName,
        module: 'payment_requests',
        action: 'EXECUTE_PAYMENT',
        entityType: 'PaymentTransaction',
        entityId: idempotencyKey,
        entityLabel: `${voucherNumber} · ${livePr.payeeName}`,
        summary: `Executed ₹${amount.toFixed(2)} via ${input.paymentMode} for ${livePr.requestNumber} → ${finalStatus}`,
        status: 'success',
        createdAt: serverTimestamp(),
      });
    });

    return {
      transactionId: idempotencyKey,
      voucherId,
      voucherNumber,
      newStatus: finalStatus,
    };
  } catch (err) {
    if (err instanceof Error && !isFirestoreError(err)) throw err;
    handleFirestoreError(err, OperationType.WRITE, `payment_requests/${reqSnapshot.id}`);
  }
}

// ---------------------------------------------------------------------------
// 7. Real-Time Notifications Subscription (onSnapshot)
// ---------------------------------------------------------------------------
export function subscribeErpNotifications(
  companyId: string,
  user: UserProfile,
  onUpdate: (items: ErpNotification[]) => void,
): Unsubscribe {
  const q = query(
    collection(db, 'erp_notifications'),
    where('companyId', '==', companyId),
    limit(40),
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as ErpNotification)
        .filter((n) => {
          if (user.isAdmin) return true;
          if (n.targetUserUid && n.targetUserUid === user.uid) return true;
          return n.targetRoles.some((r) =>
            user.designation.toUpperCase().includes(r) ||
            user.roleIds.some((rid) => rid.toUpperCase().includes(r)),
          );
        })
        .sort((a, b) => {
          const ta = (a.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
          const tb = (b.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
          return tb - ta;
        });
      onUpdate(items.slice(0, 20));
    },
    (err) => {
      console.warn('Notification listener error:', err);
    },
  );
}

export async function markNotificationRead(
  actor: AuditActor,
  notificationId: string,
): Promise<void> {
  try {
    await updateDoc(doc(db, 'erp_notifications', notificationId), {
      readByUids: arrayUnion(actor.uid),
      status: 'read',
      updatedAt: serverTimestamp(),
      updatedBy: actor.uid,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `erp_notifications/${notificationId}`);
  }
}
