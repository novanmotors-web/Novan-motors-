import { describe, expect, it } from 'vitest';
import {
  buildDispatchReport,
  computeDispatchReadiness,
  evaluateVehicleReadiness,
  normalizeSerial,
  validateDispatchForInvoicing,
  validateDispatchVehicles,
} from '../src/lib/dispatchSerialRules.ts';
import type {
  ComponentSerial,
  DispatchRecord,
  DispatchVehicleLine,
  SalesInvoice,
  VehicleSerial,
} from '../src/types/erp.ts';

function makeLine(overrides: Partial<DispatchVehicleLine> = {}): DispatchVehicleLine {
  return {
    lineId: 'vl-1',
    vlModelId: 'vm-1',
    vlModelCode: 'NV-PRO',
    vlModelName: 'NOVAN Pro',
    colourId: 'col-1',
    colourCode: 'MRN',
    colourName: 'Royal Maroon',
    chassisNumber: 'CHS-2026-001',
    motorNumber: 'MTR-2026-001',
    controllerNumber: 'CTR-2026-001',
    batteryNumber: 'BAT-2026-001',
    chargerNumber: 'CHG-2026-001',
    quantity: 1,
    verifiedByStore: true,
    readyStatus: 'READY FOR BILLING',
    ...overrides,
  };
}

function makeDispatch(overrides: Partial<DispatchRecord> = {}): DispatchRecord {
  return {
    id: 'dsp-1',
    companyId: 'comp-1',
    warehouseId: 'wh-1',
    dispatchNumber: 'DC-2026-0001',
    dispatchDate: '2026-12-20',
    invoiceId: '',
    invoiceNumber: '',
    dealerId: 'dlr-1',
    dealerName: 'Apex EV Motors',
    transporterId: '',
    transporterName: 'Self Fleet',
    truckNumber: 'WB-01-AB-1234',
    driverName: 'Ravi',
    lrNumber: '',
    vehicleSerialIds: [],
    chassisNumbers: ['CHS-2026-001'],
    quantity: 1,
    remarks: '',
    status: 'Completed',
    challanCompleted: true,
    storeVerified: true,
    vehicles: [makeLine()],
    readinessStatus: 'READY FOR BILLING',
    createdBy: 'u1',
    updatedBy: 'u1',
    ...overrides,
  };
}

function makeCompSerial(
  componentType: ComponentSerial['componentType'],
  serialNumber: string,
  overrides: Partial<ComponentSerial> = {},
): ComponentSerial {
  return {
    id: `cs-${componentType}-${serialNumber}`,
    companyId: 'comp-1',
    warehouseId: 'wh-1',
    productId: 'prod-1',
    productCode: 'PRD-1',
    productName: `${componentType} Unit`,
    componentType,
    serialNumber,
    status: 'AVAILABLE',
    createdBy: 'u1',
    updatedBy: 'u1',
    ...overrides,
  };
}

describe('dispatchSerialRules', () => {
  it('normalizes serial numbers by trimming, collapsing spaces, and uppercasing', () => {
    expect(normalizeSerial('  chs-2026  001 ')).toBe('CHS-2026 001');
  });

  it('marks vehicle PENDING COMPONENT DETAILS when any mandatory field or verification is missing', () => {
    const missingCharger = evaluateVehicleReadiness(makeLine({ chargerNumber: '' }));
    expect(missingCharger.ready).toBe(false);
    expect(missingCharger.status).toBe('PENDING COMPONENT DETAILS');
    expect(missingCharger.missingFields).toContain('Charger Number');

    const unverified = evaluateVehicleReadiness(makeLine({ verifiedByStore: false }), {
      dispatchCompleted: true,
      requireStoreVerification: true,
    });
    expect(unverified.ready).toBe(false);
    expect(unverified.missingFields).toContain('Store Verification');

    const complete = evaluateVehicleReadiness(makeLine(), {
      dispatchCompleted: true,
      requireStoreVerification: true,
    });
    expect(complete.ready).toBe(true);
    expect(complete.status).toBe('READY FOR BILLING');
  });

  it('blocks intra-challan duplicate serials, cross-challan duplicates, and damaged inventory', () => {
    const line1 = makeLine({ lineId: 'vl-1' });
    const line2 = makeLine({
      lineId: 'vl-2',
      chassisNumber: 'CHS-2026-002',
      motorNumber: 'MTR-2026-001', // duplicate within same challan
      controllerNumber: 'CTR-2026-002',
      batteryNumber: 'BAT-2026-002',
      chargerNumber: 'CHG-2026-002',
    });

    const intra = validateDispatchVehicles([line1, line2], [], [], []);
    expect(intra.ok).toBe(false);
    expect(intra.errors.some((e) => e.includes('Duplicate Motor Number'))).toBe(true);

    const otherDispatch = makeDispatch({ id: 'dsp-other', dispatchNumber: 'DC-2026-0099' });
    const cross = validateDispatchVehicles([makeLine()], [otherDispatch], [], []);
    expect(cross.ok).toBe(false);
    expect(cross.errors.some((e) => e.includes('DC-2026-0099'))).toBe(true);

    const damagedComp = makeCompSerial('Battery', 'BAT-2026-001', { status: 'DAMAGED' });
    const dmgCheck = validateDispatchVehicles([makeLine()], [], [], [damagedComp]);
    expect(dmgCheck.ok).toBe(false);
    expect(dmgCheck.errors.some((e) => e.includes('DAMAGED'))).toBe(true);
  });

  it('requires mandatory override reason when Admin Override is enabled', () => {
    const otherDispatch = makeDispatch({ id: 'dsp-other', dispatchNumber: 'DC-2026-0099' });
    const withoutReason = validateDispatchVehicles([makeLine()], [otherDispatch], [], [], {
      adminOverride: true,
      overrideReason: '   ',
    });
    expect(withoutReason.ok).toBe(false);
    expect(withoutReason.errors.some((e) => e.includes('Mandatory Admin Override reason'))).toBe(true);

    const withReason = validateDispatchVehicles([makeLine()], [otherDispatch], [], [], {
      adminOverride: true,
      overrideReason: 'Urgent showroom swap approved by MD',
    });
    expect(withReason.ok).toBe(true);
    expect(withReason.warnings.some((w) => w.startsWith('OVERRIDE:'))).toBe(true);
  });

  it('blocks invoicing of pending vehicles and prevents duplicate chassis billing', () => {
    const pendingDsp = makeDispatch({
      status: 'Pending Component Details',
      challanCompleted: false,
      storeVerified: false,
      readinessStatus: 'PENDING COMPONENT DETAILS',
      vehicles: [makeLine({ batteryNumber: '', verifiedByStore: false, readyStatus: 'PENDING COMPONENT DETAILS' })],
    });
    const blocked = validateDispatchForInvoicing(pendingDsp, [], []);
    expect(blocked.ok).toBe(false);
    expect(blocked.errors[0]).toContain('PENDING COMPONENT DETAILS');

    const readyDsp = makeDispatch();
    const ok = validateDispatchForInvoicing(readyDsp, [], []);
    expect(ok.ok).toBe(true);
    expect(ok.eligibleVehicles).toHaveLength(1);

    const existingInv = {
      id: 'inv-1',
      invoiceNumber: 'INV-0001',
      invoiceType: 'Tax Invoice',
      status: 'Posted',
      vehicleSerialDetails: [{ chassisNumber: 'CHS-2026-001' }],
    } as SalesInvoice;
    const dupInv = validateDispatchForInvoicing(readyDsp, [existingInv], []);
    expect(dupInv.ok).toBe(false);
    expect(dupInv.errors[0]).toContain('already billed');
  });

  it('computes dispatch readiness accurately across pending, ready, partial, and invoiced', () => {
    expect(computeDispatchReadiness(makeDispatch())).toBe('READY FOR BILLING');
    expect(
      computeDispatchReadiness(
        makeDispatch({
          vehicles: [
            makeLine({ lineId: '1', readyStatus: 'INVOICED', invoiceId: 'inv-1' }),
            makeLine({ lineId: '2', readyStatus: 'READY FOR BILLING', chassisNumber: 'CHS-2' }),
          ],
        }),
      ),
    ).toBe('PARTIALLY INVOICED');
    expect(
      computeDispatchReadiness(
        makeDispatch({
          vehicles: [makeLine({ readyStatus: 'INVOICED', invoiceId: 'inv-1' })],
        }),
      ),
    ).toBe('INVOICED');
  });

  it('generates all 7 Dispatch & Serial Tracking reports accurately', () => {
    const readyDsp = makeDispatch();
    const pendingDsp = makeDispatch({
      id: 'dsp-2',
      dispatchNumber: 'DC-2026-0002',
      status: 'Pending Component Details',
      challanCompleted: false,
      storeVerified: false,
      readinessStatus: 'PENDING COMPONENT DETAILS',
      vehicles: [makeLine({ lineId: 'vl-p', chassisNumber: 'CHS-PENDING', chargerNumber: '', verifiedByStore: false, readyStatus: 'PENDING COMPONENT DETAILS' })],
    });
    const vehSerials = [
      {
        id: 'veh-1',
        chassisNumber: 'CHS-2026-001',
        motorNumber: 'MTR-2026-001',
        controllerNumber: 'CTR-2026-001',
        batteryNumber: 'BAT-2026-001',
        chargerNumber: 'CHG-2026-001',
        vehicleModel: 'NOVAN Pro',
        colour: 'Royal Maroon',
        lifecycleStatus: 'Available',
        readyStatus: 'READY FOR BILLING',
      } as VehicleSerial,
    ];
    const compSerials = [
      makeCompSerial('Motor', 'MTR-2026-001'),
      makeCompSerial('Battery', 'BAT-2026-001'),
      makeCompSerial('Chassis', 'CHS-2026-001'),
    ];
    const invoicedList = [
      {
        id: 'inv-1',
        invoiceNumber: 'INV-0001',
        invoiceDate: '2026-12-21',
        invoiceType: 'Tax Invoice',
        partyName: 'Apex EV Motors',
        dispatchNumber: 'DC-2026-0001',
        vehicleSerialDetails: [{ chassisNumber: 'CHS-INV-1', motorNumber: 'MTR-INV-1', vehicleModel: 'NOVAN Pro' }],
      } as SalesInvoice,
    ];

    expect(buildDispatchReport('pending_challans', [readyDsp, pendingDsp], vehSerials, compSerials, invoicedList).rows).toHaveLength(1);
    expect(buildDispatchReport('completed_challans', [readyDsp, pendingDsp], vehSerials, compSerials, invoicedList).rows).toHaveLength(1);
    expect(buildDispatchReport('pending_components', [readyDsp, pendingDsp], vehSerials, compSerials, invoicedList).rows).toHaveLength(1);
    expect(buildDispatchReport('ready_for_billing', [readyDsp, pendingDsp], vehSerials, compSerials, invoicedList).rows).toHaveLength(1);
    expect(buildDispatchReport('invoiced_vehicles', [readyDsp, pendingDsp], vehSerials, compSerials, invoicedList).rows).toHaveLength(1);
    expect(buildDispatchReport('chassis_tracking', [readyDsp, pendingDsp], vehSerials, compSerials, invoicedList).rows).toHaveLength(1);
    // component_tracking excludes Chassis rows and tracks Motor/Controller/Battery/Charger
    expect(buildDispatchReport('component_tracking', [readyDsp, pendingDsp], vehSerials, compSerials, invoicedList).rows).toHaveLength(2);
  });
});
