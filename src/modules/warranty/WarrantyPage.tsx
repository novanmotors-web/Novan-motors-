import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Download, Plus, Printer, ShieldAlert } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { usePrintPreview } from '../../context/PrintPreviewContext.tsx';
import { extractFriendlyError } from '../../lib/firebase.ts';
import { hasPermission } from '../../lib/permissions.ts';
import { exportToCsv } from '../../lib/exportUtils.ts';
import { listVehicleSerials } from '../../services/manufacturingService.ts';
import { DEFAULT_CATALOG_CONFIG, getOrInitCatalogConfig } from '../../services/partyService.ts';
import { listWarrantyRecords, saveWarrantyRecord } from '../../services/dispatchServiceWarrantyService.ts';
import {
  buildTabularReportDocument,
  buildWarrantyCertificateDocument,
} from '../../utils/printAdapters.ts';
import type { CatalogConfig, VehicleSerial, WarrantyRecord } from '../../types/erp.ts';
import { DataTable, type TableColumn } from '../../components/common/DataTable.tsx';
import { Modal } from '../../components/common/Modal.tsx';
import { PrintHeader } from '../../components/common/PrintHeader.tsx';
import { StatusBadge } from '../../components/common/StatusBadge.tsx';

interface WarrantyPageProps {
  onNotify: (type: 'success' | 'error', text: string) => void;
}

function addMonths(dateStr: string, months: number): string {
  const d = new Date(dateStr || Date.now());
  d.setMonth(d.getMonth() + months);
  return d.toISOString().slice(0, 10);
}

function daysUntil(dateStr: string): number {
  const target = new Date(dateStr).getTime();
  const now = new Date().setHours(0, 0, 0, 0);
  return Math.ceil((target - now) / (1000 * 60 * 60 * 24));
}

export const WarrantyPage: React.FC<WarrantyPageProps> = ({ onNotify }) => {
  const { actor, profile, company } = useAuth();
  const { openPrintPreview } = usePrintPreview();
  const [records, setRecords] = useState<WarrantyRecord[]>([]);
  const [serials, setSerials] = useState<VehicleSerial[]>([]);
  const [rules, setRules] = useState<CatalogConfig['warrantyRules']>(
    DEFAULT_CATALOG_CONFIG.warrantyRules,
  );
  const [loading, setLoading] = useState(true);

  const [createOpen, setCreateOpen] = useState(false);
  const [claimTarget, setClaimTarget] = useState<WarrantyRecord | null>(null);
  const [claimIssue, setClaimIssue] = useState('');
  const [replacementSerial, setReplacementSerial] = useState('');
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    registrationNumber: '',
    vehicleSerialId: '',
    componentType: 'Complete Vehicle' as WarrantyRecord['componentType'],
    componentSerialNumber: '',
    customerName: '',
    dealerName: '',
    invoiceNumber: '',
    invoiceDate: new Date().toISOString().slice(0, 10),
    startDate: new Date().toISOString().slice(0, 10),
    durationMonths: 12,
  });

  const canAdd = hasPermission(profile, 'warranty', 'add');
  const canEdit =
    hasPermission(profile, 'warranty', 'edit') || hasPermission(profile, 'warranty', 'approve');
  const canExport = hasPermission(profile, 'warranty', 'export');
  const canPrint = hasPermission(profile, 'warranty', 'print');

  const load = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    try {
      const [wr, ser, cfg] = await Promise.all([
        listWarrantyRecords(actor),
        listVehicleSerials(actor),
        getOrInitCatalogConfig(actor),
      ]);
      setRecords(wr);
      setSerials(ser);
      setRules(cfg.warrantyRules);
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setLoading(false);
    }
  }, [actor, onNotify]);

  useEffect(() => {
    void load();
  }, [load]);

  const monthsForComponent = (type: WarrantyRecord['componentType']): number => {
    switch (type) {
      case 'Battery':
        return rules.batteryMonths;
      case 'Motor':
        return rules.motorMonths;
      case 'Controller':
        return rules.controllerMonths;
      case 'Charger':
        return rules.chargerMonths;
      default:
        return rules.vehicleMonths;
    }
  };

  const openCreate = () => {
    const first = serials[0];
    const start = first?.saleDate || new Date().toISOString().slice(0, 10);
    setForm({
      registrationNumber: `WAR-${new Date().getFullYear()}-${String(records.length + 1).padStart(4, '0')}`,
      vehicleSerialId: first?.id ?? '',
      componentType: 'Complete Vehicle',
      componentSerialNumber: first?.chassisNumber ?? '',
      customerName: first?.customerName ?? '',
      dealerName: first?.dealerName ?? '',
      invoiceNumber: first?.invoiceNumber ?? '',
      invoiceDate: start,
      startDate: start,
      durationMonths: rules.vehicleMonths,
    });
    setCreateOpen(true);
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actor) return;
    const ser = serials.find((s) => s.id === form.vehicleSerialId);
    const expiryDate = addMonths(form.startDate, form.durationMonths);
    const status: WarrantyRecord['status'] = daysUntil(expiryDate) < 0 ? 'Expired' : 'Active';

    setSaving(true);
    try {
      await saveWarrantyRecord(actor, {
        registrationNumber: form.registrationNumber.trim().toUpperCase(),
        vehicleSerialId: ser?.id ?? '',
        vehicleNumber: ser?.vehicleNumber ?? '',
        chassisNumber: ser?.chassisNumber ?? form.componentSerialNumber.trim().toUpperCase(),
        componentType: form.componentType,
        componentSerialNumber: form.componentSerialNumber.trim().toUpperCase(),
        customerName: form.customerName.trim(),
        dealerName: form.dealerName.trim(),
        invoiceNumber: form.invoiceNumber.trim().toUpperCase(),
        invoiceDate: form.invoiceDate,
        startDate: form.startDate,
        durationMonths: form.durationMonths,
        expiryDate,
        claims: [],
        status,
      });
      onNotify('success', `Warranty ${form.registrationNumber} registered (Valid till ${expiryDate}).`);
      setCreateOpen(false);
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleSubmitClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actor || !claimTarget) return;
    if (!claimIssue.trim()) return onNotify('error', 'Describe the warranty defect / issue.');

    setSaving(true);
    try {
      const nextClaims = [
        ...(claimTarget.claims || []),
        {
          claimId: `CLM-${Date.now().toString().slice(-5)}`,
          claimDate: new Date().toISOString().slice(0, 10),
          issue: claimIssue.trim(),
          status: 'Pending' as const,
          replacementSerial: replacementSerial.trim().toUpperCase(),
        },
      ];
      await saveWarrantyRecord(
        actor,
        {
          registrationNumber: claimTarget.registrationNumber,
          vehicleSerialId: claimTarget.vehicleSerialId,
          vehicleNumber: claimTarget.vehicleNumber,
          chassisNumber: claimTarget.chassisNumber,
          componentType: claimTarget.componentType,
          componentSerialNumber: claimTarget.componentSerialNumber,
          customerName: claimTarget.customerName,
          dealerName: claimTarget.dealerName,
          invoiceNumber: claimTarget.invoiceNumber,
          invoiceDate: claimTarget.invoiceDate,
          startDate: claimTarget.startDate,
          durationMonths: claimTarget.durationMonths,
          expiryDate: claimTarget.expiryDate,
          claims: nextClaims,
          status: 'Claimed',
        },
        claimTarget.id,
      );
      onNotify('success', `Warranty claim logged for ${claimTarget.registrationNumber}.`);
      setClaimTarget(null);
      setClaimIssue('');
      setReplacementSerial('');
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const resolveLatestClaim = async (
    rec: WarrantyRecord,
    decision: 'Approved' | 'Rejected' | 'Replaced',
  ) => {
    if (!actor || !rec.claims?.length) return;
    const updatedClaims = rec.claims.map((c, idx) =>
      idx === rec.claims.length - 1 ? { ...c, status: decision } : c,
    );
    try {
      await saveWarrantyRecord(
        actor,
        {
          registrationNumber: rec.registrationNumber,
          vehicleSerialId: rec.vehicleSerialId,
          vehicleNumber: rec.vehicleNumber,
          chassisNumber: rec.chassisNumber,
          componentType: rec.componentType,
          componentSerialNumber: rec.componentSerialNumber,
          customerName: rec.customerName,
          dealerName: rec.dealerName,
          invoiceNumber: rec.invoiceNumber,
          invoiceDate: rec.invoiceDate,
          startDate: rec.startDate,
          durationMonths: rec.durationMonths,
          expiryDate: rec.expiryDate,
          claims: updatedClaims,
          status: rec.status,
        },
        rec.id,
      );
      onNotify('success', `Warranty claim ${decision.toLowerCase()}.`);
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    }
  };

  const expiringSoon = useMemo(
    () =>
      records.filter((r) => {
        const d = daysUntil(r.expiryDate);
        return d >= 0 && d <= 30;
      }),
    [records],
  );

  const columns: TableColumn<WarrantyRecord>[] = [
    {
      key: 'reg',
      header: 'Warranty & Component',
      render: (r) => (
        <div>
          <div className="font-mono-tabular font-semibold text-slate-900">{r.registrationNumber}</div>
          <div className="text-xs text-slate-500">
            {r.componentType} · <span className="font-mono-tabular">{r.componentSerialNumber || r.chassisNumber}</span>
          </div>
        </div>
      ),
    },
    {
      key: 'party',
      header: 'Customer & Invoice',
      render: (r) => (
        <div>
          <div className="font-medium text-slate-900">{r.customerName || '—'}</div>
          <div className="text-xs text-slate-500">
            {r.dealerName || 'Direct'} · Inv: <span className="font-mono-tabular">{r.invoiceNumber || '—'}</span>
          </div>
        </div>
      ),
    },
    {
      key: 'dates',
      header: 'Coverage Period',
      render: (r) => {
        const rem = daysUntil(r.expiryDate);
        return (
          <div className="font-mono-tabular text-xs">
            <div>{r.startDate} → {r.expiryDate} ({r.durationMonths}m)</div>
            <div className={rem < 0 ? 'text-red-600' : rem <= 30 ? 'text-amber-600 font-semibold' : 'text-emerald-700'}>
              {rem < 0 ? `Expired ${Math.abs(rem)}d ago` : `${rem} day(s) remaining`}
            </div>
          </div>
        );
      },
    },
    {
      key: 'st',
      header: 'Status & Claims',
      render: (r) => {
        const lastClaim = r.claims?.[r.claims.length - 1];
        return (
          <div className="space-y-1">
            <StatusBadge
              status={r.status === 'Active' ? 'accepted' : r.status === 'Expired' ? 'failed' : 'pending'}
              label={r.status}
            />
            {lastClaim && (
              <div className="text-[11px] text-slate-500">
                Claim {lastClaim.claimId}: {lastClaim.status}
              </div>
            )}
          </div>
        );
      },
    },
    {
      key: 'act',
      header: 'Actions',
      align: 'right',
      hideOnPrint: true,
      render: (r) => {
        const lastClaim = r.claims?.[r.claims.length - 1];
        return (
          <div className="flex items-center justify-end gap-1.5">
            {canPrint && (
              <button
                type="button"
                onClick={() =>
                  openPrintPreview(
                    buildWarrantyCertificateDocument(r, {
                      companyLegalName: company?.legalName || company?.name,
                    }),
                  )
                }
                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-[#5B1026] border border-[#D4AF75] rounded-md hover:bg-[#FAF5F0]"
              >
                <Printer className="w-3.5 h-3.5" /> Cert
              </button>
            )}
            {canEdit && (
              <button
                type="button"
                onClick={() => setClaimTarget(r)}
                className="px-2 py-1 text-xs font-medium text-[#7A0C1B] border border-[#7A0C1B]/30 rounded-md hover:bg-[#7A0C1B]/5"
              >
                + Claim
              </button>
            )}
            {canEdit && lastClaim?.status === 'Pending' && (
              <button
                type="button"
                onClick={() => void resolveLatestClaim(r, 'Replaced')}
                className="px-2 py-1 text-xs font-medium text-emerald-700 border border-emerald-300 rounded-md hover:bg-emerald-50"
              >
                Approve Replace
              </button>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <div id="print-warranty-register" className="space-y-5">
      <PrintHeader title="Warranty Register" subtitle="EV & Component Warranty Coverage Log" />
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#7A0C1B]/10 text-[#7A0C1B] flex items-center justify-center shrink-0">
            <ShieldAlert className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Warranty Registration & Claims</h1>
            <p className="text-xs text-slate-500">
              {records.length} registrations · Rules: Vehicle {rules.vehicleMonths}m, Battery {rules.batteryMonths}m, Motor {rules.motorMonths}m
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {canPrint && (
            <button
              type="button"
              onClick={() =>
                openPrintPreview(
                  buildTabularReportDocument({
                    id: 'warranty-register',
                    title: 'Warranty Coverage Register',
                    subtitle: `${records.length} Active & Historical Registrations`,
                    filenamePrefix: 'NOVAN_WARRANTY_REGISTER',
                    orientation: 'landscape',
                    columns: [
                      { key: 'reg', label: 'Reg No.', align: 'left', widthPct: 16, mono: true },
                      { key: 'comp', label: 'Component & Serial', align: 'left', widthPct: 24, mono: true },
                      { key: 'cust', label: 'Customer / Dealer', align: 'left', widthPct: 22 },
                      { key: 'inv', label: 'Invoice', align: 'left', widthPct: 12, mono: true },
                      { key: 'term', label: 'Coverage Period', align: 'center', widthPct: 16, mono: true },
                      { key: 'st', label: 'Status', align: 'center', widthPct: 10 },
                    ],
                    rows: records.map((w) => ({
                      cells: {
                        reg: w.registrationNumber,
                        comp: `${w.componentType} (${w.componentSerialNumber || w.chassisNumber})`,
                        cust: `${w.customerName || '-'} / ${w.dealerName || 'Direct'}`,
                        inv: w.invoiceNumber || '-',
                        term: `${w.startDate} to ${w.expiryDate}`,
                        st: w.status,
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
                  'novan-warranties',
                  [
                    { key: 'registrationNumber', label: 'Registration No' },
                    { key: 'componentType', label: 'Component' },
                    { key: 'chassisNumber', label: 'Chassis No' },
                    { key: 'customerName', label: 'Customer' },
                    { key: 'startDate', label: 'Start Date' },
                    { key: 'expiryDate', label: 'Expiry Date' },
                    { key: 'status', label: 'Status' },
                  ],
                  records as unknown as Record<string, unknown>[],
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
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-lg"
            >
              <Plus className="w-4 h-4" /> Register Warranty
            </button>
          )}
        </div>
      </div>

      {expiringSoon.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-3.5 flex items-center gap-3 text-xs text-amber-900">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
          <span>
            <strong>{expiringSoon.length} warranty registration(s)</strong> expire within the next 30 days.
          </span>
        </div>
      )}

      <DataTable
        data={records}
        columns={columns}
        keyExtractor={(r) => r.id}
        loading={loading}
        searchPlaceholder="Search warranty no, chassis, customer, component..."
        searchFilter={(r, q) =>
          r.registrationNumber.toLowerCase().includes(q) ||
          r.chassisNumber.toLowerCase().includes(q) ||
          r.customerName.toLowerCase().includes(q) ||
          r.componentType.toLowerCase().includes(q)
        }
      />

      {/* Register Warranty Modal */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Register Vehicle / Component Warranty" maxWidthClass="max-w-2xl">
        <form onSubmit={handleRegister} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Registration No. *</label>
              <input
                type="text"
                required
                value={form.registrationNumber}
                onChange={(e) => setForm({ ...form, registrationNumber: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Component Covered</label>
              <select
                value={form.componentType}
                onChange={(e) => {
                  const ct = e.target.value as WarrantyRecord['componentType'];
                  setForm({ ...form, componentType: ct, durationMonths: monthsForComponent(ct) });
                }}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="Complete Vehicle">Complete Vehicle</option>
                <option value="Battery">Battery</option>
                <option value="Motor">Motor</option>
                <option value="Controller">Controller</option>
                <option value="Charger">Charger</option>
                <option value="Other">Other</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Vehicle Serial</label>
              <select
                value={form.vehicleSerialId}
                onChange={(e) => {
                  const ser = serials.find((s) => s.id === e.target.value);
                  setForm({
                    ...form,
                    vehicleSerialId: e.target.value,
                    componentSerialNumber: ser?.chassisNumber ?? form.componentSerialNumber,
                    customerName: ser?.customerName ?? form.customerName,
                    dealerName: ser?.dealerName ?? form.dealerName,
                    invoiceNumber: ser?.invoiceNumber ?? form.invoiceNumber,
                  });
                }}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="">Manual Serial</option>
                {serials.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.chassisNumber} · {s.vehicleModel}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Component / Chassis Serial *</label>
              <input
                type="text"
                required
                value={form.componentSerialNumber}
                onChange={(e) => setForm({ ...form, componentSerialNumber: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular uppercase"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Customer Name</label>
              <input
                type="text"
                value={form.customerName}
                onChange={(e) => setForm({ ...form, customerName: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Invoice Number</label>
              <input
                type="text"
                value={form.invoiceNumber}
                onChange={(e) => setForm({ ...form, invoiceNumber: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular uppercase"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Warranty Start Date</label>
              <input
                type="date"
                value={form.startDate}
                onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Duration (Months)</label>
              <input
                type="number"
                min={1}
                value={form.durationMonths}
                onChange={(e) => setForm({ ...form, durationMonths: Math.max(1, Number(e.target.value) || 1) })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-sm font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-lg disabled:opacity-60"
            >
              {saving ? 'Saving...' : 'Register Warranty'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Submit Warranty Claim Modal */}
      <Modal
        open={Boolean(claimTarget)}
        onClose={() => setClaimTarget(null)}
        title={`Log Warranty Claim · ${claimTarget?.registrationNumber ?? ''}`}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleSubmitClaim} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Defect / Failure Issue *</label>
            <textarea
              required
              rows={3}
              value={claimIssue}
              onChange={(e) => setClaimIssue(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Replacement Part Serial (Optional)</label>
            <input
              type="text"
              value={replacementSerial}
              onChange={(e) => setReplacementSerial(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular uppercase"
            />
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setClaimTarget(null)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-sm font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-lg"
            >
              {saving ? 'Submitting...' : 'Submit Claim'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
