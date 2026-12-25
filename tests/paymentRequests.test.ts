import { describe, expect, it } from 'vitest';
import {
  buildPaymentIdempotencyKey,
  canApprovePaymentRequest,
  canExecuteAccountsPayment,
  computePostPaymentState,
  inferUserDepartment,
  isPaymentDueToday,
  isPaymentOverdue,
  nextStatusAfterApprovalAction,
  resolveApprovalRule,
  sumExpenseItems,
  sumInvoiceRefs,
  validatePurchasePaymentEligibility,
} from '../src/lib/paymentRequestRules.ts';
import type {
  ModuleKey,
  ModulePermissionSet,
  PaymentApprovalRule,
  PaymentInvoiceRef,
  PaymentRequest,
  PaymentRequestItem,
  UserProfile,
} from '../src/types/erp.ts';

function makeUser(overrides: Partial<UserProfile>): UserProfile {
  return {
    id: 'user-1',
    uid: 'user-1',
    email: 'user@novan.test',
    displayName: 'Test User',
    phone: '',
    designation: 'Staff',
    companyId: 'novan-motors-main',
    branchIds: ['b1'],
    warehouseIds: ['w1'],
    roleIds: ['role-staff'],
    isAdmin: false,
    modulePermissions: {} as Record<ModuleKey, ModulePermissionSet>,
    preferredLanguage: 'en',
    status: 'active',
    createdBy: 'admin-1',
    updatedBy: 'admin-1',
    ...overrides,
  };
}

function makePr(overrides: Partial<PaymentRequest> = {}): PaymentRequest {
  return {
    id: 'pr-1',
    companyId: 'novan-motors-main',
    branchId: 'b1',
    departmentId: 'purchase-department',
    departmentName: 'Purchase Department',
    financialYearId: 'FY2026-27',
    requestNumber: 'PR-2026-0001',
    requestDate: '2026-12-01',
    requestKind: 'PURCHASE',
    purchasePaymentType: 'Purchase Invoice Payment',
    requesterName: 'Buyer One',
    requesterUid: 'buyer-1',
    category: 'Purchase Payment',
    subcategory: 'Purchase Invoice Payment',
    payeeType: 'Supplier',
    payeeId: 'sup-1',
    payeeName: 'ABC Batteries',
    description: 'Battery invoice settlement',
    expenseDate: '2026-12-01',
    requestedAmount: 100000,
    gstAmount: 0,
    totalAmount: 100000,
    approvedAmount: 100000,
    paidAmount: 0,
    remainingAmount: 100000,
    priority: 'Normal',
    preferredPaymentMethod: 'NEFT',
    requiredPaymentDate: '2026-12-10',
    reason: 'Due settlement',
    remarks: '',
    items: [],
    invoiceRefs: [],
    attachments: [],
    status: 'Department Verification',
    approvalLevelRequired: 2,
    currentApprovalLevel: 0,
    createdBy: 'buyer-1',
    updatedBy: 'buyer-1',
    ...overrides,
  };
}

describe('Universal Payment Request & Purchase Payment Rules (13 Scenarios)', () => {
  it('1. validates multi-line expense items and multi-invoice reference sums', () => {
    const items: PaymentRequestItem[] = [
      { id: '1', category: 'HR', subcategory: 'Training', description: 'Course', expenseDate: '2026-12-01', quantity: 2, unitRate: 1500, taxableAmount: 3000, gstAmount: 540, totalAmount: 3540 },
      { id: '2', category: 'HR', subcategory: 'Travel', description: 'Cab', expenseDate: '2026-12-01', quantity: 1, unitRate: 1000, taxableAmount: 1000, gstAmount: 0, totalAmount: 1000 },
    ];
    expect(sumExpenseItems(items)).toEqual({ taxable: 4000, gst: 540, total: 4540 });

    const refs: PaymentInvoiceRef[] = [
      { supplierInvoiceNumber: 'INV-101', invoiceDate: '2026-12-01', invoiceAmount: 60000, previousPaidAmount: 10000, outstandingAmount: 50000, requestedAmount: 30000, gstAmount: 0 },
      { supplierInvoiceNumber: 'INV-102', invoiceDate: '2026-12-02', invoiceAmount: 40000, previousPaidAmount: 0, outstandingAmount: 40000, requestedAmount: 40000, gstAmount: 0 },
    ];
    expect(sumInvoiceRefs(refs)).toEqual({ requested: 70000, gst: 0 });
  });

  it('2. allows valid multi-invoice purchase payment within eligible outstanding', () => {
    const res = validatePurchasePaymentEligibility({
      supplierId: 'sup-1',
      purchasePaymentType: 'Purchase Invoice Payment',
      invoiceRefs: [
        { supplierInvoiceNumber: 'INV-1', invoiceDate: '2026-12-01', invoiceAmount: 50000, previousPaidAmount: 10000, outstandingAmount: 40000, requestedAmount: 40000, gstAmount: 0 },
      ],
      requestedAmount: 40000,
      existingRequests: [],
    });
    expect(res.valid).toBe(true);
  });

  it('3. blocks duplicate invoice selected twice or double-claimed across active requests', () => {
    const dupSame = validatePurchasePaymentEligibility({
      supplierId: 'sup-1',
      purchasePaymentType: 'Purchase Invoice Payment',
      invoiceRefs: [
        { supplierInvoiceNumber: 'INV-7', invoiceDate: '2026-12-01', invoiceAmount: 50000, previousPaidAmount: 0, outstandingAmount: 50000, requestedAmount: 20000, gstAmount: 0 },
        { supplierInvoiceNumber: 'inv-7', invoiceDate: '2026-12-01', invoiceAmount: 50000, previousPaidAmount: 0, outstandingAmount: 50000, requestedAmount: 10000, gstAmount: 0 },
      ],
      requestedAmount: 30000,
      existingRequests: [],
    });
    expect(dupSame.valid).toBe(false);

    const existingPr = makePr({
      id: 'pr-old',
      requestNumber: 'PR-2026-0099',
      status: 'Approved',
      invoiceRefs: [
        { supplierInvoiceNumber: 'INV-9', invoiceDate: '2026-12-01', invoiceAmount: 50000, previousPaidAmount: 0, outstandingAmount: 50000, requestedAmount: 40000, gstAmount: 0 },
      ],
    });
    const dupActive = validatePurchasePaymentEligibility({
      supplierId: 'sup-1',
      purchasePaymentType: 'Purchase Invoice Payment',
      invoiceRefs: [
        { supplierInvoiceNumber: 'INV-9', invoiceDate: '2026-12-01', invoiceAmount: 50000, previousPaidAmount: 0, outstandingAmount: 50000, requestedAmount: 20000, gstAmount: 0 },
      ],
      requestedAmount: 20000,
      existingRequests: [existingPr],
    });
    expect(dupActive.valid).toBe(false);
  });

  it('4. requires PO link or explicit advance authorization for Supplier Advance Payment', () => {
    const blocked = validatePurchasePaymentEligibility({
      supplierId: 'sup-1',
      purchasePaymentType: 'Supplier Advance Payment',
      poNumber: '',
      advanceAuthorized: false,
      invoiceRefs: [],
      requestedAmount: 25000,
      existingRequests: [],
    });
    expect(blocked.valid).toBe(false);

    const allowedWithPo = validatePurchasePaymentEligibility({
      supplierId: 'sup-1',
      purchasePaymentType: 'Supplier Advance Payment',
      poNumber: 'PO-2026-001',
      invoiceRefs: [],
      requestedAmount: 25000,
      existingRequests: [],
    });
    expect(allowedWithPo.valid).toBe(true);
  });

  it('5. blocks self-approval for non-admins and for admins when rule strictly blocks it', () => {
    const pr = makePr({ requesterUid: 'u-self', createdBy: 'u-self' });
    const approver = makeUser({
      uid: 'u-self',
      modulePermissions: {
        payment_requests: { view: true, add: true, edit: true, delete: false, approve: true, reject: true, print: true, export: true, cancel: false, post: false },
      } as Record<ModuleKey, ModulePermissionSet>,
    });
    expect(canApprovePaymentRequest({ user: approver, request: pr, action: 'DEPT_VERIFY' }).allowed).toBe(false);

    const strictRule: PaymentApprovalRule = {
      id: 'r1',
      companyId: 'novan-motors-main',
      branchId: '',
      departmentId: '',
      departmentName: '',
      financialYearId: 'FY2026-27',
      requestNumber: 'RULE-1',
      minAmount: 0,
      maxAmount: 0,
      levelsRequired: 2,
      deptApproverRoleIds: [],
      adminApproverRoleIds: [],
      allowEmergencyBypassDept: false,
      blockSelfApproval: true,
      status: 'active',
      createdBy: 'adm',
      updatedBy: 'adm',
    };
    const adminSelf = makeUser({ uid: 'u-self', isAdmin: true });
    expect(
      canApprovePaymentRequest({ user: adminSelf, request: pr, action: 'ADMIN_APPROVE', rules: [strictRule] }).allowed,
    ).toBe(false);
  });

  it('6. resolves most-specific approval matrix rule by department, branch, and amount', () => {
    const rules: PaymentApprovalRule[] = [
      {
        id: 'global',
        companyId: 'novan-motors-main',
        branchId: '',
        departmentId: '',
        departmentName: '',
        financialYearId: 'FY2026-27',
        requestNumber: 'GLB',
        minAmount: 0,
        maxAmount: 0,
        levelsRequired: 2,
        deptApproverRoleIds: [],
        adminApproverRoleIds: [],
        allowEmergencyBypassDept: false,
        blockSelfApproval: true,
        status: 'active',
        createdBy: 'adm',
        updatedBy: 'adm',
      },
      {
        id: 'small-purchase',
        companyId: 'novan-motors-main',
        branchId: 'b1',
        departmentId: 'purchase-department',
        departmentName: 'Purchase Department',
        financialYearId: 'FY2026-27',
        requestNumber: 'PUR-SM',
        minAmount: 0,
        maxAmount: 10000,
        levelsRequired: 1,
        deptApproverRoleIds: [],
        adminApproverRoleIds: [],
        allowEmergencyBypassDept: false,
        blockSelfApproval: true,
        status: 'active',
        createdBy: 'adm',
        updatedBy: 'adm',
      },
    ];
    expect(resolveApprovalRule(rules, { departmentId: 'purchase-department', branchId: 'b1', amount: 5000 })?.id).toBe('small-purchase');
    expect(resolveApprovalRule(rules, { departmentId: 'purchase-department', branchId: 'b1', amount: 50000 })?.id).toBe('global');
  });

  it('7. ensures approval NEVER marks a request as Paid (forwards to Sent to Accounts)', () => {
    const pr = makePr({ status: 'Pending Admin Approval' });
    const afterApprove = nextStatusAfterApprovalAction(pr, 'ADMIN_APPROVE');
    expect(afterApprove).toBe('Sent to Accounts');
    expect(afterApprove).not.toBe('Paid');
    expect(afterApprove).not.toBe('Completed');
  });

  it('8. handles partial payment followed by final payment cleanly', () => {
    const first = computePostPaymentState(100000, 0, 40000);
    expect(first.valid).toBe(true);
    expect(first.newPaidAmount).toBe(40000);
    expect(first.newRemainingAmount).toBe(60000);
    expect(first.newStatus).toBe('Partially Paid');

    const final = computePostPaymentState(100000, first.newPaidAmount, 60000);
    expect(final.valid).toBe(true);
    expect(final.newPaidAmount).toBe(100000);
    expect(final.newRemainingAmount).toBe(0);
    expect(final.newStatus).toBe('Paid');
  });

  it('9. blocks overpayment above remaining approved amount', () => {
    const over = computePostPaymentState(100000, 60000, 45000);
    expect(over.valid).toBe(false);
    expect(over.error).toMatch(/Overpayment blocked/i);
  });

  it('10. generates deterministic idempotency keys preventing duplicate UTR postings', () => {
    const k1 = buildPaymentIdempotencyKey('pr-2026-01', 'UTR 998877/ABC');
    const k2 = buildPaymentIdempotencyKey('PR-2026-01', 'utr-998877-abc');
    expect(k1).toBe(k2);
  });

  it('11. accurately identifies Due Today and Overdue payment requests', () => {
    const dueToday = makePr({ status: 'Sent to Accounts', requiredPaymentDate: '2026-12-20', remainingAmount: 5000 });
    const overdue = makePr({ status: 'Partially Paid', requiredPaymentDate: '2026-12-10', remainingAmount: 5000 });
    const paid = makePr({ status: 'Paid', requiredPaymentDate: '2026-12-10', remainingAmount: 0 });

    expect(isPaymentDueToday(dueToday, '2026-12-20')).toBe(true);
    expect(isPaymentOverdue(overdue, '2026-12-20')).toBe(true);
    expect(isPaymentOverdue(paid, '2026-12-20')).toBe(false);
  });

  it('12. blocks unauthorized roles from executing Accounts payments or paying unapproved PRs', () => {
    const approvedPr = makePr({ status: 'Sent to Accounts' });
    const draftPr = makePr({ status: 'Draft' });
    const buyer = makeUser({ uid: 'buyer-1' });
    const accountant = makeUser({
      uid: 'acc-1',
      modulePermissions: {
        accounts: { view: true, add: true, edit: true, delete: false, approve: false, reject: false, print: true, export: true, cancel: false, post: true },
      } as Record<ModuleKey, ModulePermissionSet>,
    });

    expect(canExecuteAccountsPayment(buyer, approvedPr).allowed).toBe(false);
    expect(canExecuteAccountsPayment(accountant, draftPr).allowed).toBe(false);
    expect(canExecuteAccountsPayment(accountant, approvedPr).allowed).toBe(true);
  });

  it('13. infers default ERP department from user designation across departments', () => {
    expect(inferUserDepartment(makeUser({ designation: 'Purchase Manager' }))).toBe('Purchase Department');
    expect(inferUserDepartment(makeUser({ designation: 'Store Executive' }))).toBe('Store Department');
    expect(inferUserDepartment(makeUser({ designation: 'Senior Accountant' }))).toBe('Accounts Department');
    expect(inferUserDepartment(makeUser({ designation: 'Service Technician' }))).toBe('Service Department');
    expect(inferUserDepartment(makeUser({ designation: 'HR Coordinator' }))).toBe('HR Department');
  });
});
