import React, { useRef, useState } from 'react';
import {
  Building2,
  CalendarRange,
  DatabaseBackup,
  Download,
  FileText,
  GitBranch,
  Plus,
  RefreshCw,
  Settings,
  Upload,
  Wallet,
} from 'lucide-react';
import { Modal } from '../../components/common/Modal.tsx';
import type { AuditActor } from '../../services/erpService.ts';
import {
  exportFullDatabaseBackup,
  restoreBackupCollections,
  saveCompanyBySuperAdmin,
  saveFinancialYear,
  type BackupPayloadFile,
} from '../../services/superAdminService.ts';
import type {
  BackupSnapshotRecord,
  Branch,
  Company,
  FinancialYearRecord,
} from '../../types/erp.ts';
import type { NavRoute } from '../../components/layout/Sidebar.tsx';

interface SystemControlTabProps {
  actor: AuditActor;
  companies: Company[];
  branches: Branch[];
  financialYears: FinancialYearRecord[];
  backups: BackupSnapshotRecord[];
  loading: boolean;
  onRefresh: () => void;
  onNavigate: (route: NavRoute) => void;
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

export const SystemControlTab: React.FC<SystemControlTabProps> = ({
  actor,
  companies,
  branches,
  financialYears,
  backups,
  loading,
  onRefresh,
  onNavigate,
  onNotify,
}) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [backingUp, setBackingUp] = useState(false);
  const [backupNotes, setBackupNotes] = useState('');

  const [restorePreview, setRestorePreview] = useState<BackupPayloadFile | null>(null);
  const [selectedCols, setSelectedCols] = useState<string[]>([]);
  const [restoreReason, setRestoreReason] = useState('');
  const [restoring, setRestoring] = useState(false);

  // Financial year modal
  const [fyModalOpen, setFyModalOpen] = useState(false);
  const [fyDraft, setFyDraft] = useState<{
    id?: string;
    code: string;
    label: string;
    startDate: string;
    endDate: string;
    status: FinancialYearRecord['status'];
    isCurrent: boolean;
    allowOrdinaryEdits: boolean;
    notes: string;
    reason: string;
  }>({
    code: '2026-27',
    label: 'FY 2026-27',
    startDate: '2026-04-01',
    endDate: '2027-03-31',
    status: 'open',
    isCurrent: true,
    allowOrdinaryEdits: true,
    notes: '',
    reason: '',
  });

  // Company modal
  const [companyModalOpen, setCompanyModalOpen] = useState(false);
  const [companyDraft, setCompanyDraft] = useState<{
    id?: string;
    name: string;
    legalName: string;
    gstin: string;
    state: string;
    phone: string;
    email: string;
    country: string;
    currency: string;
    status: 'active' | 'inactive';
    reason: string;
  }>({
    name: '',
    legalName: '',
    gstin: '',
    state: '',
    phone: '',
    email: '',
    country: 'India',
    currency: 'INR',
    status: 'active',
    reason: '',
  });

  const handleDownloadBackup = async () => {
    setBackingUp(true);
    try {
      const { file, snapshot } = await exportFullDatabaseBackup(actor, 'manual_export', backupNotes);
      const blob = new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `novan-erp-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setBackupNotes('');
      onNotify('success', `Backup exported (${snapshot.totalRecords} records, ${snapshot.checksum}).`);
      onRefresh();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Backup export failed.');
    } finally {
      setBackingUp(false);
    }
  };

  const handleFileSelected = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as BackupPayloadFile;
      if (!parsed?.data || parsed?.meta?.app !== 'NOVAN_MOTORS_ERP') {
        onNotify('error', 'Selected file is not a valid NOVAN MOTORS ERP backup JSON.');
        return;
      }
      const cols = Object.keys(parsed.data).filter(
        (k) =>
          Array.isArray(parsed.data[k]) &&
          parsed.data[k].length > 0 &&
          !['audit_logs', 'record_edit_history', 'login_history', 'backup_snapshots', 'users'].includes(k),
      );
      setRestorePreview(parsed);
      setSelectedCols(cols);
      setRestoreReason('');
    } catch {
      onNotify('error', 'Could not parse backup JSON file.');
    }
  };

  const handleRestore = async () => {
    if (!restorePreview) return;
    if (!restoreReason.trim()) {
      onNotify('error', 'Please enter a restore reason.');
      return;
    }
    setRestoring(true);
    try {
      const res = await restoreBackupCollections(actor, restorePreview, selectedCols, restoreReason.trim());
      onNotify(
        'success',
        `Restored ${res.restoredCount} records. Pre-restore safety snapshot saved (${res.safetyBackupId}).`,
      );
      setRestorePreview(null);
      onRefresh();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Restore failed.');
    } finally {
      setRestoring(false);
    }
  };

  const handleSaveFy = async () => {
    try {
      await saveFinancialYear(actor, fyDraft, fyDraft.reason || 'Financial year update');
      onNotify('success', `Saved Financial Year ${fyDraft.code}.`);
      setFyModalOpen(false);
      onRefresh();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not save financial year.');
    }
  };

  const handleSaveCompany = async () => {
    if (!companyDraft.name.trim()) {
      onNotify('error', 'Company name is required.');
      return;
    }
    try {
      await saveCompanyBySuperAdmin(
        actor,
        {
          name: companyDraft.name.trim(),
          legalName: companyDraft.legalName.trim(),
          gstin: companyDraft.gstin.trim(),
          state: companyDraft.state.trim(),
          phone: companyDraft.phone.trim(),
          email: companyDraft.email.trim(),
          country: companyDraft.country.trim() || 'India',
          currency: companyDraft.currency.trim() || 'INR',
          status: companyDraft.status,
        },
        companyDraft.id,
        companyDraft.reason || 'Super Admin company configuration update',
      );
      onNotify('success', `Saved company ${companyDraft.name}.`);
      setCompanyModalOpen(false);
      onRefresh();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to save company.');
    }
  };

  return (
    <div className="space-y-5">
      {/* Quick Shortcuts to Global Configuration Modules */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: 'Company & Branding', desc: 'Logo, GSTIN, Bank & Signatory', route: 'company' as NavRoute, icon: Building2 },
          { label: 'Branches & Warehouses', desc: `${branches.length} operational branch(es)`, route: 'branches' as NavRoute, icon: GitBranch },
          { label: 'Global Doc Design & Numbering', desc: 'Invoice/Challan themes & formats', route: 'settings' as NavRoute, icon: Settings },
          { label: 'GST & Accounts Ledgers', desc: 'COA, Journals, Costing & Tax', route: 'accounts' as NavRoute, icon: Wallet },
        ].map((card) => (
          <button
            key={card.label}
            type="button"
            onClick={() => onNavigate(card.route)}
            className="text-left bg-white border border-slate-200 hover:border-[#812238] rounded-xl p-4 transition-colors"
          >
            <card.icon className="w-4 h-4 text-[#812238] mb-2" />
            <div className="text-xs font-semibold text-slate-900">{card.label}</div>
            <div className="text-[11px] text-slate-500 mt-0.5">{card.desc}</div>
          </button>
        ))}
      </div>

      {/* Backup & Restore Center */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <DatabaseBackup className="w-4 h-4 text-[#812238]" />
              Database Backup &amp; Selective Restore
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Every restore automatically saves a pre-restore safety snapshot before updating Firestore. Audit logs and user accounts are never overwritten by restores.
            </p>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 hover:bg-slate-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <input
            type="text"
            value={backupNotes}
            onChange={(e) => setBackupNotes(e.target.value)}
            placeholder="Optional backup note (e.g., Pre-FY closing snapshot)"
            className="flex-1 min-w-[220px] px-3 py-1.5 text-xs rounded-lg border border-slate-300"
          />
          <button
            type="button"
            disabled={backingUp}
            onClick={() => void handleDownloadBackup()}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold rounded-lg bg-[#812238] text-white hover:bg-[#6A1B2E] disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            {backingUp ? 'Exporting...' : 'Export Full Backup (JSON)'}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json"
            className="hidden"
            onChange={(e) => {
              void handleFileSelected(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 bg-white hover:bg-slate-50"
          >
            <Upload className="w-3.5 h-3.5" />
            Restore from Backup JSON
          </button>
          <button
            type="button"
            onClick={() => onNavigate('reports')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 bg-white hover:bg-slate-50"
          >
            <FileText className="w-3.5 h-3.5" />
            Export Excel / PDF Reports
          </button>
        </div>

        <div className="overflow-x-auto border border-slate-200 rounded-lg">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase text-slate-600">
                <th className="py-2 px-3">Date</th>
                <th className="py-2 px-3">Type</th>
                <th className="py-2 px-3">Records</th>
                <th className="py-2 px-3">Checksum</th>
                <th className="py-2 px-3">Created By</th>
                <th className="py-2 px-3">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {backups.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-slate-500">
                    No backup snapshots recorded yet.
                  </td>
                </tr>
              ) : (
                backups.map((b) => (
                  <tr key={b.id}>
                    <td className="py-2 px-3 font-mono-tabular whitespace-nowrap">{formatTs(b.createdAt)}</td>
                    <td className="py-2 px-3 font-semibold text-slate-800">{b.snapshotType}</td>
                    <td className="py-2 px-3 font-mono-tabular">{b.totalRecords}</td>
                    <td className="py-2 px-3 font-mono-tabular text-[11px] text-slate-600">{b.checksum}</td>
                    <td className="py-2 px-3">{b.createdByName}</td>
                    <td className="py-2 px-3 text-slate-600">{b.notes || '—'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Financial Years Management */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <CalendarRange className="w-4 h-4 text-[#812238]" />
            Financial Years (Old &amp; Current Year Access)
          </h3>
          <button
            type="button"
            onClick={() => {
              setFyDraft({
                code: '2026-27',
                label: 'FY 2026-27',
                startDate: '2026-04-01',
                endDate: '2027-03-31',
                status: 'open',
                isCurrent: true,
                allowOrdinaryEdits: true,
                notes: '',
                reason: '',
              });
              setFyModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#812238] text-white hover:bg-[#6A1B2E]"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Financial Year
          </button>
        </div>

        <div className="overflow-x-auto border border-slate-200 rounded-lg">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase text-slate-600">
                <th className="py-2 px-3">Code</th>
                <th className="py-2 px-3">Period</th>
                <th className="py-2 px-3">Status</th>
                <th className="py-2 px-3">Backdated Edit</th>
                <th className="py-2 px-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {financialYears.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-slate-500">
                    No financial years configured yet. Add FY 2025-26 / FY 2026-27 to manage year locking.
                  </td>
                </tr>
              ) : (
                financialYears.map((fy) => (
                  <tr key={fy.id}>
                    <td className="py-2 px-3 font-mono-tabular font-semibold text-slate-900">{fy.code}</td>
                    <td className="py-2 px-3 font-mono-tabular text-slate-600">
                      {fy.startDate} → {fy.endDate}
                    </td>
                    <td className="py-2 px-3 font-semibold">{fy.status}</td>
                    <td className="py-2 px-3">{fy.allowOrdinaryEdits ? 'Allowed' : 'Restricted'}</td>
                    <td className="py-2 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setFyDraft({
                            id: fy.id,
                            code: fy.code,
                            label: fy.label,
                            startDate: fy.startDate,
                            endDate: fy.endDate,
                            status: fy.status,
                            isCurrent: fy.isCurrent,
                            allowOrdinaryEdits: fy.allowOrdinaryEdits,
                            notes: fy.notes ?? '',
                            reason: '',
                          });
                          setFyModalOpen(true);
                        }}
                        className="px-2.5 py-1 text-[11px] rounded border border-slate-300 hover:bg-slate-50"
                      >
                        Manage
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Companies Management */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <Building2 className="w-4 h-4 text-[#812238]" />
            Companies Master ({companies.length})
          </h3>
          <button
            type="button"
            onClick={() => {
              setCompanyDraft({
                name: '',
                legalName: '',
                gstin: '',
                state: '',
                phone: '',
                email: '',
                country: 'India',
                currency: 'INR',
                status: 'active',
                reason: '',
              });
              setCompanyModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 hover:bg-slate-50"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Company
          </button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {companies.map((c) => (
            <div key={c.id} className="border border-slate-200 rounded-lg p-3 flex items-start justify-between gap-2 text-xs">
              <div>
                <div className="font-semibold text-slate-900">{c.name}</div>
                <div className="text-slate-500">{c.legalName || c.id}</div>
                <div className="font-mono-tabular text-[11px] text-slate-600 mt-1">
                  GSTIN: {c.gstin || 'Not set'} · {c.currency} · {c.status}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setCompanyDraft({
                    id: c.id,
                    name: c.name,
                    legalName: c.legalName || '',
                    gstin: c.gstin || '',
                    state: c.state || '',
                    phone: c.phone || '',
                    email: c.email || '',
                    country: c.country || 'India',
                    currency: c.currency || 'INR',
                    status: c.status,
                    reason: '',
                  });
                  setCompanyModalOpen(true);
                }}
                className="px-2.5 py-1 text-[11px] rounded border border-slate-300 hover:bg-slate-50"
              >
                Edit
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Restore Backup Modal */}
      <Modal
        open={Boolean(restorePreview)}
        onClose={() => setRestorePreview(null)}
        title="Restore Backup Data (Auto Safety Backup Enabled)"
        subtitle={
          restorePreview
            ? `Exported: ${restorePreview.meta.exportedAt} · ${restorePreview.meta.totalRecords} total records · ${restorePreview.meta.checksum}`
            : ''
        }
        maxWidthClass="max-w-lg"
        footer={
          <>
            <button
              type="button"
              onClick={() => setRestorePreview(null)}
              className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 text-slate-700"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={restoring || selectedCols.length === 0 || !restoreReason.trim()}
              onClick={() => void handleRestore()}
              className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-[#812238] text-white hover:bg-[#6A1B2E] disabled:opacity-40"
            >
              {restoring ? 'Restoring...' : `Restore ${selectedCols.length} Collection(s)`}
            </button>
          </>
        }
      >
        {restorePreview && (
          <div className="space-y-3 text-xs">
            <p className="text-slate-600">
              Select collections to restore via merge. A fresh pre-restore backup snapshot is automatically generated first.
            </p>
            <div className="border border-slate-200 rounded-lg max-h-52 overflow-y-auto divide-y divide-slate-100">
              {Object.entries(restorePreview.data)
                .filter(
                  ([k, arr]) =>
                    Array.isArray(arr) &&
                    arr.length > 0 &&
                    !['audit_logs', 'record_edit_history', 'login_history', 'backup_snapshots', 'users'].includes(k),
                )
                .map(([col, arr]) => (
                  <label key={col} className="flex items-center justify-between px-3 py-2 hover:bg-slate-50">
                    <span className="inline-flex items-center gap-2 font-medium text-slate-800">
                      <input
                        type="checkbox"
                        checked={selectedCols.includes(col)}
                        onChange={() =>
                          setSelectedCols((prev) =>
                            prev.includes(col) ? prev.filter((x) => x !== col) : [...prev, col],
                          )
                        }
                      />
                      {col}
                    </span>
                    <span className="font-mono-tabular text-slate-500">{arr.length} record(s)</span>
                  </label>
                ))}
            </div>
            <div>
              <label className="block font-semibold text-slate-800 mb-1">
                Mandatory Restore Reason <span className="text-red-600">*</span>
              </label>
              <input
                value={restoreReason}
                onChange={(e) => setRestoreReason(e.target.value)}
                placeholder="Reason for restoring backup data..."
                className="w-full px-3 py-2 rounded-lg border border-slate-300"
              />
            </div>
          </div>
        )}
      </Modal>

      {/* Financial Year Modal */}
      <Modal
        open={fyModalOpen}
        onClose={() => setFyModalOpen(false)}
        title={fyDraft.id ? `Manage Financial Year · ${fyDraft.code}` : 'Add Financial Year'}
        maxWidthClass="max-w-md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setFyModalOpen(false)}
              className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 text-slate-700"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleSaveFy()}
              className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-[#812238] text-white"
            >
              Save FY
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Code</label>
              <input
                value={fyDraft.code}
                onChange={(e) => setFyDraft({ ...fyDraft, code: e.target.value })}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 font-mono-tabular"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Status</label>
              <select
                value={fyDraft.status}
                onChange={(e) => setFyDraft({ ...fyDraft, status: e.target.value as FinancialYearRecord['status'] })}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
              >
                <option value="open">open</option>
                <option value="locked">locked</option>
                <option value="closed">closed</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Start Date</label>
              <input
                type="date"
                value={fyDraft.startDate}
                onChange={(e) => setFyDraft({ ...fyDraft, startDate: e.target.value })}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">End Date</label>
              <input
                type="date"
                value={fyDraft.endDate}
                onChange={(e) => setFyDraft({ ...fyDraft, endDate: e.target.value })}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300"
              />
            </div>
          </div>
          <div className="flex flex-wrap gap-4">
            <label className="inline-flex items-center gap-2 font-medium text-slate-800">
              <input
                type="checkbox"
                checked={fyDraft.allowOrdinaryEdits}
                onChange={(e) => setFyDraft({ ...fyDraft, allowOrdinaryEdits: e.target.checked })}
              />
              Allow ordinary department edits
            </label>
            <label className="inline-flex items-center gap-2 font-medium text-slate-800">
              <input
                type="checkbox"
                checked={fyDraft.isCurrent}
                onChange={(e) => setFyDraft({ ...fyDraft, isCurrent: e.target.checked })}
              />
              Current FY
            </label>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Audit Note</label>
            <input
              value={fyDraft.reason}
              onChange={(e) => setFyDraft({ ...fyDraft, reason: e.target.value })}
              placeholder="Optional note..."
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300"
            />
          </div>
        </div>
      </Modal>

      {/* Company Modal */}
      <Modal
        open={companyModalOpen}
        onClose={() => setCompanyModalOpen(false)}
        title={companyDraft.id ? `Edit Company · ${companyDraft.name}` : 'Add Company'}
        maxWidthClass="max-w-md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setCompanyModalOpen(false)}
              className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 text-slate-700"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleSaveCompany()}
              className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-[#812238] text-white"
            >
              Save Company
            </button>
          </>
        }
      >
        <div className="space-y-2.5 text-xs">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Company Name *</label>
            <input
              value={companyDraft.name}
              onChange={(e) => setCompanyDraft({ ...companyDraft, name: e.target.value })}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Legal Name</label>
            <input
              value={companyDraft.legalName}
              onChange={(e) => setCompanyDraft({ ...companyDraft, legalName: e.target.value })}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300"
            />
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">GSTIN</label>
              <input
                value={companyDraft.gstin}
                onChange={(e) => setCompanyDraft({ ...companyDraft, gstin: e.target.value })}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 font-mono-tabular"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">State</label>
              <input
                value={companyDraft.state}
                onChange={(e) => setCompanyDraft({ ...companyDraft, state: e.target.value })}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Phone</label>
              <input
                value={companyDraft.phone}
                onChange={(e) => setCompanyDraft({ ...companyDraft, phone: e.target.value })}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Status</label>
              <select
                value={companyDraft.status}
                onChange={(e) => setCompanyDraft({ ...companyDraft, status: e.target.value as 'active' | 'inactive' })}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
              >
                <option value="active">active</option>
                <option value="inactive">inactive</option>
              </select>
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
};
