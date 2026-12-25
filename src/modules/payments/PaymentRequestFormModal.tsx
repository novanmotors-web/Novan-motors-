import React, { useMemo, useState } from 'react';
import { Plus, Trash2, Paperclip } from 'lucide-react';
import { Modal } from '../../components/common/Modal.tsx';
import { ThreeDButton } from '../../components/3d/ThreeDButton.tsx';
import { round2 } from '../../lib/gstEngine.ts';
import { sumExpenseItems, sumInvoiceRefs } from '../../lib/paymentRequestRules.ts';
import {
  ERP_DEPARTMENTS,
  PAYMENT_EXECUTION_MODES,
  PAYMENT_PAYEE_TYPES,
  PAYMENT_PRIORITIES,
  PURCHASE_PAYMENT_TYPES,
  type AccountHead,
  type Branch,
  type Customer,
  type Dealer,
  type ErpDepartment,
  type ExpenseCategoryConfig,
  type PaymentAttachmentMeta,
  type PaymentExecutionMode,
  type PaymentInvoiceRef,
  type PaymentPayeeType,
  type PaymentPriority,
  type PaymentRequest,
  type PaymentRequestItem,
  type PaymentRequestKind,
  type PurchaseInvoice,
  type PurchaseOrder,
  type PurchasePaymentType,
  type Supplier,
} from '../../types/erp.ts';
import type { SavePaymentRequestInput } from '../../services/paymentRequestService.ts';

interface Props {
  open: boolean;
  onClose: () => void;
  defaultKind: PaymentRequestKind;
  defaultDepartment: ErpDepartment;
  editing?: PaymentRequest | null;
  branches: Branch[];
  suppliers: Supplier[];
  dealers: Dealer[];
  customers: Customer[];
  purchaseOrders: PurchaseOrder[];
  purchaseInvoices: PurchaseInvoice[];
  categories: ExpenseCategoryConfig[];
  cashBankAccounts: AccountHead[];
  actorUid: string;
  onSave: (input: SavePaymentRequestInput) => Promise<void>;
}

const emptyExpenseLine = (defaultCat: string, defaultSub: string, today: string): PaymentRequestItem => ({
  id: `li-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
  category: defaultCat,
  subcategory: defaultSub,
  description: '',
  expenseDate: today,
  quantity: 1,
  unitRate: 0,
  taxableAmount: 0,
  gstAmount: 0,
  totalAmount: 0,
});

export const PaymentRequestFormModal: React.FC<Props> = ({
  open,
  onClose,
  defaultKind,
  defaultDepartment,
  editing,
  branches,
  suppliers,
  dealers,
  customers,
  purchaseOrders,
  purchaseInvoices,
  categories,
  cashBankAccounts,
  actorUid,
  onSave,
}) => {
  const today = new Date().toISOString().slice(0, 10);
  const firstCat = categories[0]?.name || 'Office & Admin Expenses';
  const firstSub = categories[0]?.subcategories[0] || '';

  const [requestKind, setRequestKind] = useState<PaymentRequestKind>(editing?.requestKind ?? defaultKind);
  const [departmentName, setDepartmentName] = useState<ErpDepartment>(
    editing?.departmentName ?? (defaultKind === 'PURCHASE' ? 'Purchase Department' : defaultDepartment),
  );
  const [branchId, setBranchId] = useState<string>(editing?.branchId || branches[0]?.id || '');
  const [requestDate, setRequestDate] = useState(editing?.requestDate || today);
  const [expenseDate, setExpenseDate] = useState(editing?.expenseDate || today);
  const [requiredPaymentDate, setRequiredPaymentDate] = useState(editing?.requiredPaymentDate || today);
  const [purchasePaymentType, setPurchasePaymentType] = useState<PurchasePaymentType>(
    editing?.purchasePaymentType || 'Purchase Invoice Payment',
  );
  const [category, setCategory] = useState(editing?.category || firstCat);
  const [subcategory, setSubcategory] = useState(editing?.subcategory || firstSub);
  const [payeeType, setPayeeType] = useState<PaymentPayeeType>(
    editing?.payeeType || (defaultKind === 'PURCHASE' ? 'Supplier' : 'Vendor'),
  );
  const [payeeId, setPayeeId] = useState(editing?.payeeId || '');
  const [payeeCode, setPayeeCode] = useState(editing?.payeeCode || '');
  const [payeeName, setPayeeName] = useState(editing?.payeeName || '');
  const [relatedPoNumber, setRelatedPoNumber] = useState(editing?.relatedPoNumber || '');
  const [relatedGrnNumber, setRelatedGrnNumber] = useState(editing?.relatedGrnNumber || '');
  const [relatedJobCardNumber, setRelatedJobCardNumber] = useState(editing?.relatedJobCardNumber || '');
  const [advanceAuthorized, setAdvanceAuthorized] = useState(Boolean(editing?.advanceAuthorized));
  const [priority, setPriority] = useState<PaymentPriority>(editing?.priority || 'Normal');
  const [preferredPaymentMethod, setPreferredPaymentMethod] = useState<PaymentExecutionMode>(
    editing?.preferredPaymentMethod || 'Bank Transfer',
  );
  const [preferredAccountId, setPreferredAccountId] = useState(editing?.preferredAccountId || '');
  const [description, setDescription] = useState(editing?.description || '');
  const [reason, setReason] = useState(editing?.reason || '');
  const [remarks, setRemarks] = useState(editing?.remarks || '');
  const [directAmount, setDirectAmount] = useState<string>(
    editing && !editing.items.length && !editing.invoiceRefs.length ? String(editing.requestedAmount) : '',
  );
  const [directGst, setDirectGst] = useState<string>(
    editing && !editing.items.length && !editing.invoiceRefs.length ? String(editing.gstAmount) : '0',
  );
  const [items, setItems] = useState<PaymentRequestItem[]>(
    editing?.items?.length ? editing.items : [emptyExpenseLine(firstCat, firstSub, today)],
  );
  const [invoiceRefs, setInvoiceRefs] = useState<PaymentInvoiceRef[]>(editing?.invoiceRefs ?? []);
  const [attachments, setAttachments] = useState<PaymentAttachmentMeta[]>(editing?.attachments ?? []);
  const [attachName, setAttachName] = useState('');
  const [attachUrl, setAttachUrl] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  const selectedCatObj = useMemo(
    () => categories.find((c) => c.name === category) ?? categories[0],
    [categories, category],
  );

  const supplierInvoices = useMemo(
    () =>
      purchaseInvoices.filter(
        (pi) => pi.supplierId === payeeId && (pi.balanceDue ?? pi.grandTotal - pi.amountPaid) > 0.01,
      ),
    [purchaseInvoices, payeeId],
  );

  const supplierPos = useMemo(
    () => purchaseOrders.filter((po) => po.supplierId === payeeId),
    [purchaseOrders, payeeId],
  );

  const expenseTotals = useMemo(() => sumExpenseItems(items), [items]);
  const purchaseInvTotals = useMemo(() => sumInvoiceRefs(invoiceRefs), [invoiceRefs]);

  const computedTotal = useMemo(() => {
    if (requestKind === 'PURCHASE') {
      if (invoiceRefs.length > 0) return purchaseInvTotals.requested;
      return round2((Number(directAmount) || 0) + (Number(directGst) || 0));
    }
    if (items.length > 0 && expenseTotals.total > 0) return expenseTotals.total;
    return round2((Number(directAmount) || 0) + (Number(directGst) || 0));
  }, [requestKind, invoiceRefs, purchaseInvTotals, items, expenseTotals, directAmount, directGst]);

  const handleKindSwitch = (kind: PaymentRequestKind) => {
    setRequestKind(kind);
    if (kind === 'PURCHASE') {
      setDepartmentName('Purchase Department');
      setPayeeType('Supplier');
      setCategory('Purchase Payment');
      setSubcategory(purchasePaymentType);
    } else {
      setDepartmentName(defaultDepartment);
      setCategory(firstCat);
      setSubcategory(firstSub);
    }
  };

  const handleToggleInvoice = (pi: PurchaseInvoice) => {
    const exists = invoiceRefs.some((r) => r.purchaseInvoiceId === pi.id);
    if (exists) {
      setInvoiceRefs((prev) => prev.filter((r) => r.purchaseInvoiceId !== pi.id));
    } else {
      const due = round2(Math.max(0, pi.grandTotal - (pi.amountPaid || 0)));
      const gstShare = pi.grandTotal > 0 ? round2((pi.gstTotal || 0) * (due / pi.grandTotal)) : 0;
      setInvoiceRefs((prev) => [
        ...prev,
        {
          purchaseInvoiceId: pi.id,
          poId: pi.poId,
          poNumber: pi.poNumber,
          grnId: pi.grnId,
          grnNumber: pi.grnNumber,
          supplierInvoiceNumber: pi.supplierInvoiceNumber || pi.invoiceNumber,
          invoiceDate: pi.invoiceDate,
          dueDate: pi.dueDate,
          invoiceAmount: pi.grandTotal,
          previousPaidAmount: pi.amountPaid || 0,
          outstandingAmount: due,
          requestedAmount: due,
          gstAmount: gstShare,
        },
      ]);
      if (!relatedPoNumber && pi.poNumber) setRelatedPoNumber(pi.poNumber);
      if (!relatedGrnNumber && pi.grnNumber) setRelatedGrnNumber(pi.grnNumber);
    }
  };

  const updateItem = (idx: number, patch: Partial<PaymentRequestItem>) => {
    setItems((prev) =>
      prev.map((it, i) => {
        if (i !== idx) return it;
        const next = { ...it, ...patch };
        if ('quantity' in patch || 'unitRate' in patch) {
          next.taxableAmount = round2((Number(next.quantity) || 0) * (Number(next.unitRate) || 0));
        }
        next.totalAmount = round2((Number(next.taxableAmount) || 0) + (Number(next.gstAmount) || 0));
        return next;
      }),
    );
  };

  const addAttachment = () => {
    if (!attachName.trim()) return;
    setAttachments((prev) => [
      ...prev,
      {
        id: `att-${Date.now()}`,
        fileName: attachName.trim(),
        mimeType: 'application/octet-stream',
        sizeBytes: 0,
        refUrl: attachUrl.trim() || undefined,
        uploadedAt: new Date().toISOString(),
        uploadedBy: actorUid,
      },
    ]);
    setAttachName('');
    setAttachUrl('');
  };

  const handleSubmit = async (submitNow: boolean) => {
    setErr('');
    if (!payeeName.trim()) {
      setErr('Please select or enter a Payee name.');
      return;
    }
    if (computedTotal <= 0) {
      setErr('Total requested amount must be greater than zero.');
      return;
    }
    const validItems = requestKind === 'EXPENSE' ? items.filter((it) => it.totalAmount > 0 && (it.description.trim() || it.subcategory)) : [];
    const prefAcc = cashBankAccounts.find((a) => a.id === preferredAccountId);

    setSaving(true);
    try {
      await onSave({
        id: editing?.id,
        requestNumber: editing?.requestNumber,
        requestDate,
        branchId,
        departmentName,
        requestKind,
        purchasePaymentType: requestKind === 'PURCHASE' ? purchasePaymentType : undefined,
        category: requestKind === 'PURCHASE' ? 'Purchase Payment' : category,
        subcategory: requestKind === 'PURCHASE' ? purchasePaymentType : subcategory,
        payeeType,
        payeeId,
        payeeCode,
        payeeName,
        relatedPoNumber,
        relatedGrnNumber,
        relatedJobCardNumber,
        description,
        expenseDate,
        requestedAmount:
          requestKind === 'EXPENSE' && validItems.length > 0
            ? sumExpenseItems(validItems).taxable
            : Number(directAmount) || 0,
        gstAmount:
          requestKind === 'EXPENSE' && validItems.length > 0
            ? sumExpenseItems(validItems).gst
            : Number(directGst) || 0,
        priority,
        preferredPaymentMethod,
        requiredPaymentDate,
        preferredAccountId: prefAcc?.id || '',
        preferredAccountName: prefAcc ? `${prefAcc.code} · ${prefAcc.name}` : '',
        reason,
        remarks,
        items: validItems,
        invoiceRefs: requestKind === 'PURCHASE' ? invoiceRefs : [],
        attachments,
        advanceAuthorized,
        submitNow,
      });
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to save payment request.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? `Edit Payment Request · ${editing.requestNumber}` : 'New Universal Payment Request'}
      maxWidthClass="max-w-4xl"
      footer={
        <>
          <ThreeDButton variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </ThreeDButton>
          <ThreeDButton variant="outline" onClick={() => void handleSubmit(false)} loading={saving}>
            Save Draft
          </ThreeDButton>
          <ThreeDButton variant="primary" onClick={() => void handleSubmit(true)} loading={saving}>
            Submit for Approval
          </ThreeDButton>
        </>
      }
    >
      <div className="space-y-4">
        {err && (
          <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700 font-medium">
            {err}
          </div>
        )}

        {/* Request Kind Switch */}
        <div className="flex gap-2 p-1 rounded-xl bg-[#F4ECEE] border border-[#E5D5DA]">
          <button
            type="button"
            onClick={() => handleKindSwitch('PURCHASE')}
            className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-all ${
              requestKind === 'PURCHASE'
                ? 'bg-[#5B1026] text-[#F5E7C4] shadow-sm'
                : 'text-[#5B1026] hover:bg-white/60'
            }`}
          >
            Purchase Payment Request (Supplier / PO / GRN / Bills)
          </button>
          <button
            type="button"
            onClick={() => handleKindSwitch('EXPENSE')}
            className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-all ${
              requestKind === 'EXPENSE'
                ? 'bg-[#5B1026] text-[#F5E7C4] shadow-sm'
                : 'text-[#5B1026] hover:bg-white/60'
            }`}
          >
            Department Expense Payment Request
          </button>
        </div>

        {/* Core Metadata Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-[#5B1026] mb-1">Department</label>
            <select
              value={departmentName}
              onChange={(e) => setDepartmentName(e.target.value as ErpDepartment)}
              className="w-full rounded-lg border border-[#DCC8CE] bg-white px-2.5 py-1.5 text-xs"
            >
              {ERP_DEPARTMENTS.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-[#5B1026] mb-1">Branch</label>
            <select
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
              className="w-full rounded-lg border border-[#DCC8CE] bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="">Head Office / All</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>{b.code} · {b.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-[#5B1026] mb-1">Priority</label>
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value as PaymentPriority)}
              className="w-full rounded-lg border border-[#DCC8CE] bg-white px-2.5 py-1.5 text-xs"
            >
              {PAYMENT_PRIORITIES.map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-[#5B1026] mb-1">Request Date</label>
            <input
              type="date"
              value={requestDate}
              onChange={(e) => setRequestDate(e.target.value)}
              className="w-full rounded-lg border border-[#DCC8CE] bg-white px-2.5 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-[#5B1026] mb-1">Expense / Bill Date</label>
            <input
              type="date"
              value={expenseDate}
              onChange={(e) => setExpenseDate(e.target.value)}
              className="w-full rounded-lg border border-[#DCC8CE] bg-white px-2.5 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-[#5B1026] mb-1">Required Payment Date</label>
            <input
              type="date"
              value={requiredPaymentDate}
              onChange={(e) => setRequiredPaymentDate(e.target.value)}
              className="w-full rounded-lg border border-[#DCC8CE] bg-white px-2.5 py-1.5 text-xs"
            />
          </div>
        </div>

        {/* Purchase Type or Expense Category */}
        {requestKind === 'PURCHASE' ? (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-[#FAF6F7] border border-[#E5D5DA] rounded-xl p-3">
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold text-[#5B1026] mb-1">Purchase Payment Type</label>
              <select
                value={purchasePaymentType}
                onChange={(e) => setPurchasePaymentType(e.target.value as PurchasePaymentType)}
                className="w-full rounded-lg border border-[#DCC8CE] bg-white px-2.5 py-1.5 text-xs"
              >
                {PURCHASE_PAYMENT_TYPES.map((pt) => (
                  <option key={pt} value={pt}>{pt}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#5B1026] mb-1">Select Supplier</label>
              <select
                value={payeeId}
                onChange={(e) => {
                  const s = suppliers.find((x) => x.id === e.target.value);
                  setPayeeId(s?.id || '');
                  setPayeeCode(s?.code || '');
                  setPayeeName(s?.name || '');
                  setPayeeType('Supplier');
                  setInvoiceRefs([]);
                }}
                className="w-full rounded-lg border border-[#DCC8CE] bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="">-- Choose Supplier --</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} · {s.name} (Payable ₹{(s.payableAmount || 0).toLocaleString('en-IN')})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#5B1026] mb-1">PO Number</label>
              <input
                list="pr-po-list"
                value={relatedPoNumber}
                onChange={(e) => setRelatedPoNumber(e.target.value)}
                placeholder="e.g. PO-2026-001"
                className="w-full rounded-lg border border-[#DCC8CE] bg-white px-2.5 py-1.5 text-xs"
              />
              <datalist id="pr-po-list">
                {supplierPos.map((po) => (
                  <option key={po.id} value={po.poNumber} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#5B1026] mb-1">GRN Number</label>
              <input
                value={relatedGrnNumber}
                onChange={(e) => setRelatedGrnNumber(e.target.value)}
                placeholder="Optional GRN Ref"
                className="w-full rounded-lg border border-[#DCC8CE] bg-white px-2.5 py-1.5 text-xs"
              />
            </div>
            {purchasePaymentType === 'Supplier Advance Payment' && (
              <div className="flex items-center gap-2 pt-4">
                <input
                  id="adv-auth"
                  type="checkbox"
                  checked={advanceAuthorized}
                  onChange={(e) => setAdvanceAuthorized(e.target.checked)}
                />
                <label htmlFor="adv-auth" className="text-[11px] text-[#4A323A] font-medium">
                  Authorized Advance (if no PO)
                </label>
              </div>
            )}

            {/* Multi-Invoice Selection for Same Supplier */}
            {payeeId && supplierInvoices.length > 0 && (
              <div className="sm:col-span-3 space-y-2 pt-2 border-t border-[#E5D5DA]">
                <div className="text-[11px] font-semibold text-[#5B1026]">
                  Link Pending Purchase Invoices (Same Supplier — Multiple Allowed)
                </div>
                <div className="max-h-44 overflow-y-auto border border-[#E5D5DA] rounded-lg bg-white divide-y divide-[#F0E5E8]">
                  {supplierInvoices.map((pi) => {
                    const selected = invoiceRefs.find((r) => r.purchaseInvoiceId === pi.id);
                    const due = round2(Math.max(0, pi.grandTotal - (pi.amountPaid || 0)));
                    return (
                      <div key={pi.id} className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(selected)}
                            onChange={() => handleToggleInvoice(pi)}
                          />
                          <span className="font-semibold text-[#3B0818]">
                            {pi.supplierInvoiceNumber || pi.invoiceNumber}
                          </span>
                          <span className="text-[#6E4F59]">
                            Date: {pi.invoiceDate} · Bill ₹{pi.grandTotal.toLocaleString('en-IN')} · Paid ₹{(pi.amountPaid || 0).toLocaleString('en-IN')} · Due ₹{due.toLocaleString('en-IN')}
                          </span>
                        </label>
                        {selected && (
                          <div className="flex items-center gap-1.5">
                            <span className="text-[11px] text-[#6E4F59]">Req ₹</span>
                            <input
                              type="number"
                              min={0}
                              max={due}
                              value={selected.requestedAmount}
                              onChange={(e) => {
                                const val = Math.min(due, Math.max(0, Number(e.target.value) || 0));
                                setInvoiceRefs((prev) =>
                                  prev.map((r) =>
                                    r.purchaseInvoiceId === pi.id ? { ...r, requestedAmount: val } : r,
                                  ),
                                );
                              }}
                              className="w-24 rounded border border-[#DCC8CE] px-2 py-0.5 text-right text-xs font-mono-tabular"
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-[#FAF6F7] border border-[#E5D5DA] rounded-xl p-3">
            <div>
              <label className="block text-[11px] font-semibold text-[#5B1026] mb-1">Expense Category</label>
              <select
                value={category}
                onChange={(e) => {
                  const found = categories.find((c) => c.name === e.target.value);
                  setCategory(e.target.value);
                  setSubcategory(found?.subcategories[0] || '');
                }}
                className="w-full rounded-lg border border-[#DCC8CE] bg-white px-2.5 py-1.5 text-xs"
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.name}>{c.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#5B1026] mb-1">Subcategory</label>
              <select
                value={subcategory}
                onChange={(e) => setSubcategory(e.target.value)}
                className="w-full rounded-lg border border-[#DCC8CE] bg-white px-2.5 py-1.5 text-xs"
              >
                {(selectedCatObj?.subcategories || ['General']).map((sc) => (
                  <option key={sc} value={sc}>{sc}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#5B1026] mb-1">Job Card / Ref (Optional)</label>
              <input
                value={relatedJobCardNumber}
                onChange={(e) => setRelatedJobCardNumber(e.target.value)}
                placeholder="e.g. JC-2026-014"
                className="w-full rounded-lg border border-[#DCC8CE] bg-white px-2.5 py-1.5 text-xs"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#5B1026] mb-1">Payee Type</label>
              <select
                value={payeeType}
                onChange={(e) => {
                  setPayeeType(e.target.value as PaymentPayeeType);
                  setPayeeId('');
                  setPayeeCode('');
                }}
                className="w-full rounded-lg border border-[#DCC8CE] bg-white px-2.5 py-1.5 text-xs"
              >
                {PAYMENT_PAYEE_TYPES.map((pt) => (
                  <option key={pt} value={pt}>{pt}</option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold text-[#5B1026] mb-1">Payee Name</label>
              {(payeeType === 'Supplier' || payeeType === 'Vendor') && suppliers.length > 0 ? (
                <div className="flex gap-2">
                  <select
                    value={payeeId}
                    onChange={(e) => {
                      const s = suppliers.find((x) => x.id === e.target.value);
                      setPayeeId(s?.id || '');
                      setPayeeCode(s?.code || '');
                      if (s) setPayeeName(s.name);
                    }}
                    className="w-1/2 rounded-lg border border-[#DCC8CE] bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value="">-- Optional Saved Vendor --</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                  <input
                    value={payeeName}
                    onChange={(e) => setPayeeName(e.target.value)}
                    placeholder="Or type payee name"
                    className="w-1/2 rounded-lg border border-[#DCC8CE] bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
              ) : payeeType === 'Dealer' && dealers.length > 0 ? (
                <select
                  value={payeeId}
                  onChange={(e) => {
                    const d = dealers.find((x) => x.id === e.target.value);
                    setPayeeId(d?.id || '');
                    setPayeeCode(d?.code || '');
                    setPayeeName(d?.name || '');
                  }}
                  className="w-full rounded-lg border border-[#DCC8CE] bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="">-- Select Dealer --</option>
                  {dealers.map((d) => (
                    <option key={d.id} value={d.id}>{d.code} · {d.name}</option>
                  ))}
                </select>
              ) : payeeType === 'Customer' && customers.length > 0 ? (
                <select
                  value={payeeId}
                  onChange={(e) => {
                    const c = customers.find((x) => x.id === e.target.value);
                    setPayeeId(c?.id || '');
                    setPayeeCode(c?.code || '');
                    setPayeeName(c?.name || '');
                  }}
                  className="w-full rounded-lg border border-[#DCC8CE] bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="">-- Select Customer --</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>{c.code} · {c.name}</option>
                  ))}
                </select>
              ) : (
                <input
                  value={payeeName}
                  onChange={(e) => setPayeeName(e.target.value)}
                  placeholder="Enter Employee, Transporter, Govt Dept or Vendor name"
                  className="w-full rounded-lg border border-[#DCC8CE] bg-white px-2.5 py-1.5 text-xs"
                />
              )}
            </div>
          </div>
        )}

        {/* Multiple Expense Line Items OR Direct Amount */}
        {requestKind === 'EXPENSE' ? (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#3B0818]">Expense Line Items</span>
              <button
                type="button"
                onClick={() => setItems((prev) => [...prev, emptyExpenseLine(category, subcategory, expenseDate)])}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#5B1026] hover:text-[#801C3A]"
              >
                <Plus className="w-3.5 h-3.5" /> Add Line Item
              </button>
            </div>
            <div className="border border-[#E5D5DA] rounded-xl overflow-hidden bg-white">
              <table className="w-full text-xs">
                <thead className="bg-[#FAF6F7] text-[#5B1026]">
                  <tr>
                    <th className="text-left px-2 py-1.5">Description</th>
                    <th className="text-right px-2 py-1.5 w-16">Qty</th>
                    <th className="text-right px-2 py-1.5 w-24">Rate ₹</th>
                    <th className="text-right px-2 py-1.5 w-20">GST ₹</th>
                    <th className="text-right px-2 py-1.5 w-24">Total ₹</th>
                    <th className="w-8" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0E5E8]">
                  {items.map((it, idx) => (
                    <tr key={it.id}>
                      <td className="px-2 py-1.5">
                        <input
                          value={it.description}
                          onChange={(e) => updateItem(idx, { description: e.target.value })}
                          placeholder="Particulars..."
                          className="w-full rounded border border-[#DCC8CE] px-2 py-1 text-xs"
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          type="number"
                          min={0}
                          value={it.quantity}
                          onChange={(e) => updateItem(idx, { quantity: Number(e.target.value) || 0 })}
                          className="w-full rounded border border-[#DCC8CE] px-1.5 py-1 text-right font-mono-tabular"
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          type="number"
                          min={0}
                          value={it.unitRate}
                          onChange={(e) => updateItem(idx, { unitRate: Number(e.target.value) || 0 })}
                          className="w-full rounded border border-[#DCC8CE] px-1.5 py-1 text-right font-mono-tabular"
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          type="number"
                          min={0}
                          value={it.gstAmount}
                          onChange={(e) => updateItem(idx, { gstAmount: Number(e.target.value) || 0 })}
                          className="w-full rounded border border-[#DCC8CE] px-1.5 py-1 text-right font-mono-tabular"
                        />
                      </td>
                      <td className="px-2 py-1.5 text-right font-semibold font-mono-tabular text-[#3B0818]">
                        ₹{it.totalAmount.toFixed(2)}
                      </td>
                      <td className="px-1 text-center">
                        {items.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                            className="text-rose-500 hover:text-rose-700 p-1"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          invoiceRefs.length === 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-[#5B1026] mb-1">
                  Requested Base Amount (₹)
                </label>
                <input
                  type="number"
                  min={0}
                  value={directAmount}
                  onChange={(e) => setDirectAmount(e.target.value)}
                  className="w-full rounded-lg border border-[#DCC8CE] bg-white px-2.5 py-1.5 text-xs font-mono-tabular"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#5B1026] mb-1">
                  GST Amount (₹)
                </label>
                <input
                  type="number"
                  min={0}
                  value={directGst}
                  onChange={(e) => setDirectGst(e.target.value)}
                  className="w-full rounded-lg border border-[#DCC8CE] bg-white px-2.5 py-1.5 text-xs font-mono-tabular"
                />
              </div>
            </div>
          )
        )}

        {/* Payment Method & Preferred Account */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-[#5B1026] mb-1">Preferred Method</label>
            <select
              value={preferredPaymentMethod}
              onChange={(e) => setPreferredPaymentMethod(e.target.value as PaymentExecutionMode)}
              className="w-full rounded-lg border border-[#DCC8CE] bg-white px-2.5 py-1.5 text-xs"
            >
              {PAYMENT_EXECUTION_MODES.map((m) => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-[#5B1026] mb-1">Bank / Cash Account Pref</label>
            <select
              value={preferredAccountId}
              onChange={(e) => setPreferredAccountId(e.target.value)}
              className="w-full rounded-lg border border-[#DCC8CE] bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="">-- Accounts to decide --</option>
              {cashBankAccounts.map((a) => (
                <option key={a.id} value={a.id}>{a.code} · {a.name}</option>
              ))}
            </select>
          </div>
          <div className="rounded-xl bg-gradient-to-br from-[#5B1026] to-[#801C3A] text-[#F5E7C4] px-3 py-2 flex flex-col justify-center">
            <div className="text-[10px] uppercase tracking-wider opacity-80">Total Request Amount</div>
            <div className="text-lg font-bold font-mono-tabular">
              ₹{computedTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
            </div>
          </div>
        </div>

        {/* Reason / Description / Attachments */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-[#5B1026] mb-1">Description / Purpose</label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Explain expense or purchase payment purpose..."
              className="w-full rounded-lg border border-[#DCC8CE] bg-white px-2.5 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-[#5B1026] mb-1">Reason / Remarks</label>
            <textarea
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Business justification or notes for approver..."
              className="w-full rounded-lg border border-[#DCC8CE] bg-white px-2.5 py-1.5 text-xs"
            />
          </div>
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-[#5B1026] mb-1">
            Supporting Bill / Receipt Metadata (No passwords or bank credentials)
          </label>
          <div className="flex flex-wrap gap-2">
            <input
              value={attachName}
              onChange={(e) => setAttachName(e.target.value)}
              placeholder="Bill filename (e.g. Fuel_Receipt_102.pdf)"
              className="flex-1 min-w-[160px] rounded-lg border border-[#DCC8CE] bg-white px-2.5 py-1.5 text-xs"
            />
            <input
              value={attachUrl}
              onChange={(e) => setAttachUrl(e.target.value)}
              placeholder="Optional document URL"
              className="flex-1 min-w-[160px] rounded-lg border border-[#DCC8CE] bg-white px-2.5 py-1.5 text-xs"
            />
            <ThreeDButton variant="outline" onClick={addAttachment}>
              <Paperclip className="w-3.5 h-3.5 mr-1" /> Attach
            </ThreeDButton>
          </div>
          {attachments.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {attachments.map((att) => (
                <span
                  key={att.id}
                  className="inline-flex items-center gap-1 text-[11px] bg-[#F4ECEE] text-[#5B1026] border border-[#DCC8CE] rounded-md px-2 py-0.5"
                >
                  {att.fileName}
                  <button
                    type="button"
                    onClick={() => setAttachments((p) => p.filter((x) => x.id !== att.id))}
                    className="text-rose-600 ml-1"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
};
