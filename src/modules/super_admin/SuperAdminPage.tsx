import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckSquare,
  Database,
  Download,
  Edit3,
  History,
  RefreshCw,
  Search,
  Settings2,
  ShieldAlert,
  Trash2,
  Users,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { isSuperAdminUser } from '../../lib/permissions.ts';
import { exportToCsv } from '../../lib/exportUtils.ts';
import { ERP_COLLECTIONS_REGISTRY, getCollectionMeta } from '../../lib/superAdmin.ts';
import { listBranches, listRoles, listUsers, listWarehouses } from '../../services/erpService.ts';
import {
  listAllCompaniesForSuperAdmin,
  listBackupSnapshots,
  listCollectionRecords,
  listFinancialYears,
  listLoginHistory,
  listRecordEditHistory,
  listRecycleBin,
  listUnifiedApprovalsForOverride,
  type ApprovalQueueItem,
  type SuperAdminManagedRecord,
} from '../../services/superAdminService.ts';
import type {
  BackupSnapshotRecord,
  Branch,
  Company,
  FinancialYearRecord,
  LoginHistoryEntry,
  RecordEditHistoryEntry,
  RecycleBinItem,
  Role,
  UserProfile,
  Warehouse,
} from '../../types/erp.ts';
import type { NavRoute } from '../../components/layout/Sidebar.tsx';
import { RecordEditorModal } from './RecordEditorModal.tsx';
import { RecycleBinTab } from './RecycleBinTab.tsx';
import { EditHistoryTab } from './EditHistoryTab.tsx';
import { ApprovalOverrideTab } from './ApprovalOverrideTab.tsx';
import { SuperAdminUsersTab } from './SuperAdminUsersTab.tsx';
import { SystemControlTab } from './SystemControlTab.tsx';

type TabKey = 'records' | 'recycle_bin' | 'approvals' | 'history' | 'users' | 'system';

interface SuperAdminPageProps {
  onNavigate: (route: NavRoute, openCreate?: boolean) => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

export const SuperAdminPage: React.FC<SuperAdminPageProps> = ({ onNavigate, onNotify }) => {
  const { actor, profile } = useAuth();
  const isAllowed = isSuperAdminUser(profile);

  const [tab, setTab] = useState<TabKey>('records');
  const [loading, setLoading] = useState(false);

  // Records Explorer state
  const [selectedCollection, setSelectedCollection] = useState<string>('sales_invoices');
  const [recordSearch, setRecordSearch] = useState('');
  const [fyFilter, setFyFilter] = useState('ALL');
  const [includeDeleted, setIncludeDeleted] = useState(false);
  const [records, setRecords] = useState<SuperAdminManagedRecord[]>([]);
  const [editingRecord, setEditingRecord] = useState<SuperAdminManagedRecord | null>(null);

  // Control Center datasets
  const [recycleBin, setRecycleBin] = useState<RecycleBinItem[]>([]);
  const [historyEntries, setHistoryEntries] = useState<RecordEditHistoryEntry[]>([]);
  const [approvals, setApprovals] = useState<ApprovalQueueItem[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [loginHistory, setLoginHistory] = useState<LoginHistoryEntry[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [financialYears, setFinancialYears] = useState<FinancialYearRecord[]>([]);
  const [backups, setBackups] = useState<BackupSnapshotRecord[]>([]);

  const loadRecords = useCallback(async () => {
    if (!actor || !isAllowed) return;
    setLoading(true);
    try {
      const list = await listCollectionRecords(actor, selectedCollection, {
        includeDeleted,
        maxRows: 300,
      });
      setRecords(list);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to load collection records.');
    } finally {
      setLoading(false);
    }
  }, [actor, isAllowed, selectedCollection, includeDeleted, onNotify]);

  const loadOverviewData = useCallback(async () => {
    if (!actor || !isAllowed) return;
    setLoading(true);
    try {
      const [bin, hist, appr, us, rl, br, wh, lh, cmps, fys, bkps] = await Promise.all([
        listRecycleBin(actor).catch(() => []),
        listRecordEditHistory(actor, 250).catch(() => []),
        listUnifiedApprovalsForOverride(actor).catch(() => []),
        listUsers(actor).catch(() => []),
        listRoles(actor).catch(() => []),
        listBranches(actor).catch(() => []),
        listWarehouses(actor).catch(() => []),
        listLoginHistory(actor, 250).catch(() => []),
        listAllCompaniesForSuperAdmin().catch(() => []),
        listFinancialYears(actor).catch(() => []),
        listBackupSnapshots(actor).catch(() => []),
      ]);
      setRecycleBin(bin);
      setHistoryEntries(hist);
      setApprovals(appr);
      setUsers(us);
      setRoles(rl);
      setBranches(br);
      setWarehouses(wh);
      setLoginHistory(lh);
      setCompanies(cmps);
      setFinancialYears(fys);
      setBackups(bkps);
    } finally {
      setLoading(false);
    }
  }, [actor, isAllowed]);

  useEffect(() => {
    void loadRecords();
  }, [loadRecords]);

  useEffect(() => {
    void loadOverviewData();
  }, [loadOverviewData]);

  const availableFys = useMemo(() => {
    const fromRecs = records.map((r) => r.financialYear).filter(Boolean);
    const fromCfg = financialYears.map((f) => f.code).filter(Boolean);
    return Array.from(new Set([...fromRecs, ...fromCfg])).sort().reverse();
  }, [records, financialYears]);

  const filteredRecords = useMemo(() => {
    const q = recordSearch.trim().toLowerCase();
    return records.filter((r) => {
      if (fyFilter !== 'ALL' && r.financialYear !== fyFilter) return false;
      if (q) {
        const hay = `${r.id} ${r.label} ${r.status} ${r.date}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [records, recordSearch, fyFilter]);

  const activeBinCount = recycleBin.filter((b) => b.status === 'deleted').length;
  const pendingApprovalCount = approvals.filter((a) => {
    const st = a.status.toLowerCase();
    return !st.includes('approved') && !st.includes('confirmed') && !st.includes('rejected') && !st.includes('cancelled') && !st.includes('paid');
  }).length;

  const groupedCollections = useMemo(() => {
    const map = new Map<string, typeof ERP_COLLECTIONS_REGISTRY>();
    for (const c of ERP_COLLECTIONS_REGISTRY) {
      const list = map.get(c.group) ?? [];
      list.push(c);
      map.set(c.group, list);
    }
    return Array.from(map.entries());
  }, []);

  if (!isAllowed || !actor) {
    return (
      <div className="bg-white border border-red-200 rounded-xl p-10 text-center max-w-xl mx-auto mt-10">
        <ShieldAlert className="w-8 h-8 text-red-700 mx-auto mb-3" />
        <h2 className="text-base font-bold text-slate-900">Super Admin Access Required</h2>
        <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
          This Unrestricted Control System is enforced by server-side security rules and is exclusively available to active, unlocked Super Admin accounts.
        </p>
      </div>
    );
  }

  const currentMeta = getCollectionMeta(selectedCollection);

  const handleExportRecordsCsv = () => {
    exportToCsv(
      `novan-${selectedCollection}-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        { key: 'id', label: 'Document ID' },
        { key: 'label', label: 'Reference / Label' },
        { key: 'date', label: 'Date' },
        { key: 'financialYear', label: 'Financial Year' },
        { key: 'status', label: 'Status' },
        { key: 'isDeleted', label: 'Soft Deleted' },
      ],
      filteredRecords.map((r) => ({
        id: r.id,
        label: r.label,
        date: r.date,
        financialYear: r.financialYear,
        status: r.status,
        isDeleted: r.isDeleted ? 'Yes' : 'No',
      })),
    );
  };

  const tabs: Array<{ key: TabKey; label: string; icon: React.ReactNode; count?: number }> = [
    { key: 'records', label: 'All Records Editor', icon: <Database className="w-3.5 h-3.5" />, count: filteredRecords.length },
    { key: 'recycle_bin', label: 'Recycle Bin', icon: <Trash2 className="w-3.5 h-3.5" />, count: activeBinCount },
    { key: 'approvals', label: 'Approval Override', icon: <CheckSquare className="w-3.5 h-3.5" />, count: pendingApprovalCount },
    { key: 'history', label: 'Edit History', icon: <History className="w-3.5 h-3.5" />, count: historyEntries.length },
    { key: 'users', label: 'Users & Logins', icon: <Users className="w-3.5 h-3.5" />, count: users.length },
    { key: 'system', label: 'Data & System', icon: <Settings2 className="w-3.5 h-3.5" /> },
  ];

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#812238]">
            NOVAN MOTORS ERP · Unrestricted Authority
          </div>
          <h1 className="text-lg font-bold text-slate-900 mt-0.5">
            Super Admin Control Panel
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Full edit, soft-delete, recycle bin restore, approval override, user access governance, and backup control. Every action is recorded immutably.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-right">
          <div className="border border-slate-200 rounded-lg px-3 py-2 bg-slate-50">
            <div className="text-[10px] uppercase text-slate-500 font-semibold">Recycle Bin</div>
            <div className="text-base font-bold font-mono-tabular text-slate-900">{activeBinCount}</div>
          </div>
          <div className="border border-slate-200 rounded-lg px-3 py-2 bg-slate-50">
            <div className="text-[10px] uppercase text-slate-500 font-semibold">Open Approvals</div>
            <div className="text-base font-bold font-mono-tabular text-[#812238]">{pendingApprovalCount}</div>
          </div>
          <div className="border border-slate-200 rounded-lg px-3 py-2 bg-slate-50">
            <div className="text-[10px] uppercase text-slate-500 font-semibold">Audit Diffs</div>
            <div className="text-base font-bold font-mono-tabular text-slate-900">{historyEntries.length}</div>
          </div>
          <div className="border border-slate-200 rounded-lg px-3 py-2 bg-slate-50">
            <div className="text-[10px] uppercase text-slate-500 font-semibold">Backups</div>
            <div className="text-base font-bold font-mono-tabular text-slate-900">{backups.length}</div>
          </div>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto border-b border-slate-200 pb-0">
        {tabs.map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setTab(item.key)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap ${
              tab === item.key
                ? 'border-[#812238] text-[#812238]'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            {item.icon}
            {item.label}
            {typeof item.count === 'number' && (
              <span className="ml-0.5 text-[10px] font-mono-tabular text-slate-500">
                ({item.count})
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Tab Body */}
      {tab === 'records' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center gap-2.5">
            <select
              value={selectedCollection}
              onChange={(e) => {
                setSelectedCollection(e.target.value);
                setFyFilter('ALL');
              }}
              className="px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 bg-white min-w-[220px]"
            >
              {groupedCollections.map(([group, list]) => (
                <optgroup key={group} label={group}>
                  {list.map((c) => (
                    <option key={c.collection} value={c.collection}>
                      {c.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>

            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={recordSearch}
                onChange={(e) => setRecordSearch(e.target.value)}
                placeholder="Search ID, reference, party, status..."
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-300 focus:outline-none focus:border-[#812238]"
              />
            </div>

            <select
              value={fyFilter}
              onChange={(e) => setFyFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white"
            >
              <option value="ALL">All Financial Years</option>
              {availableFys.map((fy) => (
                <option key={fy} value={fy}>FY {fy}</option>
              ))}
            </select>

            <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 px-2">
              <input
                type="checkbox"
                checked={includeDeleted}
                onChange={(e) => setIncludeDeleted(e.target.checked)}
              />
              Show Deleted
            </label>

            <button
              type="button"
              onClick={handleExportRecordsCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 hover:bg-slate-50"
            >
              <Download className="w-3.5 h-3.5" />
              CSV
            </button>

            <button
              type="button"
              onClick={() => void loadRecords()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 hover:bg-slate-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-[11px] text-slate-600">
              <span>
                Collection: <strong className="text-slate-900">{currentMeta?.label ?? selectedCollection}</strong> ({filteredRecords.length} record{filteredRecords.length === 1 ? '' : 's'})
              </span>
              {currentMeta?.isLegallyProtectedFinancial && (
                <span className="font-medium text-amber-800">
                  Statutory Financial Record — Soft Delete Only
                </span>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#812238] text-white text-[11px] uppercase tracking-wider">
                    <th className="py-2.5 px-3 font-semibold">Reference / Label</th>
                    <th className="py-2.5 px-3 font-semibold">Document ID</th>
                    <th className="py-2.5 px-3 font-semibold">Date</th>
                    <th className="py-2.5 px-3 font-semibold">FY</th>
                    <th className="py-2.5 px-3 font-semibold">Status</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredRecords.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-slate-500">
                        {loading ? 'Loading records...' : 'No records found in this collection.'}
                      </td>
                    </tr>
                  ) : (
                    filteredRecords.map((rec) => (
                      <tr key={rec.id} className={`hover:bg-slate-50/70 ${rec.isDeleted ? 'opacity-60' : ''}`}>
                        <td className="py-2.5 px-3 font-semibold text-slate-900">
                          {rec.label}
                          {rec.isDeleted && (
                            <span className="ml-2 text-[10px] font-bold text-red-700 uppercase">Deleted</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-mono-tabular text-[11px] text-slate-600">{rec.id}</td>
                        <td className="py-2.5 px-3 font-mono-tabular text-slate-700 whitespace-nowrap">
                          {rec.date || '—'}
                        </td>
                        <td className="py-2.5 px-3 font-mono-tabular text-slate-700">
                          {rec.financialYear || '—'}
                        </td>
                        <td className="py-2.5 px-3 font-medium text-slate-800">{rec.status || '—'}</td>
                        <td className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => setEditingRecord(rec)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded border border-[#812238]/40 text-[#812238] hover:bg-[#812238]/5"
                          >
                            <Edit3 className="w-3 h-3" />
                            Edit / Override
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'recycle_bin' && (
        <RecycleBinTab
          actor={actor}
          items={recycleBin}
          loading={loading}
          onRefresh={() => {
            void loadOverviewData();
            void loadRecords();
          }}
          onNotify={onNotify}
        />
      )}

      {tab === 'approvals' && (
        <ApprovalOverrideTab
          actor={actor}
          items={approvals}
          loading={loading}
          onRefresh={() => void loadOverviewData()}
          onNotify={onNotify}
        />
      )}

      {tab === 'history' && (
        <EditHistoryTab
          entries={historyEntries}
          loading={loading}
          onRefresh={() => void loadOverviewData()}
        />
      )}

      {tab === 'users' && (
        <SuperAdminUsersTab
          actor={actor}
          users={users}
          roles={roles}
          branches={branches}
          warehouses={warehouses}
          loginHistory={loginHistory}
          loading={loading}
          onRefresh={() => void loadOverviewData()}
          onNavigate={onNavigate}
          onNotify={onNotify}
        />
      )}

      {tab === 'system' && (
        <SystemControlTab
          actor={actor}
          companies={companies}
          branches={branches}
          financialYears={financialYears}
          backups={backups}
          loading={loading}
          onRefresh={() => void loadOverviewData()}
          onNavigate={onNavigate}
          onNotify={onNotify}
        />
      )}

      <RecordEditorModal
        open={Boolean(editingRecord)}
        actor={actor}
        record={editingRecord}
        onClose={() => setEditingRecord(null)}
        onSaved={() => {
          void loadRecords();
          void loadOverviewData();
        }}
        onNotify={onNotify}
      />
    </div>
  );
};
