import React, { useCallback, useEffect, useState } from 'react';
import { Download, Plus, Printer, Trash2, Wrench } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { usePrintPreview } from '../../context/PrintPreviewContext.tsx';
import {
  buildServiceDocument,
  lookupWarehouseName,
} from '../../utils/printAdapters.ts';
import { extractFriendlyError } from '../../lib/firebase.ts';
import { hasPermission } from '../../lib/permissions.ts';
import { exportToCsv } from '../../lib/exportUtils.ts';
import { formatInr } from '../../lib/validators.ts';
import { listBranches, listProducts, listWarehouses } from '../../services/erpService.ts';
import { listVehicleSerials } from '../../services/manufacturingService.ts';
import { listServiceJobs, saveServiceJob } from '../../services/dispatchServiceWarrantyService.ts';
import { approveOrRejectServiceBill } from '../../services/integrationService.ts';
import { ServiceCallsPanel } from './ServiceCallsPanel.tsx';
import { RepairReplacementPanel } from './RepairReplacementPanel.tsx';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from '../../lib/firebase.ts';
import type {
  Branch,
  Product,
  ServiceJob,
  ServiceJobStatus,
  VehicleSerial,
  Warehouse,
} from '../../types/erp.ts';
import { DataTable, type TableColumn } from '../../components/common/DataTable.tsx';
import { Modal } from '../../components/common/Modal.tsx';
import { StatusBadge } from '../../components/common/StatusBadge.tsx';

interface ServicePageProps {
  onNotify: (type: 'success' | 'error', text: string) => void;
}

const JOB_STATUSES: ServiceJobStatus[] = [
  'Pending',
  'Assigned',
  'In Progress',
  'Waiting for Parts',
  'Completed',
  'Delivered',
];

export const ServicePage: React.FC<ServicePageProps> = ({ onNotify }) => {
  const { actor, profile, company } = useAuth();
  const { openPrintPreview } = usePrintPreview();
  const [jobs, setJobs] = useState<ServiceJob[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [serials, setSerials] = useState<VehicleSerial[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'jobs' | 'calls' | 'repairs'>('jobs');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ServiceJob | null>(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    jobCardNumber: '',
    serviceDate: new Date().toISOString().slice(0, 10),
    branchId: '',
    warehouseId: '',
    vehicleSerialId: '',
    vehicleNumber: '',
    chassisNumber: '',
    motorNumber: '',
    vehicleModel: '',
    customerName: '',
    customerPhone: '',
    dealerName: '',
    complaint: '',
    technicianName: '',
    labourCharges: '0',
    feedback: '',
    status: 'Pending' as ServiceJobStatus,
  });
  const [partsIssued, setPartsIssued] = useState<ServiceJob['sparePartsIssued']>([]);

  const canAdd = hasPermission(profile, 'service', 'add');
  const canEdit = hasPermission(profile, 'service', 'edit');
  const canPrint = hasPermission(profile, 'service', 'print');
  const canExport = hasPermission(profile, 'service', 'export');

  const spareCatalog = products.filter((p) => p.productType !== 'Finished Vehicle');

  const load = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    try {
      const [jb, br, wh, pr, ser] = await Promise.all([
        listServiceJobs(actor),
        listBranches(actor),
        listWarehouses(actor),
        listProducts(actor),
        listVehicleSerials(actor),
      ]);
      setJobs(jb);
      setBranches(br);
      setWarehouses(wh);
      setProducts(pr);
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

  const openCreate = () => {
    setEditing(null);
    setForm({
      jobCardNumber: `SRV-${new Date().getFullYear()}-${String(jobs.length + 1).padStart(4, '0')}`,
      serviceDate: new Date().toISOString().slice(0, 10),
      branchId: branches[0]?.id ?? '',
      warehouseId: warehouses[0]?.id ?? '',
      vehicleSerialId: '',
      vehicleNumber: '',
      chassisNumber: '',
      motorNumber: '',
      vehicleModel: '',
      customerName: '',
      customerPhone: '',
      dealerName: '',
      complaint: '',
      technicianName: '',
      labourCharges: '0',
      feedback: '',
      status: 'Pending',
    });
    setPartsIssued([]);
    setModalOpen(true);
  };

  const openEdit = (row: ServiceJob) => {
    setEditing(row);
    setForm({
      jobCardNumber: row.jobCardNumber,
      serviceDate: row.serviceDate,
      branchId: row.branchId,
      warehouseId: row.warehouseId,
      vehicleSerialId: row.vehicleSerialId,
      vehicleNumber: row.vehicleNumber,
      chassisNumber: row.chassisNumber,
      motorNumber: row.motorNumber,
      vehicleModel: row.vehicleModel,
      customerName: row.customerName,
      customerPhone: row.customerPhone,
      dealerName: row.dealerName,
      complaint: row.complaint,
      technicianName: row.technicianName,
      labourCharges: String(row.labourCharges),
      feedback: row.feedback,
      status: row.status,
    });
    setPartsIssued(row.sparePartsIssued);
    setModalOpen(true);
  };

  const applySerialLookup = (serialId: string) => {
    const ser = serials.find((s) => s.id === serialId);
    if (!ser) {
      setForm((f) => ({ ...f, vehicleSerialId: '' }));
      return;
    }
    setForm((f) => ({
      ...f,
      vehicleSerialId: ser.id,
      vehicleNumber: ser.vehicleNumber,
      chassisNumber: ser.chassisNumber,
      motorNumber: ser.motorNumber,
      vehicleModel: ser.vehicleModel,
      customerName: ser.customerName || f.customerName,
      dealerName: ser.dealerName || f.dealerName,
    }));
  };

  const addSpareLine = () => {
    const p = spareCatalog[0];
    if (!p) return;
    setPartsIssued((prev) => [
      ...prev,
      {
        productId: p.id,
        productName: p.name,
        quantity: 1,
        rate: p.salesPrice,
        total: p.salesPrice,
      },
    ]);
  };

  const updateSpareLine = (idx: number, patch: Partial<ServiceJob['sparePartsIssued'][number]>) => {
    setPartsIssued((prev) =>
      prev.map((line, i) => {
        if (i !== idx) return line;
        const p = patch.productId ? products.find((x) => x.id === patch.productId) : undefined;
        const qty = patch.quantity ?? line.quantity;
        const rate = p ? p.salesPrice : patch.rate ?? line.rate;
        return {
          productId: p?.id ?? line.productId,
          productName: p?.name ?? line.productName,
          quantity: qty,
          rate,
          total: Math.round(qty * rate * 100) / 100,
        };
      }),
    );
  };

  const partsTotal = Math.round(partsIssued.reduce((s, p) => s + p.total, 0) * 100) / 100;
  const labour = Math.max(0, Number(form.labourCharges) || 0);
  const grandTotal = Math.round((partsTotal + labour) * 100) / 100;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actor) return;
    if (!form.branchId || !form.warehouseId) {
      return onNotify('error', 'Select service branch and spare parts warehouse.');
    }
    if (!form.customerName.trim() || !form.complaint.trim()) {
      return onNotify('error', 'Customer name and complaint details are required.');
    }

    setSaving(true);
    try {
      await saveServiceJob(
        actor,
        {
          branchId: form.branchId,
          warehouseId: form.warehouseId,
          jobCardNumber: form.jobCardNumber.trim().toUpperCase(),
          serviceDate: form.serviceDate,
          vehicleSerialId: form.vehicleSerialId,
          vehicleNumber: form.vehicleNumber.trim().toUpperCase(),
          chassisNumber: form.chassisNumber.trim().toUpperCase(),
          motorNumber: form.motorNumber.trim().toUpperCase(),
          vehicleModel: form.vehicleModel.trim(),
          customerName: form.customerName.trim(),
          customerPhone: form.customerPhone.trim(),
          dealerName: form.dealerName.trim(),
          complaint: form.complaint.trim(),
          technicianName: form.technicianName.trim(),
          sparePartsIssued: partsIssued,
          labourCharges: labour,
          partsTotal,
          grandTotal,
          feedback: form.feedback.trim(),
          status: form.status,
        },
        editing?.id,
        editing?.sparePartsIssued ?? [],
        Boolean(company?.allowNegativeStock),
      );
      onNotify('success', `Service Job Card ${form.jobCardNumber} saved.`);
      setModalOpen(false);
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const columns: TableColumn<ServiceJob>[] = [
    {
      key: 'job',
      header: 'Job Card & Date',
      render: (r) => (
        <div>
          <div className="font-mono-tabular font-semibold text-slate-900">{r.jobCardNumber}</div>
          <div className="text-xs text-slate-500 font-mono-tabular">{r.serviceDate}</div>
        </div>
      ),
    },
    {
      key: 'veh',
      header: 'Vehicle & Customer',
      render: (r) => (
        <div>
          <div className="font-medium text-slate-900">
            {r.customerName} {r.customerPhone ? `(${r.customerPhone})` : ''}
          </div>
          <div className="text-xs text-slate-500 font-mono-tabular">
            {r.vehicleModel || 'EV'} · CH: {r.chassisNumber || '—'} · Tech: {r.technicianName || 'Unassigned'}
          </div>
        </div>
      ),
    },
    {
      key: 'bill',
      header: 'Parts & Total',
      align: 'right',
      render: (r) => (
        <div className="font-mono-tabular">
          <div className="font-semibold text-slate-900">{formatInr(r.grandTotal)}</div>
          <div className="text-[11px] text-slate-500">
            Parts: {r.sparePartsIssued.length} · Labour: {formatInr(r.labourCharges)}
          </div>
        </div>
      ),
    },
    {
      key: 'st',
      header: 'Status',
      render: (r) => (
        <div className="space-y-1">
          <StatusBadge
            status={
              r.status === 'Completed' || r.status === 'Delivered'
                ? 'accepted'
                : r.status === 'Waiting for Parts'
                  ? 'failed'
                  : 'pending'
            }
            label={r.status}
          />
          {r.billApprovalStatus && r.billApprovalStatus !== 'Not Required' && (
            <div className="text-[10px] font-semibold text-[#5B1026]">
              Bill: {r.billApprovalStatus}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'act',
      header: 'Actions',
      align: 'right',
      render: (r) => (
        <div className="flex items-center justify-end gap-1.5">
          {canEdit && (
            <button
              type="button"
              onClick={() => openEdit(r)}
              className="px-2 py-1 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50"
            >
              Update / Parts
            </button>
          )}
          {canEdit && r.grandTotal > 0 && (!r.billApprovalStatus || r.billApprovalStatus === 'Not Required') && (
            <button
              type="button"
              onClick={async () => {
                if (!actor) return;
                try {
                  await updateDoc(doc(db, 'service_jobs', r.id), {
                    billApprovalStatus: 'Pending',
                    updatedAt: serverTimestamp(),
                    updatedBy: actor.uid,
                  });
                  onNotify('success', `Service bill ${r.jobCardNumber} submitted for HQ / Accounts approval.`);
                  await load();
                } catch (err) {
                  onNotify('error', extractFriendlyError(err));
                }
              }}
              className="px-2 py-1 text-xs font-semibold text-[#5B1026] border border-[#D4AF75] bg-[#FAF5F0] rounded-md hover:bg-[#F5EBD6]"
            >
              Submit Bill
            </button>
          )}
          {(profile?.isAdmin || hasPermission(profile, 'service', 'approve')) && r.billApprovalStatus === 'Pending' && (
            <button
              type="button"
              onClick={async () => {
                if (!actor) return;
                try {
                  await approveOrRejectServiceBill(actor, r, 'APPROVED', 'Approved from Service module');
                  onNotify('success', `Service bill ${r.jobCardNumber} approved.`);
                  await load();
                } catch (err) {
                  onNotify('error', extractFriendlyError(err));
                }
              }}
              className="px-2 py-1 text-xs font-semibold text-white bg-emerald-700 rounded-md hover:bg-emerald-800"
            >
              Approve Bill
            </button>
          )}
          {canPrint && (
            <>
              <button
                type="button"
                onClick={() =>
                  openPrintPreview(
                    buildServiceDocument(r, 'job_card', {
                      warehouseName: lookupWarehouseName(warehouses, r.warehouseId),
                      companyLegalName: company?.legalName || company?.name,
                    }),
                  )
                }
                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-[#5B1026] border border-[#D4AF75]/70 bg-white rounded-md hover:bg-[#FAF5F0]"
                title="Preview Service Job Card"
              >
                <Printer className="w-3.5 h-3.5" /> Job Card
              </button>
              <button
                type="button"
                onClick={() =>
                  openPrintPreview(
                    buildServiceDocument(r, 'inward', {
                      warehouseName: lookupWarehouseName(warehouses, r.warehouseId),
                      companyLegalName: company?.legalName || company?.name,
                    }),
                  )
                }
                className="px-2 py-1 text-xs font-medium text-slate-700 border border-slate-300 bg-white rounded-md hover:bg-slate-50"
                title="Preview Service Inward Challan"
              >
                Inward
              </button>
              <button
                type="button"
                onClick={() =>
                  openPrintPreview(
                    buildServiceDocument(r, 'delivery', {
                      warehouseName: lookupWarehouseName(warehouses, r.warehouseId),
                      companyLegalName: company?.legalName || company?.name,
                    }),
                  )
                }
                className="px-2 py-1 text-xs font-medium text-slate-700 border border-slate-300 bg-white rounded-md hover:bg-slate-50"
                title="Preview Service Delivery Challan"
              >
                Delivery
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
          <div className="w-10 h-10 rounded-xl bg-[#7A0C1B]/10 text-[#7A0C1B] flex items-center justify-center shrink-0">
            <Wrench className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Service Center & Job Cards</h1>
            <p className="text-xs text-slate-500">
              {jobs.length} service jobs · Technician workflow & atomic spare parts warehouse issue
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          {canExport && (
            <button
              type="button"
              onClick={() =>
                exportToCsv(
                  'novan-service-jobs',
                  [
                    { key: 'jobCardNumber', label: 'Job Card' },
                    { key: 'serviceDate', label: 'Date' },
                    { key: 'customerName', label: 'Customer' },
                    { key: 'chassisNumber', label: 'Chassis' },
                    { key: 'technicianName', label: 'Technician' },
                    { key: 'partsTotal', label: 'Parts Total' },
                    { key: 'labourCharges', label: 'Labour' },
                    { key: 'grandTotal', label: 'Grand Total' },
                    { key: 'status', label: 'Status' },
                  ],
                  jobs as unknown as Record<string, unknown>[],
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
              <Plus className="w-4 h-4" /> New Job Card
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-0.5 text-sm">
        {(
          [
            ['jobs', `Job Cards (${jobs.length})`],
            ['calls', 'Service Calls'],
            ['repairs', 'Repair & Replacement Approvals'],
          ] as const
        ).map(([k, lbl]) => (
          <button
            key={k}
            type="button"
            onClick={() => setActiveTab(k)}
            className={`px-3.5 py-2 text-xs font-semibold border-b-2 transition-colors ${
              activeTab === k
                ? 'border-[#5B1026] text-[#5B1026]'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {lbl}
          </button>
        ))}
      </div>

      {activeTab === 'jobs' && (
        <DataTable
          data={jobs}
          columns={columns}
          keyExtractor={(r) => r.id}
          loading={loading}
          searchPlaceholder="Search job card, customer, chassis, technician..."
          searchFilter={(r, q) =>
            r.jobCardNumber.toLowerCase().includes(q) ||
            r.customerName.toLowerCase().includes(q) ||
            r.chassisNumber.toLowerCase().includes(q) ||
            r.technicianName.toLowerCase().includes(q)
          }
        />
      )}

      {activeTab === 'calls' && (
        <ServiceCallsPanel
          branches={branches}
          warehouses={warehouses}
          serials={serials}
          onJobCardCreated={load}
          onNotify={onNotify}
        />
      )}

      {activeTab === 'repairs' && (
        <RepairReplacementPanel
          branches={branches}
          warehouses={warehouses}
          products={products}
          jobs={jobs}
          onNotify={onNotify}
        />
      )}

      {/* Create / Edit Job Card Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Update Job Card · ${editing.jobCardNumber}` : 'Register Service Job Card'}
        maxWidthClass="max-w-4xl"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Job Card No. *</label>
              <input
                type="text"
                required
                disabled={Boolean(editing)}
                value={form.jobCardNumber}
                onChange={(e) => setForm({ ...form, jobCardNumber: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Service Date</label>
              <input
                type="date"
                value={form.serviceDate}
                onChange={(e) => setForm({ ...form, serviceDate: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Branch *</label>
              <select
                required
                value={form.branchId}
                onChange={(e) => setForm({ ...form, branchId: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>{b.code} · {b.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Parts Warehouse *</label>
              <select
                required
                value={form.warehouseId}
                onChange={(e) => setForm({ ...form, warehouseId: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>{w.code} · {w.name}</option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Lookup Registered Vehicle Serial</label>
              <select
                value={form.vehicleSerialId}
                onChange={(e) => applySerialLookup(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="">Manual Vehicle Entry</option>
                {serials.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.chassisNumber} · {s.vehicleModel} ({s.customerName || s.vehicleNumber})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Chassis No.</label>
              <input
                type="text"
                value={form.chassisNumber}
                onChange={(e) => setForm({ ...form, chassisNumber: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular uppercase"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Vehicle No. / Model</label>
              <input
                type="text"
                value={form.vehicleNumber}
                onChange={(e) => setForm({ ...form, vehicleNumber: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular uppercase"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Customer Name *</label>
              <input
                type="text"
                required
                value={form.customerName}
                onChange={(e) => setForm({ ...form, customerName: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Customer Phone</label>
              <input
                type="text"
                value={form.customerPhone}
                onChange={(e) => setForm({ ...form, customerPhone: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Technician</label>
              <input
                type="text"
                value={form.technicianName}
                onChange={(e) => setForm({ ...form, technicianName: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Job Status</label>
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value as ServiceJobStatus })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                {JOB_STATUSES.map((st) => (
                  <option key={st} value={st}>{st}</option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-slate-700 mb-1">Customer Complaint / Diagnosis *</label>
              <input
                type="text"
                required
                value={form.complaint}
                onChange={(e) => setForm({ ...form, complaint: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Labour Charges (₹)</label>
              <input
                type="number"
                min={0}
                step="0.01"
                value={form.labourCharges}
                onChange={(e) => setForm({ ...form, labourCharges: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
              />
            </div>
          </div>

          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <div className="bg-slate-50 px-4 py-2 border-b border-slate-200 flex items-center justify-between text-xs font-semibold">
              <span>Spare Parts Issued from Warehouse (Auto-Deducts Stock)</span>
              <button type="button" onClick={addSpareLine} className="text-[#7A0C1B] hover:underline">
                + Issue Spare Part
              </button>
            </div>
            {partsIssued.length === 0 ? (
              <div className="p-4 text-xs text-slate-500 text-center">
                No spare parts issued yet.
              </div>
            ) : (
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr>
                    <th className="p-2 text-left">Spare Part</th>
                    <th className="p-2 text-right">Qty</th>
                    <th className="p-2 text-right">Rate (₹)</th>
                    <th className="p-2 text-right">Total (₹)</th>
                    <th className="p-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {partsIssued.map((part, idx) => (
                    <tr key={idx}>
                      <td className="p-2">
                        <select
                          value={part.productId}
                          onChange={(e) => updateSpareLine(idx, { productId: e.target.value })}
                          className="w-60 px-2 py-1 border border-slate-300 rounded"
                        >
                          {spareCatalog.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.productCode} · {p.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="p-2 text-right">
                        <input
                          type="number"
                          min={1}
                          value={part.quantity}
                          onChange={(e) => updateSpareLine(idx, { quantity: Math.max(1, Number(e.target.value) || 1) })}
                          className="w-16 px-2 py-1 border border-slate-300 rounded text-right font-mono-tabular"
                        />
                      </td>
                      <td className="p-2 text-right font-mono-tabular">{formatInr(part.rate)}</td>
                      <td className="p-2 text-right font-mono-tabular font-semibold">{formatInr(part.total)}</td>
                      <td className="p-2 text-right">
                        <button
                          type="button"
                          onClick={() => setPartsIssued((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-slate-400 hover:text-red-600 p-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-200">
            <div className="text-xs font-mono-tabular text-slate-700">
              Parts: <strong>{formatInr(partsTotal)}</strong> + Labour: <strong>{formatInr(labour)}</strong> ={' '}
              <strong className="text-sm text-[#7A0C1B]">Total: {formatInr(grandTotal)}</strong>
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
                className="px-4 py-2 text-sm font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-lg disabled:opacity-60"
              >
                {saving ? 'Saving...' : 'Save Job Card'}
              </button>
            </div>
          </div>
        </form>
      </Modal>
    </div>
  );
};
