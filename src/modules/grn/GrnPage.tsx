import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, ClipboardCheck, Edit3, Plus, Printer, Send, XCircle } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { usePrintPreview } from '../../context/PrintPreviewContext.tsx';
import { buildGrnDocument, lookupWarehouseName } from '../../utils/printAdapters.ts';
import { extractFriendlyError } from '../../lib/firebase.ts';
import { hasPermission } from '../../lib/permissions.ts';
import { listProducts, listWarehouses } from '../../services/erpService.ts';
import {
  approveAndPostGrn,
  listGrns,
  listPurchaseOrders,
  rejectGrn,
  saveGrnDraft,
  submitGrnForApproval,
} from '../../services/procurementInventoryService.ts';
import { buildVariantLabel } from '../../lib/modelAndLedger.ts';
import type { GrnItem, GrnRecord, Product, PurchaseOrder, Warehouse } from '../../types/erp.ts';
import { DataTable, type TableColumn } from '../../components/common/DataTable.tsx';
import { Modal } from '../../components/common/Modal.tsx';
import { PrintButton } from '../../components/common/PrintButton.tsx';
import { PrintHeader } from '../../components/common/PrintHeader.tsx';
import { StatusBadge } from '../../components/common/StatusBadge.tsx';

interface GrnPageProps {
  onNotify: (type: 'success' | 'error', text: string) => void;
}

export const GrnPage: React.FC<GrnPageProps> = ({ onNotify }) => {
  const { actor, profile, company } = useAuth();
  const { openPrintPreview } = usePrintPreview();
  const [grns, setGrns] = useState<GrnRecord[]>([]);
  const [pos, setPos] = useState<PurchaseOrder[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingGrn, setEditingGrn] = useState<GrnRecord | null>(null);
  const [rejectTarget, setRejectTarget] = useState<GrnRecord | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [busyGrnId, setBusyGrnId] = useState<string | null>(null);

  const [selectedPoId, setSelectedPoId] = useState('');
  const [grnNumber, setGrnNumber] = useState('');
  const [supplierInvoiceNumber, setSupplierInvoiceNumber] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(new Date().toISOString().slice(0, 10));
  const [receivedDate, setReceivedDate] = useState(new Date().toISOString().slice(0, 10));
  const [remarks, setRemarks] = useState('');
  const [items, setItems] = useState<GrnItem[]>([]);

  const canAdd = hasPermission(profile, 'grn', 'add');
  const canEdit = hasPermission(profile, 'grn', 'edit');
  const canApprove = hasPermission(profile, 'grn', 'approve');
  const canPost = hasPermission(profile, 'grn', 'post');
  const canReject = hasPermission(profile, 'grn', 'reject');
  const canPrint = hasPermission(profile, 'grn', 'print');
  const canApproveOrPost = canApprove || canPost;
  const canRejectAction = canApprove || canReject;

  const load = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    try {
      const [g, p, w, pr] = await Promise.all([
        listGrns(actor),
        listPurchaseOrders(actor),
        listWarehouses(actor),
        listProducts(actor),
      ]);
      setGrns(g);
      setPos(p);
      setWarehouses(w);
      setProducts(pr);
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setLoading(false);
    }
  }, [actor, onNotify]);

  useEffect(() => {
    void load();
  }, [load]);

  const openEligiblePos = pos.filter((p) =>
    ['Approved', 'Ordered', 'Partially Received'].includes(p.status),
  );

  const selectPo = (poId: string) => {
    setSelectedPoId(poId);
    const po = pos.find((p) => p.id === poId);
    if (!po) return setItems([]);
    setItems(
      po.items.map((pi) => {
        const pending = Math.max(0, pi.quantity - (pi.receivedQuantity || 0));
        return {
          productId: pi.productId,
          productCode: pi.productCode,
          productName: pi.productName,
          orderedQuantity: pending,
          receivedQuantity: pending,
          acceptedQuantity: pending,
          rejectedQuantity: 0,
          shortageQuantity: 0,
          damageQuantity: 0,
          unitRate: pi.unitRate,
          batchNumber: `BATCH-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`,
          serialNumbers: [],
          vlModelId: pi.vlModelId || '',
          vlModelCode: pi.vlModelCode || '',
          vlModelName: pi.vlModelName || '',
          colourId: pi.colourId || '',
          colourCode: pi.colourCode || '',
          colourName: pi.colourName || '',
          batteryId: pi.batteryId || '',
          batteryCode: pi.batteryCode || '',
          batteryName: pi.batteryName || '',
          chargerId: pi.chargerId || '',
          chargerCode: pi.chargerCode || '',
          chargerName: pi.chargerName || '',
          bomId: pi.bomId || '',
          bomVersion: pi.bomVersion || '',
        };
      }),
    );
  };

  const openCreate = () => {
    setEditingGrn(null);
    setGrnNumber(`NM/GRN/${new Date().getFullYear()}/${String(grns.length + 1).padStart(4, '0')}`);
    setSupplierInvoiceNumber('');
    setInvoiceDate(new Date().toISOString().slice(0, 10));
    setReceivedDate(new Date().toISOString().slice(0, 10));
    setRemarks('');
    if (openEligiblePos[0]) {
      selectPo(openEligiblePos[0].id);
    } else {
      setSelectedPoId('');
      setItems([]);
    }
    setModalOpen(true);
  };

  const openEdit = (grn: GrnRecord) => {
    if (grn.status !== 'Draft') {
      onNotify('error', `Only Draft GRNs can be edited (current status: ${grn.status}).`);
      return;
    }
    setEditingGrn(grn);
    setSelectedPoId(grn.poId);
    setGrnNumber(grn.grnNumber);
    setSupplierInvoiceNumber(grn.supplierInvoiceNumber || '');
    setInvoiceDate(grn.invoiceDate || new Date().toISOString().slice(0, 10));
    setReceivedDate(grn.receivedDate || new Date().toISOString().slice(0, 10));
    setRemarks(grn.remarks || '');
    setItems(grn.items.map((it) => ({ ...it, serialNumbers: [...(it.serialNumbers || [])] })));
    setModalOpen(true);
  };

  const handleSaveDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actor) return;
    if (!editingGrn) {
      const po = pos.find((p) => p.id === selectedPoId);
      if (!po) return onNotify('error', 'Select an approved/ordered PO.');
      setSaving(true);
      try {
        await saveGrnDraft(actor, {
          branchId: po.branchId,
          warehouseId: po.warehouseId,
          grnNumber: grnNumber.trim().toUpperCase(),
          poId: po.id,
          poNumber: po.poNumber,
          supplierId: po.supplierId,
          supplierName: po.supplierName,
          supplierInvoiceNumber: supplierInvoiceNumber.trim().toUpperCase(),
          invoiceDate,
          receivedDate,
          items,
          remarks,
          status: 'Draft',
        });
        onNotify('success', `GRN ${grnNumber.trim().toUpperCase()} saved as Draft. Submit for approval when verified.`);
        setModalOpen(false);
        await load();
      } catch (err) {
        onNotify('error', extractFriendlyError(err));
      } finally {
        setSaving(false);
      }
      return;
    }

    setSaving(true);
    try {
      await saveGrnDraft(
        actor,
        {
          branchId: editingGrn.branchId,
          warehouseId: editingGrn.warehouseId,
          grnNumber: editingGrn.grnNumber,
          poId: editingGrn.poId,
          poNumber: editingGrn.poNumber,
          supplierId: editingGrn.supplierId,
          supplierName: editingGrn.supplierName,
          supplierInvoiceNumber: supplierInvoiceNumber.trim().toUpperCase(),
          invoiceDate,
          receivedDate,
          items,
          remarks,
          status: 'Draft',
        },
        editingGrn.id,
      );
      onNotify('success', `Draft GRN ${editingGrn.grnNumber} updated.`);
      setModalOpen(false);
      setEditingGrn(null);
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async (grn: GrnRecord) => {
    if (!actor || busyGrnId) return;
    setBusyGrnId(grn.id);
    try {
      await submitGrnForApproval(actor, grn);
      onNotify('success', `GRN ${grn.grnNumber} submitted for approval and stock posting.`);
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setBusyGrnId(null);
    }
  };

  const handleApprove = async (grn: GrnRecord) => {
    if (!actor || busyGrnId) return;
    const wh = warehouses.find((w) => w.id === grn.warehouseId);
    if (!wh) return onNotify('error', 'Warehouse not found or unauthorized.');
    const po = pos.find((p) => p.id === grn.poId);
    const pMap = new Map(products.map((p) => [p.id, p]));
    setBusyGrnId(grn.id);
    try {
      await approveAndPostGrn(actor, grn, wh, pMap, po);
      onNotify('success', `GRN ${grn.grnNumber} approved and POSTED! Stock updated in ${wh.name}.`);
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setBusyGrnId(null);
    }
  };

  const handleConfirmReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actor || !rejectTarget || busyGrnId) return;
    setBusyGrnId(rejectTarget.id);
    try {
      await rejectGrn(actor, rejectTarget, rejectReason);
      onNotify('success', `GRN ${rejectTarget.grnNumber} marked as Rejected.`);
      setRejectTarget(null);
      setRejectReason('');
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setBusyGrnId(null);
    }
  };

  const columns: TableColumn<GrnRecord>[] = [
    {
      key: 'grn',
      header: 'GRN Number',
      render: (r) => (
        <div>
          <div className="font-mono-tabular font-semibold text-slate-900">{r.grnNumber}</div>
          <div className="text-xs text-slate-500 font-mono-tabular">PO: {r.poNumber} · {r.receivedDate}</div>
        </div>
      ),
    },
    {
      key: 'sup',
      header: 'Supplier & Invoice',
      render: (r) => (
        <div>
          <div className="font-medium text-slate-900">{r.supplierName}</div>
          <div className="text-xs text-slate-500 font-mono-tabular">Bill: {r.supplierInvoiceNumber || '—'}</div>
        </div>
      ),
    },
    {
      key: 'qty',
      header: 'Accepted / Rejected',
      align: 'right',
      render: (r) => {
        const acc = r.items.reduce((s, i) => s + i.acceptedQuantity, 0);
        const rej = r.items.reduce((s, i) => s + i.rejectedQuantity + i.damageQuantity, 0);
        return (
          <span className="font-mono-tabular text-xs">
            <strong className="text-emerald-700">{acc}</strong> / <span className="text-red-600">{rej}</span>
          </span>
        );
      },
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <StatusBadge
          status={
            r.status === 'POSTED' || r.status === 'Approved'
              ? 'accepted'
              : r.status === 'Rejected'
                ? 'failed'
                : r.status === 'Submitted'
                  ? 'pending'
                  : 'inactive'
          }
          label={r.status}
        />
      ),
    },
    {
      key: 'act',
      header: 'Action',
      align: 'right',
      hideOnPrint: true,
      render: (r) => {
        const isBusy = busyGrnId === r.id;
        return (
          <div className="inline-flex flex-wrap items-center gap-1.5 justify-end">
            {canPrint && (
              <button
                type="button"
                onClick={() =>
                  openPrintPreview(
                    buildGrnDocument(r, {
                      warehouseName: lookupWarehouseName(warehouses, r.warehouseId),
                      companyLegalName: company?.legalName || company?.name,
                    }),
                  )
                }
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#5B1026] border border-[#D4AF75]/70 bg-white rounded-md hover:bg-[#FAF5F0]"
              >
                <Printer className="w-3.5 h-3.5" /> Print Preview
              </button>
            )}
            {canEdit && r.status === 'Draft' && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => openEdit(r)}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50"
              >
                <Edit3 className="w-3.5 h-3.5" /> Edit
              </button>
            )}
            {canEdit && r.status === 'Draft' && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleSubmit(r)}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-md disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" /> {isBusy ? 'Working...' : 'Submit'}
              </button>
            )}
            {canApproveOrPost && (r.status === 'Draft' || r.status === 'Submitted') && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleApprove(r)}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md disabled:opacity-50"
              >
                <CheckCircle2 className="w-3.5 h-3.5" /> {isBusy ? 'Posting...' : 'Approve & Post Stock'}
              </button>
            )}
            {canRejectAction && r.status === 'Submitted' && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => {
                  setRejectTarget(r);
                  setRejectReason('');
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-red-700 border border-red-200 bg-red-50 hover:bg-red-100 rounded-md disabled:opacity-50"
              >
                <XCircle className="w-3.5 h-3.5" /> Reject
              </button>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <div id="print-grn-register" className="space-y-5">
      <PrintHeader title="GRN Register" subtitle="Goods Receipt Inspection Log" />
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#7A0C1B]/10 text-[#7A0C1B] flex items-center justify-center shrink-0">
            <ClipboardCheck className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">GRN & Goods Receipt Inspection</h1>
            <p className="text-xs text-slate-500">
              {grns.length} GRNs · Approving atomically updates warehouse stock balances & permanent stock ledger
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canPrint && (
            <PrintButton
              targetId="print-grn-register"
              documentTitle="GRN-Register"
              label="Print List"
              orientation="landscape"
              onNotify={onNotify}
            />
          )}
          {canAdd && (
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-lg"
            >
              <Plus className="w-4 h-4" /> Create GRN
            </button>
          )}
        </div>
      </div>

      <DataTable
        data={grns}
        columns={columns}
        keyExtractor={(r) => r.id}
        loading={loading}
        searchPlaceholder="Search GRN number, PO, supplier..."
        searchFilter={(r, q) =>
          r.grnNumber.toLowerCase().includes(q) ||
          r.poNumber.toLowerCase().includes(q) ||
          r.supplierName.toLowerCase().includes(q)
        }
      />

      <Modal
        open={modalOpen}
        onClose={() => {
          setModalOpen(false);
          setEditingGrn(null);
        }}
        title={editingGrn ? `Edit Draft GRN · ${editingGrn.grnNumber}` : 'New Goods Receipt Note (GRN)'}
        maxWidthClass="max-w-4xl"
      >
        <form onSubmit={handleSaveDraft} className="space-y-4">
          {editingGrn && (
            <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
              PO reference, GRN number, branch, and warehouse are locked to preserve audit and stock ledger integrity.
            </p>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Approved PO *</label>
              <select
                required
                disabled={Boolean(editingGrn)}
                value={selectedPoId}
                onChange={(e) => selectPo(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg disabled:bg-slate-100 disabled:text-slate-600"
              >
                <option value="">Select PO</option>
                {editingGrn && !openEligiblePos.some((p) => p.id === editingGrn.poId) && (
                  <option value={editingGrn.poId}>
                    {editingGrn.poNumber} · {editingGrn.supplierName}
                  </option>
                )}
                {openEligiblePos.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.poNumber} · {p.supplierName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">GRN Number *</label>
              <input
                type="text"
                required
                disabled={Boolean(editingGrn)}
                value={grnNumber}
                onChange={(e) => setGrnNumber(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular disabled:bg-slate-100 disabled:text-slate-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Supplier Invoice No. *</label>
              <input
                type="text"
                required
                value={supplierInvoiceNumber}
                onChange={(e) => setSupplierInvoiceNumber(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular uppercase"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Invoice Date</label>
              <input
                type="date"
                value={invoiceDate}
                onChange={(e) => setInvoiceDate(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Received Date</label>
              <input
                type="date"
                value={receivedDate}
                onChange={(e) => setReceivedDate(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Inspection Remarks</label>
              <input
                type="text"
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          {items.length > 0 && (
            <div className="border border-slate-200 rounded-xl overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr>
                    <th className="p-2.5 text-left">Item</th>
                    <th className="p-2.5 text-right">Pending</th>
                    <th className="p-2.5 text-right">Received</th>
                    <th className="p-2.5 text-right">Accepted</th>
                    <th className="p-2.5 text-right">Rejected</th>
                    <th className="p-2.5 text-right">Damaged</th>
                    <th className="p-2.5 text-left">Batch No.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {items.map((it, idx) => (
                    <tr key={it.productId}>
                      <td className="p-2.5 font-medium">
                        <div>{it.productName}</div>
                        {buildVariantLabel(it) && (
                          <div className="text-[10px] text-[#5B1026] font-normal mt-0.5">
                            {buildVariantLabel(it)}
                          </div>
                        )}
                      </td>
                      <td className="p-2.5 text-right font-mono-tabular">{it.orderedQuantity}</td>
                      <td className="p-2.5 text-right">
                        <input
                          type="number"
                          min={0}
                          value={it.receivedQuantity}
                          onChange={(e) => {
                            const val = Math.max(0, Number(e.target.value) || 0);
                            setItems((prev) =>
                              prev.map((x, i) =>
                                i === idx
                                  ? {
                                      ...x,
                                      receivedQuantity: val,
                                      acceptedQuantity: Math.max(0, val - x.rejectedQuantity - x.damageQuantity),
                                      shortageQuantity: Math.max(0, x.orderedQuantity - val),
                                    }
                                  : x,
                              ),
                            );
                          }}
                          className="w-16 px-2 py-1 border border-slate-300 rounded text-right font-mono-tabular"
                        />
                      </td>
                      <td className="p-2.5 text-right">
                        <input
                          type="number"
                          min={0}
                          value={it.acceptedQuantity}
                          onChange={(e) => {
                            const val = Math.max(0, Number(e.target.value) || 0);
                            setItems((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, acceptedQuantity: val } : x)),
                            );
                          }}
                          className="w-16 px-2 py-1 border border-slate-300 rounded text-right font-mono-tabular"
                        />
                      </td>
                      <td className="p-2.5 text-right">
                        <input
                          type="number"
                          min={0}
                          value={it.rejectedQuantity}
                          onChange={(e) => {
                            const val = Math.max(0, Number(e.target.value) || 0);
                            setItems((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, rejectedQuantity: val } : x)),
                            );
                          }}
                          className="w-16 px-2 py-1 border border-slate-300 rounded text-right font-mono-tabular"
                        />
                      </td>
                      <td className="p-2.5 text-right">
                        <input
                          type="number"
                          min={0}
                          value={it.damageQuantity}
                          onChange={(e) => {
                            const val = Math.max(0, Number(e.target.value) || 0);
                            setItems((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, damageQuantity: val } : x)),
                            );
                          }}
                          className="w-16 px-2 py-1 border border-slate-300 rounded text-right font-mono-tabular"
                        />
                      </td>
                      <td className="p-2.5">
                        <input
                          type="text"
                          value={it.batchNumber}
                          onChange={(e) =>
                            setItems((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, batchNumber: e.target.value } : x)),
                            )
                          }
                          className="w-28 px-2 py-1 border border-slate-300 rounded font-mono-tabular"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={() => {
                setModalOpen(false);
                setEditingGrn(null);
              }}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || items.length === 0}
              className="px-4 py-2 text-sm font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-lg disabled:opacity-60"
            >
              {saving ? 'Saving...' : editingGrn ? 'Save Draft Changes' : 'Save GRN Draft'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(rejectTarget)}
        onClose={() => {
          setRejectTarget(null);
          setRejectReason('');
        }}
        title={`Reject GRN · ${rejectTarget?.grnNumber ?? ''}`}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleConfirmReject} className="space-y-4">
          <p className="text-xs text-slate-600">
            Rejecting this GRN prevents stock posting and records your reason in the audit trail.
          </p>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Rejection Reason *</label>
            <textarea
              required
              rows={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Explain quantity mismatch, damage, or documentation issue..."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={() => {
                setRejectTarget(null);
                setRejectReason('');
              }}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={Boolean(rejectTarget && busyGrnId === rejectTarget.id)}
              className="px-4 py-2 text-sm font-semibold text-white bg-red-700 hover:bg-red-800 rounded-lg disabled:opacity-60"
            >
              {rejectTarget && busyGrnId === rejectTarget.id ? 'Rejecting...' : 'Confirm Reject'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
