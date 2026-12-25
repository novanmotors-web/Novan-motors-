import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CarFront,
  CheckCircle2,
  Download,
  Edit3,
  Plus,
  Printer,
  SlidersHorizontal,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { usePrintPreview } from '../../context/PrintPreviewContext.tsx';
import { extractFriendlyError } from '../../lib/firebase.ts';
import { hasModuleOrFallback } from '../../lib/permissions.ts';
import { exportToCsv } from '../../lib/exportUtils.ts';
import {
  getEffectiveBomStatus,
  isBatteryChargerCompatible,
  validateModelConfigCompatibility,
} from '../../lib/modelAndLedger.ts';
import { formatInr } from '../../lib/validators.ts';
import { listProducts } from '../../services/erpService.ts';
import { listBoms } from '../../services/manufacturingService.ts';
import {
  listBatteries,
  listChargers,
  listColours,
  listVehicleModels,
  saveVehicleModel,
  saveVehicleModelConfig,
} from '../../services/vehicleConfigService.ts';
import {
  buildTabularReportDocument,
  buildVehicleModelConfigDocument,
} from '../../utils/printAdapters.ts';
import type {
  BatteryMaster,
  BillOfMaterials,
  ChargerMaster,
  ColourOption,
  Product,
  RecordStatus,
  VehicleModel,
  VehicleModelConfig,
} from '../../types/erp.ts';
import { DataTable, type TableColumn } from '../../components/common/DataTable.tsx';
import { Modal } from '../../components/common/Modal.tsx';
import { StatusBadge } from '../../components/common/StatusBadge.tsx';

interface VehicleModelsPageProps {
  onNotify: (type: 'success' | 'error', text: string) => void;
}

const EMPTY_FORM = {
  modelCode: '',
  modelName: '',
  category: 'Passenger E-Rickshaw',
  vehicleType: '3-Wheeler EV',
  brand: 'NOVAN MOTORS',
  description: '',
  seatingOrLoadCapacity: '4+1 Passengers',
  motorWatt: '1200',
  motorType: 'BLDC Hub / Mid Drive',
  controllerSpec: '48V 24-Tube Sine Wave',
  batteryConfigSpec: '48V / 51.2V',
  chargerSpec: '48V 15A-18A Smart Auto',
  warrantyPolicy: '12 Months Vehicle / 18 Months Battery',
  hsnCode: '8703',
  gstRate: '5',
  standardPurchasePrice: '0',
  standardSellingPrice: '0',
  linkedProductId: '',
  status: 'active' as RecordStatus,
};

export const VehicleModelsPage: React.FC<VehicleModelsPageProps> = ({ onNotify }) => {
  const { actor, profile, company } = useAuth();
  const { openPrintPreview } = usePrintPreview();
  const [models, setModels] = useState<VehicleModel[]>([]);
  const [colours, setColours] = useState<ColourOption[]>([]);
  const [batteries, setBatteries] = useState<BatteryMaster[]>([]);
  const [chargers, setChargers] = useState<ChargerMaster[]>([]);
  const [boms, setBoms] = useState<BillOfMaterials[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<VehicleModel | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const [configTarget, setConfigTarget] = useState<VehicleModel | null>(null);
  const [configForm, setConfigForm] = useState<VehicleModelConfig>({
    colourIds: [],
    batteryIds: [],
    chargerIds: [],
    defaultColourId: '',
    defaultBatteryId: '',
    defaultChargerId: '',
    approvedBomId: '',
    warrantyPolicy: '',
    hsnCode: '8703',
    gstRate: 5,
  });
  const [savingConfig, setSavingConfig] = useState(false);

  const canAdd = hasModuleOrFallback(profile, 'vl_models', 'products', 'add');
  const canEdit = hasModuleOrFallback(profile, 'vl_models', 'products', 'edit');
  const canExport = hasModuleOrFallback(profile, 'vl_models', 'products', 'export');
  const canPrint = hasModuleOrFallback(profile, 'vl_models', 'products', 'print');

  const load = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    try {
      const [m, c, b, ch, bm, p] = await Promise.all([
        listVehicleModels(actor),
        listColours(actor),
        listBatteries(actor),
        listChargers(actor),
        listBoms(actor),
        listProducts(actor),
      ]);
      setModels(m.sort((a, b2) => a.modelCode.localeCompare(b2.modelCode)));
      setColours(c);
      setBatteries(b);
      setChargers(ch);
      setBoms(bm);
      setProducts(p);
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
    setForm({
      ...EMPTY_FORM,
      modelCode: `VL-${String(models.length + 1).padStart(3, '0')}`,
    });
    setModalOpen(true);
  };

  const openEdit = (row: VehicleModel) => {
    setEditing(row);
    setForm({
      modelCode: row.modelCode,
      modelName: row.modelName,
      category: row.category,
      vehicleType: row.vehicleType,
      brand: row.brand,
      description: row.description,
      seatingOrLoadCapacity: row.seatingOrLoadCapacity,
      motorWatt: String(row.motorWatt || 0),
      motorType: row.motorType,
      controllerSpec: row.controllerSpec,
      batteryConfigSpec: row.batteryConfigSpec,
      chargerSpec: row.chargerSpec,
      warrantyPolicy: row.warrantyPolicy,
      hsnCode: row.hsnCode,
      gstRate: String(row.gstRate ?? 5),
      standardPurchasePrice: String(row.standardPurchasePrice ?? 0),
      standardSellingPrice: String(row.standardSellingPrice ?? 0),
      linkedProductId: row.linkedProductId || '',
      status: row.status,
    });
    setModalOpen(true);
  };

  const openConfig = (row: VehicleModel) => {
    setConfigTarget(row);
    setConfigForm({
      colourIds: row.config?.colourIds ?? [],
      batteryIds: row.config?.batteryIds ?? [],
      chargerIds: row.config?.chargerIds ?? [],
      defaultColourId: row.config?.defaultColourId ?? '',
      defaultBatteryId: row.config?.defaultBatteryId ?? '',
      defaultChargerId: row.config?.defaultChargerId ?? '',
      approvedBomId: row.config?.approvedBomId ?? '',
      approvedBomVersion: row.config?.approvedBomVersion ?? '',
      warrantyPolicy: row.config?.warrantyPolicy || row.warrantyPolicy || '',
      hsnCode: row.config?.hsnCode || row.hsnCode || '8703',
      gstRate: row.config?.gstRate ?? row.gstRate ?? 5,
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actor) return;
    setSaving(true);
    try {
      const existingConfig: VehicleModelConfig = editing?.config ?? {
        colourIds: [],
        batteryIds: [],
        chargerIds: [],
        defaultColourId: '',
        defaultBatteryId: '',
        defaultChargerId: '',
        approvedBomId: '',
        warrantyPolicy: form.warrantyPolicy,
        hsnCode: form.hsnCode,
        gstRate: Number(form.gstRate) || 5,
      };
      await saveVehicleModel(
        actor,
        {
          modelCode: form.modelCode,
          modelName: form.modelName,
          category: form.category,
          vehicleType: form.vehicleType,
          brand: form.brand,
          description: form.description,
          seatingOrLoadCapacity: form.seatingOrLoadCapacity,
          motorWatt: Number(form.motorWatt) || 0,
          motorType: form.motorType,
          controllerSpec: form.controllerSpec,
          batteryConfigSpec: form.batteryConfigSpec,
          chargerSpec: form.chargerSpec,
          warrantyPolicy: form.warrantyPolicy,
          hsnCode: form.hsnCode,
          gstRate: Number(form.gstRate) || 0,
          standardPurchasePrice: Number(form.standardPurchasePrice) || 0,
          standardSellingPrice: Number(form.standardSellingPrice) || 0,
          linkedProductId: form.linkedProductId,
          config: existingConfig,
          status: form.status,
        },
        models,
        editing?.id,
      );
      onNotify('success', editing ? 'Vehicle model updated.' : 'VL Model created.');
      setModalOpen(false);
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const toggleId = (list: string[], id: string): string[] =>
    list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

  const liveCheck = useMemo(() => {
    if (!configTarget) return null;
    return validateModelConfigCompatibility({
      modelId: configTarget.id,
      colourIds: configForm.colourIds,
      batteryIds: configForm.batteryIds,
      chargerIds: configForm.chargerIds,
      defaultColourId: configForm.defaultColourId,
      defaultBatteryId: configForm.defaultBatteryId,
      defaultChargerId: configForm.defaultChargerId,
      approvedBomId: configForm.approvedBomId,
      colours,
      batteries,
      chargers,
      boms,
    });
  }, [configTarget, configForm, colours, batteries, chargers, boms]);

  const approvedBomsForTarget = useMemo(() => {
    if (!configTarget) return [];
    return boms.filter(
      (b) =>
        getEffectiveBomStatus(b) === 'Approved' &&
        (!b.vlModelId || b.vlModelId === configTarget.id),
    );
  }, [boms, configTarget]);

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actor || !configTarget) return;
    setSavingConfig(true);
    try {
      const { warnings } = await saveVehicleModelConfig(actor, configTarget, configForm, {
        colours,
        batteries,
        chargers,
        boms,
      });
      onNotify(
        'success',
        warnings.length > 0
          ? `Configuration saved (${warnings.length} warning: ${warnings[0]}).`
          : `Configuration saved for ${configTarget.modelCode}.`,
      );
      setConfigTarget(null);
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setSavingConfig(false);
    }
  };

  const colourMap = useMemo(() => new Map(colours.map((c) => [c.id, c])), [colours]);

  const columns: TableColumn<VehicleModel>[] = [
    {
      key: 'code',
      header: 'VL Model Code',
      render: (r) => <span className="font-mono-tabular font-bold text-[#5B1026]">{r.modelCode}</span>,
    },
    {
      key: 'name',
      header: 'Model & Specs',
      render: (r) => (
        <div>
          <div className="font-semibold text-slate-900">{r.modelName}</div>
          <div className="text-xs text-slate-500">
            {r.category} · {r.motorWatt}W {r.motorType} · {r.seatingOrLoadCapacity}
          </div>
        </div>
      ),
    },
    {
      key: 'colours',
      header: 'Colours',
      render: (r) => {
        const ids = r.config?.colourIds ?? [];
        if (ids.length === 0) return <span className="text-xs text-slate-400">None assigned</span>;
        return (
          <div className="flex items-center gap-1 flex-wrap">
            {ids.slice(0, 5).map((cid) => {
              const col = colourMap.get(cid);
              return (
                <span
                  key={cid}
                  className="w-4 h-4 rounded-full border border-slate-300 shadow-xs"
                  style={{ backgroundColor: col?.hexCode || '#5B1026' }}
                  title={col?.colourName || cid}
                />
              );
            })}
            {ids.length > 5 && <span className="text-[11px] text-slate-500">+{ids.length - 5}</span>}
          </div>
        );
      },
    },
    {
      key: 'config',
      header: 'Config Summary',
      render: (r) => (
        <div className="text-xs text-slate-600">
          <div>
            {r.config?.batteryIds?.length || 0} bat · {r.config?.chargerIds?.length || 0} chg
          </div>
          <div className="text-[11px] font-mono-tabular text-[#5B1026]">
            {r.config?.approvedBomVersion ? `BOM ${r.config.approvedBomVersion}` : 'No approved BOM'}
          </div>
        </div>
      ),
    },
    {
      key: 'price',
      header: 'Std Selling / GST',
      align: 'right',
      render: (r) => (
        <div className="text-xs font-mono-tabular">
          <div className="font-semibold text-slate-900">{formatInr(r.standardSellingPrice)}</div>
          <div className="text-slate-500">HSN {r.hsnCode || '—'} · {r.gstRate}%</div>
        </div>
      ),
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
      render: (r) => (
        <div className="inline-flex items-center gap-1.5 justify-end">
          {canPrint && (
            <button
              type="button"
              onClick={() =>
                openPrintPreview(
                  buildVehicleModelConfigDocument(r, {
                    colours,
                    batteries,
                    chargers,
                    boms,
                    companyLegalName: company?.legalName || company?.name,
                  }),
                )
              }
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#5B1026] border border-[#D4AF75] rounded-md hover:bg-[#FAF5F0]"
              title="Print Model Configuration Sheet"
            >
              <Printer className="w-3.5 h-3.5" /> Spec Sheet
            </button>
          )}
          {canEdit && (
            <>
              <button
                type="button"
                onClick={() => openConfig(r)}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#5B1026] bg-[#FAF5F0] border border-[#D4AF75] rounded-md hover:bg-[#F5EBD9]"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" /> Configure
              </button>
              <button
                type="button"
                onClick={() => openEdit(r)}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50"
              >
                <Edit3 className="w-3.5 h-3.5" /> Edit
              </button>
            </>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#5B1026]/10 text-[#5B1026] flex items-center justify-center shrink-0">
            <CarFront className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Create Model &amp; Vehicle Configuration</h1>
            <p className="text-xs text-slate-500">
              {models.length} VL Models · Assign colours, compatible batteries, chargers &amp; approved BOMs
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
                    id: 'vl-model-master-register',
                    title: 'Vehicle Models & Configuration Register',
                    subtitle: `${models.length} VL Models`,
                    filenamePrefix: 'NOVAN_VL_MODELS',
                    orientation: 'landscape',
                    columns: [
                      { key: 'code', label: 'VL Code', align: 'left', widthPct: 10, mono: true },
                      { key: 'name', label: 'Model Name & Category', align: 'left', widthPct: 24 },
                      { key: 'motor', label: 'Motor / Spec', align: 'left', widthPct: 18 },
                      { key: 'variants', label: 'Colours / Bat / Chg', align: 'center', widthPct: 14, mono: true },
                      { key: 'bom', label: 'Approved BOM', align: 'center', widthPct: 10, mono: true },
                      { key: 'gst', label: 'HSN / GST', align: 'center', widthPct: 10, mono: true },
                      { key: 'sell', label: 'Std Selling', align: 'right', widthPct: 14, mono: true },
                    ],
                    rows: models.map((m) => ({
                      cells: {
                        code: m.modelCode,
                        name: `${m.modelName} (${m.category})`,
                        motor: `${m.motorWatt || 0}W ${m.motorType}`,
                        variants: `${m.config?.colourIds?.length || 0}C / ${m.config?.batteryIds?.length || 0}B / ${m.config?.chargerIds?.length || 0}Ch`,
                        bom: m.config?.approvedBomVersion || '-',
                        gst: `${m.hsnCode || '-'}/${m.gstRate}%`,
                        sell: formatInr(m.standardSellingPrice),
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
                  'novan-vl-models',
                  [
                    { key: 'modelCode', label: 'VL Model Code' },
                    { key: 'modelName', label: 'VL Model Name' },
                    { key: 'category', label: 'Category' },
                    { key: 'vehicleType', label: 'Vehicle Type' },
                    { key: 'motorWatt', label: 'Motor (W)' },
                    { key: 'hsnCode', label: 'HSN' },
                    { key: 'gstRate', label: 'GST %' },
                    { key: 'standardPurchasePrice', label: 'Std Purchase' },
                    { key: 'standardSellingPrice', label: 'Std Selling' },
                    { key: 'status', label: 'Status' },
                  ],
                  models as unknown as Record<string, unknown>[],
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
              <Plus className="w-4 h-4" /> Create Model
            </button>
          )}
        </div>
      </div>

      <DataTable
        data={models}
        columns={columns}
        keyExtractor={(r) => r.id}
        loading={loading}
        searchPlaceholder="Search VL model code, name, category, motor..."
        searchFilter={(r, q) =>
          r.modelCode.toLowerCase().includes(q) ||
          r.modelName.toLowerCase().includes(q) ||
          r.category.toLowerCase().includes(q) ||
          r.motorType.toLowerCase().includes(q)
        }
      />

      {/* Create / Edit Model Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit VL Model · ${editing.modelCode}` : 'Create Vehicle Model (VL Master)'}
        maxWidthClass="max-w-3xl"
      >
        <form onSubmit={handleSave} className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">VL Model Code *</label>
            <input
              type="text"
              required
              value={form.modelCode}
              onChange={(e) => setForm({ ...form, modelCode: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular uppercase"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">VL Model Name *</label>
            <input
              type="text"
              required
              value={form.modelName}
              onChange={(e) => setForm({ ...form, modelName: e.target.value })}
              placeholder="e.g., NOVAN A1-SP-FLEXI"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
            <input
              type="text"
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Vehicle Type</label>
            <input
              type="text"
              value={form.vehicleType}
              onChange={(e) => setForm({ ...form, vehicleType: e.target.value })}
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
            <label className="block text-xs font-medium text-slate-700 mb-1">Seating / Load Capacity</label>
            <input
              type="text"
              value={form.seatingOrLoadCapacity}
              onChange={(e) => setForm({ ...form, seatingOrLoadCapacity: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Motor Power (Watt)</label>
            <input
              type="number"
              min={0}
              value={form.motorWatt}
              onChange={(e) => setForm({ ...form, motorWatt: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Motor Type</label>
            <input
              type="text"
              value={form.motorType}
              onChange={(e) => setForm({ ...form, motorType: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Controller Spec</label>
            <input
              type="text"
              value={form.controllerSpec}
              onChange={(e) => setForm({ ...form, controllerSpec: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Battery Config Spec</label>
            <input
              type="text"
              value={form.batteryConfigSpec}
              onChange={(e) => setForm({ ...form, batteryConfigSpec: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Charger Spec</label>
            <input
              type="text"
              value={form.chargerSpec}
              onChange={(e) => setForm({ ...form, chargerSpec: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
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
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Linked Finished Product</label>
            <select
              value={form.linkedProductId}
              onChange={(e) => setForm({ ...form, linkedProductId: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            >
              <option value="">None (Optional)</option>
              {products
                .filter((p) => p.productType === 'Finished Vehicle')
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.productCode} · {p.name}
                  </option>
                ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Std Purchase Price (INR)</label>
            <input
              type="number"
              min={0}
              step="0.01"
              value={form.standardPurchasePrice}
              onChange={(e) => setForm({ ...form, standardPurchasePrice: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Std Selling Price (INR)</label>
            <input
              type="number"
              min={0}
              step="0.01"
              value={form.standardSellingPrice}
              onChange={(e) => setForm({ ...form, standardSellingPrice: e.target.value })}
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
          <div className="sm:col-span-3">
            <label className="block text-xs font-medium text-slate-700 mb-1">Warranty Policy</label>
            <input
              type="text"
              value={form.warrantyPolicy}
              onChange={(e) => setForm({ ...form, warrantyPolicy: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div className="sm:col-span-3">
            <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
            <textarea
              rows={2}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div className="sm:col-span-3 flex justify-end gap-2 pt-3 border-t border-slate-200">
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
              {saving ? 'Saving...' : 'Save VL Model'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Vehicle Model Configuration Modal */}
      <Modal
        open={Boolean(configTarget)}
        onClose={() => setConfigTarget(null)}
        title={`Model Configuration · ${configTarget?.modelCode ?? ''} (${configTarget?.modelName ?? ''})`}
        maxWidthClass="max-w-4xl"
      >
        {configTarget && (
          <form onSubmit={handleSaveConfig} className="space-y-5">
            {liveCheck && (liveCheck.errors.length > 0 || liveCheck.warnings.length > 0) ? (
              <div
                className={`rounded-lg p-3 text-xs border ${
                  liveCheck.errors.length > 0
                    ? 'bg-red-50 border-red-200 text-red-800'
                    : 'bg-amber-50 border-amber-200 text-amber-800'
                }`}
              >
                <div className="flex items-center gap-1.5 font-semibold mb-1">
                  <AlertTriangle className="w-4 h-4" />
                  {liveCheck.errors.length > 0 ? 'Compatibility issues found' : 'Configuration notes'}
                </div>
                <ul className="list-disc pl-5 space-y-0.5">
                  {liveCheck.errors.map((err, i) => (
                    <li key={`e-${i}`}>{err}</li>
                  ))}
                  {liveCheck.warnings.map((w, i) => (
                    <li key={`w-${i}`}>{w}</li>
                  ))}
                </ul>
              </div>
            ) : (
              <div className="rounded-lg p-3 text-xs border bg-emerald-50 border-emerald-200 text-emerald-800 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                Configuration compatibility checks passed.
              </div>
            )}

            {/* Colours */}
            <section className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#5B1026]">
                Available Colours ({configForm.colourIds.length} selected)
              </h3>
              {colours.length === 0 ? (
                <p className="text-xs text-slate-500">Add colours in Colour Master first.</p>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {colours.map((c) => {
                    const checked = configForm.colourIds.includes(c.id);
                    return (
                      <label
                        key={c.id}
                        className={`flex items-center gap-2 p-2 rounded-lg border text-xs cursor-pointer transition ${
                          checked
                            ? 'border-[#5B1026] bg-[#FAF5F0] text-[#5B1026] font-semibold'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            const next = toggleId(configForm.colourIds, c.id);
                            setConfigForm({
                              ...configForm,
                              colourIds: next,
                              defaultColourId: next.includes(configForm.defaultColourId)
                                ? configForm.defaultColourId
                                : next[0] || '',
                            });
                          }}
                          className="accent-[#5B1026]"
                        />
                        <span
                          className="w-3.5 h-3.5 rounded-full border border-slate-300 shrink-0"
                          style={{ backgroundColor: c.hexCode }}
                        />
                        <span className="truncate">{c.colourName}</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Batteries */}
            <section className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#5B1026]">
                Compatible Batteries ({configForm.batteryIds.length} selected)
              </h3>
              {batteries.length === 0 ? (
                <p className="text-xs text-slate-500">Add batteries in Battery Master first.</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {batteries.map((b) => {
                    const checked = configForm.batteryIds.includes(b.id);
                    return (
                      <label
                        key={b.id}
                        className={`flex items-center gap-2 p-2.5 rounded-lg border text-xs cursor-pointer transition ${
                          checked
                            ? 'border-[#5B1026] bg-[#FAF5F0] text-[#5B1026] font-semibold'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            const next = toggleId(configForm.batteryIds, b.id);
                            setConfigForm({
                              ...configForm,
                              batteryIds: next,
                              defaultBatteryId: next.includes(configForm.defaultBatteryId)
                                ? configForm.defaultBatteryId
                                : next[0] || '',
                            });
                          }}
                          className="accent-[#5B1026]"
                        />
                        <span className="truncate">
                          {b.batteryCode} · {b.batteryName} ({b.chemistry}, {b.voltage} {b.capacityAh}Ah)
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Chargers */}
            <section className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#5B1026]">
                Compatible Chargers ({configForm.chargerIds.length} selected)
              </h3>
              {chargers.length === 0 ? (
                <p className="text-xs text-slate-500">Add chargers in Charger Master first.</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {chargers.map((ch) => {
                    const checked = configForm.chargerIds.includes(ch.id);
                    const matchesAnyBattery =
                      configForm.batteryIds.length === 0 ||
                      batteries
                        .filter((b) => configForm.batteryIds.includes(b.id))
                        .some((b) => isBatteryChargerCompatible(b, ch));
                    return (
                      <label
                        key={ch.id}
                        className={`flex items-center gap-2 p-2.5 rounded-lg border text-xs cursor-pointer transition ${
                          checked
                            ? matchesAnyBattery
                              ? 'border-[#5B1026] bg-[#FAF5F0] text-[#5B1026] font-semibold'
                              : 'border-red-400 bg-red-50 text-red-800 font-semibold'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            const next = toggleId(configForm.chargerIds, ch.id);
                            setConfigForm({
                              ...configForm,
                              chargerIds: next,
                              defaultChargerId: next.includes(configForm.defaultChargerId)
                                ? configForm.defaultChargerId
                                : next[0] || '',
                            });
                          }}
                          className="accent-[#5B1026]"
                        />
                        <span className="truncate">
                          {ch.chargerCode} · {ch.chargerName} ({ch.compatibleBatteryType}, {ch.outputVoltage}{' '}
                          {ch.outputCurrentAmp}A)
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Defaults, Approved BOM, Warranty, HSN/GST */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t border-slate-200">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Default Colour</label>
                <select
                  value={configForm.defaultColourId}
                  onChange={(e) => setConfigForm({ ...configForm, defaultColourId: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                >
                  <option value="">— Select —</option>
                  {colours
                    .filter((c) => configForm.colourIds.includes(c.id))
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.colourCode} · {c.colourName}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Default Battery</label>
                <select
                  value={configForm.defaultBatteryId}
                  onChange={(e) => setConfigForm({ ...configForm, defaultBatteryId: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                >
                  <option value="">— Select —</option>
                  {batteries
                    .filter((b) => configForm.batteryIds.includes(b.id))
                    .map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.batteryCode} · {b.batteryName}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Default Charger</label>
                <select
                  value={configForm.defaultChargerId}
                  onChange={(e) => setConfigForm({ ...configForm, defaultChargerId: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                >
                  <option value="">— Select —</option>
                  {chargers
                    .filter((ch) => configForm.chargerIds.includes(ch.id))
                    .map((ch) => (
                      <option key={ch.id} value={ch.id}>
                        {ch.chargerCode} · {ch.chargerName}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Approved BOM</label>
                <select
                  value={configForm.approvedBomId}
                  onChange={(e) => setConfigForm({ ...configForm, approvedBomId: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                >
                  <option value="">— None linked —</option>
                  {approvedBomsForTarget.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.bomCode} ({b.revision}) — {b.vehicleModel}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">HSN Code</label>
                <input
                  type="text"
                  value={configForm.hsnCode}
                  onChange={(e) => setConfigForm({ ...configForm, hsnCode: e.target.value })}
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
                  value={configForm.gstRate}
                  onChange={(e) => setConfigForm({ ...configForm, gstRate: Number(e.target.value) || 0 })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block text-xs font-medium text-slate-700 mb-1">Warranty Policy</label>
                <input
                  type="text"
                  value={configForm.warrantyPolicy}
                  onChange={(e) => setConfigForm({ ...configForm, warrantyPolicy: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setConfigTarget(null)}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingConfig || (liveCheck !== null && !liveCheck.ok)}
                className="px-4 py-2 text-sm font-semibold text-white bg-[#5B1026] hover:bg-[#801C3A] rounded-lg disabled:opacity-50"
              >
                {savingConfig ? 'Saving Config...' : 'Save Configuration'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};
