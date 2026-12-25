import type {
  BatteryMaster,
  BillOfMaterials,
  BomStatus,
  ChargerMaster,
  ColourOption,
  LedgerPartyType,
  LedgerTransaction,
  LedgerTxType,
  VehicleModel,
} from '../types/erp.ts';

export function normalizeCode(val: string): string {
  return val.trim().toUpperCase().replace(/\s+/g, ' ');
}

export function normalizeKey(val: string): string {
  return val.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function checkModelUniqueness(
  models: VehicleModel[],
  companyId: string,
  modelCode: string,
  modelName: string,
  excludeId?: string,
): { ok: boolean; error?: string } {
  const targetCode = normalizeKey(modelCode);
  const targetName = normalizeKey(modelName);
  if (!targetCode) return { ok: false, error: 'VL Model Code is required.' };
  if (!targetName) return { ok: false, error: 'VL Model Name is required.' };

  for (const m of models) {
    if (m.companyId !== companyId) continue;
    if (excludeId && m.id === excludeId) continue;
    if (normalizeKey(m.modelCode) === targetCode) {
      return {
        ok: false,
        error: `VL Model Code "${modelCode.trim()}" already exists in this company (${m.modelName}).`,
      };
    }
    if (normalizeKey(m.modelName) === targetName) {
      return {
        ok: false,
        error: `VL Model Name "${modelName.trim()}" already exists in this company (${m.modelCode}).`,
      };
    }
  }
  return { ok: true };
}

export function checkUniqueMasterCode<T extends { id: string; companyId: string }>(
  items: T[],
  companyId: string,
  codeGetter: (item: T) => string,
  nameGetter: (item: T) => string,
  codeValue: string,
  nameValue: string,
  label: string,
  excludeId?: string,
): { ok: boolean; error?: string } {
  const tCode = normalizeKey(codeValue);
  const tName = normalizeKey(nameValue);
  if (!tCode) return { ok: false, error: `${label} Code is required.` };
  if (!tName) return { ok: false, error: `${label} Name is required.` };

  for (const item of items) {
    if (item.companyId !== companyId) continue;
    if (excludeId && item.id === excludeId) continue;
    if (normalizeKey(codeGetter(item)) === tCode) {
      return { ok: false, error: `${label} Code "${codeValue.trim()}" already exists.` };
    }
    if (normalizeKey(nameGetter(item)) === tName) {
      return { ok: false, error: `${label} Name "${nameValue.trim()}" already exists.` };
    }
  }
  return { ok: true };
}

export interface ModelConfigValidationInput {
  colourIds: string[];
  batteryIds: string[];
  chargerIds: string[];
  defaultColourId?: string;
  defaultBatteryId?: string;
  defaultChargerId?: string;
  approvedBomId?: string;
  colours: ColourOption[];
  batteries: BatteryMaster[];
  chargers: ChargerMaster[];
  boms: BillOfMaterials[];
  modelId: string;
}

export function isBatteryChargerCompatible(
  battery: BatteryMaster,
  charger: ChargerMaster,
): boolean {
  if (!charger.compatibleBatteryType || charger.compatibleBatteryType === 'Universal') {
    return true;
  }
  return charger.compatibleBatteryType === battery.chemistry;
}

export function validateModelConfigCompatibility(
  input: ModelConfigValidationInput,
): { ok: boolean; errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];

  const colourMap = new Map(input.colours.map((c) => [c.id, c]));
  const batteryMap = new Map(input.batteries.map((b) => [b.id, b]));
  const chargerMap = new Map(input.chargers.map((ch) => [ch.id, ch]));

  const selectedColours = input.colourIds.map((id) => colourMap.get(id)).filter((x): x is ColourOption => Boolean(x));
  const selectedBatteries = input.batteryIds.map((id) => batteryMap.get(id)).filter((x): x is BatteryMaster => Boolean(x));
  const selectedChargers = input.chargerIds.map((id) => chargerMap.get(id)).filter((x): x is ChargerMaster => Boolean(x));

  if (input.defaultColourId && !input.colourIds.includes(input.defaultColourId)) {
    errors.push('Default colour must be one of the assigned colours.');
  }
  if (input.defaultBatteryId && !input.batteryIds.includes(input.defaultBatteryId)) {
    errors.push('Default battery must be one of the assigned batteries.');
  }
  if (input.defaultChargerId && !input.chargerIds.includes(input.defaultChargerId)) {
    errors.push('Default charger must be one of the assigned chargers.');
  }

  for (const c of selectedColours) {
    if (c.status !== 'active') warnings.push(`Colour "${c.colourName}" is inactive.`);
  }
  for (const b of selectedBatteries) {
    if (b.status !== 'active') warnings.push(`Battery "${b.batteryName}" is inactive.`);
  }
  for (const ch of selectedChargers) {
    if (ch.status !== 'active') warnings.push(`Charger "${ch.chargerName}" is inactive.`);
  }

  // Ensure every assigned charger is compatible with at least one assigned battery
  if (selectedBatteries.length > 0 && selectedChargers.length > 0) {
    for (const ch of selectedChargers) {
      const hasMatch = selectedBatteries.some((b) => isBatteryChargerCompatible(b, ch));
      if (!hasMatch) {
        errors.push(
          `Charger "${ch.chargerName}" (${ch.compatibleBatteryType}) is not compatible with any selected battery.`,
        );
      }
    }
    if (input.defaultBatteryId && input.defaultChargerId) {
      const defBat = batteryMap.get(input.defaultBatteryId);
      const defCh = chargerMap.get(input.defaultChargerId);
      if (defBat && defCh && !isBatteryChargerCompatible(defBat, defCh)) {
        errors.push(
          `Default charger "${defCh.chargerName}" (${defCh.compatibleBatteryType}) is incompatible with default battery "${defBat.batteryName}" (${defBat.chemistry}).`,
        );
      }
    }
  }

  if (input.approvedBomId) {
    const bom = input.boms.find((b) => b.id === input.approvedBomId);
    if (!bom) {
      errors.push('Selected BOM could not be found.');
    } else {
      const effStatus = getEffectiveBomStatus(bom);
      if (effStatus !== 'Approved') {
        errors.push(`Only Approved BOMs can be linked to a model configuration (selected BOM is ${effStatus}).`);
      }
      if (bom.vlModelId && bom.vlModelId !== input.modelId) {
        errors.push('Selected BOM belongs to a different vehicle model.');
      }
    }
  }

  return { ok: errors.length === 0, errors, warnings };
}

export function getEffectiveBomStatus(bom: BillOfMaterials): BomStatus {
  if (bom.bomStatus) return bom.bomStatus;
  return bom.status === 'active' ? 'Approved' : 'Obsolete';
}

export function canTransitionBomStatus(from: BomStatus, to: BomStatus): boolean {
  if (from === to) return true;
  if (from === 'Draft') return to === 'Pending Approval' || to === 'Obsolete';
  if (from === 'Pending Approval') return to === 'Approved' || to === 'Draft' || to === 'Obsolete';
  if (from === 'Approved') return to === 'Obsolete';
  return false; // Obsolete is terminal
}

export function computeNextBomVersion(existingBomsForModel: BillOfMaterials[]): {
  versionNumber: number;
  revision: string;
} {
  let maxVersion = 0;
  for (const b of existingBomsForModel) {
    const v = typeof b.versionNumber === 'number' && Number.isFinite(b.versionNumber)
      ? b.versionNumber
      : parseInt((b.revision || '0').replace(/[^0-9]/g, ''), 10) || 1;
    if (v > maxVersion) maxVersion = v;
  }
  const next = maxVersion + 1;
  return { versionNumber: next, revision: `V${next}.0` };
}

export function buildLedgerIdempotencyKey(
  partyType: LedgerPartyType,
  partyId: string,
  txType: LedgerTxType,
  referenceId: string,
): string {
  const clean = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 36);
  return `ldg-${clean(partyType)}-${clean(partyId)}-${clean(txType)}-${clean(referenceId)}`.slice(0, 128);
}

/**
 * Signed balance impact helper.
 * Receivable ledgers (Dealer/Customer): Debit increases balance owed to company; Credit reduces it.
 * Payable ledger (Vendor): Credit increases payable owed by company; Debit reduces it.
 */
export function ledgerDelta(partyType: LedgerPartyType, debit: number, credit: number): number {
  const d = Number.isFinite(debit) ? Math.max(0, debit) : 0;
  const c = Number.isFinite(credit) ? Math.max(0, credit) : 0;
  if (partyType === 'Vendor') {
    return Number((c - d).toFixed(2));
  }
  return Number((d - c).toFixed(2));
}

export interface LedgerStatementRow extends LedgerTransaction {
  runningBalance: number;
  isOverdue: boolean;
}

export interface LedgerStatementSummary {
  openingBalance: number;
  periodDebit: number;
  periodCredit: number;
  closingBalance: number;
  outstanding: number;
  overdueAmount: number;
  overdueCount: number;
  rows: LedgerStatementRow[];
}

export function computeLedgerStatement(
  partyType: LedgerPartyType,
  transactions: LedgerTransaction[],
  options: { fromDate?: string; toDate?: string; asOfDate?: string; baseOpeningBalance?: number } = {},
): LedgerStatementSummary {
  const sorted = [...transactions].sort((a, b) => {
    const dc = (a.txDate || '').localeCompare(b.txDate || '');
    if (dc !== 0) return dc;
    if (a.txType === 'OPENING' && b.txType !== 'OPENING') return -1;
    if (b.txType === 'OPENING' && a.txType !== 'OPENING') return 1;
    return (a.referenceNumber || '').localeCompare(b.referenceNumber || '');
  });

  const hasExplicitOpeningTx = sorted.some((tx) => tx.txType === 'OPENING');
  let openingBalance = hasExplicitOpeningTx ? 0 : Number(options.baseOpeningBalance || 0);
  let periodDebit = 0;
  let periodCredit = 0;
  const fromDate = options.fromDate || '';
  const toDate = options.toDate || '';
  const asOfDate = options.asOfDate || new Date().toISOString().slice(0, 10);

  const inPeriod: LedgerTransaction[] = [];

  for (const tx of sorted) {
    if (tx.txType === 'OPENING' && (!fromDate || tx.txDate <= fromDate)) {
      openingBalance = Number((openingBalance + ledgerDelta(partyType, tx.debit, tx.credit)).toFixed(2));
      continue;
    }
    if (fromDate && tx.txDate < fromDate) {
      openingBalance = Number((openingBalance + ledgerDelta(partyType, tx.debit, tx.credit)).toFixed(2));
      continue;
    }
    if (toDate && tx.txDate > toDate) {
      continue;
    }
    inPeriod.push(tx);
  }

  let running = openingBalance;
  const rows: LedgerStatementRow[] = [];
  let totalSettledCreditOrDebit = 0;
  const chargeTxs: LedgerTransaction[] = [];

  for (const tx of sorted) {
    if (toDate && tx.txDate > toDate) continue;
    const isCharge =
      partyType === 'Vendor'
        ? tx.txType === 'PURCHASE_INVOICE' || tx.txType === 'CREDIT_NOTE' || tx.txType === 'OPENING'
        : tx.txType === 'SALES_INVOICE' || tx.txType === 'DEBIT_NOTE' || tx.txType === 'OPENING';
    if (isCharge && tx.dueDate) {
      chargeTxs.push(tx);
    } else if (!isCharge) {
      const settling = partyType === 'Vendor' ? tx.debit : tx.credit;
      totalSettledCreditOrDebit += Number(settling || 0);
    }
  }

  // FIFO allocation of settlements to calculate genuine overdue aging
  let remainingSettle = totalSettledCreditOrDebit;
  const overdueIds = new Set<string>();
  let overdueAmount = 0;
  let overdueCount = 0;

  for (const ch of chargeTxs) {
    const chAmount = partyType === 'Vendor' ? Number(ch.credit || 0) : Number(ch.debit || 0);
    const applied = Math.min(chAmount, remainingSettle);
    remainingSettle = Math.max(0, remainingSettle - applied);
    const unpaid = Number((chAmount - applied).toFixed(2));
    if (unpaid > 0.01 && ch.dueDate && ch.dueDate < asOfDate) {
      overdueIds.add(ch.id);
      overdueAmount = Number((overdueAmount + unpaid).toFixed(2));
      overdueCount += 1;
    }
  }

  for (const tx of inPeriod) {
    const d = Number(tx.debit || 0);
    const c = Number(tx.credit || 0);
    periodDebit = Number((periodDebit + d).toFixed(2));
    periodCredit = Number((periodCredit + c).toFixed(2));
    running = Number((running + ledgerDelta(partyType, d, c)).toFixed(2));
    rows.push({
      ...tx,
      runningBalance: running,
      isOverdue: overdueIds.has(tx.id),
    });
  }

  const closingBalance = running;
  return {
    openingBalance,
    periodDebit,
    periodCredit,
    closingBalance,
    outstanding: Math.max(0, closingBalance),
    overdueAmount,
    overdueCount,
    rows,
  };
}

export function buildVariantLabel(parts: {
  vlModelCode?: string;
  vlModelName?: string;
  colourName?: string;
  batteryName?: string;
  chargerName?: string;
  bomVersion?: string;
}): string {
  const tokens: string[] = [];
  if (parts.vlModelName) {
    tokens.push(parts.vlModelCode ? `${parts.vlModelName} (${parts.vlModelCode})` : parts.vlModelName);
  }
  if (parts.colourName) tokens.push(parts.colourName);
  if (parts.batteryName) tokens.push(`Bat: ${parts.batteryName}`);
  if (parts.chargerName) tokens.push(`Chg: ${parts.chargerName}`);
  if (parts.bomVersion) tokens.push(`BOM ${parts.bomVersion}`);
  return tokens.join(' · ');
}
