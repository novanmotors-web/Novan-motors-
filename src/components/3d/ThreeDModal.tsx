import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { X } from 'lucide-react';

export interface ThreeDModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidthClass?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  printable?: boolean;
  printClassName?: string;
}

export const ThreeDModal: React.FC<ThreeDModalProps> = ({
  open,
  onClose,
  title,
  subtitle,
  maxWidthClass = 'max-w-2xl',
  children,
  footer,
  printable = false,
  printClassName = '',
}) => {
  const prefersReduced = useReducedMotion();

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!open || !printable) return;
    document.body.classList.add('printing-modal');
    return () => {
      document.body.classList.remove('printing-modal');
    };
  }, [open, printable]);

  const modalNode = (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={prefersReduced ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className={`fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1B030A]/65 backdrop-blur-[3px] perspective-scene ${
            printable ? 'print-modal-root' : 'no-print'
          }`}
          role="dialog"
          aria-modal="true"
        >
          <motion.div
            initial={prefersReduced ? false : { opacity: 0, y: 18, scale: 0.97, rotateX: 4 }}
            animate={{ opacity: 1, y: 0, scale: 1, rotateX: 0 }}
            exit={prefersReduced ? undefined : { opacity: 0, y: 10, scale: 0.98 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className={`w-full ${maxWidthClass} bg-white border border-[#D4AF75]/35 rounded-2xl shadow-[0_32px_70px_-20px_rgba(32,4,13,0.55),inset_0_1px_0_rgba(255,255,255,0.95)] flex flex-col max-h-[90vh] overflow-hidden ${
              printable ? `print-modal-panel ${printClassName}` : ''
            }`}
          >
            <div
              className={`flex items-start justify-between gap-4 px-6 py-4 border-b border-[#E8DCE0] bg-gradient-to-r from-[#5B1026] to-[#801C3A] text-white ${
                printable ? 'no-print' : ''
              }`}
            >
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-white truncate">{title}</h3>
                {subtitle && (
                  <p className="text-xs text-[#EAD2A2]/90 mt-0.5">{subtitle}</p>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close modal"
                className="p-1.5 text-[#EAD2A2] hover:text-white hover:bg-white/12 rounded-lg transition-colors shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div
              className={`px-6 py-5 overflow-y-auto flex-1 bg-white ${
                printable ? 'print-modal-body' : ''
              }`}
            >
              {children}
            </div>

            {footer && (
              <div
                className={`px-6 py-3.5 border-t border-[#E8E0E3] bg-[#F7F5F6] rounded-b-2xl flex flex-wrap items-center justify-end gap-3 ${
                  printable ? 'no-print' : ''
                }`}
              >
                {footer}
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  if (printable && typeof document !== 'undefined') {
    return createPortal(modalNode, document.body);
  }

  return modalNode;
};
