import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Eye,
  History,
  RefreshCw,
  ShieldCheck,
  Users,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { usePrintPreview } from '../../context/PrintPreviewContext.tsx';
import { extractFriendlyError } from '../../lib/firebase.ts';
import {
  buildApprovalQueueItems,
  type ApprovalQueueCategory,
  type UnifiedApprovalItem,
} from '../../lib/integrationRules.ts';
import { hasPermission } from '../../lib/permissions.ts';
import { formatInr } from '../../lib/validators.ts';
import { listUserInvites, listUsers } from '../../services/erpService.ts';
import { listServiceJobs } from '../../services/dispatchServiceWarrantyService.ts';
import {
  approveOrRejectPurchaseOrder,
  approveOrRejectSalesDiscount,
  approveOrRejectServiceBill,
  listRepairReplacementRequests,
  processRepairReplacementApproval,
} from '../../services/integrationService.ts';
import {
  listApprovalRules,
  listPaymentRequests,
  processPaymentApprovalAction,
} from '../../services/paymentRequestService.ts';
import {
  listGrns,
  listPurchaseOrders,
  listStockTransfers,
} from '../../services/procurementInventoryService.ts';
import { listExpenses, listSalesOrders } from '../../services/salesFinanceService.ts';
import {
  buildPaymentRequestDocument,
  buildPurchaseOrderDocument,
  buildSalesOrderDocument,
  buildServiceDocument,
} from '../../utils/printAdapters.ts';
import type {
  ExpenseRecord,
  GrnRecord,
  PaymentApprovalRule,
  PaymentRequest,
  PurchaseOrder,
  RepairReplacementRequest,
  SalesOrder,
  ServiceJob,
  StockTransfer,
  UserInvite,
  UserProfile,
} from '../../types/erp.ts';
import type { NavRoute } from '../../components/layout/Sidebar.tsx';
import { ThreeDButton } from '../../components/3d/ThreeDButton.tsx';
import { ThreeDDashboardCard } from '../../components/3d/ThreeDDashboardCard.tsx';
import { DataTable, type TableColumn } from '../../components/common/DataTable.tsx';
import { Modal } from '../../components/common/Modal.tsx';
import { PrintButton } from '../../components/common/PrintButton.tsx';
import { PrintHeader } from '../../components/common/PrintHeader.tsx';
import { StatusBadge } from '../../components/common/StatusBadge.tsx';

interface ApprovalCentrePageProps {
  onNavigate: (route: NavRoute) => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

const CATEGORY_META: Record<ApprovalQueueCategory, { label: string; route: NavRoute }> = {
  purchase_orders: { label: 'Purchase Orders', route: 'purchase' },
  payment_requests: { label: 'Payment Requests', route: 'payment_requests' },
  sales_discounts: { label: 'Sales Discounts', route: 'sales' },
  service_bills: { label: 'Service Bills', route: 'service' },
  repair_replacements: { label: 'Repair & Replacements', route: 'service' },
  grns: { label: 'GRNs', route: 'grn' },
  expenses: { label: 'Expenses', route: 'expenses' },
  transfers: { label: 'Stock Transfers', route: 'transfers' },
  user_invites: { label: 'User Invites', route: 'users' },
};

const INLINE_ACTION_CATEGORIES: ApprovalQueueCategory[] = [
  'purchase_orders',
  'payment_requests',
  'sales_discounts',
  'service_bills',
  'repair_replacements',
];

interface HistoryRow {
  id: string;
  module: string;
  reference: string;
  action: string;
  byName: string;
  remarks: string;
  timestamp: string;
}

export const ApprovalCentrePage: React.FC<ApprovalCentrePageProps> = ({
  onNavigate,
  onNotify,
}) => {
  const { actor, profile, company } = useAuth();
  const { openPrintPreview } = usePrintPreview();
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'pending' | 'history'>('pending');
  const [filterCat, setFilterCat] = useState<'ALL' | ApprovalQueueCategory>('ALL');

  const [grns, setGrns] = useState<GrnRecord[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);
  const [pos, setPos] = useState<PurchaseOrder[]>([]);
  const [transfers, setTransfers] = useState<StockTransfer[]>([]);
  const [invites, setInvites] = useState<UserInvite[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [paymentRequests, setPaymentRequests] = useState<PaymentRequest[]>([]);
  const [paymentRules, setPaymentRules] = useState<PaymentApprovalRule[]>([]);
  const [salesOrders, setSalesOrders] = useState<SalesOrder[]>([]);
  const [serviceJobs, setServiceJobs] = useState<ServiceJob[]>([]);
  const [repairRequests, setRepairRequests] = useState<RepairReplacementRequest[]>([]);

  const [decisionTarget, setDecisionTarget] = useState<{
    item: UnifiedApprovalItem;
    decision: 'APPROVED' | 'REJECTED';
  } | null>(null);
  const [remarks, setRemarks] = useState('');
  const [processing, setProcessing] = useState(false);

  const loadApprovals = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    try {
      const canViewPurchase = hasPermission(profile, 'purchase', 'view') || profile?.isAdmin;
      const canViewSales = hasPermission(profile, 'sales', 'view') || profile?.isAdmin;
      const canViewService = hasPermission(profile, 'service', 'view') || profile?.isAdmin;
      const canViewPayments =
        hasPermission(profile, 'payment_requests', 'view') ||
        hasPermission(profile, 'accounts', 'view') ||
        profile?.isAdmin;

      const [
        g,
        ex,
        poList,
        trf,
        inv,
        usr,
        prList,
        prRules,
        soList,
        sjList,
        rrList,
      ] = await Promise.all([
        hasPermission(profile, 'grn', 'view') || profile?.isAdmin
          ? listGrns(actor).catch(() => [])
          : Promise.resolve([]),
        hasPermission(profile, 'expenses', 'view') || profile?.isAdmin
          ? listExpenses(actor).catch(() => [])
          : Promise.resolve([]),
        canViewPurchase ? listPurchaseOrders(actor).catch(() => []) : Promise.resolve([]),
        hasPermission(profile, 'transfers', 'view') || profile?.isAdmin
          ? listStockTransfers(actor).catch(() => [])
          : Promise.resolve([]),
        hasPermission(profile, 'users', 'view') || profile?.isAdmin
          ? listUserInvites(actor).catch(() => [])
          : Promise.resolve([]),
        hasPermission(profile, 'users', 'view') || profile?.isAdmin
          ? listUsers(actor).catch(() => [])
          : Promise.resolve([]),
        canViewPayments ? listPaymentRequests(actor).catch(() => []) : Promise.resolve([]),
        canViewPayments ? listApprovalRules(actor).catch(() => []) : Promise.resolve([]),
        canViewSales ? listSalesOrders(actor).catch(() => []) : Promise.resolve([]),
        canViewService ? listServiceJobs(actor).catch(() => []) : Promise.resolve([]),
        canViewService
          ? listRepairReplacementRequests(actor).catch(() => [])
          : Promise.resolve([]),
      ]);

      setGrns(g);
      setExpenses(ex);
      setPos(poList);
      setTransfers(trf);
      setInvites(inv);
      setUsers(usr);
      setPaymentRequests(prList);
      setPaymentRules(prRules);
      setSalesOrders(soList);
      setServiceJobs(sjList);
      setRepairRequests(rrList);
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setLoading(false);
    }
  }, [actor, profile, onNotify]);

  useEffect(() => {
    void loadApprovals();
  }, [loadApprovals]);

  const items = useMemo(
    () =>
      buildApprovalQueueItems({
        pos,
        paymentRequests,
        salesOrders,
        serviceJobs,
        repairRequests,
        grns,
        expenses,
        transfers,
        invites,
      }),
    [pos, paymentRequests, salesOrders, serviceJobs, repairRequests, grns, expenses, transfers, invites],
  );

  const filteredItems = useMemo(
    () => (filterCat === 'ALL' ? items : items.filter((r) => r.category === filterCat)),
    [items, filterCat],
  );

  const historyRows = useMemo<HistoryRow[]>(() => {
    const out: HistoryRow[] = [];
    pos.forEach((po) =>
      (po.approvalHistory ?? []).forEach((h, i) =>
        out.push({
          id: `po-${po.id}-${i}`,
          module: 'Purchase Order',
          reference: po.poNumber,
          action: h.action,
          byName: h.byName,
          remarks: h.remarks,
          timestamp: h.timestamp,
        }),
      ),
    );
    salesOrders.forEach((so) =>
      (so.approvalHistory ?? []).forEach((h, i) =>
        out.push({
          id: `so-${so.id}-${i}`,
          module: 'Sales Discount',
          reference: so.orderNumber,
          action: h.action,
          byName: h.byName,
          remarks: h.remarks,
          timestamp: h.timestamp,
        }),
      ),
    );
    serviceJobs.forEach((job) =>
      (job.approvalHistory ?? []).forEach((h, i) =>
        out.push({
          id: `sj-${job.id}-${i}`,
          module: 'Service Bill',
          reference: job.jobCardNumber,
          action: h.action,
          byName: h.byName,
          remarks: h.remarks,
          timestamp: h.timestamp,
        }),
      ),
    );
    repairRequests.forEach((req) =>
      (req.approvalHistory ?? []).forEach((h, i) =>
        out.push({
          id: `rr-${req.id}-${i}`,
          module: 'Repair / Replacement',
          reference: req.requestNumber,
          action: h.action,
          byName: h.byName,
          remarks: h.remarks,
          timestamp: h.timestamp,
        }),
      ),
    );
    return out.sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''));
  }, [pos, salesOrders, serviceJobs, repairRequests]);

  const activeApprovers = useMemo(
    () =>
      users.filter(
        (u) =>
          u.status === 'active' &&
          (u.isAdmin ||
            u.modulePermissions?.grn?.approve ||
            u.modulePermissions?.expenses?.approve ||
            u.modulePermissions?.purchase?.approve ||
            u.modulePermissions?.sales?.approve ||
            u.modulePermissions?.service?.approve ||
            u.modulePermissions?.payment_requests?.approve),
      ),
    [users],
  );

  const canActOnItem = useCallback(
    (item: UnifiedApprovalItem): boolean => {
      if (profile?.isAdmin) return true;
      switch (item.category) {
        case 'purchase_orders':
          return hasPermission(profile, 'purchase', 'approve');
        case 'payment_requests':
          return (
            hasPermission(profile, 'payment_requests', 'approve') ||
            hasPermission(profile, 'accounts', 'approve')
          );
        case 'sales_discounts':
          return hasPermission(profile, 'sales', 'approve');
        case 'service_bills':
          return (
            hasPermission(profile, 'service', 'approve') ||
            hasPermission(profile, 'accounts', 'approve')
          );
        case 'repair_replacements':
          return (
            hasPermission(profile, 'service', 'approve') ||
            hasPermission(profile, 'inventory', 'approve')
          );
        default:
          return false;
      }
    },
    [profile],
  );

  const handlePreviewDocument = useCallback(
    (item: UnifiedApprovalItem) => {
      const legalName = company?.legalName || company?.name || 'NOVAN MOTORS';
      if (item.category === 'purchase_orders') {
        openPrintPreview(
          buildPurchaseOrderDocument(item.raw as PurchaseOrder, { companyLegalName: legalName }),
        );
      } else if (item.category === 'sales_discounts') {
        openPrintPreview(
          buildSalesOrderDocument(item.raw as SalesOrder, { companyLegalName: legalName }),
        );
      } else if (item.category === 'service_bills') {
        openPrintPreview(
          buildServiceDocument(item.raw as ServiceJob, 'job_card', { companyLegalName: legalName }),
        );
      } else if (item.category === 'payment_requests') {
        openPrintPreview(
          buildPaymentRequestDocument(item.raw as PaymentRequest, { companyLegalName: legalName }),
        );
      }
    },
    [company, openPrintPreview],
  );

  const handleSubmitDecision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actor || !profile || !decisionTarget) return;
    const { item, decision } = decisionTarget;
    if (decision === 'REJECTED' && !remarks.trim()) {
      onNotify('error', 'Please enter remarks explaining the rejection.');
      return;
    }

    setProcessing(true);
    try {
      switch (item.category) {
        case 'purchase_orders':
          await approveOrRejectPurchaseOrder(actor, item.raw as PurchaseOrder, decision, remarks);
          break;
        case 'payment_requests': {
          const pr = item.raw as PaymentRequest;
          const action =
            decision === 'REJECTED'
              ? 'REJECT'
              : pr.status === 'Submitted' && pr.approvalLevelRequired > 1 && !profile.isAdmin
                ? 'DEPT_VERIFY'
                : 'ADMIN_APPROVE';
          await processPaymentApprovalAction(
            actor,
            profile,
            pr,
            action,
            remarks.trim() || `${decision} from Central HQ Approval Centre`,
            paymentRules,
          );
          break;
        }
        case 'sales_discounts':
          await approveOrRejectSalesDiscount(actor, item.raw as SalesOrder, decision, remarks);
          break;
        case 'service_bills':
          await approveOrRejectServiceBill(actor, item.raw as ServiceJob, decision, remarks);
          break;
        case 'repair_replacements':
          await processRepairReplacementApproval(
            actor,
            item.raw as RepairReplacementRequest,
            decision,
            remarks,
          );
          break;
        default:
          break;
      }
      onNotify(
        'success',
        `${CATEGORY_META[item.category].label}: ${item.reference} ${decision === 'APPROVED' ? 'approved' : 'rejected'}.`,
      );
      setDecisionTarget(null);
      setRemarks('');
      await loadApprovals();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setProcessing(false);
    }
  };

  const canPreviewCategory = (cat: ApprovalQueueCategory) =>
    cat === 'purchase_orders' ||
    cat === 'sales_discounts' ||
    cat === 'service_bills' ||
    cat === 'payment_requests';

  const columns: TableColumn<UnifiedApprovalItem>[] = [
    {
      key: 'ref',
      header: 'Reference',
      render: (r) => (
        <div>
          <div className="font-mono-tabular font-semibold text-[#3B0818]">{r.reference}</div>
          <div className="text-[11px] text-[#6E4F59]">
            {CATEGORY_META[r.category].label} · {r.department}
          </div>
        </div>
      ),
    },
    {
      key: 'title',
      header: 'Details',
      render: (r) => <span className="text-xs text-[#2E1A21]">{r.partyOrTitle}</span>,
    },
    {
      key: 'date',
      header: 'Date',
      render: (r) => <span className="font-mono-tabular text-xs text-[#6E4F59]">{r.date || '—'}</span>,
    },
    {
      key: 'amount',
      header: 'Value',
      align: 'right',
      render: (r) => (
        <span className="font-mono-tabular text-xs font-semibold text-[#5B1026]">
          {r.amount > 0 ? formatInr(r.amount) : '—'}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => <StatusBadge status="pending" label={r.status} />,
    },
    {
      key: 'actions',
      header: 'Action',
      align: 'right',
      hideOnPrint: true,
      render: (r) => {
        const inline = INLINE_ACTION_CATEGORIES.includes(r.category) && canActOnItem(r);
        return (
          <div className="flex items-center justify-end gap-1.5 flex-wrap">
            {canPreviewCategory(r.category) && (
              <button
                type="button"
                title="View Document"
                onClick={() => handlePreviewDocument(r)}
                className="p-1.5 rounded-lg border border-[#E5D5DA] text-[#5B1026] hover:bg-[#FAF3F5] transition-colors"
              >
                <Eye className="w-3.5 h-3.5" />
              </button>
            )}
            {inline ? (
              <>
                <ThreeDButton
                  size="sm"
                  variant="gold"
                  onClick={() => {
                    setRemarks('');
                    setDecisionTarget({ item: r, decision: 'APPROVED' });
                  }}
                  icon={<CheckCircle2 className="w-3.5 h-3.5" />}
                >
                  Approve
                </ThreeDButton>
                <ThreeDButton
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setRemarks('');
                    setDecisionTarget({ item: r, decision: 'REJECTED' });
                  }}
                  icon={<XCircle className="w-3.5 h-3.5 text-rose-700" />}
                >
                  Reject
                </ThreeDButton>
              </>
            ) : (
              <ThreeDButton
                size="sm"
                variant="primary"
                onClick={() => onNavigate(CATEGORY_META[r.category].route)}
                icon={<ArrowRight className="w-3.5 h-3.5" />}
              >
                Review
              </ThreeDButton>
            )}
          </div>
        );
      },
    },
  ];

  const historyColumns: TableColumn<HistoryRow>[] = [
    {
      key: 'ref',
      header: 'Reference',
      render: (h) => (
        <div>
          <div className="font-mono-tabular font-semibold text-[#3B0818]">{h.reference}</div>
          <div className="text-[11px] text-[#6E4F59]">{h.module}</div>
        </div>
      ),
    },
    {
      key: 'action',
      header: 'Decision',
      render: (h) => (
        <StatusBadge
          status={h.action === 'APPROVED' ? 'active' : h.action === 'REJECTED' ? 'inactive' : 'pending'}
          label={h.action}
        />
      ),
    },
    {
      key: 'by',
      header: 'Action By',
      render: (h) => <span className="text-xs text-[#2E1A21]">{h.byName}</span>,
    },
    {
      key: 'remarks',
      header: 'Remarks',
      render: (h) => <span className="text-xs text-[#5E424C]">{h.remarks || '—'}</span>,
    },
    {
      key: 'time',
      header: 'Timestamp',
      render: (h) => (
        <span className="font-mono-tabular text-[11px] text-[#6E4F59]">
          {h.timestamp ? new Date(h.timestamp).toLocaleString('en-IN') : '—'}
        </span>
      ),
    },
  ];

  const categories: Array<'ALL' | ApprovalQueueCategory> = [
    'ALL',
    'purchase_orders',
    'payment_requests',
    'sales_discounts',
    'service_bills',
    'repair_replacements',
    'grns',
    'expenses',
    'transfers',
    'user_invites',
  ];

  const countByCat = (cat: ApprovalQueueCategory) =>
    items.filter((i) => i.category === cat).length;

  return (
    <div id="print-approval-centre" className="space-y-6">
      <PrintHeader
        title="Central HQ Approval Centre"
        subtitle={`${items.length} pending approvals across 9 operational queues`}
      />

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#5B1026] to-[#801C3A] text-[#EAD2A2] flex items-center justify-center shadow-lg shrink-0">
            <ClipboardCheck className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-[#3B0818]">Central HQ Approval Centre</h1>
            <p className="text-xs text-[#6E4F59] mt-0.5">
              Unified queue for Purchase Orders, Payment Requests, Sales Discounts, Service Bills, Repair/Replacement, GRNs, Expenses, Stock Transfers & User Invites
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <PrintButton
            targetId="print-approval-centre"
            documentTitle="NOVAN-Approval-Centre"
            label="Print Queue"
            orientation="landscape"
            onNotify={onNotify}
          />
          <ThreeDButton
            variant="outline"
            icon={<RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />}
            onClick={() => void loadApprovals()}
          >
            Refresh
          </ThreeDButton>
        </div>
      </div>

      {/* Summary 3D Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <ThreeDDashboardCard tone="maroon" onClick={() => setFilterCat('ALL')}>
          <div className="text-xs text-[#EAD2A2]/90">Total Pending</div>
          <div className="text-2xl font-bold font-mono-tabular mt-1.5">{items.length}</div>
        </ThreeDDashboardCard>
        <ThreeDDashboardCard tone="gold" onClick={() => setFilterCat('purchase_orders')}>
          <div className="text-xs text-[#5B4016]">POs & Payment Requests</div>
          <div className="text-2xl font-bold font-mono-tabular text-[#3B0818] mt-1.5">
            {countByCat('purchase_orders') + countByCat('payment_requests')}
          </div>
        </ThreeDDashboardCard>
        <ThreeDDashboardCard onClick={() => setFilterCat('sales_discounts')}>
          <div className="text-xs text-[#6E4F59]">Sales / Service / Repairs</div>
          <div className="text-2xl font-bold font-mono-tabular text-[#5B1026] mt-1.5">
            {countByCat('sales_discounts') +
              countByCat('service_bills') +
              countByCat('repair_replacements')}
          </div>
        </ThreeDDashboardCard>
        <ThreeDDashboardCard
          onClick={() => hasPermission(profile, 'users', 'view') && onNavigate('users')}
        >
          <div className="text-xs text-[#6E4F59]">Active Approvers</div>
          <div className="text-2xl font-bold font-mono-tabular text-[#5B1026] mt-1.5">
            {activeApprovers.length}
          </div>
        </ThreeDDashboardCard>
      </div>

      {/* View Switcher: Pending Queue vs Approval History */}
      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <div className="flex items-center gap-1.5 bg-[#EFE8EB] p-1 rounded-xl w-fit">
          <button
            type="button"
            onClick={() => setActiveTab('pending')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-all flex items-center gap-1.5 ${
              activeTab === 'pending'
                ? 'bg-gradient-to-r from-[#5B1026] to-[#801C3A] text-white shadow-sm'
                : 'text-[#5E424C] hover:text-[#3B0818]'
            }`}
          >
            <ClipboardCheck className="w-3.5 h-3.5" />
            Pending Queue ({items.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-all flex items-center gap-1.5 ${
              activeTab === 'history'
                ? 'bg-gradient-to-r from-[#5B1026] to-[#801C3A] text-white shadow-sm'
                : 'text-[#5E424C] hover:text-[#3B0818]'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            Approval History ({historyRows.length})
          </button>
        </div>
      </div>

      {activeTab === 'pending' ? (
        <>
          <div className="flex flex-wrap items-center gap-1.5 bg-[#EFE8EB] p-1 rounded-xl no-print">
            {categories.map((cat) => {
              const count = cat === 'ALL' ? items.length : countByCat(cat);
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setFilterCat(cat)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-all whitespace-nowrap ${
                    filterCat === cat
                      ? 'bg-gradient-to-r from-[#5B1026] to-[#801C3A] text-white shadow-sm'
                      : 'text-[#5E424C] hover:text-[#3B0818]'
                  }`}
                >
                  {cat === 'ALL' ? 'All Pending' : CATEGORY_META[cat].label}{' '}
                  <span className="opacity-80 font-mono-tabular">({count})</span>
                </button>
              );
            })}
          </div>

          <DataTable
            data={filteredItems}
            columns={columns}
            keyExtractor={(r) => `${r.category}-${r.id}`}
            loading={loading}
            searchPlaceholder="Search reference, party, department, or status..."
            searchFilter={(r, q) =>
              [r.reference, r.partyOrTitle, r.department, CATEGORY_META[r.category].label, r.status]
                .join(' ')
                .toLowerCase()
                .includes(q)
            }
            emptyTitle="No pending approvals"
            emptyDescription="All authorized department queues are up to date."
          />
        </>
      ) : (
        <DataTable
          data={historyRows}
          columns={historyColumns}
          keyExtractor={(h) => h.id}
          loading={loading}
          searchPlaceholder="Search history by reference, module, approver, or remarks..."
          searchFilter={(h, q) =>
            [h.reference, h.module, h.action, h.byName, h.remarks]
              .join(' ')
              .toLowerCase()
              .includes(q)
          }
          emptyTitle="No approval history yet"
          emptyDescription="Completed PO, Sales Discount, Service Bill, and Repair/Replacement decisions will appear here."
        />
      )}

      {hasPermission(profile, 'users', 'view') && (
        <ThreeDDashboardCard tiltEnabled={false}>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#801C3A]" />
              <h2 className="text-sm font-bold text-[#3B0818]">Authorized Active Approvers</h2>
            </div>
            <ThreeDButton
              variant="outline"
              size="sm"
              icon={<Users className="w-3.5 h-3.5" />}
              onClick={() => onNavigate('users')}
            >
              Manage Users & Roles
            </ThreeDButton>
          </div>
          {activeApprovers.length === 0 ? (
            <p className="text-xs text-[#6E4F59]">
              No active approvers loaded. Ensure active users hold admin or module approve permissions.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
              {activeApprovers.map((u) => (
                <div
                  key={u.uid}
                  className="border border-[#E8DCE0] rounded-xl p-3 bg-[#FAF8F9] flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-[#3B0818] truncate">{u.displayName}</div>
                    <div className="text-[11px] text-[#6E4F59] truncate font-mono-tabular">
                      {u.loginUserId ? `@${u.loginUserId} · ` : ''}
                      {u.email}
                    </div>
                  </div>
                  <StatusBadge status="active" label={u.isAdmin ? 'Admin' : 'Approver'} />
                </div>
              ))}
            </div>
          )}
        </ThreeDDashboardCard>
      )}

      {/* Decision Remarks Modal */}
      <Modal
        open={Boolean(decisionTarget)}
        onClose={() => {
          if (!processing) {
            setDecisionTarget(null);
            setRemarks('');
          }
        }}
        title={
          decisionTarget
            ? `${decisionTarget.decision === 'APPROVED' ? 'Approve' : 'Reject'} ${CATEGORY_META[decisionTarget.item.category].label}`
            : ''
        }
        subtitle={
          decisionTarget
            ? `${decisionTarget.item.reference} — ${decisionTarget.item.partyOrTitle}`
            : undefined
        }
        maxWidthClass="max-w-md"
      >
        <form onSubmit={(e) => void handleSubmitDecision(e)} className="space-y-4">
          {decisionTarget && decisionTarget.item.amount > 0 && (
            <div className="p-3 rounded-xl bg-[#FAF3F5] border border-[#E8DCE0] flex items-center justify-between text-xs">
              <span className="text-[#6E4F59]">Document Value</span>
              <span className="font-mono-tabular font-bold text-[#5B1026]">
                {formatInr(decisionTarget.item.amount)}
              </span>
            </div>
          )}

          {decisionTarget?.item.category === 'repair_replacements' &&
            decisionTarget.decision === 'APPROVED' && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                Approving this request will deduct the spare part from central stock and append the claim to the linked warranty record.
              </div>
            )}

          <div>
            <label className="block text-xs font-semibold text-[#3B0818] mb-1">
              Remarks {decisionTarget?.decision === 'REJECTED' ? '(Required)' : '(Optional)'}
            </label>
            <textarea
              rows={3}
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              required={decisionTarget?.decision === 'REJECTED'}
              placeholder={
                decisionTarget?.decision === 'APPROVED'
                  ? 'Add approval note or conditions...'
                  : 'Explain why this document is rejected...'
              }
              className="w-full px-3 py-2 text-xs rounded-xl border border-[#D9C7CE] bg-white focus:outline-none focus:ring-2 focus:ring-[#D4AF75]/50"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <ThreeDButton
              type="button"
              variant="outline"
              disabled={processing}
              onClick={() => {
                setDecisionTarget(null);
                setRemarks('');
              }}
            >
              Cancel
            </ThreeDButton>
            <ThreeDButton
              type="submit"
              variant={decisionTarget?.decision === 'APPROVED' ? 'gold' : 'primary'}
              disabled={processing}
            >
              {processing
                ? 'Processing...'
                : decisionTarget?.decision === 'APPROVED'
                  ? 'Confirm Approval'
                  : 'Confirm Rejection'}
            </ThreeDButton>
          </div>
        </form>
      </Modal>
    </div>
  );
};
