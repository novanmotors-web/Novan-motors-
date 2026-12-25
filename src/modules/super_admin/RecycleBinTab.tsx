import React, { useMemo, useState } from 'react';
import { Lock, RefreshCw, RotateCcw, Search, Trash2 } from 'lucide-react';
import { Modal } from '../../components/common/Modal.tsx';
import { PERMANENT_DELETE_CONFIRM_PHRASE } from '../../lib/superAdmin.ts';
import type { AuditActor } from '../../services/erpService.ts';
import {
  permanentDeleteRecycleBinItem,
  restoreRecycleBinItem,
} from '../../services/superAdminService.ts';
import type { RecycleBinItem } from '../../types/erp.ts';

interface RecycleBinTabProps {
  actor: AuditActor;
  items: RecycleBinItem[];
  loading: boolean;
  onRefresh: () => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

function formatTs(ts: unknown): string {
  if (!ts) return '—';
  if (typeof ts === 'string') return ts.slice(0, 19).replace('T', ' ');
  if (typeof ts === 'object' && 'toDate' in ts && typeof (ts as { toDate: unknown }).toDate === 'function') {
    return (ts as { toDate: () => Date }).toDate().toISOString().slice(0, 19).replace('T', ' ');
  }
  return '—';
}

export const RecycleBinTab: React.FC<RecycleBinTabProps> = ({
  actor,
  items,
  loading,
  onRefresh,
  onNotify,
}) => {
  const [search, setSearch] = useState('');
  const [moduleFilter, setModuleFilter] = useState('ALL');
  const [userFilter, setUserFilter] = useState('ALL');
  const [dateFilter, setDateFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'deleted' | 'all' | 'restored' | 'permanently_deleted'>('deleted');

  const [restoreTarget, setRestoreTarget] = useState<RecycleBinItem | null>(null);
  const [restoreReason, setRestoreReason] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<RecycleBinItem | null>(null);
  const [deleteReason, setDeleteReason] = useState('');
  const [confirmPhrase, setConfirmPhrase] = useState('');
  const [busy, setBusy] = useState(false);

  const modules = useMemo(
    () => Array.from(new Set(items.map((i) => i.moduleName))).sort(),
    [items],
  );
  const users = useMemo(
    () => Array.from(new Set(items.map((i) => i.deletedByName || i.deletedByEmail))).sort(),
    [items],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (moduleFilter !== 'ALL' && item.moduleName !== moduleFilter) return false;
      if (userFilter !== 'ALL' && (item.deletedByName || item.deletedByEmail) !== userFilter) return false;
      if (dateFilter && !formatTs(item.deletedAt).startsWith(dateFilter)) return false;
      if (q) {
        const hay = `${item.recordLabel} ${item.originalDocId} ${item.moduleName} ${item.deleteReason} ${item.deletedByName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, search, moduleFilter, userFilter, dateFilter, statusFilter]);

  const handleRestore = async () => {
    if (!restoreTarget) return;
    setBusy(true);
    try {
      await restoreRecycleBinItem(actor, restoreTarget, restoreReason);
      onNotify('success', `Restored ${restoreTarget.recordLabel} to ${restoreTarget.moduleName}.`);
      setRestoreTarget(null);
      setRestoreReason('');
      onRefresh();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Restore failed.');
    } finally {
      setBusy(false);
    }
  };

  const handlePermanentDelete = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await permanentDeleteRecycleBinItem(actor, deleteTarget, confirmPhrase, deleteReason);
      onNotify('success', `Permanently deleted ${deleteTarget.recordLabel}.`);
      setDeleteTarget(null);
      setDeleteReason('');
      setConfirmPhrase('');
      onRefresh();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Permanent delete blocked.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search deleted record, ID, or reason..."
            className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-300 focus:outline-none focus:border-[#812238]"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
          className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white"
        >
          <option value="deleted">Active in Recycle Bin</option>
          <option value="restored">Restored</option>
          <option value="permanently_deleted">Permanently Deleted</option>
          <option value="all">All History</option>
        </select>
        <select
          value={moduleFilter}
          onChange={(e) => setModuleFilter(e.target.value)}
          className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white"
        >
          <option value="ALL">All Modules</option>
          {modules.map((m) => (
            <option key={m} value={m}>{m}</option>
          ))}
        </select>
        <select
          value={userFilter}
          onChange={(e) => setUserFilter(e.target.value)}
          className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white"
        >
          <option value="ALL">All Users</option>
          {users.map((u) => (
            <option key={u} value={u}>{u}</option>
          ))}
        </select>
        <input
          type="date"
          value={dateFilter}
          onChange={(e) => setDateFilter(e.target.value)}
          className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white"
        />
        <button
          type="button"
          onClick={onRefresh}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 hover:bg-slate-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#812238] text-white text-[11px] uppercase tracking-wider">
                <th className="py-2.5 px-3 font-semibold">Record</th>
                <th className="py-2.5 px-3 font-semibold">Original Module</th>
                <th className="py-2.5 px-3 font-semibold">Deleted By</th>
                <th className="py-2.5 px-3 font-semibold">Deleted At</th>
                <th className="py-2.5 px-3 font-semibold">Reason</th>
                <th className="py-2.5 px-3 font-semibold">State</th>
                <th className="py-2.5 px-3 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500">
                    {loading ? 'Loading Recycle Bin...' : 'No records match the current Recycle Bin filter.'}
                  </td>
                </tr>
              ) : (
                filtered.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-3">
                      <div className="font-semibold text-slate-900">{item.recordLabel}</div>
                      <div className="text-[11px] font-mono-tabular text-slate-500">{item.originalDocId}</div>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="text-slate-800">{item.moduleName}</div>
                      {item.isLegallyProtectedFinancial && (
                        <div className="inline-flex items-center gap-1 text-[10px] font-medium text-amber-700 mt-0.5">
                          <Lock className="w-3 h-3" />
                          Statutory Protected
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="text-slate-800">{item.deletedByName}</div>
                      <div className="text-[11px] text-slate-500">{item.deletedByEmail}</div>
                    </td>
                    <td className="py-2.5 px-3 font-mono-tabular text-slate-700 whitespace-nowrap">
                      {formatTs(item.deletedAt)}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 max-w-[220px] truncate" title={item.deleteReason}>
                      {item.deleteReason}
                    </td>
                    <td className="py-2.5 px-3">
                      <span className={`text-[11px] font-semibold ${
                        item.status === 'deleted'
                          ? 'text-red-700'
                          : item.status === 'restored'
                            ? 'text-emerald-700'
                            : 'text-slate-500'
                      }`}>
                        {item.status === 'deleted'
                          ? 'In Bin'
                          : item.status === 'restored'
                            ? 'Restored'
                            : 'Purged'}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      {item.status === 'deleted' ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setRestoreTarget(item);
                              setRestoreReason('');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                          >
                            <RotateCcw className="w-3 h-3" />
                            Restore
                          </button>
                          <button
                            type="button"
                            disabled={item.isLegallyProtectedFinancial}
                            title={
                              item.isLegallyProtectedFinancial
                                ? 'Legally required financial records cannot be permanently purged'
                                : 'Permanently delete operational record'
                            }
                            onClick={() => {
                              setDeleteTarget(item);
                              setDeleteReason('');
                              setConfirmPhrase('');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border border-red-300 bg-white text-red-700 hover:bg-red-50 disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <Trash2 className="w-3 h-3" />
                            Purge
                          </button>
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-400">Archived</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Restore Modal */}
      <Modal
        open={Boolean(restoreTarget)}
        onClose={() => setRestoreTarget(null)}
        title="Restore Deleted Record"
        subtitle={restoreTarget ? `${restoreTarget.recordLabel} (${restoreTarget.moduleName})` : ''}
        maxWidthClass="max-w-md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setRestoreTarget(null)}
              className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 text-slate-700"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleRestore()}
              className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-emerald-700 text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              {busy ? 'Restoring...' : 'Confirm Restore'}
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <p className="text-slate-600">
            This restores the original record status and logs an immutable entry in Edit History.
          </p>
          <div>
            <label className="block font-semibold text-slate-800 mb-1">Restore Reason</label>
            <input
              type="text"
              value={restoreReason}
              onChange={(e) => setRestoreReason(e.target.value)}
              placeholder="e.g., Accidentally deleted, needed for audit"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:outline-none focus:border-[#812238]"
            />
          </div>
        </div>
      </Modal>

      {/* Permanent Delete Double-Confirmation Modal */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Permanent Deletion (Irreversible)"
        subtitle={deleteTarget ? `${deleteTarget.recordLabel} · ${deleteTarget.moduleName}` : ''}
        maxWidthClass="max-w-md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setDeleteTarget(null)}
              className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 text-slate-700"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={
                busy ||
                confirmPhrase.trim().toUpperCase() !== PERMANENT_DELETE_CONFIRM_PHRASE ||
                !deleteReason.trim()
              }
              onClick={() => void handlePermanentDelete()}
              className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-red-700 text-white hover:bg-red-800 disabled:opacity-40"
            >
              {busy ? 'Purging...' : 'Permanently Delete'}
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <p className="text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">
            The operational document will be permanently removed from Firestore. Only the immutable audit trail snapshot will remain.
          </p>
          <div>
            <label className="block font-semibold text-slate-800 mb-1">
              Mandatory Reason <span className="text-red-600">*</span>
            </label>
            <input
              type="text"
              value={deleteReason}
              onChange={(e) => setDeleteReason(e.target.value)}
              placeholder="Explain why permanent purge is authorized"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:outline-none focus:border-red-600"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-800 mb-1">
              Type <span className="font-mono-tabular text-red-700">{PERMANENT_DELETE_CONFIRM_PHRASE}</span> to confirm
            </label>
            <input
              type="text"
              value={confirmPhrase}
              onChange={(e) => setConfirmPhrase(e.target.value)}
              placeholder={PERMANENT_DELETE_CONFIRM_PHRASE}
              className="w-full px-3 py-2 font-mono-tabular rounded-lg border border-slate-300 focus:outline-none focus:border-red-600"
            />
          </div>
        </div>
      </Modal>
    </div>
  );
};
