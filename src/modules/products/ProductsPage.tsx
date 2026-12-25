import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { PrintButton } from '../../components/common/PrintButton.tsx';
import { PrintHeader } from '../../components/common/PrintHeader.tsx';
import { Plus, Edit2, Eye, Download, Printer, Power } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { extractFriendlyError } from '../../lib/firebase.ts';
import { hasPermission } from '../../lib/permissions.ts';
import { exportToCsv } from '../../lib/exportUtils.ts';
import { formatInr } from '../../lib/validators.ts';
import {
  listProducts,
  listWarehouses,
  recordAuditEvent,
  saveProduct,
  toggleProductStatus,
} from '../../services/erpService.ts';
import {
  PRODUCT_TYPES,
  type Product,
  type ProductType,
  type RecordStatus,
  type Warehouse,
} from '../../types/erp.ts';
import { DataTable, type TableColumn } from '../../components/common/DataTable.tsx';
import { ConfirmDialog, Modal } from '../../components/common/Modal.tsx';
import { StatusBadge } from '../../components/common/StatusBadge.tsx';

interface ProductsPageProps {
  onNotify: (type: 'success' | 'error', text: string) => void;
  openCreateOnMount?: boolean;
  onConsumeCreateFlag?: () => void;
}

const emptyForm = {
  productCode: '',
  sku: '',
  name: '',
  category: 'Electric Vehicles',
  brand: 'NOVAN',
  model: '',
  colour: '',
  unit: 'NOS',
  hsnCode: '8703',
  gstRate: 5,
  purchasePrice: 0,
  salesPrice: 0,
  minimumStock: 0,
  productType: 'Finished Vehicle' as ProductType,
  serialNumberRequired: true,
  barcode: '',
  defaultWarehouseId: '',
  description: '',
  status: 'active' as RecordStatus,
};

export const ProductsPage: React.FC<ProductsPageProps> = ({
  onNotify,
  openCreateOnMount,
  onConsumeCreateFlag,
}) => {
  const { actor, profile } = useAuth();
  const canAdd = hasPermission(profile, 'products', 'add');
  const canEdit = hasPermission(profile, 'products', 'edit');
  const canExport = hasPermission(profile, 'products', 'export');
  const canPrint = hasPermission(profile, 'products', 'print');

  const [products, setProducts] = useState<Product[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [loading, setLoading] = useState(true);
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | RecordStatus>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [viewingProduct, setViewingProduct] = useState<Product | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<Product | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    try {
      const [pRows, wRows] = await Promise.all([
        listProducts(actor),
        listWarehouses(actor),
      ]);
      setProducts(pRows);
      setWarehouses(wRows);
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setLoading(false);
    }
  }, [actor, onNotify]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (openCreateOnMount && canAdd) {
      setEditingProduct(null);
      setForm(emptyForm);
      setFormError(null);
      setModalOpen(true);
      onConsumeCreateFlag?.();
    }
  }, [openCreateOnMount, canAdd, onConsumeCreateFlag]);

  const warehouseMap = useMemo(() => {
    const m = new Map<string, Warehouse>();
    for (const w of warehouses) m.set(w.id, w);
    return m;
  }, [warehouses]);

  const filtered = useMemo(() => {
    return products.filter((p) => {
      if (typeFilter !== 'all' && p.productType !== typeFilter) return false;
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      return true;
    });
  }, [products, typeFilter, statusFilter]);

  const openAdd = () => {
    setEditingProduct(null);
    setForm(emptyForm);
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (p: Product) => {
    setEditingProduct(p);
    setForm({
      productCode: p.productCode,
      sku: p.sku,
      name: p.name,
      category: p.category,
      brand: p.brand,
      model: p.model,
      colour: p.colour,
      unit: p.unit,
      hsnCode: p.hsnCode,
      gstRate: p.gstRate,
      purchasePrice: p.purchasePrice,
      salesPrice: p.salesPrice,
      minimumStock: p.minimumStock,
      productType: p.productType,
      serialNumberRequired: p.serialNumberRequired,
      barcode: p.barcode,
      defaultWarehouseId: p.defaultWarehouseId || '',
      description: p.description,
      status: p.status,
    });
    setFormError(null);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actor) return;
    setFormError(null);

    if (!form.productCode.trim() || !form.sku.trim() || !form.name.trim()) {
      return setFormError('Product Code, SKU, and Product Name are required.');
    }
    if (!form.hsnCode.trim()) {
      return setFormError('HSN Code is required for GST compliance.');
    }
    if (form.purchasePrice < 0 || form.salesPrice < 0 || form.minimumStock < 0) {
      return setFormError('Prices and minimum stock cannot be negative.');
    }

    const dupCode = products.find(
      (p) =>
        (p.productCode.toUpperCase() === form.productCode.trim().toUpperCase() ||
          p.sku.toUpperCase() === form.sku.trim().toUpperCase()) &&
        p.id !== editingProduct?.id,
    );
    if (dupCode) {
      return setFormError('A product with this Product Code or SKU already exists.');
    }

    setSaving(true);
    try {
      await saveProduct(actor, form, editingProduct?.id);
      setModalOpen(false);
      onNotify(
        'success',
        editingProduct
          ? `Product ${form.name} updated.`
          : `Product ${form.name} added to Product Master.`,
      );
      await loadData();
    } catch (err) {
      setFormError(extractFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async () => {
    if (!actor || !confirmTarget) return;
    setSaving(true);
    try {
      await toggleProductStatus(actor, confirmTarget);
      onNotify(
        'success',
        `Product ${confirmTarget.name} marked ${
          confirmTarget.status === 'active' ? 'inactive' : 'active'
        }.`,
      );
      setConfirmTarget(null);
      await loadData();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleExport = async () => {
    exportToCsv(
      'novan-motors-products.csv',
      [
        { key: 'productCode', label: 'Product Code' },
        { key: 'sku', label: 'SKU' },
        { key: 'name', label: 'Product Name' },
        { key: 'productType', label: 'Type' },
        { key: 'category', label: 'Category' },
        { key: 'model', label: 'Model' },
        { key: 'colour', label: 'Colour' },
        { key: 'hsnCode', label: 'HSN' },
        { key: 'gstRate', label: 'GST %' },
        { key: 'purchasePrice', label: 'Purchase Price (INR)' },
        { key: 'salesPrice', label: 'Sales Price (INR)' },
        { key: 'minimumStock', label: 'Min Stock' },
        { key: 'unit', label: 'Unit' },
        { key: 'status', label: 'Status' },
      ],
      filtered as unknown as Record<string, unknown>[],
    );
    if (actor) {
      await recordAuditEvent(actor, {
        module: 'products',
        action: 'EXPORT',
        entityType: 'Product',
        summary: `Exported ${filtered.length} products to CSV`,
      });
    }
  };

  const columns: TableColumn<Product>[] = [
    {
      key: 'code',
      header: 'Code / SKU',
      render: (p) => (
        <div>
          <div className="font-mono-tabular font-semibold text-slate-900">
            {p.productCode}
          </div>
          <div className="text-xs text-slate-500 font-mono-tabular">{p.sku}</div>
        </div>
      ),
    },
    {
      key: 'name',
      header: 'Product & Spec',
      render: (p) => (
        <div>
          <div className="font-medium text-slate-900">{p.name}</div>
          <div className="text-xs text-slate-500">
            {p.productType}
            {p.model ? ` · ${p.model}` : ''}
            {p.colour ? ` · ${p.colour}` : ''}
          </div>
        </div>
      ),
    },
    {
      key: 'tax',
      header: 'HSN / GST',
      render: (p) => (
        <div className="font-mono-tabular text-xs">
          <div className="text-slate-800">{p.hsnCode}</div>
          <div className="text-slate-500">{p.gstRate}% GST</div>
        </div>
      ),
    },
    {
      key: 'purchase',
      header: 'Purchase (₹)',
      align: 'right',
      render: (p) => (
        <span className="font-mono-tabular text-slate-700">
          {formatInr(p.purchasePrice)}
        </span>
      ),
    },
    {
      key: 'sales',
      header: 'Sales (₹)',
      align: 'right',
      render: (p) => (
        <span className="font-mono-tabular font-semibold text-slate-900">
          {formatInr(p.salesPrice)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (p) => <StatusBadge status={p.status} />,
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (p) => (
        <div className="inline-flex items-center justify-end gap-1.5 no-print">
          <button
            type="button"
            onClick={() => setViewingProduct(p)}
            title="View Details"
            className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md"
          >
            <Eye className="w-4 h-4" />
          </button>
          {canEdit && (
            <>
              <button
                type="button"
                onClick={() => openEdit(p)}
                title="Edit Product"
                className="p-1.5 text-slate-600 hover:text-[#7A0C1B] hover:bg-slate-100 rounded-md"
              >
                <Edit2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setConfirmTarget(p)}
                title={p.status === 'active' ? 'Deactivate' : 'Activate'}
                className="p-1.5 text-slate-600 hover:text-amber-700 hover:bg-slate-100 rounded-md"
              >
                <Power className="w-4 h-4" />
              </button>
            </>
          )}
        </div>
      ),
    },
  ];

  return (
    <div id="print-products-register" className="space-y-5">
      <PrintHeader title="Product Master Register" subtitle="E-Rickshaws, EV Models & Spare Parts Catalogue" />
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Product Master</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Finished E-Rickshaws, batteries, motors, controllers, chassis, and spare parts catalog.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canExport && (
            <button
              type="button"
              onClick={() => void handleExport()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          )}
          {canPrint && (
            <PrintButton
              targetId="print-products-register"
              documentTitle="NOVAN-Product-Catalog"
              label="Print"
              orientation="landscape"
              onNotify={onNotify}
            />
          )}
          {canAdd && (
            <button
              type="button"
              onClick={openAdd}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-lg"
            >
              <Plus className="w-4 h-4" />
              Add Product
            </button>
          )}
        </div>
      </div>

      <DataTable
        data={filtered}
        columns={columns}
        keyExtractor={(p) => p.id}
        loading={loading}
        searchPlaceholder="Search by code, SKU, name, model, HSN..."
        searchFilter={(p, q) =>
          [p.productCode, p.sku, p.name, p.model, p.colour, p.hsnCode, p.category]
            .join(' ')
            .toLowerCase()
            .includes(q)
        }
        toolbarExtra={
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
            >
              <option value="all">All Product Types</option>
              {PRODUCT_TYPES.map((pt) => (
                <option key={pt} value={pt}>
                  {pt}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1 bg-slate-200/70 p-1 rounded-lg">
              {(['all', 'active', 'inactive'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setStatusFilter(s)}
                  className={`px-3 py-1 text-xs font-medium rounded-md capitalize transition-colors ${
                    statusFilter === s
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        }
        emptyTitle="No products in catalog"
        emptyDescription="Add finished E-Rickshaw models, batteries, motors, controllers, or spare parts."
        emptyAction={
          canAdd ? (
            <button
              type="button"
              onClick={openAdd}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-lg"
            >
              <Plus className="w-4 h-4" />
              Add First Product
            </button>
          ) : undefined
        }
      />

      {/* Add / Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingProduct ? 'Edit Product' : 'New Product'}
        subtitle="Configure EV or spare part specifications, HSN, GST rate, and warehouse scope."
        maxWidthClass="max-w-3xl"
        footer={
          <>
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="product-form"
              disabled={saving}
              className="px-4 py-2 text-sm font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-lg disabled:opacity-60"
            >
              {saving ? 'Saving...' : editingProduct ? 'Update Product' : 'Save Product'}
            </button>
          </>
        }
      >
        <form id="product-form" onSubmit={(e) => void handleSave(e)} className="space-y-4">
          {formError && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Product Code *
              </label>
              <input
                type="text"
                required
                placeholder="e.g. EV-NM-101"
                value={form.productCode}
                onChange={(e) =>
                  setForm({ ...form, productCode: e.target.value.toUpperCase() })
                }
                className="w-full px-3 py-2 text-sm font-mono-tabular uppercase border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                SKU *
              </label>
              <input
                type="text"
                required
                placeholder="e.g. NM-PASS-RED-48V"
                value={form.sku}
                onChange={(e) => setForm({ ...form, sku: e.target.value.toUpperCase() })}
                className="w-full px-3 py-2 text-sm font-mono-tabular uppercase border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Product Type *
              </label>
              <select
                value={form.productType}
                onChange={(e) =>
                  setForm({ ...form, productType: e.target.value as ProductType })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {PRODUCT_TYPES.map((pt) => (
                  <option key={pt} value={pt}>
                    {pt}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Product Name *
              </label>
              <input
                type="text"
                required
                placeholder="e.g. NOVAN Passenger E-Rickshaw Deluxe"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Category *
              </label>
              <input
                type="text"
                required
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Brand
              </label>
              <input
                type="text"
                value={form.brand}
                onChange={(e) => setForm({ ...form, brand: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Model
              </label>
              <input
                type="text"
                value={form.model}
                onChange={(e) => setForm({ ...form, model: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Colour
              </label>
              <input
                type="text"
                value={form.colour}
                onChange={(e) => setForm({ ...form, colour: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Unit *
              </label>
              <select
                value={form.unit}
                onChange={(e) => setForm({ ...form, unit: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="NOS">NOS</option>
                <option value="PCS">PCS</option>
                <option value="SET">SET</option>
                <option value="KG">KG</option>
                <option value="MTR">MTR</option>
                <option value="LTR">LTR</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                HSN Code *
              </label>
              <input
                type="text"
                required
                value={form.hsnCode}
                onChange={(e) => setForm({ ...form, hsnCode: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                GST Rate (%) *
              </label>
              <select
                value={form.gstRate}
                onChange={(e) => setForm({ ...form, gstRate: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-lg bg-white"
              >
                <option value={0}>0%</option>
                <option value={5}>5%</option>
                <option value={12}>12%</option>
                <option value={18}>18%</option>
                <option value={28}>28%</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Purchase Price (INR ₹) *
              </label>
              <input
                type="number"
                min={0}
                step="0.01"
                required
                value={form.purchasePrice}
                onChange={(e) =>
                  setForm({ ...form, purchasePrice: Number(e.target.value) })
                }
                className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Sales Price (INR ₹) *
              </label>
              <input
                type="number"
                min={0}
                step="0.01"
                required
                value={form.salesPrice}
                onChange={(e) =>
                  setForm({ ...form, salesPrice: Number(e.target.value) })
                }
                className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Minimum Stock Alert *
              </label>
              <input
                type="number"
                min={0}
                required
                value={form.minimumStock}
                onChange={(e) =>
                  setForm({ ...form, minimumStock: Number(e.target.value) })
                }
                className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Barcode / QR Code
              </label>
              <input
                type="text"
                value={form.barcode}
                onChange={(e) => setForm({ ...form, barcode: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Warehouse Scope (Optional)
              </label>
              <select
                value={form.defaultWarehouseId}
                onChange={(e) =>
                  setForm({ ...form, defaultWarehouseId: e.target.value })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Company-Wide Catalog</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} · {w.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Status
              </label>
              <select
                value={form.status}
                onChange={(e) =>
                  setForm({ ...form, status: e.target.value as RecordStatus })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>

            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Technical Description
              </label>
              <input
                type="text"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <label className="sm:col-span-3 flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={form.serialNumberRequired}
                onChange={(e) =>
                  setForm({ ...form, serialNumberRequired: e.target.checked })
                }
                className="rounded border-slate-300 text-[#7A0C1B] focus:ring-[#7A0C1B]"
              />
              <span className="text-sm text-slate-700 font-medium">
                Serial / Chassis / Battery Number Tracking Required
              </span>
            </label>
          </div>
        </form>
      </Modal>

      {/* View Details Modal */}
      <Modal
        open={Boolean(viewingProduct)}
        onClose={() => setViewingProduct(null)}
        title={viewingProduct?.name || 'Product Details'}
        subtitle={viewingProduct ? `${viewingProduct.productCode} · ${viewingProduct.sku}` : ''}
      >
        {viewingProduct && (
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div>
              <dt className="text-xs text-slate-500">Product Type</dt>
              <dd className="text-slate-900 font-medium">{viewingProduct.productType}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Model & Colour</dt>
              <dd className="text-slate-900">
                {[viewingProduct.model, viewingProduct.colour].filter(Boolean).join(' · ') || '—'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">HSN Code & GST</dt>
              <dd className="font-mono-tabular text-slate-900">
                {viewingProduct.hsnCode} ({viewingProduct.gstRate}% GST)
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Pricing (INR)</dt>
              <dd className="font-mono-tabular text-slate-900">
                Buy: {formatInr(viewingProduct.purchasePrice)} · Sell:{' '}
                {formatInr(viewingProduct.salesPrice)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Warehouse Scope</dt>
              <dd className="text-slate-900">
                {viewingProduct.defaultWarehouseId
                  ? warehouseMap.get(viewingProduct.defaultWarehouseId)?.name ??
                    viewingProduct.defaultWarehouseId
                  : 'Company-Wide Catalog'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Serial Tracking</dt>
              <dd className="text-slate-900">
                {viewingProduct.serialNumberRequired ? 'Mandatory' : 'Not Required'}
              </dd>
            </div>
          </dl>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmTarget)}
        onClose={() => setConfirmTarget(null)}
        onConfirm={() => void handleToggleStatus()}
        loading={saving}
        variant={confirmTarget?.status === 'active' ? 'danger' : 'primary'}
        title={
          confirmTarget?.status === 'active'
            ? 'Deactivate Product'
            : 'Activate Product'
        }
        confirmLabel={
          confirmTarget?.status === 'active' ? 'Deactivate' : 'Activate'
        }
        message={`Are you sure you want to mark "${confirmTarget?.name}" as ${
          confirmTarget?.status === 'active' ? 'inactive' : 'active'
        }?`}
      />
    </div>
  );
};
