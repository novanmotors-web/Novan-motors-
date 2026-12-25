import React, { useCallback, useEffect, useState } from 'react';
import { Download, Edit3, PlugZap, Plus, Printer } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { usePrintPreview } from '../../context/PrintPreviewContext.tsx';
import { extractFriendlyError } from '../../lib/firebase.ts';
import { hasModuleOrFallback } from '../../lib/permissions.ts';
import { exportToCsv } from '../../lib/exportUtils.ts';
import { formatInr } from '../../lib/validators.ts';
import { listChargers, saveCharger } from '../../services/vehicleConfigService.ts';
import { buildTabularReportDocument } from '../../utils/printAdapters.ts';
import type { BatteryChemistry, ChargerMaster, RecordStatus } from '../../types/erp.ts';
import { DataTable, type TableColumn } from '../../components/common/DataTable.tsx';
import { Modal } from '../../components/common/Modal.tsx';
import { StatusBadge } from '../../components/common/StatusBadge.tsx';

interface ChargersPageProps {
  onNotify: (type: 'success' | 'error', text: string) => void;
}

const EMPTY_FORM = {
  chargerCode: '',
  chargerName: '',
  brand: '',
  chargerType: 'Smart Automatic',
  inputVoltage: '220V AC',
  outputVoltage: '48V DC',
  outputCurrentAmp: '15',
  connectorType: 'Anderson SB50',
  compatibleBatteryType: 'Lead Acid' as BatteryChemistry | 'Universal',
  warrantyMonths: '6',
  hsnCode: '8504',
  gstRate: '18',
  purchasePrice: '0',
  sellingPrice: '0',
  description: '',
  status: 'active' as RecordStatus,
};

export const ChargersPage: React.FC<ChargersPageProps> = ({ onNotify }) => {
  const { actor, profile, company } = useAuth();
  const { openPrintPreview } = usePrintPreview();
  const [rows, setRows] = useState<ChargerMaster[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<ChargerMaster | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);

  const canAdd = hasModuleOrFallback(profile, 'chargers', 'products', 'add');
  const canEdit = hasModuleOrFallback(profile, 'chargers', 'products', 'edit');
  const canExport = hasModuleOrFallback(profile, 'chargers', 'products', 'export');
  const canPrint = hasModuleOrFallback(profile, 'chargers', 'products', 'print');

  const load = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    try {
      const data = await listChargers(actor);
      setRows(data.sort((a, b) => a.chargerCode.localeCompare(b.chargerCode)));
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
    setForm({ ...EMPTY_FORM, chargerCode: `CHG-${String(rows.length + 1).padStart(3, '0')}` });
    setModalOpen(true);
  };

  const openEdit = (row: ChargerMaster) => {
    setEditing(row);
    setForm({
      chargerCode: row.chargerCode,
      chargerName: row.chargerName,
      brand: row.brand,
      chargerType: row.chargerType,
      inputVoltage: row.inputVoltage,
      outputVoltage: row.outputVoltage,
      outputCurrentAmp: String(row.outputCurrentAmp),
      connectorType: row.connectorType,
      compatibleBatteryType: row.compatibleBatteryType,
      warrantyMonths: String(row.warrantyMonths),
      hsnCode: row.hsnCode,
      gstRate: String(row.gstRate),
      purchasePrice: String(row.purchasePrice),
      sellingPrice: String(row.sellingPrice),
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
      await saveCharger(
        actor,
        {
          chargerCode: form.chargerCode,
          chargerName: form.chargerName,
          brand: form.brand,
          chargerType: form.chargerType,
          inputVoltage: form.inputVoltage,
          outputVoltage: form.outputVoltage,
          outputCurrentAmp: Number(form.outputCurrentAmp) || 0,
          connectorType: form.connectorType,
          compatibleBatteryType: form.compatibleBatteryType,
          warrantyMonths: Number(form.warrantyMonths) || 0,
          hsnCode: form.hsnCode,
          gstRate: Number(form.gstRate) || 0,
          purchasePrice: Number(form.purchasePrice) || 0,
          sellingPrice: Number(form.sellingPrice) || 0,
          description: form.description,
          status: form.status,
        },
        rows,
        editing?.id,
      );
      onNotify('success', editing ? 'Charger updated.' : 'Charger added to master.');
      setModalOpen(false);
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const columns: TableColumn<ChargerMaster>[] = [
    {
      key: 'code',
      header: 'Code',
      render: (r) => <span className="font-mono-tabular font-semibold text-slate-900">{r.chargerCode}</span>,
    },
    {
      key: 'name',
      header: 'Charger / Electrical Spec',
      render: (r) => (
        <div>
          <div className="font-medium text-slate-900">{r.chargerName}</div>
          <div className="text-xs text-slate-500">
            {r.brand || '—'} · {r.inputVoltage} → {r.outputVoltage} · {r.outputCurrentAmp}A
          </div>
        </div>
      ),
    },
    {
      key: 'compat',
      header: 'Compatible Battery',
      render: (r) => (
        <div className="text-xs">
          <div className="font-medium text-[#5B1026]">{r.compatibleBatteryType}</div>
          <div className="text-slate-500">{r.connectorType || '—'}</div>
        </div>
      ),
    },
    {
      key: 'warranty',
      header: 'Warranty',
      render: (r) => <span className="text-xs font-mono-tabular">{r.warrantyMonths} mo</span>,
    },
    {
      key: 'price',
      header: 'Purchase / Selling',
      align: 'right',
      render: (r) => (
        <div className="text-xs font-mono-tabular">
          <div className="text-slate-600">Buy: {formatInr(r.purchasePrice)}</div>
          <div className="font-semibold text-slate-900">Sell: {formatInr(r.sellingPrice)}</div>
        </div>
      ),
    },
    {
      key: 'gst',
      header: 'HSN / GST',
      render: (r) => <span className="text-xs font-mono-tabular">{r.hsnCode || '—'} · {r.gstRate}%</span>,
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
            <PlugZap className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Charger Master</h1>
            <p className="text-xs text-slate-500">
              {rows.length} charger units with voltage, current, connector &amp; battery compatibility validation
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
                    id: 'charger-master-register',
                    title: 'EV Charger Master Register',
                    subtitle: `${rows.length} Charger Units & Electrical Specifications`,
                    filenamePrefix: 'NOVAN_CHARGER_MASTER',
                    orientation: 'landscape',
                    columns: [
                      { key: 'code', label: 'Code', align: 'left', widthPct: 10, mono: true },
                      { key: 'name', label: 'Charger Name & Brand', align: 'left', widthPct: 24 },
                      { key: 'spec', label: 'Input / Output', align: 'left', widthPct: 18, mono: true },
                      { key: 'compat', label: 'Compatible', align: 'center', widthPct: 10 },
                      { key: 'war', label: 'War.', align: 'center', widthPct: 6, mono: true },
                      { key: 'gst', label: 'HSN/GST', align: 'center', widthPct: 10, mono: true },
                      { key: 'buy', label: 'Purchase', align: 'right', widthPct: 11, mono: true },
                      { key: 'sell', label: 'Selling', align: 'right', widthPct: 11, mono: true },
                    ],
                    rows: rows.map((r) => ({
                      cells: {
                        code: r.chargerCode,
                        name: `${r.chargerName}${r.brand ? ` (${r.brand})` : ''}`,
                        spec: `${r.inputVoltage} -> ${r.outputVoltage} ${r.outputCurrentAmp}A`,
                        compat: r.compatibleBatteryType,
                        war: `${r.warrantyMonths}m`,
                        gst: `${r.hsnCode || '-'}/${r.gstRate}%`,
                        buy: formatInr(r.purchasePrice),
                        sell: formatInr(r.sellingPrice),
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
                  'novan-charger-master',
                  [
                    { key: 'chargerCode', label: 'Code' },
                    { key: 'chargerName', label: 'Charger Name' },
                    { key: 'brand', label: 'Brand' },
                    { key: 'inputVoltage', label: 'Input Voltage' },
                    { key: 'outputVoltage', label: 'Output Voltage' },
                    { key: 'outputCurrentAmp', label: 'Current (A)' },
                    { key: 'connectorType', label: 'Connector' },
                    { key: 'compatibleBatteryType', label: 'Compatible Battery' },
                    { key: 'warrantyMonths', label: 'Warranty (Months)' },
                    { key: 'hsnCode', label: 'HSN' },
                    { key: 'gstRate', label: 'GST %' },
                    { key: 'purchasePrice', label: 'Purchase Price' },
                    { key: 'sellingPrice', label: 'Selling Price' },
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
              <Plus className="w-4 h-4" /> Add Charger
            </button>
          )}
        </div>
      </div>

      <DataTable
        data={rows}
        columns={columns}
        keyExtractor={(r) => r.id}
        loading={loading}
        searchPlaceholder="Search charger code, name, brand, connector..."
        searchFilter={(r, q) =>
          r.chargerCode.toLowerCase().includes(q) ||
          r.chargerName.toLowerCase().includes(q) ||
          r.brand.toLowerCase().includes(q) ||
          r.compatibleBatteryType.toLowerCase().includes(q)
        }
      />

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit Charger · ${editing.chargerCode}` : 'Register Charger Specification'}
      >
        <form onSubmit={handleSave} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Charger Code *</label>
            <input
              type="text"
              required
              value={form.chargerCode}
              onChange={(e) => setForm({ ...form, chargerCode: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular uppercase"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Charger Name *</label>
            <input
              type="text"
              required
              value={form.chargerName}
              onChange={(e) => setForm({ ...form, chargerName: e.target.value })}
              placeholder="e.g., 48V 18A Smart Charger"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Brand</label>
            <input
              type="text"
              value={form.brand}
              onChange={(e) => setForm({ ...form, brand: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Charger Type</label>
            <input
              type="text"
              value={form.chargerType}
              onChange={(e) => setForm({ ...form, chargerType: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Input Voltage</label>
              <input
                type="text"
                value={form.inputVoltage}
                onChange={(e) => setForm({ ...form, inputVoltage: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Output Voltage</label>
              <input
                type="text"
                value={form.outputVoltage}
                onChange={(e) => setForm({ ...form, outputVoltage: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Current (Amp)</label>
              <input
                type="number"
                min={0}
                step="0.5"
                value={form.outputCurrentAmp}
                onChange={(e) => setForm({ ...form, outputCurrentAmp: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Connector Type</label>
              <input
                type="text"
                value={form.connectorType}
                onChange={(e) => setForm({ ...form, connectorType: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Compatible Battery Type *</label>
            <select
              value={form.compatibleBatteryType}
              onChange={(e) =>
                setForm({
                  ...form,
                  compatibleBatteryType: e.target.value as BatteryChemistry | 'Universal',
                })
              }
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            >
              <option value="Lead Acid">Lead Acid</option>
              <option value="Lithium">Lithium</option>
              <option value="Other">Other</option>
              <option value="Universal">Universal (All Chemistries)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Warranty (Months)</label>
            <input
              type="number"
              min={0}
              value={form.warrantyMonths}
              onChange={(e) => setForm({ ...form, warrantyMonths: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">HSN Code</label>
              <input
                type="text"
                value={form.hsnCode}
                onChange={(e) => setForm({ ...form, hsnCode: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">GST Rate (%)</label>
              <input
                type="number"
                min={0}
                max={28}
                step="0.5"
                value={form.gstRate}
                onChange={(e) => setForm({ ...form, gstRate: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Purchase Price</label>
              <input
                type="number"
                min={0}
                step="0.01"
                value={form.purchasePrice}
                onChange={(e) => setForm({ ...form, purchasePrice: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Selling Price</label>
              <input
                type="number"
                min={0}
                step="0.01"
                value={form.sellingPrice}
                onChange={(e) => setForm({ ...form, sellingPrice: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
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
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Notes</label>
            <input
              type="text"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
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
              {saving ? 'Saving...' : 'Save Charger'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
