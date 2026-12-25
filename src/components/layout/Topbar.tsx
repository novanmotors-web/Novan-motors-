import React, { useEffect, useState } from 'react';
import { Bell, Globe, LogOut, Menu, Search, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { t } from '../../i18n/translations.ts';
import { hasPermission, isSuperAdminUser } from '../../lib/permissions.ts';
import { listProducts } from '../../services/erpService.ts';
import { listVehicleSerials } from '../../services/manufacturingService.ts';
import { listStockBalances, listGrns } from '../../services/procurementInventoryService.ts';
import { listSalesInvoices, listExpenses } from '../../services/salesFinanceService.ts';
import { listWarrantyRecords } from '../../services/dispatchServiceWarrantyService.ts';
import {
  markNotificationRead,
  subscribeErpNotifications,
} from '../../services/paymentRequestService.ts';
import type { ErpNotification } from '../../types/erp.ts';
import { PWAInstallButton } from '../common/PWAInstallButton.tsx';
import type { NavRoute } from './Sidebar.tsx';

interface TopbarProps {
  activeRoute: NavRoute;
  onOpenMobileMenu: () => void;
  onNavigate: (route: NavRoute) => void;
}

interface SearchHit {
  id: string;
  title: string;
  subtitle: string;
  route: NavRoute;
}

interface AlertItem {
  id: string;
  text: string;
  route: NavRoute;
}

export const Topbar: React.FC<TopbarProps> = ({
  activeRoute,
  onOpenMobileMenu,
  onNavigate,
}) => {
  const { actor, profile, company, language, setLanguage, logout } = useAuth();
  const [searchOpen, setSearchOpen] = useState(false);
  const [queryText, setQueryText] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [searching, setSearching] = useState(false);

  const [alertsOpen, setAlertsOpen] = useState(false);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [liveNotifications, setLiveNotifications] = useState<ErpNotification[]>([]);

  const unreadCount = liveNotifications.filter(
    (n) => !profile?.uid || !(n.readByUids || []).includes(profile.uid),
  ).length;

  useEffect(() => {
    if (!actor || !profile) {
      setLiveNotifications([]);
      return;
    }
    const unsub = subscribeErpNotifications(actor.companyId, profile, (items) => {
      setLiveNotifications(items);
    });
    return () => unsub();
  }, [actor?.companyId, profile?.uid]);

  const routeLabelKey: Record<NavRoute, string> = {
    dashboard: 'dashboard',
    approvals: 'approvals',
    super_admin: 'superAdmin',
    company: 'companySettings',
    branches: 'branches',
    warehouses: 'warehouses',
    users: 'users',
    roles: 'roles',
    products: 'products',
    vl_models: 'vl_models',
    colours: 'colours',
    batteries: 'batteries',
    chargers: 'chargers',
    customers: 'customers',
    dealers: 'dealers',
    suppliers: 'suppliers',
    dealer_ledger: 'dealer_ledger',
    customer_ledger: 'customer_ledger',
    vendor_ledger: 'vendor_ledger',
    employees: 'employees',
    transport: 'transport',
    purchase: 'purchase',
    grn: 'grn',
    inventory: 'inventory',
    transfers: 'transfers',
    imports: 'imports',
    bom: 'bom',
    manufacturing: 'manufacturing',
    qc: 'qc',
    sales: 'sales',
    telecalling: 'telecalling',
    invoices: 'invoices',
    accounts: 'accounts',
    expenses: 'expenses',
    payment_requests: 'payment_requests',
    expense_categories: 'expense_categories',
    dispatch: 'dispatch',
    gate_pass: 'gate_pass',
    smart_card: 'smart_card',
    service: 'service',
    warranty: 'warranty',
    spare_parts: 'spare_parts',
    reports: 'reports',
    audit_logs: 'auditLogs',
    settings: 'settings',
    roadmap: 'roadmap',
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Load live alerts lazily when bell opened
  const loadAlerts = async () => {
    if (!actor) return;
    try {
      const [products, balances, grns, expenses, warranties] = await Promise.all([
        hasPermission(profile, 'products', 'view') ? listProducts(actor) : Promise.resolve([]),
        hasPermission(profile, 'inventory', 'view') ? listStockBalances(actor) : Promise.resolve([]),
        hasPermission(profile, 'grn', 'view') ? listGrns(actor) : Promise.resolve([]),
        hasPermission(profile, 'expenses', 'view') ? listExpenses(actor) : Promise.resolve([]),
        hasPermission(profile, 'warranty', 'view') ? listWarrantyRecords(actor) : Promise.resolve([]),
      ]);

      const next: AlertItem[] = [];
      const qtyMap = new Map<string, number>();
      balances.forEach((b) => qtyMap.set(b.productId, (qtyMap.get(b.productId) ?? 0) + b.availableQty));

      products.forEach((p) => {
        if (p.minimumStock > 0 && (qtyMap.get(p.id) ?? 0) <= p.minimumStock) {
          next.push({
            id: `low-${p.id}`,
            text: `Low stock: ${p.name} (${qtyMap.get(p.id) ?? 0} / min ${p.minimumStock})`,
            route: 'inventory',
          });
        }
      });

      grns
        .filter((g) => g.status === 'Draft')
        .forEach((g) =>
          next.push({
            id: `grn-${g.id}`,
            text: `GRN pending approval: ${g.grnNumber} (${g.supplierName})`,
            route: 'grn',
          }),
        );

      expenses
        .filter((e) => e.status === 'Pending')
        .forEach((e) =>
          next.push({
            id: `exp-${e.id}`,
            text: `Expense awaiting approval: ${e.voucherNumber} (₹${e.totalAmount})`,
            route: 'expenses',
          }),
        );

      const now = Date.now();
      warranties.forEach((w) => {
        const diffDays = Math.ceil((new Date(w.expiryDate).getTime() - now) / 86400000);
        if (diffDays >= 0 && diffDays <= 30) {
          next.push({
            id: `war-${w.id}`,
            text: `Warranty expiring in ${diffDays}d: ${w.registrationNumber} (${w.chassisNumber})`,
            route: 'warranty',
          });
        }
      });

      setAlerts(next.slice(0, 12));
    } catch {
      // Ignore notification fetch failure
    }
  };

  useEffect(() => {
    if (!searchOpen || !actor) return;
    const q = queryText.trim().toLowerCase();
    if (!q) {
      setHits([]);
      return;
    }
    let active = true;
    setSearching(true);
    void Promise.all([
      hasPermission(profile, 'products', 'view') ? listProducts(actor) : Promise.resolve([]),
      hasPermission(profile, 'manufacturing', 'view') ? listVehicleSerials(actor) : Promise.resolve([]),
      hasPermission(profile, 'invoices', 'view') ? listSalesInvoices(actor) : Promise.resolve([]),
    ])
      .then(([pr, ser, inv]) => {
        if (!active) return;
        const found: SearchHit[] = [];
        pr.filter(
          (p) =>
            p.name.toLowerCase().includes(q) ||
            p.sku.toLowerCase().includes(q) ||
            p.productCode.toLowerCase().includes(q),
        )
          .slice(0, 5)
          .forEach((p) =>
            found.push({
              id: `p-${p.id}`,
              title: `${p.productCode} · ${p.name}`,
              subtitle: `Product (${p.productType}) · HSN ${p.hsnCode}`,
              route: 'products',
            }),
          );
        ser
          .filter(
            (s) =>
              s.chassisNumber.toLowerCase().includes(q) ||
              s.motorNumber.toLowerCase().includes(q) ||
              s.vehicleNumber.toLowerCase().includes(q),
          )
          .slice(0, 5)
          .forEach((s) =>
            found.push({
              id: `s-${s.id}`,
              title: `${s.chassisNumber} · ${s.vehicleModel}`,
              subtitle: `Vehicle Serial · ${s.lifecycleStatus} · ${s.customerName || 'In Factory'}`,
              route: 'manufacturing',
            }),
          );
        inv
          .filter(
            (i) =>
              i.invoiceNumber.toLowerCase().includes(q) ||
              i.partyName.toLowerCase().includes(q),
          )
          .slice(0, 5)
          .forEach((i) =>
            found.push({
              id: `i-${i.id}`,
              title: `${i.invoiceNumber} · ${i.partyName}`,
              subtitle: `GST Invoice · ₹${i.grandTotal} (${i.status})`,
              route: 'invoices',
            }),
          );
        setHits(found);
      })
      .finally(() => {
        if (active) setSearching(false);
      });
    return () => {
      active = false;
    };
  }, [searchOpen, queryText, actor, profile]);

  return (
    <>
      <header className="sticky top-0 z-30 novan-topbar-glass px-4 sm:px-6 h-16 flex items-center justify-between gap-4 no-print">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label="Open navigation menu"
            className="lg:hidden p-2 -ml-2 text-[#5B1026] hover:bg-[#5B1026]/8 rounded-xl"
          >
            <Menu className="w-5 h-5" />
          </button>

          <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-sm min-w-0">
            <button
              type="button"
              onClick={() => onNavigate('dashboard')}
              className="font-semibold text-[#3B0818] hover:text-[#801C3A] whitespace-nowrap hidden sm:inline transition-colors"
            >
              {company?.name || 'NOVAN MOTORS'}
            </button>
            <span className="text-[#D4AF75] hidden sm:inline" aria-hidden="true">
              /
            </span>
            <span className="font-semibold text-[#5B1026] truncate">
              {t(language, routeLabelKey[activeRoute])}
            </span>
          </nav>
        </div>

        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          {/* Global Quick Search */}
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className="inline-flex items-center gap-2 px-2.5 py-1.5 text-xs text-slate-600 bg-slate-50 border border-slate-200 hover:bg-slate-100 rounded-lg"
            title="Global Search (Ctrl+K)"
          >
            <Search className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Quick Search</span>
            <span className="hidden lg:inline text-[10px] font-mono-tabular text-slate-400 border border-slate-200 rounded px-1">
              Ctrl+K
            </span>
          </button>

          {/* Notification Centre */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                const next = !alertsOpen;
                setAlertsOpen(next);
                if (next) void loadAlerts();
              }}
              aria-label="Notifications"
              className="relative p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[#801C3A] text-[#F5E7C4] text-[10px] font-bold flex items-center justify-center leading-none">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>

            {alertsOpen && (
              <div className="absolute right-0 mt-2 w-80 bg-white border border-slate-200 rounded-xl shadow-xl z-50 overflow-hidden">
                <div className="px-3.5 py-2.5 border-b border-slate-200 flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-900">
                    Notifications &amp; Alerts {unreadCount > 0 ? `(${unreadCount})` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => setAlertsOpen(false)}
                    className="text-slate-400 hover:text-slate-700"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                  {liveNotifications.length > 0 && (
                    <div className="bg-[#FAF6F7]/70">
                      <div className="px-3.5 py-1.5 text-[10px] font-bold uppercase tracking-wider text-[#5B1026] border-b border-[#EFE3E6]">
                        Payment Workflow (Live)
                      </div>
                      {liveNotifications.slice(0, 8).map((n) => {
                        const isUnread = !profile?.uid || !(n.readByUids || []).includes(profile.uid);
                        return (
                          <button
                            key={n.id}
                            type="button"
                            onClick={() => {
                              if (actor && isUnread) {
                                void markNotificationRead(actor, n.id).catch(() => undefined);
                              }
                              onNavigate('payment_requests');
                              setAlertsOpen(false);
                            }}
                            className={`w-full text-left px-3.5 py-2.5 hover:bg-white transition-colors block ${
                              isUnread ? 'border-l-2 border-[#801C3A] bg-[#FAF5F0]/80' : ''
                            }`}
                          >
                            <div className="text-xs font-semibold text-[#3B0818] truncate">{n.title}</div>
                            <div className="text-[11px] text-[#6E4F59] mt-0.5 line-clamp-2">{n.message}</div>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {alerts.length > 0 && (
                    <div className="px-3.5 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500 border-b border-slate-100 bg-slate-50">
                      Operational Alerts
                    </div>
                  )}
                  {alerts.length === 0 && liveNotifications.length === 0 ? (
                    <div className="p-4 text-xs text-slate-500 text-center">
                      No pending notifications or alerts.
                    </div>
                  ) : (
                    alerts.map((al) => (
                      <button
                        key={al.id}
                        type="button"
                        onClick={() => {
                          onNavigate(al.route);
                          setAlertsOpen(false);
                        }}
                        className="w-full text-left px-3.5 py-2.5 text-xs text-slate-700 hover:bg-slate-50 block"
                      >
                        {al.text}
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          <PWAInstallButton />

          {/* Language Toggle EN / BN */}
          <div className="flex items-center gap-0.5 bg-slate-100 border border-slate-200 rounded-lg p-0.5">
            <Globe className="w-3.5 h-3.5 text-slate-500 ml-1.5 mr-1 hidden sm:block" />
            <button
              type="button"
              onClick={() => void setLanguage('en')}
              className={`px-2 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                language === 'en'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => void setLanguage('bn')}
              className={`px-2 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                language === 'bn'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              বাংলা
            </button>
          </div>

          {/* User Profile Summary */}
          <div className="hidden md:flex items-center gap-2 text-right pl-2 border-l border-slate-200">
            <div className="leading-tight">
              <div className="text-xs font-semibold text-slate-900">{profile?.displayName}</div>
              <div className="text-[11px] text-slate-500">
                {isSuperAdminUser(profile)
                  ? 'Super Admin'
                  : profile?.isAdmin
                    ? 'Admin'
                    : `${profile?.warehouseIds.length ?? 0} Warehouse(s)`}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void logout()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{t(language, 'signOut')}</span>
          </button>
        </div>
      </header>

      {/* Global Search Modal */}
      {searchOpen && (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/60 p-4 pt-20 no-print">
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden">
            <div className="flex items-center gap-2 px-4 py-3 border-b border-slate-200">
              <Search className="w-4 h-4 text-slate-400 shrink-0" />
              <input
                type="text"
                autoFocus
                value={queryText}
                onChange={(e) => setQueryText(e.target.value)}
                placeholder="Search products, SKU, chassis/motor serial, or invoice number..."
                className="flex-1 text-sm outline-none"
              />
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
              {searching ? (
                <div className="p-4 text-xs text-slate-500 text-center">Searching Firestore...</div>
              ) : hits.length === 0 ? (
                <div className="p-6 text-xs text-slate-500 text-center">
                  {queryText.trim()
                    ? 'No matching products, chassis serials, or invoices found.'
                    : 'Type a SKU, chassis number, or invoice number to jump directly.'}
                </div>
              ) : (
                hits.map((h) => (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() => {
                      onNavigate(h.route);
                      setSearchOpen(false);
                      setQueryText('');
                    }}
                    className="w-full text-left px-4 py-3 hover:bg-slate-50"
                  >
                    <div className="text-xs font-semibold text-slate-900">{h.title}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">{h.subtitle}</div>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
