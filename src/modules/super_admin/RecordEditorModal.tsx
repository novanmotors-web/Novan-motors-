import React, { useMemo, useState } from 'react';
import { AlertTriangle, Code2, RotateCcw, Save, SlidersHorizontal, Trash2, XCircle } from 'lucide-react';
import { Modal } from '../../components/common/Modal.tsx';
import {
  computeRecordDiff,
  getCollectionMeta,
  normalizeForSnapshot,
} from '../../lib/superAdmin.ts';
import type { AuditActor } from '../../services/erpService.ts';
import {
  superAdminSoftDeleteRecord,
  superAdminUpdateRecord,
  type SuperAdminManagedRecord,
} from '../../services/superAdminService.ts';

interface RecordEditorModalProps {
  open: boolean;
  actor: AuditActor;
  record: SuperAdminManagedRecord | null;
  onClose: () => void;
  onSaved: () => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

const READONLY_KEYS = new Set(['id', 'companyId', 'createdAt', 'createdBy', 'updatedAt', 'updatedBy']);

function formatPreviewValue(val: unknown): string {
  if (val === null || val === undefined) return '—';
  if (typeof val === 'string') return val;
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  try {
    return JSON.stringify(val);
  } catch {
    return String(val);
  }
}

export const RecordEditorModal: React.FC<RecordEditorModalProps> = ({
  open,
  actor,
  record,
  onClose,
  onSaved,
  onNotify,
}) => {
  const [mode, setMode] = useState<'fields' | 'json'>('fields');
  const [draft, setDraft] = useState<Record<string, unknown>>({});
  const [jsonText, setJsonText] = useState('');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [lastRecordKey, setLastRecordKey] = useState('');

  const recordKey = record ? `${record.collection}:${record.id}` : '';
  if (open && record && recordKey !== lastRecordKey) {
    const clean = (normalizeForSnapshot(record.raw) as Record<string, unknown>) ?? {};
    setDraft(clean);
    setJsonText(JSON.stringify(clean, null, 2));
    setReason('');
    setMode('fields');
    setConfirmDelete(false);
    setLastRecordKey(recordKey);
  }
  if (!open && lastRecordKey) {
    setLastRecordKey('');
  }

  const meta = record ? getCollectionMeta(record.collection) : undefined;

  const editableKeys = useMemo(() => {
    return Object.keys(draft)
      .filter((k) => !READONLY_KEYS.has(k))
      .sort((a, b) => a.localeCompare(b));
  }, [draft]);

  const parsedJsonDraft = useMemo(() => {
    if (mode !== 'json') return { valid: true, value: draft, error: '' };
    try {
      const parsed = JSON.parse(jsonText);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { valid: false, value: null, error: 'Root JSON must be an object.' };
      }
      return { valid: true, value: parsed as Record<string, unknown>, error: '' };
    } catch (e) {
      return { valid: false, value: null, error: e instanceof Error ? e.message : 'Invalid JSON' };
    }
  }, [mode, jsonText, draft]);

  const liveDiffs = useMemo(() => {
    if (!record) return [];
    const target = mode === 'json' ? parsedJsonDraft.value : draft;
    if (!target) return [];
    return computeRecordDiff(record.raw, target);
  }, [record, mode, parsedJsonDraft, draft]);

  if (!record) return null;

  const handleFieldChange = (key: string, rawVal: string, originalType: string) => {
    let next: unknown = rawVal;
    if (originalType === 'number') {
      next = rawVal === '' ? 0 : Number(rawVal);
    } else if (originalType === 'boolean') {
      next = rawVal === 'true';
    }
    const updated = { ...draft, [key]: next };
    setDraft(updated);
    setJsonText(JSON.stringify(updated, null, 2));
  };

  const handleSave = async (action: 'UPDATE' | 'CANCEL_DOC' | 'REOPEN_DOC' = 'UPDATE', overridePatch?: Record<string, unknown>) => {
    if (!parsedJsonDraft.valid && !overridePatch) {
      onNotify('error', `Fix JSON syntax first: ${parsedJsonDraft.error}`);
      return;
    }
    if ((meta?.requiresEditReason || action !== 'UPDATE') && !reason.trim()) {
      onNotify('error', 'Please enter a mandatory edit/override reason for the audit trail.');
      return;
    }

    setSaving(true);
    try {
      const base = overridePatch
        ? overridePatch
        : (mode === 'json' ? parsedJsonDraft.value! : draft);
      await superAdminUpdateRecord(
        actor,
        record.collection,
        record.id,
        base,
        record.raw,
        reason.trim(),
        action,
      );
      onNotify('success', `Saved ${action.toLowerCase()} on ${record.label}.`);
      onSaved();
      onClose();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to update record.');
    } finally {
      setSaving(false);
    }
  };

  const handleSoftDelete = async () => {
    if (!reason.trim()) {
      onNotify('error', 'Enter a deletion reason before moving this record to the Recycle Bin.');
      return;
    }
    setSaving(true);
    try {
      await superAdminSoftDeleteRecord(actor, record.collection, record.raw, reason.trim());
      onNotify('success', `${record.label} moved to Recycle Bin.`);
      onSaved();
      onClose();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to delete record.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Unrestricted Edit · ${meta?.label ?? record.collection}`}
      subtitle={`${record.label} · Doc ID: ${record.id}${record.financialYear ? ` · FY ${record.financialYear}` : ''}`}
      maxWidthClass="max-w-4xl"
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2 w-full">
          <div className="flex flex-wrap items-center gap-2">
            {meta?.statusField && meta?.cancelStatus && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSave('CANCEL_DOC', { [meta.statusField!]: meta.cancelStatus })}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 disabled:opacity-50"
              >
                <XCircle className="w-3.5 h-3.5" />
                Cancel Doc ({meta.cancelStatus})
              </button>
            )}
            {meta?.statusField && meta?.reopenStatus && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSave('REOPEN_DOC', { [meta.statusField!]: meta.reopenStatus })}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-sky-300 bg-sky-50 text-sky-800 hover:bg-sky-100 disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reopen ({meta.reopenStatus})
              </button>
            )}
            {!confirmDelete ? (
              <button
                type="button"
                disabled={saving}
                onClick={() => setConfirmDelete(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-red-300 bg-white text-red-700 hover:bg-red-50 disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Move to Recycle Bin
              </button>
            ) : (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSoftDelete()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-red-700 text-white hover:bg-red-800 disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Confirm Move to Bin
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
            >
              Close
            </button>
            <button
              type="button"
              disabled={saving || (mode === 'json' && !parsedJsonDraft.valid)}
              onClick={() => void handleSave('UPDATE')}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold rounded-lg bg-[#812238] text-white hover:bg-[#6A1B2E] disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        {meta?.isLegallyProtectedFinancial && (
          <div className="flex items-start gap-2.5 p-3 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 text-xs">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
            <div>
              <strong>Protected Financial Record:</strong> Changes to old or current FY tax/accounting records are permanently recorded in the immutable Edit History log with full before/after values. Hard deletion is blocked by statutory rules.
            </div>
          </div>
        )}

        {/* Mode Toggle */}
        <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
            <button
              type="button"
              onClick={() => {
                if (mode === 'json' && parsedJsonDraft.valid && parsedJsonDraft.value) {
                  setDraft(parsedJsonDraft.value);
                }
                setMode('fields');
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-md ${
                mode === 'fields' ? 'bg-white text-[#812238] border border-slate-200' : 'text-slate-600'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Field Editor
            </button>
            <button
              type="button"
              onClick={() => {
                setJsonText(JSON.stringify(draft, null, 2));
                setMode('json');
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-md ${
                mode === 'json' ? 'bg-white text-[#812238] border border-slate-200' : 'text-slate-600'
              }`}
            >
              <Code2 className="w-3.5 h-3.5" />
              Raw JSON
            </button>
          </div>

          <span className="text-[11px] font-mono-tabular text-slate-500">
            {liveDiffs.length} field{liveDiffs.length === 1 ? '' : 's'} modified
          </span>
        </div>

        {/* Mandatory Edit Reason */}
        <div>
          <label className="block text-xs font-semibold text-slate-800 mb-1">
            Audit Reason {meta?.requiresEditReason ? <span className="text-red-600">*</span> : '(Recommended)'}
          </label>
          <input
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g., Corrected invoice date per FY 2025-26 reconciliation memo..."
            className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 focus:outline-none focus:border-[#812238]"
          />
        </div>

        {/* Editor Body */}
        {mode === 'fields' ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-[340px] overflow-y-auto pr-1">
            {editableKeys.map((key) => {
              const val = draft[key];
              const isObject = val !== null && typeof val === 'object';
              const valType = typeof val;
              return (
                <div key={key} className={isObject ? 'md:col-span-2' : ''}>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1 truncate" title={key}>
                    {key}
                  </label>
                  {isObject ? (
                    <textarea
                      rows={3}
                      readOnly
                      value={JSON.stringify(val, null, 2)}
                      className="w-full px-2.5 py-1.5 text-[11px] font-mono-tabular rounded-lg border border-slate-200 bg-slate-50 text-slate-600"
                    />
                  ) : valType === 'boolean' ? (
                    <select
                      value={String(Boolean(val))}
                      onChange={(e) => handleFieldChange(key, e.target.value, 'boolean')}
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white focus:outline-none focus:border-[#812238]"
                    >
                      <option value="true">true</option>
                      <option value="false">false</option>
                    </select>
                  ) : (
                    <input
                      type={valType === 'number' ? 'number' : 'text'}
                      step={valType === 'number' ? 'any' : undefined}
                      value={val === null || val === undefined ? '' : String(val)}
                      onChange={(e) => handleFieldChange(key, e.target.value, valType)}
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 focus:outline-none focus:border-[#812238] font-mono-tabular"
                    />
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="space-y-1.5">
            <textarea
              rows={14}
              value={jsonText}
              onChange={(e) => setJsonText(e.target.value)}
              spellCheck={false}
              className="w-full p-3 text-xs font-mono-tabular rounded-lg border border-slate-300 bg-slate-950 text-slate-100 focus:outline-none focus:border-[#812238]"
            />
            {!parsedJsonDraft.valid && (
              <p className="text-xs text-red-600">JSON Error: {parsedJsonDraft.error}</p>
            )}
          </div>
        )}

        {/* Live Diff Preview */}
        {liveDiffs.length > 0 && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 overflow-hidden">
            <div className="px-3 py-1.5 border-b border-slate-200 text-[11px] font-semibold text-slate-700">
              Pending Audit Diff Preview
            </div>
            <div className="max-h-36 overflow-y-auto divide-y divide-slate-200">
              {liveDiffs.slice(0, 20).map((d) => (
                <div key={d.field} className="grid grid-cols-12 gap-2 px-3 py-1.5 text-[11px] font-mono-tabular">
                  <span className="col-span-3 font-semibold text-slate-700 truncate">{d.field}</span>
                  <span className="col-span-4 text-red-700 truncate line-through">{formatPreviewValue(d.oldValue)}</span>
                  <span className="col-span-5 text-emerald-700 truncate">{formatPreviewValue(d.newValue)}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};
