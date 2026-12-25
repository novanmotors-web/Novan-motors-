import React, { useCallback, useEffect, useState } from 'react';
import { BatteryCharging, Download, Edit3, Plus, Printer } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { usePrintPreview } from '../../context/PrintPreviewContext.tsx';
import { extractFriendlyError } from '../../lib/firebase.ts';
import { hasModuleOrFallback } from '../../lib/permissions.ts';
import { exportToCsv } from '../../lib/exportUtils.ts';
import { formatInr } from '../../lib/validators.ts';
import { listBatteries, saveBattery } from '../../services/vehicleConfigService.ts';
import { buildTabularReportDocument } from '../../utils/printAdapters.ts';
import type { BatteryChemistry, BatteryMaster, RecordStatus } from '../../types/erp.ts';
import { DataTable, type TableColumn } from '../../components/common/DataTable.tsx';
import { Modal } from '../../components/common/Modal.tsx';
import { StatusBadge } from '../../components/common/StatusBadge.tsx';

interface BatteriesPageProps {
  onNotify: (type: 'success' | 'error', text: string) => void;
}

const EMPTY_FORM = {
  batteryCode: '',
  batteryName: '',
  brand: '',
  batteryType: 'EV Traction Pack',
  voltage: '48V',
  capacityAh: '100',
  chemistry: 'Lead Acid' as BatteryChemistry,
  quantityPerVehicle: '4',
  warrantyMonths: '12',
  hsnCode: '8507',
  gstRate: '18',
  purchasePrice: '0',
  sellingPrice: '0',
  description: '',
  status: 'active' as RecordStatus,
};

export const BatteriesPage: React.FC<BatteriesPageProps> = ({ onNotify }) => {
  const { actor, profile, company } = useAuth();
  const { openPrintPreview } = usePrintPreview();
  const [rows, setRows] = useState<BatteryMaster[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<BatteryMaster | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);

  const canAdd = hasModuleOrFallback(profile, 'batteries', 'products', 'add');
  const canEdit = hasModuleOrFallback(profile, 'batteries', 'products', 'edit');
  const canExport = hasModuleOrFallback(profile, 'batteries', 'products', 'export');
  const canPrint = hasModuleOrFallback(profile, 'batteries', 'products', 'print');

  const load = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    try {
      const data = await listBatteries(actor);
      setRows(data.sort((a, b) => a.batteryCode.localeCompare(b.batteryCode)));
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
    setForm({ ...EMPTY_FORM, batteryCode: `BAT-${String(rows.length + 1).padStart(3, '0')}` });
    setModalOpen(true);
  };

  const openEdit = (row: BatteryMaster) => {
    setEditing(row);
    setForm({
      batteryCode: row.batteryCode,
      batteryName: row.batteryName,
      brand: row.brand,
      batteryType: row.batteryType,
      voltage: row.voltage,
      capacityAh: String(row.capacityAh),
      chemistry: row.chemistry,
      quantityPerVehicle: String(row.quantityPerVehicle),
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
      await saveBattery(
        actor,
        {
          batteryCode: form.batteryCode,
          batteryName: form.batteryName,
          brand: form.brand,
          batteryType: form.batteryType,
          voltage: form.voltage,
          capacityAh: Number(form.capacityAh) || 0,
          chemistry: form.chemistry,
          quantityPerVehicle: Number(form.quantityPerVehicle) || 1,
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
      onNotify('success', editing ? 'Battery updated.' : 'Battery added to master.');
      setModalOpen(false);
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const columns: TableColumn<BatteryMaster>[] = [
    {
      key: 'code',
      header: 'Code',
      render: (r) => <span className="font-mono-tabular font-semibold text-slate-900">{r.batteryCode}</span>,
    },
    {
      key: 'name',
      header: 'Battery Pack / Spec',
      render: (r) => (
        <div>
          <div className="font-medium text-slate-900">{r.batteryName}</div>
          <div className="text-xs text-slate-500">
            {r.brand || '—'} · {r.voltage} · {r.capacityAh} Ah · {r.quantityPerVehicle} qty/EV
          </div>
        </div>
      ),
    },
    {
      key: 'chem',
      header: 'Chemistry',
      render: (r) => (
        <span className="text-xs font-medium text-[#5B1026]">
          {r.chemistry}
        </span>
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
            <BatteryCharging className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Battery Master</h1>
            <p className="text-xs text-slate-500">
              {rows.length} battery configurations (Lead Acid, Lithium &amp; Other) assignable to VL Models &amp; BOMs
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
                    id: 'battery-master-register',
                    title: 'EV Battery Master Register',
                    subtitle: `${rows.length} Battery Pack Configurations`,
                    filenamePrefix: 'NOVAN_BATTERY_MASTER',
                    orientation: 'landscape',
                    columns: [
                      { key: 'code', label: 'Code', align: 'left', widthPct: 10, mono: true },
                      { key: 'name', label: 'Battery Name & Brand', align: 'left', widthPct: 24 },
                      { key: 'spec', label: 'Spec', align: 'left', widthPct: 16, mono: true },
                      { key: 'chem', label: 'Chemistry', align: 'center', widthPct: 10 },
                      { key: 'war', label: 'War.', align: 'center', widthPct: 8, mono: true },
                      { key: 'gst', label: 'HSN/GST', align: 'center', widthPct: 10, mono: true },
                      { key: 'buy', label: 'Purchase', align: 'right', widthPct: 11, mono: true },
                      { key: 'sell', label: 'Selling', align: 'right', widthPct: 11, mono: true },
                    ],
                    rows: rows.map((r) => ({
                      cells: {
                        code: r.batteryCode,
                        name: `${r.batteryName}${r.brand ? ` (${r.brand})` : ''}`,
                        spec: `${r.voltage} ${r.capacityAh}Ah x${r.quantityPerVehicle}`,
                        chem: r.chemistry,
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
                  'novan-battery-master',
                  [
                    { key: 'batteryCode', label: 'Code' },
                    { key: 'batteryName', label: 'Battery Name' },
                    { key: 'brand', label: 'Brand' },
                    { key: 'chemistry', label: 'Chemistry' },
                    { key: 'voltage', label: 'Voltage' },
                    { key: 'capacityAh', label: 'Capacity (Ah)' },
                    { key: 'quantityPerVehicle', label: 'Qty/Vehicle' },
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
              <Plus className="w-4 h-4" /> Add Battery
            </button>
          )}
        </div>
      </div>

      <DataTable
        data={rows}
        columns={columns}
        keyExtractor={(r) => r.id}
        loading={loading}
        searchPlaceholder="Search battery code, name, brand, chemistry..."
        searchFilter={(r, q) =>
          r.batteryCode.toLowerCase().includes(q) ||
          r.batteryName.toLowerCase().includes(q) ||
          r.brand.toLowerCase().includes(q) ||
          r.chemistry.toLowerCase().includes(q)
        }
      />

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit Battery · ${editing.batteryCode}` : 'Register Battery Specification'}
      >
        <form onSubmit={handleSave} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Battery Code *</label>
            <input
              type="text"
              required
              value={form.batteryCode}
              onChange={(e) => setForm({ ...form, batteryCode: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular uppercase"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Battery Name *</label>
            <input
              type="text"
              required
              value={form.batteryName}
              onChange={(e) => setForm({ ...form, batteryName: e.target.value })}
              placeholder="e.g., 51.2V 105Ah LFP Pack"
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
            <label className="block text-xs font-medium text-slate-700 mb-1">Chemistry *</label>
            <select
              value={form.chemistry}
              onChange={(e) => setForm({ ...form, chemistry: e.target.value as BatteryChemistry })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            >
              <option value="Lead Acid">Lead Acid</option>
              <option value="Lithium">Lithium</option>
              <option value="Other">Other</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Battery Type</label>
            <input
              type="text"
              value={form.batteryType}
              onChange={(e) => setForm({ ...form, batteryType: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Voltage</label>
              <input
                type="text"
                value={form.voltage}
                onChange={(e) => setForm({ ...form, voltage: e.target.value })}
                placeholder="48V"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Capacity (Ah)</label>
              <input
                type="number"
                min={0}
                value={form.capacityAh}
                onChange={(e) => setForm({ ...form, capacityAh: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Qty / Vehicle</label>
              <input
                type="number"
                min={1}
                value={form.quantityPerVehicle}
                onChange={(e) => setForm({ ...form, quantityPerVehicle: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
              />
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
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Purchase Price (INR)</label>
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
            <label className="block text-xs font-medium text-slate-700 mb-1">Selling Price (INR)</label>
            <input
              type="number"
              min={0}
              step="0.01"
              value={form.sellingPrice}
              onChange={(e) => setForm({ ...form, sellingPrice: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
            />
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
              {saving ? 'Saving...' : 'Save Battery'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
