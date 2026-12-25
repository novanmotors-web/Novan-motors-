import React from 'react';
import { CheckCircle2, Ban, Clock, ShieldAlert } from 'lucide-react';

type StatusVariant =
  | 'active'
  | 'inactive'
  | 'disabled'
  | 'pending'
  | 'accepted'
  | 'revoked'
  | 'success'
  | 'denied'
  | 'failed';

export const StatusBadge: React.FC<{
  status: StatusVariant;
  label?: string;
}> = ({ status, label }) => {
  const styles: Record<StatusVariant, { cls: string; icon: React.ReactNode; defaultLabel: string }> = {
    active: {
      cls: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      icon: <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />,
      defaultLabel: 'Active',
    },
    accepted: {
      cls: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      icon: <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />,
      defaultLabel: 'Accepted',
    },
    success: {
      cls: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      icon: <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />,
      defaultLabel: 'Success',
    },
    pending: {
      cls: 'bg-amber-50 text-amber-800 border-amber-200',
      icon: <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0" />,
      defaultLabel: 'Pending',
    },
    inactive: {
      cls: 'bg-slate-100 text-slate-700 border-slate-200',
      icon: <Ban className="w-3.5 h-3.5 text-slate-500 shrink-0" />,
      defaultLabel: 'Inactive',
    },
    disabled: {
      cls: 'bg-red-50 text-red-800 border-red-200',
      icon: <Ban className="w-3.5 h-3.5 text-red-600 shrink-0" />,
      defaultLabel: 'Disabled',
    },
    revoked: {
      cls: 'bg-red-50 text-red-800 border-red-200',
      icon: <Ban className="w-3.5 h-3.5 text-red-600 shrink-0" />,
      defaultLabel: 'Revoked',
    },
    denied: {
      cls: 'bg-red-50 text-red-800 border-red-200',
      icon: <ShieldAlert className="w-3.5 h-3.5 text-red-600 shrink-0" />,
      defaultLabel: 'Denied',
    },
    failed: {
      cls: 'bg-red-50 text-red-800 border-red-200',
      icon: <ShieldAlert className="w-3.5 h-3.5 text-red-600 shrink-0" />,
      defaultLabel: 'Failed',
    },
  };

  const cfg = styles[status] ?? styles.inactive;
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-xs font-medium rounded-md border whitespace-nowrap ${cfg.cls}`}
    >
      {cfg.icon}
      {label ?? cfg.defaultLabel}
    </span>
  );
};
