import React, { useMemo, useState } from 'react';
import { Download, Eye, RefreshCw, Search } from 'lucide-react';
import { Modal } from '../../components/common/Modal.tsx';
import { exportToCsv } from '../../lib/exportUtils.ts';
import type { RecordEditHistoryEntry } from '../../types/erp.ts';

interface EditHistoryTabProps {
  entries: RecordEditHistoryEntry[];
  loading: boolean;
  onRefresh: () => void;
}

function formatTs(ts: unknown): string {
  if (!ts) return '—';
  if (typeof ts === 'string') return ts.slice(0, 19).replace('T', ' ');
  if (typeof ts === 'object' && 'toDate' in ts && typeof (ts as { toDate: unknown }).toDate === 'function') {
    return (ts as { toDate: () => Date }).toDate().toISOString().slice(0, 19).replace('T', ' ');
  }
  return '—';
}

function stringifyVal(val: unknown): string {
  if (val === null || val === undefined) return 'null';
  if (typeof val === 'string') return val;
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  try {
    return JSON.stringify(val);
  } catch {
    return String(val);
  }
}

export const EditHistoryTab: React.FC<EditHistoryTabProps> = ({
  entries,
  loading,
  onRefresh,
}) => {
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('ALL');
  const [collectionFilter, setCollectionFilter] = useState('ALL');
  const [selected, setSelected] = useState<RecordEditHistoryEntry | null>(null);

  const actions = useMemo(() => Array.from(new Set(entries.map((e) => e.action))).sort(), [entries]);
  const collections = useMemo(
    () => Array.from(new Set(entries.map((e) => e.collectionName))).sort(),
    [entries],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries.filter((e) => {
      if (actionFilter !== 'ALL' && e.action !== actionFilter) return false;
      if (collectionFilter !== 'ALL' && e.collectionName !== collectionFilter) return false;
      if (q) {
        const hay = `${e.recordLabel} ${e.recordId} ${e.collectionName} ${e.editedByName} ${e.editedByEmail} ${e.reason}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [entries, search, actionFilter, collectionFilter]);

  const handleExport = () => {
    exportToCsv(
      `novan-super-admin-edit-history-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        { key: 'timestamp', label: 'Timestamp' },
        { key: 'action', label: 'Action' },
        { key: 'collectionName', label: 'Collection' },
        { key: 'recordLabel', label: 'Record' },
        { key: 'recordId', label: 'Record ID' },
        { key: 'editedBy', label: 'Edited By' },
        { key: 'changedCount', label: 'Changed Fields' },
        { key: 'reason', label: 'Reason' },
        { key: 'clientDeviceInfo', label: 'Device Info' },
      ],
      filtered.map((e) => ({
        timestamp: formatTs(e.createdAt),
        action: e.action,
        collectionName: e.collectionName,
        recordLabel: e.recordLabel,
        recordId: e.recordId,
        editedBy: `${e.editedByName} (${e.editedByEmail})`,
        changedCount: e.changedFields?.length ?? 0,
        reason: e.reason,
        clientDeviceInfo: e.clientDeviceInfo || '',
      })),
    );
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
            placeholder="Search record, ID, user, or reason..."
            className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-300 focus:outline-none focus:border-[#812238]"
          />
        </div>
        <select
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value)}
          className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white"
        >
          <option value="ALL">All Actions</option>
          {actions.map((a) => (
            <option key={a} value={a}>{a}</option>
          ))}
        </select>
        <select
          value={collectionFilter}
          onChange={(e) => setCollectionFilter(e.target.value)}
          className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white"
        >
          <option value="ALL">All Collections</option>
          {collections.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <button
          type="button"
          onClick={handleExport}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 hover:bg-slate-50"
        >
          <Download className="w-3.5 h-3.5" />
          Export CSV
        </button>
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
                <th className="py-2.5 px-3 font-semibold">Date &amp; Time</th>
                <th className="py-2.5 px-3 font-semibold">Action</th>
                <th className="py-2.5 px-3 font-semibold">Module / Record</th>
                <th className="py-2.5 px-3 font-semibold">Edited By</th>
                <th className="py-2.5 px-3 font-semibold">Changes</th>
                <th className="py-2.5 px-3 font-semibold">Reason</th>
                <th className="py-2.5 px-3 font-semibold text-right">Compare</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500">
                    {loading ? 'Loading immutable edit history...' : 'No edit history records found.'}
                  </td>
                </tr>
              ) : (
                filtered.map((entry) => (
                  <tr key={entry.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-3 font-mono-tabular text-slate-700 whitespace-nowrap">
                      {formatTs(entry.createdAt)}
                    </td>
                    <td className="py-2.5 px-3 font-semibold text-[#812238] whitespace-nowrap">
                      {entry.action}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-semibold text-slate-900">{entry.recordLabel}</div>
                      <div className="text-[11px] text-slate-500 font-mono-tabular">
                        {entry.collectionName} · {entry.recordId}
                      </div>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="text-slate-800">{entry.editedByName}</div>
                      <div className="text-[11px] text-slate-500">{entry.editedByEmail}</div>
                    </td>
                    <td className="py-2.5 px-3 font-mono-tabular text-slate-700">
                      {entry.changedFields?.length ?? 0} field(s)
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 max-w-[240px] truncate" title={entry.reason}>
                      {entry.reason}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => setSelected(entry)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border border-slate-300 hover:bg-slate-50"
                      >
                        <Eye className="w-3 h-3" />
                        Diff
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Side-by-side Old vs New Comparison Modal */}
      <Modal
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected ? `Edit Comparison · ${selected.action}` : ''}
        subtitle={selected ? `${selected.collectionName} / ${selected.recordId} · ${formatTs(selected.createdAt)}` : ''}
        maxWidthClass="max-w-4xl"
      >
        {selected && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 p-3 rounded-lg bg-slate-50 border border-slate-200">
              <div>
                <div className="text-[10px] uppercase text-slate-500 font-semibold">Edited By</div>
                <div className="font-semibold text-slate-900">{selected.editedByName}</div>
                <div className="text-slate-500">{selected.editedByEmail}</div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-slate-500 font-semibold">Reason</div>
                <div className="text-slate-800">{selected.reason}</div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-slate-500 font-semibold">Device / Browser</div>
                <div className="text-slate-700 font-mono-tabular text-[11px]">
                  {selected.clientDeviceInfo || 'Unavailable'}
                </div>
              </div>
            </div>

            <div className="border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-3 py-2 bg-slate-100 border-b border-slate-200 font-semibold text-slate-800">
                Field-by-Field Changes ({selected.changedFields?.length ?? 0})
              </div>
              <div className="max-h-56 overflow-y-auto divide-y divide-slate-100">
                {(selected.changedFields ?? []).length === 0 ? (
                  <div className="p-4 text-center text-slate-500">No field diff captured.</div>
                ) : (
                  (selected.changedFields ?? []).map((f) => (
                    <div key={f.field} className="grid grid-cols-12 gap-2 px-3 py-2 font-mono-tabular text-[11px]">
                      <div className="col-span-3 font-semibold text-slate-800 break-all">{f.field}</div>
                      <div className="col-span-4 text-red-700 bg-red-50/70 p-1.5 rounded break-all">
                        {stringifyVal(f.oldValue)}
                      </div>
                      <div className="col-span-5 text-emerald-800 bg-emerald-50/70 p-1.5 rounded break-all">
                        {stringifyVal(f.newValue)}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <div className="text-[11px] font-semibold text-red-700 mb-1">Original Snapshot</div>
                <pre className="p-2.5 rounded-lg bg-slate-950 text-red-200 text-[10px] font-mono-tabular max-h-56 overflow-auto">
                  {JSON.stringify(selected.oldValue, null, 2)}
                </pre>
              </div>
              <div>
                <div className="text-[11px] font-semibold text-emerald-700 mb-1">Updated Snapshot</div>
                <pre className="p-2.5 rounded-lg bg-slate-950 text-emerald-200 text-[10px] font-mono-tabular max-h-56 overflow-auto">
                  {JSON.stringify(selected.newValue, null, 2)}
                </pre>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
