import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase.ts';
import {
  DEFAULT_INVOICE_SETTINGS,
  invoiceSettingsDocId,
  sanitizeInvoiceSettings,
  type EditableInvoiceSettings,
} from '../lib/invoiceSettings.ts';
import { recordAuditEvent, type AuditActor } from './erpService.ts';
import type { InvoiceSettings } from '../types/erp.ts';

const COLLECTION = 'invoice_settings';

export async function listInvoiceSettings(actor: AuditActor): Promise<InvoiceSettings[]> {
  try {
    const q = query(collection(db, COLLECTION), where('companyId', '==', actor.companyId));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as InvoiceSettings);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, COLLECTION);
    return [];
  }
}

export async function getEffectiveInvoiceSettings(
  companyId: string,
  branchId?: string,
): Promise<InvoiceSettings | null> {
  try {
    if (branchId) {
      const branchRef = doc(db, COLLECTION, invoiceSettingsDocId(companyId, branchId));
      const branchSnap = await getDoc(branchRef);
      if (branchSnap.exists()) {
        return branchSnap.data() as InvoiceSettings;
      }
    }
    const globalRef = doc(db, COLLECTION, invoiceSettingsDocId(companyId, ''));
    const globalSnap = await getDoc(globalRef);
    if (globalSnap.exists()) {
      return globalSnap.data() as InvoiceSettings;
    }
    return null;
  } catch (err) {
    console.warn('Could not fetch invoice_settings (falling back to defaults):', err);
    return null;
  }
}

export async function saveInvoiceSettings(
  actor: AuditActor,
  settings: EditableInvoiceSettings,
): Promise<InvoiceSettings> {
  const clean = sanitizeInvoiceSettings(settings);
  const id = invoiceSettingsDocId(actor.companyId, clean.branchId);
  const ref = doc(db, COLLECTION, id);

  let existed = false;
  try {
    const existing = await getDoc(ref);
    existed = existing.exists();
    const payload = {
      ...clean,
      id,
      companyId: actor.companyId,
      updatedAt: serverTimestamp(),
      updatedBy: actor.uid,
      ...(existed
        ? {}
        : {
            createdAt: serverTimestamp(),
            createdBy: actor.uid,
          }),
    };
    await setDoc(ref, payload, { merge: true });
  } catch (err) {
    handleFirestoreError(err, existed ? OperationType.UPDATE : OperationType.CREATE, `${COLLECTION}/${id}`);
  }

  await recordAuditEvent(actor, {
    module: 'settings',
    action: existed ? 'UPDATE' : 'CREATE',
    entityType: 'InvoiceSettings',
    entityId: id,
    entityLabel: clean.scopeLabel || id,
    summary: `Saved invoice template settings (${clean.scopeLabel}, accent ${clean.primaryColor}, font ${clean.fontFamily})`,
  });

  return {
    ...clean,
    id,
    companyId: actor.companyId,
    createdBy: actor.uid,
    updatedBy: actor.uid,
  };
}

export async function resetInvoiceSettingsToDefault(
  actor: AuditActor,
  branchId = '',
  scopeLabel = 'All Branches (Global Default)',
): Promise<InvoiceSettings> {
  return saveInvoiceSettings(actor, {
    ...DEFAULT_INVOICE_SETTINGS,
    branchId,
    scopeLabel,
  });
}
