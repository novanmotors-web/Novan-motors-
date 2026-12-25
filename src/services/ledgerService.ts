import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase.ts';
import { round2 } from '../lib/gstEngine.ts';
import { buildLedgerIdempotencyKey, ledgerDelta } from '../lib/modelAndLedger.ts';
import { slugifyId } from '../lib/validators.ts';
import type { AuditActor } from './erpService.ts';
import { listAccountsAndInit } from './salesFinanceService.ts';
import type {
  Customer,
  Dealer,
  JournalEntryLine,
  LedgerPartyType,
  LedgerTransaction,
  LedgerTxType,
  PurchaseInvoice,
  PurchaseOrderItem,
  Supplier,
} from '../types/erp.ts';

function makeLogId(): string {
  return `log-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function isFirestoreError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    typeof (err as { code: unknown }).code === 'string'
  );
}

export async function listLedgerTransactions(
  actor: AuditActor,
  partyType?: LedgerPartyType,
  partyId?: string,
): Promise<LedgerTransaction[]> {
  try {
    const constraints = [where('companyId', '==', actor.companyId)];
    if (partyType) constraints.push(where('partyType', '==', partyType));
    if (partyId) constraints.push(where('partyId', '==', partyId));
    const q = query(collection(db, 'ledger_transactions'), ...constraints, limit(500));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as LedgerTransaction)
      .sort((a, b) => (b.txDate || '').localeCompare(a.txDate || ''));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'ledger_transactions');
  }
}

export async function listPurchaseInvoices(actor: AuditActor): Promise<PurchaseInvoice[]> {
  try {
    const q = query(
      collection(db, 'purchase_invoices'),
      where('companyId', '==', actor.companyId),
      limit(300),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as PurchaseInvoice)
      .sort((a, b) => (b.invoiceDate || '').localeCompare(a.invoiceDate || ''));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'purchase_invoices');
  }
}

export interface PostLedgerEntryInput {
  partyType: LedgerPartyType;
  partyId: string;
  partyCode: string;
  partyName: string;
  txType: LedgerTxType;
  txDate: string;
  dueDate?: string;
  amount: number;
  referenceType: string;
  referenceId: string;
  referenceNumber: string;
  voucherNumber?: string;
  paymentMode?: LedgerTransaction['paymentMode'];
  notes: string;
  branchId?: string;
  /** Optional explicit debit/credit override (otherwise inferred from partyType + txType) */
  debit?: number;
  credit?: number;
  /** Skip balanced GL posting only for non-financial reference rows (e.g., GRN_REF/PROFORMA_REF) */
  skipJournal?: boolean;
}

export function resolveDebitCredit(
  partyType: LedgerPartyType,
  txType: LedgerTxType,
  amount: number,
): { debit: number; credit: number } {
  const amt = round2(Math.max(0, amount));
  if (txType === 'PROFORMA_REF' || txType === 'GRN_REF') {
    return { debit: 0, credit: 0 };
  }
  if (partyType === 'Vendor') {
    // Payable increases on Credit, decreases on Debit
    if (txType === 'PURCHASE_INVOICE' || txType === 'CREDIT_NOTE' || txType === 'OPENING') {
      return { debit: 0, credit: amt };
    }
    return { debit: amt, credit: 0 };
  }
  // Dealer & Customer (Receivable): increases on Debit, decreases on Credit
  if (txType === 'SALES_INVOICE' || txType === 'DEBIT_NOTE' || txType === 'REFUND' || txType === 'OPENING') {
    return { debit: amt, credit: 0 };
  }
  return { debit: 0, credit: amt };
}

export async function postPartyLedgerEntry(
  actor: AuditActor,
  input: PostLedgerEntryInput,
): Promise<{ ledgerId: string; voucherNumber: string }> {
  const { debit, credit } =
    input.debit !== undefined || input.credit !== undefined
      ? { debit: round2(Math.max(0, input.debit || 0)), credit: round2(Math.max(0, input.credit || 0)) }
      : resolveDebitCredit(input.partyType, input.txType, input.amount);

  const isRefOnly = input.txType === 'PROFORMA_REF' || input.txType === 'GRN_REF';
  if (!isRefOnly && debit <= 0 && credit <= 0) {
    throw new Error('Transaction amount must be greater than zero.');
  }

  const idempotencyKey = buildLedgerIdempotencyKey(
    input.partyType,
    input.partyId,
    input.txType,
    input.referenceId || input.referenceNumber,
  );
  const voucherNumber =
    input.voucherNumber?.trim() ||
    `VCH-${input.txType.slice(0, 3)}-${Date.now().toString().slice(-5)}`;

  const shouldPostJournal = !input.skipJournal && !isRefOnly && (debit > 0 || credit > 0);
  const accounts = shouldPostJournal ? await listAccountsAndInit(actor) : [];
  const findAcc = (code: string) =>
    accounts.find((a) => a.code === code) ?? {
      id: `coa-${actor.companyId}-${code}`,
      code,
      name: code,
    };

  const partyCol =
    input.partyType === 'Dealer'
      ? 'dealers'
      : input.partyType === 'Customer'
        ? 'customers'
        : 'suppliers';

  try {
    await runTransaction(db, async (tx) => {
      // Phase 1: Reads
      const ldgRef = doc(db, 'ledger_transactions', idempotencyKey);
      const existingLdg = await tx.get(ldgRef);
      if (existingLdg.exists()) {
        throw new Error(
          `Duplicate posting blocked: ${input.txType} for ${input.referenceNumber} is already posted in the ledger.`,
        );
      }

      const partyRef = doc(db, partyCol, input.partyId);
      const partySnap = await tx.get(partyRef);
      if (!partySnap.exists()) {
        throw new Error(`${input.partyType} record not found.`);
      }

      // Optional purchase invoice update when paying a vendor bill
      const piRef =
        input.partyType === 'Vendor' &&
        input.referenceType === 'PurchaseInvoice' &&
        input.referenceId
          ? doc(db, 'purchase_invoices', input.referenceId)
          : null;
      const piSnap = piRef ? await tx.get(piRef) : null;

      // Phase 2: Atomic writes
      const ldgDoc: Omit<LedgerTransaction, 'createdAt'> = {
        id: idempotencyKey,
        companyId: actor.companyId,
        branchId: input.branchId || '',
        partyType: input.partyType,
        partyId: input.partyId,
        partyCode: input.partyCode,
        partyName: input.partyName,
        txType: input.txType,
        txDate: input.txDate,
        dueDate: input.dueDate || '',
        referenceType: input.referenceType,
        referenceId: input.referenceId,
        referenceNumber: input.referenceNumber,
        voucherId: '',
        voucherNumber,
        paymentMode: input.paymentMode || 'Bank',
        debit,
        credit,
        notes: input.notes.trim(),
        idempotencyKey,
        createdBy: actor.uid,
      };

      const jId = shouldPostJournal ? slugifyId('jrn', voucherNumber) : '';
      if (jId) ldgDoc.voucherId = jId;

      tx.set(ldgRef, { ...ldgDoc, createdAt: serverTimestamp() });

      // Update party balance strictly via delta
      const delta = ledgerDelta(input.partyType, debit, credit);
      if (!isRefOnly && delta !== 0) {
        if (input.partyType === 'Dealer') {
          const d = partySnap.data() as Dealer;
          tx.update(partyRef, {
            outstandingAmount: round2((d.outstandingAmount || 0) + delta),
            updatedAt: serverTimestamp(),
            updatedBy: actor.uid,
          });
        } else if (input.partyType === 'Customer') {
          const c = partySnap.data() as Customer;
          tx.update(partyRef, {
            currentBalance: round2((c.currentBalance || 0) + delta),
            updatedAt: serverTimestamp(),
            updatedBy: actor.uid,
          });
        } else {
          const s = partySnap.data() as Supplier;
          tx.update(partyRef, {
            payableAmount: round2((s.payableAmount || 0) + delta),
            updatedAt: serverTimestamp(),
            updatedBy: actor.uid,
          });
        }
      }

      if (piRef && piSnap && piSnap.exists() && debit > 0) {
        const pi = piSnap.data() as PurchaseInvoice;
        const nextPaid = round2((pi.amountPaid || 0) + debit);
        const nextDue = round2(Math.max(0, pi.grandTotal - nextPaid));
        tx.update(piRef, {
          amountPaid: nextPaid,
          balanceDue: nextDue,
          paymentStatus: nextDue <= 0.01 ? 'Paid' : 'Partially Paid',
          updatedAt: serverTimestamp(),
          updatedBy: actor.uid,
        });
      }

      // Balanced Double-Entry Journal Entry
      if (shouldPostJournal && jId) {
        const amt = round2(Math.max(debit, credit));
        const cashBankAcc = findAcc(input.paymentMode === 'Cash' ? '1001' : '1002');
        const arAcc = findAcc('1100');
        const apAcc = findAcc('2001');
        const eqAcc = findAcc('3001');
        const salesAcc = findAcc('4001');
        const cogsAcc = findAcc('5001');

        let lines: JournalEntryLine[] = [];
        let vType: 'Receipt' | 'Payment' | 'Journal' | 'Purchase' | 'Sales' = 'Journal';

        if (input.partyType === 'Vendor') {
          if (debit > 0) {
            vType = 'Payment';
            const offset =
              input.txType === 'PURCHASE_RETURN' || input.txType === 'DEBIT_NOTE'
                ? cogsAcc
                : cashBankAcc;
            lines = [
              { accountId: apAcc.id, accountCode: apAcc.code, accountName: apAcc.name, debit: amt, credit: 0, narration: `${input.txType}: ${input.partyName}` },
              { accountId: offset.id, accountCode: offset.code, accountName: offset.name, debit: 0, credit: amt, narration: input.referenceNumber },
            ];
          } else {
            vType = input.txType === 'OPENING' ? 'Journal' : 'Purchase';
            const offset = input.txType === 'OPENING' ? eqAcc : cogsAcc;
            lines = [
              { accountId: offset.id, accountCode: offset.code, accountName: offset.name, debit: amt, credit: 0, narration: `${input.txType}: ${input.partyName}` },
              { accountId: apAcc.id, accountCode: apAcc.code, accountName: apAcc.name, debit: 0, credit: amt, narration: input.referenceNumber },
            ];
          }
        } else {
          if (credit > 0) {
            vType = 'Receipt';
            const offset =
              input.txType === 'CREDIT_NOTE' ||
              input.txType === 'SALES_RETURN' ||
              input.txType === 'DISCOUNT_ADJUSTMENT'
                ? salesAcc
                : cashBankAcc;
            lines = [
              { accountId: offset.id, accountCode: offset.code, accountName: offset.name, debit: amt, credit: 0, narration: `${input.txType}: ${input.partyName}` },
              { accountId: arAcc.id, accountCode: arAcc.code, accountName: arAcc.name, debit: 0, credit: amt, narration: input.referenceNumber },
            ];
          } else {
            vType = input.txType === 'OPENING' ? 'Journal' : 'Sales';
            const offset =
              input.txType === 'OPENING'
                ? eqAcc
                : input.txType === 'REFUND'
                  ? cashBankAcc
                  : salesAcc;
            lines = [
              { accountId: arAcc.id, accountCode: arAcc.code, accountName: arAcc.name, debit: amt, credit: 0, narration: `${input.txType}: ${input.partyName}` },
              { accountId: offset.id, accountCode: offset.code, accountName: offset.name, debit: 0, credit: amt, narration: input.referenceNumber },
            ];
          }
        }

        tx.set(doc(db, 'journal_entries', jId), {
          id: jId,
          companyId: actor.companyId,
          voucherNumber,
          voucherType: vType,
          entryDate: input.txDate,
          referenceType: `${input.partyType}Ledger`,
          referenceId: idempotencyKey,
          referenceNumber: input.referenceNumber,
          narration: `${input.partyType} Ledger ${input.txType} — ${input.partyName} (${input.notes || input.referenceNumber})`,
          lines,
          totalDebit: amt,
          totalCredit: amt,
          createdAt: serverTimestamp(),
          createdBy: actor.uid,
        });
      }

      const logId = makeLogId();
      const modKey =
        input.partyType === 'Dealer'
          ? 'dealer_ledger'
          : input.partyType === 'Customer'
            ? 'customer_ledger'
            : 'vendor_ledger';
      tx.set(doc(db, 'audit_logs', logId), {
        id: logId,
        companyId: actor.companyId,
        branchId: input.branchId || '',
        userId: actor.uid,
        userEmail: actor.email,
        userName: actor.displayName,
        module: modKey,
        action: `POST_${input.txType}`,
        entityType: 'LedgerTransaction',
        entityId: idempotencyKey,
        entityLabel: `${input.partyCode} · ${input.referenceNumber}`,
        summary: `Posted ${input.txType} for ${input.partyType} ${input.partyName} (Dr ₹${debit.toFixed(2)} / Cr ₹${credit.toFixed(2)})`,
        status: 'success',
        createdAt: serverTimestamp(),
      });
    });

    return { ledgerId: idempotencyKey, voucherNumber };
  } catch (err) {
    if (err instanceof Error && !isFirestoreError(err)) throw err;
    handleFirestoreError(err, OperationType.CREATE, `ledger_transactions/${idempotencyKey}`);
  }
}

export async function postPurchaseInvoiceAndLedger(
  actor: AuditActor,
  data: {
    branchId: string;
    warehouseId: string;
    invoiceNumber: string;
    supplierInvoiceNumber: string;
    invoiceDate: string;
    dueDate: string;
    poId?: string;
    poNumber?: string;
    grnId?: string;
    grnNumber?: string;
    supplier: Supplier;
    taxableTotal: number;
    gstTotal: number;
    grandTotal: number;
    remarks: string;
    items: PurchaseOrderItem[];
  },
): Promise<{ purchaseInvoiceId: string; ledgerId: string }> {
  const grandTotal = round2(data.grandTotal);
  if (grandTotal <= 0) throw new Error('Purchase invoice total must be greater than zero.');

  const piId = slugifyId('pinv', data.invoiceNumber);
  const idempotencyKey = buildLedgerIdempotencyKey(
    'Vendor',
    data.supplier.id,
    'PURCHASE_INVOICE',
    data.supplierInvoiceNumber || data.invoiceNumber,
  );
  const accounts = await listAccountsAndInit(actor);
  const findAcc = (code: string) =>
    accounts.find((a) => a.code === code) ?? {
      id: `coa-${actor.companyId}-${code}`,
      code,
      name: code,
    };

  try {
    await runTransaction(db, async (tx) => {
      const ldgRef = doc(db, 'ledger_transactions', idempotencyKey);
      const ldgSnap = await tx.get(ldgRef);
      if (ldgSnap.exists()) {
        throw new Error(
          `Supplier invoice "${data.supplierInvoiceNumber || data.invoiceNumber}" has already been posted to ${data.supplier.name}'s Vendor Ledger.`,
        );
      }

      const supRef = doc(db, 'suppliers', data.supplier.id);
      const supSnap = await tx.get(supRef);
      if (!supSnap.exists()) throw new Error('Supplier record not found.');
      const liveSup = supSnap.data() as Supplier;

      const piDoc: Omit<PurchaseInvoice, 'createdAt' | 'updatedAt'> = {
        id: piId,
        companyId: actor.companyId,
        branchId: data.branchId,
        warehouseId: data.warehouseId,
        invoiceNumber: data.invoiceNumber.trim(),
        supplierInvoiceNumber: data.supplierInvoiceNumber.trim(),
        invoiceDate: data.invoiceDate,
        dueDate: data.dueDate,
        poId: data.poId || '',
        poNumber: data.poNumber || '',
        grnId: data.grnId || '',
        grnNumber: data.grnNumber || '',
        supplierId: liveSup.id,
        supplierCode: liveSup.code,
        supplierName: liveSup.name,
        supplierGstin: liveSup.gstin || '',
        taxableTotal: round2(data.taxableTotal),
        gstTotal: round2(data.gstTotal),
        grandTotal,
        amountPaid: 0,
        balanceDue: grandTotal,
        paymentStatus: 'Unpaid',
        remarks: data.remarks.trim(),
        items: data.items,
        status: 'Posted',
        createdBy: actor.uid,
        updatedBy: actor.uid,
      };
      tx.set(doc(db, 'purchase_invoices', piId), {
        ...piDoc,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const jId = slugifyId('jpv', data.invoiceNumber);
      const voucherNumber = `PV-${data.invoiceNumber}`;
      tx.set(ldgRef, {
        id: idempotencyKey,
        companyId: actor.companyId,
        branchId: data.branchId,
        partyType: 'Vendor',
        partyId: liveSup.id,
        partyCode: liveSup.code,
        partyName: liveSup.name,
        txType: 'PURCHASE_INVOICE',
        txDate: data.invoiceDate,
        dueDate: data.dueDate,
        referenceType: 'PurchaseInvoice',
        referenceId: piId,
        referenceNumber: data.supplierInvoiceNumber || data.invoiceNumber,
        voucherId: jId,
        voucherNumber,
        paymentMode: 'Adjustment',
        debit: 0,
        credit: grandTotal,
        notes: [
          data.poNumber ? `PO: ${data.poNumber}` : '',
          data.grnNumber ? `GRN: ${data.grnNumber}` : '',
          data.remarks.trim(),
        ]
          .filter(Boolean)
          .join(' · '),
        idempotencyKey,
        createdBy: actor.uid,
        createdAt: serverTimestamp(),
      });

      tx.update(supRef, {
        payableAmount: round2((liveSup.payableAmount || 0) + grandTotal),
        updatedAt: serverTimestamp(),
        updatedBy: actor.uid,
      });

      const invAcc = findAcc('1200');
      const inputGstAcc = findAcc('2111');
      const apAcc = findAcc('2001');
      const taxable = round2(data.taxableTotal);
      const gst = round2(data.gstTotal);
      const adjTaxable = round2(grandTotal - gst);

      const lines: JournalEntryLine[] = [];
      if (adjTaxable > 0) {
        lines.push({ accountId: invAcc.id, accountCode: invAcc.code, accountName: invAcc.name, debit: adjTaxable, credit: 0, narration: `Purchase ${data.invoiceNumber}` });
      }
      if (gst > 0) {
        lines.push({ accountId: inputGstAcc.id, accountCode: inputGstAcc.code, accountName: inputGstAcc.name, debit: gst, credit: 0, narration: `Input GST (${data.supplier.name})` });
      }
      lines.push({ accountId: apAcc.id, accountCode: apAcc.code, accountName: apAcc.name, debit: 0, credit: grandTotal, narration: `Payable: ${data.supplier.name}` });

      tx.set(doc(db, 'journal_entries', jId), {
        id: jId,
        companyId: actor.companyId,
        voucherNumber,
        voucherType: 'Purchase',
        entryDate: data.invoiceDate,
        referenceType: 'PurchaseInvoice',
        referenceId: piId,
        referenceNumber: data.invoiceNumber,
        narration: `Purchase Invoice ${data.invoiceNumber} (Bill ${data.supplierInvoiceNumber || 'N/A'}) — ${liveSup.name} (Taxable ₹${taxable.toFixed(2)})`,
        lines,
        totalDebit: grandTotal,
        totalCredit: grandTotal,
        createdAt: serverTimestamp(),
        createdBy: actor.uid,
      });

      const logId = makeLogId();
      tx.set(doc(db, 'audit_logs', logId), {
        id: logId,
        companyId: actor.companyId,
        branchId: data.branchId,
        warehouseId: data.warehouseId,
        userId: actor.uid,
        userEmail: actor.email,
        userName: actor.displayName,
        module: 'vendor_ledger',
        action: 'POST_PURCHASE_INVOICE',
        entityType: 'PurchaseInvoice',
        entityId: piId,
        entityLabel: `${data.invoiceNumber} · ${liveSup.name}`,
        summary: `Posted Purchase Invoice ${data.invoiceNumber} (₹${grandTotal.toFixed(2)}) to ${liveSup.name} Vendor Ledger`,
        status: 'success',
        createdAt: serverTimestamp(),
      });
    });

    return { purchaseInvoiceId: piId, ledgerId: idempotencyKey };
  } catch (err) {
    if (err instanceof Error && !isFirestoreError(err)) throw err;
    handleFirestoreError(err, OperationType.CREATE, `purchase_invoices/${piId}`);
  }
}
