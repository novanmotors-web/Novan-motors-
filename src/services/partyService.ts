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
import { slugifyId } from '../lib/validators.ts';
import { buildLedgerIdempotencyKey } from '../lib/modelAndLedger.ts';
import { type AuditActor } from './erpService.ts';
import type {
  AttendanceRecord,
  CatalogConfig,
  Customer,
  Dealer,
  Employee,
  PayrollRecord,
  Supplier,
  Transporter,
} from '../types/erp.ts';

function makeLogId(): string {
  return `log-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

async function listByCompany<T>(collectionName: string, actor: AuditActor, maxRows = 300): Promise<T[]> {
  try {
    const q = query(
      collection(db, collectionName),
      where('companyId', '==', actor.companyId),
      limit(maxRows),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as T);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, collectionName);
  }
}

// ---------------------------------------------------------------------------
// Catalog Configuration (Categories, Models, Colours, Units, Warranty Rules)
// ---------------------------------------------------------------------------
export const DEFAULT_CATALOG_CONFIG: Omit<CatalogConfig, 'id' | 'companyId' | 'updatedAt' | 'updatedBy'> = {
  categories: [
    'E-Rickshaw Passenger',
    'E-Rickshaw Loader',
    'Lithium Battery',
    'Lead Acid Battery',
    'BLDC Motor',
    'Controller',
    'Charger',
    'Chassis & Body',
    'Tyre & Rim',
    'Electrical & Wiring',
    'Spare Parts',
  ],
  models: ['A1', 'A1S', 'A1 Flexi', 'A1-SP-FLEXI', 'A2', 'G7', 'L4', 'L5'],
  colours: ['Deep Maroon', 'Chrome Silver', 'Pearl White', 'Royal Blue', 'Emerald Green', 'Matte Black', 'Golden Yellow'],
  units: ['NOS', 'PCS', 'SET', 'PAIR', 'KG', 'MTR', 'BOX'],
  expenseCategories: [
    'Factory Rent & Utilities',
    'Electricity & Power',
    'Assembly Consumables',
    'Freight & Loading',
    'Staff Welfare',
    'Office Administration',
    'Marketing & Dealer Meet',
    'Maintenance & Repairs',
  ],
  warrantyRules: {
    vehicleMonths: 12,
    batteryMonths: 18,
    motorMonths: 12,
    controllerMonths: 12,
    chargerMonths: 6,
  },
};

export async function getOrInitCatalogConfig(actor: AuditActor): Promise<CatalogConfig> {
  const id = `cfg-${actor.companyId}`;
  try {
    const snap = await getDoc(doc(db, 'catalog_config', id));
    if (snap.exists()) {
      return snap.data() as CatalogConfig;
    }
    const seeded: CatalogConfig = {
      id,
      companyId: actor.companyId,
      ...DEFAULT_CATALOG_CONFIG,
      updatedBy: actor.uid,
    };
    if (actor.isAdmin) {
      const batch = writeBatch(db);
      batch.set(doc(db, 'catalog_config', id), {
        ...seeded,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    }
    return seeded;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `catalog_config/${id}`);
  }
}

export async function saveCatalogConfig(
  actor: AuditActor,
  updates: Omit<CatalogConfig, 'id' | 'companyId' | 'updatedAt' | 'updatedBy'>,
): Promise<void> {
  const id = `cfg-${actor.companyId}`;
  try {
    const batch = writeBatch(db);
    batch.set(
      doc(db, 'catalog_config', id),
      {
        id,
        companyId: actor.companyId,
        ...updates,
        updatedAt: serverTimestamp(),
        updatedBy: actor.uid,
      },
      { merge: true },
    );
    const logId = makeLogId();
    batch.set(doc(db, 'audit_logs', logId), {
      id: logId,
      companyId: actor.companyId,
      userId: actor.uid,
      userEmail: actor.email,
      userName: actor.displayName,
      module: 'settings',
      action: 'UPDATE',
      entityType: 'CatalogConfig',
      entityId: id,
      entityLabel: 'Catalog & Warranty Rules',
      summary: `Updated configurable categories, models, colours, units, and warranty rules`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `catalog_config/${id}`);
  }
}

// ---------------------------------------------------------------------------
// Customers
// ---------------------------------------------------------------------------
export const listCustomers = (actor: AuditActor) => listByCompany<Customer>('customers', actor);

export async function saveCustomer(
  actor: AuditActor,
  data: Omit<Customer, 'id' | 'companyId' | 'createdAt' | 'updatedAt' | 'createdBy' | 'updatedBy'>,
  existingId?: string,
): Promise<string> {
  const id = existingId || slugifyId('cust', data.code || data.name);
  try {
    const batch = writeBatch(db);
    const payload = {
      code: data.code.trim().toUpperCase(),
      name: data.name.trim(),
      customerType: data.customerType || 'Retail',
      phone: data.phone.trim(),
      alternatePhone: (data.alternatePhone || '').trim(),
      email: data.email.trim(),
      gstin: data.gstin.trim().toUpperCase(),
      pan: (data.pan || '').trim().toUpperCase(),
      billingAddress: data.billingAddress.trim(),
      shippingAddress: data.shippingAddress.trim(),
      district: (data.district || '').trim(),
      state: data.state.trim(),
      pincode: data.pincode.trim(),
      branchId: data.branchId || '',
      paymentTerms: (data.paymentTerms || '').trim(),
      creditLimit: Number(data.creditLimit) || 0,
      openingBalance: Number(data.openingBalance) || 0,
      currentBalance: Number(data.currentBalance) || 0,
      status: data.status,
    };
    if (existingId) {
      batch.update(doc(db, 'customers', id), {
        ...payload,
        updatedAt: serverTimestamp(),
        updatedBy: actor.uid,
      });
    } else {
      batch.set(doc(db, 'customers', id), {
        id,
        companyId: actor.companyId,
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: actor.uid,
        updatedBy: actor.uid,
      });
      if (payload.openingBalance > 0) {
        const ldgId = buildLedgerIdempotencyKey('Customer', id, 'OPENING', id);
        batch.set(doc(db, 'ledger_transactions', ldgId), {
          id: ldgId,
          companyId: actor.companyId,
          branchId: payload.branchId,
          partyType: 'Customer',
          partyId: id,
          partyCode: payload.code,
          partyName: payload.name,
          txType: 'OPENING',
          txDate: new Date().toISOString().slice(0, 10),
          dueDate: '',
          referenceType: 'OpeningBalance',
          referenceId: id,
          referenceNumber: `OB-${payload.code}`,
          voucherId: '',
          voucherNumber: `OB-${payload.code}`,
          paymentMode: 'Adjustment',
          debit: payload.openingBalance,
          credit: 0,
          notes: `Initial opening balance for ${payload.name}`,
          idempotencyKey: ldgId,
          createdBy: actor.uid,
          createdAt: serverTimestamp(),
        });
      }
    }
    const logId = makeLogId();
    batch.set(doc(db, 'audit_logs', logId), {
      id: logId,
      companyId: actor.companyId,
      userId: actor.uid,
      userEmail: actor.email,
      userName: actor.displayName,
      module: 'customers',
      action: existingId ? 'UPDATE' : 'CREATE',
      entityType: 'Customer',
      entityId: id,
      entityLabel: `${payload.code} · ${payload.name}`,
      summary: `${existingId ? 'Updated' : 'Created'} customer ${payload.name}`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return id;
  } catch (err) {
    handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `customers/${id}`);
  }
}

// ---------------------------------------------------------------------------
// Dealers
// ---------------------------------------------------------------------------
export const listDealers = (actor: AuditActor) => listByCompany<Dealer>('dealers', actor);

export async function saveDealer(
  actor: AuditActor,
  data: Omit<Dealer, 'id' | 'companyId' | 'createdAt' | 'updatedAt' | 'createdBy' | 'updatedBy'>,
  existingId?: string,
): Promise<string> {
  const id = existingId || slugifyId('dlr', data.code || data.name);
  try {
    const batch = writeBatch(db);
    const payload = {
      code: data.code.trim().toUpperCase(),
      name: data.name.trim(),
      ownerName: (data.ownerName || '').trim(),
      contactPerson: data.contactPerson.trim(),
      phone: data.phone.trim(),
      email: data.email.trim(),
      gstin: data.gstin.trim().toUpperCase(),
      pan: (data.pan || '').trim().toUpperCase(),
      address: data.address.trim(),
      district: (data.district || '').trim(),
      state: data.state.trim(),
      pincode: data.pincode.trim(),
      branchId: data.branchId || '',
      paymentTerms: (data.paymentTerms || '').trim(),
      creditLimit: Number(data.creditLimit) || 0,
      openingBalance: Number(data.openingBalance) || 0,
      outstandingAmount: Number(data.outstandingAmount) || 0,
      status: data.status,
    };
    if (existingId) {
      batch.update(doc(db, 'dealers', id), {
        ...payload,
        updatedAt: serverTimestamp(),
        updatedBy: actor.uid,
      });
    } else {
      batch.set(doc(db, 'dealers', id), {
        id,
        companyId: actor.companyId,
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: actor.uid,
        updatedBy: actor.uid,
      });
      if (payload.openingBalance > 0) {
        const ldgId = buildLedgerIdempotencyKey('Dealer', id, 'OPENING', id);
        batch.set(doc(db, 'ledger_transactions', ldgId), {
          id: ldgId,
          companyId: actor.companyId,
          branchId: payload.branchId,
          partyType: 'Dealer',
          partyId: id,
          partyCode: payload.code,
          partyName: payload.name,
          txType: 'OPENING',
          txDate: new Date().toISOString().slice(0, 10),
          dueDate: '',
          referenceType: 'OpeningBalance',
          referenceId: id,
          referenceNumber: `OB-${payload.code}`,
          voucherId: '',
          voucherNumber: `OB-${payload.code}`,
          paymentMode: 'Adjustment',
          debit: payload.openingBalance,
          credit: 0,
          notes: `Initial opening balance for dealer ${payload.name}`,
          idempotencyKey: ldgId,
          createdBy: actor.uid,
          createdAt: serverTimestamp(),
        });
      }
    }
    const logId = makeLogId();
    batch.set(doc(db, 'audit_logs', logId), {
      id: logId,
      companyId: actor.companyId,
      userId: actor.uid,
      userEmail: actor.email,
      userName: actor.displayName,
      module: 'dealers',
      action: existingId ? 'UPDATE' : 'CREATE',
      entityType: 'Dealer',
      entityId: id,
      entityLabel: `${payload.code} · ${payload.name}`,
      summary: `${existingId ? 'Updated' : 'Created'} dealer ${payload.name}`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return id;
  } catch (err) {
    handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `dealers/${id}`);
  }
}

// ---------------------------------------------------------------------------
// Suppliers
// ---------------------------------------------------------------------------
export const listSuppliers = (actor: AuditActor) => listByCompany<Supplier>('suppliers', actor);

export async function saveSupplier(
  actor: AuditActor,
  data: Omit<Supplier, 'id' | 'companyId' | 'createdAt' | 'updatedAt' | 'createdBy' | 'updatedBy'>,
  existingId?: string,
): Promise<string> {
  const id = existingId || slugifyId('sup', data.code || data.name);
  try {
    const batch = writeBatch(db);
    const payload = {
      code: data.code.trim().toUpperCase(),
      name: data.name.trim(),
      contactPerson: data.contactPerson.trim(),
      phone: data.phone.trim(),
      email: data.email.trim(),
      gstin: data.gstin.trim().toUpperCase(),
      pan: data.pan.trim().toUpperCase(),
      address: data.address.trim(),
      district: (data.district || '').trim(),
      state: data.state.trim(),
      pincode: (data.pincode || '').trim(),
      branchId: data.branchId || '',
      creditLimit: Number(data.creditLimit) || 0,
      bankName: data.bankName.trim(),
      bankAccountNumber: data.bankAccountNumber.trim(),
      bankIfsc: data.bankIfsc.trim().toUpperCase(),
      paymentTerms: data.paymentTerms.trim(),
      openingBalance: Number(data.openingBalance) || 0,
      payableAmount: Number(data.payableAmount) || 0,
      isImportSupplier: Boolean(data.isImportSupplier),
      country: data.country.trim() || 'India',
      status: data.status,
    };
    if (existingId) {
      batch.update(doc(db, 'suppliers', id), {
        ...payload,
        updatedAt: serverTimestamp(),
        updatedBy: actor.uid,
      });
    } else {
      batch.set(doc(db, 'suppliers', id), {
        id,
        companyId: actor.companyId,
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: actor.uid,
        updatedBy: actor.uid,
      });
      if (payload.openingBalance > 0) {
        const ldgId = buildLedgerIdempotencyKey('Vendor', id, 'OPENING', id);
        batch.set(doc(db, 'ledger_transactions', ldgId), {
          id: ldgId,
          companyId: actor.companyId,
          branchId: payload.branchId,
          partyType: 'Vendor',
          partyId: id,
          partyCode: payload.code,
          partyName: payload.name,
          txType: 'OPENING',
          txDate: new Date().toISOString().slice(0, 10),
          dueDate: '',
          referenceType: 'OpeningBalance',
          referenceId: id,
          referenceNumber: `OB-${payload.code}`,
          voucherId: '',
          voucherNumber: `OB-${payload.code}`,
          paymentMode: 'Adjustment',
          debit: 0,
          credit: payload.openingBalance,
          notes: `Initial opening payable balance for vendor ${payload.name}`,
          idempotencyKey: ldgId,
          createdBy: actor.uid,
          createdAt: serverTimestamp(),
        });
      }
    }
    const logId = makeLogId();
    batch.set(doc(db, 'audit_logs', logId), {
      id: logId,
      companyId: actor.companyId,
      userId: actor.uid,
      userEmail: actor.email,
      userName: actor.displayName,
      module: 'suppliers',
      action: existingId ? 'UPDATE' : 'CREATE',
      entityType: 'Supplier',
      entityId: id,
      entityLabel: `${payload.code} · ${payload.name}`,
      summary: `${existingId ? 'Updated' : 'Created'} supplier ${payload.name}`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return id;
  } catch (err) {
    handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `suppliers/${id}`);
  }
}

// ---------------------------------------------------------------------------
// Employees, Attendance & Payroll
// ---------------------------------------------------------------------------
export const listEmployees = (actor: AuditActor) => listByCompany<Employee>('employees', actor);
export const listAttendance = (actor: AuditActor) =>
  listByCompany<AttendanceRecord>('attendance_records', actor);
export const listPayroll = (actor: AuditActor) =>
  listByCompany<PayrollRecord>('payroll_records', actor);

export async function saveEmployee(
  actor: AuditActor,
  data: Omit<Employee, 'id' | 'companyId' | 'createdAt' | 'updatedAt' | 'createdBy' | 'updatedBy'>,
  existingId?: string,
): Promise<string> {
  const id = existingId || slugifyId('emp', data.code || data.name);
  try {
    const batch = writeBatch(db);
    const payload = {
      branchId: data.branchId,
      code: data.code.trim().toUpperCase(),
      name: data.name.trim(),
      department: data.department.trim(),
      designation: data.designation.trim(),
      phone: data.phone.trim(),
      email: data.email.trim(),
      joiningDate: data.joiningDate,
      basicSalary: Number(data.basicSalary) || 0,
      hra: Number(data.hra) || 0,
      allowances: Number(data.allowances) || 0,
      linkedUserUid: data.linkedUserUid.trim(),
      status: data.status,
    };
    if (existingId) {
      batch.update(doc(db, 'employees', id), {
        ...payload,
        updatedAt: serverTimestamp(),
        updatedBy: actor.uid,
      });
    } else {
      batch.set(doc(db, 'employees', id), {
        id,
        companyId: actor.companyId,
        ...payload,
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
      branchId: payload.branchId,
      userId: actor.uid,
      userEmail: actor.email,
      userName: actor.displayName,
      module: 'employees',
      action: existingId ? 'UPDATE' : 'CREATE',
      entityType: 'Employee',
      entityId: id,
      entityLabel: `${payload.code} · ${payload.name}`,
      summary: `${existingId ? 'Updated' : 'Created'} employee ${payload.name}`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return id;
  } catch (err) {
    handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `employees/${id}`);
  }
}

export async function recordAttendance(
  actor: AuditActor,
  data: Omit<AttendanceRecord, 'id' | 'companyId' | 'createdAt' | 'createdBy'>,
): Promise<string> {
  const id = slugifyId('att', `${data.employeeId}-${data.date}`);
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'attendance_records', id), {
      id,
      companyId: actor.companyId,
      ...data,
      createdAt: serverTimestamp(),
      createdBy: actor.uid,
    });
    await batch.commit();
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `attendance_records/${id}`);
  }
}

export async function savePayrollRecord(
  actor: AuditActor,
  data: Omit<PayrollRecord, 'id' | 'companyId' | 'createdAt' | 'createdBy'>,
  existingId?: string,
): Promise<string> {
  const id = existingId || slugifyId('pay', `${data.employeeId}-${data.month}`);
  try {
    const batch = writeBatch(db);
    if (existingId) {
      batch.update(doc(db, 'payroll_records', id), {
        paymentStatus: data.paymentStatus,
        deductions: Number(data.deductions) || 0,
        netSalary: Number(data.netSalary) || 0,
      });
    } else {
      batch.set(doc(db, 'payroll_records', id), {
        id,
        companyId: actor.companyId,
        ...data,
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
      module: 'employees',
      action: existingId ? 'UPDATE' : 'CREATE',
      entityType: 'PayrollRecord',
      entityId: id,
      entityLabel: `${data.employeeName} · ${data.month}`,
      summary: `${existingId ? 'Updated' : 'Generated'} payroll for ${data.employeeName} (${data.month})`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return id;
  } catch (err) {
    handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `payroll_records/${id}`);
  }
}

// ---------------------------------------------------------------------------
// Transporters
// ---------------------------------------------------------------------------
export const listTransporters = (actor: AuditActor) =>
  listByCompany<Transporter>('transporters', actor);

export async function saveTransporter(
  actor: AuditActor,
  data: Omit<Transporter, 'id' | 'companyId' | 'createdAt' | 'updatedAt' | 'createdBy' | 'updatedBy'>,
  existingId?: string,
): Promise<string> {
  const id = existingId || slugifyId('trn', data.code || data.name);
  try {
    const batch = writeBatch(db);
    const payload = {
      code: data.code.trim().toUpperCase(),
      name: data.name.trim(),
      contactPerson: data.contactPerson.trim(),
      phone: data.phone.trim(),
      gstin: data.gstin.trim().toUpperCase(),
      vehicleNumbers: data.vehicleNumbers.trim().toUpperCase(),
      driverName: data.driverName.trim(),
      driverPhone: data.driverPhone.trim(),
      driverLicense: data.driverLicense.trim().toUpperCase(),
      status: data.status,
    };
    if (existingId) {
      batch.update(doc(db, 'transporters', id), {
        ...payload,
        updatedAt: serverTimestamp(),
        updatedBy: actor.uid,
      });
    } else {
      batch.set(doc(db, 'transporters', id), {
        id,
        companyId: actor.companyId,
        ...payload,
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
      userId: actor.uid,
      userEmail: actor.email,
      userName: actor.displayName,
      module: 'transport',
      action: existingId ? 'UPDATE' : 'CREATE',
      entityType: 'Transporter',
      entityId: id,
      entityLabel: `${payload.code} · ${payload.name}`,
      summary: `${existingId ? 'Updated' : 'Created'} transporter ${payload.name}`,
      status: 'success',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return id;
  } catch (err) {
    handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `transporters/${id}`);
  }
}
