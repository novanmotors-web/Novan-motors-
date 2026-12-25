import React, { useMemo, useState } from 'react';
import { Check, RefreshCw, RotateCcw, Search, X, XCircle } from 'lucide-react';
import { Modal } from '../../components/common/Modal.tsx';
import type { AuditActor } from '../../services/erpService.ts';
import {
  superAdminOverrideApproval,
  type ApprovalQueueItem,
} from '../../services/superAdminService.ts';

interface ApprovalOverrideTabProps {
  actor: AuditActor;
  items: ApprovalQueueItem[];
  loading: boolean;
  onRefresh: () => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

export const ApprovalOverrideTab: React.FC<ApprovalOverrideTabProps> = ({
  actor,
  items,
  loading,
  onRefresh,
  onNotify,
}) => {
  const [search, setSearch] = useState('');
  const [moduleFilter, setModuleFilter] = useState('ALL');
  const [stateFilter, setStateFilter] = useState<'ALL' | 'PENDING' | 'APPROVED' | 'REJECTED_CANCELLED'>('ALL');
  const [pendingAction, setPendingAction] = useState<{
    item: ApprovalQueueItem;
    decision: 'approve' | 'reject' | 'cancel' | 'reopen';
  } | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const modules = useMemo(() => Array.from(new Set(items.map((i) => i.moduleLabel))).sort(), [items]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((it) => {
      if (moduleFilter !== 'ALL' && it.moduleLabel !== moduleFilter) return false;
      const st = it.status.toLowerCase();
      if (stateFilter === 'PENDING' && (st.includes('approved') || st.includes('confirmed') || st.includes('rejected') || st.includes('cancelled'))) {
        return false;
      }
      if (stateFilter === 'APPROVED' && !(st.includes('approved') || st.includes('confirmed') || st.includes('paid'))) {
        return false;
      }
      if (stateFilter === 'REJECTED_CANCELLED' && !(st.includes('rejected') || st.includes('cancelled'))) {
        return false;
      }
      if (q) {
        const hay = `${it.reference} ${it.partyOrDept} ${it.moduleLabel} ${it.status}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, search, moduleFilter, stateFilter]);

  const executeOverride = async () => {
    if (!pendingAction) return;
    if (!reason.trim()) {
      onNotify('error', 'Override reason is mandatory.');
      return;
    }
    setBusy(true);
    try {
      await superAdminOverrideApproval(actor, {
        item: pendingAction.item,
        decision: pendingAction.decision,
        reason: reason.trim(),
      });
      onNotify(
        'success',
        `Override applied (${pendingAction.decision.toUpperCase()}) on ${pendingAction.item.reference}.`,
      );
      setPendingAction(null);
      setReason('');
      onRefresh();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Approval override failed.');
    } finally {
      setBusy(false);
    }
  };

  const labelMap = {
    approve: 'Approve / Override Approval',
    reject: 'Reject Request',
    cancel: 'Cancel Approval',
    reopen: 'Reopen Request',
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search PO, payment request, sales order, job card..."
            className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-300 focus:outline-none focus:border-[#812238]"
          />
        </div>
        <select
          value={moduleFilter}
          onChange={(e) => setModuleFilter(e.target.value)}
          className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white"
        >
          <option value="ALL">All Approval Modules</option>
          {modules.map((m) => (
            <option key={m} value={m}>{m}</option>
          ))}
        </select>
        <select
          value={stateFilter}
          onChange={(e) => setStateFilter(e.target.value as typeof stateFilter)}
          className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white"
        >
          <option value="ALL">All States</option>
          <option value="PENDING">Pending / Draft</option>
          <option value="APPROVED">Approved / Confirmed</option>
          <option value="REJECTED_CANCELLED">Rejected / Cancelled</option>
        </select>
        <button
          type="button"
          onClick={onRefresh}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 hover:bg-slate-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#812238] text-white text-[11px] uppercase tracking-wider">
                <th className="py-2.5 px-3 font-semibold">Module</th>
                <th className="py-2.5 px-3 font-semibold">Reference</th>
                <th className="py-2.5 px-3 font-semibold">Party / Dept</th>
                <th className="py-2.5 px-3 font-semibold">Date</th>
                <th className="py-2.5 px-3 font-semibold text-right">Amount / Qty</th>
                <th className="py-2.5 px-3 font-semibold">Status</th>
                <th className="py-2.5 px-3 font-semibold text-right">Super Admin Override</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500">
                    {loading ? 'Loading cross-department approvals...' : 'No records found.'}
                  </td>
                </tr>
              ) : (
                filtered.map((item) => (
                  <tr key={`${item.collectionName}-${item.id}`} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-3 font-medium text-slate-800 whitespace-nowrap">
                      {item.moduleLabel}
                    </td>
                    <td className="py-2.5 px-3 font-mono-tabular font-semibold text-slate-900">
                      {item.reference}
                    </td>
                    <td className="py-2.5 px-3 text-slate-700 max-w-[180px] truncate">{item.partyOrDept}</td>
                    <td className="py-2.5 px-3 font-mono-tabular text-slate-600 whitespace-nowrap">
                      {item.date || '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-tabular text-slate-900 whitespace-nowrap">
                      {item.collectionName === 'stock_transfers'
                        ? `${item.amount}`
                        : `₹${item.amount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                    </td>
                    <td className="py-2.5 px-3">
                      <span className="font-semibold text-slate-800">{item.status}</span>
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setPendingAction({ item, decision: 'approve' });
                            setReason('');
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                        >
                          <Check className="w-3 h-3" />
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPendingAction({ item, decision: 'reject' });
                            setReason('');
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-red-300 bg-red-50 text-red-700 hover:bg-red-100"
                        >
                          <X className="w-3 h-3" />
                          Reject
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPendingAction({ item, decision: 'cancel' });
                            setReason('');
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
                        >
                          <XCircle className="w-3 h-3" />
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPendingAction({ item, decision: 'reopen' });
                            setReason('');
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-sky-300 bg-sky-50 text-sky-800 hover:bg-sky-100"
                        >
                          <RotateCcw className="w-3 h-3" />
                          Reopen
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Modal
        open={Boolean(pendingAction)}
        onClose={() => setPendingAction(null)}
        title={pendingAction ? labelMap[pendingAction.decision] : ''}
        subtitle={
          pendingAction
            ? `${pendingAction.item.moduleLabel} · ${pendingAction.item.reference} (current: ${pendingAction.item.status})`
            : ''
        }
        maxWidthClass="max-w-md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setPendingAction(null)}
              className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 text-slate-700"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy || !reason.trim()}
              onClick={() => void executeOverride()}
              className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-[#812238] text-white hover:bg-[#6A1B2E] disabled:opacity-40"
            >
              {busy ? 'Applying...' : 'Confirm Override'}
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <p className="text-slate-600">
            This Super Admin override bypasses ordinary department gates and writes an immutable entry to Edit History and Audit Logs.
          </p>
          <div>
            <label className="block font-semibold text-slate-800 mb-1">
              Override Reason <span className="text-red-600">*</span>
            </label>
            <textarea
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Explain why this approval decision is being overridden..."
              className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:outline-none focus:border-[#812238]"
            />
          </div>
        </div>
      </Modal>
    </div>
  );
};
