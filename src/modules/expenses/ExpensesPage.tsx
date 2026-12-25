import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Plus, Printer, Wallet, XCircle } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { usePrintPreview } from '../../context/PrintPreviewContext.tsx';
import {
  buildExpenseVoucherDocument,
  lookupBranchName,
  lookupWarehouseName,
} from '../../utils/printAdapters.ts';
import { extractFriendlyError } from '../../lib/firebase.ts';
import { hasPermission } from '../../lib/permissions.ts';
import { formatInr } from '../../lib/validators.ts';
import { listBranches, listWarehouses } from '../../services/erpService.ts';
import { getOrInitCatalogConfig } from '../../services/partyService.ts';
import {
  approveOrRejectExpense,
  listExpenses,
  saveExpense,
} from '../../services/salesFinanceService.ts';
import type { Branch, ExpenseRecord, Warehouse } from '../../types/erp.ts';
import { DataTable, type TableColumn } from '../../components/common/DataTable.tsx';
import { Modal } from '../../components/common/Modal.tsx';
import { PrintButton } from '../../components/common/PrintButton.tsx';
import { PrintHeader } from '../../components/common/PrintHeader.tsx';
import { StatusBadge } from '../../components/common/StatusBadge.tsx';

interface ExpensesPageProps {
  onNotify: (type: 'success' | 'error', text: string) => void;
}

export const ExpensesPage: React.FC<ExpensesPageProps> = ({ onNotify }) => {
  const { actor, profile, company } = useAuth();
  const { openPrintPreview } = usePrintPreview();
  const [rows, setRows] = useState<ExpenseRecord[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    voucherNumber: '',
    expenseDate: new Date().toISOString().slice(0, 10),
    branchId: '',
    warehouseId: '',
    category: '',
    description: '',
    amount: '0',
    gstAmount: '0',
    paymentMode: 'Bank' as ExpenseRecord['paymentMode'],
  });

  const canAdd = hasPermission(profile, 'expenses', 'add');
  const canApprove = hasPermission(profile, 'expenses', 'approve');
  const canPrint = hasPermission(profile, 'expenses', 'print');

  const load = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    try {
      const [exp, br, wh, cfg] = await Promise.all([
        listExpenses(actor),
        listBranches(actor),
        listWarehouses(actor),
        getOrInitCatalogConfig(actor),
      ]);
      setRows(exp);
      setBranches(br);
      setWarehouses(wh);
      setCategories(cfg.expenseCategories);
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
    const amt = Math.max(0, Number(form.amount) || 0);
    const gst = Math.max(0, Number(form.gstAmount) || 0);
    setSaving(true);
    try {
      await saveExpense(actor, {
        branchId: form.branchId,
        warehouseId: form.warehouseId,
        voucherNumber: form.voucherNumber.trim().toUpperCase(),
        expenseDate: form.expenseDate,
        category: form.category,
        description: form.description.trim(),
        amount: amt,
        gstAmount: gst,
        totalAmount: amt + gst,
        paymentMode: form.paymentMode,
        status: 'Pending',
      });
      onNotify('success', `Expense ${form.voucherNumber} submitted for approval.`);
      setModalOpen(false);
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDecision = async (exp: ExpenseRecord, decision: 'Approved' | 'Rejected') => {
    if (!actor) return;
    try {
      await approveOrRejectExpense(actor, exp, decision);
      onNotify('success', `Expense ${exp.voucherNumber} ${decision.toLowerCase()}.`);
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    }
  };

  const columns: TableColumn<ExpenseRecord>[] = [
    {
      key: 'v',
      header: 'Voucher & Date',
      render: (r) => (
        <div>
          <div className="font-mono-tabular font-semibold">{r.voucherNumber}</div>
          <div className="text-xs text-slate-500 font-mono-tabular">{r.expenseDate} · {r.paymentMode}</div>
        </div>
      ),
    },
    {
      key: 'cat',
      header: 'Category & Description',
      render: (r) => (
        <div>
          <div className="font-medium text-slate-900">{r.category}</div>
          <div className="text-xs text-slate-500">{r.description}</div>
        </div>
      ),
    },
    {
      key: 'tot',
      header: 'Total (incl. GST)',
      align: 'right',
      render: (r) => <span className="font-mono-tabular font-semibold">{formatInr(r.totalAmount)}</span>,
    },
    {
      key: 'st',
      header: 'Status',
      render: (r) => (
        <StatusBadge
          status={r.status === 'Approved' ? 'accepted' : r.status === 'Rejected' ? 'failed' : 'pending'}
          label={r.status}
        />
      ),
    },
    {
      key: 'act',
      header: 'Actions',
      align: 'right',
      hideOnPrint: true,
      render: (r) => (
        <div className="flex items-center justify-end gap-1.5">
          {canPrint && (
            <button
              type="button"
              onClick={() =>
                openPrintPreview(
                  buildExpenseVoucherDocument(r, {
                    branchName: lookupBranchName(branches, r.branchId),
                    warehouseName: lookupWarehouseName(warehouses, r.warehouseId),
                    companyLegalName: company?.legalName || company?.name,
                  }),
                )
              }
              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-[#5B1026] border border-[#D4AF75]/70 bg-white rounded hover:bg-[#FAF5F0]"
            >
              <Printer className="w-3.5 h-3.5" /> Print Preview
            </button>
          )}
          {canApprove && r.status === 'Pending' && (
            <>
              <button
                type="button"
                onClick={() => void handleDecision(r, 'Approved')}
                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-emerald-700 border border-emerald-300 rounded hover:bg-emerald-50"
              >
                <CheckCircle2 className="w-3.5 h-3.5" /> Approve
              </button>
              <button
                type="button"
                onClick={() => void handleDecision(r, 'Rejected')}
                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-red-700 border border-red-300 rounded hover:bg-red-50"
              >
                <XCircle className="w-3.5 h-3.5" /> Reject
              </button>
            </>
          )}
        </div>
      ),
    },
  ];

  return (
    <div id="print-expenses-report" className="space-y-5">
      <PrintHeader title="Expenses Register" subtitle="Operating Expense Vouchers & Approvals" />
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#7A0C1B]/10 text-[#7A0C1B] flex items-center justify-center shrink-0">
            <Wallet className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Expense Management</h1>
            <p className="text-xs text-slate-500">
              {rows.length} vouchers · Approved expenses post automatically to accounting ledger
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canPrint && (
            <PrintButton
              targetId="print-expenses-report"
              documentTitle="NOVAN-Expense-Report"
              label="Print List"
              orientation="landscape"
              onNotify={onNotify}
            />
          )}
          {canAdd && (
            <button
              type="button"
              onClick={() => {
                setForm({
                  voucherNumber: `EXP-${String(rows.length + 1).padStart(4, '0')}`,
                  expenseDate: new Date().toISOString().slice(0, 10),
                  branchId: branches[0]?.id ?? '',
                  warehouseId: warehouses[0]?.id ?? '',
                  category: categories[0] ?? 'Factory Rent & Utilities',
                  description: '',
                  amount: '0',
                  gstAmount: '0',
                  paymentMode: 'Bank',
                });
                setModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-lg"
            >
              <Plus className="w-4 h-4" /> Record Expense
            </button>
          )}
        </div>
      </div>

      <DataTable
        data={rows}
        columns={columns}
        keyExtractor={(r) => r.id}
        loading={loading}
        searchPlaceholder="Search voucher, category, description..."
        searchFilter={(r, q) =>
          r.voucherNumber.toLowerCase().includes(q) ||
          r.category.toLowerCase().includes(q) ||
          r.description.toLowerCase().includes(q)
        }
      />

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Submit Expense Voucher">
        <form onSubmit={handleSave} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Voucher No. *</label>
            <input
              type="text"
              required
              value={form.voucherNumber}
              onChange={(e) => setForm({ ...form, voucherNumber: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Date *</label>
            <input
              type="date"
              required
              value={form.expenseDate}
              onChange={(e) => setForm({ ...form, expenseDate: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Category *</label>
            <select
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            >
              {categories.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Payment Mode</label>
            <select
              value={form.paymentMode}
              onChange={(e) => setForm({ ...form, paymentMode: e.target.value as ExpenseRecord['paymentMode'] })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            >
              <option value="Bank">Bank / NEFT</option>
              <option value="UPI">UPI</option>
              <option value="Cash">Petty Cash</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Base Amount (INR) *</label>
            <input
              type="number"
              min={1}
              step="0.01"
              required
              value={form.amount}
              onChange={(e) => setForm({ ...form, amount: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">GST Amount (INR)</label>
            <input
              type="number"
              min={0}
              step="0.01"
              value={form.gstAmount}
              onChange={(e) => setForm({ ...form, gstAmount: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">Description *</label>
            <input
              type="text"
              required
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
              className="px-4 py-2 text-sm font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-lg"
            >
              {saving ? 'Submitting...' : 'Submit Expense'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
