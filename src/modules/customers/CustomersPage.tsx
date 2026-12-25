import React, { useCallback, useEffect, useState } from 'react';
import { Download, Edit3, Plus, Printer, UserCheck } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { usePrintPreview } from '../../context/PrintPreviewContext.tsx';
import { buildCustomerLedgerDocument } from '../../utils/printAdapters.ts';
import { listSalesInvoices } from '../../services/salesFinanceService.ts';
import { extractFriendlyError } from '../../lib/firebase.ts';
import { hasPermission } from '../../lib/permissions.ts';
import { exportToCsv } from '../../lib/exportUtils.ts';
import { formatInr, validateGstin, validatePincode } from '../../lib/validators.ts';
import { listCustomers, saveCustomer } from '../../services/partyService.ts';
import type { Customer, CustomerType, RecordStatus } from '../../types/erp.ts';
import { DataTable, type TableColumn } from '../../components/common/DataTable.tsx';
import { Modal } from '../../components/common/Modal.tsx';
import { PrintButton } from '../../components/common/PrintButton.tsx';
import { PrintHeader } from '../../components/common/PrintHeader.tsx';
import { StatusBadge } from '../../components/common/StatusBadge.tsx';

interface CustomersPageProps {
  onNotify: (type: 'success' | 'error', text: string) => void;
  onOpenLedger?: (partyId: string) => void;
}

const EMPTY_FORM = {
  code: '',
  name: '',
  customerType: 'Retail' as CustomerType,
  phone: '',
  alternatePhone: '',
  email: '',
  gstin: '',
  pan: '',
  billingAddress: '',
  shippingAddress: '',
  district: '',
  state: '',
  pincode: '',
  paymentTerms: 'Immediate / COD',
  creditLimit: '0',
  openingBalance: '0',
  currentBalance: '0',
  status: 'active' as RecordStatus,
};

export const CustomersPage: React.FC<CustomersPageProps> = ({ onNotify, onOpenLedger }) => {
  const { actor, profile, company } = useAuth();
  const { openPrintPreview } = usePrintPreview();
  const [rows, setRows] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);

  const openLedgerPreview = async (customer: Customer) => {
    if (!actor) return;
    try {
      const allInvoices = await listSalesInvoices(actor);
      const customerInvoices = allInvoices.filter(
        (inv) => inv.partyType === 'Customer' && inv.partyId === customer.id,
      );
      openPrintPreview(
        buildCustomerLedgerDocument(customer, customerInvoices, {
          companyLegalName: company?.legalName || company?.name,
        }),
      );
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    }
  };

  const canAdd = hasPermission(profile, 'customers', 'add');
  const canEdit = hasPermission(profile, 'customers', 'edit');
  const canExport = hasPermission(profile, 'customers', 'export');
  const canPrint = hasPermission(profile, 'customers', 'print');

  const load = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    try {
      setRows(await listCustomers(actor));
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
    setForm({ ...EMPTY_FORM, code: `CUST-${String(rows.length + 1).padStart(3, '0')}` });
    setModalOpen(true);
  };

  const openEdit = (row: Customer) => {
    setEditing(row);
    setForm({
      code: row.code,
      name: row.name,
      customerType: row.customerType || 'Retail',
      phone: row.phone,
      alternatePhone: row.alternatePhone || '',
      email: row.email,
      gstin: row.gstin,
      pan: row.pan || '',
      billingAddress: row.billingAddress,
      shippingAddress: row.shippingAddress,
      district: row.district || '',
      state: row.state,
      pincode: row.pincode,
      paymentTerms: row.paymentTerms || 'Immediate / COD',
      creditLimit: String(row.creditLimit ?? 0),
      openingBalance: String(row.openingBalance ?? 0),
      currentBalance: String(row.currentBalance ?? 0),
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
      await saveCustomer(
        actor,
        {
          code: form.code,
          name: form.name,
          customerType: form.customerType,
          phone: form.phone,
          alternatePhone: form.alternatePhone,
          email: form.email,
          gstin: form.gstin,
          pan: form.pan,
          billingAddress: form.billingAddress,
          shippingAddress: form.shippingAddress || form.billingAddress,
          district: form.district,
          state: form.state,
          pincode: form.pincode,
          paymentTerms: form.paymentTerms,
          creditLimit: Number(form.creditLimit) || 0,
          openingBalance: opening,
          currentBalance: editing ? Number(form.currentBalance) || 0 : opening,
          status: form.status,
        },
        editing?.id,
      );
      onNotify('success', editing ? 'Customer updated.' : 'Customer created.');
      setModalOpen(false);
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const columns: TableColumn<Customer>[] = [
    {
      key: 'code',
      header: 'Code',
      render: (r) => <span className="font-mono-tabular font-semibold text-slate-900">{r.code}</span>,
    },
    {
      key: 'name',
      header: 'Customer',
      render: (r) => (
        <div>
          <div className="font-medium text-slate-900">{r.name}</div>
          <div className="text-xs text-slate-500">{r.phone || '—'} · {r.state || '—'}</div>
        </div>
      ),
    },
    {
      key: 'gstin',
      header: 'GSTIN',
      render: (r) => <span className="font-mono-tabular text-xs">{r.gstin || 'Unregistered / B2C'}</span>,
    },
    {
      key: 'balance',
      header: 'Receivable Balance',
      align: 'right',
      render: (r) => <span className="font-mono-tabular font-semibold">{formatInr(r.currentBalance)}</span>,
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

  const totalReceivable = rows.reduce((s, r) => s + (r.currentBalance || 0), 0);

  return (
    <div id="print-customers-ledger" className="space-y-5">
      <PrintHeader title="Customer Master Directory" subtitle={`${rows.length} Customers · Total Receivable ${formatInr(totalReceivable)}`} />
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#7A0C1B]/10 text-[#7A0C1B] flex items-center justify-center shrink-0">
            <UserCheck className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Customer Master</h1>
            <p className="text-xs text-slate-500">
              {rows.length} customers · Total Receivable:{' '}
              <span className="font-mono-tabular font-semibold text-slate-900">{formatInr(totalReceivable)}</span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canPrint && (
            <PrintButton
              targetId="print-customers-ledger"
              documentTitle="NOVAN-Customer-Ledger"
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
                  'novan-customers',
                  [
                    { key: 'code', label: 'Code' },
                    { key: 'name', label: 'Name' },
                    { key: 'phone', label: 'Phone' },
                    { key: 'gstin', label: 'GSTIN' },
                    { key: 'state', label: 'State' },
                    { key: 'currentBalance', label: 'Balance (INR)' },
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
              <Plus className="w-4 h-4" /> Add Customer
            </button>
          )}
        </div>
      </div>

      <DataTable
        data={rows}
        columns={columns}
        keyExtractor={(r) => r.id}
        loading={loading}
        searchPlaceholder="Search customer code, name, phone, GSTIN..."
        searchFilter={(r, q) =>
          r.code.toLowerCase().includes(q) ||
          r.name.toLowerCase().includes(q) ||
          r.phone.toLowerCase().includes(q) ||
          r.gstin.toLowerCase().includes(q)
        }
      />

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit Customer · ${editing.code}` : 'New Customer'}
      >
        <form id="cust-form" onSubmit={handleSave} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Customer Code *</label>
            <input
              type="text"
              required
              value={form.code}
              onChange={(e) => setForm({ ...form, code: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular uppercase"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Customer Name *</label>
            <input
              type="text"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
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
            <label className="block text-xs font-medium text-slate-700 mb-1">Alternate Mobile</label>
            <input
              type="text"
              value={form.alternatePhone}
              onChange={(e) => setForm({ ...form, alternatePhone: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Customer Type</label>
            <select
              value={form.customerType}
              onChange={(e) => setForm({ ...form, customerType: e.target.value as CustomerType })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            >
              <option value="Retail">Retail</option>
              <option value="Business">Business</option>
              <option value="Dealer">Dealer</option>
            </select>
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
            <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
            <input
              type="email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">GSTIN (Optional)</label>
            <input
              type="text"
              value={form.gstin}
              onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular uppercase"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">State (Place of Supply) *</label>
            <input
              type="text"
              required
              value={form.state}
              onChange={(e) => setForm({ ...form, state: e.target.value })}
              placeholder="e.g., West Bengal"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">Billing Address *</label>
            <input
              type="text"
              required
              value={form.billingAddress}
              onChange={(e) => setForm({ ...form, billingAddress: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">Shipping Address</label>
            <input
              type="text"
              value={form.shippingAddress}
              onChange={(e) => setForm({ ...form, shippingAddress: e.target.value })}
              placeholder="Defaults to Billing Address if blank"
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
              {saving ? 'Saving...' : 'Save Customer'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
