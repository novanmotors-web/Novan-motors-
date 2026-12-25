import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Boxes,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Edit3,
  Eye,
  FileDown,
  History,
  Layers,
  Plus,
  Printer,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Truck,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { usePrintPreview } from '../../context/PrintPreviewContext.tsx';
import {
  buildDispatchChallanDocument,
  buildTabularReportDocument,
  lookupWarehouseName,
} from '../../utils/printAdapters.ts';
import { generateDocumentPdf } from '../../utils/pdfExport.ts';
import { extractFriendlyError } from '../../lib/firebase.ts';
import { hasPermission } from '../../lib/permissions.ts';
import { exportToCsv } from '../../lib/exportUtils.ts';
import {
  buildDispatchReport,
  COMPONENT_SERIAL_TYPES,
  computeDispatchReadiness,
  DISPATCH_REPORT_META,
  evaluateVehicleReadiness,
  isDispatchCompletedStatus,
  normalizeSerial,
  validateDispatchVehicles,
  type DispatchReportKey,
} from '../../lib/dispatchSerialRules.ts';
import { listProducts, listWarehouses } from '../../services/erpService.ts';
import { listCustomers, listDealers, listTransporters } from '../../services/partyService.ts';
import { listSalesInvoices } from '../../services/salesFinanceService.ts';
import { listColours, listVehicleModels } from '../../services/vehicleConfigService.ts';
import {
  registerComponentSerial,
  saveDispatchWithSerials,
  subscribeComponentSerials,
  subscribeDispatches,
  subscribeSerialHistory,
  subscribeVehicleSerials,
  updateComponentSerialStatus,
  verifyDispatchByStore,
} from '../../services/dispatchSerialService.ts';
import type {
  ColourOption,
  ComponentSerial,
  ComponentSerialStatus,
  ComponentSerialType,
  Customer,
  Dealer,
  DispatchRecord,
  DispatchVehicleLine,
  Product,
  SalesInvoice,
  SerialHistoryEntry,
  Transporter,
  VehicleModel,
  VehicleSerial,
  Warehouse,
} from '../../types/erp.ts';
import { DataTable, type TableColumn } from '../../components/common/DataTable.tsx';
import { Modal } from '../../components/common/Modal.tsx';
import { StatusBadge } from '../../components/common/StatusBadge.tsx';

interface DispatchPageProps {
  onNotify: (type: 'success' | 'error', text: string) => void;
}

type DispatchTab = 'challans' | 'serial_stock' | 'history' | 'reports';

const makeLineId = () => `vl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

function blankVehicleLine(): DispatchVehicleLine {
  return {
    lineId: makeLineId(),
    vlModelId: '',
    vlModelCode: '',
    vlModelName: '',
    colourId: '',
    colourCode: '',
    colourName: '',
    productId: '',
    productCode: '',
    productName: '',
    vehicleSerialId: '',
    chassisNumber: '',
    motorNumber: '',
    controllerNumber: '',
    batteryNumber: '',
    chargerNumber: '',
    quantity: 1,
    remarks: '',
    readyStatus: 'PENDING COMPONENT DETAILS',
    missingFields: [],
    verifiedByStore: false,
  };
}

function readinessBadgeClass(status: string | undefined): string {
  switch (status) {
    case 'READY FOR BILLING':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    case 'INVOICED':
      return 'bg-sky-50 text-sky-800 border-sky-200';
    case 'PARTIALLY INVOICED':
      return 'bg-indigo-50 text-indigo-800 border-indigo-200';
    default:
      return 'bg-amber-50 text-amber-800 border-amber-200';
  }
}

function serialStockBadgeClass(status: ComponentSerialStatus): string {
  switch (status) {
    case 'AVAILABLE':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    case 'RESERVED':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'ISSUED':
      return 'bg-sky-50 text-sky-800 border-sky-200';
    case 'DAMAGED':
      return 'bg-red-50 text-red-800 border-red-200';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200';
  }
}

export const DispatchPage: React.FC<DispatchPageProps> = ({ onNotify }) => {
  const { actor, profile, company } = useAuth();
  const { openPrintPreview } = usePrintPreview();

  const [activeTab, setActiveTab] = useState<DispatchTab>('challans');
  const [dispatches, setDispatches] = useState<DispatchRecord[]>([]);
  const [componentSerials, setComponentSerials] = useState<ComponentSerial[]>([]);
  const [serialHistory, setSerialHistory] = useState<SerialHistoryEntry[]>([]);
  const [vehicleSerials, setVehicleSerials] = useState<VehicleSerial[]>([]);
  const [invoices, setInvoices] = useState<SalesInvoice[]>([]);
  const [dealers, setDealers] = useState<Dealer[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [transporters, setTransporters] = useState<Transporter[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [vlModels, setVlModels] = useState<VehicleModel[]>([]);
  const [colours, setColours] = useState<ColourOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [pdfBusy, setPdfBusy] = useState(false);

  // Create / Edit Challan modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingDispatch, setEditingDispatch] = useState<DispatchRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const [adminOverride, setAdminOverride] = useState(false);
  const [overrideReason, setOverrideReason] = useState('');

  const [form, setForm] = useState({
    dispatchNumber: '',
    dispatchDate: new Date().toISOString().slice(0, 10),
    warehouseId: '',
    partyType: 'Dealer' as 'Dealer' | 'Customer',
    dealerId: '',
    customerId: '',
    transporterId: '',
    truckNumber: '',
    driverName: '',
    lrNumber: '',
    remarks: '',
    status: 'Pending Component Details' as DispatchRecord['status'],
    vehicles: [blankVehicleLine()] as DispatchVehicleLine[],
  });

  // Store Verification modal state
  const [verifyTarget, setVerifyTarget] = useState<DispatchRecord | null>(null);
  const [verifiedLineIds, setVerifiedLineIds] = useState<string[]>([]);
  const [storeNotes, setStoreNotes] = useState('');
  const [verifying, setVerifying] = useState(false);

  // Component Serial Registration modal state
  const [compModalOpen, setCompModalOpen] = useState(false);
  const [compFilterType, setCompFilterType] = useState<'ALL' | ComponentSerialType>('ALL');
  const [compFilterStatus, setCompFilterStatus] = useState<'ALL' | ComponentSerialStatus>('ALL');
  const [compForm, setCompForm] = useState({
    warehouseId: '',
    productId: '',
    componentType: 'Motor' as ComponentSerialType,
    serialNumber: '',
    grnNumber: '',
    remarks: '',
  });
  const [compSaving, setCompSaving] = useState(false);

  // Reports tab state
  const [reportKey, setReportKey] = useState<DispatchReportKey>('pending_challans');

  // Role-based permissions
  const isAdmin = Boolean(profile?.isAdmin);
  const canAdd = isAdmin || hasPermission(profile, 'dispatch', 'add');
  const canEdit = isAdmin || hasPermission(profile, 'dispatch', 'edit');
  const canVerify =
    isAdmin ||
    hasPermission(profile, 'dispatch', 'approve') ||
    hasPermission(profile, 'inventory', 'approve');
  const canManageSerials =
    isAdmin ||
    hasPermission(profile, 'inventory', 'add') ||
    hasPermission(profile, 'inventory', 'edit') ||
    hasPermission(profile, 'dispatch', 'add');
  const canPrint = isAdmin || hasPermission(profile, 'dispatch', 'print');
  const canExport = isAdmin || hasPermission(profile, 'dispatch', 'export');

  // Load supporting master data once
  const loadMasters = useCallback(async () => {
    if (!actor) return;
    try {
      const [wh, inv, dlr, cust, trn, prod, vm, col] = await Promise.all([
        listWarehouses(actor).catch(() => []),
        hasPermission(profile, 'invoices', 'view') ? listSalesInvoices(actor).catch(() => []) : Promise.resolve([]),
        hasPermission(profile, 'dealers', 'view') ? listDealers(actor).catch(() => []) : Promise.resolve([]),
        hasPermission(profile, 'customers', 'view') ? listCustomers(actor).catch(() => []) : Promise.resolve([]),
        hasPermission(profile, 'transport', 'view') ? listTransporters(actor).catch(() => []) : Promise.resolve([]),
        listProducts(actor).catch(() => []),
        listVehicleModels(actor).catch(() => []),
        listColours(actor).catch(() => []),
      ]);
      setWarehouses(wh);
      setInvoices(inv);
      setDealers(dlr);
      setCustomers(cust);
      setTransporters(trn);
      setProducts(prod);
      setVlModels(vm);
      setColours(col);
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    }
  }, [actor, profile, onNotify]);

  useEffect(() => {
    void loadMasters();
  }, [loadMasters]);

  // Real-time Firestore sync across all users
  useEffect(() => {
    if (!actor?.companyId) return;
    setLoading(true);
    let initialDone = 0;
    const markDone = () => {
      initialDone += 1;
      if (initialDone >= 2) setLoading(false);
    };
    const handleErr = (err: unknown) => {
      setLoading(false);
      onNotify('error', extractFriendlyError(err));
    };

    const unsubDisp = subscribeDispatches(
      actor,
      (rows) => {
        setDispatches(rows);
        markDone();
      },
      handleErr,
    );
    const unsubComp = subscribeComponentSerials(
      actor,
      (rows) => {
        setComponentSerials(rows);
        markDone();
      },
      handleErr,
    );
    const unsubHist = subscribeSerialHistory(actor, setSerialHistory, () => {});
    const unsubVeh = subscribeVehicleSerials(actor, setVehicleSerials, () => {});

    return () => {
      unsubDisp();
      unsubComp();
      unsubHist();
      unsubVeh();
    };
  }, [actor, onNotify]);

  // Available component serial lookup for searchable datalists
  const availableSerialsByType = useMemo(() => {
    const map: Record<ComponentSerialType, ComponentSerial[]> = {
      Chassis: [],
      Motor: [],
      Controller: [],
      Battery: [],
      Charger: [],
    };
    for (const cs of componentSerials) {
      if (cs.status === 'AVAILABLE' || (editingDispatch && cs.allocatedDispatchId === editingDispatch.id)) {
        map[cs.componentType].push(cs);
      }
    }
    return map;
  }, [componentSerials, editingDispatch]);

  // KPI metrics
  const kpis = useMemo(() => {
    const readyChallans = dispatches.filter(
      (d) => (d.readinessStatus || computeDispatchReadiness(d)) === 'READY FOR BILLING',
    ).length;
    const pendingChallans = dispatches.filter(
      (d) => (d.readinessStatus || computeDispatchReadiness(d)) === 'PENDING COMPONENT DETAILS',
    ).length;
    const invoicedChallans = dispatches.filter(
      (d) => (d.readinessStatus || computeDispatchReadiness(d)) === 'INVOICED',
    ).length;
    const availableComp = componentSerials.filter((c) => c.status === 'AVAILABLE').length;
    return {
      total: dispatches.length,
      readyChallans,
      pendingChallans,
      invoicedChallans,
      availableComp,
      totalComp: componentSerials.length,
    };
  }, [dispatches, componentSerials]);

  // Live validation inside Create / Edit modal
  const liveValidation = useMemo(() => {
    if (!modalOpen) return null;
    const challanDone = isDispatchCompletedStatus(form.status);
    return validateDispatchVehicles(
      form.vehicles,
      dispatches,
      vehicleSerials,
      componentSerials,
      {
        currentDispatchId: editingDispatch?.id,
        requireCompleteComponents:
          challanDone || form.status === 'In Transit' || form.status === 'Delivered',
        adminOverride: isAdmin && adminOverride,
        overrideReason,
      },
    );
  }, [modalOpen, form.vehicles, form.status, dispatches, vehicleSerials, componentSerials, editingDispatch, isAdmin, adminOverride, overrideReason]);

  const openCreate = () => {
    const firstTrn = transporters[0];
    setEditingDispatch(null);
    setAdminOverride(false);
    setOverrideReason('');
    setForm({
      dispatchNumber: `DC-${new Date().getFullYear()}-${String(dispatches.length + 1).padStart(4, '0')}`,
      dispatchDate: new Date().toISOString().slice(0, 10),
      warehouseId: warehouses[0]?.id || '',
      partyType: dealers.length > 0 ? 'Dealer' : 'Customer',
      dealerId: dealers[0]?.id || '',
      customerId: customers[0]?.id || '',
      transporterId: firstTrn?.id || '',
      truckNumber: firstTrn?.vehicleNumbers.split(',')[0]?.trim() || '',
      driverName: firstTrn?.driverName || '',
      lrNumber: '',
      remarks: '',
      status: 'Pending Component Details',
      vehicles: [blankVehicleLine()],
    });
    setModalOpen(true);
  };

  const openEdit = (d: DispatchRecord) => {
    setEditingDispatch(d);
    setAdminOverride(false);
    setOverrideReason('');
    const legacyVehicles: DispatchVehicleLine[] =
      d.vehicles && d.vehicles.length > 0
        ? d.vehicles.map((v) => ({ ...v }))
        : (d.chassisNumbers || []).length > 0
          ? d.chassisNumbers.map((ch) => ({
              ...blankVehicleLine(),
              chassisNumber: ch,
            }))
          : [blankVehicleLine()];

    setForm({
      dispatchNumber: d.dispatchNumber,
      dispatchDate: d.dispatchDate,
      warehouseId: d.warehouseId,
      partyType: d.partyType || (d.customerId && !d.dealerId ? 'Customer' : 'Dealer'),
      dealerId: d.dealerId || '',
      customerId: d.customerId || '',
      transporterId: d.transporterId || '',
      truckNumber: d.truckNumber || '',
      driverName: d.driverName || '',
      lrNumber: d.lrNumber || '',
      remarks: d.remarks || '',
      status: d.status,
      vehicles: legacyVehicles,
    });
    setModalOpen(true);
  };

  const updateVehicleLine = (idx: number, patch: Partial<DispatchVehicleLine>) => {
    setForm((prev) => ({
      ...prev,
      vehicles: prev.vehicles.map((line, i) => (i === idx ? { ...line, ...patch } : line)),
    }));
  };

  const handleApplyVehicleSerialPreset = (idx: number, vehId: string) => {
    const vs = vehicleSerials.find((s) => s.id === vehId);
    if (!vs) return;
    const matchedModel = vlModels.find(
      (m) => m.id === vs.vlModelId || m.modelName.toLowerCase() === (vs.vlModelName || vs.vehicleModel || '').toLowerCase(),
    );
    const matchedColour = colours.find(
      (c) => c.id === vs.colourId || c.colourName.toLowerCase() === (vs.colourName || vs.colour || '').toLowerCase(),
    );
    updateVehicleLine(idx, {
      vehicleSerialId: vs.id,
      productId: vs.productId || '',
      vlModelId: matchedModel?.id || vs.vlModelId || '',
      vlModelCode: matchedModel?.modelCode || vs.vlModelCode || '',
      vlModelName: matchedModel?.modelName || vs.vlModelName || vs.vehicleModel || '',
      colourId: matchedColour?.id || vs.colourId || '',
      colourCode: matchedColour?.colourCode || vs.colourCode || '',
      colourName: matchedColour?.colourName || vs.colourName || vs.colour || '',
      chassisNumber: normalizeSerial(vs.chassisNumber),
      motorNumber: normalizeSerial(vs.motorNumber),
      controllerNumber: normalizeSerial(vs.controllerNumber),
      batteryNumber: normalizeSerial(vs.batteryNumber),
      chargerNumber: normalizeSerial(vs.chargerNumber),
    });
  };

  const handleSaveChallan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actor) return;
    if (!form.dispatchNumber.trim()) return onNotify('error', 'Enter Dispatch Challan Number.');
    if (!form.warehouseId) return onNotify('error', 'Select source warehouse.');

    const selectedDealer = dealers.find((d) => d.id === form.dealerId);
    const selectedCustomer = customers.find((c) => c.id === form.customerId);
    const partyName =
      form.partyType === 'Customer'
        ? selectedCustomer?.name || 'Walk-in Customer'
        : selectedDealer?.name || 'Direct Dealer';
    const trn = transporters.find((t) => t.id === form.transporterId);
    const whName = lookupWarehouseName(warehouses, form.warehouseId);

    setSaving(true);
    try {
      const res = await saveDispatchWithSerials(
        actor,
        {
          warehouseId: form.warehouseId,
          dispatchNumber: form.dispatchNumber.trim().toUpperCase(),
          dispatchDate: form.dispatchDate,
          invoiceId: editingDispatch?.invoiceId ?? '',
          invoiceNumber: editingDispatch?.invoiceNumber ?? '',
          linkedInvoiceIds: editingDispatch?.linkedInvoiceIds ?? [],
          linkedInvoiceNumbers: editingDispatch?.linkedInvoiceNumbers ?? [],
          partyType: form.partyType,
          dealerId: form.partyType === 'Dealer' ? selectedDealer?.id ?? '' : '',
          dealerName: form.partyType === 'Dealer' ? partyName : '',
          customerId: form.partyType === 'Customer' ? selectedCustomer?.id ?? '' : '',
          customerName: form.partyType === 'Customer' ? partyName : '',
          transporterId: trn?.id ?? '',
          transporterName: trn?.name ?? 'Self / Direct Fleet',
          truckNumber: form.truckNumber.trim().toUpperCase(),
          driverName: form.driverName.trim(),
          lrNumber: form.lrNumber.trim().toUpperCase(),
          vehicleSerialIds: editingDispatch?.vehicleSerialIds ?? [],
          chassisNumbers: [],
          quantity: form.vehicles.reduce((s, v) => s + (Number(v.quantity) || 1), 0),
          remarks: form.remarks.trim(),
          status: form.status,
          vehicles: form.vehicles,
          storeVerified: editingDispatch?.storeVerified ?? false,
          storeVerifiedBy: editingDispatch?.storeVerifiedBy ?? '',
          storeVerifiedByUid: editingDispatch?.storeVerifiedByUid ?? '',
          storeVerifiedAt: editingDispatch?.storeVerifiedAt ?? '',
          storeNotes: editingDispatch?.storeNotes ?? '',
          challanCompleted: isDispatchCompletedStatus(form.status),
        },
        {
          existingId: editingDispatch?.id,
          previousDispatch: editingDispatch,
          allDispatches: dispatches,
          allVehicleSerials: vehicleSerials,
          allComponentSerials: componentSerials,
          allowNegativeStock: Boolean(company?.allowNegativeStock),
          adminOverride: isAdmin && adminOverride,
          overrideReason,
          warehouseName: whName,
        },
      );
      onNotify(
        'success',
        `Dispatch Challan ${form.dispatchNumber.trim().toUpperCase()} saved (${res.readinessStatus}).`,
      );
      setModalOpen(false);
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const openVerifyModal = (d: DispatchRecord) => {
    setVerifyTarget(d);
    const preChecked = (d.vehicles ?? [])
      .filter((v) => v.verifiedByStore || evaluateVehicleReadiness(v).ready)
      .map((v) => v.lineId);
    setVerifiedLineIds(preChecked);
    setStoreNotes(d.storeNotes || '');
  };

  const handleConfirmVerify = async () => {
    if (!actor || !verifyTarget) return;
    setVerifying(true);
    try {
      const nextReadiness = await verifyDispatchByStore(
        actor,
        verifyTarget,
        verifiedLineIds,
        storeNotes,
        componentSerials,
      );
      onNotify(
        'success',
        `Store verification saved for ${verifyTarget.dispatchNumber} → ${nextReadiness}.`,
      );
      setVerifyTarget(null);
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setVerifying(false);
    }
  };

  const handleAdvanceStatus = async (row: DispatchRecord, nextStatus: DispatchRecord['status']) => {
    if (!actor) return;
    try {
      await saveDispatchWithSerials(
        actor,
        {
          warehouseId: row.warehouseId,
          dispatchNumber: row.dispatchNumber,
          dispatchDate: row.dispatchDate,
          invoiceId: row.invoiceId,
          invoiceNumber: row.invoiceNumber,
          linkedInvoiceIds: row.linkedInvoiceIds ?? [],
          linkedInvoiceNumbers: row.linkedInvoiceNumbers ?? [],
          partyType: row.partyType || 'Dealer',
          dealerId: row.dealerId,
          dealerName: row.dealerName,
          customerId: row.customerId ?? '',
          customerName: row.customerName ?? '',
          transporterId: row.transporterId,
          transporterName: row.transporterName,
          truckNumber: row.truckNumber,
          driverName: row.driverName,
          lrNumber: row.lrNumber,
          vehicleSerialIds: row.vehicleSerialIds,
          chassisNumbers: row.chassisNumbers,
          quantity: row.quantity,
          remarks: row.remarks,
          status: nextStatus,
          vehicles: row.vehicles ?? [],
          storeVerified: row.storeVerified ?? false,
          storeVerifiedBy: row.storeVerifiedBy ?? '',
          storeVerifiedByUid: row.storeVerifiedByUid ?? '',
          storeVerifiedAt: row.storeVerifiedAt ?? '',
          storeNotes: row.storeNotes ?? '',
          challanCompleted: isDispatchCompletedStatus(nextStatus),
        },
        {
          existingId: row.id,
          previousDispatch: row,
          allDispatches: dispatches,
          allVehicleSerials: vehicleSerials,
          allComponentSerials: componentSerials,
          allowNegativeStock: Boolean(company?.allowNegativeStock),
          adminOverride: Boolean(row.adminOverride && isAdmin),
          overrideReason: row.adminOverrideReason,
          warehouseName: lookupWarehouseName(warehouses, row.warehouseId),
        },
      );
      onNotify('success', `Dispatch ${row.dispatchNumber} updated to ${nextStatus}.`);
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    }
  };

  const handlePrintChallan = (r: DispatchRecord) => {
    openPrintPreview(
      buildDispatchChallanDocument(r, {
        warehouseName: lookupWarehouseName(warehouses, r.warehouseId),
        companyLegalName: company?.legalName || company?.name,
      }),
    );
  };

  const handleDownloadChallanPdf = async (r: DispatchRecord) => {
    setPdfBusy(true);
    try {
      const doc = buildDispatchChallanDocument(r, {
        warehouseName: lookupWarehouseName(warehouses, r.warehouseId),
        companyLegalName: company?.legalName || company?.name,
      });
      const res = await generateDocumentPdf(doc, company);
      if (res.ok) onNotify('success', `Downloaded ${res.filename}`);
      else onNotify('error', res.error || 'Failed to generate PDF.');
    } finally {
      setPdfBusy(false);
    }
  };

  const handleRegisterSerial = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actor) return;
    const wh = warehouses.find((w) => w.id === compForm.warehouseId);
    const pr = products.find((p) => p.id === compForm.productId);
    if (!wh || !pr) return onNotify('error', 'Select both warehouse and linked product.');

    setCompSaving(true);
    try {
      await registerComponentSerial(
        actor,
        {
          warehouseId: wh.id,
          warehouseName: wh.name,
          productId: pr.id,
          productCode: pr.productCode,
          productName: pr.name,
          componentType: compForm.componentType,
          serialNumber: compForm.serialNumber,
          grnNumber: compForm.grnNumber,
          remarks: compForm.remarks,
        },
        componentSerials,
      );
      onNotify(
        'success',
        `Registered ${compForm.componentType} serial ${normalizeSerial(compForm.serialNumber)}.`,
      );
      setCompModalOpen(false);
      setCompForm((f) => ({ ...f, serialNumber: '', remarks: '' }));
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    } finally {
      setCompSaving(false);
    }
  };

  const handleSerialStatusChange = async (
    cs: ComponentSerial,
    nextStatus: ComponentSerialStatus,
  ) => {
    if (!actor) return;
    try {
      await updateComponentSerialStatus(
        actor,
        cs,
        nextStatus,
        `Updated status to ${nextStatus} from Component Serial Inventory`,
      );
      onNotify('success', `${cs.componentType} ${cs.serialNumber} marked ${nextStatus}.`);
    } catch (err) {
      onNotify('error', extractFriendlyError(err));
    }
  };

  // Filtered component serials
  const filteredComponentSerials = useMemo(
    () =>
      componentSerials.filter((cs) => {
        if (compFilterType !== 'ALL' && cs.componentType !== compFilterType) return false;
        if (compFilterStatus !== 'ALL' && cs.status !== compFilterStatus) return false;
        return true;
      }),
    [componentSerials, compFilterType, compFilterStatus],
  );

  // Active report spec
  const activeReport = useMemo(
    () =>
      buildDispatchReport(
        reportKey,
        dispatches,
        vehicleSerials,
        componentSerials,
        invoices,
      ),
    [reportKey, dispatches, vehicleSerials, componentSerials, invoices],
  );

  const buildActiveReportDoc = () =>
    buildTabularReportDocument({
      id: `dispatch-report-${activeReport.key}`,
      title: activeReport.title,
      subtitle: activeReport.summary,
      filenamePrefix: `NOVAN_${activeReport.key.toUpperCase()}`,
      orientation: 'landscape',
      columns: activeReport.columns.map((c) => ({
        key: c.key,
        label: c.label,
        align: c.align ?? 'left',
        mono: c.mono,
      })),
      rows: activeReport.rows.map((r) => ({
        cells: Object.fromEntries(
          Object.entries(r).map(([k, v]) => [k, String(v ?? '—')]),
        ),
      })),
      companyLegalName: company?.legalName || company?.name,
    });

  // Table columns: Dispatch Challans
  const challanColumns: TableColumn<DispatchRecord>[] = [
    {
      key: 'dsp',
      header: 'Challan No & Date',
      render: (r) => (
        <div>
          <div className="font-mono-tabular font-semibold text-[#3B0818] flex items-center gap-1.5">
            {r.dispatchNumber}
            {r.adminOverride && (
              <span
                title={`Admin Override: ${r.adminOverrideReason || 'Logged'}`}
                className="inline-flex items-center px-1.5 py-0.5 text-[10px] font-semibold bg-red-50 text-red-700 border border-red-200 rounded"
              >
                <ShieldAlert className="w-2.5 h-2.5 mr-0.5" /> Override
              </span>
            )}
          </div>
          <div className="text-xs text-slate-500 font-mono-tabular">
            {r.dispatchDate}
            {(r.linkedInvoiceNumbers?.length || r.invoiceNumber) && (
              <span className="text-sky-700">
                {' '}
                · Inv: {r.linkedInvoiceNumbers?.join(', ') || r.invoiceNumber}
              </span>
            )}
          </div>
        </div>
      ),
    },
    {
      key: 'party',
      header: 'Dealer / Customer',
      render: (r) => (
        <div>
          <div className="font-medium text-slate-900">
            {r.customerName || r.dealerName || 'Direct Dispatch'}
          </div>
          <div className="text-xs text-slate-500">
            {r.transporterName}
            {r.truckNumber ? (
              <>
                {' '}
                · <span className="font-mono-tabular">{r.truckNumber}</span>
              </>
            ) : null}
          </div>
        </div>
      ),
    },
    {
      key: 'units',
      header: 'EV Qty & Serials',
      render: (r) => {
        const lines = r.vehicles ?? [];
        return (
          <div>
            <div className="font-mono-tabular font-semibold text-slate-900">
              {r.quantity} EV(s){' '}
              {lines.length > 0 && (
                <span className="text-[11px] font-normal text-slate-500">
                  ({lines.map((l) => l.vlModelName || 'EV').filter((v, i, a) => a.indexOf(v) === i).slice(0, 2).join(', ')})
                </span>
              )}
            </div>
            <div className="text-[11px] text-slate-500 font-mono-tabular truncate max-w-[230px]">
              {r.chassisNumbers.length > 0 ? r.chassisNumbers.join(', ') : 'Pending serials'}
            </div>
          </div>
        );
      },
    },
    {
      key: 'ready',
      header: 'Billing Readiness',
      render: (r) => {
        const readiness = r.readinessStatus || computeDispatchReadiness(r);
        return (
          <div className="space-y-1">
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-md border whitespace-nowrap ${readinessBadgeClass(readiness)}`}
            >
              {readiness === 'READY FOR BILLING' ? (
                <CheckCircle2 className="w-3 h-3" />
              ) : readiness === 'INVOICED' ? (
                <ShieldCheck className="w-3 h-3" />
              ) : (
                <AlertTriangle className="w-3 h-3" />
              )}
              {readiness}
            </span>
            <div className="text-[10px] text-slate-500">
              Store: {r.storeVerified ? `Verified (${r.storeVerifiedBy || 'Store'})` : 'Pending Check'}
            </div>
          </div>
        );
      },
    },
    {
      key: 'st',
      header: 'Status',
      render: (r) => (
        <StatusBadge
          status={
            r.status === 'Delivered' || r.status === 'Completed' || r.status === 'Ready for Billing'
              ? 'accepted'
              : r.status === 'In Transit' || r.status === 'Approved'
                ? 'active'
                : 'pending'
          }
          label={r.status}
        />
      ),
    },
    {
      key: 'act',
      header: 'Actions',
      align: 'right',
      render: (r) => {
        const readiness = r.readinessStatus || computeDispatchReadiness(r);
        return (
          <div className="flex flex-wrap items-center justify-end gap-1">
            {canEdit && readiness !== 'INVOICED' && (
              <button
                type="button"
                onClick={() => openEdit(r)}
                title="Edit / Complete Serials"
                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-[#5B1026] border border-[#D4AF75]/80 bg-white rounded-md hover:bg-[#FAF5F0]"
              >
                <Edit3 className="w-3 h-3" /> Edit
              </button>
            )}
            {canVerify && readiness !== 'INVOICED' && (r.vehicles?.length ?? 0) > 0 && (
              <button
                type="button"
                onClick={() => openVerifyModal(r)}
                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-emerald-700 border border-emerald-300 bg-emerald-50/40 rounded-md hover:bg-emerald-50"
              >
                <ClipboardCheck className="w-3 h-3" /> Verify
              </button>
            )}
            {canEdit && readiness === 'READY FOR BILLING' && r.status !== 'In Transit' && r.status !== 'Delivered' && (
              <button
                type="button"
                onClick={() => void handleAdvanceStatus(r, 'In Transit')}
                className="px-2 py-1 text-xs font-medium text-sky-700 border border-sky-300 rounded-md hover:bg-sky-50"
              >
                Dispatch
              </button>
            )}
            {canEdit && r.status === 'In Transit' && (
              <button
                type="button"
                onClick={() => void handleAdvanceStatus(r, 'Delivered')}
                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-emerald-700 border border-emerald-300 rounded-md hover:bg-emerald-50"
              >
                <CheckCircle2 className="w-3 h-3" /> Delivered
              </button>
            )}
            {canPrint && (
              <>
                <button
                  type="button"
                  onClick={() => handlePrintChallan(r)}
                  className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-[#5B1026] border border-[#D4AF75] bg-[#FAF5F0] rounded-md hover:bg-[#F3E7D2]"
                >
                  <Printer className="w-3 h-3" /> Print
                </button>
                <button
                  type="button"
                  disabled={pdfBusy}
                  onClick={() => void handleDownloadChallanPdf(r)}
                  title="Download PDF"
                  className="inline-flex items-center p-1 text-[#5B1026] border border-[#D4AF75]/70 bg-white rounded-md hover:bg-[#FAF5F0] disabled:opacity-50"
                >
                  <FileDown className="w-3.5 h-3.5" />
                </button>
              </>
            )}
          </div>
        );
      },
    },
  ];

  // Table columns: Component Serial Inventory
  const compColumns: TableColumn<ComponentSerial>[] = [
    {
      key: 'type',
      header: 'Component',
      render: (c) => (
        <span className="px-2 py-0.5 text-xs font-semibold rounded bg-[#5B1026]/10 text-[#5B1026]">
          {c.componentType}
        </span>
      ),
    },
    {
      key: 'serial',
      header: 'Serial Number',
      render: (c) => <span className="font-mono-tabular font-semibold text-slate-900">{c.serialNumber}</span>,
    },
    {
      key: 'prod',
      header: 'Linked Product & Warehouse',
      render: (c) => (
        <div>
          <div className="text-xs font-medium text-slate-900">{c.productCode} · {c.productName}</div>
          <div className="text-[11px] text-slate-500">{c.warehouseName || c.warehouseId}</div>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Stock Status',
      render: (c) => (
        <span className={`inline-flex px-2 py-0.5 text-[11px] font-semibold rounded-md border ${serialStockBadgeClass(c.status)}`}>
          {c.status}
        </span>
      ),
    },
    {
      key: 'alloc',
      header: 'Challan / Chassis / Invoice',
      render: (c) => (
        <div className="text-xs font-mono-tabular text-slate-600">
          {c.allocatedDispatchNumber || c.allocatedChassisNumber || c.invoiceNumber ? (
            <>
              {c.allocatedDispatchNumber && <div>Challan: {c.allocatedDispatchNumber}</div>}
              {c.allocatedChassisNumber && <div>Chassis: {c.allocatedChassisNumber}</div>}
              {c.invoiceNumber && <div className="text-sky-700">Inv: {c.invoiceNumber}</div>}
            </>
          ) : (
            <span className="text-slate-400">In Free Stock</span>
          )}
        </div>
      ),
    },
    {
      key: 'act',
      header: 'Action',
      align: 'right',
      render: (c) =>
        canManageSerials && c.status !== 'ISSUED' && !c.invoiceId ? (
          <select
            value={c.status}
            onChange={(e) => void handleSerialStatusChange(c, e.target.value as ComponentSerialStatus)}
            className="text-xs border border-slate-300 rounded-md px-2 py-1 bg-white"
          >
            <option value="AVAILABLE">AVAILABLE</option>
            <option value="DAMAGED">DAMAGED</option>
            <option value="RETURNED">RETURNED</option>
            {c.status === 'RESERVED' && <option value="RESERVED">RESERVED</option>}
          </select>
        ) : (
          <span className="text-[11px] text-slate-400">Locked</span>
        ),
    },
  ];

  // Table columns: Serial Number History
  const histColumns: TableColumn<SerialHistoryEntry>[] = [
    {
      key: 'serial',
      header: 'Type & Serial',
      render: (h) => (
        <div>
          <div className="font-mono-tabular font-semibold text-slate-900">
            {h.componentType}: {h.serialNumber}
          </div>
          {h.chassisNumber && h.chassisNumber !== h.serialNumber && (
            <div className="text-[11px] text-slate-500 font-mono-tabular">Chassis: {h.chassisNumber}</div>
          )}
        </div>
      ),
    },
    {
      key: 'action',
      header: 'Action & Transition',
      render: (h) => (
        <div>
          <span
            className={`inline-flex items-center px-2 py-0.5 text-[11px] font-semibold rounded border ${
              h.isAdminOverride
                ? 'bg-red-50 text-red-700 border-red-200'
                : h.action === 'READY_FOR_BILLING' || h.action === 'INVOICED'
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-[#FAF5F0] text-[#5B1026] border-[#D4AF75]/70'
            }`}
          >
            {h.action}
          </span>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {h.previousStatus || '—'} → {h.nextStatus || '—'}
          </div>
        </div>
      ),
    },
    {
      key: 'ref',
      header: 'Reference',
      render: (h) => (
        <div className="text-xs font-mono-tabular">
          <div className="font-medium text-slate-800">{h.referenceNumber || '—'}</div>
          <div className="text-[11px] text-slate-500">{h.referenceType}</div>
        </div>
      ),
    },
    {
      key: 'remarks',
      header: 'Remarks / Audit Reason',
      render: (h) => (
        <div className="text-xs text-slate-700 max-w-xs">
          {h.remarks || '—'}
          {h.isAdminOverride && h.overrideReason && (
            <div className="text-[11px] text-red-700 font-medium mt-0.5">
              Override: {h.overrideReason}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'actor',
      header: 'Updated By',
      render: (h) => <span className="text-xs text-slate-600">{h.actorName}</span>,
    },
  ];

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#5B1026] to-[#801C3A] text-[#F5E7C4] flex items-center justify-center shadow-md border border-[#D4AF75]/60 shrink-0">
            <Truck className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-[#3B0818]">
              Dispatch Challan &amp; Serial Number Management
            </h1>
            <p className="text-xs text-slate-500">
              Unique Chassis, Motor, Controller, Battery &amp; Charger tracking · Store verification · Billing readiness gate · Real-time sync
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {canManageSerials && (
            <button
              type="button"
              onClick={() => {
                setCompForm({
                  warehouseId: warehouses[0]?.id || '',
                  productId: products[0]?.id || '',
                  componentType: 'Motor',
                  serialNumber: '',
                  grnNumber: '',
                  remarks: '',
                });
                setCompModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#5B1026] bg-[#FAF5F0] border border-[#D4AF75] rounded-xl hover:bg-[#F3E7D2]"
            >
              <Boxes className="w-3.5 h-3.5" /> Register Serial
            </button>
          )}
          {canExport && activeTab === 'challans' && (
            <button
              type="button"
              onClick={() =>
                exportToCsv(
                  'novan-dispatch-challans',
                  [
                    { key: 'dispatchNumber', label: 'Challan No' },
                    { key: 'dispatchDate', label: 'Date' },
                    { key: 'dealerName', label: 'Dealer' },
                    { key: 'customerName', label: 'Customer' },
                    { key: 'readinessStatus', label: 'Billing Readiness' },
                    { key: 'linkedInvoiceNumbers', label: 'Linked Invoices' },
                    { key: 'truckNumber', label: 'Truck' },
                    { key: 'quantity', label: 'Qty' },
                    { key: 'status', label: 'Status' },
                  ],
                  dispatches.map((d) => ({
                    ...d,
                    readinessStatus: d.readinessStatus || computeDispatchReadiness(d),
                    linkedInvoiceNumbers: d.linkedInvoiceNumbers?.join('; ') || d.invoiceNumber || '',
                  })) as unknown as Record<string, unknown>[],
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-xl hover:bg-slate-50"
            >
              <Download className="w-3.5 h-3.5" /> Export Excel/CSV
            </button>
          )}
          {canAdd && (
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#F5E7C4] bg-gradient-to-r from-[#5B1026] to-[#801C3A] hover:from-[#4A0D1E] hover:to-[#6E1731] border border-[#D4AF75]/60 rounded-xl shadow-md"
            >
              <Plus className="w-4 h-4" /> New Dispatch Challan
            </button>
          )}
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {[
          { label: 'Total Challans', val: kpis.total, tone: 'text-[#5B1026]', bg: 'from-white to-[#FAF5F0]' },
          { label: 'Pending Components', val: kpis.pendingChallans, tone: 'text-amber-700', bg: 'from-white to-amber-50/60' },
          { label: 'Ready for Billing', val: kpis.readyChallans, tone: 'text-emerald-700', bg: 'from-white to-emerald-50/60' },
          { label: 'Invoiced Challans', val: kpis.invoicedChallans, tone: 'text-sky-700', bg: 'from-white to-sky-50/60' },
          { label: 'Available Serials', val: `${kpis.availableComp}/${kpis.totalComp}`, tone: 'text-[#801C3A]', bg: 'from-white to-[#F7F5F6]' },
        ].map((card) => (
          <div
            key={card.label}
            className={`rounded-2xl border border-[#E5D5DA] bg-gradient-to-br ${card.bg} p-4 shadow-sm`}
          >
            <div className="text-[11px] font-medium text-slate-500">{card.label}</div>
            <div className={`text-2xl font-bold font-mono-tabular mt-1 ${card.tone}`}>{card.val}</div>
          </div>
        ))}
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 bg-white border border-[#E5D5DA] rounded-2xl p-1.5">
        {(
          [
            ['challans', 'Dispatch Challans', Truck],
            ['serial_stock', 'Component Serial Stock', Layers],
            ['history', 'Serial History', History],
            ['reports', 'Dispatch Reports (7)', BarChart3],
          ] as [DispatchTab, string, React.FC<{ className?: string }>][]
        ).map(([k, label, Icon]) => (
          <button
            key={k}
            type="button"
            onClick={() => setActiveTab(k)}
            className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl transition-all ${
              activeTab === k
                ? 'bg-gradient-to-r from-[#5B1026] to-[#801C3A] text-[#F5E7C4] shadow-sm'
                : 'text-[#5B1026] hover:bg-[#FAF5F0]'
            }`}
          >
            <Icon className="w-3.5 h-3.5" /> {label}
          </button>
        ))}
      </div>

      {/* Tab 1: Dispatch Challans */}
      {activeTab === 'challans' && (
        <DataTable
          data={dispatches}
          columns={challanColumns}
          keyExtractor={(r) => r.id}
          loading={loading}
          searchPlaceholder="Search challan no, invoice, dealer/customer, chassis, motor, controller, battery, charger..."
          searchFilter={(r, q) =>
            r.dispatchNumber.toLowerCase().includes(q) ||
            (r.invoiceNumber || '').toLowerCase().includes(q) ||
            (r.dealerName || '').toLowerCase().includes(q) ||
            (r.customerName || '').toLowerCase().includes(q) ||
            (r.truckNumber || '').toLowerCase().includes(q) ||
            r.chassisNumbers.some((c) => c.toLowerCase().includes(q)) ||
            (r.motorNumbers || []).some((c) => c.toLowerCase().includes(q)) ||
            (r.controllerNumbers || []).some((c) => c.toLowerCase().includes(q)) ||
            (r.batteryNumbers || []).some((c) => c.toLowerCase().includes(q)) ||
            (r.chargerNumbers || []).some((c) => c.toLowerCase().includes(q))
          }
        />
      )}

      {/* Tab 2: Component Serial Stock */}
      {activeTab === 'serial_stock' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-[#E5D5DA] rounded-xl p-3">
            <div className="flex flex-wrap gap-2">
              <select
                value={compFilterType}
                onChange={(e) => setCompFilterType(e.target.value as 'ALL' | ComponentSerialType)}
                className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="ALL">All Component Types</option>
                {COMPONENT_SERIAL_TYPES.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
              <select
                value={compFilterStatus}
                onChange={(e) => setCompFilterStatus(e.target.value as 'ALL' | ComponentSerialStatus)}
                className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="ALL">All Statuses</option>
                <option value="AVAILABLE">AVAILABLE</option>
                <option value="RESERVED">RESERVED</option>
                <option value="ISSUED">ISSUED</option>
                <option value="DAMAGED">DAMAGED</option>
                <option value="RETURNED">RETURNED</option>
              </select>
            </div>
            {canExport && (
              <button
                type="button"
                onClick={() =>
                  exportToCsv(
                    'novan-component-serials',
                    [
                      { key: 'componentType', label: 'Component' },
                      { key: 'serialNumber', label: 'Serial No' },
                      { key: 'productCode', label: 'Product Code' },
                      { key: 'productName', label: 'Product' },
                      { key: 'status', label: 'Status' },
                      { key: 'allocatedDispatchNumber', label: 'Challan No' },
                      { key: 'allocatedChassisNumber', label: 'Chassis No' },
                      { key: 'invoiceNumber', label: 'Invoice No' },
                      { key: 'warehouseName', label: 'Warehouse' },
                    ],
                    filteredComponentSerials as unknown as Record<string, unknown>[],
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                <Download className="w-3.5 h-3.5" /> Export CSV
              </button>
            )}
          </div>
          <DataTable
            data={filteredComponentSerials}
            columns={compColumns}
            keyExtractor={(c) => c.id}
            loading={loading}
            searchPlaceholder="Search serial number, product, challan, chassis, invoice..."
            searchFilter={(c, q) =>
              c.serialNumber.toLowerCase().includes(q) ||
              c.productCode.toLowerCase().includes(q) ||
              c.productName.toLowerCase().includes(q) ||
              (c.allocatedDispatchNumber || '').toLowerCase().includes(q) ||
              (c.allocatedChassisNumber || '').toLowerCase().includes(q) ||
              (c.invoiceNumber || '').toLowerCase().includes(q)
            }
          />
        </div>
      )}

      {/* Tab 3: Serial Number History */}
      {activeTab === 'history' && (
        <DataTable
          data={serialHistory}
          columns={histColumns}
          keyExtractor={(h) => h.id}
          loading={loading}
          searchPlaceholder="Search serial, chassis, challan, invoice, action, actor..."
          searchFilter={(h, q) =>
            h.serialNumber.toLowerCase().includes(q) ||
            (h.chassisNumber || '').toLowerCase().includes(q) ||
            (h.referenceNumber || '').toLowerCase().includes(q) ||
            h.action.toLowerCase().includes(q) ||
            h.actorName.toLowerCase().includes(q) ||
            (h.remarks || '').toLowerCase().includes(q)
          }
        />
      )}

      {/* Tab 4: 7 Dispatch Reports */}
      {activeTab === 'reports' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 bg-white border border-[#E5D5DA] rounded-xl p-3">
            <div className="flex flex-wrap gap-1.5">
              {DISPATCH_REPORT_META.map((m) => (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => setReportKey(m.key)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg ${
                    reportKey === m.key
                      ? 'bg-[#5B1026] text-[#F5E7C4]'
                      : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              {canExport && (
                <button
                  type="button"
                  onClick={() =>
                    exportToCsv(
                      `novan-${activeReport.key}`,
                      activeReport.columns.map((c) => ({ key: c.key, label: c.label })),
                      activeReport.rows as unknown as Record<string, unknown>[],
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                >
                  <Download className="w-3.5 h-3.5" /> CSV
                </button>
              )}
              {canPrint && (
                <>
                  <button
                    type="button"
                    onClick={() => openPrintPreview(buildActiveReportDoc())}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#5B1026] bg-[#FAF5F0] border border-[#D4AF75] rounded-lg hover:bg-[#F3E7D2]"
                  >
                    <Eye className="w-3.5 h-3.5" /> Print Preview
                  </button>
                  <button
                    type="button"
                    disabled={pdfBusy}
                    onClick={async () => {
                      setPdfBusy(true);
                      try {
                        const res = await generateDocumentPdf(buildActiveReportDoc(), company);
                        if (res.ok) onNotify('success', `Downloaded ${res.filename}`);
                        else onNotify('error', res.error || 'PDF generation failed.');
                      } finally {
                        setPdfBusy(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#F5E7C4] bg-[#5B1026] hover:bg-[#801C3A] rounded-lg disabled:opacity-60"
                  >
                    <FileDown className="w-3.5 h-3.5" /> PDF
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="bg-white border border-[#E5D5DA] rounded-2xl p-4 space-y-3">
            <div>
              <h2 className="text-base font-bold text-[#3B0818]">{activeReport.title}</h2>
              <p className="text-xs text-slate-500">{activeReport.summary}</p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[#FAF6F7] border-y border-[#E5D5DA] text-[#5B1026]">
                  <tr>
                    {activeReport.columns.map((c) => (
                      <th
                        key={c.key}
                        className={`p-2 font-semibold whitespace-nowrap ${
                          c.align === 'right' ? 'text-right' : c.align === 'center' ? 'text-center' : 'text-left'
                        }`}
                      >
                        {c.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {activeReport.rows.length === 0 ? (
                    <tr>
                      <td colSpan={activeReport.columns.length} className="p-8 text-center text-slate-400">
                        No records found for this report.
                      </td>
                    </tr>
                  ) : (
                    activeReport.rows.map((row, idx) => (
                      <tr key={idx} className="hover:bg-slate-50">
                        {activeReport.columns.map((c) => (
                          <td
                            key={c.key}
                            className={`p-2 ${c.mono ? 'font-mono-tabular' : ''} ${
                              c.align === 'right' ? 'text-right' : c.align === 'center' ? 'text-center' : 'text-left'
                            }`}
                          >
                            {row[c.key] ?? '—'}
                          </td>
                        ))}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Searchable Datalists for component serials */}
      {COMPONENT_SERIAL_TYPES.map((type) => (
        <datalist key={type} id={`novan-serials-${type.toLowerCase()}`}>
          {availableSerialsByType[type].map((cs) => (
            <option key={cs.id} value={cs.serialNumber}>
              {cs.productCode} · {cs.status}
            </option>
          ))}
        </datalist>
      ))}

      {/* Create / Edit Dispatch Challan Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={
          editingDispatch
            ? `Edit Dispatch Challan · ${editingDispatch.dispatchNumber}`
            : 'Create Dispatch Challan & Assign Serials'
        }
        maxWidthClass="max-w-5xl"
      >
        <form onSubmit={handleSaveChallan} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Challan Number *</label>
              <input
                type="text"
                required
                disabled={Boolean(editingDispatch)}
                value={form.dispatchNumber}
                onChange={(e) => setForm({ ...form, dispatchNumber: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular uppercase disabled:bg-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Dispatch Date *</label>
              <input
                type="date"
                required
                value={form.dispatchDate}
                onChange={(e) => setForm({ ...form, dispatchDate: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Source Warehouse *</label>
              <select
                required
                value={form.warehouseId}
                onChange={(e) => setForm({ ...form, warehouseId: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="">Select</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} · {w.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Challan Status</label>
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value as DispatchRecord['status'] })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="Draft">Draft</option>
                <option value="Pending Component Details">Pending Component Details</option>
                <option value="Planned">Planned</option>
                <option value="Completed">Completed (Requires all 5 serials)</option>
                <option value="Ready for Billing">Ready for Billing</option>
                <option value="Approved">Approved</option>
                <option value="In Transit">In Transit</option>
                <option value="Delivered">Delivered</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Buyer Type</label>
              <select
                value={form.partyType}
                onChange={(e) => setForm({ ...form, partyType: e.target.value as 'Dealer' | 'Customer' })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="Dealer">Dealer</option>
                <option value="Customer">Customer</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {form.partyType === 'Dealer' ? 'Dealer Name *' : 'Customer Name *'}
              </label>
              {form.partyType === 'Dealer' ? (
                <select
                  value={form.dealerId}
                  onChange={(e) => setForm({ ...form, dealerId: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                >
                  <option value="">Direct / Unassigned</option>
                  {dealers.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code} · {d.name}
                    </option>
                  ))}
                </select>
              ) : (
                <select
                  value={form.customerId}
                  onChange={(e) => setForm({ ...form, customerId: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                >
                  <option value="">Walk-in Customer</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} · {c.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Transporter</label>
              <select
                value={form.transporterId}
                onChange={(e) => {
                  const t = transporters.find((x) => x.id === e.target.value);
                  setForm({
                    ...form,
                    transporterId: e.target.value,
                    truckNumber: t?.vehicleNumbers.split(',')[0]?.trim() || form.truckNumber,
                    driverName: t?.driverName || form.driverName,
                  });
                }}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="">Self Fleet</option>
                {transporters.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Truck / Vehicle No.</label>
              <input
                type="text"
                value={form.truckNumber}
                onChange={(e) => setForm({ ...form, truckNumber: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular uppercase"
                placeholder="WB-01-XX-0000"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Driver Name</label>
              <input
                type="text"
                value={form.driverName}
                onChange={(e) => setForm({ ...form, driverName: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">LR / Bilty No.</label>
              <input
                type="text"
                value={form.lrNumber}
                onChange={(e) => setForm({ ...form, lrNumber: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular uppercase"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Challan Remarks</label>
              <input
                type="text"
                value={form.remarks}
                onChange={(e) => setForm({ ...form, remarks: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                placeholder="Dispatch / loading instructions..."
              />
            </div>
          </div>

          {/* Vehicle-wise Serial Number Lines */}
          <div className="border border-[#E5D5DA] rounded-2xl overflow-hidden">
            <div className="bg-[#FAF5F0] px-4 py-2.5 border-b border-[#E5D5DA] flex items-center justify-between">
              <div>
                <div className="text-xs font-bold text-[#3B0818]">
                  Vehicle-wise Serial Number Details ({form.vehicles.length} Vehicle Row{form.vehicles.length > 1 ? 's' : ''})
                </div>
                <div className="text-[11px] text-slate-500">
                  Every Chassis, Motor, Controller, Battery &amp; Charger serial must be unique. Type to search available stock.
                </div>
              </div>
              <button
                type="button"
                onClick={() => setForm((f) => ({ ...f, vehicles: [...f.vehicles, blankVehicleLine()] }))}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#5B1026] bg-white border border-[#D4AF75] rounded-lg hover:bg-[#F3E7D2]"
              >
                <Plus className="w-3.5 h-3.5" /> Add Vehicle
              </button>
            </div>

            <div className="divide-y divide-[#E5D5DA] max-h-[45vh] overflow-y-auto">
              {form.vehicles.map((line, idx) => {
                const readiness = evaluateVehicleReadiness(line, {
                  dispatchCompleted: isDispatchCompletedStatus(form.status),
                  requireStoreVerification: true,
                  adminOverride: isAdmin && adminOverride,
                });
                return (
                  <div key={line.lineId} className="p-3.5 space-y-2.5 bg-white">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-[#5B1026] text-[#F5E7C4] text-[11px] font-bold">
                          {idx + 1}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-md border ${readinessBadgeClass(readiness.status)}`}
                        >
                          {readiness.ready ? <CheckCircle2 className="w-3 h-3" /> : <AlertTriangle className="w-3 h-3" />}
                          {readiness.status}
                        </span>
                        {!readiness.ready && readiness.missingFields.length > 0 && (
                          <span className="text-[11px] text-amber-700">
                            Pending: {readiness.missingFields.join(', ')}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <select
                          value=""
                          onChange={(e) => {
                            if (e.target.value) handleApplyVehicleSerialPreset(idx, e.target.value);
                          }}
                          className="text-[11px] border border-slate-300 rounded px-2 py-1 bg-slate-50 max-w-[200px]"
                        >
                          <option value="">Auto-fill from Assembled EV...</option>
                          {vehicleSerials
                            .filter((vs) => !vs.invoiceNumber)
                            .map((vs) => (
                              <option key={vs.id} value={vs.id}>
                                {vs.chassisNumber} ({vs.vehicleModel})
                              </option>
                            ))}
                        </select>
                        {form.vehicles.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setForm((f) => ({
                                ...f,
                                vehicles: f.vehicles.filter((_, i) => i !== idx),
                              }))
                            }
                            className="p-1 text-slate-400 hover:text-red-600"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 text-xs">
                      <div>
                        <label className="block font-medium text-slate-600 mb-0.5">Vehicle Model (VL Model) *</label>
                        <select
                          value={line.vlModelId}
                          onChange={(e) => {
                            const m = vlModels.find((x) => x.id === e.target.value);
                            updateVehicleLine(idx, {
                              vlModelId: m?.id || '',
                              vlModelCode: m?.modelCode || '',
                              vlModelName: m?.modelName || '',
                            });
                          }}
                          className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                        >
                          <option value="">Select VL Model</option>
                          {vlModels.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.modelCode} · {m.modelName}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block font-medium text-slate-600 mb-0.5">Vehicle Colour *</label>
                        <select
                          value={line.colourId}
                          onChange={(e) => {
                            const c = colours.find((x) => x.id === e.target.value);
                            updateVehicleLine(idx, {
                              colourId: c?.id || '',
                              colourCode: c?.colourCode || '',
                              colourName: c?.colourName || '',
                            });
                          }}
                          className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                        >
                          <option value="">Select Colour</option>
                          {colours.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.colourCode} · {c.colourName}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block font-medium text-slate-600 mb-0.5">Finished Product (Stock Link)</label>
                        <select
                          value={line.productId || ''}
                          onChange={(e) => {
                            const p = products.find((x) => x.id === e.target.value);
                            updateVehicleLine(idx, {
                              productId: p?.id || '',
                              productCode: p?.productCode || '',
                              productName: p?.name || '',
                            });
                          }}
                          className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                        >
                          <option value="">Select Product (Optional)</option>
                          {products.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.productCode} · {p.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block font-medium text-slate-600 mb-0.5">Quantity</label>
                        <input
                          type="number"
                          min={1}
                          value={line.quantity}
                          onChange={(e) => updateVehicleLine(idx, { quantity: Math.max(1, Number(e.target.value) || 1) })}
                          className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg font-mono-tabular"
                        />
                      </div>

                      <div>
                        <label className="block font-medium text-slate-600 mb-0.5">Chassis Number *</label>
                        <input
                          type="text"
                          list="novan-serials-chassis"
                          value={line.chassisNumber}
                          onChange={(e) => updateVehicleLine(idx, { chassisNumber: e.target.value })}
                          placeholder="Search / enter chassis"
                          className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg font-mono-tabular uppercase"
                        />
                      </div>
                      <div>
                        <label className="block font-medium text-slate-600 mb-0.5">Motor Number *</label>
                        <input
                          type="text"
                          list="novan-serials-motor"
                          value={line.motorNumber}
                          onChange={(e) => updateVehicleLine(idx, { motorNumber: e.target.value })}
                          placeholder="Search / enter motor"
                          className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg font-mono-tabular uppercase"
                        />
                      </div>
                      <div>
                        <label className="block font-medium text-slate-600 mb-0.5">Controller Number *</label>
                        <input
                          type="text"
                          list="novan-serials-controller"
                          value={line.controllerNumber}
                          onChange={(e) => updateVehicleLine(idx, { controllerNumber: e.target.value })}
                          placeholder="Search / enter controller"
                          className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg font-mono-tabular uppercase"
                        />
                      </div>
                      <div>
                        <label className="block font-medium text-slate-600 mb-0.5">Battery Number *</label>
                        <input
                          type="text"
                          list="novan-serials-battery"
                          value={line.batteryNumber}
                          onChange={(e) => updateVehicleLine(idx, { batteryNumber: e.target.value })}
                          placeholder="Search / enter battery"
                          className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg font-mono-tabular uppercase"
                        />
                      </div>

                      <div>
                        <label className="block font-medium text-slate-600 mb-0.5">Charger Number *</label>
                        <input
                          type="text"
                          list="novan-serials-charger"
                          value={line.chargerNumber}
                          onChange={(e) => updateVehicleLine(idx, { chargerNumber: e.target.value })}
                          placeholder="Search / enter charger"
                          className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg font-mono-tabular uppercase"
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <label className="block font-medium text-slate-600 mb-0.5">Vehicle Remarks</label>
                        <input
                          type="text"
                          value={line.remarks || ''}
                          onChange={(e) => updateVehicleLine(idx, { remarks: e.target.value })}
                          placeholder="Condition, accessories, inspection notes..."
                          className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Live Validation Feedback */}
          {liveValidation && (liveValidation.errors.length > 0 || liveValidation.warnings.length > 0) && (
            <div className="space-y-2">
              {liveValidation.errors.length > 0 && (
                <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800 space-y-1">
                  <div className="font-bold flex items-center gap-1.5">
                    <ShieldAlert className="w-4 h-4" /> Validation Blocked ({liveValidation.errors.length})
                  </div>
                  <ul className="list-disc pl-5 space-y-0.5">
                    {liveValidation.errors.slice(0, 6).map((err, i) => (
                      <li key={i}>{err}</li>
                    ))}
                  </ul>
                </div>
              )}
              {liveValidation.warnings.length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 space-y-1">
                  <div className="font-semibold flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4" /> Notices ({liveValidation.warnings.length})
                  </div>
                  <ul className="list-disc pl-5 space-y-0.5">
                    {liveValidation.warnings.slice(0, 4).map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {/* Master Admin Override Panel */}
          {isAdmin && (
            <div className="rounded-xl border border-[#D4AF75] bg-[#FAF5F0] p-3 space-y-2">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#5B1026] cursor-pointer">
                <input
                  type="checkbox"
                  checked={adminOverride}
                  onChange={(e) => setAdminOverride(e.target.checked)}
                />
                <ShieldAlert className="w-4 h-4 text-red-700" />
                Master Admin Override (Mandatory audit reason logged permanently)
              </label>
              {adminOverride && (
                <textarea
                  required
                  rows={2}
                  value={overrideReason}
                  onChange={(e) => setOverrideReason(e.target.value)}
                  placeholder="Enter mandatory justification for overriding serial/verification checks..."
                  className="w-full px-3 py-2 text-xs border border-[#D4AF75] rounded-lg bg-white"
                />
              )}
            </div>
          )}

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
              disabled={saving || Boolean(liveValidation && !liveValidation.ok)}
              className="px-5 py-2 text-sm font-semibold text-[#F5E7C4] bg-gradient-to-r from-[#5B1026] to-[#801C3A] hover:from-[#4A0D1E] hover:to-[#6E1731] rounded-lg disabled:opacity-50"
            >
              {saving ? 'Saving...' : editingDispatch ? 'Update Dispatch Challan' : 'Save Dispatch Challan'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Store Verification Modal */}
      <Modal
        open={Boolean(verifyTarget)}
        onClose={() => setVerifyTarget(null)}
        title={`Store Verification · ${verifyTarget?.dispatchNumber ?? ''}`}
        maxWidthClass="max-w-3xl"
      >
        {verifyTarget && (
          <div className="space-y-4">
            <p className="text-xs text-slate-600">
              Confirm physical component availability and serial numbers. Verified lines move component stock from{' '}
              <strong>RESERVED</strong> to <strong>ISSUED</strong> and mark vehicles <strong>READY FOR BILLING</strong>.
            </p>
            <div className="space-y-2 max-h-[50vh] overflow-y-auto">
              {(verifyTarget.vehicles ?? []).map((line, idx) => {
                const baseCheck = evaluateVehicleReadiness(line);
                const checked = verifiedLineIds.includes(line.lineId);
                const canCheck = baseCheck.ready;
                return (
                  <label
                    key={line.lineId}
                    className={`flex items-start gap-3 p-3 rounded-xl border text-xs cursor-pointer ${
                      checked
                        ? 'border-emerald-300 bg-emerald-50/50'
                        : canCheck
                          ? 'border-slate-200 bg-white'
                          : 'border-amber-200 bg-amber-50/40 cursor-not-allowed'
                    }`}
                  >
                    <input
                      type="checkbox"
                      disabled={!canCheck}
                      checked={checked}
                      onChange={(e) =>
                        setVerifiedLineIds((prev) =>
                          e.target.checked
                            ? [...prev, line.lineId]
                            : prev.filter((id) => id !== line.lineId),
                        )
                      }
                      className="mt-0.5"
                    />
                    <div className="flex-1 space-y-1">
                      <div className="font-semibold text-slate-900">
                        #{idx + 1} · {line.vlModelName || 'Missing Model'} ({line.colourName || 'Missing Colour'})
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-0.5 font-mono-tabular text-[11px] text-slate-600">
                        <div>Chassis: {line.chassisNumber || 'MISSING'}</div>
                        <div>Motor: {line.motorNumber || 'MISSING'}</div>
                        <div>Controller: {line.controllerNumber || 'MISSING'}</div>
                        <div>Battery: {line.batteryNumber || 'MISSING'}</div>
                        <div>Charger: {line.chargerNumber || 'MISSING'}</div>
                      </div>
                      {!canCheck && (
                        <div className="text-[11px] text-amber-800 font-medium">
                          Cannot verify — missing: {baseCheck.missingFields.join(', ')}
                        </div>
                      )}
                    </div>
                  </label>
                );
              })}
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Store Verification Remarks</label>
              <textarea
                rows={2}
                value={storeNotes}
                onChange={(e) => setStoreNotes(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                placeholder="Physical serial inspection notes..."
              />
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setVerifyTarget(null)}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={verifying}
                onClick={() => void handleConfirmVerify()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg disabled:opacity-60"
              >
                <ClipboardCheck className="w-4 h-4" />
                {verifying ? 'Verifying...' : 'Confirm Store Verification'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Register Component Serial Modal */}
      <Modal
        open={compModalOpen}
        onClose={() => setCompModalOpen(false)}
        title="Register Component Serial Number"
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleRegisterSerial} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Component Type *</label>
              <select
                value={compForm.componentType}
                onChange={(e) => setCompForm({ ...compForm, componentType: e.target.value as ComponentSerialType })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                {COMPONENT_SERIAL_TYPES.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Warehouse *</label>
              <select
                required
                value={compForm.warehouseId}
                onChange={(e) => setCompForm({ ...compForm, warehouseId: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="">Select</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>{w.code} · {w.name}</option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Linked Product *</label>
            <select
              required
              value={compForm.productId}
              onChange={(e) => setCompForm({ ...compForm, productId: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            >
              <option value="">Select</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>{p.productCode} · {p.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Unique Serial Number *</label>
            <input
              type="text"
              required
              value={compForm.serialNumber}
              onChange={(e) => setCompForm({ ...compForm, serialNumber: e.target.value })}
              placeholder="e.g. MTR-2026-0001"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular uppercase"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">GRN / Reference No.</label>
            <input
              type="text"
              value={compForm.grnNumber}
              onChange={(e) => setCompForm({ ...compForm, grnNumber: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Remarks</label>
            <input
              type="text"
              value={compForm.remarks}
              onChange={(e) => setCompForm({ ...compForm, remarks: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setCompModalOpen(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={compSaving}
              className="px-4 py-2 text-sm font-semibold text-[#F5E7C4] bg-[#5B1026] hover:bg-[#801C3A] rounded-lg disabled:opacity-60"
            >
              {compSaving ? 'Registering...' : 'Register Serial'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
