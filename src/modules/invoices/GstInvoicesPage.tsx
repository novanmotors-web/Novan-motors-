import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, IndianRupee, Palette, Plus, Printer, ReceiptText, ShieldAlert, Trash2, Truck } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { usePrintPreview } from '../../context/PrintPreviewContext.tsx';
import {
  buildSalesInvoiceDocument,
  lookupBranchName,
  lookupWarehouseName,
} from '../../utils/printAdapters.ts';
import { extractFriendlyError } from '../../lib/firebase.ts';
import { hasPermission } from '../../lib/permissions.ts';
import { exportToCsv } from '../../lib/exportUtils.ts';
import {
  calculateInvoiceItemGst,
  isInterStateSupply,
  numberToIndianWords,
  round2,
  summarizeInvoiceTotals,
} from '../../lib/gstEngine.ts';
import {
  computeDispatchReadiness,
  normalizeSerial,
  validateDispatchForInvoicing,
} from '../../lib/dispatchSerialRules.ts';
import { formatInr } from '../../lib/validators.ts';
import { listBranches, listProducts, listWarehouses } from '../../services/erpService.ts';
import { InvoiceCustomizerPanel } from '../settings/InvoiceCustomizerPanel.tsx';
import { listVehicleSerials } from '../../services/manufacturingService.ts';
import { listCustomers, listDealers } from '../../services/partyService.ts';
import { listDispatches } from '../../services/dispatchServiceWarrantyService.ts';
import { listComponentSerials } from '../../services/dispatchSerialService.ts';
import {
  listSalesInvoices,
  postSalesInvoice,
  recordInvoicePayment,
} from '../../services/salesFinanceService.ts';
import {
  listBatteries,
  listChargers,
  listColours,
  listVehicleModels,
} from '../../services/vehicleConfigService.ts';
import { VariantPicker } from '../../components/common/VariantPicker.tsx';
import { buildVariantLabel } from '../../lib/modelAndLedger.ts';
import type {
  BatteryMaster,
  Branch,
  ChargerMaster,
  ColourOption,
  ComponentSerial,
  Customer,
  Dealer,
  DispatchRecord,
  InvoiceItem,
  InvoiceVehicleSerialDetail,
  Product,
  SalesInvoice,
  VehicleModel,
  VehicleSerial,
  Warehouse,
} from '../../types/erp.ts';
import { DataTable, type TableColumn } from '../../components/common/DataTable.tsx';
import { Modal } from '../../components/common/Modal.tsx';
import { StatusBadge } from '../../components/common/StatusBadge.tsx';

interface GstInvoicesPageProps {
  onNotify: (type: 'success' | 'error', text: string) => void;
}

export const GstInvoicesPage: React.FC<GstInvoicesPageProps> = ({ onNotify }) => {
  const { actor, profile, company } = useAuth();
  const { openPrintPreview } = usePrintPreview();
  const [invoices, setInvoices] = useState<SalesInvoice[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [dealers, setDealers] = useState<Dealer[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [vlModels, setVlModels] = useState<VehicleModel[]>([]);
  const [colours, setColours] = useState<ColourOption[]>([]);
  const [batteries, setBatteries] = useState<BatteryMaster[]>([]);
  const [chargers, setChargers] = useState<ChargerMaster[]>([]);
  const [serials, setSerials] = useState<VehicleSerial[]>([]);
  const [dispatches, setDispatches] = useState<DispatchRecord[]>([]);
  const [componentSerials, setComponentSerials] = useState<ComponentSerial[]>([]);
  const [loading, setLoading] = useState(true);

  const [createOpen, setCreateOpen] = useState(false);
  const [payModalInv, setPayModalInv] = useState<SalesInvoice | null>(null);
  const [payAmount, setPayAmount] = useState('0');
  const [payMode, setPayMode] = useState<'Cash' | 'Bank'>('Bank');
  const [saving, setSaving] = useState(false);
  const [formatOpen, setFormatOpen] = useState(false);

  const openFormatModal = () => {
    setFormatOpen(true);
  };

  const [form, setForm] = useState({
    invoiceNumber: '',
    invoiceDate: new Date().toISOString().slice(0, 10),
    invoiceType: 'Tax Invoice' as SalesInvoice['invoiceType'],
    branchId: '',
    warehouseId: '',
    dispatchId: '',
    partyType: 'Dealer' as 'Customer' | 'Dealer',
    partyId: '',
    amountPaid: '0',
    selectedSerialIds: [] as string[],
    vehicleSerialDetails: [] as InvoiceVehicleSerialDetail[],
  });
  const [items, setItems] = useState<InvoiceItem[]>([]);

  const canAdd = hasPermission(profile, 'invoices', 'add') || hasPermission(profile, 'invoices', 'post');
  const canPrint = hasPermission(profile, 'invoices', 'print');
  const canExport = hasPermission(profile, 'invoices', 'export');

  const load = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    try {
      const [inv, cust, dlr, br, wh, pr, ser, vm, col, bat, chg, dsp, comp] = await Promise.all([
        listSalesInvoices(actor),
        listCustomers(actor),
        listDealers(actor),
        listBranches(actor),
        listWarehouses(actor),
        listProducts(actor),
        listVehicleSerials(actor),
        listVehicleModels(actor).catch(() => []),
        listColours(actor).catch(() => []),
        listBatteries(actor).catch(() => []),
        listChargers(actor).catch(() => []),
        listDispatches(actor).catch(() => []),
        listComponentSerials(actor).catch(() => []),
      ]);
      setInvoices(inv);
      setCustomers(cust);
      setDealers(dlr);
      setBranches(br);
      setWarehouses(wh);
      setProducts(pr);
      setSerials(ser);
      setVlModels(vm);
      setColours(col);
      setBatteries(bat);
      setChargers(chg);
      setDispatches(dsp);
      setComponentSerials(comp);
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setLoading(false);
    }
  }, [actor, onNotify]);

  useEffect(() => {
    void load();
  }, [load]);

  const currentParty =
    form.partyType === 'Dealer'
      ? dealers.find((d) => d.id === form.partyId)
      : customers.find((c) => c.id === form.partyId);

  const partyState = currentParty?.state ?? '';
  const interState = isInterStateSupply(company?.state || '', partyState);

  const openCreate = () => {
    const prefix = company?.invoicePrefix || 'NM/INV/';
    const p = products[0];
    const d = dealers[0];
    const pState = d?.state || customers[0]?.state || '';
    const isInter = isInterStateSupply(company?.state || '', pState);

    setForm({
      invoiceNumber: `${prefix}${String(invoices.length + 1).padStart(4, '0')}`,
      invoiceDate: new Date().toISOString().slice(0, 10),
      invoiceType: 'Tax Invoice',
      branchId: branches[0]?.id ?? '',
      warehouseId: warehouses[0]?.id ?? '',
      dispatchId: '',
      partyType: d ? 'Dealer' : 'Customer',
      partyId: d?.id ?? customers[0]?.id ?? '',
      amountPaid: '0',
      selectedSerialIds: [],
      vehicleSerialDetails: [],
    });
    setItems(
      p
        ? [
            calculateInvoiceItemGst({
              productId: p.id,
              productCode: p.productCode,
              productName: p.name,
              hsnCode: p.hsnCode,
              unit: p.unit,
              quantity: 1,
              rate: p.salesPrice,
              discountPercent: 0,
              gstRate: p.gstRate,
              isInterState: isInter,
            }),
          ]
        : [],
    );
    setCreateOpen(true);
  };

  const billableDispatches = dispatches.filter((d) => {
    const r = d.readinessStatus || computeDispatchReadiness(d);
    return r === 'READY FOR BILLING' || r === 'PARTIALLY INVOICED';
  });

  const blockedPendingCount = dispatches.filter((d) => {
    const r = d.readinessStatus || computeDispatchReadiness(d);
    return r === 'PENDING COMPONENT DETAILS' && (d.vehicles?.length ?? 0) > 0;
  }).length;

  const selectedDispatch = form.dispatchId
    ? dispatches.find((d) => d.id === form.dispatchId) ?? null
    : null;

  const dispatchInvoiceCheck = selectedDispatch
    ? validateDispatchForInvoicing(selectedDispatch, invoices, serials)
    : null;

  const handleSelectDispatch = (dispatchId: string) => {
    if (!dispatchId) {
      setForm((f) => ({
        ...f,
        dispatchId: '',
        selectedSerialIds: [],
        vehicleSerialDetails: [],
      }));
      return;
    }
    const dsp = dispatches.find((d) => d.id === dispatchId);
    if (!dsp) return;

    const pt: 'Dealer' | 'Customer' =
      dsp.partyType === 'Customer' || (dsp.customerId && !dsp.dealerId) ? 'Customer' : 'Dealer';
    const pId = pt === 'Customer' ? dsp.customerId || '' : dsp.dealerId || '';
    const partyObj =
      pt === 'Dealer'
        ? dealers.find((x) => x.id === pId)
        : customers.find((x) => x.id === pId);
    const nextInter = isInterStateSupply(company?.state || '', partyObj?.state || '');

    const check = validateDispatchForInvoicing(dsp, invoices, serials);
    const eligible = check.eligibleVehicles;

    const autoSerialDetails: InvoiceVehicleSerialDetail[] = eligible.map((v) => ({
      chassisNumber: normalizeSerial(v.chassisNumber),
      motorNumber: normalizeSerial(v.motorNumber),
      controllerNumber: normalizeSerial(v.controllerNumber),
      batteryNumber: normalizeSerial(v.batteryNumber),
      chargerNumber: normalizeSerial(v.chargerNumber),
      vehicleModel: v.vlModelName || '',
      colour: v.colourName || '',
    }));

    const autoSerialIds = eligible
      .map((v) => v.vehicleSerialId)
      .filter((id): id is string => Boolean(id));

    // Group eligible vehicles into invoice line items
    const grouped = new Map<string, { prod: Product | undefined; qty: number; modelName: string; modelId?: string; modelCode?: string; colourId?: string; colourCode?: string; colourName?: string }>();
    for (const v of eligible) {
      const prod =
        (v.productId ? products.find((p) => p.id === v.productId) : undefined) ||
        products.find((p) => p.name.toLowerCase().includes((v.vlModelName || '').toLowerCase()) && v.vlModelName) ||
        products[0];
      const key = `${prod?.id ?? 'default'}__${v.vlModelId ?? ''}__${v.colourId ?? ''}`;
      const existing = grouped.get(key);
      if (existing) {
        existing.qty += Math.max(1, Number(v.quantity) || 1);
      } else {
        grouped.set(key, {
          prod,
          qty: Math.max(1, Number(v.quantity) || 1),
          modelName: v.vlModelName || '',
          modelId: v.vlModelId,
          modelCode: v.vlModelCode,
          colourId: v.colourId,
          colourCode: v.colourCode,
          colourName: v.colourName,
        });
      }
    }

    const autoItems: InvoiceItem[] = [];
    for (const grp of grouped.values()) {
      const p = grp.prod;
      if (!p) continue;
      autoItems.push({
        ...calculateInvoiceItemGst({
          productId: p.id,
          productCode: p.productCode,
          productName: grp.modelName ? `${p.name} (${grp.modelName})` : p.name,
          hsnCode: p.hsnCode,
          unit: p.unit,
          quantity: grp.qty,
          rate: p.salesPrice,
          discountPercent: 0,
          gstRate: p.gstRate,
          isInterState: nextInter,
        }),
        vlModelId: grp.modelId,
        vlModelCode: grp.modelCode,
        vlModelName: grp.modelName,
        colourId: grp.colourId,
        colourCode: grp.colourCode,
        colourName: grp.colourName,
      });
    }

    setForm((f) => ({
      ...f,
      dispatchId: dsp.id,
      warehouseId: dsp.warehouseId || f.warehouseId,
      partyType: pt,
      partyId: pId || f.partyId,
      selectedSerialIds: autoSerialIds,
      vehicleSerialDetails: autoSerialDetails,
    }));
    if (autoItems.length > 0) setItems(autoItems);
  };

  const recalcAllItems = (nextInterState: boolean, sourceItems = items) =>
    sourceItems.map((it) => ({
      ...it,
      ...calculateInvoiceItemGst({
        productId: it.productId,
        productCode: it.productCode,
        productName: it.productName,
        hsnCode: it.hsnCode,
        unit: it.unit,
        quantity: it.quantity,
        rate: it.rate,
        discountPercent: it.discountPercent,
        gstRate: it.gstRate,
        isInterState: nextInterState,
      }),
    }));

  const updateLine = (idx: number, patch: Partial<InvoiceItem>) => {
    setItems((prev) =>
      prev.map((it, i) => {
        if (i !== idx) return it;
        const p = patch.productId ? products.find((x) => x.id === patch.productId) : undefined;
        const calc = calculateInvoiceItemGst({
          productId: p?.id ?? it.productId,
          productCode: p?.productCode ?? it.productCode,
          productName: p?.name ?? it.productName,
          hsnCode: patch.hsnCode ?? p?.hsnCode ?? it.hsnCode,
          unit: p?.unit ?? it.unit,
          quantity: patch.quantity ?? it.quantity,
          rate: p ? p.salesPrice : patch.rate ?? it.rate,
          discountPercent: patch.discountPercent ?? it.discountPercent,
          gstRate: patch.gstRate ?? p?.gstRate ?? it.gstRate,
          isInterState: interState,
        });
        return {
          ...it,
          ...patch,
          ...calc,
        };
      }),
    );
  };

  const totals = summarizeInvoiceTotals(items);
  const paidAmt = Math.min(totals.grandTotal, Math.max(0, Number(form.amountPaid) || 0));
  const balanceDue = round2(Math.max(0, totals.grandTotal - paidAmt));
  const availableSerials = serials.filter((s) => s.lifecycleStatus === 'Available');

  const handlePostInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actor) return;
    if (!currentParty) return onNotify('error', 'Select a customer or dealer.');
    if (items.length === 0) return onNotify('error', 'Add at least one invoice line item.');
    if (!form.branchId || !form.warehouseId) return onNotify('error', 'Select branch and warehouse.');

    if (selectedDispatch && form.invoiceType !== 'Proforma' && form.invoiceType !== 'Credit Note') {
      const check = validateDispatchForInvoicing(selectedDispatch, invoices, serials);
      if (!check.ok) {
        return onNotify('error', check.errors[0]);
      }
    }

    const chosenSerials = serials.filter((s) => form.selectedSerialIds.includes(s.id));
    const derivedSerialDetails: InvoiceVehicleSerialDetail[] =
      form.vehicleSerialDetails.length > 0
        ? form.vehicleSerialDetails
        : chosenSerials.map((s) => ({
            chassisNumber: normalizeSerial(s.chassisNumber),
            motorNumber: normalizeSerial(s.motorNumber),
            controllerNumber: normalizeSerial(s.controllerNumber),
            batteryNumber: normalizeSerial(s.batteryNumber),
            chargerNumber: normalizeSerial(s.chargerNumber),
            vehicleModel: s.vlModelName || s.vehicleModel || '',
            colour: s.colourName || s.colour || '',
          }));

    setSaving(true);
    try {
      await postSalesInvoice(
        actor,
        {
          branchId: form.branchId,
          warehouseId: form.warehouseId,
          invoiceNumber: form.invoiceNumber.trim().toUpperCase(),
          invoiceDate: form.invoiceDate,
          invoiceType: form.invoiceType,
          partyType: form.partyType,
          partyId: currentParty.id,
          partyName: currentParty.name,
          partyGstin: currentParty.gstin,
          billingAddress:
            form.partyType === 'Dealer'
              ? (currentParty as Dealer).address
              : (currentParty as Customer).billingAddress,
          shippingAddress:
            form.partyType === 'Dealer'
              ? (currentParty as Dealer).address
              : (currentParty as Customer).shippingAddress ||
                (currentParty as Customer).billingAddress,
          placeOfSupply: currentParty.state,
          isInterState: interState,
          items,
          taxableTotal: totals.taxableTotal,
          cgstTotal: totals.cgstTotal,
          sgstTotal: totals.sgstTotal,
          igstTotal: totals.igstTotal,
          roundOff: totals.roundOff,
          grandTotal: totals.grandTotal,
          amountPaid: paidAmt,
          balanceDue,
          amountInWords: numberToIndianWords(totals.grandTotal),
          allocatedSerialIds: form.selectedSerialIds,
          dispatchId: selectedDispatch?.id || '',
          dispatchNumber: selectedDispatch?.dispatchNumber || '',
          vehicleSerialDetails: derivedSerialDetails,
          status: balanceDue <= 0 ? 'Paid' : paidAmt > 0 ? 'Partially Paid' : 'Posted',
        },
        Boolean(company?.allowNegativeStock),
        chosenSerials,
        {
          dispatchRecord: selectedDispatch,
          existingInvoices: invoices,
          allVehicleSerials: serials,
          allComponentSerials: componentSerials,
        },
      );
      onNotify(
        'success',
        `GST Invoice ${form.invoiceNumber} posted${selectedDispatch ? ` & linked to ${selectedDispatch.dispatchNumber}` : ''}.`,
      );
      setCreateOpen(false);
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actor || !payModalInv) return;
    setSaving(true);
    try {
      await recordInvoicePayment(actor, payModalInv, Number(payAmount) || 0, payMode);
      onNotify('success', `Payment recorded for ${payModalInv.invoiceNumber}.`);
      setPayModalInv(null);
      await load();
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const columns: TableColumn<SalesInvoice>[] = [
    {
      key: 'inv',
      header: 'Invoice No. & Date',
      render: (r) => (
        <div>
          <div className="font-mono-tabular font-semibold text-slate-900">{r.invoiceNumber}</div>
          <div className="text-xs text-slate-500 font-mono-tabular">
            {r.invoiceDate} · {r.invoiceType}
          </div>
          {(r.dispatchNumber || (r.vehicleSerialDetails?.length ?? 0) > 0) && (
            <div className="flex flex-wrap gap-1 mt-1">
              {r.dispatchNumber && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold bg-[#FAF5F0] text-[#5B1026] border border-[#D4AF75]/80 rounded font-mono-tabular">
                  <Truck className="w-2.5 h-2.5" /> {r.dispatchNumber}
                </span>
              )}
              {(r.vehicleSerialDetails?.length ?? 0) > 0 && (
                <span className="inline-flex items-center px-1.5 py-0.5 text-[10px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 rounded">
                  {r.vehicleSerialDetails!.length} EV Serial(s)
                </span>
              )}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'party',
      header: 'Buyer & Supply',
      render: (r) => (
        <div>
          <div className="font-medium text-slate-900">{r.partyName}</div>
          <div className="text-xs text-slate-500">
            {r.partyGstin || 'B2C'} · {r.isInterState ? 'IGST' : 'CGST+SGST'} ({r.placeOfSupply || '—'})
          </div>
        </div>
      ),
    },
    {
      key: 'total',
      header: 'Grand Total',
      align: 'right',
      render: (r) => <span className="font-mono-tabular font-semibold">{formatInr(r.grandTotal)}</span>,
    },
    {
      key: 'due',
      header: 'Balance Due',
      align: 'right',
      render: (r) => (
        <span className={`font-mono-tabular font-semibold ${r.balanceDue > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
          {formatInr(r.balanceDue)}
        </span>
      ),
    },
    {
      key: 'st',
      header: 'Status',
      render: (r) => (
        <StatusBadge
          status={r.status === 'Paid' ? 'accepted' : r.status === 'Returned' ? 'failed' : 'pending'}
          label={r.status}
        />
      ),
    },
    {
      key: 'act',
      header: 'Actions',
      align: 'right',
      render: (r) => (
        <div className="flex items-center justify-end gap-1.5">
          {r.balanceDue > 0 && canAdd && (
            <button
              type="button"
              onClick={() => {
                setPayModalInv(r);
                setPayAmount(String(r.balanceDue));
              }}
              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-emerald-700 border border-emerald-300 rounded-md hover:bg-emerald-50"
            >
              <IndianRupee className="w-3.5 h-3.5" /> Receipt
            </button>
          )}
          {canPrint && (
            <button
              type="button"
              onClick={() =>
                openPrintPreview(
                  buildSalesInvoiceDocument(r, {
                    companyLegalName: company?.legalName || company?.name,
                    branchName: lookupBranchName(branches, r.branchId),
                    warehouseName: lookupWarehouseName(warehouses, r.warehouseId),
                  }),
                )
              }
              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-[#5B1026] border border-[#D4AF75]/70 bg-white rounded-md hover:bg-[#FAF5F0]"
            >
              <Printer className="w-3.5 h-3.5" /> Print Preview
            </button>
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
            <ReceiptText className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">GST Tax Invoices & Billing</h1>
            <p className="text-xs text-slate-500">
              {invoices.length} invoices · Automatic CGST+SGST / IGST, stock deduction & accounting · GST e-Invoice/e-Way Bill API not configured
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {canExport && (
            <button
              type="button"
              onClick={() =>
                exportToCsv(
                  'novan-gst-invoices',
                  [
                    { key: 'invoiceNumber', label: 'Invoice No' },
                    { key: 'invoiceDate', label: 'Date' },
                    { key: 'partyName', label: 'Party' },
                    { key: 'partyGstin', label: 'GSTIN' },
                    { key: 'taxableTotal', label: 'Taxable' },
                    { key: 'cgstTotal', label: 'CGST' },
                    { key: 'sgstTotal', label: 'SGST' },
                    { key: 'igstTotal', label: 'IGST' },
                    { key: 'grandTotal', label: 'Grand Total' },
                    { key: 'balanceDue', label: 'Balance Due' },
                  ],
                  invoices as unknown as Record<string, unknown>[],
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              <Download className="w-3.5 h-3.5" /> Export GSTR-1 CSV
            </button>
          )}
          {canExport && (
            <button
              type="button"
              onClick={() => openFormatModal()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#5B1026] bg-[#FAF5F0] border border-[#D4AF75] rounded-lg hover:bg-[#F5EBD6]"
            >
              <Palette className="w-3.5 h-3.5" /> Format & Colour
            </button>
          )}
          {canAdd && (
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-lg"
            >
              <Plus className="w-4 h-4" /> New GST Invoice
            </button>
          )}
        </div>
      </div>

      <DataTable
        data={invoices}
        columns={columns}
        keyExtractor={(r) => r.id}
        loading={loading}
        searchPlaceholder="Search invoice number, dispatch challan, chassis, party, GSTIN..."
        searchFilter={(r, q) =>
          r.invoiceNumber.toLowerCase().includes(q) ||
          r.partyName.toLowerCase().includes(q) ||
          r.partyGstin.toLowerCase().includes(q) ||
          (r.dispatchNumber || '').toLowerCase().includes(q) ||
          (r.vehicleSerialDetails || []).some((d) =>
            d.chassisNumber.toLowerCase().includes(q) ||
            (d.motorNumber || '').toLowerCase().includes(q) ||
            (d.batteryNumber || '').toLowerCase().includes(q),
          )
        }
      />

      {/* Create GST Invoice Modal */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Post GST Tax Invoice" maxWidthClass="max-w-5xl">
        <form onSubmit={handlePostInvoice} className="space-y-4">
          {/* Dispatch Challan Billing Gate Selector */}
          <div className="rounded-xl border border-[#D4AF75] bg-[#FAF5F0] p-3 space-y-2">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-[#5B1026]">
                <Truck className="w-4 h-4" />
                Create Invoice from Verified Dispatch Challan (Recommended for Finished EVs)
              </div>
              {blockedPendingCount > 0 && (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded">
                  <AlertTriangle className="w-3 h-3" /> {blockedPendingCount} challan(s) blocked (PENDING COMPONENT DETAILS)
                </span>
              )}
            </div>
            <select
              value={form.dispatchId}
              onChange={(e) => handleSelectDispatch(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-[#D4AF75] rounded-lg bg-white"
            >
              <option value="">-- Direct / Manual Invoice (Not linked to a Dispatch Challan) --</option>
              {billableDispatches.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.dispatchNumber} · {d.customerName || d.dealerName} · {d.quantity} EV(s) · {d.readinessStatus || 'READY FOR BILLING'}
                </option>
              ))}
            </select>
            {selectedDispatch && dispatchInvoiceCheck && (
              dispatchInvoiceCheck.ok ? (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-2.5 text-xs space-y-1.5">
                  <div className="font-semibold text-emerald-800 flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    READY FOR BILLING — {form.vehicleSerialDetails.length} Verified EV Serial(s) Auto-Fetched
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] font-mono-tabular text-slate-700">
                    {form.vehicleSerialDetails.map((d, i) => (
                      <div key={i} className="bg-white border border-emerald-200 rounded px-2 py-1">
                        <div className="font-semibold text-[#5B1026]">{d.vehicleModel} ({d.colour})</div>
                        <div>CH: {d.chassisNumber} · MT: {d.motorNumber}</div>
                        <div>CT: {d.controllerNumber} · BT: {d.batteryNumber} · CG: {d.chargerNumber}</div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-800 space-y-1">
                  <div className="font-bold flex items-center gap-1.5">
                    <ShieldAlert className="w-4 h-4" /> Invoicing Blocked for {selectedDispatch.dispatchNumber}
                  </div>
                  <ul className="list-disc pl-5">
                    {dispatchInvoiceCheck.errors.map((err, i) => (
                      <li key={i}>{err}</li>
                    ))}
                  </ul>
                </div>
              )
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Invoice No. *</label>
              <input
                type="text"
                required
                value={form.invoiceNumber}
                onChange={(e) => setForm({ ...form, invoiceNumber: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Type</label>
              <select
                value={form.invoiceType}
                onChange={(e) => setForm({ ...form, invoiceType: e.target.value as SalesInvoice['invoiceType'] })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="Tax Invoice">Tax Invoice</option>
                <option value="B2B">B2B GST Invoice</option>
                <option value="B2C">B2C Retail Invoice</option>
                <option value="Proforma">Proforma Invoice</option>
                <option value="Credit Note">Credit Note</option>
                <option value="Debit Note">Debit Note</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Date</label>
              <input
                type="date"
                value={form.invoiceDate}
                onChange={(e) => setForm({ ...form, invoiceDate: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Branch & Warehouse *</label>
              <div className="grid grid-cols-2 gap-1.5">
                <select
                  required
                  value={form.branchId}
                  onChange={(e) => setForm({ ...form, branchId: e.target.value })}
                  className="px-2 py-2 text-xs border border-slate-300 rounded-lg"
                >
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>{b.code}</option>
                  ))}
                </select>
                <select
                  required
                  value={form.warehouseId}
                  onChange={(e) => setForm({ ...form, warehouseId: e.target.value })}
                  className="px-2 py-2 text-xs border border-slate-300 rounded-lg"
                >
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>{w.code}</option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Party Type</label>
              <select
                value={form.partyType}
                onChange={(e) => {
                  const pt = e.target.value as 'Customer' | 'Dealer';
                  const list = pt === 'Dealer' ? dealers : customers;
                  const first = list[0];
                  setForm({ ...form, partyType: pt, partyId: first?.id ?? '' });
                  const nextInter = isInterStateSupply(company?.state || '', first?.state || '');
                  setItems((prev) => recalcAllItems(nextInter, prev));
                }}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="Dealer">Dealer</option>
                <option value="Customer">Customer</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Select Buyer *</label>
              <select
                required
                value={form.partyId}
                onChange={(e) => {
                  const pId = e.target.value;
                  const p = (form.partyType === 'Dealer' ? dealers : customers).find((x) => x.id === pId);
                  const nextInter = isInterStateSupply(company?.state || '', p?.state || '');
                  setForm({ ...form, partyId: pId });
                  setItems((prev) => recalcAllItems(nextInter, prev));
                }}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="">Select</option>
                {(form.partyType === 'Dealer' ? dealers : customers).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} · {p.name} ({p.state || 'No State'})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Amount Paid Now (₹)</label>
              <input
                type="number"
                min={0}
                step="0.01"
                value={form.amountPaid}
                onChange={(e) => setForm({ ...form, amountPaid: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
              />
            </div>
          </div>

          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <div className="bg-slate-50 px-4 py-2 border-b border-slate-200 flex items-center justify-between text-xs font-semibold">
              <span>
                Invoice Lines · Tax Mode:{' '}
                <span className="text-[#7A0C1B]">
                  {interState ? 'IGST (Inter-State)' : 'CGST + SGST (Intra-State)'}
                </span>
              </span>
              <button
                type="button"
                onClick={() => {
                  const p = products[0];
                  if (p)
                    setItems((prev) => [
                      ...prev,
                      calculateInvoiceItemGst({
                        productId: p.id,
                        productCode: p.productCode,
                        productName: p.name,
                        hsnCode: p.hsnCode,
                        unit: p.unit,
                        quantity: 1,
                        rate: p.salesPrice,
                        discountPercent: 0,
                        gstRate: p.gstRate,
                        isInterState: interState,
                      }),
                    ]);
                }}
                className="text-[#7A0C1B] hover:underline"
              >
                + Add Line
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr>
                    <th className="p-2 text-left">Product</th>
                    <th className="p-2 text-right">Qty</th>
                    <th className="p-2 text-right">Rate (₹)</th>
                    <th className="p-2 text-right">Disc %</th>
                    <th className="p-2 text-right">Taxable</th>
                    <th className="p-2 text-right">GST</th>
                    <th className="p-2 text-right">Total</th>
                    <th className="p-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {items.map((it, idx) => (
                    <tr key={idx}>
                      <td className="p-2">
                        <select
                          value={it.productId}
                          onChange={(e) => updateLine(idx, { productId: e.target.value })}
                          className="w-52 px-2 py-1 border border-slate-300 rounded"
                        >
                          {products.map((p) => (
                            <option key={p.id} value={p.id}>{p.productCode} · {p.name}</option>
                          ))}
                        </select>
                        <VariantPicker
                          value={it}
                          models={vlModels}
                          colours={colours}
                          batteries={batteries}
                          chargers={chargers}
                          onChange={(v) =>
                            updateLine(idx, {
                              vlModelId: v.vlModelId,
                              vlModelCode: v.vlModelCode,
                              vlModelName: v.vlModelName,
                              colourId: v.colourId,
                              colourCode: v.colourCode,
                              colourName: v.colourName,
                              batteryId: v.batteryId,
                              batteryCode: v.batteryCode,
                              batteryName: v.batteryName,
                              chargerId: v.chargerId,
                              chargerCode: v.chargerCode,
                              chargerName: v.chargerName,
                              bomId: v.bomId,
                              bomVersion: v.bomVersion,
                              ...(v.suggestedHsn ? { hsnCode: v.suggestedHsn } : {}),
                              ...(v.suggestedGstRate !== undefined ? { gstRate: v.suggestedGstRate } : {}),
                              ...(v.suggestedSellingPrice ? { rate: v.suggestedSellingPrice } : {}),
                            })
                          }
                        />
                        {buildVariantLabel(it) && (
                          <div className="text-[10px] text-[#5B1026] mt-0.5">{buildVariantLabel(it)}</div>
                        )}
                      </td>
                      <td className="p-2 text-right">
                        <input
                          type="number"
                          min={1}
                          value={it.quantity}
                          onChange={(e) => updateLine(idx, { quantity: Math.max(1, Number(e.target.value) || 1) })}
                          className="w-16 px-2 py-1 border border-slate-300 rounded text-right font-mono-tabular"
                        />
                      </td>
                      <td className="p-2 text-right">
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          value={it.rate}
                          onChange={(e) => updateLine(idx, { rate: Number(e.target.value) || 0 })}
                          className="w-24 px-2 py-1 border border-slate-300 rounded text-right font-mono-tabular"
                        />
                      </td>
                      <td className="p-2 text-right">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={it.discountPercent}
                          onChange={(e) => updateLine(idx, { discountPercent: Number(e.target.value) || 0 })}
                          className="w-14 px-2 py-1 border border-slate-300 rounded text-right font-mono-tabular"
                        />
                      </td>
                      <td className="p-2 text-right font-mono-tabular">{formatInr(it.taxableValue)}</td>
                      <td className="p-2 text-right font-mono-tabular">
                        {formatInr(it.cgstAmount + it.sgstAmount + it.igstAmount)} ({it.gstRate}%)
                      </td>
                      <td className="p-2 text-right font-mono-tabular font-semibold">{formatInr(it.totalAmount)}</td>
                      <td className="p-2 text-right">
                        <button
                          type="button"
                          onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-slate-400 hover:text-red-600 p-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {availableSerials.length > 0 && (
            <div className="border border-slate-200 rounded-xl p-3">
              <div className="text-xs font-semibold text-slate-700 mb-2">
                Allocate Available Vehicle Chassis Serials ({form.selectedSerialIds.length} selected)
              </div>
              <div className="flex flex-wrap gap-2 max-h-28 overflow-y-auto">
                {availableSerials.map((s) => {
                  const checked = form.selectedSerialIds.includes(s.id);
                  return (
                    <label
                      key={s.id}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded border cursor-pointer font-mono-tabular ${
                        checked ? 'bg-[#7A0C1B] text-white border-[#7A0C1B]' : 'bg-white text-slate-700 border-slate-300'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          setForm((f) => ({
                            ...f,
                            selectedSerialIds: e.target.checked
                              ? [...f.selectedSerialIds, s.id]
                              : f.selectedSerialIds.filter((id) => id !== s.id),
                          }));
                        }}
                        className="sr-only"
                      />
                      {s.chassisNumber} ({s.vehicleModel})
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pt-2 border-t border-slate-200">
            <div className="text-xs space-y-0.5 text-slate-600">
              <div>Amount in Words: <strong className="text-slate-900">{numberToIndianWords(totals.grandTotal)}</strong></div>
              <div className="font-mono-tabular">
                Taxable: {formatInr(totals.taxableTotal)} · CGST: {formatInr(totals.cgstTotal)} · SGST:{' '}
                {formatInr(totals.sgstTotal)} · IGST: {formatInr(totals.igstTotal)} · Round Off: {totals.roundOff}
              </div>
              <div className="text-sm font-bold font-mono-tabular text-slate-900">
                Grand Total: {formatInr(totals.grandTotal)} · Balance Due: {formatInr(balanceDue)}
              </div>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || Boolean(selectedDispatch && dispatchInvoiceCheck && !dispatchInvoiceCheck.ok && form.invoiceType !== 'Proforma' && form.invoiceType !== 'Credit Note')}
                className="px-4 py-2 text-sm font-semibold text-white bg-[#7A0C1B] hover:bg-[#5E0814] rounded-lg disabled:opacity-60"
              >
                {saving ? 'Posting...' : 'Post GST Invoice'}
              </button>
            </div>
          </div>
        </form>
      </Modal>

      {/* Receipt Modal */}
      <Modal
        open={Boolean(payModalInv)}
        onClose={() => setPayModalInv(null)}
        title={`Record Payment · ${payModalInv?.invoiceNumber ?? ''}`}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleRecordPayment} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Amount Received (INR) *</label>
            <input
              type="number"
              min={1}
              step="0.01"
              max={payModalInv?.balanceDue ?? undefined}
              required
              value={payAmount}
              onChange={(e) => setPayAmount(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Payment Mode</label>
            <select
              value={payMode}
              onChange={(e) => setPayMode(e.target.value as 'Cash' | 'Bank')}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            >
              <option value="Bank">Bank Transfer / NEFT / UPI</option>
              <option value="Cash">Cash</option>
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setPayModalInv(null)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
            >
              {saving ? 'Posting...' : 'Post Receipt'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Invoice Format & Colour Settings Modal */}
      <Modal
        open={formatOpen}
        onClose={() => setFormatOpen(false)}
        title="Invoice Template & Style Customizer"
        subtitle="Customize colors, typography, every label, section toggles & inline text globally or per branch."
        maxWidthClass="max-w-[95vw] xl:max-w-[1360px]"
      >
        <InvoiceCustomizerPanel compactHeader onNotify={onNotify} />
      </Modal>
    </div>
  );
};
