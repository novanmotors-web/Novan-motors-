import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { PrintButton } from '../../components/common/PrintButton.tsx';
import { PrintHeader } from '../../components/common/PrintHeader.tsx';
import { Download, Eye, Printer, RefreshCw } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { extractFriendlyError } from '../../lib/firebase.ts';
import { hasPermission } from '../../lib/permissions.ts';
import { exportToCsv } from '../../lib/exportUtils.ts';
import { formatTimestamp } from '../../lib/validators.ts';
import { listAuditLogs, recordAuditEvent } from '../../services/erpService.ts';
import type { AuditLog } from '../../types/erp.ts';
import { DataTable, type TableColumn } from '../../components/common/DataTable.tsx';
import { Modal } from '../../components/common/Modal.tsx';
import { StatusBadge } from '../../components/common/StatusBadge.tsx';

interface AuditLogsPageProps {
  onNotify: (type: 'success' | 'error', text: string) => void;
}

export const AuditLogsPage: React.FC<AuditLogsPageProps> = ({ onNotify }) => {
  const { actor, profile } = useAuth();
  const canExport = hasPermission(profile, 'audit_logs', 'export');
  const canPrint = hasPermission(profile, 'audit_logs', 'print');

  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [moduleFilter, setModuleFilter] = useState('all');
  const [actionFilter, setActionFilter] = useState('all');
  const [viewingLog, setViewingLog] = useState<AuditLog | null>(null);

  const loadData = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    try {
      const rows = await listAuditLogs(actor, 200);
      setLogs(rows);
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setLoading(false);
    }
  }, [actor, onNotify]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filtered = useMemo(() => {
    return logs.filter((l) => {
      if (moduleFilter !== 'all' && l.module !== moduleFilter) return false;
      if (actionFilter !== 'all' && l.action !== actionFilter) return false;
      return true;
    });
  }, [logs, moduleFilter, actionFilter]);

  const handleExport = async () => {
    exportToCsv(
      'novan-motors-audit-logs.csv',
      [
        { key: 'module', label: 'Module' },
        { key: 'action', label: 'Action' },
        { key: 'entityType', label: 'Entity Type' },
        { key: 'entityLabel', label: 'Record' },
        { key: 'summary', label: 'Summary' },
        { key: 'userName', label: 'User' },
        { key: 'userEmail', label: 'Email' },
        { key: 'status', label: 'Status' },
      ],
      filtered as unknown as Record<string, unknown>[],
    );
    if (actor) {
      await recordAuditEvent(actor, {
        module: 'audit_logs',
        action: 'EXPORT',
        entityType: 'AuditLog',
        summary: `Exported ${filtered.length} audit log records to CSV`,
      });
    }
  };

  const columns: TableColumn<AuditLog>[] = [
    {
      key: 'timestamp',
      header: 'Timestamp',
      render: (l) => (
        <span className="font-mono-tabular text-xs text-slate-600 whitespace-nowrap">
          {formatTimestamp(l.createdAt)}
        </span>
      ),
    },
    {
      key: 'actor',
      header: 'User',
      render: (l) => (
        <div>
          <div className="font-medium text-slate-900 text-xs">
            {l.userName || l.userEmail}
          </div>
          <div className="text-[11px] text-slate-500 font-mono-tabular">
            {l.userEmail}
          </div>
        </div>
      ),
    },
    {
      key: 'module',
      header: 'Module / Action',
      render: (l) => (
        <div className="text-xs">
          <span className="font-semibold text-slate-800 uppercase">{l.module}</span>
          <span className="mx-1.5 text-slate-300">·</span>
          <span className="font-mono-tabular text-[#7A0C1B] font-medium">{l.action}</span>
        </div>
      ),
    },
    {
      key: 'summary',
      header: 'Activity Summary',
      render: (l) => (
        <div className="text-xs text-slate-700 max-w-md">
          <p>{l.summary}</p>
          {l.entityLabel && (
            <p className="text-[11px] text-slate-500 font-mono-tabular mt-0.5">
              {l.entityType}: {l.entityLabel}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Result',
      render: (l) => <StatusBadge status={l.status} />,
    },
    {
      key: 'details',
      header: 'Details',
      align: 'right',
      render: (l) => (
        <button
          type="button"
          onClick={() => setViewingLog(l)}
          title="Inspect Log Entry"
          className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md no-print"
        >
          <Eye className="w-4 h-4" />
        </button>
      ),
    },
  ];

  return (
    <div id="print-audit-logs" className="space-y-5">
      <PrintHeader title="Audit Logs & Security Trail" subtitle="System Activity & Compliance Record" />
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Audit Logs & Security Trail</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Immutable record of sign-ins, master changes, permission updates, exports, and prints.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
          {canExport && (
            <button
              type="button"
              onClick={() => void handleExport()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          )}
          {canPrint && (
            <PrintButton
              targetId="print-audit-logs"
              documentTitle="NOVAN-Audit-Logs"
              label="Print"
              orientation="landscape"
              onNotify={onNotify}
            />
          )}
        </div>
      </div>

      <DataTable
        data={filtered}
        columns={columns}
        keyExtractor={(l) => l.id}
        loading={loading}
        pageSize={15}
        searchPlaceholder="Search by user, summary, entity..."
        searchFilter={(l, q) =>
          [l.userEmail, l.userName, l.summary, l.entityLabel, l.module, l.action]
            .join(' ')
            .toLowerCase()
            .includes(q)
        }
        toolbarExtra={
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={moduleFilter}
              onChange={(e) => setModuleFilter(e.target.value)}
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
            >
              <option value="all">All Modules</option>
              <option value="auth">Auth</option>
              <option value="company">Company</option>
              <option value="branches">Branches</option>
              <option value="warehouses">Warehouses</option>
              <option value="products">Products</option>
              <option value="users">Users</option>
              <option value="roles">Roles</option>
              <option value="audit_logs">Audit Logs</option>
            </select>

            <select
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
            >
              <option value="all">All Actions</option>
              <option value="LOGIN">LOGIN</option>
              <option value="LOGOUT">LOGOUT</option>
              <option value="CREATE">CREATE</option>
              <option value="UPDATE">UPDATE</option>
              <option value="ACTIVATE">ACTIVATE</option>
              <option value="DEACTIVATE">DEACTIVATE</option>
              <option value="EXPORT">EXPORT</option>
              <option value="PRINT">PRINT</option>
            </select>
          </div>
        }
        emptyTitle="No audit events found"
        emptyDescription="Audit events are automatically created when users sign in or modify records."
      />

      <Modal
        open={Boolean(viewingLog)}
        onClose={() => setViewingLog(null)}
        title="Audit Event Details"
        subtitle={viewingLog ? `Log ID: ${viewingLog.id}` : ''}
      >
        {viewingLog && (
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div>
              <dt className="text-xs text-slate-500">Timestamp</dt>
              <dd className="font-mono-tabular text-slate-900">
                {formatTimestamp(viewingLog.createdAt)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Actor</dt>
              <dd className="text-slate-900">
                {viewingLog.userName} ({viewingLog.userEmail})
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Module / Action</dt>
              <dd className="font-mono-tabular text-slate-900">
                {viewingLog.module} · {viewingLog.action}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Status</dt>
              <dd className="mt-0.5">
                <StatusBadge status={viewingLog.status} />
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-xs text-slate-500">Summary</dt>
              <dd className="text-slate-900">{viewingLog.summary}</dd>
            </div>
            {viewingLog.entityId && (
              <div className="sm:col-span-2">
                <dt className="text-xs text-slate-500">Target Record</dt>
                <dd className="font-mono-tabular text-xs text-slate-700">
                  {viewingLog.entityType} · {viewingLog.entityId} ({viewingLog.entityLabel})
                </dd>
              </div>
            )}
          </dl>
        )}
      </Modal>
    </div>
  );
};
