import React, { useCallback, useEffect, useState } from 'react';
import { Download, Edit3, Palette, Plus, Printer } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { usePrintPreview } from '../../context/PrintPreviewContext.tsx';
import { extractFriendlyError } from '../../lib/firebase.ts';
import { hasModuleOrFallback } from '../../lib/permissions.ts';
import { exportToCsv } from '../../lib/exportUtils.ts';
import { listColours, saveColour } from '../../services/vehicleConfigService.ts';
import { buildTabularReportDocument } from '../../utils/printAdapters.ts';
import type { ColourOption, RecordStatus } from '../../types/erp.ts';
import { DataTable, type TableColumn } from '../../components/common/DataTable.tsx';
import { Modal } from '../../components/common/Modal.tsx';
import { StatusBadge } from '../../components/common/StatusBadge.tsx';

interface ColoursPageProps {
  onNotify: (type: 'success' | 'error', text: string) => void;
}

const EMPTY_FORM = {
  colourCode: '',
  colourName: '',
  hexCode: '#5B1026',
  description: '',
  status: 'active' as RecordStatus,
};

export const ColoursPage: React.FC<ColoursPageProps> = ({ onNotify }) => {
  const { actor, profile, company } = useAuth();
  const { openPrintPreview } = usePrintPreview();
  const [rows, setRows] = useState<ColourOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<ColourOption | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);

  const canAdd = hasModuleOrFallback(profile, 'colours', 'products', 'add');
  const canEdit = hasModuleOrFallback(profile, 'colours', 'products', 'edit');
  const canExport = hasModuleOrFallback(profile, 'colours', 'products', 'export');
  const canPrint = hasModuleOrFallback(profile, 'colours', 'products', 'print');

  const load = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    try {
      const data = await listColours(actor);
      setRows(data.sort((a, b) => a.colourCode.localeCompare(b.colourCode)));
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setLoading(false);
    }
  }, [actor, onNotify]);

  useEffect(() => {
    void load();
  }, [load]);

  const openCreate = () => {
    setEditing(null);
    setForm({ ...EMPTY_FORM, colourCode: `CLR-${String(rows.length + 1).padStart(3, '0')}` });
    setModalOpen(true);
  };

  const openEdit = (row: ColourOption) => {
    setEditing(row);
    setForm({
      colourCode: row.colourCode,
      colourName: row.colourName,
      hexCode: row.hexCode || '#5B1026',
      description: row.description || '',
      status: row.status,
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actor) return;
    setSaving(true);
    try {
      await saveColour(actor, form, rows, editing?.id);
      onNotify('success', editing ? 'Colour updated.' : 'Colour added to master.');
      setModalOpen(false);
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const columns: TableColumn<ColourOption>[] = [
    {
      key: 'code',
      header: 'Colour Code',
      render: (r) => <span className="font-mono-tabular font-semibold text-slate-900">{r.colourCode}</span>,
    },
    {
      key: 'name',
      header: 'Colour',
      render: (r) => (
        <div className="flex items-center gap-2.5">
          <span
            className="w-6 h-6 rounded-md border border-slate-300 shadow-inner shrink-0"
            style={{ backgroundColor: r.hexCode || '#5B1026' }}
            title={r.hexCode}
          />
          <div>
            <div className="font-medium text-slate-900">{r.colourName}</div>
            <div className="text-[11px] font-mono-tabular text-slate-500">{r.hexCode}</div>
          </div>
        </div>
      ),
    },
    {
      key: 'desc',
      header: 'Description',
      render: (r) => <span className="text-xs text-slate-600">{r.description || '—'}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => <StatusBadge status={r.status} />,
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      hideOnPrint: true,
      render: (r) =>
        canEdit ? (
          <button
            type="button"
            onClick={() => openEdit(r)}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50"
          >
            <Edit3 className="w-3.5 h-3.5" /> Edit
          </button>
        ) : null,
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#5B1026]/10 text-[#5B1026] flex items-center justify-center shrink-0">
            <Palette className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Colour Master</h1>
            <p className="text-xs text-slate-500">
              {rows.length} paint &amp; body finish colours shared across VL Models, Sales, Purchase &amp; Stock
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canPrint && (
            <button
              type="button"
              onClick={() =>
                openPrintPreview(
                  buildTabularReportDocument({
                    id: 'colour-master-register',
                    title: 'Vehicle Colour Master',
                    subtitle: `${rows.length} Paint & Body Finish Colours`,
                    filenamePrefix: 'NOVAN_COLOUR_MASTER',
                    orientation: 'portrait',
                    columns: [
                      { key: 'code', label: 'Colour Code', align: 'left', widthPct: 16, mono: true },
                      { key: 'name', label: 'Colour Name', align: 'left', widthPct: 26 },
                      { key: 'hex', label: 'Hex Code', align: 'center', widthPct: 14, mono: true },
                      { key: 'desc', label: 'Description / Finish', align: 'left', widthPct: 32 },
                      { key: 'status', label: 'Status', align: 'center', widthPct: 12 },
                    ],
                    rows: rows.map((r) => ({
                      cells: {
                        code: r.colourCode,
                        name: r.colourName,
                        hex: r.hexCode || '-',
                        desc: r.description || '-',
                        status: r.status.toUpperCase(),
                      },
                    })),
                    companyLegalName: company?.legalName || company?.name,
                  }),
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#5B1026] bg-[#FAF5F0] border border-[#D4AF75] rounded-lg hover:bg-[#F5EBD9]"
            >
              <Printer className="w-3.5 h-3.5" /> Print Preview
            </button>
          )}
          {canExport && (
            <button
              type="button"
              onClick={() =>
                exportToCsv(
                  'novan-colour-master',
                  [
                    { key: 'colourCode', label: 'Colour Code' },
                    { key: 'colourName', label: 'Colour Name' },
                    { key: 'hexCode', label: 'Hex Code' },
                    { key: 'description', label: 'Description' },
                    { key: 'status', label: 'Status' },
                  ],
                  rows as unknown as Record<string, unknown>[],
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              <Download className="w-3.5 h-3.5" /> Export CSV
            </button>
          )}
          {canAdd && (
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#5B1026] hover:bg-[#801C3A] rounded-lg shadow-sm"
            >
              <Plus className="w-4 h-4" /> Add Colour
            </button>
          )}
        </div>
      </div>

      <DataTable
        data={rows}
        columns={columns}
        keyExtractor={(r) => r.id}
        loading={loading}
        searchPlaceholder="Search colour code, name, hex..."
        searchFilter={(r, q) =>
          r.colourCode.toLowerCase().includes(q) ||
          r.colourName.toLowerCase().includes(q) ||
          (r.hexCode || '').toLowerCase().includes(q)
        }
      />

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit Colour · ${editing.colourCode}` : 'Add New Vehicle Colour'}
      >
        <form onSubmit={handleSave} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Colour Code *</label>
            <input
              type="text"
              required
              value={form.colourCode}
              onChange={(e) => setForm({ ...form, colourCode: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular uppercase"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Colour Name *</label>
            <input
              type="text"
              required
              value={form.colourName}
              onChange={(e) => setForm({ ...form, colourName: e.target.value })}
              placeholder="e.g., Deep Maroon Metallic"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Colour Swatch (Hex) *</label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={form.hexCode}
                onChange={(e) => setForm({ ...form, hexCode: e.target.value })}
                className="w-11 h-9 rounded border border-slate-300 cursor-pointer"
              />
              <input
                type="text"
                required
                value={form.hexCode}
                onChange={(e) => setForm({ ...form, hexCode: e.target.value })}
                className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular uppercase"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
            <select
              value={form.status}
              onChange={(e) => setForm({ ...form, status: e.target.value as RecordStatus })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            >
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">Description / Finish Notes</label>
            <textarea
              rows={2}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Metallic gloss coating, primer spec, etc."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div className="sm:col-span-2 flex justify-end gap-2 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-sm font-semibold text-white bg-[#5B1026] hover:bg-[#801C3A] rounded-lg disabled:opacity-60"
            >
              {saving ? 'Saving...' : 'Save Colour'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
