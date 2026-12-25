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
import type { User } from 'firebase/auth';
import {
  db,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase.ts';
import {
  buildPermissionsMap,
  fullAdminPermissions,
} from '../lib/permissions.ts';
import { recordLoginHistoryEvent } from './superAdminService.ts';
import {
  BOOTSTRAP_ADMIN_EMAIL,
  DEFAULT_COMPANY_ID,
  OFFICIAL_LOGO_PATH,
  type Company,
  type Role,
  type UserInvite,
  type UserProfile,
} from '../types/erp.ts';

export function buildDefaultSystemRoles(
  companyId: string,
  actorUid: string,
): Omit<Role, 'createdAt' | 'updatedAt'>[] {
  return [
    {
      id: 'role-super-admin',
      companyId,
      code: 'SUPER_ADMIN',
      name: 'Super Admin',
      description: 'Unrestricted access across all company modules, branches, warehouses, security, and settings.',
      isSystem: true,
      isAdminRole: true,
      permissions: fullAdminPermissions(),
      status: 'active',
      createdBy: actorUid,
      updatedBy: actorUid,
    },
    {
      id: 'role-admin',
      companyId,
      code: 'ADMIN',
      name: 'Admin',
      description: 'Operational administrator for company masters, branches, warehouses, users, and products.',
      isSystem: true,
      isAdminRole: true,
      permissions: fullAdminPermissions(),
      status: 'active',
      createdBy: actorUid,
      updatedBy: actorUid,
    },
    {
      id: 'role-accounts',
      companyId,
      code: 'ACCOUNTS',
      name: 'Accounts',
      description: 'Finance, GST compliance, ledger auditing, journal posting, and tax verification.',
      isSystem: true,
      isAdminRole: false,
      permissions: buildPermissionsMap({
        dashboard: { view: true, export: true, print: true },
        company: { view: true, print: true },
        branches: { view: true },
        warehouses: { view: true },
        products: { view: true, export: true, print: true },
        customers: { view: true, add: true, edit: true, export: true },
        dealers: { view: true, add: true, edit: true, export: true },
        suppliers: { view: true, add: true, edit: true, export: true },
        employees: { view: true, export: true },
        purchase: { view: true, approve: true, export: true, print: true },
        invoices: { view: true, add: true, edit: true, post: true, print: true, export: true },
        dispatch: { view: true, print: true, export: true },
        accounts: { view: true, add: true, edit: true, post: true, approve: true, print: true, export: true },
        expenses: { view: true, add: true, edit: true, approve: true, reject: true, post: true, print: true, export: true },
        dealer_ledger: { view: true, add: true, edit: true, post: true, approve: true, print: true, export: true },
        customer_ledger: { view: true, add: true, edit: true, post: true, approve: true, print: true, export: true },
        vendor_ledger: { view: true, add: true, edit: true, post: true, approve: true, print: true, export: true },
        payment_requests: { view: true, add: true, edit: true, post: true, approve: true, reject: true, print: true, export: true },
        expense_categories: { view: true },
        vl_models: { view: true, print: true, export: true },
        colours: { view: true },
        batteries: { view: true },
        chargers: { view: true },
        reports: { view: true, print: true, export: true },
        audit_logs: { view: true, export: true },
      }),
      status: 'active',
      createdBy: actorUid,
      updatedBy: actorUid,
    },
    {
      id: 'role-purchase',
      companyId,
      code: 'PURCHASE',
      name: 'Purchase',
      description: 'Procurement, supplier coordination, imports, and inward tracking.',
      isSystem: true,
      isAdminRole: false,
      permissions: buildPermissionsMap({
        dashboard: { view: true },
        branches: { view: true },
        warehouses: { view: true },
        products: { view: true, add: true, edit: true, export: true, print: true },
        suppliers: { view: true, add: true, edit: true, export: true },
        purchase: { view: true, add: true, edit: true, approve: true, print: true, export: true },
        grn: { view: true, add: true, edit: true, print: true },
        imports: { view: true, add: true, edit: true, approve: true, print: true, export: true },
        inventory: { view: true },
        vl_models: { view: true, print: true, export: true },
        colours: { view: true, add: true, edit: true },
        batteries: { view: true, add: true, edit: true, print: true, export: true },
        chargers: { view: true, add: true, edit: true, print: true, export: true },
        vendor_ledger: { view: true, print: true, export: true },
        payment_requests: { view: true, add: true, edit: true, approve: true, print: true, export: true },
        reports: { view: true, export: true, print: true },
      }),
      status: 'active',
      createdBy: actorUid,
      updatedBy: actorUid,
    },
    {
      id: 'role-store',
      companyId,
      code: 'STORE',
      name: 'Store',
      description: 'Warehouse inventory management, bin control, GRN inspection, and stock transfers.',
      isSystem: true,
      isAdminRole: false,
      permissions: buildPermissionsMap({
        dashboard: { view: true },
        branches: { view: true },
        warehouses: { view: true, edit: true, print: true },
        products: { view: true, add: true, edit: true, print: true, export: true },
        purchase: { view: true },
        grn: { view: true, add: true, edit: true, approve: true, reject: true, post: true, print: true },
        inventory: { view: true, add: true, edit: true, approve: true, print: true, export: true },
        dispatch: { view: true, edit: true, approve: true, print: true, export: true },
        transfers: { view: true, add: true, edit: true, approve: true, print: true },
        spare_parts: { view: true, add: true, edit: true, print: true },
        vl_models: { view: true, print: true },
        colours: { view: true },
        batteries: { view: true, print: true },
        chargers: { view: true, print: true },
        payment_requests: { view: true, add: true, edit: true, print: true },
        reports: { view: true, export: true },
      }),
      status: 'active',
      createdBy: actorUid,
      updatedBy: actorUid,
    },
    {
      id: 'role-production',
      companyId,
      code: 'PRODUCTION',
      name: 'Production',
      description: 'E-Rickshaw assembly line, BOM consumption, quality checks, and finished vehicle tracking.',
      isSystem: true,
      isAdminRole: false,
      permissions: buildPermissionsMap({
        dashboard: { view: true },
        branches: { view: true },
        warehouses: { view: true },
        products: { view: true, print: true },
        bom: { view: true, add: true, edit: true, print: true, export: true },
        vl_models: { view: true, add: true, edit: true, print: true, export: true },
        colours: { view: true, add: true, edit: true },
        batteries: { view: true, add: true, edit: true, print: true },
        chargers: { view: true, add: true, edit: true, print: true },
        manufacturing: { view: true, add: true, edit: true, approve: true, print: true, export: true },
        qc: { view: true, add: true, edit: true, approve: true, reject: true, print: true },
        inventory: { view: true },
        payment_requests: { view: true, add: true, edit: true, print: true },
        reports: { view: true, export: true },
      }),
      status: 'active',
      createdBy: actorUid,
      updatedBy: actorUid,
    },
    {
      id: 'role-sales',
      companyId,
      code: 'SALES',
      name: 'Sales',
      description: 'EV & spare parts sales orders, GST billing, and dealer catalog pricing.',
      isSystem: true,
      isAdminRole: false,
      permissions: buildPermissionsMap({
        dashboard: { view: true },
        branches: { view: true },
        warehouses: { view: true },
        products: { view: true, print: true, export: true },
        customers: { view: true, add: true, edit: true, export: true },
        dealers: { view: true, add: true, edit: true, export: true },
        sales: { view: true, add: true, edit: true, approve: true, print: true, export: true },
        invoices: { view: true, add: true, edit: true, post: true, print: true, export: true },
        inventory: { view: true },
        smart_card: { view: true, add: true, print: true },
        vl_models: { view: true, print: true, export: true },
        colours: { view: true },
        batteries: { view: true },
        chargers: { view: true },
        dealer_ledger: { view: true, print: true, export: true },
        customer_ledger: { view: true, print: true, export: true },
        payment_requests: { view: true, add: true, edit: true, print: true },
        telecalling: { view: true, add: true, edit: true, approve: true, print: true, export: true },
        reports: { view: true, export: true, print: true },
      }),
      status: 'active',
      createdBy: actorUid,
      updatedBy: actorUid,
    },
    {
      id: 'role-dispatch',
      companyId,
      code: 'DISPATCH',
      name: 'Dispatch',
      description: 'Vehicle allocation, loading supervision, transporter coordination, and delivery confirmation.',
      isSystem: true,
      isAdminRole: false,
      permissions: buildPermissionsMap({
        dashboard: { view: true },
        branches: { view: true },
        warehouses: { view: true },
        products: { view: true, print: true },
        customers: { view: true },
        dealers: { view: true },
        inventory: { view: true },
        vl_models: { view: true },
        colours: { view: true },
        batteries: { view: true },
        chargers: { view: true },
        transport: { view: true, add: true, edit: true },
        invoices: { view: true, print: true },
        dispatch: { view: true, add: true, edit: true, approve: true, print: true, export: true },
        gate_pass: { view: true, add: true, edit: true, print: true },
        smart_card: { view: true, add: true, print: true },
        payment_requests: { view: true, add: true, edit: true, print: true },
      }),
      status: 'active',
      createdBy: actorUid,
      updatedBy: actorUid,
    },
    {
      id: 'role-service',
      companyId,
      code: 'SERVICE',
      name: 'Service',
      description: 'After-sales service job cards, warranty claims, and spare parts replacement.',
      isSystem: true,
      isAdminRole: false,
      permissions: buildPermissionsMap({
        dashboard: { view: true },
        branches: { view: true },
        warehouses: { view: true },
        products: { view: true, print: true },
        customers: { view: true, add: true, edit: true },
        service: { view: true, add: true, edit: true, approve: true, print: true, export: true },
        warranty: { view: true, add: true, edit: true, approve: true, reject: true, print: true },
        spare_parts: { view: true, add: true, edit: true, print: true },
        smart_card: { view: true, print: true },
        payment_requests: { view: true, add: true, edit: true, print: true },
      }),
      status: 'active',
      createdBy: actorUid,
      updatedBy: actorUid,
    },
    {
      id: 'role-security',
      companyId,
      code: 'SECURITY',
      name: 'Security',
      description: 'Gate pass verification, vehicle movement logging, and material inward/outward checks.',
      isSystem: true,
      isAdminRole: false,
      permissions: buildPermissionsMap({
        dashboard: { view: true },
        branches: { view: true },
        warehouses: { view: true },
        dispatch: { view: true },
        gate_pass: { view: true, add: true, edit: true, approve: true, print: true },
        smart_card: { view: true },
        audit_logs: { view: true },
        payment_requests: { view: true, add: true, edit: true, print: true },
      }),
      status: 'active',
      createdBy: actorUid,
      updatedBy: actorUid,
    },
    {
      id: 'role-management',
      companyId,
      code: 'MANAGEMENT',
      name: 'Management',
      description: 'Executive MIS overview, approvals, financials, and multi-branch performance analytics.',
      isSystem: true,
      isAdminRole: false,
      permissions: buildPermissionsMap({
        dashboard: { view: true, export: true, print: true },
        company: { view: true },
        branches: { view: true },
        warehouses: { view: true },
        products: { view: true, export: true },
        customers: { view: true, export: true },
        dealers: { view: true, export: true },
        suppliers: { view: true, export: true },
        employees: { view: true, export: true },
        purchase: { view: true, approve: true, reject: true, export: true, print: true },
        grn: { view: true, export: true },
        inventory: { view: true, export: true },
        transfers: { view: true, approve: true },
        manufacturing: { view: true, approve: true, export: true },
        bom: { view: true },
        qc: { view: true },
        sales: { view: true, approve: true, export: true },
        invoices: { view: true, print: true, export: true },
        accounts: { view: true, print: true, export: true },
        dispatch: { view: true, approve: true, print: true },
        gate_pass: { view: true, approve: true },
        smart_card: { view: true, print: true },
        service: { view: true },
        warranty: { view: true, approve: true },
        spare_parts: { view: true },
        imports: { view: true, approve: true, export: true },
        transport: { view: true },
        expenses: { view: true, approve: true, reject: true, export: true },
        vl_models: { view: true, print: true, export: true },
        colours: { view: true, print: true, export: true },
        batteries: { view: true, print: true, export: true },
        chargers: { view: true, print: true, export: true },
        dealer_ledger: { view: true, print: true, export: true },
        customer_ledger: { view: true, print: true, export: true },
        vendor_ledger: { view: true, print: true, export: true },
        payment_requests: { view: true, add: true, edit: true, approve: true, reject: true, print: true, export: true },
        expense_categories: { view: true },
        telecalling: { view: true, approve: true, print: true, export: true },
        reports: { view: true, print: true, export: true },
        audit_logs: { view: true, export: true },
      }),
      status: 'active',
      createdBy: actorUid,
      updatedBy: actorUid,
    },
    {
      id: 'role-telecalling',
      companyId,
      code: 'TELECALLING',
      name: 'Telecalling',
      description: 'Outbound/inbound lead calling, follow-ups, customer enquiries, and conversion to Sales Orders.',
      isSystem: true,
      isAdminRole: false,
      permissions: buildPermissionsMap({
        dashboard: { view: true },
        branches: { view: true },
        products: { view: true },
        vl_models: { view: true },
        colours: { view: true },
        customers: { view: true, add: true, edit: true },
        sales: { view: true, add: true },
        telecalling: { view: true, add: true, edit: true, approve: true, print: true, export: true },
        service: { view: true, add: true },
        payment_requests: { view: true, add: true, print: true },
      }),
      status: 'active',
      createdBy: actorUid,
      updatedBy: actorUid,
    },
  ];
}

export async function initializeOrResolveUserSession(
  firebaseUser: User,
): Promise<{
  profile: UserProfile | null;
  company: Company | null;
  accessDeniedReason?: string;
}> {
  const uid = firebaseUser.uid;
  const email = (firebaseUser.email ?? '').toLowerCase();
  const displayName = firebaseUser.displayName?.trim() || email.split('@')[0] || 'User';

  if (!firebaseUser.emailVerified) {
    return {
      profile: null,
      company: null,
      accessDeniedReason:
        'Your Google account email is not verified. Please verify your email before accessing NOVAN MOTORS ERP.',
    };
  }

  // 1. Check existing user profile
  const userRef = doc(db, 'users', uid);
  let existingUserSnap;
  try {
    existingUserSnap = await getDoc(userRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `users/${uid}`);
  }

  if (existingUserSnap.exists()) {
    const profile = existingUserSnap.data() as UserProfile;
    const authProvider = firebaseUser.providerData?.[0]?.providerId || 'firebase';
    if (profile.isDeleted) {
      void recordLoginHistoryEvent(
        profile.companyId,
        { uid, email: profile.email, displayName: profile.displayName },
        'DISABLED_ATTEMPT',
        authProvider,
        'Soft-deleted account attempted sign-in',
      );
      return {
        profile: null,
        company: null,
        accessDeniedReason:
          'Your ERP account has been removed by a Super Admin. Contact management to restore access.',
      };
    }
    if (profile.isLocked) {
      void recordLoginHistoryEvent(
        profile.companyId,
        { uid, email: profile.email, displayName: profile.displayName },
        'LOCKED_ATTEMPT',
        authProvider,
        profile.lockedReason || 'Locked account attempted sign-in',
      );
      return {
        profile: null,
        company: null,
        accessDeniedReason: `Your ERP account is temporarily locked${profile.lockedReason ? `: ${profile.lockedReason}` : '.'} Contact your Super Admin to unlock it.`,
      };
    }
    if (profile.status !== 'active') {
      void recordLoginHistoryEvent(
        profile.companyId,
        { uid, email: profile.email, displayName: profile.displayName },
        'DISABLED_ATTEMPT',
        authProvider,
        'Disabled account attempted sign-in',
      );
      return {
        profile: null,
        company: null,
        accessDeniedReason:
          'Your ERP account has been disabled by an administrator. Contact your Super Admin for access.',
      };
    }

    let company: Company | null = null;
    try {
      const compSnap = await getDoc(doc(db, 'companies', profile.companyId));
      if (compSnap.exists()) {
        company = compSnap.data() as Company;
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `companies/${profile.companyId}`);
    }

    // Record login audit & update lastLoginAt
    try {
      const batch = writeBatch(db);
      batch.update(userRef, {
        lastLoginAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        updatedBy: uid,
      });
      const logId = `log-login-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      batch.set(doc(db, 'audit_logs', logId), {
        id: logId,
        companyId: profile.companyId,
        userId: uid,
        userEmail: profile.email,
        userName: profile.displayName,
        module: 'auth',
        action: 'LOGIN',
        entityType: 'UserSession',
        entityId: uid,
        entityLabel: profile.email,
        summary: `${profile.displayName} signed in to NOVAN MOTORS ERP`,
        status: 'success',
        createdAt: serverTimestamp(),
      });
      await batch.commit();
    } catch (err) {
      console.warn('Could not update lastLoginAt/audit log:', err);
    }

    void recordLoginHistoryEvent(
      profile.companyId,
      { uid, email: profile.email, displayName: profile.displayName },
      'LOGIN',
      authProvider,
      'Successful ERP session start',
    );

    return { profile, company };
  }

  // 2. First-time user: check if Bootstrap Super Admin
  if (email === BOOTSTRAP_ADMIN_EMAIL.toLowerCase()) {
    const companyRef = doc(db, 'companies', DEFAULT_COMPANY_ID);
    let companySnap;
    try {
      companySnap = await getDoc(companyRef);
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `companies/${DEFAULT_COMPANY_ID}`);
    }

    const batch = writeBatch(db);
    let companyData: Company;

    if (!companySnap.exists()) {
      // Create official NOVAN MOTORS company record without inventing address/GSTIN/bank details
      const newCompany: Company = {
        id: DEFAULT_COMPANY_ID,
        name: 'NOVAN MOTORS',
        legalName: 'NOVAN MOTORS',
        businessType: 'Electric Vehicle / E-Rickshaw Manufacturing and Assembly',
        country: 'India',
        currency: 'INR',
        logoUrl: OFFICIAL_LOGO_PATH,
        logoWidth: 120,
        logoHeight: 120,
        address: '',
        city: '',
        state: '',
        stateCode: '',
        pincode: '',
        gstin: '',
        pan: '',
        phone: '',
        email: '',
        website: '',
        bankName: '',
        bankAccountNumber: '',
        bankIfsc: '',
        bankBranch: '',
        invoiceTerms: '',
        invoicePrefix: 'NM/INV/',
        allowNegativeStock: false,
        defaultLanguage: 'en',
        status: 'active',
        createdBy: uid,
        updatedBy: uid,
      };
      batch.set(companyRef, {
        ...newCompany,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      companyData = newCompany;

      // Seed the 10 standard ERP roles
      const systemRoles = buildDefaultSystemRoles(DEFAULT_COMPANY_ID, uid);
      for (const role of systemRoles) {
        batch.set(doc(db, 'roles', role.id), {
          ...role,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } else {
      companyData = companySnap.data() as Company;
    }

    const adminProfile: UserProfile = {
      id: uid,
      uid,
      companyId: DEFAULT_COMPANY_ID,
      displayName,
      email,
      phone: '',
      designation: 'Super Administrator',
      isAdmin: true,
      isSuperAdmin: true,
      roleIds: ['role-super-admin'],
      branchIds: [],
      warehouseIds: [],
      modulePermissions: fullAdminPermissions(),
      preferredLanguage: 'en',
      status: 'active',
      createdBy: uid,
      updatedBy: uid,
    };

    batch.set(userRef, {
      ...adminProfile,
      lastLoginAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const logId = `log-boot-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    batch.set(doc(db, 'audit_logs', logId), {
      id: logId,
      companyId: DEFAULT_COMPANY_ID,
      userId: uid,
      userEmail: email,
      userName: displayName,
      module: 'auth',
      action: 'LOGIN',
      entityType: 'SystemBootstrap',
      entityId: uid,
      entityLabel: email,
      summary: `Bootstrapped Super Admin account and initialized NOVAN MOTORS company workspace`,
      status: 'success',
      createdAt: serverTimestamp(),
    });

    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
    }

    return { profile: adminProfile, company: companyData };
  }

  // 3. Non-bootstrap user: look for a pending admin-issued invite matching their verified email
  let inviteSnap;
  try {
    const inviteQuery = query(
      collection(db, 'user_invites'),
      where('email', '==', email),
      limit(10),
    );
    inviteSnap = await getDocs(inviteQuery);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'user_invites');
  }

  const pendingInviteDoc = inviteSnap.docs.find(
    (d) => (d.data() as UserInvite).status === 'pending',
  );

  if (!pendingInviteDoc) {
    return {
      profile: null,
      company: null,
      accessDeniedReason: `No active ERP invitation was found for ${email}. Ask your NOVAN MOTORS Super Admin to invite your email under User Management first.`,
    };
  }

  const invite = pendingInviteDoc.data() as UserInvite;

  const newProfile: UserProfile = {
    id: uid,
    uid,
    companyId: invite.companyId,
    inviteId: invite.id,
    displayName: invite.displayName || displayName,
    email,
    phone: invite.phone || '',
    designation: invite.designation || '',
    isAdmin: invite.isAdmin,
    roleIds: invite.roleIds,
    branchIds: invite.branchIds,
    warehouseIds: invite.warehouseIds,
    modulePermissions: invite.modulePermissions,
    preferredLanguage: 'en',
    status: 'active',
    createdBy: uid,
    updatedBy: uid,
  };

  const batch = writeBatch(db);
  batch.set(userRef, {
    ...newProfile,
    lastLoginAt: serverTimestamp(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'user_invites', invite.id), {
    status: 'accepted',
    acceptedByUid: uid,
    updatedAt: serverTimestamp(),
    updatedBy: uid,
  });

  const logId = `log-invite-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  batch.set(doc(db, 'audit_logs', logId), {
    id: logId,
    companyId: invite.companyId,
    userId: uid,
    userEmail: email,
    userName: newProfile.displayName,
    module: 'auth',
    action: 'LOGIN',
    entityType: 'UserInvite',
    entityId: invite.id,
    entityLabel: email,
    summary: `${newProfile.displayName} accepted invitation and activated ERP access`,
    status: 'success',
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
  }

  let company: Company | null = null;
  try {
    const compSnap = await getDoc(doc(db, 'companies', invite.companyId));
    if (compSnap.exists()) {
      company = compSnap.data() as Company;
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `companies/${invite.companyId}`);
  }

  return { profile: newProfile, company };
}
