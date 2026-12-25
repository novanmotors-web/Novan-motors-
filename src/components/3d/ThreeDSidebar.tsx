import React from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';

interface ThreeDSidebarProps {
  collapsed: boolean;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  children: React.ReactNode;
}

export const ThreeDSidebar: React.FC<ThreeDSidebarProps> = ({
  collapsed,
  mobileOpen,
  onCloseMobile,
  children,
}) => {
  const prefersReduced = useReducedMotion();

  return (
    <>
      <aside
        className={`hidden lg:block shrink-0 transition-all duration-200 no-print ${
          collapsed ? 'w-[74px]' : 'w-[264px]'
        }`}
      >
        <div className="sticky top-0 h-screen novan-sidebar-3d flex flex-col">
          {children}
        </div>
      </aside>

      <AnimatePresence>
        {mobileOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex no-print">
            <motion.div
              initial={prefersReduced ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="fixed inset-0 bg-[#1B030A]/70 backdrop-blur-[2px]"
              onClick={onCloseMobile}
              aria-hidden="true"
            />
            <motion.aside
              initial={prefersReduced ? false : { x: -280, rotateY: -12 }}
              animate={{ x: 0, rotateY: 0 }}
              exit={prefersReduced ? undefined : { x: -280 }}
              transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
              style={{ transformOrigin: 'left center' }}
              className="relative w-[272px] max-w-[86vw] h-full z-10 novan-sidebar-3d flex flex-col"
            >
              {children}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
    </>
  );
};
