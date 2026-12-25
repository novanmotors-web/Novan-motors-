import React, { useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ChevronDown } from 'lucide-react';

export interface ThreeDMenuItemProps {
  active: boolean;
  collapsed: boolean;
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
}

export const ThreeDMenuItem: React.FC<ThreeDMenuItemProps> = ({
  active,
  collapsed,
  icon,
  label,
  onClick,
}) => {
  return (
    <button
      type="button"
      onClick={onClick}
      title={collapsed ? label : undefined}
      className={`group relative w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-medium whitespace-nowrap transition-all duration-180 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF75] ${
        active
          ? 'bg-gradient-to-r from-[#D4AF75]/28 via-[#801C3A]/85 to-[#5B1026]/80 text-[#F7E9CA] border border-[#D4AF75]/55 shadow-[0_8px_18px_-8px_rgba(212,175,117,0.45),inset_0_1px_0_rgba(255,244,218,0.35)] translate-x-0.5'
          : 'text-[#E7D8DC]/85 border border-transparent hover:bg-white/8 hover:text-white hover:border-[#D4AF75]/25 hover:translate-x-1'
      } ${collapsed ? 'justify-center px-2 hover:translate-x-0' : ''}`}
    >
      <span
        className={`shrink-0 transition-transform duration-180 ${
          active
            ? 'text-[#EAD2A2] scale-105'
            : 'text-[#D4AF75]/75 group-hover:text-[#EAD2A2] group-hover:scale-105'
        }`}
      >
        {icon}
      </span>
      {!collapsed && <span className="truncate">{label}</span>}
    </button>
  );
};

interface ThreeDMenuGroupProps {
  title: string;
  collapsed: boolean;
  defaultOpen?: boolean;
  hasActiveChild?: boolean;
  children: React.ReactNode;
}

export const ThreeDMenu: React.FC<ThreeDMenuGroupProps> = ({
  title,
  collapsed,
  defaultOpen = true,
  hasActiveChild = false,
  children,
}) => {
  const [open, setOpen] = useState(defaultOpen || hasActiveChild);
  const prefersReduced = useReducedMotion();

  if (collapsed) {
    return <div className="space-y-1 py-1 border-t border-white/8 first:border-t-0">{children}</div>;
  }

  const isExpanded = open || hasActiveChild;

  return (
    <div className="space-y-1">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={isExpanded}
        className="w-full flex items-center justify-between px-3 py-1.5 text-[10px] font-semibold tracking-wider text-[#D4AF75]/80 hover:text-[#F0D9AA] transition-colors"
      >
        <span className="truncate">{title}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 ${
            isExpanded ? 'rotate-0' : '-rotate-90'
          }`}
        />
      </button>

      <AnimatePresence initial={false}>
        {isExpanded && (
          <motion.div
            initial={prefersReduced ? false : { opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={prefersReduced ? undefined : { opacity: 0, height: 0 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="overflow-hidden space-y-0.5"
          >
            {children}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
