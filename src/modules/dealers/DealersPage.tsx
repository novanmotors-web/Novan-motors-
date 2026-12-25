import React, { useCallback, useEffect, useState } from 'react';
import { Download, Edit3, Plus, Printer, Store } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { usePrintPreview } from '../../context/PrintPreviewContext.tsx';
import { buildDealerStatementDocument } from '../../utils/printAdapters.ts';
import { listSalesInvoices } from '../../services/salesFinanceService.ts';
import { extractFriendlyError } from '../../lib/firebase.ts';
import { hasPermission } from '../../lib/permissions.ts';
import { exportToCsv } from '../../lib/exportUtils.ts';
import { formatInr, validateGstin, validatePincode } from '../../lib/validators.ts';
import { listDealers, saveDealer } from '../../services/partyService.ts';
import type { Dealer, RecordStatus } from '../../types/erp.ts';
import { DataTable, type TableColumn } from '../../components/common/DataTable.tsx';
import { Modal } from '../../components/common/Modal.tsx';
import { PrintButton } from '../../components/common/PrintButton.tsx';
import { PrintHeader } from '../../components/common/PrintHeader.tsx';
import { StatusBadge } from '../../components/common/StatusBadge.tsx';

interface DealersPageProps {
  onNotify: (type: 'success' | 'error', text: string) => void;
  onOpenLedger?: (partyId: string) => void;
}

const EMPTY_FORM = {
  code: '',
  name: '',
  ownerName: '',
  contactPerson: '',
  phone: '',
  email: '',
  gstin: '',
  pan: '',
  address: '',
  district: '',
  state: '',
  pincode: '',
  paymentTerms: '30 Days Net',
  creditLimit: '0',
  openingBalance: '0',
  outstandingAmount: '0',
  status: 'active' as RecordStatus,
};

export const DealersPage: React.FC<DealersPageProps> = ({ onNotify, onOpenLedger }) => {
  const { actor, profile, company } = useAuth();
  const { openPrintPreview } = usePrintPreview();
  const [rows, setRows] = useState<Dealer[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<Dealer | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);

  const openStatementPreview = async (dealer: Dealer) => {
    if (!actor) return;
    try {
      const allInvoices = await listSalesInvoices(actor);
      const dealerInvoices = allInvoices.filter(
        (inv) => inv.partyType === 'Dealer' && inv.partyId === dealer.id,
      );
      openPrintPreview(
        buildDealerStatementDocument(dealer, dealerInvoices, {
          companyLegalName: company?.legalName || company?.name,
        }),
      );
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    }
  };

  const canAdd = hasPermission(profile, 'dealers', 'add');
  const canEdit = hasPermission(profile, 'dealers', 'edit');
  const canExport = hasPermission(profile, 'dealers', 'export');
  const canPrint = hasPermission(profile, 'dealers', 'print');

  const load = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    try {
      setRows(await listDealers(actor));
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
    setForm({ ...EMPTY_FORM, code: `DLR-${String(rows.length + 1).padStart(3, '0')}` });
    setModalOpen(true);
  };

  const openEdit = (row: Dealer) => {
    setEditing(row);
    setForm({
      code: row.code,
      name: row.name,
      ownerName: row.ownerName || '',
      contactPerson: row.contactPerson,
      phone: row.phone,
      email: row.email,
      gstin: row.gstin,
      pan: row.pan || '',
      address: row.address,
      district: row.district || '',
      state: row.state,
      pincode: row.pincode,
      paymentTerms: row.paymentTerms || '30 Days Net',
      creditLimit: String(row.creditLimit ?? 0),
      openingBalance: String(row.openingBalance ?? 0),
      outstandingAmount: String(row.outstandingAmount ?? 0),
      status: row.status,
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actor) return;
    const gstErr = validateGstin(form.gstin);
    if (gstErr) return onNotify('error', gstErr);
    const pinErr = validatePincode(form.pincode);
    if (pinErr) return onNotify('error', pinErr);

    setSaving(true);
    try {
      const opening = Number(form.openingBalance) || 0;
      await saveDealer(
        actor,
        {
          code: form.code,
          name: form.name,
          ownerName: form.ownerName,
          contactPerson: form.contactPerson,
          phone: form.phone,
          email: form.email,
          gstin: form.gstin,
          pan: form.pan,
          address: form.address,
          district: form.district,
          state: form.state,
          pincode: form.pincode,
          paymentTerms: form.paymentTerms,
          creditLimit: Number(form.creditLimit) || 0,
          openingBalance: opening,
          outstandingAmount: editing ? Number(form.outstandingAmount) || 0 : opening,
          status: form.status,
        },
        editing?.id,
      );
      onNotify('success', editing ? 'Dealer updated.' : 'Dealer registered.');
      setModalOpen(false);
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const columns: TableColumn<Dealer>[] = [
    {
      key: 'code',
      header: 'Dealer Code',
      render: (r) => <span className="font-mono-tabular font-semibold text-slate-900">{r.code}</span>,
    },
    {
      key: 'name',
      header: 'Dealership Name',
      render: (r) => (
        <div>
          <div className="font-medium text-slate-900">{r.name}</div>
          <div className="text-xs text-slate-500">
            {r.contactPerson || '—'} · {r.phone} · {r.state}
          </div>
        </div>
      ),
    },
    {
      key: 'gstin',
      header: 'GSTIN',
      render: (r) => <span className="font-mono-tabular text-xs">{r.gstin || '—'}</span>,
    },
    {
      key: 'limit',
      header: 'Credit Limit',
      align: 'right',
      render: (r) => <span className="font-mono-tabular">{formatInr(r.creditLimit)}</span>,
    },
    {
      key: 'outstanding',
      header: 'Outstanding',
      align: 'right',
      render: (r) => (
        <span
          className={`font-mono-tabular font-semibold ${
            r.creditLimit > 0 && r.outstandingAmount > r.creditLimit
              ? 'text-red-700'
              : 'text-slate-900'
          }`}
        >
          {formatInr(r.outstandingAmount)}
        </span>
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
              onClick={() => void openStatementPreview(r)}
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

  const totalOutstanding = rows.reduce((s, r) => s + (r.outstandingAmount || 0), 0);

  return (
    <div id="print-dealers-ledger" className="space-y-5">
      <PrintHeader title="Dealer Network Directory" subtitle={`${rows.length} Dealers · Total Outstanding ${formatInr(totalOutstanding)}`} />
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#7A0C1B]/10 text-[#7A0C1B] flex items-center justify-center shrink-0">
            <Store className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Dealer Network Master</h1>
            <p className="text-xs text-slate-500">
              {rows.length} authorized dealers · Total Dealer Outstanding:{' '}
              <span className="font-mono-tabular font-semibold text-slate-900">
                {formatInr(totalOutstanding)}
              </span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canPrint && (
            <PrintButton
              targetId="print-dealers-ledger"
              documentTitle="NOVAN-Dealer-Ledger"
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
                  'novan-dealers',
                  [
                    { key: 'code', label: 'Code' },
                    { key: 'name', label: 'Dealer Name' },
                    { key: 'contactPerson', label: 'Contact' },
                    { key: 'phone', label: 'Phone' },
                    { key: 'gstin', label: 'GSTIN' },
                    { key: 'creditLimit', label: 'Credit Limit' },
                    { key: 'outstandingAmount', label: 'Outstanding (INR)' },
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
              <Plus className="w-4 h-4" /> Add Dealer
            </button>
          )}
        </div>
      </div>

      <DataTable
        data={rows}
        columns={columns}
        keyExtractor={(r) => r.id}
        loading={loading}
        searchPlaceholder="Search dealer code, name, GSTIN, state..."
        searchFilter={(r, q) =>
          r.code.toLowerCase().includes(q) ||
          r.name.toLowerCase().includes(q) ||
          r.gstin.toLowerCase().includes(q) ||
          r.state.toLowerCase().includes(q)
        }
      />

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit Dealer · ${editing.code}` : 'Register Authorized EV Dealer'}
      >
        <form onSubmit={handleSave} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Dealer Code *</label>
            <input
              type="text"
              required
              value={form.code}
              onChange={(e) => setForm({ ...form, code: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular uppercase"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Dealership Name *</label>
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
            <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
            <input
              type="email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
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
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">Showroom / Yard Address *</label>
            <input
              type="text"
              required
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Owner Name</label>
            <input
              type="text"
              value={form.ownerName}
              onChange={(e) => setForm({ ...form, ownerName: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">PAN (Optional)</label>
            <input
              type="text"
              value={form.pan}
              onChange={(e) => setForm({ ...form, pan: e.target.value.toUpperCase() })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular uppercase"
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
            <label className="block text-xs font-medium text-slate-700 mb-1">State *</label>
            <input
              type="text"
              required
              value={form.state}
              onChange={(e) => setForm({ ...form, state: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">PIN Code</label>
            <input
              type="text"
              value={form.pincode}
              onChange={(e) => setForm({ ...form, pincode: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Credit Limit (INR)</label>
            <input
              type="number"
              min={0}
              value={form.creditLimit}
              onChange={(e) => setForm({ ...form, creditLimit: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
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
          <div className="sm:col-span-2">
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
              {saving ? 'Saving...' : 'Save Dealer'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
