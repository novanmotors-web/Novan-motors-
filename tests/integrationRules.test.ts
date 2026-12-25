import { describe, expect, it } from 'vitest';
import {
  buildApprovalQueueItems,
  calculateVehicleCosting,
  evaluateSalesDiscountApproval,
  hexToRgbTuple,
  normalizeLoginUserId,
  resolveCostingSettings,
  resolveInvoiceFormat,
  validateNewUserCredentialInput,
} from '../src/lib/integrationRules.ts';
import type {
  ExpenseRecord,
  GrnRecord,
  PaymentRequest,
  PurchaseOrder,
  RepairReplacementRequest,
  SalesOrder,
  ServiceJob,
  StockTransfer,
  UserInvite,
} from '../src/types/erp.ts';

describe('integrationRules — costing calculator', () => {
  it('computes factory cost, margins, GST, and net profit accurately', () => {
    const res = calculateVehicleCosting({
      bomMaterialCost: 40000,
      overheadPercent: 10,
      laborCostPerUnit: 3000,
      transportCostPerUnit: 2000,
      warrantyReservePercent: 2,
      targetProfitPercent: 10,
      dealerMarginPercent: 5,
      gstPercent: 5,
    });
    expect(res.overheadAmount).toBe(4000);
    // baseBeforeWarranty = 40000 + 4000 + 3000 + 2000 = 49000
    expect(res.warrantyReserveAmount).toBe(980);
    expect(res.totalFactoryCost).toBe(49980);
    expect(res.targetProfitAmount).toBe(4998);
    // priceWithProfit = 54978
    expect(res.dealerMarginAmount).toBe(2748.9);
    expect(res.exShowroomBasePrice).toBe(57726.9);
    expect(res.gstAmount).toBe(2886.35);
    expect(res.finalSellingPrice).toBe(60613.25);
    expect(res.netProfitMarginPercent).toBeGreaterThan(8);
  });

  it('clamps negative inputs safely to zero', () => {
    const res = calculateVehicleCosting({
      bomMaterialCost: -500,
      overheadPercent: -10,
      laborCostPerUnit: -100,
      transportCostPerUnit: -50,
      warrantyReservePercent: -1,
      targetProfitPercent: -5,
      dealerMarginPercent: -2,
      gstPercent: 0,
    });
    expect(res.totalFactoryCost).toBe(0);
    expect(res.finalSellingPrice).toBe(0);
    expect(res.netProfitMarginPercent).toBe(0);
  });

  it('resolves defaults for missing company settings', () => {
    const fmt = resolveInvoiceFormat(null);
    const cst = resolveCostingSettings(undefined);
    expect(fmt.invoiceAccentColor).toBe('#5B1026');
    expect(fmt.invoiceTemplate).toBe('classic_maroon');
    expect(cst.maxAutoDiscountPercent).toBe(5);
  });
});

describe('integrationRules — sales discount approval', () => {
  it('auto-approves discounts at or below threshold', () => {
    const res = evaluateSalesDiscountApproval(
      [{ discountPercent: 3 }, { discountPercent: 5 }],
      5,
    );
    expect(res.requiresApproval).toBe(false);
    expect(res.maxDiscountPercent).toBe(5);
    expect(res.discountApprovalStatus).toBe('Not Required');
  });

  it('flags discounts strictly above threshold as Pending', () => {
    const res = evaluateSalesDiscountApproval(
      [{ discountPercent: 2 }, { discountPercent: 7.5 }],
      5,
    );
    expect(res.requiresApproval).toBe(true);
    expect(res.maxDiscountPercent).toBe(7.5);
    expect(res.discountApprovalStatus).toBe('Pending');
  });
});

describe('integrationRules — user ID & credentials validation', () => {
  it('normalizes login user IDs to lowercase alphanumeric, hyphen, underscore', () => {
    expect(normalizeLoginUserId('  Rahul.Verma_01! ')).toBe('rahulverma_01');
    expect(normalizeLoginUserId('EMP-2026-09')).toBe('emp-2026-09');
  });

  it('rejects duplicate user IDs, invalid chars, weak passwords, and mismatches', () => {
    const base = {
      displayName: 'Rahul Verma',
      employeeId: 'EMP-101',
      loginUserId: 'rahul_sales',
      password: 'Password123',
      confirmPassword: 'Password123',
      phone: '9876543210',
      email: 'rahul@novanmotors.in',
      department: 'Sales Department',
      designation: 'Sales Exec',
    };
    expect(validateNewUserCredentialInput(base, [], [])).toBeNull();
    expect(validateNewUserCredentialInput(base, ['rahul_sales'], [])).toMatch(/already in use/i);
    expect(validateNewUserCredentialInput(base, [], ['rahul@novanmotors.in'])).toMatch(
      /already registered/i,
    );
    expect(
      validateNewUserCredentialInput({ ...base, loginUserId: 'rahul.sales' }, [], []),
    ).toMatch(/only contain/i);
    expect(
      validateNewUserCredentialInput({ ...base, password: '123', confirmPassword: '123' }, [], []),
    ).toMatch(/at least 6/i);
    expect(
      validateNewUserCredentialInput({ ...base, confirmPassword: 'DifferentPassword' }, [], []),
    ).toMatch(/do not match/i);
  });
});

describe('integrationRules — hexToRgbTuple', () => {
  it('parses 6-digit and 3-digit hex colours and falls back to NOVAN Maroon', () => {
    expect(hexToRgbTuple('#5B1026')).toEqual([91, 16, 38]);
    expect(hexToRgbTuple('#fff')).toEqual([255, 255, 255]);
    expect(hexToRgbTuple('invalid')).toEqual([91, 16, 38]);
  });
});

describe('integrationRules — buildApprovalQueueItems', () => {
  it('aggregates all 9 operational queues including Submitted POs', () => {
    const items = buildApprovalQueueItems({
      pos: [
        {
          id: 'po-1',
          poNumber: 'PO-001',
          supplierName: 'EV Battery Co',
          poDate: '2026-12-01',
          grandTotal: 150000,
          status: 'Submitted',
        } as PurchaseOrder,
        {
          id: 'po-2',
          poNumber: 'PO-002',
          supplierName: 'Approved Supplier',
          poDate: '2026-12-01',
          grandTotal: 90000,
          status: 'Approved',
        } as PurchaseOrder,
      ],
      paymentRequests: [
        {
          id: 'pr-1',
          requestNumber: 'PR-001',
          departmentName: 'Purchase Department',
          payeeName: 'EV Battery Co',
          purchasePaymentType: 'Supplier Advance Payment',
          category: 'Purchase',
          requestDate: '2026-12-02',
          requestedAmount: 50000,
          totalAmount: 59000,
          status: 'Pending Admin Approval',
        } as PaymentRequest,
      ],
      salesOrders: [
        {
          id: 'so-1',
          orderNumber: 'SO-001',
          partyName: 'City Dealers',
          orderDate: '2026-12-03',
          grandTotal: 250000,
          maxDiscountPercent: 8,
          discountApprovalStatus: 'Pending',
          status: 'Pending Discount Approval',
        } as SalesOrder,
      ],
      serviceJobs: [
        {
          id: 'sj-1',
          jobCardNumber: 'JC-001',
          customerName: 'Amit Roy',
          vehicleModel: 'NOVAN Pro',
          serviceDate: '2026-12-04',
          grandTotal: 4500,
          billApprovalStatus: 'Pending',
        } as ServiceJob,
      ],
      repairRequests: [
        {
          id: 'rr-1',
          requestNumber: 'RR-001',
          requestType: 'Warranty Replacement',
          partProductName: '48V Controller',
          customerName: 'Amit Roy',
          requestDate: '2026-12-05',
          estimatedCost: 3200,
          status: 'Pending',
        } as RepairReplacementRequest,
      ],
      grns: [
        {
          id: 'g-1',
          grnNumber: 'GRN-001',
          supplierName: 'EV Battery Co',
          poNumber: 'PO-001',
          receivedDate: '2026-12-06',
          status: 'Submitted',
        } as GrnRecord,
      ],
      expenses: [
        {
          id: 'e-1',
          voucherNumber: 'EXP-001',
          category: 'Electricity',
          description: 'Showroom bill',
          expenseDate: '2026-12-07',
          totalAmount: 12000,
          status: 'Pending',
        } as ExpenseRecord,
      ],
      transfers: [
        {
          id: 't-1',
          transferNumber: 'TRF-001',
          productName: 'NOVAN Lite',
          quantity: 2,
          destinationWarehouseName: 'Salt Lake Hub',
          transferDate: '2026-12-08',
          status: 'Requested',
        } as StockTransfer,
      ],
      invites: [
        {
          id: 'inv-1',
          email: 'newuser@novanmotors.in',
          displayName: 'Suman Das',
          designation: 'Telecaller',
          status: 'pending',
        } as UserInvite,
      ],
    });

    expect(items).toHaveLength(9);
    const categories = new Set(items.map((i) => i.category));
    expect(categories.size).toBe(9);
    expect(items.find((i) => i.id === 'po-1')?.status).toBe('Submitted');
    expect(items.find((i) => i.id === 'pr-1')?.amount).toBe(59000);
    expect(items.find((i) => i.id === 'e-1')?.reference).toBe('EXP-001');
  });
});
