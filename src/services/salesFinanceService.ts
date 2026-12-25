import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase.ts';
import { round2 } from '../lib/gstEngine.ts';
import { normalizeSerial, validateDispatchForInvoicing } from '../lib/dispatchSerialRules.ts';
import { buildLedgerIdempotencyKey } from '../lib/modelAndLedger.ts';
import { slugifyId } from '../lib/validators.ts';
import type { AuditActor } from './erpService.ts';
import type {
  AccountHead,
  ComponentSerial,
  Customer,
  Dealer,
  DispatchRecord,
  ExpenseRecord,
  JournalEntry,
  JournalEntryLine,
  SalesInvoice,
  SalesOrder,
  StockBalance,
  VehicleSerial,
} from '../types/erp.ts';

function makeLogId(): string {
  return `log-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function makeMoveId(): string {
  return `mov-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

async function listCompanyDocs<T>(col: string, actor: AuditActor, maxRows = 300): Promise<T[]> {
  try {
    const q = query(collection(db, col), where('companyId', '==', actor.companyId), limit(maxRows));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as T);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, col);
  }
}

// ---------------------------------------------------------------------------
// Chart of Accounts & Double-Entry Journals
// ---------------------------------------------------------------------------
const DEFAULT_COA: { code: string; name: string; accountType: AccountHead['accountType'] }[] = [
  { code: '1001', name: 'Cash in Hand', accountType: 'Asset' },
  { code: '1002', name: 'Bank Account (Current)', accountType: 'Asset' },
  { code: '1100', name: 'Accounts Receivable (Debtors)', accountType: 'Asset' },
  { code: '1200', name: 'Inventory Stock Asset', accountType: 'Asset' },
  { code: '2001', name: 'Accounts Payable (Creditors)', accountType: 'Liability' },
  { code: '2101', name: 'Output CGST Payable', accountType: 'Liability' },
  { code: '2102', name: 'Output SGST Payable', accountType: 'Liability' },
  { code: '2103', name: 'Output IGST Payable', accountType: 'Liability' },
  { code: '2111', name: 'Input GST Credit', accountType: 'Asset' },
  { code: '3001', name: 'Owner Capital & Equity', accountType: 'Equity' },
  { code: '4001', name: 'EV & Spare Parts Sales Revenue', accountType: 'Income' },
  { code: '5001', name: 'Cost of Goods & Raw Materials', accountType: 'Expense' },
  { code: '5100', name: 'Factory & Operating Expenses', accountType: 'Expense' },
];

export async function listAccountsAndInit(actor: AuditActor): Promise<AccountHead[]> {
  const existing = await listCompanyDocs<AccountHead>('chart_of_accounts', actor);
  if (existing.length > 0) {
    return existing.sort((a, b) => a.code.localeCompare(b.code));
  }
  try {
    const batch = writeBatch(db);
    const created: AccountHead[] = [];
    for (const acc of DEFAULT_COA) {
      const id = `coa-${actor.companyId}-${acc.code}`;
      const row: AccountHead = {
        id,
        companyId: actor.companyId,
        code: acc.code,
        name: acc.name,
        accountType: acc.accountType,
        openingBalance: 0,
        status: 'active',
        createdBy: actor.uid,
      };
      batch.set(doc(db, 'chart_of_accounts', id), { ...row, createdAt: serverTimestamp() });
      created.push(row);
    }
    await batch.commit();
    return created;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'chart_of_accounts');
  }
}

export async function saveAccountHead(
  actor: AuditActor,
  data: Omit<AccountHead, 'id' | 'companyId' | 'createdAt' | 'createdBy'>,
  existingId?: string,
): Promise<string> {
  const id = existingId || slugifyId('coa', data.code);
  try {
    const batch = writeBatch(db);
    if (existingId) {
      batch.update(doc(db, 'chart_of_accounts', id), {
        code: data.code.trim(),
        name: data.name.trim(),
        accountType: data.accountType,
        openingBalance: Number(data.openingBalance) || 0,
        status: data.status,
      });
    } else {
      batch.set(doc(db, 'chart_of_accounts', id), {
        id,
        companyId: actor.companyId,
        ...data,
        code: data.code.trim(),
        name: data.name.trim(),
        openingBalance: Number(data.openingBalance) || 0,
        createdAt: serverTimestamp(),
        createdBy: actor.uid,
      });
    }
    await batch.commit();
    return id;
  } catch (err) {
    handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `chart_of_accounts/${id}`);
  }
}

export async function listJournalEntries(actor: AuditActor): Promise<JournalEntry[]> {
  const rows = await listCompanyDocs<JournalEntry>('journal_entries', actor, 400);
  return rows.sort((a, b) => (b.entryDate || '').localeCompare(a.entryDate || ''));
}

export async function postJournalEntry(
  actor: AuditActor,
  data: Omit<JournalEntry, 'id' | 'companyId' | 'totalDebit' | 'totalCredit' | 'createdAt' | 'createdBy'>,
): Promise<string> {
  const totalDebit = round2(data.lines.reduce((s, l) => s + (Number(l.debit) || 0), 0));
  const totalCredit = round2(data.lines.reduce((s, l) => s + (Number(l.credit) || 0), 0));
  if (totalDebit <= 0) {
    throw new Error('Journal entry total must be greater than zero.');
  }
  if (Math.abs(totalDebit - totalCredit) > 0.001) {
    throw new Error(`Double-entry imbalance: Debit ₹${totalDebit} must equal Credit ₹${totalCredit}.`);
  }

  const id = slugifyId('jrn', data.voucherNumber);
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'journal_entries', id), {
      id,
      companyId: actor.companyId,
      ...data,
      totalDebit,
      totalCredit,
      createdAt: serverTimestamp(),
      createdBy: actor.uid,
    });
    const logId = makeLogId();
    batch.set(doc(db, 'audit_logs', logId), {
      id: logId,
      companyId: actor.companyId,
      userId: actor.uid,
      userEmail: actor.email,
      userName: actor.displayName,
      module: 'accounts',
      action: 'POST_JOURNAL',
      entityType: 'JournalEntry',
      entityId: id,
      entityLabel: data.voucherNumber,
      summary: `Posted ${data.voucherType} voucher ${data.voucherNumber} (₹${totalDebit.toFixed(2)})`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `journal_entries/${id}`);
  }
}

export async function reverseJournalEntry(actor: AuditActor, entry: JournalEntry): Promise<string> {
  const reversedLines: JournalEntryLine[] = entry.lines.map((l) => ({
    accountId: l.accountId,
    accountCode: l.accountCode,
    accountName: l.accountName,
    debit: l.credit,
    credit: l.debit,
    narration: `Reversal of ${entry.voucherNumber}`,
  }));
  return postJournalEntry(actor, {
    voucherNumber: `REV-${entry.voucherNumber}`,
    voucherType: 'Reversal',
    entryDate: new Date().toISOString().slice(0, 10),
    referenceType: 'JournalReversal',
    referenceId: entry.id,
    referenceNumber: entry.voucherNumber,
    narration: `Reversal of ${entry.voucherNumber}: ${entry.narration}`,
    lines: reversedLines,
    reversedEntryId: entry.id,
  });
}

// ---------------------------------------------------------------------------
// Sales Orders & GST Tax Invoices
// ---------------------------------------------------------------------------
export async function listSalesOrders(actor: AuditActor): Promise<SalesOrder[]> {
  const rows = await listCompanyDocs<SalesOrder>('sales_orders', actor);
  return rows.sort((a, b) => (b.orderDate || '').localeCompare(a.orderDate || ''));
}

export async function saveSalesOrder(
  actor: AuditActor,
  data: Omit<SalesOrder, 'id' | 'companyId' | 'createdAt' | 'updatedAt' | 'createdBy' | 'updatedBy'>,
  existingId?: string,
): Promise<string> {
  const id = existingId || slugifyId('so', data.orderNumber);
  try {
    const batch = writeBatch(db);
    if (existingId) {
      batch.update(doc(db, 'sales_orders', id), {
        ...data,
        updatedAt: serverTimestamp(),
        updatedBy: actor.uid,
      });
    } else {
      batch.set(doc(db, 'sales_orders', id), {
        id,
        companyId: actor.companyId,
        ...data,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: actor.uid,
        updatedBy: actor.uid,
      });
    }
    const logId = makeLogId();
    batch.set(doc(db, 'audit_logs', logId), {
      id: logId,
      companyId: actor.companyId,
      branchId: data.branchId,
      warehouseId: data.warehouseId,
      userId: actor.uid,
      userEmail: actor.email,
      userName: actor.displayName,
      module: 'sales',
      action: existingId ? 'UPDATE' : 'CREATE',
      entityType: 'SalesOrder',
      entityId: id,
      entityLabel: data.orderNumber,
      summary: `${existingId ? 'Updated' : 'Created'} Sales Order ${data.orderNumber} for ${data.partyName} (₹${data.grandTotal.toFixed(2)})`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return id;
  } catch (err) {
    handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `sales_orders/${id}`);
  }
}

export async function listSalesInvoices(actor: AuditActor): Promise<SalesInvoice[]> {
  const rows = await listCompanyDocs<SalesInvoice>('sales_invoices', actor);
  return rows.sort((a, b) => (b.invoiceDate || '').localeCompare(a.invoiceDate || ''));
}

export async function postSalesInvoice(
  actor: AuditActor,
  data: Omit<SalesInvoice, 'id' | 'companyId' | 'createdAt' | 'updatedAt' | 'createdBy' | 'updatedBy'>,
  allowNegativeStock: boolean,
  serialsToAllocate: VehicleSerial[],
  options?: {
    dispatchRecord?: DispatchRecord | null;
    existingInvoices?: SalesInvoice[];
    allVehicleSerials?: VehicleSerial[];
    allComponentSerials?: ComponentSerial[];
  },
): Promise<string> {
  const id = slugifyId('inv', data.invoiceNumber);
  try {
    // 1. Verify linked Dispatch Challan READY FOR BILLING & prevent duplicate chassis billing
    const dispatchRec = options?.dispatchRecord ?? null;
    if (dispatchRec && data.invoiceType !== 'Proforma' && data.invoiceType !== 'Credit Note') {
      const check = validateDispatchForInvoicing(
        dispatchRec,
        options?.existingInvoices ?? [],
        options?.allVehicleSerials ?? serialsToAllocate,
      );
      if (!check.ok) {
        throw new Error(check.errors[0]);
      }
    }

    // 1b. Prevent duplicate billing of any chassis number
    if (data.invoiceType !== 'Proforma' && data.invoiceType !== 'Credit Note') {
      const requestedChassis = (data.vehicleSerialDetails ?? [])
        .map((d) => normalizeSerial(d.chassisNumber))
        .filter(Boolean);
      if (requestedChassis.length > 0 && options?.existingInvoices) {
        for (const existingInv of options.existingInvoices) {
          if (existingInv.invoiceType === 'Proforma' || existingInv.invoiceType === 'Credit Note' || existingInv.status === 'Returned') {
            continue;
          }
          for (const det of existingInv.vehicleSerialDetails ?? []) {
            const ch = normalizeSerial(det.chassisNumber);
            if (ch && requestedChassis.includes(ch)) {
              throw new Error(`Duplicate billing blocked: Chassis ${ch} is already invoiced on ${existingInv.invoiceNumber}.`);
            }
          }
        }
      }
    }

    // 1c. Verify vehicle serial availability (allow pre-assigned dispatch vehicles too)
    for (const ser of serialsToAllocate) {
      if (ser.invoiceNumber && data.invoiceType !== 'Proforma' && data.invoiceType !== 'Credit Note') {
        throw new Error(`Vehicle ${ser.chassisNumber} is already billed on Invoice ${ser.invoiceNumber}.`);
      }
      if (ser.lifecycleStatus !== 'Available' && !(dispatchRec && ser.dispatchId === dispatchRec.id)) {
        throw new Error(`Vehicle ${ser.chassisNumber} is not available (status: ${ser.lifecycleStatus}).`);
      }
    }

    // 2. Load current stock balances
    const balMap = new Map<string, StockBalance>();
    for (const item of data.items) {
      const balId = `${data.warehouseId}__${item.productId}`;
      const snap = await getDoc(doc(db, 'stock_balances', balId));
      if (snap.exists()) {
        balMap.set(balId, snap.data() as StockBalance);
      }
    }

    const accounts = await listAccountsAndInit(actor);
    const findAcc = (code: string) =>
      accounts.find((a) => a.code === code) ?? {
        id: `coa-${actor.companyId}-${code}`,
        code,
        name: code,
      };

    const batch = writeBatch(db);

    // 3. Create Invoice
    batch.set(doc(db, 'sales_invoices', id), {
      id,
      companyId: actor.companyId,
      ...data,
      status: data.balanceDue <= 0 ? 'Paid' : data.amountPaid > 0 ? 'Partially Paid' : 'Posted',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: actor.uid,
      updatedBy: actor.uid,
    });

    // 4. Deduct warehouse stock & insert permanent stock movements
    if (data.invoiceType !== 'Proforma' && data.invoiceType !== 'Credit Note') {
      for (const item of data.items) {
        const balId = `${data.warehouseId}__${item.productId}`;
        const bal = balMap.get(balId);
        const avail = bal?.availableQty ?? 0;
        if (!allowNegativeStock && avail < item.quantity) {
          throw new Error(`Insufficient stock for ${item.productName}. Available: ${avail}`);
        }
        if (bal) {
          batch.update(doc(db, 'stock_balances', balId), {
            availableQty: avail - item.quantity,
            updatedAt: serverTimestamp(),
          });
        }
        const moveId = makeMoveId();
        batch.set(doc(db, 'stock_movements', moveId), {
          id: moveId,
          companyId: actor.companyId,
          transactionType: 'SALES_OUTWARD',
          productId: item.productId,
          productCode: item.productCode,
          productName: item.productName,
          ...(item.vlModelId ? { vlModelId: item.vlModelId, vlModelCode: item.vlModelCode || '', vlModelName: item.vlModelName || '' } : {}),
          ...(item.colourId ? { colourId: item.colourId, colourCode: item.colourCode || '', colourName: item.colourName || '' } : {}),
          ...(item.batteryId ? { batteryId: item.batteryId, batteryCode: item.batteryCode || '', batteryName: item.batteryName || '' } : {}),
          ...(item.chargerId ? { chargerId: item.chargerId, chargerCode: item.chargerCode || '', chargerName: item.chargerName || '' } : {}),
          ...(item.bomVersion ? { bomVersion: item.bomVersion } : {}),
          quantity: -item.quantity,
          sourceWarehouseId: data.warehouseId,
          destinationWarehouseId: '',
          referenceType: 'SalesInvoice',
          referenceId: id,
          referenceNumber: data.invoiceNumber,
          remarks: `Sold to ${data.partyName} (${data.invoiceNumber})`,
          approvalStatus: 'Approved',
          transactionDate: data.invoiceDate,
          createdBy: actor.uid,
          createdAt: serverTimestamp(),
        });
      }

      // 5. Mark allocated vehicle serials & link invoice
      for (const ser of serialsToAllocate) {
        batch.update(doc(db, 'vehicle_serials', ser.id), {
          lifecycleStatus: 'Allocated',
          readyStatus: 'INVOICED',
          invoiceId: id,
          invoiceNumber: data.invoiceNumber,
          ...(data.partyType === 'Dealer'
            ? { dealerId: data.partyId, dealerName: data.partyName }
            : { customerId: data.partyId, customerName: data.partyName }),
          saleDate: data.invoiceDate,
          updatedAt: serverTimestamp(),
        });
        const shId = `sh-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        batch.set(doc(db, 'serial_number_history', shId), {
          id: shId,
          companyId: actor.companyId,
          warehouseId: data.warehouseId,
          componentType: 'Vehicle',
          serialNumber: normalizeSerial(ser.chassisNumber),
          chassisNumber: normalizeSerial(ser.chassisNumber),
          action: 'INVOICED',
          previousStatus: ser.readyStatus || ser.lifecycleStatus,
          nextStatus: 'INVOICED',
          referenceType: 'SalesInvoice',
          referenceId: id,
          referenceNumber: data.invoiceNumber,
          remarks: `Invoiced to ${data.partyName}${data.dispatchNumber ? ` (Challan: ${data.dispatchNumber})` : ''}`,
          actorName: actor.displayName,
          createdBy: actor.uid,
          createdAt: serverTimestamp(),
        });
      }

      // 5b. Link invoice back to Dispatch Challan & mark billed vehicles INVOICED
      if (dispatchRec) {
        const billedSet = new Set(
          (data.vehicleSerialDetails ?? []).map((d) => normalizeSerial(d.chassisNumber)).filter(Boolean),
        );
        const updatedDispatchVehicles = (dispatchRec.vehicles ?? []).map((v) => {
          const ch = normalizeSerial(v.chassisNumber);
          if (billedSet.size === 0 || billedSet.has(ch)) {
            return {
              ...v,
              readyStatus: 'INVOICED' as const,
              invoiceId: id,
              invoiceNumber: data.invoiceNumber,
            };
          }
          return v;
        });
        const invoicedCount = updatedDispatchVehicles.filter((v) => v.readyStatus === 'INVOICED' || v.invoiceId).length;
        const nextReadiness =
          updatedDispatchVehicles.length > 0 && invoicedCount === updatedDispatchVehicles.length
            ? 'INVOICED'
            : invoicedCount > 0
              ? 'PARTIALLY INVOICED'
              : dispatchRec.readinessStatus || 'READY FOR BILLING';
        const linkedIds = Array.from(new Set([...(dispatchRec.linkedInvoiceIds ?? []), id]));
        const linkedNos = Array.from(new Set([...(dispatchRec.linkedInvoiceNumbers ?? []), data.invoiceNumber]));
        batch.update(doc(db, 'dispatches', dispatchRec.id), {
          invoiceId: id,
          invoiceNumber: data.invoiceNumber,
          linkedInvoiceIds: linkedIds,
          linkedInvoiceNumbers: linkedNos,
          vehicles: updatedDispatchVehicles,
          readinessStatus: nextReadiness,
          updatedAt: serverTimestamp(),
          updatedBy: actor.uid,
        });

        // Stamp invoice link on component_serials allocated to this challan
        if (options?.allComponentSerials?.length) {
          const serialSet = new Set<string>();
          for (const d of data.vehicleSerialDetails ?? []) {
            [d.chassisNumber, d.motorNumber, d.controllerNumber, d.batteryNumber, d.chargerNumber]
              .map((x) => normalizeSerial(x))
              .filter(Boolean)
              .forEach((s) => serialSet.add(s));
          }
          for (const cs of options.allComponentSerials) {
            if (
              cs.allocatedDispatchId === dispatchRec.id &&
              (serialSet.size === 0 || serialSet.has(normalizeSerial(cs.serialNumber)))
            ) {
              batch.update(doc(db, 'component_serials', cs.id), {
                invoiceId: id,
                invoiceNumber: data.invoiceNumber,
                updatedAt: serverTimestamp(),
                updatedBy: actor.uid,
              });
            }
          }
        }
      }

      // 6. Update Customer / Dealer receivable balance
      if (data.partyId && data.balanceDue > 0) {
        const col = data.partyType === 'Dealer' ? 'dealers' : 'customers';
        const partySnap = await getDoc(doc(db, col, data.partyId));
        if (partySnap.exists()) {
          if (data.partyType === 'Dealer') {
            const d = partySnap.data() as Dealer;
            batch.update(doc(db, 'dealers', data.partyId), {
              outstandingAmount: round2((d.outstandingAmount || 0) + data.balanceDue),
              updatedAt: serverTimestamp(),
              updatedBy: actor.uid,
            });
          } else {
            const c = partySnap.data() as Customer;
            batch.update(doc(db, 'customers', data.partyId), {
              currentBalance: round2((c.currentBalance || 0) + data.balanceDue),
              updatedAt: serverTimestamp(),
              updatedBy: actor.uid,
            });
          }
        }
      }

      // 7. Post Balanced Double-Entry Accounting Journal
      if (data.grandTotal > 0) {
        const arAcc = findAcc('1100');
        const cashAcc = findAcc('1002');
        const salesAcc = findAcc('4001');
        const cgstAcc = findAcc('2101');
        const sgstAcc = findAcc('2102');
        const igstAcc = findAcc('2103');

        const lines: JournalEntryLine[] = [];
        if (data.balanceDue > 0) {
          lines.push({
            accountId: arAcc.id,
            accountCode: arAcc.code,
            accountName: arAcc.name,
            debit: round2(data.balanceDue),
            credit: 0,
            narration: `Receivable: ${data.partyName}`,
          });
        }
        if (data.amountPaid > 0) {
          lines.push({
            accountId: cashAcc.id,
            accountCode: cashAcc.code,
            accountName: cashAcc.name,
            debit: round2(data.amountPaid),
            credit: 0,
            narration: `Receipt on ${data.invoiceNumber}`,
          });
        }
        const salesCredit = round2(data.taxableTotal + data.roundOff);
        if (salesCredit > 0) {
          lines.push({
            accountId: salesAcc.id,
            accountCode: salesAcc.code,
            accountName: salesAcc.name,
            debit: 0,
            credit: salesCredit,
            narration: `Sales Revenue ${data.invoiceNumber}`,
          });
        }
        if (data.cgstTotal > 0) {
          lines.push({
            accountId: cgstAcc.id,
            accountCode: cgstAcc.code,
            accountName: cgstAcc.name,
            debit: 0,
            credit: round2(data.cgstTotal),
          });
        }
        if (data.sgstTotal > 0) {
          lines.push({
            accountId: sgstAcc.id,
            accountCode: sgstAcc.code,
            accountName: sgstAcc.name,
            debit: 0,
            credit: round2(data.sgstTotal),
          });
        }
        if (data.igstTotal > 0) {
          lines.push({
            accountId: igstAcc.id,
            accountCode: igstAcc.code,
            accountName: igstAcc.name,
            debit: 0,
            credit: round2(data.igstTotal),
          });
        }

        const totalDebit = round2(lines.reduce((s, l) => s + l.debit, 0));
        const totalCredit = round2(lines.reduce((s, l) => s + l.credit, 0));
        // Adjust minor 0.01 rounding if needed to guarantee strict debit == credit
        if (Math.abs(totalDebit - totalCredit) > 0 && lines.length > 0) {
          const salesLine = lines.find((l) => l.credit > 0);
          if (salesLine) {
            salesLine.credit = round2(salesLine.credit + (totalDebit - totalCredit));
          }
        }
        const finalDebit = round2(lines.reduce((s, l) => s + l.debit, 0));
        const finalCredit = round2(lines.reduce((s, l) => s + l.credit, 0));

        if (finalDebit > 0 && finalDebit === finalCredit) {
          const jId = slugifyId('jrn', data.invoiceNumber);
          batch.set(doc(db, 'journal_entries', jId), {
            id: jId,
            companyId: actor.companyId,
            voucherNumber: `JV-${data.invoiceNumber}`,
            voucherType: 'Sales',
            entryDate: data.invoiceDate,
            referenceType: 'SalesInvoice',
            referenceId: id,
            referenceNumber: data.invoiceNumber,
            narration: `Sales Invoice ${data.invoiceNumber} — ${data.partyName}`,
            lines,
            totalDebit: finalDebit,
            totalCredit: finalCredit,
            createdAt: serverTimestamp(),
            createdBy: actor.uid,
          });
        }
      }

      // 8. Mirror invoice & immediate receipt into append-only Dealer/Customer Ledger
      if (data.partyId && data.grandTotal > 0) {
        const dueDate = new Date(`${data.invoiceDate || new Date().toISOString().slice(0, 10)}T00:00:00Z`);
        dueDate.setUTCDate(dueDate.getUTCDate() + 30);
        const dueStr = Number.isNaN(dueDate.getTime()) ? '' : dueDate.toISOString().slice(0, 10);
        const invTxType = data.invoiceType === 'Debit Note' ? 'DEBIT_NOTE' : 'SALES_INVOICE';
        const ldgInvId = buildLedgerIdempotencyKey(data.partyType, data.partyId, invTxType, id);
        batch.set(doc(db, 'ledger_transactions', ldgInvId), {
          id: ldgInvId,
          companyId: actor.companyId,
          branchId: data.branchId,
          partyType: data.partyType,
          partyId: data.partyId,
          partyCode: '',
          partyName: data.partyName,
          txType: invTxType,
          txDate: data.invoiceDate,
          dueDate: dueStr,
          referenceType: 'SalesInvoice',
          referenceId: id,
          referenceNumber: data.invoiceNumber,
          voucherId: '',
          voucherNumber: `JV-${data.invoiceNumber}`,
          paymentMode: 'Adjustment',
          debit: round2(data.grandTotal),
          credit: 0,
          notes: `${data.invoiceType} posted for ${data.partyName}`,
          idempotencyKey: ldgInvId,
          createdBy: actor.uid,
          createdAt: serverTimestamp(),
        });
        if (data.amountPaid > 0) {
          const ldgPayId = buildLedgerIdempotencyKey(data.partyType, data.partyId, 'PAYMENT_RECEIVED', `${id}-init`);
          batch.set(doc(db, 'ledger_transactions', ldgPayId), {
            id: ldgPayId,
            companyId: actor.companyId,
            branchId: data.branchId,
            partyType: data.partyType,
            partyId: data.partyId,
            partyCode: '',
            partyName: data.partyName,
            txType: 'PAYMENT_RECEIVED',
            txDate: data.invoiceDate,
            dueDate: '',
            referenceType: 'SalesInvoice',
            referenceId: id,
            referenceNumber: data.invoiceNumber,
            voucherId: '',
            voucherNumber: `JV-${data.invoiceNumber}`,
            paymentMode: 'Bank',
            debit: 0,
            credit: round2(data.amountPaid),
            notes: `Initial receipt against ${data.invoiceNumber}`,
            idempotencyKey: ldgPayId,
            createdBy: actor.uid,
            createdAt: serverTimestamp(),
          });
        }
      }
    } else if (data.invoiceType === 'Proforma' && data.partyId) {
      const ldgProId = buildLedgerIdempotencyKey(data.partyType, data.partyId, 'PROFORMA_REF', id);
      batch.set(doc(db, 'ledger_transactions', ldgProId), {
        id: ldgProId,
        companyId: actor.companyId,
        branchId: data.branchId,
        partyType: data.partyType,
        partyId: data.partyId,
        partyCode: '',
        partyName: data.partyName,
        txType: 'PROFORMA_REF',
        txDate: data.invoiceDate,
        dueDate: '',
        referenceType: 'Proforma',
        referenceId: id,
        referenceNumber: data.invoiceNumber,
        voucherId: '',
        voucherNumber: '',
        paymentMode: 'Adjustment',
        debit: 0,
        credit: 0,
        notes: `Proforma reference (₹${round2(data.grandTotal).toFixed(2)})`,
        idempotencyKey: ldgProId,
        createdBy: actor.uid,
        createdAt: serverTimestamp(),
      });
    } else if (data.invoiceType === 'Credit Note' && data.partyId && data.grandTotal > 0) {
      const ldgCnId = buildLedgerIdempotencyKey(data.partyType, data.partyId, 'CREDIT_NOTE', id);
      batch.set(doc(db, 'ledger_transactions', ldgCnId), {
        id: ldgCnId,
        companyId: actor.companyId,
        branchId: data.branchId,
        partyType: data.partyType,
        partyId: data.partyId,
        partyCode: '',
        partyName: data.partyName,
        txType: 'CREDIT_NOTE',
        txDate: data.invoiceDate,
        dueDate: '',
        referenceType: 'CreditNote',
        referenceId: id,
        referenceNumber: data.invoiceNumber,
        voucherId: '',
        voucherNumber: data.invoiceNumber,
        paymentMode: 'Adjustment',
        debit: 0,
        credit: round2(data.grandTotal),
        notes: `Credit Note issued to ${data.partyName}`,
        idempotencyKey: ldgCnId,
        createdBy: actor.uid,
        createdAt: serverTimestamp(),
      });
    }

    if (data.salesOrderId) {
      batch.update(doc(db, 'sales_orders', data.salesOrderId), {
        status: 'Invoiced',
        updatedAt: serverTimestamp(),
        updatedBy: actor.uid,
      });
    }

    const logId = makeLogId();
    batch.set(doc(db, 'audit_logs', logId), {
      id: logId,
      companyId: actor.companyId,
      branchId: data.branchId,
      warehouseId: data.warehouseId,
      userId: actor.uid,
      userEmail: actor.email,
      userName: actor.displayName,
      module: 'invoices',
      action: 'POST_INVOICE',
      entityType: 'SalesInvoice',
      entityId: id,
      entityLabel: data.invoiceNumber,
      summary: `Posted ${data.invoiceType} ${data.invoiceNumber} for ${data.partyName} (₹${data.grandTotal.toFixed(2)})`,
      status: 'success',
      createdAt: serverTimestamp(),
    });

    await batch.commit();
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `sales_invoices/${id}`);
  }
}

export async function recordInvoicePayment(
  actor: AuditActor,
  invoice: SalesInvoice,
  paymentAmount: number,
  paymentMode: 'Cash' | 'Bank',
): Promise<void> {
  const amt = round2(Math.min(invoice.balanceDue, Math.max(0, paymentAmount)));
  if (amt <= 0) throw new Error('Payment amount must be greater than zero.');
  try {
    const accounts = await listAccountsAndInit(actor);
    const arAcc = accounts.find((a) => a.code === '1100')!;
    const bankAcc = accounts.find((a) => a.code === (paymentMode === 'Cash' ? '1001' : '1002'))!;

    const batch = writeBatch(db);
    const nextPaid = round2(invoice.amountPaid + amt);
    const nextDue = round2(Math.max(0, invoice.grandTotal - nextPaid));
    batch.update(doc(db, 'sales_invoices', invoice.id), {
      amountPaid: nextPaid,
      balanceDue: nextDue,
      status: nextDue <= 0 ? 'Paid' : 'Partially Paid',
      updatedAt: serverTimestamp(),
      updatedBy: actor.uid,
    });

    if (invoice.partyId) {
      const col = invoice.partyType === 'Dealer' ? 'dealers' : 'customers';
      const pSnap = await getDoc(doc(db, col, invoice.partyId));
      if (pSnap.exists()) {
        if (invoice.partyType === 'Dealer') {
          const d = pSnap.data() as Dealer;
          batch.update(doc(db, 'dealers', invoice.partyId), {
            outstandingAmount: round2(Math.max(0, (d.outstandingAmount || 0) - amt)),
            updatedAt: serverTimestamp(),
            updatedBy: actor.uid,
          });
        } else {
          const c = pSnap.data() as Customer;
          batch.update(doc(db, 'customers', invoice.partyId), {
            currentBalance: round2(Math.max(0, (c.currentBalance || 0) - amt)),
            updatedAt: serverTimestamp(),
            updatedBy: actor.uid,
          });
        }
      }
    }

    const jId = slugifyId('rcp', invoice.invoiceNumber);
    const vchNo = `RCP-${invoice.invoiceNumber}-${Date.now().toString().slice(-4)}`;
    batch.set(doc(db, 'journal_entries', jId), {
      id: jId,
      companyId: actor.companyId,
      voucherNumber: vchNo,
      voucherType: 'Receipt',
      entryDate: new Date().toISOString().slice(0, 10),
      referenceType: 'SalesInvoice',
      referenceId: invoice.id,
      referenceNumber: invoice.invoiceNumber,
      narration: `Payment received (${paymentMode}) for ${invoice.invoiceNumber}`,
      lines: [
        { accountId: bankAcc.id, accountCode: bankAcc.code, accountName: bankAcc.name, debit: amt, credit: 0 },
        { accountId: arAcc.id, accountCode: arAcc.code, accountName: arAcc.name, debit: 0, credit: amt },
      ],
      totalDebit: amt,
      totalCredit: amt,
      createdAt: serverTimestamp(),
      createdBy: actor.uid,
    });

    if (invoice.partyId) {
      const payTxType = nextDue <= 0 ? 'PAYMENT_RECEIVED' : 'PARTIAL_PAYMENT';
      const ldgPayId = buildLedgerIdempotencyKey(
        invoice.partyType,
        invoice.partyId,
        payTxType,
        `${invoice.id}-${vchNo}`,
      );
      batch.set(doc(db, 'ledger_transactions', ldgPayId), {
        id: ldgPayId,
        companyId: actor.companyId,
        branchId: invoice.branchId,
        partyType: invoice.partyType,
        partyId: invoice.partyId,
        partyCode: '',
        partyName: invoice.partyName,
        txType: payTxType,
        txDate: new Date().toISOString().slice(0, 10),
        dueDate: '',
        referenceType: 'SalesInvoice',
        referenceId: invoice.id,
        referenceNumber: invoice.invoiceNumber,
        voucherId: jId,
        voucherNumber: vchNo,
        paymentMode,
        debit: 0,
        credit: amt,
        notes: `${payTxType === 'PAYMENT_RECEIVED' ? 'Full' : 'Partial'} payment (${paymentMode}) for ${invoice.invoiceNumber}`,
        idempotencyKey: ldgPayId,
        createdBy: actor.uid,
        createdAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `sales_invoices/${invoice.id}`);
  }
}

// ---------------------------------------------------------------------------
// Expenses
// ---------------------------------------------------------------------------
export async function listExpenses(actor: AuditActor): Promise<ExpenseRecord[]> {
  const rows = await listCompanyDocs<ExpenseRecord>('expenses', actor);
  return rows.sort((a, b) => (b.expenseDate || '').localeCompare(a.expenseDate || ''));
}

export async function saveExpense(
  actor: AuditActor,
  data: Omit<ExpenseRecord, 'id' | 'companyId' | 'createdAt' | 'createdBy'>,
): Promise<string> {
  const id = slugifyId('exp', data.voucherNumber);
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'expenses', id), {
      id,
      companyId: actor.companyId,
      ...data,
      createdAt: serverTimestamp(),
      createdBy: actor.uid,
    });
    const logId = makeLogId();
    batch.set(doc(db, 'audit_logs', logId), {
      id: logId,
      companyId: actor.companyId,
      branchId: data.branchId,
      warehouseId: data.warehouseId,
      userId: actor.uid,
      userEmail: actor.email,
      userName: actor.displayName,
      module: 'expenses',
      action: 'CREATE',
      entityType: 'ExpenseRecord',
      entityId: id,
      entityLabel: data.voucherNumber,
      summary: `Submitted expense ${data.voucherNumber} (${data.category}: ₹${data.totalAmount.toFixed(2)})`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `expenses/${id}`);
  }
}

export async function approveOrRejectExpense(
  actor: AuditActor,
  exp: ExpenseRecord,
  decision: 'Approved' | 'Rejected',
): Promise<void> {
  try {
    const accounts = await listAccountsAndInit(actor);
    const expAcc = accounts.find((a) => a.code === '5100')!;
    const payAcc = accounts.find((a) => a.code === (exp.paymentMode === 'Cash' ? '1001' : '1002'))!;

    const batch = writeBatch(db);
    batch.update(doc(db, 'expenses', exp.id), {
      status: decision,
      approvedBy: actor.displayName,
    });

    if (decision === 'Approved' && exp.totalAmount > 0) {
      const jId = slugifyId('jexp', exp.voucherNumber);
      batch.set(doc(db, 'journal_entries', jId), {
        id: jId,
        companyId: actor.companyId,
        voucherNumber: `EXP-${exp.voucherNumber}`,
        voucherType: 'Expense',
        entryDate: exp.expenseDate,
        referenceType: 'Expense',
        referenceId: exp.id,
        referenceNumber: exp.voucherNumber,
        narration: `${exp.category}: ${exp.description}`,
        lines: [
          { accountId: expAcc.id, accountCode: expAcc.code, accountName: expAcc.name, debit: exp.totalAmount, credit: 0 },
          { accountId: payAcc.id, accountCode: payAcc.code, accountName: payAcc.name, debit: 0, credit: exp.totalAmount },
        ],
        totalDebit: exp.totalAmount,
        totalCredit: exp.totalAmount,
        createdAt: serverTimestamp(),
        createdBy: actor.uid,
      });
    }

    const logId = makeLogId();
    batch.set(doc(db, 'audit_logs', logId), {
      id: logId,
      companyId: actor.companyId,
      userId: actor.uid,
      userEmail: actor.email,
      userName: actor.displayName,
      module: 'expenses',
      action: decision.toUpperCase(),
      entityType: 'ExpenseRecord',
      entityId: exp.id,
      entityLabel: exp.voucherNumber,
      summary: `${decision} expense ${exp.voucherNumber} (₹${exp.totalAmount.toFixed(2)})`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `expenses/${exp.id}`);
  }
}
