import type {
  ErpDepartment,
  PaymentApprovalRule,
  PaymentInvoiceRef,
  PaymentRequest,
  PaymentRequestItem,
  PaymentRequestStatus,
  PurchasePaymentType,
  UserProfile,
} from '../types/erp.ts';
import { round2 } from './gstEngine.ts';
import { hasModuleOrFallback } from './permissions.ts';

export function slugifyDepartment(dept: string): string {
  return dept
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

export function resolveFinancialYearId(dateStr?: string): string {
  const d = dateStr ? new Date(dateStr) : new Date();
  const safe = Number.isNaN(d.getTime()) ? new Date() : d;
  const year = safe.getFullYear();
  const month = safe.getMonth() + 1;
  const start = month >= 4 ? year : year - 1;
  return `FY${start}-${String(start + 1).slice(-2)}`;
}

export interface DefaultExpenseCategorySeed {
  code: string;
  name: string;
  subcategories: string[];
  defaultExpenseAccountCode: string;
}

export const DEFAULT_EXPENSE_CATEGORIES: DefaultExpenseCategorySeed[] = [
  {
    code: 'EXP-OFFICE-ADMIN',
    name: 'Office & Admin Expenses',
    subcategories: [
      'Office Rent',
      'Electricity Bill',
      'Water Bill',
      'Internet & Phone',
      'Stationery',
      'Printing',
      'Cleaning',
      'Tea / Refreshment',
      'Repair & Maintenance',
      'Misc Admin',
    ],
    defaultExpenseAccountCode: '5101',
  },
  {
    code: 'EXP-TRANSPORT',
    name: 'Transport & Logistics Expenses',
    subcategories: [
      'Fuel / Diesel',
      'Vehicle Rent',
      'Freight Charges',
      'Loading / Unloading',
      'Courier',
      'Toll / Parking',
      'Driver Allowance',
    ],
    defaultExpenseAccountCode: '5102',
  },
  {
    code: 'EXP-SERVICE',
    name: 'Service Department Expenses',
    subcategories: [
      'Spare Parts Purchase',
      'External Repair',
      'Warranty Claim Cost',
      'Technician Travel',
      'Tool Purchase',
    ],
    defaultExpenseAccountCode: '5103',
  },
  {
    code: 'EXP-STORE',
    name: 'Store Department Expenses',
    subcategories: [
      'Packaging Material',
      'Rack / Storage Maintenance',
      'Local Hardware Purchase',
      'Handling Charges',
    ],
    defaultExpenseAccountCode: '5104',
  },
  {
    code: 'EXP-SALES-MKT',
    name: 'Sales & Marketing Expenses',
    subcategories: [
      'Dealer Promotion',
      'Advertisement',
      'Banner / Branding',
      'Travel Allowance',
      'Customer Visit',
      'Exhibition',
    ],
    defaultExpenseAccountCode: '5105',
  },
  {
    code: 'EXP-HR',
    name: 'HR Expenses',
    subcategories: [
      'Salary Advance',
      'Employee Reimbursement',
      'Staff Welfare',
      'Training',
      'Recruitment',
    ],
    defaultExpenseAccountCode: '5106',
  },
  {
    code: 'EXP-FACTORY',
    name: 'Factory / Production Expenses',
    subcategories: [
      'Machine Repair',
      'Assembly Consumables',
      'Welding Gas / Materials',
      'Safety Equipment',
      'Power / Generator Fuel',
      'Contractor Payment',
    ],
    defaultExpenseAccountCode: '5107',
  },
];

export function computePaymentRemaining(
  approvedAmount: number,
  paidAmount: number,
): number {
  return round2(Math.max(0, round2(approvedAmount) - round2(paidAmount)));
}

export function sumExpenseItems(items: PaymentRequestItem[]): {
  taxable: number;
  gst: number;
  total: number;
} {
  let taxable = 0;
  let gst = 0;
  let total = 0;
  for (const it of items) {
    taxable += Number(it.taxableAmount) || 0;
    gst += Number(it.gstAmount) || 0;
    total += Number(it.totalAmount) || 0;
  }
  return {
    taxable: round2(taxable),
    gst: round2(gst),
    total: round2(total),
  };
}

export function sumInvoiceRefs(refs: PaymentInvoiceRef[]): {
  requested: number;
  gst: number;
} {
  let requested = 0;
  let gst = 0;
  for (const r of refs) {
    requested += Number(r.requestedAmount) || 0;
    gst += Number(r.gstAmount) || 0;
  }
  return { requested: round2(requested), gst: round2(gst) };
}

export function normalizeRefKey(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function buildPaymentIdempotencyKey(
  requestId: string,
  utrOrVoucherRef: string,
): string {
  const r = normalizeRefKey(requestId).slice(0, 48);
  const u = normalizeRefKey(utrOrVoucherRef).slice(0, 48);
  return `prpay-${r}-${u}`.toLowerCase();
}

export interface PurchaseEligibilityResult {
  valid: boolean;
  error?: string;
}

const ACTIVE_NON_TERMINAL_PR_STATUSES: PaymentRequestStatus[] = [
  'Draft',
  'Submitted',
  'Department Verification',
  'Pending Admin Approval',
  'Approved',
  'Sent to Accounts',
  'Payment Processing',
  'Partially Paid',
];

export function validatePurchasePaymentEligibility(params: {
  supplierId: string;
  purchasePaymentType: PurchasePaymentType;
  poNumber?: string;
  advanceAuthorized?: boolean;
  invoiceRefs: PaymentInvoiceRef[];
  requestedAmount: number;
  existingRequests: PaymentRequest[];
  currentRequestId?: string;
}): PurchaseEligibilityResult {
  const {
    supplierId,
    purchasePaymentType,
    poNumber,
    advanceAuthorized,
    invoiceRefs,
    requestedAmount,
    existingRequests,
    currentRequestId,
  } = params;

  if (!supplierId) {
    return { valid: false, error: 'Please select a Supplier / Vendor for purchase payment requests.' };
  }
  if (requestedAmount <= 0) {
    return { valid: false, error: 'Requested payment amount must be greater than zero.' };
  }

  // Advance payment must be linked to a PO or explicitly flagged as authorized advance
  if (purchasePaymentType === 'Supplier Advance Payment') {
    if (!poNumber?.trim() && !advanceAuthorized) {
      return {
        valid: false,
        error: 'Supplier Advance Payment must be linked to an approved Purchase Order or marked as an authorized advance.',
      };
    }
    return { valid: true };
  }

  if (invoiceRefs.length > 0) {
    const seen = new Set<string>();
    for (const ref of invoiceRefs) {
      const invKey = normalizeRefKey(ref.supplierInvoiceNumber || '');
      if (!invKey) {
        return { valid: false, error: 'Every referenced purchase bill must have an invoice number.' };
      }
      if (seen.has(invKey)) {
        return {
          valid: false,
          error: `Duplicate invoice "${ref.supplierInvoiceNumber}" selected more than once in this request.`,
        };
      }
      seen.add(invKey);

      const eligible = round2(Math.max(0, ref.invoiceAmount - ref.previousPaidAmount));
      if (ref.requestedAmount <= 0) {
        return {
          valid: false,
          error: `Requested amount for invoice "${ref.supplierInvoiceNumber}" must be greater than zero.`,
        };
      }
      if (ref.requestedAmount > eligible + 0.01) {
        return {
          valid: false,
          error: `Requested amount (₹${ref.requestedAmount.toFixed(2)}) exceeds eligible outstanding (₹${eligible.toFixed(2)}) on invoice "${ref.supplierInvoiceNumber}".`,
        };
      }

      // Check existing active / paid requests for the same supplier & invoice
      for (const ex of existingRequests) {
        if (currentRequestId && ex.id === currentRequestId) continue;
        if (ex.requestKind !== 'PURCHASE' || ex.payeeId !== supplierId) continue;
        if (ex.status === 'Rejected') continue;

        const matchRef = ex.invoiceRefs?.find(
          (r) => normalizeRefKey(r.supplierInvoiceNumber) === invKey,
        );
        if (!matchRef) continue;

        if (ex.status === 'Paid' || ex.status === 'Completed') {
          if (eligible <= 0.01) {
            return {
              valid: false,
              error: `Invoice "${ref.supplierInvoiceNumber}" is already fully paid under request ${ex.requestNumber}.`,
            };
          }
        } else if (ACTIVE_NON_TERMINAL_PR_STATUSES.includes(ex.status)) {
          // Check cumulative requested against eligible outstanding
          const alreadyClaimed = round2(matchRef.requestedAmount);
          if (alreadyClaimed + ref.requestedAmount > eligible + 0.01) {
            return {
              valid: false,
              error: `Duplicate/excess invoice claim blocked: invoice "${ref.supplierInvoiceNumber}" already has ₹${alreadyClaimed.toFixed(2)} requested in active request ${ex.requestNumber} (remaining eligible: ₹${Math.max(0, eligible - alreadyClaimed).toFixed(2)}).`,
            };
          }
        }
      }
    }
  }

  return { valid: true };
}

export function resolveApprovalRule(
  rules: PaymentApprovalRule[],
  params: {
    departmentId: string;
    branchId: string;
    amount: number;
  },
): PaymentApprovalRule | null {
  const active = rules.filter((r) => r.status === 'active');
  // Prefer most specific match (dept + branch > dept > branch > global)
  const scored = active
    .filter((r) => {
      const deptOk = !r.departmentId || r.departmentId === params.departmentId;
      const branchOk = !r.branchId || r.branchId === params.branchId;
      const minOk = params.amount >= (r.minAmount || 0);
      const maxOk = !r.maxAmount || r.maxAmount === 0 || params.amount <= r.maxAmount;
      return deptOk && branchOk && minOk && maxOk;
    })
    .map((r) => ({
      rule: r,
      score: (r.departmentId ? 4 : 0) + (r.branchId ? 2 : 0) + (r.minAmount > 0 ? 1 : 0),
    }))
    .sort((a, b) => b.score - a.score);

  return scored[0]?.rule ?? null;
}

export interface ApprovalCheckResult {
  allowed: boolean;
  reason?: string;
}

export function canApprovePaymentRequest(params: {
  user: UserProfile | null | undefined;
  request: PaymentRequest;
  action: 'DEPT_VERIFY' | 'ADMIN_APPROVE' | 'REJECT' | 'RETURN' | 'SEND_TO_ACCOUNTS';
  rules?: PaymentApprovalRule[];
}): ApprovalCheckResult {
  const { user, request, action, rules = [] } = params;
  if (!user || user.status !== 'active') {
    return { allowed: false, reason: 'Inactive or unauthenticated user cannot approve requests.' };
  }

  const rule = resolveApprovalRule(rules, {
    departmentId: request.departmentId,
    branchId: request.branchId,
    amount: request.totalAmount,
  });

  // Self-approval restriction: requester cannot approve own request unless Master Admin overrides when rule does not strictly block
  const isSelf = request.createdBy === user.uid || request.requesterUid === user.uid;
  if (isSelf && (action === 'DEPT_VERIFY' || action === 'ADMIN_APPROVE')) {
    if (!user.isAdmin || (rule && rule.blockSelfApproval)) {
      return {
        allowed: false,
        reason: 'Self-approval is blocked: a different authorized approver must review your payment request.',
      };
    }
  }

  if (user.isAdmin) {
    return { allowed: true };
  }

  if (action === 'SEND_TO_ACCOUNTS') {
    const canSend =
      hasModuleOrFallback(user, 'payment_requests', 'expenses', 'approve') ||
      hasModuleOrFallback(user, 'payment_requests', 'accounts', 'post');
    return canSend
      ? { allowed: true }
      : { allowed: false, reason: 'You lack approval or Accounts permission to forward this request.' };
  }

  if (action === 'REJECT' || action === 'RETURN') {
    const canReject =
      hasModuleOrFallback(user, 'payment_requests', 'expenses', 'reject') ||
      hasModuleOrFallback(user, 'payment_requests', 'expenses', 'approve');
    return canReject
      ? { allowed: true }
      : { allowed: false, reason: 'You do not have reject/return permission for payment requests.' };
  }

  if (action === 'DEPT_VERIFY') {
    const roleMatch =
      !rule ||
      rule.deptApproverRoleIds.length === 0 ||
      rule.deptApproverRoleIds.some((rid) => user.roleIds.includes(rid));
    const hasPerm = hasModuleOrFallback(user, 'payment_requests', 'expenses', 'approve');
    if (hasPerm && roleMatch) return { allowed: true };
    return {
      allowed: false,
      reason: 'Department verification requires Department Head / Approver role access.',
    };
  }

  // ADMIN_APPROVE
  const hasPerm = hasModuleOrFallback(user, 'payment_requests', 'expenses', 'approve');
  const roleMatch =
    !rule ||
    rule.adminApproverRoleIds.length === 0 ||
    rule.adminApproverRoleIds.some((rid) => user.roleIds.includes(rid));
  if (hasPerm && roleMatch) {
    return { allowed: true };
  }
  return {
    allowed: false,
    reason: 'Admin approval is restricted to authorized Management / Admin approvers for this amount.',
  };
}

/**
 * Pure workflow transition helper.
 * Critical invariant: Approval NEVER transitions a request directly to 'Paid' or 'Completed'.
 */
export function nextStatusAfterApprovalAction(
  request: PaymentRequest,
  action: 'SUBMIT' | 'DEPT_VERIFY' | 'ADMIN_APPROVE' | 'REJECT' | 'RETURN' | 'SEND_TO_ACCOUNTS',
  rule?: PaymentApprovalRule | null,
): PaymentRequestStatus {
  switch (action) {
    case 'SUBMIT':
      if (rule && rule.allowEmergencyBypassDept && request.priority === 'Critical') {
        return 'Pending Admin Approval';
      }
      if (rule && rule.levelsRequired === 1) {
        return 'Pending Admin Approval';
      }
      return 'Department Verification';
    case 'DEPT_VERIFY':
      return 'Pending Admin Approval';
    case 'ADMIN_APPROVE':
      // Approval automatically forwards to Accounts queue without marking as Paid
      return 'Sent to Accounts';
    case 'SEND_TO_ACCOUNTS':
      return 'Sent to Accounts';
    case 'REJECT':
      return 'Rejected';
    case 'RETURN':
      return 'Returned for Correction';
  }
}

export function canExecuteAccountsPayment(
  user: UserProfile | null | undefined,
  request: PaymentRequest,
): { allowed: boolean; reason?: string } {
  if (!user || user.status !== 'active') {
    return { allowed: false, reason: 'User is not active.' };
  }
  const hasPost =
    user.isAdmin ||
    hasModuleOrFallback(user, 'payment_requests', 'accounts', 'post') ||
    hasModuleOrFallback(user, 'accounts', 'accounts', 'post');
  if (!hasPost) {
    return { allowed: false, reason: 'Only authorized Accounts users or Master Admin can execute payments.' };
  }
  const payableStatuses: PaymentRequestStatus[] = [
    'Approved',
    'Sent to Accounts',
    'Payment Processing',
    'Partially Paid',
  ];
  if (!payableStatuses.includes(request.status)) {
    return {
      allowed: false,
      reason: `Payment blocked: request status is "${request.status}". Only Approved / Sent to Accounts / Partially Paid requests can be paid.`,
    };
  }
  return { allowed: true };
}

export function computePostPaymentState(
  approvedAmount: number,
  alreadyPaidAmount: number,
  installmentAmount: number,
): {
  valid: boolean;
  error?: string;
  newPaidAmount: number;
  newRemainingAmount: number;
  newStatus: PaymentRequestStatus;
} {
  const inst = round2(installmentAmount);
  if (inst <= 0) {
    return {
      valid: false,
      error: 'Payment amount must be greater than zero.',
      newPaidAmount: alreadyPaidAmount,
      newRemainingAmount: computePaymentRemaining(approvedAmount, alreadyPaidAmount),
      newStatus: alreadyPaidAmount > 0 ? 'Partially Paid' : 'Sent to Accounts',
    };
  }
  const remaining = computePaymentRemaining(approvedAmount, alreadyPaidAmount);
  if (inst > remaining + 0.01) {
    return {
      valid: false,
      error: `Overpayment blocked: amount (₹${inst.toFixed(2)}) exceeds remaining approved balance (₹${remaining.toFixed(2)}). Create a new authorized request for any additional amount.`,
      newPaidAmount: alreadyPaidAmount,
      newRemainingAmount: remaining,
      newStatus: alreadyPaidAmount > 0 ? 'Partially Paid' : 'Sent to Accounts',
    };
  }
  const newPaidAmount = round2(alreadyPaidAmount + inst);
  const newRemainingAmount = computePaymentRemaining(approvedAmount, newPaidAmount);
  const newStatus: PaymentRequestStatus =
    newRemainingAmount <= 0.01 ? 'Paid' : 'Partially Paid';
  return {
    valid: true,
    newPaidAmount,
    newRemainingAmount,
    newStatus,
  };
}

export function isPaymentDueToday(req: PaymentRequest, todayIso?: string): boolean {
  const today = todayIso || new Date().toISOString().slice(0, 10);
  if (req.remainingAmount <= 0.01) return false;
  if (!['Approved', 'Sent to Accounts', 'Payment Processing', 'Partially Paid'].includes(req.status)) {
    return false;
  }
  return req.requiredPaymentDate === today;
}

export function isPaymentOverdue(req: PaymentRequest, todayIso?: string): boolean {
  const today = todayIso || new Date().toISOString().slice(0, 10);
  if (req.remainingAmount <= 0.01) return false;
  if (!['Approved', 'Sent to Accounts', 'Payment Processing', 'Partially Paid'].includes(req.status)) {
    return false;
  }
  return Boolean(req.requiredPaymentDate && req.requiredPaymentDate < today);
}

export function inferUserDepartment(user: UserProfile | null | undefined): ErpDepartment {
  const d = (user?.designation || '').toLowerCase();
  if (d.includes('purchase') || d.includes('procure')) return 'Purchase Department';
  if (d.includes('sales') || d.includes('dealer')) return 'Sales Department';
  if (d.includes('store') || d.includes('warehouse') || d.includes('inventory')) return 'Store Department';
  if (d.includes('service') || d.includes('tech') || d.includes('warranty')) return 'Service Department';
  if (d.includes('account') || d.includes('finance') || d.includes('cash')) return 'Accounts Department';
  if (d.includes('hr') || d.includes('human') || d.includes('payroll')) return 'HR Department';
  if (d.includes('admin')) return 'Admin Department';
  if (d.includes('transport') || d.includes('logistic') || d.includes('dispatch')) return 'Transport / Logistics Department';
  if (d.includes('prod') || d.includes('factory') || d.includes('assembly') || d.includes('qc')) return 'Factory / Production Department';
  if (d.includes('market') || d.includes('promo')) return 'Marketing Department';
  return 'Other Departments';
}
