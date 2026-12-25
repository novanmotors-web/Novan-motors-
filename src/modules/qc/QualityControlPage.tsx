import React, { useCallback, useEffect, useState } from 'react';
import { ClipboardList, Plus, Printer } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { usePrintPreview } from '../../context/PrintPreviewContext.tsx';
import { extractFriendlyError } from '../../lib/firebase.ts';
import { hasPermission } from '../../lib/permissions.ts';
import {
  listQualityChecks,
  listVehicleSerials,
  saveQualityCheck,
} from '../../services/manufacturingService.ts';
import {
  buildQualityCheckDocument,
  buildTabularReportDocument,
} from '../../utils/printAdapters.ts';
import type { QualityCheck, VehicleSerial } from '../../types/erp.ts';
import { DataTable, type TableColumn } from '../../components/common/DataTable.tsx';
import { Modal } from '../../components/common/Modal.tsx';
import { PrintHeader } from '../../components/common/PrintHeader.tsx';
import { StatusBadge } from '../../components/common/StatusBadge.tsx';

interface QualityControlPageProps {
  onNotify: (type: 'success' | 'error', text: string) => void;
}

const DEFAULT_CHECKLIST = [
  'Chassis weld integrity & paint finish',
  'BLDC motor alignment & wiring harness',
  'Controller cut-off & throttle response',
  'Battery voltage & terminal torque check',
  'Hydraulic/drum brake & suspension road test',
  'Headlamp, indicator, wiper & horn electricals',
];

export const QualityControlPage: React.FC<QualityControlPageProps> = ({ onNotify }) => {
  const { actor, profile, company } = useAuth();
  const { openPrintPreview } = usePrintPreview();
  const [checks, setChecks] = useState<QualityCheck[]>([]);
  const [serials, setSerials] = useState<VehicleSerial[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    inspectionNumber: '',
    vehicleSerialId: '',
    stage: 'Final Inspection' as QualityCheck['stage'],
    inspector: profile?.displayName || '',
    inspectionDate: new Date().toISOString().slice(0, 10),
    testResult: 'Passed' as QualityCheck['testResult'],
    defects: '',
    correctiveAction: '',
    remarks: '',
  });
  const [checklist, setChecklist] = useState(
    DEFAULT_CHECKLIST.map((item) => ({ item, passed: true })),
  );

  const canAdd = hasPermission(profile, 'qc', 'add');
  const canPrint = hasPermission(profile, 'qc', 'print');

  const load = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    try {
      const [qc, ser] = await Promise.all([
        listQualityChecks(actor),
        listVehicleSerials(actor),
      ]);
      setChecks(qc);
      setSerials(ser);
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setLoading(false);
    }
  }, [actor, onNotify]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actor) return;
    const veh = serials.find((s) => s.id === form.vehicleSerialId);
    if (!veh) return onNotify('error', 'Select a registered vehicle serial.');
    setSaving(true);
    try {
      await saveQualityCheck(actor, {
        inspectionNumber: form.inspectionNumber.trim().toUpperCase(),
        productionOrderId: veh.productionOrderId,
        vehicleSerialId: veh.id,
        vehicleNumber: veh.vehicleNumber,
        chassisNumber: veh.chassisNumber,
        vehicleModel: veh.vehicleModel,
        stage: form.stage,
        inspector: form.inspector.trim(),
        inspectionDate: form.inspectionDate,
        checklistResults: checklist,
        testResult: form.testResult,
        defects: form.defects,
        correctiveAction: form.correctiveAction,
        remarks: form.remarks,
      });
      onNotify('success', `QC ${form.inspectionNumber} saved (${form.testResult}).`);
      setModalOpen(false);
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const columns: TableColumn<QualityCheck>[] = [
    {
      key: 'qc',
      header: 'Inspection No.',
      render: (r) => (
        <div>
          <div className="font-mono-tabular font-semibold">{r.inspectionNumber}</div>
          <div className="text-xs text-slate-500 font-mono-tabular">{r.inspectionDate}</div>
        </div>
      ),
    },
    {
      key: 'veh',
      header: 'Vehicle / Chassis',
      render: (r) => (
        <div>
          <div className="font-mono-tabular font-medium text-slate-900">{r.chassisNumber}</div>
          <div className="text-xs text-slate-500">{r.vehicleModel} · {r.stage}</div>
        </div>
      ),
    },
    {
      key: 'insp',
      header: 'Inspector',
      render: (r) => <span className="text-xs text-slate-700">{r.inspector}</span>,
    },
    {
      key: 'res',
      header: 'Result',
      render: (r) => (
        <StatusBadge
          status={r.testResult === 'Passed' ? 'accepted' : r.testResult === 'Rejected' ? 'failed' : 'pending'}
          label={r.testResult}
        />
      ),
    },
    {
      key: 'actions',
      header: 'Print',
      align: 'right',
      hideOnPrint: true,
      render: (r) =>
        canPrint ? (
          <button
            type="button"
            onClick={() =>
              openPrintPreview(
                buildQualityCheckDocument(r, {
                  companyLegalName: company?.legalName || company?.name,
                }),
              )
            }
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#5B1026] border border-[#D4AF75] rounded-md hover:bg-[#FAF5F0]"
          >
            <Printer className="w-3.5 h-3.5" /> Report
          </button>
        ) : null,
    },
  ];

  return (
    <div id="print-qc-register" className="space-y-5">
      <PrintHeader title="Quality Control Register" subtitle="Vehicle Inspection & Road Test Summary" />
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#7A0C1B]/10 text-[#7A0C1B] flex items-center justify-center shrink-0">
            <ClipboardList className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Quality Control & Inspection (QC)</h1>
            <p className="text-xs text-slate-500">
              {checks.length} inspections · Passed vehicles automatically become Available for GST Billing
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
                    id: 'qc-inspection-register',
                    title: 'Quality Control Inspection Register',
                    subtitle: `${checks.length} Vehicle Inspections`,
                    filenamePrefix: 'NOVAN_QC_REGISTER',
                    orientation: 'landscape',
                    columns: [
                      { key: 'qc', label: 'Inspection No.', align: 'left', widthPct: 16, mono: true },
                      { key: 'date', label: 'Date', align: 'center', widthPct: 12, mono: true },
                      { key: 'ch', label: 'Chassis No.', align: 'left', widthPct: 18, mono: true },
                      { key: 'model', label: 'Model', align: 'left', widthPct: 16 },
                      { key: 'stage', label: 'Stage', align: 'left', widthPct: 16 },
                      { key: 'insp', label: 'Inspector', align: 'left', widthPct: 12 },
                      { key: 'res', label: 'Result', align: 'center', widthPct: 10 },
                    ],
                    rows: checks.map((c) => ({
                      cells: {
                        qc: c.inspectionNumber,
                        date: c.inspectionDate,
                        ch: c.chassisNumber,
                        model: c.vehicleModel,
                        stage: c.stage,
                        insp: c.inspector || '-',
                        res: c.testResult,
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
          {canAdd && (
            <button
              type="button"
              onClick={() => {
                setForm((f) => ({
                  ...f,
                  inspectionNumber: `NM/QC/${String(checks.length + 1).padStart(4, '0')}`,
                  vehicleSerialId: serials[0]?.id ?? '',
                  inspector: profile?.displayName || '',
                }));
                setChecklist(DEFAULT_CHECKLIST.map((item) => ({ item, passed: true })));
                setModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-lg"
            >
              <Plus className="w-4 h-4" /> Log QC Inspection
            </button>
          )}
        </div>
      </div>

      <DataTable
        data={checks}
        columns={columns}
        keyExtractor={(r) => r.id}
        loading={loading}
        searchPlaceholder="Search QC number, chassis, inspector..."
        searchFilter={(r, q) =>
          r.inspectionNumber.toLowerCase().includes(q) ||
          r.chassisNumber.toLowerCase().includes(q) ||
          r.inspector.toLowerCase().includes(q)
        }
      />

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Vehicle Quality Control Checklist" maxWidthClass="max-w-2xl">
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Inspection No. *</label>
              <input
                type="text"
                required
                value={form.inspectionNumber}
                onChange={(e) => setForm({ ...form, inspectionNumber: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Vehicle / Chassis *</label>
              <select
                required
                value={form.vehicleSerialId}
                onChange={(e) => setForm({ ...form, vehicleSerialId: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="">Select Registered Vehicle</option>
                {serials.map((s) => (
                  <option key={s.id} value={s.id}>{s.chassisNumber} · {s.vehicleModel} ({s.qcStatus})</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">QC Stage</label>
              <select
                value={form.stage}
                onChange={(e) => setForm({ ...form, stage: e.target.value as QualityCheck['stage'] })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="Incoming Material">Incoming Material</option>
                <option value="Assembly Inspection">Assembly Inspection</option>
                <option value="Electrical Inspection">Electrical Inspection</option>
                <option value="Mechanical Inspection">Mechanical Inspection</option>
                <option value="Road Test">Road Test</option>
                <option value="Final Inspection">Final Inspection</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Test Decision *</label>
              <select
                value={form.testResult}
                onChange={(e) => setForm({ ...form, testResult: e.target.value as QualityCheck['testResult'] })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="Passed">Passed (Approve as Available)</option>
                <option value="Rework">Rework Required</option>
                <option value="Rejected">Rejected</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Inspector Name *</label>
              <input
                type="text"
                required
                value={form.inspector}
                onChange={(e) => setForm({ ...form, inspector: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Date</label>
              <input
                type="date"
                value={form.inspectionDate}
                onChange={(e) => setForm({ ...form, inspectionDate: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="border border-slate-200 rounded-xl p-3 space-y-2 bg-slate-50/70">
            <div className="text-xs font-semibold text-slate-700">Inspection Checklist</div>
            {checklist.map((c, idx) => (
              <label key={c.item} className="flex items-center gap-2 text-xs text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={c.passed}
                  onChange={(e) =>
                    setChecklist((prev) =>
                      prev.map((x, i) => (i === idx ? { ...x, passed: e.target.checked } : x)),
                    )
                  }
                  className="rounded border-slate-300 text-[#7A0C1B]"
                />
                <span>{c.item}</span>
              </label>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Defects Found (if any)</label>
              <input
                type="text"
                value={form.defects}
                onChange={(e) => setForm({ ...form, defects: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Corrective Action</label>
              <input
                type="text"
                value={form.correctiveAction}
                onChange={(e) => setForm({ ...form, correctiveAction: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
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
              className="px-4 py-2 text-sm font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-lg disabled:opacity-60"
            >
              {saving ? 'Saving...' : 'Submit QC Inspection'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
