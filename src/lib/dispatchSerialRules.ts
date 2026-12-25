import type {
  ComponentSerial,
  ComponentSerialType,
  DispatchReadinessStatus,
  DispatchRecord,
  DispatchVehicleLine,
  SalesInvoice,
  VehicleSerial,
} from '../types/erp.ts';

export const COMPONENT_SERIAL_TYPES: ComponentSerialType[] = [
  'Chassis',
  'Motor',
  'Controller',
  'Battery',
  'Charger',
];

export type DispatchReportKey =
  | 'pending_challans'
  | 'completed_challans'
  | 'pending_components'
  | 'ready_for_billing'
  | 'invoiced_vehicles'
  | 'chassis_tracking'
  | 'component_tracking';

export interface DispatchReportSpec {
  key: DispatchReportKey;
  title: string;
  shortLabel: string;
  columns: { key: string; label: string; align?: 'left' | 'right' | 'center'; mono?: boolean }[];
  rows: Record<string, string | number>[];
  summary: string;
}

export const DISPATCH_REPORT_META: { key: DispatchReportKey; label: string }[] = [
  { key: 'pending_challans', label: 'Pending Dispatch Challans' },
  { key: 'completed_challans', label: 'Completed Dispatch Challans' },
  { key: 'pending_components', label: 'Pending Component Details' },
  { key: 'ready_for_billing', label: 'Ready for Billing' },
  { key: 'invoiced_vehicles', label: 'Invoiced Vehicles' },
  { key: 'chassis_tracking', label: 'Chassis-wise Tracking' },
  { key: 'component_tracking', label: 'Motor/Ctrl/Bat/Chg Tracking' },
];

export function normalizeSerial(value: string | undefined | null): string {
  return (value ?? '').replace(/\s+/g, ' ').trim().toUpperCase();
}

export function isValidSerialFormat(value: string): boolean {
  const norm = normalizeSerial(value);
  if (norm.length < 3 || norm.length > 64) return false;
  return /^[A-Z0-9][A-Z0-9\-_/.]*$/.test(norm);
}

export interface VehicleReadinessResult {
  ready: boolean;
  status: 'READY FOR BILLING' | 'PENDING COMPONENT DETAILS';
  missingFields: string[];
}

/**
 * Evaluates whether a single dispatch vehicle line has all mandatory fields and
 * completion verification needed to become READY FOR BILLING.
 */
export function evaluateVehicleReadiness(
  line: Partial<DispatchVehicleLine>,
  options?: {
    dispatchCompleted?: boolean;
    requireStoreVerification?: boolean;
    adminOverride?: boolean;
  },
): VehicleReadinessResult {
  const missingFields: string[] = [];

  if (!line.vlModelName?.trim() && !line.vlModelId?.trim()) {
    missingFields.push('Vehicle Model (VL Model)');
  }
  if (!line.colourName?.trim() && !line.colourId?.trim()) {
    missingFields.push('Vehicle Colour');
  }
  if (!normalizeSerial(line.chassisNumber)) {
    missingFields.push('Chassis Number');
  }
  if (!normalizeSerial(line.motorNumber)) {
    missingFields.push('Motor Number');
  }
  if (!normalizeSerial(line.controllerNumber)) {
    missingFields.push('Controller Number');
  }
  if (!normalizeSerial(line.batteryNumber)) {
    missingFields.push('Battery Number');
  }
  if (!normalizeSerial(line.chargerNumber)) {
    missingFields.push('Charger Number');
  }

  const componentsComplete = missingFields.length === 0;
  const storeVerifiedOk = options?.requireStoreVerification
    ? Boolean(line.verifiedByStore) || Boolean(options?.adminOverride)
    : true;
  const challanDone =
    options?.dispatchCompleted === undefined
      ? true
      : Boolean(options.dispatchCompleted) || Boolean(options?.adminOverride);

  if (!storeVerifiedOk) {
    missingFields.push('Store Verification');
  }
  if (!challanDone) {
    missingFields.push('Dispatch Challan Completion');
  }

  const ready = (componentsComplete && storeVerifiedOk && challanDone) || (
    Boolean(options?.adminOverride) && componentsComplete
  );

  return {
    ready,
    status: ready ? 'READY FOR BILLING' : 'PENDING COMPONENT DETAILS',
    missingFields,
  };
}

export function isDispatchCompletedStatus(status: DispatchRecord['status']): boolean {
  return (
    status === 'Completed' ||
    status === 'Ready for Billing' ||
    status === 'Approved' ||
    status === 'In Transit' ||
    status === 'Delivered'
  );
}

export function computeDispatchReadiness(
  dispatch: Pick<
    DispatchRecord,
    'vehicles' | 'status' | 'storeVerified' | 'challanCompleted' | 'adminOverride' | 'invoiceId' | 'linkedInvoiceIds'
  >,
): DispatchReadinessStatus {
  const lines = dispatch.vehicles ?? [];
  if (lines.length === 0) {
    return dispatch.invoiceId || (dispatch.linkedInvoiceIds?.length ?? 0) > 0
      ? 'INVOICED'
      : 'PENDING COMPONENT DETAILS';
  }

  const invoicedCount = lines.filter((l) => l.readyStatus === 'INVOICED' || Boolean(l.invoiceId)).length;
  if (invoicedCount === lines.length) return 'INVOICED';
  if (invoicedCount > 0) return 'PARTIALLY INVOICED';

  const challanDone = Boolean(dispatch.challanCompleted) || isDispatchCompletedStatus(dispatch.status);
  const allReady = lines.every((l) => {
    if (l.readyStatus === 'READY FOR BILLING') return true;
    return evaluateVehicleReadiness(l, {
      dispatchCompleted: challanDone,
      requireStoreVerification: true,
      adminOverride: Boolean(dispatch.adminOverride),
    }).ready;
  });

  return allReady ? 'READY FOR BILLING' : 'PENDING COMPONENT DETAILS';
}

export interface DispatchValidationResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
  componentMissing: boolean;
}

/**
 * Validates uniqueness, serial formats, inventory availability, and mandatory
 * components for every vehicle line on a Dispatch Challan.
 */
export function validateDispatchVehicles(
  vehicles: DispatchVehicleLine[],
  existingDispatches: DispatchRecord[],
  existingVehicleSerials: VehicleSerial[],
  componentSerials: ComponentSerial[],
  options?: {
    currentDispatchId?: string;
    requireCompleteComponents?: boolean;
    adminOverride?: boolean;
    overrideReason?: string;
  },
): DispatchValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  let componentMissing = false;

  if (vehicles.length === 0) {
    errors.push('Add at least one vehicle with serial details to the Dispatch Challan.');
    return { ok: false, errors, warnings, componentMissing: true };
  }

  if (options?.adminOverride && !(options.overrideReason || '').trim()) {
    errors.push('Mandatory Admin Override reason is required when overriding validation checks.');
  }

  const fields: { key: keyof DispatchVehicleLine; type: ComponentSerialType; label: string }[] = [
    { key: 'chassisNumber', type: 'Chassis', label: 'Chassis Number' },
    { key: 'motorNumber', type: 'Motor', label: 'Motor Number' },
    { key: 'controllerNumber', type: 'Controller', label: 'Controller Number' },
    { key: 'batteryNumber', type: 'Battery', label: 'Battery Number' },
    { key: 'chargerNumber', type: 'Charger', label: 'Charger Number' },
  ];

  // Track intra-challan duplicates
  const seenInChallan = new Map<ComponentSerialType, Map<string, number>>();
  for (const f of fields) {
    seenInChallan.set(f.type, new Map());
  }

  // Build lookup of serials used on OTHER dispatches
  const otherDispatches = existingDispatches.filter((d) => d.id !== options?.currentDispatchId);
  const usedInOtherDispatch = new Map<ComponentSerialType, Map<string, string>>();
  for (const f of fields) {
    usedInOtherDispatch.set(f.type, new Map());
  }
  for (const d of otherDispatches) {
    const dLines = d.vehicles ?? [];
    for (const ln of dLines) {
      for (const f of fields) {
        const val = normalizeSerial(String(ln[f.key] ?? ''));
        if (val) usedInOtherDispatch.get(f.type)!.set(val, d.dispatchNumber);
      }
    }
    // Also index legacy chassisNumbers array
    for (const ch of d.chassisNumbers ?? []) {
      const val = normalizeSerial(ch);
      if (val && !usedInOtherDispatch.get('Chassis')!.has(val)) {
        usedInOtherDispatch.get('Chassis')!.set(val, d.dispatchNumber);
      }
    }
  }

  // Build component inventory lookup
  const compMap = new Map<string, ComponentSerial>();
  for (const cs of componentSerials) {
    compMap.set(`${cs.componentType}::${normalizeSerial(cs.serialNumber)}`, cs);
  }

  vehicles.forEach((v, idx) => {
    const rowLabel = `Vehicle #${idx + 1}`;
    const qty = Number(v.quantity) || 1;
    if (qty < 1) {
      errors.push(`${rowLabel}: Quantity must be at least 1.`);
    }

    if (!v.vlModelName?.trim() && !v.vlModelId?.trim()) {
      componentMissing = true;
      const msg = `${rowLabel}: Vehicle Model (VL Model) is missing.`;
      if (options?.requireCompleteComponents && !options?.adminOverride) {
        errors.push(msg);
      } else {
        warnings.push(msg);
      }
    }
    if (!v.colourName?.trim() && !v.colourId?.trim()) {
      componentMissing = true;
      const msg = `${rowLabel}: Vehicle Colour is missing.`;
      if (options?.requireCompleteComponents && !options?.adminOverride) {
        errors.push(msg);
      } else {
        warnings.push(msg);
      }
    }

    for (const f of fields) {
      const val = normalizeSerial(String(v[f.key] ?? ''));
      if (!val) {
        componentMissing = true;
        const msg = `${rowLabel}: ${f.label} is missing.`;
        if (options?.requireCompleteComponents && !options?.adminOverride) {
          errors.push(msg);
        } else {
          warnings.push(msg);
        }
        continue;
      }

      if (!isValidSerialFormat(val)) {
        errors.push(`${rowLabel}: ${f.label} "${val}" has invalid characters or length (3–64 chars).`);
        continue;
      }

      // Intra-challan uniqueness (always enforced — never allow duplicate serials in same challan)
      const seenMap = seenInChallan.get(f.type)!;
      if (seenMap.has(val)) {
        errors.push(
          `${rowLabel}: Duplicate ${f.label} "${val}" (already entered on Vehicle #${seenMap.get(val)}).`,
        );
      } else {
        seenMap.set(val, idx + 1);
      }

      // Cross-challan uniqueness (always enforced unless Admin override)
      const otherDispNo = usedInOtherDispatch.get(f.type)!.get(val);
      if (otherDispNo) {
        const msg = `${rowLabel}: ${f.label} "${val}" is already assigned to Dispatch Challan ${otherDispNo}.`;
        if (!options?.adminOverride) {
          errors.push(msg);
        } else {
          warnings.push(`OVERRIDE: ${msg}`);
        }
      }

      // Check existing vehicle_serials master uniqueness (when not linked to the exact same record)
      const conflictingVeh = existingVehicleSerials.find((vs) => {
        if (v.vehicleSerialId && vs.id === v.vehicleSerialId) return false;
        if (options?.currentDispatchId && vs.dispatchId === options.currentDispatchId) return false;
        const existingVal =
          f.type === 'Chassis'
            ? normalizeSerial(vs.chassisNumber)
            : f.type === 'Motor'
              ? normalizeSerial(vs.motorNumber)
              : f.type === 'Controller'
                ? normalizeSerial(vs.controllerNumber)
                : f.type === 'Battery'
                  ? normalizeSerial(vs.batteryNumber)
                  : normalizeSerial(vs.chargerNumber);
        return existingVal === val;
      });
      if (conflictingVeh) {
        const msg = `${rowLabel}: ${f.label} "${val}" already exists on vehicle record ${conflictingVeh.chassisNumber}${
          conflictingVeh.invoiceNumber ? ` (Invoiced: ${conflictingVeh.invoiceNumber})` : ''
        }.`;
        if (!options?.adminOverride) {
          errors.push(msg);
        } else {
          warnings.push(`OVERRIDE: ${msg}`);
        }
      }

      // Check component_serials inventory availability
      const compRec = compMap.get(`${f.type}::${val}`);
      if (compRec) {
        const sameChallan =
          Boolean(options?.currentDispatchId) && compRec.allocatedDispatchId === options?.currentDispatchId;
        if (compRec.status === 'DAMAGED') {
          errors.push(`${rowLabel}: ${f.label} "${val}" is marked DAMAGED in inventory and cannot be dispatched.`);
        } else if (compRec.status === 'ISSUED' && !sameChallan) {
          const msg = `${rowLabel}: ${f.label} "${val}" is already ISSUED${
            compRec.allocatedDispatchNumber ? ` (${compRec.allocatedDispatchNumber})` : ''
          }.`;
          if (!options?.adminOverride) {
            errors.push(msg);
          } else {
            warnings.push(`OVERRIDE: ${msg}`);
          }
        } else if (compRec.status === 'RESERVED' && !sameChallan) {
          const msg = `${rowLabel}: ${f.label} "${val}" is already RESERVED${
            compRec.allocatedDispatchNumber ? ` for ${compRec.allocatedDispatchNumber}` : ''
          }.`;
          if (!options?.adminOverride) {
            errors.push(msg);
          } else {
            warnings.push(`OVERRIDE: ${msg}`);
          }
        }
      } else {
        warnings.push(
          `${rowLabel}: ${f.label} "${val}" is not yet pre-registered in Component Serial Inventory (it will be registered on save).`,
        );
      }
    }
  });

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    componentMissing,
  };
}

/**
 * Checks whether a Dispatch Challan can be billed in Finished Product / GST Invoice.
 * Blocks incomplete vehicles and duplicate chassis billing.
 */
export function validateDispatchForInvoicing(
  dispatch: DispatchRecord,
  existingInvoices: SalesInvoice[],
  vehicleSerials: VehicleSerial[],
): { ok: boolean; errors: string[]; eligibleVehicles: DispatchVehicleLine[] } {
  const errors: string[] = [];
  const vehicles = dispatch.vehicles ?? [];

  if (vehicles.length === 0) {
    errors.push(`Dispatch Challan ${dispatch.dispatchNumber} has no vehicle serial rows.`);
    return { ok: false, errors, eligibleVehicles: [] };
  }

  // Build set of chassis already invoiced across active invoices
  const billedChassis = new Map<string, string>();
  for (const inv of existingInvoices) {
    if (inv.invoiceType === 'Proforma' || inv.invoiceType === 'Credit Note' || inv.status === 'Returned') continue;
    for (const det of inv.vehicleSerialDetails ?? []) {
      const ch = normalizeSerial(det.chassisNumber);
      if (ch) billedChassis.set(ch, inv.invoiceNumber);
    }
  }
  for (const vs of vehicleSerials) {
    if (vs.invoiceNumber) {
      billedChassis.set(normalizeSerial(vs.chassisNumber), vs.invoiceNumber);
    }
  }

  const eligibleVehicles: DispatchVehicleLine[] = [];
  const challanDone =
    Boolean(dispatch.challanCompleted) || isDispatchCompletedStatus(dispatch.status);

  for (const line of vehicles) {
    const ch = normalizeSerial(line.chassisNumber);
    if (line.invoiceNumber || (ch && billedChassis.has(ch))) {
      const invRef = line.invoiceNumber || billedChassis.get(ch);
      errors.push(`Chassis ${ch || '(blank)'} is already billed on Invoice ${invRef}.`);
      continue;
    }

    const readiness = evaluateVehicleReadiness(line, {
      dispatchCompleted: challanDone,
      requireStoreVerification: true,
      adminOverride: Boolean(dispatch.adminOverride),
    });
    if (!readiness.ready && line.readyStatus !== 'READY FOR BILLING') {
      errors.push(
        `Chassis ${ch || '(missing)'} is PENDING COMPONENT DETAILS (missing: ${readiness.missingFields.join(', ')}).`,
      );
      continue;
    }
    eligibleVehicles.push(line);
  }

  if (eligibleVehicles.length === 0 && errors.length === 0) {
    errors.push(`No READY FOR BILLING vehicles remain on Dispatch Challan ${dispatch.dispatchNumber}.`);
  }

  return {
    ok: eligibleVehicles.length > 0 && errors.length === 0,
    errors,
    eligibleVehicles,
  };
}

/**
 * Pure report builder producing all 7 required Dispatch & Serial Tracking reports.
 */
export function buildDispatchReport(
  key: DispatchReportKey,
  dispatches: DispatchRecord[],
  vehicleSerials: VehicleSerial[],
  componentSerials: ComponentSerial[],
  invoices: SalesInvoice[],
): DispatchReportSpec {
  const getReadiness = (d: DispatchRecord) => d.readinessStatus || computeDispatchReadiness(d);
  const allVehicles: { dispatch: DispatchRecord; line: DispatchVehicleLine }[] = [];
  for (const d of dispatches) {
    for (const ln of d.vehicles ?? []) {
      allVehicles.push({ dispatch: d, line: ln });
    }
  }

  switch (key) {
    case 'pending_challans': {
      const rows = dispatches
        .filter(
          (d) =>
            !isDispatchCompletedStatus(d.status) ||
            getReadiness(d) === 'PENDING COMPONENT DETAILS',
        )
        .map((d) => ({
          challanNo: d.dispatchNumber,
          date: d.dispatchDate,
          party: d.customerName || d.dealerName || '—',
          qty: d.quantity,
          status: d.status,
          readiness: getReadiness(d),
          storeVerified: d.storeVerified ? 'Verified' : 'Pending',
          truck: d.truckNumber || '—',
        }));
      return {
        key,
        title: 'Pending Dispatch Challans',
        shortLabel: 'Pending Challans',
        summary: `${rows.length} dispatch challan(s) awaiting component completion, verification, or dispatch`,
        columns: [
          { key: 'challanNo', label: 'Challan No', mono: true },
          { key: 'date', label: 'Date', mono: true },
          { key: 'party', label: 'Dealer / Customer' },
          { key: 'qty', label: 'Qty', align: 'right', mono: true },
          { key: 'storeVerified', label: 'Store Verification' },
          { key: 'readiness', label: 'Billing Readiness' },
          { key: 'status', label: 'Status' },
          { key: 'truck', label: 'Truck', mono: true },
        ],
        rows,
      };
    }

    case 'completed_challans': {
      const rows = dispatches
        .filter(
          (d) =>
            isDispatchCompletedStatus(d.status) &&
            getReadiness(d) !== 'PENDING COMPONENT DETAILS',
        )
        .map((d) => ({
          challanNo: d.dispatchNumber,
          date: d.dispatchDate,
          party: d.customerName || d.dealerName || '—',
          qty: d.quantity,
          readiness: getReadiness(d),
          invoiceNo:
            d.linkedInvoiceNumbers?.join(', ') || d.invoiceNumber || 'Pending Invoice',
          truck: d.truckNumber || '—',
          status: d.status,
        }));
      return {
        key,
        title: 'Completed Dispatch Challans',
        shortLabel: 'Completed Challans',
        summary: `${rows.length} completed dispatch challan(s)`,
        columns: [
          { key: 'challanNo', label: 'Challan No', mono: true },
          { key: 'date', label: 'Date', mono: true },
          { key: 'party', label: 'Dealer / Customer' },
          { key: 'qty', label: 'Qty', align: 'right', mono: true },
          { key: 'readiness', label: 'Billing Status' },
          { key: 'invoiceNo', label: 'Linked Invoice', mono: true },
          { key: 'truck', label: 'Truck', mono: true },
          { key: 'status', label: 'Status' },
        ],
        rows,
      };
    }

    case 'pending_components': {
      const rows = allVehicles
        .filter(({ dispatch, line }) => {
          if (line.invoiceId) return false;
          const res = evaluateVehicleReadiness(line, {
            dispatchCompleted: isDispatchCompletedStatus(dispatch.status),
            requireStoreVerification: true,
            adminOverride: Boolean(dispatch.adminOverride),
          });
          return !res.ready && line.readyStatus !== 'READY FOR BILLING';
        })
        .map(({ dispatch, line }) => {
          const res = evaluateVehicleReadiness(line, {
            dispatchCompleted: isDispatchCompletedStatus(dispatch.status),
            requireStoreVerification: true,
            adminOverride: Boolean(dispatch.adminOverride),
          });
          return {
            challanNo: dispatch.dispatchNumber,
            date: dispatch.dispatchDate,
            model: line.vlModelName || '—',
            colour: line.colourName || '—',
            chassis: line.chassisNumber || 'MISSING',
            missing: res.missingFields.join(', '),
            party: dispatch.customerName || dispatch.dealerName || '—',
          };
        });
      return {
        key,
        title: 'Vehicles Pending Component Details',
        shortLabel: 'Pending Components',
        summary: `${rows.length} vehicle(s) blocked from billing until missing details/verification are completed`,
        columns: [
          { key: 'challanNo', label: 'Challan No', mono: true },
          { key: 'date', label: 'Date', mono: true },
          { key: 'party', label: 'Dealer / Customer' },
          { key: 'model', label: 'VL Model' },
          { key: 'colour', label: 'Colour' },
          { key: 'chassis', label: 'Chassis No', mono: true },
          { key: 'missing', label: 'Missing / Pending Items' },
        ],
        rows,
      };
    }

    case 'ready_for_billing': {
      const rows = allVehicles
        .filter(({ line }) => line.readyStatus === 'READY FOR BILLING' && !line.invoiceId)
        .map(({ dispatch, line }) => ({
          challanNo: dispatch.dispatchNumber,
          date: dispatch.dispatchDate,
          party: dispatch.customerName || dispatch.dealerName || '—',
          model: line.vlModelName || '—',
          colour: line.colourName || '—',
          chassis: line.chassisNumber,
          motor: line.motorNumber,
          controller: line.controllerNumber,
          battery: line.batteryNumber,
          charger: line.chargerNumber,
        }));
      return {
        key,
        title: 'Vehicles Ready for Billing',
        shortLabel: 'Ready for Billing',
        summary: `${rows.length} verified vehicle(s) ready for Finished Product Invoice generation`,
        columns: [
          { key: 'challanNo', label: 'Challan No', mono: true },
          { key: 'date', label: 'Date', mono: true },
          { key: 'party', label: 'Dealer / Customer' },
          { key: 'model', label: 'VL Model' },
          { key: 'colour', label: 'Colour' },
          { key: 'chassis', label: 'Chassis', mono: true },
          { key: 'motor', label: 'Motor', mono: true },
          { key: 'controller', label: 'Controller', mono: true },
          { key: 'battery', label: 'Battery', mono: true },
          { key: 'charger', label: 'Charger', mono: true },
        ],
        rows,
      };
    }

    case 'invoiced_vehicles': {
      const rows: Record<string, string | number>[] = [];
      const seenChassis = new Set<string>();
      for (const inv of invoices) {
        if (inv.invoiceType === 'Proforma' || inv.invoiceType === 'Credit Note') continue;
        for (const det of inv.vehicleSerialDetails ?? []) {
          const ch = normalizeSerial(det.chassisNumber);
          if (ch) seenChassis.add(ch);
          rows.push({
            invoiceNo: inv.invoiceNumber,
            invoiceDate: inv.invoiceDate,
            challanNo: inv.dispatchNumber || '—',
            party: inv.partyName,
            model: det.vehicleModel || '—',
            colour: det.colour || '—',
            chassis: det.chassisNumber,
            motor: det.motorNumber || '—',
            controller: det.controllerNumber || '—',
            battery: det.batteryNumber || '—',
            charger: det.chargerNumber || '—',
          });
        }
      }
      for (const vs of vehicleSerials) {
        const ch = normalizeSerial(vs.chassisNumber);
        if (!vs.invoiceNumber || seenChassis.has(ch)) continue;
        rows.push({
          invoiceNo: vs.invoiceNumber,
          invoiceDate: vs.saleDate || '—',
          challanNo: vs.dispatchNumber || '—',
          party: vs.dealerName || vs.customerName || '—',
          model: vs.vlModelName || vs.vehicleModel || '—',
          colour: vs.colourName || vs.colour || '—',
          chassis: vs.chassisNumber,
          motor: vs.motorNumber || '—',
          controller: vs.controllerNumber || '—',
          battery: vs.batteryNumber || '—',
          charger: vs.chargerNumber || '—',
        });
      }
      return {
        key,
        title: 'Invoiced Finished Vehicles',
        shortLabel: 'Invoiced Vehicles',
        summary: `${rows.length} invoiced vehicle serial record(s) linked to GST invoices & dispatch challans`,
        columns: [
          { key: 'invoiceNo', label: 'Invoice No', mono: true },
          { key: 'invoiceDate', label: 'Inv Date', mono: true },
          { key: 'challanNo', label: 'Challan No', mono: true },
          { key: 'party', label: 'Buyer' },
          { key: 'model', label: 'VL Model' },
          { key: 'chassis', label: 'Chassis', mono: true },
          { key: 'motor', label: 'Motor', mono: true },
          { key: 'battery', label: 'Battery', mono: true },
          { key: 'charger', label: 'Charger', mono: true },
        ],
        rows,
      };
    }

    case 'chassis_tracking': {
      const rows = vehicleSerials.map((vs) => ({
        chassis: vs.chassisNumber,
        model: vs.vlModelName || vs.vehicleModel || '—',
        colour: vs.colourName || vs.colour || '—',
        motor: vs.motorNumber || '—',
        controller: vs.controllerNumber || '—',
        battery: vs.batteryNumber || '—',
        charger: vs.chargerNumber || '—',
        challanNo: vs.dispatchNumber || '—',
        invoiceNo: vs.invoiceNumber || '—',
        lifecycle: vs.readyStatus || vs.lifecycleStatus,
        party: vs.dealerName || vs.customerName || '—',
      }));
      return {
        key,
        title: 'Chassis-wise Serial Number Tracking',
        shortLabel: 'Chassis Tracking',
        summary: `${rows.length} chassis serial record(s) across manufacturing, dispatch & billing`,
        columns: [
          { key: 'chassis', label: 'Chassis No', mono: true },
          { key: 'model', label: 'Model' },
          { key: 'colour', label: 'Colour' },
          { key: 'motor', label: 'Motor', mono: true },
          { key: 'controller', label: 'Controller', mono: true },
          { key: 'battery', label: 'Battery', mono: true },
          { key: 'charger', label: 'Charger', mono: true },
          { key: 'challanNo', label: 'Challan', mono: true },
          { key: 'invoiceNo', label: 'Invoice', mono: true },
          { key: 'lifecycle', label: 'Status' },
        ],
        rows,
      };
    }

    case 'component_tracking': {
      const rows = componentSerials
        .filter((c) => c.componentType !== 'Chassis')
        .map((c) => ({
          componentType: c.componentType,
          serialNumber: c.serialNumber,
          product: `${c.productCode} · ${c.productName}`,
          status: c.status,
          challanNo: c.allocatedDispatchNumber || '—',
          chassis: c.allocatedChassisNumber || '—',
          invoiceNo: c.invoiceNumber || '—',
          warehouse: c.warehouseName || c.warehouseId,
        }));
      return {
        key,
        title: 'Motor / Controller / Battery / Charger Serial Tracking',
        shortLabel: 'Component Tracking',
        summary: `${rows.length} tracked component serial(s) across Motor, Controller, Battery & Charger`,
        columns: [
          { key: 'componentType', label: 'Component' },
          { key: 'serialNumber', label: 'Serial No', mono: true },
          { key: 'product', label: 'Product' },
          { key: 'status', label: 'Stock Status' },
          { key: 'challanNo', label: 'Challan No', mono: true },
          { key: 'chassis', label: 'Assigned Chassis', mono: true },
          { key: 'invoiceNo', label: 'Invoice No', mono: true },
          { key: 'warehouse', label: 'Warehouse' },
        ],
        rows,
      };
    }
  }
}
