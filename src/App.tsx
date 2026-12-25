import React, { useCallback, useEffect, useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { InvoiceSettingsProvider } from './context/InvoiceSettingsContext.tsx';
import { PrintPreviewProvider, usePrintPreview } from './context/PrintPreviewContext.tsx';
import { PrintPreviewScreen } from './components/print/PrintPreviewScreen.tsx';
import { hasModuleOrFallback, hasPermission, isSuperAdminUser } from './lib/permissions.ts';
import type { ModuleKey } from './types/erp.ts';
import { registerOfflineSyncHandler } from './lib/offlineSync.ts';
import { saveExpense } from './services/salesFinanceService.ts';
import { ErrorBoundary } from './components/common/ErrorBoundary.tsx';
import { ToastContainer, type ToastMessage } from './components/common/Toast.tsx';
import { OfflineIndicator } from './components/common/OfflineIndicator.tsx';
import { LoginScreen } from './components/auth/LoginScreen.tsx';
import { Sidebar, type NavRoute } from './components/layout/Sidebar.tsx';
import { Topbar } from './components/layout/Topbar.tsx';
import { BrandLogo } from './components/common/BrandLogo.tsx';
import { PageTransition } from './components/3d/PageTransition.tsx';
import { DashboardPage } from './modules/dashboard/DashboardPage.tsx';
import { ApprovalCentrePage } from './modules/approvals/ApprovalCentrePage.tsx';
import { CompanySettingsPage } from './modules/company/CompanySettingsPage.tsx';
import { BranchesPage } from './modules/branches/BranchesPage.tsx';
import { WarehousesPage } from './modules/warehouses/WarehousesPage.tsx';
import { UsersPage } from './modules/users/UsersPage.tsx';
import { RolesPage } from './modules/roles/RolesPage.tsx';
import { ProductsPage } from './modules/products/ProductsPage.tsx';
import { AuditLogsPage } from './modules/audit/AuditLogsPage.tsx';
import { CustomersPage } from './modules/customers/CustomersPage.tsx';
import { DealersPage } from './modules/dealers/DealersPage.tsx';
import { SuppliersPage } from './modules/suppliers/SuppliersPage.tsx';
import { EmployeesPage } from './modules/employees/EmployeesPage.tsx';
import { TransportPage } from './modules/transport/TransportPage.tsx';
import { PurchaseOrdersPage } from './modules/purchase/PurchaseOrdersPage.tsx';
import { GrnPage } from './modules/grn/GrnPage.tsx';
import { InventoryPage } from './modules/inventory/InventoryPage.tsx';
import { StockTransfersPage } from './modules/transfers/StockTransfersPage.tsx';
import { ImportsPage } from './modules/imports/ImportsPage.tsx';
import { BomPage } from './modules/bom/BomPage.tsx';
import { ManufacturingPage } from './modules/manufacturing/ManufacturingPage.tsx';
import { QualityControlPage } from './modules/qc/QualityControlPage.tsx';
import { SalesOrdersPage } from './modules/sales/SalesOrdersPage.tsx';
import { GstInvoicesPage } from './modules/invoices/GstInvoicesPage.tsx';
import { AccountsPage } from './modules/accounts/AccountsPage.tsx';
import { ExpensesPage } from './modules/expenses/ExpensesPage.tsx';
import { DispatchPage } from './modules/dispatch/DispatchPage.tsx';
import { GatePassPage } from './modules/gate_pass/GatePassPage.tsx';
import { SmartCardPage } from './modules/smart_card/SmartCardPage.tsx';
import { ServicePage } from './modules/service/ServicePage.tsx';
import { WarrantyPage } from './modules/warranty/WarrantyPage.tsx';
import { SparePartsPage } from './modules/spare_parts/SparePartsPage.tsx';
import { ReportsPage } from './modules/reports/ReportsPage.tsx';
import { SystemSettingsPage } from './modules/settings/SystemSettingsPage.tsx';
import { ColoursPage } from './modules/masters/ColoursPage.tsx';
import { BatteriesPage } from './modules/masters/BatteriesPage.tsx';
import { ChargersPage } from './modules/masters/ChargersPage.tsx';
import { VehicleModelsPage } from './modules/masters/VehicleModelsPage.tsx';
import { PartyLedgerPage } from './modules/ledgers/PartyLedgerPage.tsx';
import { PaymentRequestsPage } from './modules/payments/PaymentRequestsPage.tsx';
import { TelecallingPage } from './modules/telecalling/TelecallingPage.tsx';
import { SuperAdminPage } from './modules/super_admin/SuperAdminPage.tsx';

const ROUTE_FALLBACK_MODULE: Partial<Record<ModuleKey, ModuleKey>> = {
  vl_models: 'products',
  colours: 'products',
  batteries: 'products',
  chargers: 'products',
  dealer_ledger: 'dealers',
  customer_ledger: 'customers',
  vendor_ledger: 'suppliers',
  payment_requests: 'expenses',
  expense_categories: 'expenses',
  telecalling: 'sales',
};

const ErpShell: React.FC = () => {
  const { authReady, loadingSession, actor, profile, company } = useAuth();
  const { activeDocument, closePrintPreview } = usePrintPreview();
  const [activeRoute, setActiveRoute] = useState<NavRoute>('dashboard');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [openCreateFlag, setOpenCreateFlag] = useState(false);
  const [ledgerFocusPartyId, setLedgerFocusPartyId] = useState<string | undefined>(undefined);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const notify = useCallback((type: 'success' | 'error', text: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, type, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5000);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const handleNavigate = useCallback((route: NavRoute, openCreate = false) => {
    setActiveRoute(route);
    setOpenCreateFlag(openCreate);
  }, []);

  // Register offline sync handler for queued expense drafts
  useEffect(() => {
    if (!actor) return;
    registerOfflineSyncHandler('expenses', async (draft) => {
      const p = draft.payload;
      await saveExpense(actor, {
        branchId: profile?.branchIds[0] ?? '',
        warehouseId: profile?.warehouseIds[0] ?? '',
        voucherNumber: String(p.voucherNumber || draft.idempotencyKey),
        expenseDate: String(p.expenseDate || new Date().toISOString().slice(0, 10)),
        category: String(p.category || 'Assembly Consumables'),
        description: String(p.description || draft.label),
        amount: Number(p.amount) || 0,
        gstAmount: Number(p.gstAmount) || 0,
        totalAmount: Number(p.totalAmount) || 0,
        paymentMode: (p.paymentMode as 'Cash' | 'Bank' | 'UPI') || 'Cash',
        status: 'Pending',
      });
    });
  }, [actor, profile]);

  if (!authReady || loadingSession) {
    return (
      <div className="min-h-screen novan-maroon-bg flex flex-col items-center justify-center p-6 text-center perspective-scene">
        <div className="relative mb-5">
          <div
            aria-hidden="true"
            className="novan-ring-orbit w-36 h-36 absolute -inset-4 animate-novan-ring-a"
          />
          <div className="relative rounded-full p-2 border border-[#D4AF75]/50 bg-[#2B0612]/60 shadow-2xl">
            <BrandLogo src={company?.logoUrl} width={96} height={96} />
          </div>
        </div>
        <p className="text-base font-bold novan-gold-text tracking-wide">NOVAN MOTORS ERP</p>
        <p className="text-xs text-[#F0DFE3]/80 mt-1">
          Verifying authentication and role permissions...
        </p>
      </div>
    );
  }

  if (!profile) {
    return <LoginScreen />;
  }

  if (activeDocument) {
    return (
      <>
        <PrintPreviewScreen
          doc={activeDocument}
          onBack={closePrintPreview}
          onNotify={notify}
        />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  const renderModule = () => {
    const canViewRoute =
      activeRoute === 'super_admin'
        ? isSuperAdminUser(profile)
        : activeRoute === 'roadmap' ||
          activeRoute === 'approvals' ||
          (ROUTE_FALLBACK_MODULE[activeRoute]
            ? hasModuleOrFallback(profile, activeRoute, ROUTE_FALLBACK_MODULE[activeRoute]!, 'view')
            : hasPermission(profile, activeRoute, 'view'));
    if (!canViewRoute) {
      return (
        <div className="novan-3d-surface rounded-2xl p-8 text-center">
          <h2 className="text-base font-semibold text-[#3B0818]">Access Restricted</h2>
          <p className="text-sm text-[#6E4F59] mt-1">
            {activeRoute === 'super_admin'
              ? 'This Control Panel is restricted exclusively to Super Admin accounts.'
              : 'Your assigned role does not include View permission for this module.'}
          </p>
        </div>
      );
    }

    switch (activeRoute) {
      case 'dashboard':
        return <DashboardPage onNavigate={handleNavigate} onNotify={notify} />;
      case 'approvals':
        return <ApprovalCentrePage onNavigate={handleNavigate} onNotify={notify} />;
      case 'super_admin':
        return <SuperAdminPage onNavigate={handleNavigate} onNotify={notify} />;
      case 'company':
        return <CompanySettingsPage onNotify={notify} />;
      case 'branches':
        return (
          <BranchesPage
            onNotify={notify}
            openCreateOnMount={openCreateFlag}
            onConsumeCreateFlag={() => setOpenCreateFlag(false)}
          />
        );
      case 'warehouses':
        return (
          <WarehousesPage
            onNotify={notify}
            openCreateOnMount={openCreateFlag}
            onConsumeCreateFlag={() => setOpenCreateFlag(false)}
          />
        );
      case 'users':
        return (
          <UsersPage
            onNotify={notify}
            openInviteOnMount={openCreateFlag}
            onConsumeInviteFlag={() => setOpenCreateFlag(false)}
          />
        );
      case 'roles':
        return <RolesPage onNotify={notify} />;
      case 'products':
        return (
          <ProductsPage
            onNotify={notify}
            openCreateOnMount={openCreateFlag}
            onConsumeCreateFlag={() => setOpenCreateFlag(false)}
          />
        );
      case 'vl_models':
        return <VehicleModelsPage onNotify={notify} />;
      case 'colours':
        return <ColoursPage onNotify={notify} />;
      case 'batteries':
        return <BatteriesPage onNotify={notify} />;
      case 'chargers':
        return <ChargersPage onNotify={notify} />;
      case 'customers':
        return (
          <CustomersPage
            onNotify={notify}
            onOpenLedger={(partyId) => {
              setLedgerFocusPartyId(partyId);
              handleNavigate('customer_ledger', false);
            }}
          />
        );
      case 'dealers':
        return (
          <DealersPage
            onNotify={notify}
            onOpenLedger={(partyId) => {
              setLedgerFocusPartyId(partyId);
              handleNavigate('dealer_ledger', false);
            }}
          />
        );
      case 'suppliers':
        return (
          <SuppliersPage
            onNotify={notify}
            onOpenLedger={(partyId) => {
              setLedgerFocusPartyId(partyId);
              handleNavigate('vendor_ledger', false);
            }}
          />
        );
      case 'dealer_ledger':
        return (
          <PartyLedgerPage
            key="ledger-dealer"
            partyType="Dealer"
            initialPartyId={ledgerFocusPartyId}
            onNotify={notify}
          />
        );
      case 'customer_ledger':
        return (
          <PartyLedgerPage
            key="ledger-customer"
            partyType="Customer"
            initialPartyId={ledgerFocusPartyId}
            onNotify={notify}
          />
        );
      case 'vendor_ledger':
        return (
          <PartyLedgerPage
            key="ledger-vendor"
            partyType="Vendor"
            initialPartyId={ledgerFocusPartyId}
            onNotify={notify}
          />
        );
      case 'employees':
        return <EmployeesPage onNotify={notify} />;
      case 'transport':
        return <TransportPage onNotify={notify} />;
      case 'purchase':
        return <PurchaseOrdersPage onNotify={notify} />;
      case 'grn':
        return <GrnPage onNotify={notify} />;
      case 'inventory':
        return <InventoryPage onNotify={notify} />;
      case 'transfers':
        return <StockTransfersPage onNotify={notify} />;
      case 'imports':
        return <ImportsPage onNotify={notify} />;
      case 'bom':
        return <BomPage onNotify={notify} />;
      case 'manufacturing':
        return <ManufacturingPage onNotify={notify} />;
      case 'qc':
        return <QualityControlPage onNotify={notify} />;
      case 'sales':
        return <SalesOrdersPage onNotify={notify} />;
      case 'telecalling':
        return <TelecallingPage onNotify={notify} />;
      case 'invoices':
        return <GstInvoicesPage onNotify={notify} />;
      case 'accounts':
        return <AccountsPage onNotify={notify} />;
      case 'expenses':
        return <ExpensesPage onNotify={notify} />;
      case 'payment_requests':
      case 'expense_categories':
        return <PaymentRequestsPage onNotify={notify} />;
      case 'dispatch':
        return <DispatchPage onNotify={notify} />;
      case 'gate_pass':
        return <GatePassPage onNotify={notify} />;
      case 'smart_card':
        return <SmartCardPage onNotify={notify} />;
      case 'service':
        return <ServicePage onNotify={notify} />;
      case 'warranty':
        return <WarrantyPage onNotify={notify} />;
      case 'spare_parts':
        return <SparePartsPage onNotify={notify} />;
      case 'reports':
        return <ReportsPage onNotify={notify} />;
      case 'audit_logs':
        return <AuditLogsPage onNotify={notify} />;
      case 'settings':
        return <SystemSettingsPage onNotify={notify} />;
      default:
        return <DashboardPage onNavigate={handleNavigate} onNotify={notify} />;
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F5F6] flex">
      <Sidebar
        activeRoute={activeRoute}
        onNavigate={(r) => handleNavigate(r, false)}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <Topbar
          activeRoute={activeRoute}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onNavigate={(r) => handleNavigate(r, false)}
        />
        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          <PageTransition routeKey={activeRoute}>{renderModule()}</PageTransition>
        </main>
      </div>

      <OfflineIndicator />
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <InvoiceSettingsProvider>
          <PrintPreviewProvider>
            <ErpShell />
          </PrintPreviewProvider>
        </InvoiceSettingsProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}
