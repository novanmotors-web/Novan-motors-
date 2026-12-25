import React from 'react';
import {
  ArrowLeftRight,
  Award,
  BarChart3,
  BatteryCharging,
  BookOpen,
  Building2,
  CarFront,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  Cog,
  CreditCard,
  Factory,
  FilePlus2,
  FileText,
  GitBranch,
  Globe2,
  Layers,
  LayoutDashboard,
  Package,
  Palette,
  PhoneCall,
  PlugZap,
  Receipt,
  Route,
  Settings,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Store,
  Truck,
  UserCheck,
  Users,
  Wallet,
  Warehouse as WarehouseIcon,
  Wrench,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { hasModuleOrFallback, hasPermission, isSuperAdminUser } from '../../lib/permissions.ts';
import { t } from '../../i18n/translations.ts';
import type { ModuleKey } from '../../types/erp.ts';
import { BrandLogo } from '../common/BrandLogo.tsx';
import { ThreeDSidebar } from '../3d/ThreeDSidebar.tsx';
import { ThreeDMenu, ThreeDMenuItem } from '../3d/ThreeDMenu.tsx';

export type NavRoute = ModuleKey | 'roadmap' | 'approvals' | 'super_admin';

interface SidebarProps {
  activeRoute: NavRoute;
  onNavigate: (route: NavRoute) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

interface NavItem {
  key: NavRoute;
  labelKey: string;
  icon: React.ReactNode;
  permModule: ModuleKey;
  fallbackModule?: ModuleKey;
}

interface NavGroup {
  title: string;
  items: NavItem[];
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeRoute,
  onNavigate,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
}) => {
  const { profile, company, language } = useAuth();

  const groups: NavGroup[] = [
    {
      title: 'Overview',
      items: [
        {
          key: 'dashboard',
          labelKey: 'dashboard',
          icon: <LayoutDashboard className="w-4 h-4 shrink-0" />,
          permModule: 'dashboard',
        },
        {
          key: 'approvals',
          labelKey: 'approvals',
          icon: <ClipboardCheck className="w-4 h-4 shrink-0" />,
          permModule: 'dashboard',
        },
        {
          key: 'super_admin',
          labelKey: 'superAdmin',
          icon: <ShieldAlert className="w-4 h-4 shrink-0" />,
          permModule: 'dashboard',
        },
      ],
    },
    {
      title: 'Organization & Masters',
      items: [
        {
          key: 'company',
          labelKey: 'companySettings',
          icon: <Building2 className="w-4 h-4 shrink-0" />,
          permModule: 'company',
        },
        {
          key: 'branches',
          labelKey: 'branches',
          icon: <GitBranch className="w-4 h-4 shrink-0" />,
          permModule: 'branches',
        },
        {
          key: 'warehouses',
          labelKey: 'warehouses',
          icon: <WarehouseIcon className="w-4 h-4 shrink-0" />,
          permModule: 'warehouses',
        },
        {
          key: 'products',
          labelKey: 'products',
          icon: <Package className="w-4 h-4 shrink-0" />,
          permModule: 'products',
        },
        {
          key: 'vl_models',
          labelKey: 'vl_models',
          icon: <CarFront className="w-4 h-4 shrink-0" />,
          permModule: 'vl_models',
          fallbackModule: 'products',
        },
        {
          key: 'colours',
          labelKey: 'colours',
          icon: <Palette className="w-4 h-4 shrink-0" />,
          permModule: 'colours',
          fallbackModule: 'products',
        },
        {
          key: 'batteries',
          labelKey: 'batteries',
          icon: <BatteryCharging className="w-4 h-4 shrink-0" />,
          permModule: 'batteries',
          fallbackModule: 'products',
        },
        {
          key: 'chargers',
          labelKey: 'chargers',
          icon: <PlugZap className="w-4 h-4 shrink-0" />,
          permModule: 'chargers',
          fallbackModule: 'products',
        },
      ],
    },
    {
      title: 'Parties & HR',
      items: [
        {
          key: 'customers',
          labelKey: 'customers',
          icon: <UserCheck className="w-4 h-4 shrink-0" />,
          permModule: 'customers',
        },
        {
          key: 'dealers',
          labelKey: 'dealers',
          icon: <Store className="w-4 h-4 shrink-0" />,
          permModule: 'dealers',
        },
        {
          key: 'suppliers',
          labelKey: 'suppliers',
          icon: <ShoppingBag className="w-4 h-4 shrink-0" />,
          permModule: 'suppliers',
        },
        {
          key: 'employees',
          labelKey: 'employees',
          icon: <Users className="w-4 h-4 shrink-0" />,
          permModule: 'employees',
        },
        {
          key: 'transport',
          labelKey: 'transport',
          icon: <Route className="w-4 h-4 shrink-0" />,
          permModule: 'transport',
        },
      ],
    },
    {
      title: 'Procurement & Inventory',
      items: [
        {
          key: 'purchase',
          labelKey: 'purchase',
          icon: <ShoppingCart className="w-4 h-4 shrink-0" />,
          permModule: 'purchase',
        },
        {
          key: 'grn',
          labelKey: 'grn',
          icon: <ClipboardCheck className="w-4 h-4 shrink-0" />,
          permModule: 'grn',
        },
        {
          key: 'inventory',
          labelKey: 'inventory',
          icon: <Layers className="w-4 h-4 shrink-0" />,
          permModule: 'inventory',
        },
        {
          key: 'transfers',
          labelKey: 'transfers',
          icon: <ArrowLeftRight className="w-4 h-4 shrink-0" />,
          permModule: 'transfers',
        },
        {
          key: 'imports',
          labelKey: 'imports',
          icon: <Globe2 className="w-4 h-4 shrink-0" />,
          permModule: 'imports',
        },
      ],
    },
    {
      title: 'Manufacturing & QC',
      items: [
        {
          key: 'bom',
          labelKey: 'bom',
          icon: <BookOpen className="w-4 h-4 shrink-0" />,
          permModule: 'bom',
        },
        {
          key: 'manufacturing',
          labelKey: 'manufacturing',
          icon: <Factory className="w-4 h-4 shrink-0" />,
          permModule: 'manufacturing',
        },
        {
          key: 'qc',
          labelKey: 'qc',
          icon: <CheckSquare className="w-4 h-4 shrink-0" />,
          permModule: 'qc',
        },
      ],
    },
    {
      title: 'Sales, GST & Finance',
      items: [
        {
          key: 'sales',
          labelKey: 'sales',
          icon: <FileText className="w-4 h-4 shrink-0" />,
          permModule: 'sales',
        },
        {
          key: 'telecalling',
          labelKey: 'telecalling',
          icon: <PhoneCall className="w-4 h-4 shrink-0" />,
          permModule: 'telecalling',
          fallbackModule: 'sales',
        },
        {
          key: 'invoices',
          labelKey: 'invoices',
          icon: <Receipt className="w-4 h-4 shrink-0" />,
          permModule: 'invoices',
        },
        {
          key: 'accounts',
          labelKey: 'accounts',
          icon: <Wallet className="w-4 h-4 shrink-0" />,
          permModule: 'accounts',
        },
        {
          key: 'dealer_ledger',
          labelKey: 'dealer_ledger',
          icon: <BookOpen className="w-4 h-4 shrink-0" />,
          permModule: 'dealer_ledger',
          fallbackModule: 'dealers',
        },
        {
          key: 'customer_ledger',
          labelKey: 'customer_ledger',
          icon: <BookOpen className="w-4 h-4 shrink-0" />,
          permModule: 'customer_ledger',
          fallbackModule: 'customers',
        },
        {
          key: 'vendor_ledger',
          labelKey: 'vendor_ledger',
          icon: <BookOpen className="w-4 h-4 shrink-0" />,
          permModule: 'vendor_ledger',
          fallbackModule: 'suppliers',
        },
        {
          key: 'payment_requests',
          labelKey: 'payment_requests',
          icon: <FilePlus2 className="w-4 h-4 shrink-0" />,
          permModule: 'payment_requests',
          fallbackModule: 'expenses',
        },
        {
          key: 'expenses',
          labelKey: 'expenses',
          icon: <IndianRupeeIcon />,
          permModule: 'expenses',
        },
      ],
    },
    {
      title: 'Dispatch & After-Sales',
      items: [
        {
          key: 'dispatch',
          labelKey: 'dispatch',
          icon: <Truck className="w-4 h-4 shrink-0" />,
          permModule: 'dispatch',
        },
        {
          key: 'gate_pass',
          labelKey: 'gate_pass',
          icon: <ShieldCheck className="w-4 h-4 shrink-0" />,
          permModule: 'gate_pass',
        },
        {
          key: 'smart_card',
          labelKey: 'smart_card',
          icon: <CreditCard className="w-4 h-4 shrink-0" />,
          permModule: 'smart_card',
        },
        {
          key: 'service',
          labelKey: 'service',
          icon: <Wrench className="w-4 h-4 shrink-0" />,
          permModule: 'service',
        },
        {
          key: 'warranty',
          labelKey: 'warranty',
          icon: <Award className="w-4 h-4 shrink-0" />,
          permModule: 'warranty',
        },
        {
          key: 'spare_parts',
          labelKey: 'spare_parts',
          icon: <Cog className="w-4 h-4 shrink-0" />,
          permModule: 'spare_parts',
        },
      ],
    },
    {
      title: 'Reports, RBAC & System',
      items: [
        {
          key: 'reports',
          labelKey: 'reports',
          icon: <BarChart3 className="w-4 h-4 shrink-0" />,
          permModule: 'reports',
        },
        {
          key: 'users',
          labelKey: 'users',
          icon: <Users className="w-4 h-4 shrink-0" />,
          permModule: 'users',
        },
        {
          key: 'roles',
          labelKey: 'roles',
          icon: <Shield className="w-4 h-4 shrink-0" />,
          permModule: 'roles',
        },
        {
          key: 'audit_logs',
          labelKey: 'auditLogs',
          icon: <ClipboardList className="w-4 h-4 shrink-0" />,
          permModule: 'audit_logs',
        },
        {
          key: 'settings',
          labelKey: 'settings',
          icon: <Settings className="w-4 h-4 shrink-0" />,
          permModule: 'settings',
        },
      ],
    },
  ];

  const navContent = (
    <div className="flex flex-col h-full text-[#F3E6E9]">
      {/* Top-Left Official NOVAN MOTORS Logo */}
      <div className="px-4 py-4 border-b border-[#D4AF75]/20 flex items-center justify-between gap-2 min-h-[70px]">
        <button
          type="button"
          onClick={() => {
            onNavigate('dashboard');
            onCloseMobile();
          }}
          className="flex items-center gap-3 text-left min-w-0 group"
        >
          <div className="relative rounded-full p-0.5 border border-[#D4AF75]/45 bg-[#2B0612]/55 shadow-[0_6px_16px_-6px_rgba(0,0,0,0.55)] group-hover:border-[#EAD2A2]/75 transition-colors">
            <BrandLogo
              src={company?.logoUrl}
              width={collapsed ? 34 : 42}
              height={collapsed ? 34 : 42}
            />
          </div>
          {!collapsed && (
            <div className="min-w-0">
              <div className="text-sm font-bold tracking-tight truncate novan-gold-text">
                {company?.name || 'NOVAN MOTORS'}
              </div>
              <div className="text-[11px] text-[#E6CDD3]/75 truncate">
                EV Manufacturing ERP
              </div>
            </div>
          )}
        </button>

        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="lg:hidden p-1.5 text-[#EAD2A2] hover:text-white rounded-lg hover:bg-white/10"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Grouped 3D Expanding Navigation Links for all Modules */}
      <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-3">
        {groups.map((grp) => {
          const visible = grp.items.filter((it) => {
            if (it.key === 'super_admin') {
              return isSuperAdminUser(profile);
            }
            if (it.key === 'approvals') {
              return Boolean(
                profile?.isAdmin ||
                  hasPermission(profile, 'grn', 'view') ||
                  hasPermission(profile, 'expenses', 'view') ||
                  hasPermission(profile, 'payment_requests', 'view') ||
                  hasPermission(profile, 'purchase', 'view') ||
                  hasPermission(profile, 'transfers', 'view') ||
                  hasPermission(profile, 'users', 'view'),
              );
            }
            return it.fallbackModule
              ? hasModuleOrFallback(profile, it.permModule, it.fallbackModule, 'view')
              : hasPermission(profile, it.permModule, 'view');
          });
          if (visible.length === 0) return null;
          const hasActiveChild = visible.some((it) => it.key === activeRoute);
          return (
            <ThreeDMenu
              key={grp.title}
              title={grp.title}
              collapsed={collapsed}
              defaultOpen={grp.title === 'Overview' || grp.title === 'Procurement & Inventory' || grp.title === 'Sales, GST & Finance' || hasActiveChild}
              hasActiveChild={hasActiveChild}
            >
              {visible.map((item) => (
                <ThreeDMenuItem
                  key={item.key}
                  active={activeRoute === item.key}
                  collapsed={collapsed}
                  icon={item.icon}
                  label={t(language, item.labelKey)}
                  onClick={() => {
                    onNavigate(item.key);
                    onCloseMobile();
                  }}
                />
              ))}
            </ThreeDMenu>
          );
        })}
      </nav>

      {/* Collapse Toggle (Desktop) */}
      <div className="hidden lg:flex items-center justify-between px-3 py-3 border-t border-[#D4AF75]/20 bg-[#21040D]/45">
        {!collapsed && (
          <span className="text-[11px] text-[#EAD2A2]/80 truncate">
            {isSuperAdminUser(profile)
              ? 'Super Admin Authority'
              : profile?.isAdmin
                ? 'Administrator Access'
                : 'Scoped Access'}
          </span>
        )}
        <button
          type="button"
          onClick={onToggleCollapse}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="p-1.5 text-[#EAD2A2] hover:text-white hover:bg-white/10 rounded-lg transition-colors ml-auto"
        >
          {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>
      </div>
    </div>
  );

  return (
    <ThreeDSidebar
      collapsed={collapsed}
      mobileOpen={mobileOpen}
      onCloseMobile={onCloseMobile}
    >
      {navContent}
    </ThreeDSidebar>
  );
};

function IndianRupeeIcon() {
  return (
    <span className="w-4 h-4 shrink-0 inline-flex items-center justify-center font-bold text-xs">
      ₹
    </span>
  );
}
