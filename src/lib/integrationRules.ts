import type {
  Company,
  CostingSheet,
  ExpenseRecord,
  GrnRecord,
  InvoiceItem,
  PaymentRequest,
  PurchaseOrder,
  RepairReplacementRequest,
  SalesOrder,
  ServiceJob,
  StockTransfer,
  UserInvite,
} from '../types/erp.ts';

export const DEFAULT_INVOICE_FORMAT = {
  invoiceTemplate: 'classic_maroon' as const,
  invoiceAccentColor: '#5B1026',
  invoiceHeaderBg: '#F7F5F6',
  invoiceShowBank: true,
  invoiceShowStamp: true,
  invoiceShowSerials: true,
  invoiceFooterNote: 'This is a computer-generated document from NOVAN MOTORS ERP.',
  invoicePaperSize: 'A4' as const,
};

export const DEFAULT_COSTING_SETTINGS = {
  defaultOverheadPercent: 8,
  defaultLaborCostPerUnit: 3500,
  defaultTransportCostPerUnit: 2500,
  defaultWarrantyReservePercent: 2.5,
  defaultDealerMarginPercent: 10,
  defaultTargetProfitPercent: 12,
  maxAutoDiscountPercent: 5,
};

export function resolveInvoiceFormat(company?: Company | null) {
  return {
    invoiceTemplate: company?.invoiceTemplate ?? DEFAULT_INVOICE_FORMAT.invoiceTemplate,
    invoiceAccentColor: company?.invoiceAccentColor || DEFAULT_INVOICE_FORMAT.invoiceAccentColor,
    invoiceHeaderBg: company?.invoiceHeaderBg || DEFAULT_INVOICE_FORMAT.invoiceHeaderBg,
    invoiceShowBank: company?.invoiceShowBank ?? DEFAULT_INVOICE_FORMAT.invoiceShowBank,
    invoiceShowStamp: company?.invoiceShowStamp ?? DEFAULT_INVOICE_FORMAT.invoiceShowStamp,
    invoiceShowSerials: company?.invoiceShowSerials ?? DEFAULT_INVOICE_FORMAT.invoiceShowSerials,
    invoiceFooterNote: company?.invoiceFooterNote ?? DEFAULT_INVOICE_FORMAT.invoiceFooterNote,
    invoicePaperSize: company?.invoicePaperSize ?? DEFAULT_INVOICE_FORMAT.invoicePaperSize,
  };
}

export function resolveCostingSettings(company?: Company | null) {
  return {
    defaultOverheadPercent:
      company?.defaultOverheadPercent ?? DEFAULT_COSTING_SETTINGS.defaultOverheadPercent,
    defaultLaborCostPerUnit:
      company?.defaultLaborCostPerUnit ?? DEFAULT_COSTING_SETTINGS.defaultLaborCostPerUnit,
    defaultTransportCostPerUnit:
      company?.defaultTransportCostPerUnit ?? DEFAULT_COSTING_SETTINGS.defaultTransportCostPerUnit,
    defaultWarrantyReservePercent:
      company?.defaultWarrantyReservePercent ??
      DEFAULT_COSTING_SETTINGS.defaultWarrantyReservePercent,
    defaultDealerMarginPercent:
      company?.defaultDealerMarginPercent ?? DEFAULT_COSTING_SETTINGS.defaultDealerMarginPercent,
    defaultTargetProfitPercent:
      company?.defaultTargetProfitPercent ?? DEFAULT_COSTING_SETTINGS.defaultTargetProfitPercent,
    maxAutoDiscountPercent:
      company?.maxAutoDiscountPercent ?? DEFAULT_COSTING_SETTINGS.maxAutoDiscountPercent,
  };
}

export function round2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

export interface VehicleCostingInput {
  bomMaterialCost: number;
  overheadPercent: number;
  laborCostPerUnit: number;
  transportCostPerUnit: number;
  warrantyReservePercent: number;
  dealerMarginPercent: number;
  targetProfitPercent: number;
  gstPercent: number;
}

export type VehicleCostingResult = Pick<
  CostingSheet,
  | 'bomMaterialCost'
  | 'overheadPercent'
  | 'overheadAmount'
  | 'laborCostPerUnit'
  | 'transportCostPerUnit'
  | 'warrantyReservePercent'
  | 'warrantyReserveAmount'
  | 'totalFactoryCost'
  | 'dealerMarginPercent'
  | 'dealerMarginAmount'
  | 'targetProfitPercent'
  | 'targetProfitAmount'
  | 'exShowroomBasePrice'
  | 'gstPercent'
  | 'gstAmount'
  | 'finalSellingPrice'
  | 'netProfitMarginPercent'
>;

export function calculateVehicleCosting(input: VehicleCostingInput): VehicleCostingResult {
  const bomMaterialCost = Math.max(0, round2(input.bomMaterialCost));
  const overheadPercent = Math.max(0, Number(input.overheadPercent) || 0);
  const laborCostPerUnit = Math.max(0, round2(input.laborCostPerUnit));
  const transportCostPerUnit = Math.max(0, round2(input.transportCostPerUnit));
  const warrantyReservePercent = Math.max(0, Number(input.warrantyReservePercent) || 0);
  const dealerMarginPercent = Math.max(0, Number(input.dealerMarginPercent) || 0);
  const targetProfitPercent = Math.max(0, Number(input.targetProfitPercent) || 0);
  const gstPercent = Math.max(0, Number(input.gstPercent) || 0);

  const overheadAmount = round2((bomMaterialCost * overheadPercent) / 100);
  const baseBeforeWarranty = bomMaterialCost + overheadAmount + laborCostPerUnit + transportCostPerUnit;
  const warrantyReserveAmount = round2((baseBeforeWarranty * warrantyReservePercent) / 100);
  const totalFactoryCost = round2(baseBeforeWarranty + warrantyReserveAmount);

  const targetProfitAmount = round2((totalFactoryCost * targetProfitPercent) / 100);
  const priceWithProfit = totalFactoryCost + targetProfitAmount;
  const dealerMarginAmount = round2((priceWithProfit * dealerMarginPercent) / 100);
  const exShowroomBasePrice = round2(priceWithProfit + dealerMarginAmount);

  const gstAmount = round2((exShowroomBasePrice * gstPercent) / 100);
  const finalSellingPrice = round2(exShowroomBasePrice + gstAmount);
  const netProfitMarginPercent =
    exShowroomBasePrice > 0 ? round2((targetProfitAmount / exShowroomBasePrice) * 100) : 0;

  return {
    bomMaterialCost,
    overheadPercent,
    overheadAmount,
    laborCostPerUnit,
    transportCostPerUnit,
    warrantyReservePercent,
    warrantyReserveAmount,
    totalFactoryCost,
    dealerMarginPercent,
    dealerMarginAmount,
    targetProfitPercent,
    targetProfitAmount,
    exShowroomBasePrice,
    gstPercent,
    gstAmount,
    finalSellingPrice,
    netProfitMarginPercent,
  };
}

export function evaluateSalesDiscountApproval(
  items: Pick<InvoiceItem, 'discountPercent'>[],
  maxAutoDiscountPercent: number,
): {
  maxDiscountPercent: number;
  requiresApproval: boolean;
  discountApprovalStatus: 'Not Required' | 'Pending';
} {
  const maxDiscountPercent = items.reduce(
    (max, item) => Math.max(max, Math.max(0, Number(item.discountPercent) || 0)),
    0,
  );
  const threshold = Math.max(0, Number(maxAutoDiscountPercent) || 0);
  const requiresApproval = maxDiscountPercent > threshold;
  return {
    maxDiscountPercent: round2(maxDiscountPercent),
    requiresApproval,
    discountApprovalStatus: requiresApproval ? 'Pending' : 'Not Required',
  };
}

export function normalizeLoginUserId(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
}

export interface NewUserCredentialInput {
  displayName: string;
  employeeId: string;
  loginUserId: string;
  password: string;
  confirmPassword: string;
  phone: string;
  email: string;
  department: string;
  designation: string;
}

export function validateNewUserCredentialInput(
  input: NewUserCredentialInput,
  existingLoginUserIds: string[],
  existingEmails: string[],
): string | null {
  if (!input.displayName.trim()) return 'Employee Name is required.';
  if (!input.loginUserId.trim()) return 'Login User ID is required.';
  const normalized = normalizeLoginUserId(input.loginUserId);
  if (normalized.length < 3) {
    return 'Login User ID must be at least 3 characters (letters, numbers, hyphen, or underscore).';
  }
  if (normalized !== input.loginUserId.trim().toLowerCase()) {
    return 'Login User ID can only contain letters, numbers, hyphen (-), and underscore (_).';
  }
  if (existingLoginUserIds.map((u) => normalizeLoginUserId(u)).includes(normalized)) {
    return `Login User ID "${normalized}" is already in use. Please choose a unique ID.`;
  }
  const email = input.email.trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return 'A valid Email Address is required.';
  }
  if (existingEmails.map((e) => e.trim().toLowerCase()).includes(email)) {
    return `Email "${email}" is already registered in this ERP.`;
  }
  if (!input.password || input.password.length < 6) {
    return 'Password must be at least 6 characters long.';
  }
  if (input.password !== input.confirmPassword) {
    return 'Password and Confirm Password do not match.';
  }
  return null;
}

export function hexToRgbTuple(hex: string): [number, number, number] {
  const cleaned = hex.replace('#', '').trim();
  const full =
    cleaned.length === 3
      ? cleaned
          .split('')
          .map((c) => c + c)
          .join('')
      : cleaned;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) {
    return [91, 16, 38]; // Default NOVAN Maroon #5B1026
  }
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

export type ApprovalQueueCategory =
  | 'purchase_orders'
  | 'payment_requests'
  | 'sales_discounts'
  | 'service_bills'
  | 'repair_replacements'
  | 'grns'
  | 'expenses'
  | 'transfers'
  | 'user_invites';

export interface UnifiedApprovalItem {
  id: string;
  category: ApprovalQueueCategory;
  department: string;
  reference: string;
  partyOrTitle: string;
  date: string;
  amount: number;
  status: string;
  raw: unknown;
}

export function buildApprovalQueueItems(sources: {
  pos: PurchaseOrder[];
  paymentRequests: PaymentRequest[];
  salesOrders: SalesOrder[];
  serviceJobs: ServiceJob[];
  repairRequests: RepairReplacementRequest[];
  grns: GrnRecord[];
  expenses: ExpenseRecord[];
  transfers: StockTransfer[];
  invites: UserInvite[];
}): UnifiedApprovalItem[] {
  const items: UnifiedApprovalItem[] = [];

  for (const po of sources.pos) {
    if (po.status === 'Draft' || po.status === 'Submitted') {
      items.push({
        id: po.id,
        category: 'purchase_orders',
        department: 'Purchase',
        reference: po.poNumber,
        partyOrTitle: po.supplierName,
        date: po.poDate,
        amount: po.grandTotal,
        status: po.status,
        raw: po,
      });
    }
  }

  for (const pr of sources.paymentRequests) {
    if (
      pr.status === 'Submitted' ||
      pr.status === 'Department Verification' ||
      pr.status === 'Pending Admin Approval' ||
      pr.status === 'Returned for Correction'
    ) {
      items.push({
        id: pr.id,
        category: 'payment_requests',
        department: pr.departmentName || 'Accounts',
        reference: pr.requestNumber,
        partyOrTitle: `${pr.payeeName} (${pr.purchasePaymentType || pr.category})`,
        date: pr.requestDate,
        amount: pr.totalAmount || pr.requestedAmount,
        status: pr.status,
        raw: pr,
      });
    }
  }

  for (const so of sources.salesOrders) {
    if (so.discountApprovalStatus === 'Pending' || so.status === 'Pending Discount Approval') {
      items.push({
        id: so.id,
        category: 'sales_discounts',
        department: 'Sales',
        reference: so.orderNumber,
        partyOrTitle: `${so.partyName} (${so.maxDiscountPercent ?? 0}% disc.)`,
        date: so.orderDate,
        amount: so.grandTotal,
        status: 'Pending Discount',
        raw: so,
      });
    }
  }

  for (const job of sources.serviceJobs) {
    if (job.billApprovalStatus === 'Pending') {
      items.push({
        id: job.id,
        category: 'service_bills',
        department: 'Service',
        reference: job.jobCardNumber,
        partyOrTitle: `${job.customerName} — ${job.vehicleModel}`,
        date: job.serviceDate,
        amount: job.grandTotal,
        status: 'Pending Bill Approval',
        raw: job,
      });
    }
  }

  for (const req of sources.repairRequests) {
    if (req.status === 'Pending') {
      items.push({
        id: req.id,
        category: 'repair_replacements',
        department: 'Service / Store',
        reference: req.requestNumber,
        partyOrTitle: `${req.requestType}: ${req.partProductName} (${req.customerName})`,
        date: req.requestDate,
        amount: req.estimatedCost,
        status: req.status,
        raw: req,
      });
    }
  }

  for (const grn of sources.grns) {
    if (grn.status === 'Draft' || grn.status === 'Submitted') {
      items.push({
        id: grn.id,
        category: 'grns',
        department: 'Store',
        reference: grn.grnNumber,
        partyOrTitle: `${grn.supplierName} (PO: ${grn.poNumber})`,
        date: grn.receivedDate,
        amount: 0,
        status: grn.status,
        raw: grn,
      });
    }
  }

  for (const exp of sources.expenses) {
    if (exp.status === 'Pending') {
      items.push({
        id: exp.id,
        category: 'expenses',
        department: 'Accounts',
        reference: exp.voucherNumber,
        partyOrTitle: `${exp.category} · ${exp.description}`,
        date: exp.expenseDate,
        amount: exp.totalAmount,
        status: exp.status,
        raw: exp,
      });
    }
  }

  for (const tr of sources.transfers) {
    if (tr.status === 'Requested') {
      items.push({
        id: tr.id,
        category: 'transfers',
        department: 'Store',
        reference: tr.transferNumber,
        partyOrTitle: `${tr.productName} (${tr.quantity}) → ${tr.destinationWarehouseName}`,
        date: tr.transferDate,
        amount: 0,
        status: tr.status,
        raw: tr,
      });
    }
  }

  for (const inv of sources.invites) {
    if (inv.status === 'pending') {
      items.push({
        id: inv.id,
        category: 'user_invites',
        department: 'Admin',
        reference: inv.email,
        partyOrTitle: `${inv.displayName} (${inv.designation || 'Staff'})`,
        date: 'Pending Sign-In',
        amount: 0,
        status: 'Pending Invite',
        raw: inv,
      });
    }
  }

  return items;
}
