import React, { useCallback, useEffect, useState } from 'react';
import { Download, Edit3, Plus, Printer, Factory } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { usePrintPreview } from '../../context/PrintPreviewContext.tsx';
import { buildSupplierLedgerDocument } from '../../utils/printAdapters.ts';
import { listPurchaseOrders } from '../../services/procurementInventoryService.ts';
import { extractFriendlyError } from '../../lib/firebase.ts';
import { hasPermission } from '../../lib/permissions.ts';
import { exportToCsv } from '../../lib/exportUtils.ts';
import { formatInr, validateGstin, validateIfsc, validatePan } from '../../lib/validators.ts';
import { listSuppliers, saveSupplier } from '../../services/partyService.ts';
import type { RecordStatus, Supplier } from '../../types/erp.ts';
import { DataTable, type TableColumn } from '../../components/common/DataTable.tsx';
import { Modal } from '../../components/common/Modal.tsx';
import { PrintButton } from '../../components/common/PrintButton.tsx';
import { PrintHeader } from '../../components/common/PrintHeader.tsx';
import { StatusBadge } from '../../components/common/StatusBadge.tsx';

interface SuppliersPageProps {
  onNotify: (type: 'success' | 'error', text: string) => void;
  onOpenLedger?: (partyId: string) => void;
}

const EMPTY_FORM = {
  code: '',
  name: '',
  contactPerson: '',
  phone: '',
  email: '',
  gstin: '',
  pan: '',
  address: '',
  district: '',
  state: '',
  pincode: '',
  creditLimit: '0',
  bankName: '',
  bankAccountNumber: '',
  bankIfsc: '',
  paymentTerms: '30 Days Net',
  openingBalance: '0',
  payableAmount: '0',
  isImportSupplier: false,
  country: 'India',
  status: 'active' as RecordStatus,
};

export const SuppliersPage: React.FC<SuppliersPageProps> = ({ onNotify, onOpenLedger }) => {
  const { actor, profile, company } = useAuth();
  const { openPrintPreview } = usePrintPreview();
  const [rows, setRows] = useState<Supplier[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);

  const openLedgerPreview = async (supplier: Supplier) => {
    if (!actor) return;
    try {
      const allPos = await listPurchaseOrders(actor);
      const supplierPos = allPos.filter((po) => po.supplierId === supplier.id);
      openPrintPreview(
        buildSupplierLedgerDocument(supplier, supplierPos, {
          companyLegalName: company?.legalName || company?.name,
        }),
      );
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    }
  };
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<Supplier | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);

  const canAdd = hasPermission(profile, 'suppliers', 'add');
  const canEdit = hasPermission(profile, 'suppliers', 'edit');
  const canExport = hasPermission(profile, 'suppliers', 'export');
  const canPrint = hasPermission(profile, 'suppliers', 'print');

  const load = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    try {
      setRows(await listSuppliers(actor));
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
    setForm({ ...EMPTY_FORM, code: `SUP-${String(rows.length + 1).padStart(3, '0')}` });
    setModalOpen(true);
  };

  const openEdit = (row: Supplier) => {
    setEditing(row);
    setForm({
      code: row.code,
      name: row.name,
      contactPerson: row.contactPerson,
      phone: row.phone,
      email: row.email,
      gstin: row.gstin,
      pan: row.pan,
      address: row.address,
      district: row.district || '',
      state: row.state,
      pincode: row.pincode || '',
      creditLimit: String(row.creditLimit ?? 0),
      bankName: row.bankName,
      bankAccountNumber: row.bankAccountNumber,
      bankIfsc: row.bankIfsc,
      paymentTerms: row.paymentTerms,
      openingBalance: String(row.openingBalance ?? 0),
      payableAmount: String(row.payableAmount ?? 0),
      isImportSupplier: row.isImportSupplier,
      country: row.country || 'India',
      status: row.status,
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actor) return;
    const gstErr = validateGstin(form.gstin);
    if (gstErr) return onNotify('error', gstErr);
    const panErr = validatePan(form.pan);
    if (panErr) return onNotify('error', panErr);
    const ifscErr = validateIfsc(form.bankIfsc);
    if (ifscErr) return onNotify('error', ifscErr);

    setSaving(true);
    try {
      const opening = Number(form.openingBalance) || 0;
      await saveSupplier(
        actor,
        {
          code: form.code,
          name: form.name,
          contactPerson: form.contactPerson,
          phone: form.phone,
          email: form.email,
          gstin: form.gstin,
          pan: form.pan,
          address: form.address,
          district: form.district,
          state: form.state,
          pincode: form.pincode,
          creditLimit: Number(form.creditLimit) || 0,
          bankName: form.bankName,
          bankAccountNumber: form.bankAccountNumber,
          bankIfsc: form.bankIfsc,
          paymentTerms: form.paymentTerms,
          openingBalance: opening,
          payableAmount: editing ? Number(form.payableAmount) || 0 : opening,
          isImportSupplier: form.isImportSupplier,
          country: form.country,
          status: form.status,
        },
        editing?.id,
      );
      onNotify('success', editing ? 'Supplier updated.' : 'Supplier added.');
      setModalOpen(false);
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const columns: TableColumn<Supplier>[] = [
    {
      key: 'code',
      header: 'Code',
      render: (r) => <span className="font-mono-tabular font-semibold text-slate-900">{r.code}</span>,
    },
    {
      key: 'name',
      header: 'Supplier',
      render: (r) => (
        <div>
          <div className="font-medium text-slate-900">{r.name}</div>
          <div className="text-xs text-slate-500">
            {r.country} · {r.state || '—'} · {r.isImportSupplier ? 'Import Vendor' : 'Domestic'}
          </div>
        </div>
      ),
    },
    {
      key: 'gstin',
      header: 'GSTIN / PAN',
      render: (r) => (
        <span className="font-mono-tabular text-xs">{r.gstin || r.pan || 'Import / Exempt'}</span>
      ),
    },
    {
      key: 'terms',
      header: 'Payment Terms',
      render: (r) => <span className="text-xs text-slate-600">{r.paymentTerms || '—'}</span>,
    },
    {
      key: 'payable',
      header: 'Payable',
      align: 'right',
      render: (r) => <span className="font-mono-tabular font-semibold">{formatInr(r.payableAmount)}</span>,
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
          {onOpenLedger && (
            <button
              type="button"
              onClick={() => onOpenLedger(r.id)}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#5B1026] border border-[#D4AF75] bg-[#FAF5F0] rounded-md hover:bg-[#F5EBD9]"
            >
              Ledger
            </button>
          )}
          {canPrint && (
            <button
              type="button"
              onClick={() => void openLedgerPreview(r)}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#5B1026] border border-[#D4AF75]/70 bg-white rounded-md hover:bg-[#FAF5F0]"
            >
              <Printer className="w-3.5 h-3.5" /> Statement
            </button>
          )}
          {canEdit && (
            <button
              type="button"
              onClick={() => openEdit(r)}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50"
            >
              <Edit3 className="w-3.5 h-3.5" /> Edit
            </button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div id="print-suppliers-ledger" className="space-y-5">
      <PrintHeader title="Supplier & Import Vendor Directory" subtitle={`${rows.length} Suppliers · Total Payables ${formatInr(rows.reduce((s, r) => s + (r.payableAmount || 0), 0))}`} />
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#7A0C1B]/10 text-[#7A0C1B] flex items-center justify-center shrink-0">
            <Factory className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Supplier & Import Vendor Master</h1>
            <p className="text-xs text-slate-500">
              {rows.length} suppliers · Total Payables:{' '}
              <span className="font-mono-tabular font-semibold text-slate-900">
                {formatInr(rows.reduce((s, r) => s + (r.payableAmount || 0), 0))}
              </span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canPrint && (
            <PrintButton
              targetId="print-suppliers-ledger"
              documentTitle="NOVAN-Supplier-Ledger"
              label="Print"
              orientation="landscape"
              onNotify={onNotify}
            />
          )}
          {canExport && (
            <button
              type="button"
              onClick={() =>
                exportToCsv(
                  'novan-suppliers',
                  [
                    { key: 'code', label: 'Code' },
                    { key: 'name', label: 'Name' },
                    { key: 'country', label: 'Country' },
                    { key: 'gstin', label: 'GSTIN' },
                    { key: 'paymentTerms', label: 'Payment Terms' },
                    { key: 'payableAmount', label: 'Payable (INR)' },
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
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-lg"
            >
              <Plus className="w-4 h-4" /> Add Supplier
            </button>
          )}
        </div>
      </div>

      <DataTable
        data={rows}
        columns={columns}
        keyExtractor={(r) => r.id}
        loading={loading}
        searchPlaceholder="Search supplier code, name, GSTIN, country..."
        searchFilter={(r, q) =>
          r.code.toLowerCase().includes(q) ||
          r.name.toLowerCase().includes(q) ||
          r.gstin.toLowerCase().includes(q) ||
          r.country.toLowerCase().includes(q)
        }
      />

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit Supplier · ${editing.code}` : 'New Domestic / Import Supplier'}
      >
        <form onSubmit={handleSave} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Supplier Code *</label>
            <input
              type="text"
              required
              value={form.code}
              onChange={(e) => setForm({ ...form, code: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular uppercase"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Supplier Name *</label>
            <input
              type="text"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Contact Person</label>
            <input
              type="text"
              value={form.contactPerson}
              onChange={(e) => setForm({ ...form, contactPerson: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Phone *</label>
            <input
              type="text"
              required
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Country</label>
            <input
              type="text"
              value={form.country}
              onChange={(e) => setForm({ ...form, country: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">State</label>
            <input
              type="text"
              value={form.state}
              onChange={(e) => setForm({ ...form, state: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">GSTIN</label>
            <input
              type="text"
              value={form.gstin}
              onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular uppercase"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">PAN</label>
            <input
              type="text"
              value={form.pan}
              onChange={(e) => setForm({ ...form, pan: e.target.value.toUpperCase() })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular uppercase"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">Address</label>
            <input
              type="text"
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">District</label>
            <input
              type="text"
              value={form.district}
              onChange={(e) => setForm({ ...form, district: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">PIN Code</label>
              <input
                type="text"
                value={form.pincode}
                onChange={(e) => setForm({ ...form, pincode: e.target.value })}
                className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Credit Limit</label>
              <input
                type="number"
                min={0}
                value={form.creditLimit}
                onChange={(e) => setForm({ ...form, creditLimit: e.target.value })}
                className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Bank Name</label>
            <input
              type="text"
              value={form.bankName}
              onChange={(e) => setForm({ ...form, bankName: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Account No. / IFSC</label>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                placeholder="Account No"
                value={form.bankAccountNumber}
                onChange={(e) => setForm({ ...form, bankAccountNumber: e.target.value })}
                className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
              />
              <input
                type="text"
                placeholder="IFSC"
                value={form.bankIfsc}
                onChange={(e) => setForm({ ...form, bankIfsc: e.target.value.toUpperCase() })}
                className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular uppercase"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Payment Terms</label>
            <input
              type="text"
              value={form.paymentTerms}
              onChange={(e) => setForm({ ...form, paymentTerms: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Opening Balance (INR)</label>
            <input
              type="number"
              step="0.01"
              value={form.openingBalance}
              onChange={(e) => setForm({ ...form, openingBalance: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
            />
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-700 sm:col-span-2">
            <input
              type="checkbox"
              checked={form.isImportSupplier}
              onChange={(e) => setForm({ ...form, isImportSupplier: e.target.checked })}
              className="rounded border-slate-300 text-[#7A0C1B]"
            />
            International / Import Supplier (for container & customs shipments)
          </label>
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
              className="px-4 py-2 text-sm font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-lg disabled:opacity-60"
            >
              {saving ? 'Saving...' : 'Save Supplier'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
