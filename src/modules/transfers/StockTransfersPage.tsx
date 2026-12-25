import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeftRight, Plus, Printer } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { usePrintPreview } from '../../context/PrintPreviewContext.tsx';
import { buildStockTransferDocument } from '../../utils/printAdapters.ts';
import { extractFriendlyError } from '../../lib/firebase.ts';
import { hasPermission } from '../../lib/permissions.ts';
import { listProducts, listWarehouses } from '../../services/erpService.ts';
import {
  advanceStockTransfer,
  createStockTransfer,
  listStockTransfers,
} from '../../services/procurementInventoryService.ts';
import type { Product, StockTransfer, StockTransferStatus, Warehouse } from '../../types/erp.ts';
import { DataTable, type TableColumn } from '../../components/common/DataTable.tsx';
import { Modal } from '../../components/common/Modal.tsx';
import { PrintButton } from '../../components/common/PrintButton.tsx';
import { PrintHeader } from '../../components/common/PrintHeader.tsx';
import { StatusBadge } from '../../components/common/StatusBadge.tsx';

interface StockTransfersPageProps {
  onNotify: (type: 'success' | 'error', text: string) => void;
}

const NEXT_STEP: Record<StockTransferStatus, StockTransferStatus | null> = {
  Requested: 'Approved',
  Approved: 'Dispatched',
  Dispatched: 'In Transit',
  'In Transit': 'Received',
  Received: 'Completed',
  Completed: null,
};

export const StockTransfersPage: React.FC<StockTransfersPageProps> = ({ onNotify }) => {
  const { actor, profile, company } = useAuth();
  const { openPrintPreview } = usePrintPreview();
  const [rows, setRows] = useState<StockTransfer[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    transferNumber: '',
    transferDate: new Date().toISOString().slice(0, 10),
    sourceWarehouseId: '',
    destinationWarehouseId: '',
    productId: '',
    quantity: '1',
    remarks: '',
  });

  const canAdd = hasPermission(profile, 'transfers', 'add');
  const canApprove = hasPermission(profile, 'transfers', 'approve');
  const canPrint = hasPermission(profile, 'transfers', 'print');

  const load = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    try {
      const [tr, wh, pr] = await Promise.all([
        listStockTransfers(actor),
        listWarehouses(actor),
        listProducts(actor),
      ]);
      setRows(tr);
      setWarehouses(wh);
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

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actor) return;
    const src = warehouses.find((w) => w.id === form.sourceWarehouseId);
    const dst = warehouses.find((w) => w.id === form.destinationWarehouseId);
    const pr = products.find((p) => p.id === form.productId);
    if (!src || !dst || !pr) return onNotify('error', 'Select warehouses and product.');
    setSaving(true);
    try {
      await createStockTransfer(actor, {
        transferNumber: form.transferNumber.trim().toUpperCase(),
        transferDate: form.transferDate,
        sourceWarehouseId: src.id,
        sourceWarehouseName: src.name,
        destinationWarehouseId: dst.id,
        destinationWarehouseName: dst.name,
        productId: pr.id,
        productCode: pr.productCode,
        productName: pr.name,
        quantity: Math.max(1, Number(form.quantity) || 1),
        remarks: form.remarks,
      });
      onNotify('success', `Transfer ${form.transferNumber} requested.`);
      setModalOpen(false);
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleAdvance = async (tr: StockTransfer, next: StockTransferStatus) => {
    if (!actor) return;
    try {
      await advanceStockTransfer(actor, tr, next, Boolean(company?.allowNegativeStock));
      onNotify('success', `Transfer ${tr.transferNumber} moved to ${next}.`);
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    }
  };

  const columns: TableColumn<StockTransfer>[] = [
    {
      key: 'num',
      header: 'Transfer No.',
      render: (r) => (
        <div>
          <div className="font-mono-tabular font-semibold">{r.transferNumber}</div>
          <div className="text-xs text-slate-500 font-mono-tabular">{r.transferDate}</div>
        </div>
      ),
    },
    {
      key: 'route',
      header: 'From → To Warehouse',
      render: (r) => (
        <span className="text-xs font-medium text-slate-800">
          {r.sourceWarehouseName} → {r.destinationWarehouseName}
        </span>
      ),
    },
    {
      key: 'prod',
      header: 'Product & Qty',
      render: (r) => (
        <div>
          <div className="font-medium text-slate-900">{r.productName}</div>
          <div className="text-xs text-slate-500 font-mono-tabular">Qty: {r.quantity}</div>
        </div>
      ),
    },
    {
      key: 'st',
      header: 'Status',
      render: (r) => (
        <StatusBadge
          status={r.status === 'Completed' || r.status === 'Received' ? 'accepted' : 'pending'}
          label={r.status}
        />
      ),
    },
    {
      key: 'act',
      header: 'Workflow',
      align: 'right',
      hideOnPrint: true,
      render: (r) => {
        const next = NEXT_STEP[r.status];
        return (
          <div className="inline-flex items-center gap-1.5 justify-end">
            {canPrint && (
              <button
                type="button"
                onClick={() =>
                  openPrintPreview(
                    buildStockTransferDocument(r, {
                      companyLegalName: company?.legalName || company?.name,
                    }),
                  )
                }
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#5B1026] border border-[#D4AF75]/70 bg-white rounded-md hover:bg-[#FAF5F0]"
              >
                <Printer className="w-3.5 h-3.5" /> Challan
              </button>
            )}
            {next && canApprove && (
              <button
                type="button"
                onClick={() => void handleAdvance(r, next)}
                className="px-2.5 py-1 text-xs font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-md"
              >
                Mark {next}
              </button>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <div id="print-stock-transfers-register" className="space-y-5">
      <PrintHeader title="Stock Transfers Register" subtitle="Inter-Warehouse Movement Log" />
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#7A0C1B]/10 text-[#7A0C1B] flex items-center justify-center shrink-0">
            <ArrowLeftRight className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Inter-Warehouse Stock Transfers</h1>
            <p className="text-xs text-slate-500">
              {rows.length} transfers · Workflow: Requested → Approved → Dispatched → In Transit → Received → Completed
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canPrint && (
            <PrintButton
              targetId="print-stock-transfers-register"
              documentTitle="Stock-Transfers-Register"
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
                  transferNumber: `NM/TRF/${String(rows.length + 1).padStart(4, '0')}`,
                  transferDate: new Date().toISOString().slice(0, 10),
                  sourceWarehouseId: warehouses[0]?.id ?? '',
                  destinationWarehouseId: warehouses[1]?.id ?? warehouses[0]?.id ?? '',
                  productId: products[0]?.id ?? '',
                  quantity: '1',
                  remarks: '',
                });
                setModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-lg"
            >
              <Plus className="w-4 h-4" /> New Stock Transfer
            </button>
          )}
        </div>
      </div>

      <DataTable
        data={rows}
        columns={columns}
        keyExtractor={(r) => r.id}
        loading={loading}
        searchPlaceholder="Search transfer number, product, warehouse..."
        searchFilter={(r, q) =>
          r.transferNumber.toLowerCase().includes(q) ||
          r.productName.toLowerCase().includes(q) ||
          r.sourceWarehouseName.toLowerCase().includes(q) ||
          r.destinationWarehouseName.toLowerCase().includes(q)
        }
      />

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Request Inter-Warehouse Stock Transfer">
        <form onSubmit={handleCreate} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Transfer Number *</label>
              <input
                type="text"
                required
                value={form.transferNumber}
                onChange={(e) => setForm({ ...form, transferNumber: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Date *</label>
              <input
                type="date"
                required
                value={form.transferDate}
                onChange={(e) => setForm({ ...form, transferDate: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Source Warehouse *</label>
              <select
                required
                value={form.sourceWarehouseId}
                onChange={(e) => setForm({ ...form, sourceWarehouseId: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="">Select Source</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>{w.code} · {w.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Destination Warehouse *</label>
              <select
                required
                value={form.destinationWarehouseId}
                onChange={(e) => setForm({ ...form, destinationWarehouseId: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="">Select Destination</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>{w.code} · {w.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Product *</label>
              <select
                required
                value={form.productId}
                onChange={(e) => setForm({ ...form, productId: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="">Select Product</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>{p.productCode} · {p.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Quantity *</label>
              <input
                type="number"
                min={1}
                required
                value={form.quantity}
                onChange={(e) => setForm({ ...form, quantity: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Remarks</label>
              <input
                type="text"
                value={form.remarks}
                onChange={(e) => setForm({ ...form, remarks: e.target.value })}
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
              {saving ? 'Saving...' : 'Submit Transfer Request'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
