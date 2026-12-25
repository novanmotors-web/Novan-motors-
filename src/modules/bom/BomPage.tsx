import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Ban,
  CheckCircle2,
  Copy,
  Download,
  Edit3,
  GitBranchPlus,
  Layers3,
  Plus,
  Printer,
  Send,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { usePrintPreview } from '../../context/PrintPreviewContext.tsx';
import { extractFriendlyError } from '../../lib/firebase.ts';
import { exportToCsv } from '../../lib/exportUtils.ts';
import { round2 } from '../../lib/gstEngine.ts';
import { computeNextBomVersion, getEffectiveBomStatus } from '../../lib/modelAndLedger.ts';
import { hasPermission } from '../../lib/permissions.ts';
import { formatInr } from '../../lib/validators.ts';
import { listProducts } from '../../services/erpService.ts';
import { listBoms } from '../../services/manufacturingService.ts';
import {
  approveBom,
  createBomRevisionFrom,
  duplicateBomAsDraft,
  listBatteries,
  listChargers,
  listVehicleModels,
  markBomObsolete,
  rejectBom,
  saveBomDraft,
  submitBomForApproval,
} from '../../services/vehicleConfigService.ts';
import type {
  BatteryMaster,
  BillOfMaterials,
  BomComponent,
  BomComponentCategory,
  BomStatus,
  ChargerMaster,
  Product,
  VehicleModel,
} from '../../types/erp.ts';
import { computeIndianFinancialYear, type PrintableDocument } from '../../types/printDocument.ts';
import { DataTable, type TableColumn } from '../../components/common/DataTable.tsx';
import { Modal } from '../../components/common/Modal.tsx';

interface BomPageProps {
  onNotify: (type: 'success' | 'error', text: string) => void;
}

const CATEGORIES: BomComponentCategory[] = [
  'Battery',
  'Charger',
  'Motor',
  'Controller',
  'Other Components',
];

const STATUS_STYLE: Record<BomStatus, string> = {
  Draft: 'bg-slate-100 text-slate-700 border-slate-300',
  'Pending Approval': 'bg-amber-50 text-amber-800 border-amber-300',
  Approved: 'bg-emerald-50 text-emerald-800 border-emerald-300',
  Obsolete: 'bg-rose-50 text-rose-700 border-rose-200 line-through',
};

export const BomPage: React.FC<BomPageProps> = ({ onNotify }) => {
  const { actor, profile, company } = useAuth();
  const { openPrintPreview } = usePrintPreview();

  const [boms, setBoms] = useState<BillOfMaterials[]>([]);
  const [vlModels, setVlModels] = useState<VehicleModel[]>([]);
  const [batteries, setBatteries] = useState<BatteryMaster[]>([]);
  const [chargers, setChargers] = useState<ChargerMaster[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<BillOfMaterials | null>(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    bomCode: '',
    vlModelId: '',
    vehicleModel: '',
    finishedProductId: '',
    revision: 'V1.0',
    versionNumber: 1,
    effectiveDate: new Date().toISOString().slice(0, 10),
    revisionDate: new Date().toISOString().slice(0, 10),
    notes: '',
  });
  const [components, setComponents] = useState<BomComponent[]>([]);
  const [statusFilter, setStatusFilter] = useState<'ALL' | BomStatus>('ALL');

  const canAdd = hasPermission(profile, 'bom', 'add');
  const canEdit = hasPermission(profile, 'bom', 'edit');
  const canApprove = hasPermission(profile, 'bom', 'approve') || Boolean(profile?.isAdmin);
  const canPrint = hasPermission(profile, 'bom', 'print');
  const canExport = hasPermission(profile, 'bom', 'export') || canPrint;

  const load = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    try {
      const [b, m, bat, chg, p] = await Promise.all([
        listBoms(actor),
        listVehicleModels(actor),
        listBatteries(actor),
        listChargers(actor),
        listProducts(actor),
      ]);
      setBoms(b);
      setVlModels(m);
      setBatteries(bat);
      setChargers(chg);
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

  const finishedVehicles = useMemo(
    () => products.filter((p) => p.productType === 'Finished Vehicle'),
    [products],
  );

  const filteredBoms = useMemo(
    () =>
      statusFilter === 'ALL'
        ? boms
        : boms.filter((b) => getEffectiveBomStatus(b) === statusFilter),
    [boms, statusFilter],
  );

  const openCreate = () => {
    setEditing(null);
    const model = vlModels[0];
    const fv = finishedVehicles[0] ?? products[0];
    const nextCode = model ? `BOM-${model.modelCode}` : `BOM-${String(boms.length + 1).padStart(3, '0')}`;
    const existingForModel = model
      ? boms.filter((b) => b.vlModelId === model.id)
      : [];
    const { versionNumber, revision } = computeNextBomVersion(existingForModel);
    const today = new Date().toISOString().slice(0, 10);

    setForm({
      bomCode: nextCode,
      vlModelId: model?.id || '',
      vehicleModel: model?.modelName || '',
      finishedProductId: model?.linkedProductId || fv?.id || '',
      revision,
      versionNumber,
      effectiveDate: today,
      revisionDate: today,
      notes: '',
    });
    setComponents([]);
    setModalOpen(true);
  };

  const openEditDraft = (bom: BillOfMaterials) => {
    const eff = getEffectiveBomStatus(bom);
    if (eff === 'Approved' || eff === 'Obsolete') {
      onNotify('error', `${bom.bomCode} (${bom.revision}) is ${eff}. Use "New Revision" to create an editable draft.`);
      return;
    }
    setEditing(bom);
    setForm({
      bomCode: bom.bomCode,
      vlModelId: bom.vlModelId || '',
      vehicleModel: bom.vehicleModel,
      finishedProductId: bom.finishedProductId || '',
      revision: bom.revision,
      versionNumber: bom.versionNumber || 1,
      effectiveDate: bom.effectiveDate,
      revisionDate: bom.revisionDate || bom.effectiveDate,
      notes: bom.notes || '',
    });
    setComponents(bom.components.map((c) => ({ ...c })));
    setModalOpen(true);
  };

  const addComponentRow = (category: BomComponentCategory) => {
    if (category === 'Battery' && batteries.length > 0) {
      const b = batteries[0];
      setComponents((prev) => [
        ...prev,
        {
          productId: b.id,
          productCode: b.batteryCode,
          componentName: b.batteryName,
          category: 'Battery',
          sourceType: 'battery',
          sourceId: b.id,
          batteryCode: b.batteryCode,
          requiredQty: b.quantityPerVehicle || 1,
          unit: 'SET',
          standardCost: b.purchasePrice || 0,
        },
      ]);
      return;
    }
    if (category === 'Charger' && chargers.length > 0) {
      const ch = chargers[0];
      setComponents((prev) => [
        ...prev,
        {
          productId: ch.id,
          productCode: ch.chargerCode,
          componentName: ch.chargerName,
          category: 'Charger',
          sourceType: 'charger',
          sourceId: ch.id,
          chargerCode: ch.chargerCode,
          requiredQty: 1,
          unit: 'NOS',
          standardCost: ch.purchasePrice || 0,
        },
      ]);
      return;
    }
    const p = products[0];
    if (!p) return onNotify('error', 'No products or components available in Master Data yet.');
    setComponents((prev) => [
      ...prev,
      {
        productId: p.id,
        productCode: p.productCode,
        componentName: p.name,
        category,
        sourceType: 'product',
        sourceId: p.id,
        requiredQty: 1,
        unit: p.unit || 'NOS',
        standardCost: p.purchasePrice || 0,
      },
    ]);
  };

  const totalStdCost = round2(
    components.reduce((s, c) => s + (Number(c.requiredQty) || 0) * (Number(c.standardCost) || 0), 0),
  );

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actor) return;
    if (components.length === 0) return onNotify('error', 'Add at least one component to this BOM.');
    const vlModel = vlModels.find((m) => m.id === form.vlModelId);
    const fp = products.find((p) => p.id === form.finishedProductId);

    setSaving(true);
    try {
      await saveBomDraft(
        actor,
        {
          bomCode: form.bomCode,
          bomNumber: `${form.bomCode}-${form.revision}`,
          vlModelId: vlModel?.id || form.vlModelId,
          vlModelCode: vlModel?.modelCode || '',
          vlModelName: vlModel?.modelName || form.vehicleModel,
          vehicleModel: vlModel?.modelName || form.vehicleModel || fp?.name || 'EV Model',
          finishedProductId: fp?.id || '',
          finishedProductName: fp?.name || vlModel?.modelName || '',
          revision: form.revision,
          versionNumber: form.versionNumber,
          effectiveDate: form.effectiveDate,
          revisionDate: form.revisionDate,
          notes: form.notes,
          components,
        },
        editing || undefined,
      );
      onNotify('success', editing ? 'BOM draft updated.' : 'BOM draft created.');
      setModalOpen(false);
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleAction = async (
    label: string,
    fn: () => Promise<unknown>,
  ) => {
    try {
      await fn();
      onNotify('success', label);
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    }
  };

  const openBomPrintPreview = (bom: BillOfMaterials) => {
    const eff = getEffectiveBomStatus(bom);
    const printable: PrintableDocument = {
      id: `bom-${bom.id}`,
      docType: 'report',
      docTitle: 'Bill of Materials (BOM) Sheet',
      docNumber: `${bom.bomCode} (${bom.revision})`,
      docDate: bom.effectiveDate,
      financialYear: computeIndianFinancialYear(),
      status: eff,
      orientation: 'portrait',
      filenamePrefix: `NOVAN_BOM_${bom.bomCode}`,
      party: {
        heading: 'Vehicle Model',
        name: bom.vlModelName || bom.vehicleModel,
        subtitle: bom.vlModelCode ? `VL Code: ${bom.vlModelCode}` : undefined,
        lines: [
          bom.finishedProductName ? `Finished SKU: ${bom.finishedProductName}` : '',
          `Revision Date: ${bom.revisionDate || bom.effectiveDate}`,
        ].filter(Boolean),
      },
      secondaryParty: {
        heading: 'Approval Trail',
        name: eff,
        lines: [
          bom.submittedBy ? `Submitted By: ${bom.submittedBy}` : '',
          bom.approvedBy ? `Approved By: ${bom.approvedBy}` : '',
          `Total Components: ${bom.components.length}`,
        ].filter(Boolean),
      },
      columns: [
        { key: 'idx', label: '#', align: 'center', widthPct: 6, mono: true },
        { key: 'cat', label: 'Category', align: 'left', widthPct: 18 },
        { key: 'code', label: 'Code', align: 'left', widthPct: 16, mono: true },
        { key: 'name', label: 'Component Name', align: 'left', widthPct: 28 },
        { key: 'qty', label: 'Qty/EV', align: 'right', widthPct: 10, mono: true },
        { key: 'rate', label: 'Std Cost', align: 'right', widthPct: 11, mono: true },
        { key: 'line', label: 'Line Total', align: 'right', widthPct: 11, mono: true },
      ],
      rows: bom.components.map((c, idx) => ({
        cells: {
          idx: String(idx + 1),
          cat: c.category || 'Other Components',
          code: c.batteryCode || c.chargerCode || c.productCode,
          name: c.componentName,
          qty: `${c.requiredQty} ${c.unit}`,
          rate: formatInr(c.standardCost),
          line: formatInr(c.requiredQty * c.standardCost),
        },
      })),
      totals: [
        {
          label: 'Total Standard BOM Cost / EV',
          value: formatInr(bom.totalStandardCost),
          bold: true,
          accent: true,
          dividerBefore: true,
        },
      ],
      callout: bom.notes ? { title: 'Revision Notes', body: bom.notes } : undefined,
      showCompanyStamp: true,
      signatures: [
        'Prepared By (Engineering)',
        `Approved By (${company?.legalName || company?.name || 'NOVAN MOTORS'})`,
      ],
    };
    openPrintPreview(printable);
  };

  const columns: TableColumn<BillOfMaterials>[] = [
    {
      key: 'code',
      header: 'BOM / Version',
      render: (r) => (
        <div>
          <div className="font-mono-tabular font-bold text-[#5B1026]">{r.bomCode}</div>
          <div className="text-[11px] font-mono-tabular text-slate-500">
            {r.revision} · Eff {r.effectiveDate}
          </div>
        </div>
      ),
    },
    {
      key: 'model',
      header: 'VL Model',
      render: (r) => (
        <div>
          <div className="font-semibold text-slate-900">
            {r.vlModelName || r.vehicleModel}
            {r.vlModelCode && (
              <span className="ml-1.5 text-[11px] font-mono-tabular text-[#5B1026]">
                ({r.vlModelCode})
              </span>
            )}
          </div>
          <div className="text-xs text-slate-500">
            {r.components.length} components
            {r.approvedBy ? ` · Approved by ${r.approvedBy}` : ''}
          </div>
        </div>
      ),
    },
    {
      key: 'cost',
      header: 'Std BOM Cost',
      align: 'right',
      render: (r) => (
        <span className="font-mono-tabular font-semibold text-slate-900">
          {formatInr(r.totalStandardCost)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Workflow Status',
      render: (r) => {
        const eff = getEffectiveBomStatus(r);
        return (
          <span className={`inline-flex px-2 py-0.5 text-[11px] font-semibold rounded border ${STATUS_STYLE[eff]}`}>
            {eff}
          </span>
        );
      },
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      hideOnPrint: true,
      render: (r) => {
        const eff = getEffectiveBomStatus(r);
        return (
          <div className="inline-flex flex-wrap items-center gap-1 justify-end">
            {canPrint && (
              <button
                type="button"
                onClick={() => openBomPrintPreview(r)}
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#5B1026] border border-[#D4AF75] bg-[#FAF5F0] rounded hover:bg-[#F5EBD9]"
                title="Print Preview / PDF"
              >
                <Printer className="w-3 h-3" /> Print
              </button>
            )}
            {canEdit && eff === 'Draft' && (
              <>
                <button
                  type="button"
                  onClick={() => openEditDraft(r)}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 border border-slate-300 rounded hover:bg-slate-50"
                >
                  <Edit3 className="w-3 h-3" /> Edit
                </button>
                <button
                  type="button"
                  onClick={() =>
                    actor &&
                    void handleAction(
                      `Submitted ${r.bomCode} (${r.revision}) for approval.`,
                      () => submitBomForApproval(actor, r),
                    )
                  }
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-amber-800 border border-amber-300 bg-amber-50 rounded hover:bg-amber-100"
                >
                  <Send className="w-3 h-3" /> Submit
                </button>
              </>
            )}
            {canApprove && (eff === 'Pending Approval' || eff === 'Draft') && (
              <button
                type="button"
                onClick={() =>
                  actor &&
                  void handleAction(
                    `Approved ${r.bomCode} (${r.revision}) — locked as immutable revision.`,
                    () => approveBom(actor, r),
                  )
                }
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-emerald-800 border border-emerald-300 bg-emerald-50 rounded hover:bg-emerald-100"
              >
                <CheckCircle2 className="w-3 h-3" /> Approve
              </button>
            )}
            {canApprove && eff === 'Pending Approval' && (
              <button
                type="button"
                onClick={() =>
                  actor &&
                  void handleAction(
                    `Returned ${r.bomCode} (${r.revision}) to Draft.`,
                    () => rejectBom(actor, r, 'Returned for review'),
                  )
                }
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-red-700 border border-red-200 bg-red-50 rounded hover:bg-red-100"
              >
                <XCircle className="w-3 h-3" /> Reject
              </button>
            )}
            {canAdd && eff === 'Approved' && (
              <button
                type="button"
                onClick={() =>
                  actor &&
                  void handleAction(
                    `Created new editable revision draft from ${r.bomCode} (${r.revision}).`,
                    () => createBomRevisionFrom(actor, r, boms),
                  )
                }
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#5B1026] border border-[#5B1026]/40 bg-white rounded hover:bg-[#FAF5F0]"
                title="Create new revision without editing historical BOM"
              >
                <GitBranchPlus className="w-3 h-3" /> Revise
              </button>
            )}
            {canAdd && (
              <button
                type="button"
                onClick={() =>
                  actor &&
                  void handleAction(
                    `Duplicated ${r.bomCode} as a new Draft.`,
                    () => duplicateBomAsDraft(actor, r),
                  )
                }
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-600 border border-slate-200 rounded hover:bg-slate-50"
                title="Duplicate BOM"
              >
                <Copy className="w-3 h-3" />
              </button>
            )}
            {canApprove && eff === 'Approved' && (
              <button
                type="button"
                onClick={() =>
                  actor &&
                  void handleAction(
                    `Marked ${r.bomCode} (${r.revision}) as Obsolete.`,
                    () => markBomObsolete(actor, r),
                  )
                }
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-rose-700 border border-rose-200 rounded hover:bg-rose-50"
                title="Mark Obsolete"
              >
                <Ban className="w-3 h-3" />
              </button>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#5B1026]/10 text-[#5B1026] flex items-center justify-center shrink-0">
            <Layers3 className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">BOM Configuration &amp; Revisions</h1>
            <p className="text-xs text-slate-500">
              {boms.length} BOM records · Approved revisions are locked immutable; revise to update components
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'ALL' | BomStatus)}
            className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
          >
            <option value="ALL">All Statuses</option>
            <option value="Draft">Draft</option>
            <option value="Pending Approval">Pending Approval</option>
            <option value="Approved">Approved</option>
            <option value="Obsolete">Obsolete</option>
          </select>
          {canExport && (
            <button
              type="button"
              onClick={() =>
                exportToCsv(
                  'novan-bom-register',
                  [
                    { key: 'bomCode', label: 'BOM Code' },
                    { key: 'revision', label: 'Version' },
                    { key: 'vlModelCode', label: 'VL Model Code' },
                    { key: 'vehicleModel', label: 'VL Model Name' },
                    { key: 'effectiveDate', label: 'Effective Date' },
                    { key: 'bomStatus', label: 'Status' },
                    { key: 'totalStandardCost', label: 'Std Cost (INR)' },
                    { key: 'approvedBy', label: 'Approved By' },
                  ],
                  filteredBoms.map((b) => ({
                    ...b,
                    bomStatus: getEffectiveBomStatus(b),
                  })) as unknown as Record<string, unknown>[],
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
              <Plus className="w-4 h-4" /> Create BOM Draft
            </button>
          )}
        </div>
      </div>

      <DataTable
        data={filteredBoms}
        columns={columns}
        keyExtractor={(r) => r.id}
        loading={loading}
        searchPlaceholder="Search BOM code, VL model, revision..."
        searchFilter={(r, q) =>
          r.bomCode.toLowerCase().includes(q) ||
          (r.vlModelCode || '').toLowerCase().includes(q) ||
          (r.vlModelName || r.vehicleModel).toLowerCase().includes(q) ||
          r.revision.toLowerCase().includes(q)
        }
      />

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit BOM Draft · ${editing.bomCode} (${editing.revision})` : 'Create BOM Configuration Draft'}
        maxWidthClass="max-w-4xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">BOM Code *</label>
              <input
                type="text"
                required
                value={form.bomCode}
                onChange={(e) => setForm({ ...form, bomCode: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular uppercase"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Vehicle Model (VL Master)</label>
              <select
                value={form.vlModelId}
                onChange={(e) => {
                  const m = vlModels.find((x) => x.id === e.target.value);
                  setForm({
                    ...form,
                    vlModelId: e.target.value,
                    vehicleModel: m?.modelName || form.vehicleModel,
                    bomCode: m && !editing ? `BOM-${m.modelCode}` : form.bomCode,
                    finishedProductId: m?.linkedProductId || form.finishedProductId,
                  });
                }}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="">— Select VL Model —</option>
                {vlModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.modelCode} · {m.modelName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Version / Revision *</label>
              <input
                type="text"
                required
                value={form.revision}
                onChange={(e) => setForm({ ...form, revision: e.target.value.toUpperCase() })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular uppercase"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Finished Product SKU</label>
              <select
                value={form.finishedProductId}
                onChange={(e) => setForm({ ...form, finishedProductId: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="">— Optional —</option>
                {(finishedVehicles.length > 0 ? finishedVehicles : products).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.productCode} · {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Effective Date *</label>
              <input
                type="date"
                required
                value={form.effectiveDate}
                onChange={(e) => setForm({ ...form, effectiveDate: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Revision Date</label>
              <input
                type="date"
                value={form.revisionDate}
                onChange={(e) => setForm({ ...form, revisionDate: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <div className="bg-[#FAF5F0] px-4 py-2.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold">
              <span className="text-[#5B1026]">Components by Category (per 1 Vehicle)</span>
              <div className="flex flex-wrap gap-1.5">
                {CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => addComponentRow(cat)}
                    className="px-2 py-1 rounded bg-white border border-[#D4AF75] text-[#5B1026] hover:bg-[#F5EBD9] text-[11px]"
                  >
                    + {cat}
                  </button>
                ))}
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr>
                    <th className="p-2 text-left">Category</th>
                    <th className="p-2 text-left">Component / Master Item</th>
                    <th className="p-2 text-right">Qty/EV</th>
                    <th className="p-2 text-right">Std Cost (₹)</th>
                    <th className="p-2 text-right">Line Total</th>
                    <th className="p-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {components.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-6 text-center text-slate-400">
                        Use the category buttons above to add Battery, Charger, Motor, Controller, or Other Components.
                      </td>
                    </tr>
                  ) : (
                    components.map((c, idx) => {
                      const cat = c.category || 'Other Components';
                      const isBat = cat === 'Battery' && batteries.length > 0;
                      const isChg = cat === 'Charger' && chargers.length > 0;
                      return (
                        <tr key={idx}>
                          <td className="p-2">
                            <select
                              value={cat}
                              onChange={(e) =>
                                setComponents((prev) =>
                                  prev.map((x, i) =>
                                    i === idx ? { ...x, category: e.target.value as BomComponentCategory } : x,
                                  ),
                                )
                              }
                              className="px-2 py-1 border border-slate-300 rounded text-[11px]"
                            >
                              {CATEGORIES.map((k) => (
                                <option key={k} value={k}>
                                  {k}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="p-2">
                            <select
                              value={c.productId}
                              onChange={(e) => {
                                const val = e.target.value;
                                if (isBat) {
                                  const b = batteries.find((x) => x.id === val);
                                  if (!b) return;
                                  setComponents((prev) =>
                                    prev.map((x, i) =>
                                      i === idx
                                        ? {
                                            ...x,
                                            productId: b.id,
                                            productCode: b.batteryCode,
                                            componentName: b.batteryName,
                                            sourceType: 'battery',
                                            sourceId: b.id,
                                            batteryCode: b.batteryCode,
                                            unit: 'SET',
                                            standardCost: b.purchasePrice,
                                          }
                                        : x,
                                    ),
                                  );
                                } else if (isChg) {
                                  const ch = chargers.find((x) => x.id === val);
                                  if (!ch) return;
                                  setComponents((prev) =>
                                    prev.map((x, i) =>
                                      i === idx
                                        ? {
                                            ...x,
                                            productId: ch.id,
                                            productCode: ch.chargerCode,
                                            componentName: ch.chargerName,
                                            sourceType: 'charger',
                                            sourceId: ch.id,
                                            chargerCode: ch.chargerCode,
                                            unit: 'NOS',
                                            standardCost: ch.purchasePrice,
                                          }
                                        : x,
                                    ),
                                  );
                                } else {
                                  const p = products.find((x) => x.id === val);
                                  if (!p) return;
                                  setComponents((prev) =>
                                    prev.map((x, i) =>
                                      i === idx
                                        ? {
                                            ...x,
                                            productId: p.id,
                                            productCode: p.productCode,
                                            componentName: p.name,
                                            sourceType: 'product',
                                            sourceId: p.id,
                                            unit: p.unit,
                                            standardCost: p.purchasePrice,
                                          }
                                        : x,
                                    ),
                                  );
                                }
                              }}
                              className="w-60 px-2 py-1 border border-slate-300 rounded"
                            >
                              {isBat
                                ? batteries.map((b) => (
                                    <option key={b.id} value={b.id}>
                                      {b.batteryCode} · {b.batteryName} ({b.chemistry})
                                    </option>
                                  ))
                                : isChg
                                  ? chargers.map((ch) => (
                                      <option key={ch.id} value={ch.id}>
                                        {ch.chargerCode} · {ch.chargerName}
                                      </option>
                                    ))
                                  : products.map((p) => (
                                      <option key={p.id} value={p.id}>
                                        {p.productCode} · {p.name}
                                      </option>
                                    ))}
                            </select>
                          </td>
                          <td className="p-2 text-right">
                            <input
                              type="number"
                              min={0.01}
                              step="0.01"
                              value={c.requiredQty}
                              onChange={(e) =>
                                setComponents((prev) =>
                                  prev.map((x, i) =>
                                    i === idx ? { ...x, requiredQty: Math.max(0.01, Number(e.target.value) || 1) } : x,
                                  ),
                                )
                              }
                              className="w-20 px-2 py-1 border border-slate-300 rounded text-right font-mono-tabular"
                            />
                          </td>
                          <td className="p-2 text-right">
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              value={c.standardCost}
                              onChange={(e) =>
                                setComponents((prev) =>
                                  prev.map((x, i) =>
                                    i === idx ? { ...x, standardCost: Number(e.target.value) || 0 } : x,
                                  ),
                                )
                              }
                              className="w-24 px-2 py-1 border border-slate-300 rounded text-right font-mono-tabular"
                            />
                          </td>
                          <td className="p-2 text-right font-mono-tabular font-semibold">
                            {formatInr(c.requiredQty * c.standardCost)}
                          </td>
                          <td className="p-2 text-right">
                            <button
                              type="button"
                              onClick={() => setComponents((prev) => prev.filter((_, i) => i !== idx))}
                              className="text-slate-400 hover:text-red-600 p-1"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Revision / Engineering Notes</label>
            <input
              type="text"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-slate-200">
            <div className="text-sm font-bold font-mono-tabular text-[#5B1026]">
              Standard BOM Cost / EV: {formatInr(totalStdCost)}
            </div>
            <div className="flex gap-2">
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
                {saving ? 'Saving Draft...' : 'Save BOM Draft'}
              </button>
            </div>
          </div>
        </form>
      </Modal>
    </div>
  );
};
