import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  Eye,
  FilePlus2,
  Filter,
  IndianRupee,
  Printer,
  RotateCcw,
  Settings2,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { usePrintPreview } from '../../context/PrintPreviewContext.tsx';
import { ThreeDButton } from '../../components/3d/ThreeDButton.tsx';
import { Modal } from '../../components/common/Modal.tsx';
import { exportToCsv } from '../../lib/exportUtils.ts';
import { hasModuleOrFallback, hasPermission } from '../../lib/permissions.ts';
import {
  canApprovePaymentRequest,
  canExecuteAccountsPayment,
  inferUserDepartment,
  isPaymentDueToday,
  isPaymentOverdue,
} from '../../lib/paymentRequestRules.ts';
import { listBranches, listRoles } from '../../services/erpService.ts';
import { listCustomers, listDealers, listSuppliers } from '../../services/partyService.ts';
import { listPurchaseOrders } from '../../services/procurementInventoryService.ts';
import { listPurchaseInvoices } from '../../services/ledgerService.ts';
import { listAccountsAndInit } from '../../services/salesFinanceService.ts';
import {
  executeAccountsPayment,
  listApprovalRules,
  listExpenseCategories,
  listPaymentApprovals,
  listPaymentRequests,
  listPaymentTransactions,
  listPaymentVouchers,
  processPaymentApprovalAction,
  saveApprovalRule,
  saveExpenseCategory,
  savePaymentRequest,
  submitDraftPaymentRequest,
} from '../../services/paymentRequestService.ts';
import {
  buildPaymentRequestDocument,
  buildPaymentVoucherRecordDocument,
  lookupBranchName,
} from '../../utils/printAdapters.ts';
import {
  ERP_DEPARTMENTS,
  PAYMENT_EXECUTION_MODES,
  type AccountHead,
  type Branch,
  type Customer,
  type Dealer,
  type ErpDepartment,
  type ExpenseCategoryConfig,
  type PaymentApprovalRecord,
  type PaymentApprovalRule,
  type PaymentExecutionMode,
  type PaymentRequest,
  type PaymentRequestKind,
  type PaymentRequestStatus,
  type PaymentTransaction,
  type PaymentVoucher,
  type PurchaseInvoice,
  type PurchaseOrder,
  type Role,
  type Supplier,
} from '../../types/erp.ts';
import { PaymentRequestFormModal } from './PaymentRequestFormModal.tsx';

interface Props {
  onNotify: (type: 'success' | 'error', text: string) => void;
}

type MainTab = 'dashboard' | 'requests' | 'approvals' | 'accounts' | 'config';
type AccountsQueueTab =
  | 'Approved'
  | 'Due Today'
  | 'Urgent'
  | 'Overdue'
  | 'Partially Paid'
  | 'Completed'
  | 'Rejected / Returned';

const STATUS_STYLE: Record<PaymentRequestStatus, string> = {
  Draft: 'bg-slate-100 text-slate-700 border-slate-200',
  Submitted: 'bg-blue-50 text-blue-700 border-blue-200',
  'Department Verification': 'bg-indigo-50 text-indigo-700 border-indigo-200',
  'Pending Admin Approval': 'bg-amber-50 text-amber-800 border-amber-200',
  Approved: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  'Sent to Accounts': 'bg-cyan-50 text-cyan-800 border-cyan-200',
  'Payment Processing': 'bg-sky-50 text-sky-700 border-sky-200',
  'Partially Paid': 'bg-purple-50 text-purple-800 border-purple-200',
  Paid: 'bg-green-100 text-green-800 border-green-300',
  Completed: 'bg-green-100 text-green-800 border-green-300',
  Rejected: 'bg-rose-50 text-rose-700 border-rose-200',
  'Returned for Correction': 'bg-orange-50 text-orange-800 border-orange-200',
};

const inr = (n: number) =>
  `₹${(Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const PaymentRequestsPage: React.FC<Props> = ({ onNotify }) => {
  const { actor, profile, company } = useAuth();
  const { openPrintPreview } = usePrintPreview();

  const [tab, setTab] = useState<MainTab>('dashboard');
  const [accountsTab, setAccountsTab] = useState<AccountsQueueTab>('Approved');
  const [loading, setLoading] = useState(true);

  const [requests, setRequests] = useState<PaymentRequest[]>([]);
  const [approvals, setApprovals] = useState<PaymentApprovalRecord[]>([]);
  const [transactions, setTransactions] = useState<PaymentTransaction[]>([]);
  const [vouchers, setVouchers] = useState<PaymentVoucher[]>([]);
  const [categories, setCategories] = useState<ExpenseCategoryConfig[]>([]);
  const [rules, setRules] = useState<PaymentApprovalRule[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [dealers, setDealers] = useState<Dealer[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [purchaseInvoices, setPurchaseInvoices] = useState<PurchaseInvoice[]>([]);
  const [accounts, setAccounts] = useState<AccountHead[]>([]);

  // Filters
  const [fFrom, setFFrom] = useState('');
  const [fTo, setFTo] = useState('');
  const [fBranch, setFBranch] = useState('');
  const [fDept, setFDept] = useState('');
  const [fCat, setFCat] = useState('');
  const [fStatus, setFStatus] = useState('');
  const [fMode, setFMode] = useState('');
  const [fSearch, setFSearch] = useState('');

  // Modals
  const [formOpen, setFormOpen] = useState(false);
  const [formKind, setFormKind] = useState<PaymentRequestKind>('EXPENSE');
  const [editingReq, setEditingReq] = useState<PaymentRequest | null>(null);
  const [detailReq, setDetailReq] = useState<PaymentRequest | null>(null);

  const [actionModal, setActionModal] = useState<{
    req: PaymentRequest;
    action: 'DEPT_VERIFY' | 'ADMIN_APPROVE' | 'REJECT' | 'RETURN' | 'SEND_TO_ACCOUNTS';
  } | null>(null);
  const [actionComment, setActionComment] = useState('');
  const [actionApprovedAmt, setActionApprovedAmt] = useState('');
  const [actionBusy, setActionBusy] = useState(false);

  const [payModalReq, setPayModalReq] = useState<PaymentRequest | null>(null);
  const [payVoucherNo, setPayVoucherNo] = useState('');
  const [payDate, setPayDate] = useState(new Date().toISOString().slice(0, 10));
  const [payAmt, setPayAmt] = useState('');
  const [payMode, setPayMode] = useState<PaymentExecutionMode>('Bank Transfer');
  const [payAccountId, setPayAccountId] = useState('');
  const [payUtr, setPayUtr] = useState('');
  const [payCheque, setPayCheque] = useState('');
  const [payRemarks, setPayRemarks] = useState('');
  const [payBusy, setPayBusy] = useState(false);

  // Admin Config form state
  const [catName, setCatName] = useState('');
  const [catCode, setCatCode] = useState('');
  const [catSubs, setCatSubs] = useState('');
  const [catAccCode, setCatAccCode] = useState('5101');
  const [ruleCode, setRuleCode] = useState('');
  const [ruleDept, setRuleDept] = useState('');
  const [ruleBranch, setRuleBranch] = useState('');
  const [ruleMin, setRuleMin] = useState('0');
  const [ruleMax, setRuleMax] = useState('0');
  const [ruleLevels, setRuleLevels] = useState<1 | 2>(2);
  const [ruleBlockSelf, setRuleBlockSelf] = useState(true);
  const [ruleEmergencyBypass, setRuleEmergencyBypass] = useState(false);

  const defaultDept = inferUserDepartment(profile);
  const isAdmin = Boolean(profile?.isAdmin);
  const canCreate = isAdmin || hasModuleOrFallback(profile, 'payment_requests', 'expenses', 'add');
  const canApprove = isAdmin || hasModuleOrFallback(profile, 'payment_requests', 'expenses', 'approve');
  const canPostPay =
    isAdmin ||
    hasModuleOrFallback(profile, 'payment_requests', 'accounts', 'post') ||
    hasPermission(profile, 'accounts', 'post');

  const loadAll = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    try {
      const [
        reqs,
        apps,
        txns,
        vchs,
        cats,
        rls,
        brs,
        rols,
        sups,
        dlrs,
        custs,
        pos,
        pis,
        accs,
      ] = await Promise.all([
        listPaymentRequests(actor),
        listPaymentApprovals(actor),
        listPaymentTransactions(actor),
        listPaymentVouchers(actor),
        listExpenseCategories(actor, isAdmin),
        listApprovalRules(actor),
        listBranches(actor).catch(() => []),
        listRoles(actor).catch(() => []),
        listSuppliers(actor).catch(() => []),
        listDealers(actor).catch(() => []),
        listCustomers(actor).catch(() => []),
        listPurchaseOrders(actor).catch(() => []),
        listPurchaseInvoices(actor).catch(() => []),
        listAccountsAndInit(actor).catch(() => []),
      ]);
      setRequests(reqs);
      setApprovals(apps);
      setTransactions(txns);
      setVouchers(vchs);
      setCategories(cats);
      setRules(rls);
      setBranches(brs);
      setRoles(rols);
      setSuppliers(sups);
      setDealers(dlrs);
      setCustomers(custs);
      setPurchaseOrders(pos);
      setPurchaseInvoices(pis);
      setAccounts(accs);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to load payment requests.');
    } finally {
      setLoading(false);
    }
  }, [actor, isAdmin, onNotify]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const cashBankAccounts = useMemo(() => {
    const filtered = accounts.filter(
      (a) =>
        a.accountType === 'Asset' &&
        (a.code.startsWith('10') ||
          a.name.toLowerCase().includes('bank') ||
          a.name.toLowerCase().includes('cash')),
    );
    return filtered.length > 0 ? filtered : accounts.slice(0, 6);
  }, [accounts]);

  const filteredRequests = useMemo(() => {
    const q = fSearch.trim().toLowerCase();
    return requests.filter((r) => {
      if (fFrom && r.requestDate < fFrom) return false;
      if (fTo && r.requestDate > fTo) return false;
      if (fBranch && r.branchId !== fBranch) return false;
      if (fDept && r.departmentName !== fDept) return false;
      if (fCat && r.category !== fCat) return false;
      if (fStatus && r.status !== fStatus) return false;
      if (fMode && r.preferredPaymentMethod !== fMode) return false;
      if (q) {
        const hay = `${r.requestNumber} ${r.payeeName} ${r.departmentName} ${r.category} ${r.relatedPoNumber || ''} ${r.relatedInvoiceNumber || ''} ${r.description}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [requests, fFrom, fTo, fBranch, fDept, fCat, fStatus, fMode, fSearch]);

  const kpis = useMemo(() => {
    const list = filteredRequests;
    const sum = (fn: (r: PaymentRequest) => number) => list.reduce((s, r) => s + (fn(r) || 0), 0);
    return {
      total: list.length,
      pendingDept: list.filter((r) => r.status === 'Submitted' || r.status === 'Department Verification').length,
      pendingAdmin: list.filter((r) => r.status === 'Pending Admin Approval').length,
      approved: list.filter((r) => r.status === 'Approved').length,
      rejected: list.filter((r) => r.status === 'Rejected').length,
      returned: list.filter((r) => r.status === 'Returned for Correction').length,
      sentToAccounts: list.filter((r) => r.status === 'Sent to Accounts').length,
      paymentPending: list.filter((r) => ['Approved', 'Sent to Accounts', 'Payment Processing', 'Partially Paid'].includes(r.status) && r.remainingAmount > 0.01).length,
      partiallyPaid: list.filter((r) => r.status === 'Partially Paid').length,
      paid: list.filter((r) => r.status === 'Paid' || r.status === 'Completed').length,
      totalRequestedAmt: sum((r) => r.totalAmount),
      totalApprovedAmt: sum((r) => r.approvedAmount),
      totalPaidAmt: sum((r) => r.paidAmount),
      totalOutstandingAmt: sum((r) =>
        ['Approved', 'Sent to Accounts', 'Payment Processing', 'Partially Paid'].includes(r.status) ? r.remainingAmount : 0,
      ),
    };
  }, [filteredRequests]);

  const approvalQueue = useMemo(
    () =>
      requests.filter((r) =>
        ['Submitted', 'Department Verification', 'Pending Admin Approval'].includes(r.status),
      ),
    [requests],
  );

  const accountsQueue = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    return requests.filter((r) => {
      switch (accountsTab) {
        case 'Approved':
          return r.status === 'Approved' || r.status === 'Sent to Accounts' || r.status === 'Payment Processing';
        case 'Due Today':
          return isPaymentDueToday(r, today);
        case 'Urgent':
          return (
            (r.priority === 'Urgent' || r.priority === 'Critical') &&
            ['Approved', 'Sent to Accounts', 'Payment Processing', 'Partially Paid'].includes(r.status) &&
            r.remainingAmount > 0.01
          );
        case 'Overdue':
          return isPaymentOverdue(r, today);
        case 'Partially Paid':
          return r.status === 'Partially Paid';
        case 'Completed':
          return r.status === 'Paid' || r.status === 'Completed';
        case 'Rejected / Returned':
          return r.status === 'Rejected' || r.status === 'Returned for Correction';
      }
    });
  }, [requests, accountsTab]);

  const openNewModal = (kind: PaymentRequestKind) => {
    setEditingReq(null);
    setFormKind(kind);
    setFormOpen(true);
  };

  const handleSaveRequest = async (input: Parameters<typeof savePaymentRequest>[1]) => {
    if (!actor) return;
    const res = await savePaymentRequest(actor, input, requests, rules);
    onNotify('success', `${res.requestNumber} saved as ${res.status}.`);
    await loadAll();
  };

  const handleSubmitDraft = async (req: PaymentRequest) => {
    if (!actor) return;
    try {
      const next = await submitDraftPaymentRequest(actor, req, rules);
      onNotify('success', `${req.requestNumber} submitted → ${next}`);
      await loadAll();
    } catch (e) {
      onNotify('error', e instanceof Error ? e.message : 'Submit failed.');
    }
  };

  const handleExecuteApprovalAction = async () => {
    if (!actor || !profile || !actionModal) return;
    setActionBusy(true);
    try {
      const override =
        actionModal.action === 'ADMIN_APPROVE' && actionApprovedAmt
          ? Number(actionApprovedAmt)
          : undefined;
      const next = await processPaymentApprovalAction(
        actor,
        profile,
        actionModal.req,
        actionModal.action,
        actionComment,
        rules,
        override,
      );
      onNotify('success', `${actionModal.req.requestNumber} → ${next}`);
      setActionModal(null);
      setActionComment('');
      setActionApprovedAmt('');
      await loadAll();
    } catch (e) {
      onNotify('error', e instanceof Error ? e.message : 'Action failed.');
    } finally {
      setActionBusy(false);
    }
  };

  const openPayModal = (req: PaymentRequest) => {
    setPayModalReq(req);
    setPayVoucherNo(`PV-${new Date().getFullYear()}-${Date.now().toString().slice(-4)}`);
    setPayDate(new Date().toISOString().slice(0, 10));
    setPayAmt(String(req.remainingAmount || req.approvedAmount || req.totalAmount));
    setPayMode(req.preferredPaymentMethod || 'Bank Transfer');
    setPayAccountId(req.preferredAccountId || cashBankAccounts[0]?.id || '');
    setPayUtr('');
    setPayCheque('');
    setPayRemarks('');
  };

  const handlePostPayment = async () => {
    if (!actor || !profile || !payModalReq) return;
    const acc = cashBankAccounts.find((a) => a.id === payAccountId) ?? accounts[0];
    if (!acc) {
      onNotify('error', 'Please select a Bank or Cash account.');
      return;
    }
    setPayBusy(true);
    try {
      const res = await executeAccountsPayment(actor, profile, payModalReq, {
        requestId: payModalReq.id,
        voucherNumber: payVoucherNo,
        paymentDate: payDate,
        amount: Number(payAmt) || 0,
        paymentMode: payMode,
        account: acc,
        utrOrReference: payUtr,
        chequeNumber: payCheque,
        remarks: payRemarks,
      });
      onNotify('success', `Posted ${res.voucherNumber} → ${res.newStatus}`);
      setPayModalReq(null);
      await loadAll();
    } catch (e) {
      onNotify('error', e instanceof Error ? e.message : 'Payment execution failed.');
    } finally {
      setPayBusy(false);
    }
  };

  const handlePrintRequest = (req: PaymentRequest) => {
    openPrintPreview(
      buildPaymentRequestDocument(req, {
        branchName: lookupBranchName(branches, req.branchId),
        companyLegalName: company?.legalName || company?.name,
      }),
    );
  };

  const handlePrintVoucher = (v: PaymentVoucher) => {
    openPrintPreview(
      buildPaymentVoucherRecordDocument(v, {
        branchName: lookupBranchName(branches, v.branchId),
        companyLegalName: company?.legalName || company?.name,
      }),
    );
  };

  const handleExportCsv = () => {
    exportToCsv(
      `payment-requests-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        { key: 'RequestNumber', label: 'Request No' },
        { key: 'Date', label: 'Date' },
        { key: 'Department', label: 'Department' },
        { key: 'Kind', label: 'Kind' },
        { key: 'Type', label: 'Type' },
        { key: 'Category', label: 'Category' },
        { key: 'PayeeType', label: 'Payee Type' },
        { key: 'PayeeName', label: 'Payee Name' },
        { key: 'PO', label: 'PO No' },
        { key: 'Invoice', label: 'Invoice No' },
        { key: 'Requested', label: 'Requested (INR)' },
        { key: 'Approved', label: 'Approved (INR)' },
        { key: 'Paid', label: 'Paid (INR)' },
        { key: 'Remaining', label: 'Remaining (INR)' },
        { key: 'Priority', label: 'Priority' },
        { key: 'Status', label: 'Status' },
        { key: 'Requester', label: 'Requester' },
      ],
      filteredRequests.map((r) => ({
        RequestNumber: r.requestNumber,
        Date: r.requestDate,
        Department: r.departmentName,
        Kind: r.requestKind,
        Type: r.purchasePaymentType || r.subcategory,
        Category: r.category,
        PayeeType: r.payeeType,
        PayeeName: r.payeeName,
        PO: r.relatedPoNumber || '',
        Invoice: r.relatedInvoiceNumber || '',
        Requested: r.totalAmount,
        Approved: r.approvedAmount,
        Paid: r.paidAmount,
        Remaining: r.remainingAmount,
        Priority: r.priority,
        Status: r.status,
        Requester: r.requesterName,
      })),
    );
  };

  const handleSaveCategory = async () => {
    if (!actor) return;
    try {
      await saveExpenseCategory(actor, {
        code: catCode,
        name: catName,
        subcategories: catSubs.split(',').map((s) => s.trim()).filter(Boolean),
        defaultExpenseAccountCode: catAccCode,
        status: 'active',
      });
      setCatName('');
      setCatCode('');
      setCatSubs('');
      onNotify('success', 'Expense category saved.');
      await loadAll();
    } catch (e) {
      onNotify('error', e instanceof Error ? e.message : 'Failed to save category.');
    }
  };

  const handleSaveRule = async () => {
    if (!actor) return;
    try {
      await saveApprovalRule(actor, {
        code: ruleCode,
        branchId: ruleBranch,
        departmentName: ruleDept,
        minAmount: Number(ruleMin) || 0,
        maxAmount: Number(ruleMax) || 0,
        levelsRequired: ruleLevels,
        deptApproverRoleIds: [],
        adminApproverRoleIds: [],
        allowEmergencyBypassDept: ruleEmergencyBypass,
        blockSelfApproval: ruleBlockSelf,
        status: 'active',
      });
      setRuleCode('');
      setRuleDept('');
      setRuleBranch('');
      onNotify('success', 'Approval matrix rule saved.');
      await loadAll();
    } catch (e) {
      onNotify('error', e instanceof Error ? e.message : 'Failed to save rule.');
    }
  };

  const deptSummary = useMemo(() => {
    const map = new Map<string, { count: number; requested: number; paid: number; pending: number }>();
    for (const d of ERP_DEPARTMENTS) map.set(d, { count: 0, requested: 0, paid: 0, pending: 0 });
    for (const r of filteredRequests) {
      const cur = map.get(r.departmentName) || { count: 0, requested: 0, paid: 0, pending: 0 };
      cur.count += 1;
      cur.requested += r.totalAmount || 0;
      cur.paid += r.paidAmount || 0;
      if (['Approved', 'Sent to Accounts', 'Payment Processing', 'Partially Paid'].includes(r.status)) {
        cur.pending += r.remainingAmount || 0;
      }
      map.set(r.departmentName, cur);
    }
    return Array.from(map.entries());
  }, [filteredRequests]);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="novan-3d-surface rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4 border border-[#E5D5DA]">
        <div>
          <h1 className="text-xl font-bold text-[#3B0818] tracking-tight">
            Universal Payment Requests & Purchase Payments
          </h1>
          <p className="text-xs text-[#6E4F59] mt-0.5">
            Centralized multi-department request, approval matrix, partial payment execution, voucher printing & ledger integration.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <ThreeDButton variant="outline" onClick={handleExportCsv}>
            <Download className="w-3.5 h-3.5 mr-1.5" /> CSV
          </ThreeDButton>
          {canCreate && (
            <>
              <ThreeDButton variant="outline" onClick={() => openNewModal('PURCHASE')}>
                <FilePlus2 className="w-3.5 h-3.5 mr-1.5" /> Purchase Payment
              </ThreeDButton>
              <ThreeDButton variant="primary" onClick={() => openNewModal('EXPENSE')}>
                <IndianRupee className="w-3.5 h-3.5 mr-1.5" /> Expense Request
              </ThreeDButton>
            </>
          )}
        </div>
      </div>

      {/* Main Module Tabs */}
      <div className="flex flex-wrap gap-1.5 bg-white/80 p-1.5 rounded-2xl border border-[#E5D5DA] shadow-xs">
        {(
          [
            { id: 'dashboard', label: 'Central Dashboard' },
            { id: 'requests', label: `All Requests (${filteredRequests.length})` },
            { id: 'approvals', label: `Approval Queue (${approvalQueue.length})` },
            { id: 'accounts', label: `Accounts Payments (${kpis.paymentPending})` },
            ...(isAdmin ? [{ id: 'config', label: 'Categories & Matrix' }] : []),
          ] as Array<{ id: MainTab; label: string }>
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-all whitespace-nowrap ${
              tab === t.id
                ? 'bg-gradient-to-r from-[#5B1026] to-[#801C3A] text-[#F5E7C4] shadow-sm'
                : 'text-[#5B1026] hover:bg-[#F4ECEE]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Global Filter Bar (Dashboard & Requests) */}
      {(tab === 'dashboard' || tab === 'requests') && (
        <div className="bg-white rounded-2xl border border-[#E5D5DA] p-3.5 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5 items-end">
          <div className="col-span-2 sm:col-span-1">
            <label className="text-[10px] font-semibold text-[#6E4F59] flex items-center gap-1 mb-0.5">
              <Filter className="w-3 h-3" /> Search
            </label>
            <input
              value={fSearch}
              onChange={(e) => setFSearch(e.target.value)}
              placeholder="PR#, Payee, PO..."
              className="w-full rounded-lg border border-[#DCC8CE] px-2 py-1 text-xs"
            />
          </div>
          <div>
            <label className="text-[10px] font-semibold text-[#6E4F59] block mb-0.5">From</label>
            <input type="date" value={fFrom} onChange={(e) => setFFrom(e.target.value)} className="w-full rounded-lg border border-[#DCC8CE] px-2 py-1 text-xs" />
          </div>
          <div>
            <label className="text-[10px] font-semibold text-[#6E4F59] block mb-0.5">To</label>
            <input type="date" value={fTo} onChange={(e) => setFTo(e.target.value)} className="w-full rounded-lg border border-[#DCC8CE] px-2 py-1 text-xs" />
          </div>
          <div>
            <label className="text-[10px] font-semibold text-[#6E4F59] block mb-0.5">Department</label>
            <select value={fDept} onChange={(e) => setFDept(e.target.value)} className="w-full rounded-lg border border-[#DCC8CE] px-2 py-1 text-xs bg-white">
              <option value="">All Depts</option>
              {ERP_DEPARTMENTS.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </div>
          <div>
            <label className="text-[10px] font-semibold text-[#6E4F59] block mb-0.5">Branch</label>
            <select value={fBranch} onChange={(e) => setFBranch(e.target.value)} className="w-full rounded-lg border border-[#DCC8CE] px-2 py-1 text-xs bg-white">
              <option value="">All Branches</option>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </div>
          <div>
            <label className="text-[10px] font-semibold text-[#6E4F59] block mb-0.5">Category</label>
            <select value={fCat} onChange={(e) => setFCat(e.target.value)} className="w-full rounded-lg border border-[#DCC8CE] px-2 py-1 text-xs bg-white">
              <option value="">All Categories</option>
              <option value="Purchase Payment">Purchase Payment</option>
              {categories.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
            </select>
          </div>
          <div>
            <label className="text-[10px] font-semibold text-[#6E4F59] block mb-0.5">Status</label>
            <select value={fStatus} onChange={(e) => setFStatus(e.target.value)} className="w-full rounded-lg border border-[#DCC8CE] px-2 py-1 text-xs bg-white">
              <option value="">All Status</option>
              {Object.keys(STATUS_STYLE).map((st) => <option key={st} value={st}>{st}</option>)}
            </select>
          </div>
          <div>
            <label className="text-[10px] font-semibold text-[#6E4F59] block mb-0.5">Method</label>
            <select value={fMode} onChange={(e) => setFMode(e.target.value)} className="w-full rounded-lg border border-[#DCC8CE] px-2 py-1 text-xs bg-white">
              <option value="">All Modes</option>
              {PAYMENT_EXECUTION_MODES.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </div>
        </div>
      )}

      {loading ? (
        <div className="bg-white rounded-2xl border border-[#E5D5DA] p-10 text-center text-sm text-[#6E4F59]">
          Loading centralized payment records...
        </div>
      ) : tab === 'dashboard' ? (
        <div className="space-y-5">
          {/* 14 KPI Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {[
              { label: 'Total Requests', val: kpis.total, tone: 'text-[#3B0818]' },
              { label: 'Pending Dept Verify', val: kpis.pendingDept, tone: 'text-indigo-700' },
              { label: 'Pending Admin Approval', val: kpis.pendingAdmin, tone: 'text-amber-700' },
              { label: 'Approved / Sent to Accts', val: kpis.approved + kpis.sentToAccounts, tone: 'text-cyan-800' },
              { label: 'Payment Pending', val: kpis.paymentPending, tone: 'text-rose-700' },
              { label: 'Partially Paid', val: kpis.partiallyPaid, tone: 'text-purple-700' },
              { label: 'Paid / Completed', val: kpis.paid, tone: 'text-emerald-700' },
              { label: 'Rejected', val: kpis.rejected, tone: 'text-rose-700' },
              { label: 'Returned', val: kpis.returned, tone: 'text-orange-700' },
              { label: 'Total Requested', val: inr(kpis.totalRequestedAmt), tone: 'text-[#5B1026]', mono: true },
              { label: 'Total Approved', val: inr(kpis.totalApprovedAmt), tone: 'text-emerald-800', mono: true },
              { label: 'Total Paid', val: inr(kpis.totalPaidAmt), tone: 'text-green-800', mono: true },
              { label: 'Total Outstanding', val: inr(kpis.totalOutstandingAmt), tone: 'text-rose-800', mono: true },
            ].map((k) => (
              <div key={k.label} className="novan-3d-surface rounded-2xl p-3.5 border border-[#E5D5DA]">
                <div className="text-[10px] font-semibold uppercase tracking-wide text-[#6E4F59]">
                  {k.label}
                </div>
                <div className={`text-lg font-bold mt-1 ${k.tone} ${k.mono ? 'font-mono-tabular text-base' : ''}`}>
                  {k.val}
                </div>
              </div>
            ))}
          </div>

          {/* Per-Department Dashboards */}
          <div className="bg-white rounded-2xl border border-[#E5D5DA] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E5D5DA] flex items-center justify-between">
              <h2 className="text-sm font-bold text-[#3B0818]">Department-wise Payment Dashboard (All 11 Departments)</h2>
              <span className="text-[11px] text-[#6E4F59]">Click a department to filter requests</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 p-4">
              {deptSummary.map(([dept, stats]) => (
                <button
                  key={dept}
                  type="button"
                  onClick={() => {
                    setFDept(dept);
                    setTab('requests');
                  }}
                  className="text-left rounded-xl border border-[#E5D5DA] hover:border-[#D4AF75] bg-[#FAF6F7] hover:bg-white p-3 transition-all"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#3B0818] truncate">{dept}</span>
                    <span className="text-[11px] font-mono-tabular text-[#5B1026] bg-[#EFE3E6] px-2 py-0.5 rounded-md">
                      {stats.count}
                    </span>
                  </div>
                  <div className="mt-2 grid grid-cols-3 gap-1 text-[10px]">
                    <div>
                      <div className="text-[#6E4F59]">Requested</div>
                      <div className="font-semibold font-mono-tabular text-[#3B0818]">{inr(stats.requested)}</div>
                    </div>
                    <div>
                      <div className="text-[#6E4F59]">Paid</div>
                      <div className="font-semibold font-mono-tabular text-emerald-700">{inr(stats.paid)}</div>
                    </div>
                    <div>
                      <div className="text-[#6E4F59]">Pending</div>
                      <div className="font-semibold font-mono-tabular text-rose-700">{inr(stats.pending)}</div>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : tab === 'requests' ? (
        <RequestTable
          rows={filteredRequests}
          onView={setDetailReq}
          onEdit={(r) => {
            setEditingReq(r);
            setFormKind(r.requestKind);
            setFormOpen(true);
          }}
          onSubmitDraft={handleSubmitDraft}
          onPrint={handlePrintRequest}
          currentUid={profile?.uid || ''}
        />
      ) : tab === 'approvals' ? (
        <div className="bg-white rounded-2xl border border-[#E5D5DA] overflow-hidden">
          <div className="px-4 py-3 border-b border-[#E5D5DA] flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#3B0818] flex items-center gap-2">
              <ClipboardCheck className="w-4 h-4 text-[#801C3A]" /> Central Approval Queue
            </h2>
            <span className="text-[11px] text-[#6E4F59]">Approval forwards to Accounts — it never marks a request as Paid.</span>
          </div>
          {approvalQueue.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#6E4F59]">No requests waiting for verification or approval.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[#FAF6F7] text-[#5B1026]">
                  <tr>
                    <th className="text-left px-3 py-2.5">Request #</th>
                    <th className="text-left px-3 py-2.5">Department / Requester</th>
                    <th className="text-left px-3 py-2.5">Payee / Purpose</th>
                    <th className="text-right px-3 py-2.5">Amount</th>
                    <th className="text-left px-3 py-2.5">Status</th>
                    <th className="text-right px-3 py-2.5">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0E5E8]">
                  {approvalQueue.map((r) => {
                    const canDept = (r.status === 'Submitted' || r.status === 'Department Verification') && canApprove;
                    const canAdm = r.status === 'Pending Admin Approval' && canApprove;
                    const verifyCheck = canApprovePaymentRequest({ user: profile, request: r, action: 'DEPT_VERIFY', rules });
                    const admCheck = canApprovePaymentRequest({ user: profile, request: r, action: 'ADMIN_APPROVE', rules });
                    return (
                      <tr key={r.id} className="hover:bg-[#FAF6F7]/70">
                        <td className="px-3 py-2.5 font-semibold text-[#3B0818]">
                          {r.requestNumber}
                          <div className="text-[10px] text-[#6E4F59]">{r.requestDate} · {r.priority}</div>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="font-medium text-[#3B0818]">{r.departmentName}</div>
                          <div className="text-[10px] text-[#6E4F59]">{r.requesterName}</div>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="font-medium text-[#3B0818]">{r.payeeName}</div>
                          <div className="text-[10px] text-[#6E4F59] truncate max-w-[240px]">
                            {r.purchasePaymentType || r.category} · {r.description}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right font-bold font-mono-tabular text-[#3B0818]">
                          {inr(r.totalAmount)}
                        </td>
                        <td className="px-3 py-2.5">
                          <span className={`inline-flex px-2 py-0.5 rounded-md border text-[10px] font-semibold ${STATUS_STYLE[r.status]}`}>
                            {r.status}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap space-x-1">
                          <button type="button" onClick={() => setDetailReq(r)} className="px-2 py-1 text-[11px] rounded-md border border-[#DCC8CE] text-[#5B1026] hover:bg-[#F4ECEE]">
                            View
                          </button>
                          {canDept && (
                            <button
                              type="button"
                              disabled={!verifyCheck.allowed}
                              title={verifyCheck.reason || 'Verify Department Request'}
                              onClick={() => {
                                setActionModal({ req: r, action: 'DEPT_VERIFY' });
                                setActionComment('');
                              }}
                              className="px-2 py-1 text-[11px] rounded-md bg-indigo-600 text-white disabled:opacity-40"
                            >
                              Verify
                            </button>
                          )}
                          {(canAdm || (isAdmin && canDept)) && (
                            <button
                              type="button"
                              disabled={!admCheck.allowed}
                              title={admCheck.reason || 'Approve & Send to Accounts'}
                              onClick={() => {
                                setActionModal({ req: r, action: 'ADMIN_APPROVE' });
                                setActionApprovedAmt(String(r.totalAmount));
                                setActionComment('');
                              }}
                              className="px-2 py-1 text-[11px] rounded-md bg-emerald-600 text-white disabled:opacity-40"
                            >
                              Approve
                            </button>
                          )}
                          {canApprove && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setActionModal({ req: r, action: 'RETURN' });
                                  setActionComment('');
                                }}
                                className="px-2 py-1 text-[11px] rounded-md bg-amber-100 text-amber-800 hover:bg-amber-200"
                              >
                                <RotateCcw className="w-3 h-3 inline mr-0.5" /> Return
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setActionModal({ req: r, action: 'REJECT' });
                                  setActionComment('');
                                }}
                                className="px-2 py-1 text-[11px] rounded-md bg-rose-600 text-white hover:bg-rose-700"
                              >
                                <XCircle className="w-3 h-3 inline mr-0.5" /> Reject
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : tab === 'accounts' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-1.5">
            {(
              ['Approved', 'Due Today', 'Urgent', 'Overdue', 'Partially Paid', 'Completed', 'Rejected / Returned'] as AccountsQueueTab[]
            ).map((qt) => (
              <button
                key={qt}
                type="button"
                onClick={() => setAccountsTab(qt)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                  accountsTab === qt
                    ? 'bg-[#5B1026] text-[#F5E7C4] border-[#5B1026]'
                    : 'bg-white text-[#5B1026] border-[#E5D5DA] hover:bg-[#FAF6F7]'
                }`}
              >
                {qt}
              </button>
            ))}
          </div>

          <div className="bg-white rounded-2xl border border-[#E5D5DA] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[#FAF6F7] text-[#5B1026]">
                  <tr>
                    <th className="text-left px-3 py-2.5">Request #</th>
                    <th className="text-left px-3 py-2.5">Payee / Dept</th>
                    <th className="text-left px-3 py-2.5">Due / Priority</th>
                    <th className="text-right px-3 py-2.5">Approved</th>
                    <th className="text-right px-3 py-2.5">Paid</th>
                    <th className="text-right px-3 py-2.5">Remaining</th>
                    <th className="text-left px-3 py-2.5">Status</th>
                    <th className="text-right px-3 py-2.5">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0E5E8]">
                  {accountsQueue.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="p-8 text-center text-[#6E4F59]">
                        No payment requests in "{accountsTab}".
                      </td>
                    </tr>
                  ) : (
                    accountsQueue.map((r) => {
                      const canPay = canExecuteAccountsPayment(profile, r).allowed && canPostPay;
                      return (
                        <tr key={r.id} className="hover:bg-[#FAF6F7]/70">
                          <td className="px-3 py-2.5 font-semibold text-[#3B0818]">
                            {r.requestNumber}
                            <div className="text-[10px] text-[#6E4F59]">{r.lastVoucherNumber || r.requestDate}</div>
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="font-medium text-[#3B0818]">{r.payeeName}</div>
                            <div className="text-[10px] text-[#6E4F59]">{r.departmentName}</div>
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="font-mono-tabular text-[#3B0818]">{r.requiredPaymentDate}</div>
                            <div className="text-[10px] text-[#6E4F59]">{r.priority} · {r.preferredPaymentMethod}</div>
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono-tabular">{inr(r.approvedAmount || r.totalAmount)}</td>
                          <td className="px-3 py-2.5 text-right font-mono-tabular text-emerald-700">{inr(r.paidAmount)}</td>
                          <td className="px-3 py-2.5 text-right font-bold font-mono-tabular text-rose-700">{inr(r.remainingAmount)}</td>
                          <td className="px-3 py-2.5">
                            <span className={`inline-flex px-2 py-0.5 rounded-md border text-[10px] font-semibold ${STATUS_STYLE[r.status]}`}>
                              {r.status}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-right whitespace-nowrap space-x-1">
                            <button type="button" onClick={() => setDetailReq(r)} className="px-2 py-1 text-[11px] rounded-md border border-[#DCC8CE] text-[#5B1026]">
                              View
                            </button>
                            {canPay && (
                              <button
                                type="button"
                                onClick={() => openPayModal(r)}
                                className="px-2.5 py-1 text-[11px] rounded-md bg-gradient-to-r from-[#5B1026] to-[#801C3A] text-[#F5E7C4] font-semibold"
                              >
                                Pay
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Issued Payment Vouchers */}
          <div className="bg-white rounded-2xl border border-[#E5D5DA] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E5D5DA] text-sm font-bold text-[#3B0818]">
              Recent Payment Vouchers ({vouchers.length})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[#FAF6F7] text-[#5B1026]">
                  <tr>
                    <th className="text-left px-3 py-2">Voucher #</th>
                    <th className="text-left px-3 py-2">Date</th>
                    <th className="text-left px-3 py-2">Request #</th>
                    <th className="text-left px-3 py-2">Payee</th>
                    <th className="text-left px-3 py-2">Mode / Account</th>
                    <th className="text-right px-3 py-2">Amount</th>
                    <th className="text-right px-3 py-2">Print</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0E5E8]">
                  {vouchers.slice(0, 20).map((v) => (
                    <tr key={v.id}>
                      <td className="px-3 py-2 font-semibold font-mono-tabular text-[#3B0818]">{v.voucherNumber}</td>
                      <td className="px-3 py-2 font-mono-tabular">{v.voucherDate}</td>
                      <td className="px-3 py-2">{v.requestNumber}</td>
                      <td className="px-3 py-2">{v.payeeName}</td>
                      <td className="px-3 py-2 text-[#6E4F59]">{v.paymentMode} · {v.bankOrCashAccount}</td>
                      <td className="px-3 py-2 text-right font-bold font-mono-tabular text-emerald-800">{inr(v.amount)}</td>
                      <td className="px-3 py-2 text-right">
                        <button
                          type="button"
                          onClick={() => handlePrintVoucher(v)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[#DCC8CE] text-[11px] text-[#5B1026] hover:bg-[#F4ECEE]"
                        >
                          <Printer className="w-3 h-3" /> Voucher
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        /* Master Admin Config: Expense Categories & Approval Matrix */
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="bg-white rounded-2xl border border-[#E5D5DA] p-4 space-y-4">
            <h2 className="text-sm font-bold text-[#3B0818] flex items-center gap-2">
              <Settings2 className="w-4 h-4 text-[#801C3A]" /> Expense Categories & Subcategories
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 bg-[#FAF6F7] p-3 rounded-xl border border-[#E5D5DA]">
              <input value={catCode} onChange={(e) => setCatCode(e.target.value)} placeholder="Code (e.g. EXP-IT)" className="rounded-lg border border-[#DCC8CE] px-2.5 py-1.5 text-xs bg-white" />
              <input value={catName} onChange={(e) => setCatName(e.target.value)} placeholder="Category Name" className="rounded-lg border border-[#DCC8CE] px-2.5 py-1.5 text-xs bg-white" />
              <input value={catSubs} onChange={(e) => setCatSubs(e.target.value)} placeholder="Subcategories (comma-separated)" className="sm:col-span-2 rounded-lg border border-[#DCC8CE] px-2.5 py-1.5 text-xs bg-white" />
              <input value={catAccCode} onChange={(e) => setCatAccCode(e.target.value)} placeholder="GL Account Code (e.g. 5101)" className="rounded-lg border border-[#DCC8CE] px-2.5 py-1.5 text-xs bg-white" />
              <ThreeDButton variant="primary" onClick={() => void handleSaveCategory()}>Add / Save Category</ThreeDButton>
            </div>
            <div className="max-h-72 overflow-y-auto divide-y divide-[#F0E5E8]">
              {categories.map((c) => (
                <div key={c.id} className="py-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-[#3B0818]">{c.name}</span>
                    <span className="font-mono-tabular text-[10px] text-[#6E4F59]">{c.requestNumber} · GL {c.defaultExpenseAccountCode}</span>
                  </div>
                  <div className="text-[11px] text-[#6E4F59] mt-0.5">{c.subcategories.join(', ')}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-[#E5D5DA] p-4 space-y-4">
            <h2 className="text-sm font-bold text-[#3B0818] flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#801C3A]" /> Configurable Approval Matrix
            </h2>
            <div className="grid grid-cols-2 gap-2.5 bg-[#FAF6F7] p-3 rounded-xl border border-[#E5D5DA]">
              <input value={ruleCode} onChange={(e) => setRuleCode(e.target.value)} placeholder="Rule Code" className="rounded-lg border border-[#DCC8CE] px-2.5 py-1.5 text-xs bg-white" />
              <select value={ruleDept} onChange={(e) => setRuleDept(e.target.value)} className="rounded-lg border border-[#DCC8CE] px-2.5 py-1.5 text-xs bg-white">
                <option value="">All Departments</option>
                {ERP_DEPARTMENTS.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
              <select value={ruleBranch} onChange={(e) => setRuleBranch(e.target.value)} className="rounded-lg border border-[#DCC8CE] px-2.5 py-1.5 text-xs bg-white">
                <option value="">All Branches</option>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
              <select value={ruleLevels} onChange={(e) => setRuleLevels(Number(e.target.value) as 1 | 2)} className="rounded-lg border border-[#DCC8CE] px-2.5 py-1.5 text-xs bg-white">
                <option value={1}>1-Level (Admin Only)</option>
                <option value={2}>2-Level (Dept + Admin)</option>
              </select>
              <input type="number" value={ruleMin} onChange={(e) => setRuleMin(e.target.value)} placeholder="Min Amt ₹" className="rounded-lg border border-[#DCC8CE] px-2.5 py-1.5 text-xs bg-white" />
              <input type="number" value={ruleMax} onChange={(e) => setRuleMax(e.target.value)} placeholder="Max Amt ₹ (0=No limit)" className="rounded-lg border border-[#DCC8CE] px-2.5 py-1.5 text-xs bg-white" />
              <label className="flex items-center gap-1.5 text-[11px] text-[#4A323A]">
                <input type="checkbox" checked={ruleBlockSelf} onChange={(e) => setRuleBlockSelf(e.target.checked)} />
                Block self-approval
              </label>
              <label className="flex items-center gap-1.5 text-[11px] text-[#4A323A]">
                <input type="checkbox" checked={ruleEmergencyBypass} onChange={(e) => setRuleEmergencyBypass(e.target.checked)} />
                Critical skips Dept check
              </label>
              <div className="col-span-2 flex justify-end">
                <ThreeDButton variant="primary" onClick={() => void handleSaveRule()}>Save Approval Rule</ThreeDButton>
              </div>
            </div>
            <div className="text-[10px] text-[#6E4F59]">Active roles in company: {roles.length}</div>
            <div className="max-h-64 overflow-y-auto divide-y divide-[#F0E5E8]">
              {rules.length === 0 ? (
                <div className="py-4 text-xs text-[#6E4F59] text-center">Default 2-level workflow active (Dept Head → Admin → Accounts).</div>
              ) : (
                rules.map((rl) => (
                  <div key={rl.id} className="py-2 text-xs flex justify-between gap-2">
                    <div>
                      <div className="font-bold text-[#3B0818]">{rl.requestNumber} · {rl.departmentName || 'All Depts'}</div>
                      <div className="text-[10px] text-[#6E4F59]">
                        ₹{rl.minAmount.toLocaleString('en-IN')} – {rl.maxAmount ? `₹${rl.maxAmount.toLocaleString('en-IN')}` : 'Unlimited'} · {rl.levelsRequired} Level(s)
                        {rl.blockSelfApproval ? ' · No Self-Approval' : ''}
                      </div>
                    </div>
                    <span className="text-[10px] font-semibold text-emerald-700">{rl.status}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit Payment Request Modal */}
      {formOpen && (
        <PaymentRequestFormModal
          open={formOpen}
          onClose={() => {
            setFormOpen(false);
            setEditingReq(null);
          }}
          defaultKind={formKind}
          defaultDepartment={defaultDept}
          editing={editingReq}
          branches={branches}
          suppliers={suppliers}
          dealers={dealers}
          customers={customers}
          purchaseOrders={purchaseOrders}
          purchaseInvoices={purchaseInvoices}
          categories={categories}
          cashBankAccounts={cashBankAccounts}
          actorUid={profile?.uid || ''}
          onSave={handleSaveRequest}
        />
      )}

      {/* Request Detail Drawer/Modal with Approval Timeline & Payments */}
      {detailReq && (
        <Modal
          open={Boolean(detailReq)}
          onClose={() => setDetailReq(null)}
          title={`${detailReq.requestNumber} · ${detailReq.payeeName}`}
          maxWidthClass="max-w-3xl"
          footer={
            <>
              <ThreeDButton variant="outline" onClick={() => handlePrintRequest(detailReq)}>
                <Printer className="w-3.5 h-3.5 mr-1.5" /> Print Preview
              </ThreeDButton>
              <ThreeDButton variant="primary" onClick={() => setDetailReq(null)}>Close</ThreeDButton>
            </>
          }
        >
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-[#FAF6F7] rounded-xl p-3 border border-[#E5D5DA]">
              <div><div className="text-[10px] text-[#6E4F59]">Department</div><div className="font-semibold text-[#3B0818]">{detailReq.departmentName}</div></div>
              <div><div className="text-[10px] text-[#6E4F59]">Status</div><div className="font-semibold text-[#3B0818]">{detailReq.status}</div></div>
              <div><div className="text-[10px] text-[#6E4F59]">Total / Approved</div><div className="font-semibold font-mono-tabular">{inr(detailReq.totalAmount)} / {inr(detailReq.approvedAmount)}</div></div>
              <div><div className="text-[10px] text-[#6E4F59]">Paid / Remaining</div><div className="font-semibold font-mono-tabular text-emerald-700">{inr(detailReq.paidAmount)} / <span className="text-rose-700">{inr(detailReq.remainingAmount)}</span></div></div>
            </div>
            <div>
              <div className="font-semibold text-[#3B0818] mb-1">Description / Reason</div>
              <p className="text-[#4A323A]">{detailReq.description} {detailReq.reason ? `— ${detailReq.reason}` : ''}</p>
            </div>
            {detailReq.rejectionReason && (
              <div className="rounded-lg bg-rose-50 border border-rose-200 p-2.5 text-rose-700">
                <strong>Rejection Reason:</strong> {detailReq.rejectionReason}
              </div>
            )}
            {detailReq.returnedReason && (
              <div className="rounded-lg bg-orange-50 border border-orange-200 p-2.5 text-orange-800">
                <strong>Returned for Correction:</strong> {detailReq.returnedReason}
              </div>
            )}

            <div>
              <div className="font-semibold text-[#3B0818] mb-1 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5" /> Approval & Workflow History
              </div>
              <div className="border border-[#E5D5DA] rounded-xl divide-y divide-[#F0E5E8]">
                {approvals.filter((a) => a.requestId === detailReq.id).length === 0 ? (
                  <div className="p-3 text-[#6E4F59]">No approval actions recorded yet.</div>
                ) : (
                  approvals
                    .filter((a) => a.requestId === detailReq.id)
                    .map((a) => (
                      <div key={a.id} className="p-2.5 flex justify-between gap-2">
                        <div>
                          <span className="font-semibold text-[#3B0818]">{a.action.replace(/_/g, ' ')}</span> · {a.actorName} ({a.actorRole})
                          <div className="text-[11px] text-[#6E4F59]">{a.comment}</div>
                        </div>
                        <span className="text-[10px] font-semibold text-[#5B1026]">{a.newStatus}</span>
                      </div>
                    ))
                )}
              </div>
            </div>

            <div>
              <div className="font-semibold text-[#3B0818] mb-1 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Payment Transactions
              </div>
              <div className="border border-[#E5D5DA] rounded-xl divide-y divide-[#F0E5E8]">
                {transactions.filter((t) => t.requestId === detailReq.id).length === 0 ? (
                  <div className="p-3 text-[#6E4F59]">No payments executed yet.</div>
                ) : (
                  transactions
                    .filter((t) => t.requestId === detailReq.id)
                    .map((t) => (
                      <div key={t.id} className="p-2.5 flex justify-between items-center gap-2">
                        <div>
                          <span className="font-semibold font-mono-tabular text-[#3B0818]">{t.voucherNumber}</span> · {t.paymentDate} · {t.paymentMode}
                          <div className="text-[11px] text-[#6E4F59]">{t.accountName} {t.utrOrReference ? `· Ref: ${t.utrOrReference}` : ''}</div>
                        </div>
                        <div className="font-bold font-mono-tabular text-emerald-700">{inr(t.amount)}</div>
                      </div>
                    ))
                )}
              </div>
            </div>
          </div>
        </Modal>
      )}

      {/* Approval / Reject / Return Action Modal */}
      {actionModal && (
        <Modal
          open={Boolean(actionModal)}
          onClose={() => setActionModal(null)}
          title={`${actionModal.action.replace(/_/g, ' ')} · ${actionModal.req.requestNumber}`}
          maxWidthClass="max-w-md"
          footer={
            <>
              <ThreeDButton variant="outline" onClick={() => setActionModal(null)} disabled={actionBusy}>Cancel</ThreeDButton>
              <ThreeDButton
                variant={actionModal.action === 'REJECT' ? 'danger' : 'primary'}
                onClick={() => void handleExecuteApprovalAction()}
                loading={actionBusy}
              >
                Confirm
              </ThreeDButton>
            </>
          }
        >
          <div className="space-y-3 text-xs">
            <div className="text-[#4A323A]">
              Payee: <strong>{actionModal.req.payeeName}</strong> · Requested: <strong>{inr(actionModal.req.totalAmount)}</strong>
            </div>
            {actionModal.action === 'ADMIN_APPROVE' && (
              <div>
                <label className="block text-[11px] font-semibold text-[#5B1026] mb-1">Approved Amount (₹)</label>
                <input
                  type="number"
                  min={0}
                  max={actionModal.req.totalAmount}
                  value={actionApprovedAmt}
                  onChange={(e) => setActionApprovedAmt(e.target.value)}
                  className="w-full rounded-lg border border-[#DCC8CE] px-2.5 py-1.5 text-xs font-mono-tabular"
                />
              </div>
            )}
            <div>
              <label className="block text-[11px] font-semibold text-[#5B1026] mb-1">
                {actionModal.action === 'REJECT' || actionModal.action === 'RETURN' ? 'Reason (Required)' : 'Approval Comment (Optional)'}
              </label>
              <textarea
                rows={3}
                value={actionComment}
                onChange={(e) => setActionComment(e.target.value)}
                placeholder="Enter remarks..."
                className="w-full rounded-lg border border-[#DCC8CE] px-2.5 py-1.5 text-xs"
              />
            </div>
          </div>
        </Modal>
      )}

      {/* Accounts Execute Payment Modal (Partial / Full) */}
      {payModalReq && (
        <Modal
          open={Boolean(payModalReq)}
          onClose={() => setPayModalReq(null)}
          title={`Execute Payment · ${payModalReq.requestNumber}`}
          maxWidthClass="max-w-lg"
          footer={
            <>
              <ThreeDButton variant="outline" onClick={() => setPayModalReq(null)} disabled={payBusy}>Cancel</ThreeDButton>
              <ThreeDButton variant="primary" onClick={() => void handlePostPayment()} loading={payBusy}>
                Post Payment & Voucher
              </ThreeDButton>
            </>
          }
        >
          <div className="space-y-3 text-xs">
            <div className="rounded-xl bg-[#FAF6F7] border border-[#E5D5DA] p-3 flex justify-between">
              <div>
                <div className="font-bold text-[#3B0818]">{payModalReq.payeeName}</div>
                <div className="text-[11px] text-[#6E4F59]">{payModalReq.departmentName} · {payModalReq.category}</div>
              </div>
              <div className="text-right font-mono-tabular">
                <div className="text-[10px] text-[#6E4F59]">Remaining Balance</div>
                <div className="text-sm font-bold text-rose-700">{inr(payModalReq.remainingAmount)}</div>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-[#5B1026] mb-1">Voucher Number</label>
                <input value={payVoucherNo} onChange={(e) => setPayVoucherNo(e.target.value)} className="w-full rounded-lg border border-[#DCC8CE] px-2.5 py-1.5 text-xs font-mono-tabular" />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#5B1026] mb-1">Payment Date</label>
                <input type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} className="w-full rounded-lg border border-[#DCC8CE] px-2.5 py-1.5 text-xs" />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#5B1026] mb-1">Payment Amount (₹)</label>
                <input type="number" min={0} max={payModalReq.remainingAmount} value={payAmt} onChange={(e) => setPayAmt(e.target.value)} className="w-full rounded-lg border border-[#DCC8CE] px-2.5 py-1.5 text-xs font-mono-tabular font-bold" />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#5B1026] mb-1">Payment Mode</label>
                <select value={payMode} onChange={(e) => setPayMode(e.target.value as PaymentExecutionMode)} className="w-full rounded-lg border border-[#DCC8CE] px-2.5 py-1.5 text-xs bg-white">
                  {PAYMENT_EXECUTION_MODES.map((m) => <option key={m} value={m}>{m}</option>)}
                </select>
              </div>
              <div className="col-span-2">
                <label className="block text-[11px] font-semibold text-[#5B1026] mb-1">Bank / Cash Account</label>
                <select value={payAccountId} onChange={(e) => setPayAccountId(e.target.value)} className="w-full rounded-lg border border-[#DCC8CE] px-2.5 py-1.5 text-xs bg-white">
                  {cashBankAccounts.map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#5B1026] mb-1">UTR / Transaction ID</label>
                <input value={payUtr} onChange={(e) => setPayUtr(e.target.value)} placeholder="Unique ref to prevent duplicates" className="w-full rounded-lg border border-[#DCC8CE] px-2.5 py-1.5 text-xs font-mono-tabular" />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#5B1026] mb-1">Cheque No. (if Cheque)</label>
                <input value={payCheque} onChange={(e) => setPayCheque(e.target.value)} className="w-full rounded-lg border border-[#DCC8CE] px-2.5 py-1.5 text-xs font-mono-tabular" />
              </div>
              <div className="col-span-2">
                <label className="block text-[11px] font-semibold text-[#5B1026] mb-1">Remarks</label>
                <input value={payRemarks} onChange={(e) => setPayRemarks(e.target.value)} placeholder="Partial / final settlement remarks..." className="w-full rounded-lg border border-[#DCC8CE] px-2.5 py-1.5 text-xs" />
              </div>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};

const RequestTable: React.FC<{
  rows: PaymentRequest[];
  onView: (r: PaymentRequest) => void;
  onEdit: (r: PaymentRequest) => void;
  onSubmitDraft: (r: PaymentRequest) => void;
  onPrint: (r: PaymentRequest) => void;
  currentUid: string;
}> = ({ rows, onView, onEdit, onSubmitDraft, onPrint, currentUid }) => (
  <div className="bg-white rounded-2xl border border-[#E5D5DA] overflow-hidden">
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead className="bg-[#FAF6F7] text-[#5B1026]">
          <tr>
            <th className="text-left px-3 py-2.5">Request #</th>
            <th className="text-left px-3 py-2.5">Department / Kind</th>
            <th className="text-left px-3 py-2.5">Payee / Category</th>
            <th className="text-right px-3 py-2.5">Requested</th>
            <th className="text-right px-3 py-2.5">Paid</th>
            <th className="text-right px-3 py-2.5">Remaining</th>
            <th className="text-left px-3 py-2.5">Status</th>
            <th className="text-right px-3 py-2.5">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[#F0E5E8]">
          {rows.length === 0 ? (
            <tr>
              <td colSpan={8} className="p-8 text-center text-[#6E4F59]">
                No payment requests match the current filters.
              </td>
            </tr>
          ) : (
            rows.map((r) => (
              <tr key={r.id} className="hover:bg-[#FAF6F7]/70">
                <td className="px-3 py-2.5 font-semibold text-[#3B0818]">
                  {r.requestNumber}
                  <div className="text-[10px] text-[#6E4F59]">{r.requestDate}</div>
                </td>
                <td className="px-3 py-2.5">
                  <div className="font-medium text-[#3B0818]">{r.departmentName}</div>
                  <div className="text-[10px] text-[#6E4F59]">{r.requestKind} · {r.priority}</div>
                </td>
                <td className="px-3 py-2.5">
                  <div className="font-medium text-[#3B0818]">{r.payeeName}</div>
                  <div className="text-[10px] text-[#6E4F59]">{r.purchasePaymentType || `${r.category} / ${r.subcategory}`}</div>
                </td>
                <td className="px-3 py-2.5 text-right font-mono-tabular font-semibold">{inr(r.totalAmount)}</td>
                <td className="px-3 py-2.5 text-right font-mono-tabular text-emerald-700">{inr(r.paidAmount)}</td>
                <td className="px-3 py-2.5 text-right font-mono-tabular text-rose-700">{inr(r.remainingAmount)}</td>
                <td className="px-3 py-2.5">
                  <span className={`inline-flex px-2 py-0.5 rounded-md border text-[10px] font-semibold ${STATUS_STYLE[r.status]}`}>
                    {r.status}
                  </span>
                </td>
                <td className="px-3 py-2.5 text-right whitespace-nowrap space-x-1">
                  <button type="button" onClick={() => onView(r)} title="View Details" className="p-1.5 rounded-md border border-[#DCC8CE] text-[#5B1026] hover:bg-[#F4ECEE]">
                    <Eye className="w-3.5 h-3.5" />
                  </button>
                  <button type="button" onClick={() => onPrint(r)} title="Print Preview" className="p-1.5 rounded-md border border-[#DCC8CE] text-[#5B1026] hover:bg-[#F4ECEE]">
                    <Printer className="w-3.5 h-3.5" />
                  </button>
                  {(r.status === 'Draft' || r.status === 'Returned for Correction') && (
                    <>
                      <button type="button" onClick={() => onEdit(r)} className="px-2 py-1 rounded-md border border-[#DCC8CE] text-[11px] text-[#5B1026]">
                        Edit
                      </button>
                      {r.createdBy === currentUid || r.requesterUid === currentUid ? (
                        <button type="button" onClick={() => onSubmitDraft(r)} className="px-2 py-1 rounded-md bg-[#5B1026] text-[#F5E7C4] text-[11px]">
                          Submit
                        </button>
                      ) : null}
                    </>
                  )}
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  </div>
);
