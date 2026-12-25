import React from 'react';
import { CheckCircle2, Clock } from 'lucide-react';

const PHASES = [
  {
    phase: 'Phase 1',
    status: 'completed' as const,
    title: 'Core Foundation, Security & Master Setup',
    items: [
      'Firebase Authentication & session management',
      'Company Settings (GSTIN, PAN, Bank, Logo Dimensions)',
      'Branch Master & Warehouse Master with isolation',
      '10 Standard ERP Roles & Granular Permissions Matrix',
      'User Management & Email-Verified Invitations',
      'Product Master (Finished EVs, Batteries, Motors, Spares)',
      'Immutable Audit Logs & Live Phase 1 Dashboard',
    ],
  },
  {
    phase: 'Phase 2',
    status: 'pending' as const,
    title: 'Parties, Workforce & Catalog Taxonomies',
    items: [
      'Customer Master & Dealer Master',
      'Supplier Master & Transporter Master',
      'Employee Master',
      'Product Category, Model & Colour Masters',
    ],
  },
  {
    phase: 'Phase 3',
    status: 'pending' as const,
    title: 'Purchase & Warehouse Inventory Ledger',
    items: [
      'Purchase Requisition, Quotation & Purchase Order Approval',
      'GRN Inspection (Accepted / Rejected / Damage) updating stock',
      'Stock Ledger, Stock Adjustments & Multi-Warehouse Transfers',
    ],
  },
  {
    phase: 'Phase 4',
    status: 'pending' as const,
    title: 'E-Rickshaw Manufacturing & Assembly',
    items: [
      'Bill of Materials (BOM) & Production Orders',
      'Material Reservation & Issue',
      'Assembly Entry, Quality Check & Chassis/Motor Traceability',
    ],
  },
  {
    phase: 'Phase 5',
    status: 'pending' as const,
    title: 'Sales & GST Tax Invoicing',
    items: [
      'Sales Quotation, Order, GST Invoice (CGST+SGST / IGST)',
      'A4 & Thermal Print Layouts + Downloadable PDF Invoices',
      'Sales Return, Credit Note & Payment Receipts',
    ],
  },
  {
    phase: 'Phase 6',
    status: 'pending' as const,
    title: 'Dispatch & Security Gate Pass',
    items: [
      'Dispatch Planning & Vehicle/Dealer Allocation',
      'Gate Pass Types (Sales Dispatch, Material Inward/Outward)',
      'QR Code Verification & Security Check Workflow',
    ],
  },
  {
    phase: 'Phase 7',
    status: 'pending' as const,
    title: 'CR80 PVC Smart Card Printing & Verification',
    items: [
      'Front & Back 85.60 × 53.98 mm PVC Card Layout',
      'Chassis, Motor, Battery & Warranty QR Verification',
    ],
  },
  {
    phase: 'Phase 8',
    status: 'pending' as const,
    title: 'Service Job Cards & Warranty Management',
    items: [
      'Service Registration & Technician Assignment',
      'Vehicle, Battery, Motor, Controller & Charger Warranties',
    ],
  },
  {
    phase: 'Phase 9',
    status: 'pending' as const,
    title: 'Double-Entry Accounts, Finance & GST Reports',
    items: [
      'Chart of Accounts, Balanced Journal Entries & Vouchers',
      'Trial Balance, P&L, Balance Sheet & GST Returns Data',
    ],
  },
  {
    phase: 'Phase 10',
    status: 'pending' as const,
    title: 'Offline PWA Sync, Backups & Advanced MIS',
    items: [
      'Installable Android/Desktop PWA with IndexedDB Sync Queue',
      'Idempotency Keys, Conflict Detection & Database Backup Tools',
    ],
  },
];

export const UpcomingModulePage: React.FC = () => {
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-slate-900">
          NOVAN MOTORS ERP — Phased Delivery Roadmap
        </h1>
        <p className="text-sm text-slate-600 mt-0.5">
          Phase 1 is live and backed by Firestore security rules. Phases 2–10 are scheduled sequentially upon your approval.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {PHASES.map((p) => (
          <div
            key={p.phase}
            className="bg-white border border-slate-200 rounded-xl p-5 space-y-3"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="text-xs font-mono-tabular font-semibold text-[#7A0C1B]">
                {p.phase}
              </div>
              {p.status === 'completed' ? (
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 text-xs font-medium bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-md">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  Completed & Active
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 text-xs font-medium bg-slate-100 text-slate-700 border border-slate-200 rounded-md">
                  <Clock className="w-3.5 h-3.5 text-slate-500" />
                  Pending Approval
                </span>
              )}
            </div>

            <h2 className="text-sm font-semibold text-slate-900">{p.title}</h2>
            <ul className="space-y-1.5 text-xs text-slate-600 list-disc pl-4">
              {p.items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
};
