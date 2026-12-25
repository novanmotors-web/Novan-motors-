import { describe, expect, it } from 'vitest';
import {
  buildLedgerIdempotencyKey,
  buildVariantLabel,
  canTransitionBomStatus,
  checkModelUniqueness,
  checkUniqueMasterCode,
  computeLedgerStatement,
  computeNextBomVersion,
  isBatteryChargerCompatible,
  ledgerDelta,
  validateModelConfigCompatibility,
} from '../src/lib/modelAndLedger.ts';
import type {
  BatteryMaster,
  BillOfMaterials,
  ChargerMaster,
  ColourOption,
  LedgerTransaction,
  VehicleModel,
} from '../src/types/erp.ts';

const COMPANY = 'novan-motors-main';

const makeColour = (id: string, code: string, name: string, status: 'active' | 'inactive' = 'active'): ColourOption => ({
  id,
  companyId: COMPANY,
  colourCode: code,
  colourName: name,
  hexCode: '#5B1026',
  description: '',
  status,
  createdBy: 'u1',
  updatedBy: 'u1',
});

const makeBattery = (
  id: string,
  chemistry: BatteryMaster['chemistry'],
  status: 'active' | 'inactive' = 'active',
): BatteryMaster => ({
  id,
  companyId: COMPANY,
  batteryCode: `BAT-${id}`,
  batteryName: `${chemistry} Pack`,
  brand: 'Novan',
  batteryType: chemistry,
  voltage: '48V',
  capacityAh: 100,
  chemistry,
  quantityPerVehicle: 1,
  warrantyMonths: 24,
  hsnCode: '8507',
  gstRate: 18,
  purchasePrice: 30000,
  sellingPrice: 36000,
  description: '',
  status,
  createdBy: 'u1',
  updatedBy: 'u1',
});

const makeCharger = (
  id: string,
  compat: ChargerMaster['compatibleBatteryType'],
  status: 'active' | 'inactive' = 'active',
): ChargerMaster => ({
  id,
  companyId: COMPANY,
  chargerCode: `CHG-${id}`,
  chargerName: `${compat} Charger`,
  brand: 'Novan',
  chargerType: 'Smart',
  inputVoltage: '220V',
  outputVoltage: '48V',
  outputCurrentAmp: 15,
  connectorType: 'Anderson',
  compatibleBatteryType: compat,
  warrantyMonths: 12,
  hsnCode: '8504',
  gstRate: 18,
  purchasePrice: 3500,
  sellingPrice: 4500,
  description: '',
  status,
  createdBy: 'u1',
  updatedBy: 'u1',
});

const makeBom = (
  id: string,
  vlModelId: string,
  versionNumber: number,
  bomStatus: BillOfMaterials['bomStatus'],
): BillOfMaterials => ({
  id,
  companyId: COMPANY,
  bomCode: `BOM-${versionNumber}`,
  vlModelId,
  vehicleModel: 'NV-100',
  finishedProductId: 'prod-1',
  finishedProductName: 'NV-100 EV',
  revision: `V${versionNumber}.0`,
  versionNumber,
  effectiveDate: '2026-01-01',
  bomStatus,
  components: [],
  totalStandardCost: 50000,
  status: bomStatus === 'Approved' ? 'active' : 'inactive',
  createdBy: 'u1',
  updatedBy: 'u1',
});

describe('VL Model, Colour, Battery, Charger Uniqueness & Compatibility', () => {
  it('blocks duplicate model code and duplicate model name within same company', () => {
    const existing: VehicleModel[] = [
      {
        id: 'm1',
        companyId: COMPANY,
        modelCode: 'NV-PRO',
        modelName: 'Novan Pro',
        category: 'E-Rickshaw',
        vehicleType: 'Passenger',
        brand: 'NOVAN',
        description: '',
        seatingOrLoadCapacity: '4+1',
        motorWatt: 1200,
        motorType: 'BLDC',
        controllerSpec: '48V',
        batteryConfigSpec: 'Li-Ion',
        chargerSpec: '15A',
        warrantyPolicy: '2 Yr',
        hsnCode: '8703',
        gstRate: 5,
        standardPurchasePrice: 100000,
        standardSellingPrice: 135000,
        config: {
          colourIds: [],
          batteryIds: [],
          chargerIds: [],
          defaultColourId: '',
          defaultBatteryId: '',
          defaultChargerId: '',
          approvedBomId: '',
          warrantyPolicy: '2 Yr',
          hsnCode: '8703',
          gstRate: 5,
        },
        status: 'active',
        createdBy: 'u1',
        updatedBy: 'u1',
      },
    ];

    expect(checkModelUniqueness(existing, COMPANY, ' nv-pro ', 'Other Name').ok).toBe(false);
    expect(checkModelUniqueness(existing, COMPANY, 'NV-NEW', 'novan  pro').ok).toBe(false);
    expect(checkModelUniqueness(existing, COMPANY, 'NV-PRO', 'Novan Pro', 'm1').ok).toBe(true);
    expect(checkModelUniqueness(existing, 'other-company', 'NV-PRO', 'Novan Pro').ok).toBe(true);
  });

  it('checks generic master code and name uniqueness', () => {
    const colours = [makeColour('c1', 'MRN', 'Deep Maroon')];
    expect(
      checkUniqueMasterCode(colours, COMPANY, (c) => c.colourCode, (c) => c.colourName, 'mrn', 'Gold', 'Colour').ok,
    ).toBe(false);
    expect(
      checkUniqueMasterCode(colours, COMPANY, (c) => c.colourCode, (c) => c.colourName, 'GLD', 'deep maroon', 'Colour').ok,
    ).toBe(false);
    expect(
      checkUniqueMasterCode(colours, COMPANY, (c) => c.colourCode, (c) => c.colourName, 'GLD', 'Metallic Gold', 'Colour').ok,
    ).toBe(true);
  });

  it('enforces battery-charger chemistry compatibility including Universal chargers', () => {
    const li = makeBattery('b-li', 'Lithium');
    const la = makeBattery('b-la', 'Lead Acid');
    const chLi = makeCharger('c-li', 'Lithium');
    const chLa = makeCharger('c-la', 'Lead Acid');
    const chUni = makeCharger('c-uni', 'Universal');

    expect(isBatteryChargerCompatible(li, chLi)).toBe(true);
    expect(isBatteryChargerCompatible(li, chLa)).toBe(false);
    expect(isBatteryChargerCompatible(la, chUni)).toBe(true);
    expect(isBatteryChargerCompatible(li, chUni)).toBe(true);
  });

  it('validates model configuration compatibility and requires Approved BOMs for same model', () => {
    const c1 = makeColour('c1', 'MRN', 'Maroon');
    const c2Inactive = makeColour('c2', 'OLD', 'Old Grey', 'inactive');
    const bLi = makeBattery('b1', 'Lithium');
    const chLa = makeCharger('ch1', 'Lead Acid');
    const chLi = makeCharger('ch2', 'Lithium');
    const draftBom = makeBom('bom-draft', 'm1', 1, 'Draft');
    const wrongModelBom = makeBom('bom-m2', 'm2', 1, 'Approved');
    const okBom = makeBom('bom-ok', 'm1', 2, 'Approved');

    const bad = validateModelConfigCompatibility({
      modelId: 'm1',
      colourIds: ['c1'],
      batteryIds: ['b1'],
      chargerIds: ['ch1'],
      defaultColourId: 'c1',
      defaultBatteryId: 'b1',
      defaultChargerId: 'ch1',
      approvedBomId: 'bom-draft',
      colours: [c1],
      batteries: [bLi],
      chargers: [chLa],
      boms: [draftBom],
    });
    expect(bad.ok).toBe(false);
    expect(bad.errors.length).toBeGreaterThanOrEqual(2);

    const wrongBom = validateModelConfigCompatibility({
      modelId: 'm1',
      colourIds: ['c1'],
      batteryIds: ['b1'],
      chargerIds: ['ch2'],
      approvedBomId: 'bom-m2',
      colours: [c1],
      batteries: [bLi],
      chargers: [chLi],
      boms: [wrongModelBom],
    });
    expect(wrongBom.ok).toBe(false);

    const good = validateModelConfigCompatibility({
      modelId: 'm1',
      colourIds: ['c1', 'c2'],
      batteryIds: ['b1'],
      chargerIds: ['ch2'],
      defaultColourId: 'c1',
      defaultBatteryId: 'b1',
      defaultChargerId: 'ch2',
      approvedBomId: 'bom-ok',
      colours: [c1, c2Inactive],
      batteries: [bLi],
      chargers: [chLi],
      boms: [okBom],
    });
    expect(good.ok).toBe(true);
    expect(good.warnings).toHaveLength(1);
  });
});

describe('BOM Revision Immutability & Versioning', () => {
  it('enforces strict lifecycle transitions so Approved BOMs cannot be edited back to Draft', () => {
    expect(canTransitionBomStatus('Draft', 'Pending Approval')).toBe(true);
    expect(canTransitionBomStatus('Pending Approval', 'Approved')).toBe(true);
    expect(canTransitionBomStatus('Approved', 'Draft')).toBe(false);
    expect(canTransitionBomStatus('Approved', 'Pending Approval')).toBe(false);
    expect(canTransitionBomStatus('Approved', 'Obsolete')).toBe(true);
    expect(canTransitionBomStatus('Obsolete', 'Approved')).toBe(false);
  });

  it('computes monotonically increasing BOM revision versions', () => {
    const res = computeNextBomVersion([makeBom('1', 'm1', 1, 'Obsolete'), makeBom('2', 'm1', 3, 'Approved')]);
    expect(res).toEqual({ versionNumber: 4, revision: 'V4.0' });
  });
});

describe('Ledger Calculations, FIFO Overdue & Idempotency', () => {
  it('computes deterministic idempotency keys and signed deltas for Dealer vs Vendor', () => {
    const k1 = buildLedgerIdempotencyKey('Vendor', 'sup-1', 'PAYMENT_VOUCHER', 'PV-2026-001');
    const k2 = buildLedgerIdempotencyKey('Vendor', 'sup-1', 'PAYMENT_VOUCHER', 'PV-2026-001');
    expect(k1).toBe(k2);
    expect(ledgerDelta('Dealer', 1000, 0)).toBe(1000);
    expect(ledgerDelta('Dealer', 0, 400)).toBe(-400);
    expect(ledgerDelta('Vendor', 0, 1000)).toBe(1000);
    expect(ledgerDelta('Vendor', 400, 0)).toBe(-400);
  });

  it('computes running balances, period totals, and FIFO overdue aging for Dealer ledger', () => {
    const txs: LedgerTransaction[] = [
      {
        id: 't1',
        companyId: COMPANY,
        partyType: 'Dealer',
        partyId: 'd1',
        partyCode: 'DLR1',
        partyName: 'East Motors',
        txType: 'OPENING',
        txDate: '2026-01-01',
        referenceType: 'OPENING',
        referenceId: 'OB',
        referenceNumber: 'OB',
        debit: 10000,
        credit: 0,
        notes: '',
        idempotencyKey: 't1',
        createdBy: 'u1',
      },
      {
        id: 't2',
        companyId: COMPANY,
        partyType: 'Dealer',
        partyId: 'd1',
        partyCode: 'DLR1',
        partyName: 'East Motors',
        txType: 'SALES_INVOICE',
        txDate: '2026-02-01',
        dueDate: '2026-02-15',
        referenceType: 'Invoice',
        referenceId: 'INV-1',
        referenceNumber: 'INV-1',
        debit: 50000,
        credit: 0,
        notes: '',
        idempotencyKey: 't2',
        createdBy: 'u1',
      },
      {
        id: 't3',
        companyId: COMPANY,
        partyType: 'Dealer',
        partyId: 'd1',
        partyCode: 'DLR1',
        partyName: 'East Motors',
        txType: 'PAYMENT_RECEIVED',
        txDate: '2026-02-20',
        referenceType: 'Receipt',
        referenceId: 'RCP-1',
        referenceNumber: 'RCP-1',
        debit: 0,
        credit: 20000,
        notes: '',
        idempotencyKey: 't3',
        createdBy: 'u1',
      },
    ];

    const summary = computeLedgerStatement('Dealer', txs, {
      fromDate: '2026-02-01',
      toDate: '2026-02-28',
      asOfDate: '2026-03-01',
    });

    expect(summary.openingBalance).toBe(10000);
    expect(summary.periodDebit).toBe(50000);
    expect(summary.periodCredit).toBe(20000);
    expect(summary.closingBalance).toBe(40000);
    expect(summary.overdueCount).toBe(1);
    expect(summary.overdueAmount).toBe(30000);
  });

  it('formats variant labels cleanly', () => {
    const label = buildVariantLabel({
      vlModelCode: 'NV-100',
      vlModelName: 'Novan Cargo',
      colourName: 'Deep Maroon',
      batteryName: '48V 100Ah Li',
      chargerName: 'Smart 15A',
      bomVersion: 'V2.0',
    });
    expect(label).toContain('Novan Cargo (NV-100)');
    expect(label).toContain('Deep Maroon');
    expect(label).toContain('BOM V2.0');
  });
});
