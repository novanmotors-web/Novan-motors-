import React, { useState } from 'react';
import { Loader2, Printer } from 'lucide-react';
import {
  printDocument,
  type PrintOrientation,
  type PrintPaperSize,
} from '../../utils/printService.ts';

interface PrintButtonProps {
  targetId: string;
  documentTitle: string;
  label?: string;
  orientation?: PrintOrientation;
  paperSize?: PrintPaperSize;
  margin?: string;
  variant?: 'primary' | 'secondary' | 'ghost';
  size?: 'sm' | 'md';
  disabled?: boolean;
  className?: string;
  onNotify?: (type: 'success' | 'error', text: string) => void;
  onAfterPrint?: () => void;
  onBeforePrint?: () => void;
  title?: string;
}

export const PrintButton: React.FC<PrintButtonProps> = ({
  targetId,
  documentTitle,
  label = 'Print',
  orientation = 'portrait',
  paperSize = 'A4',
  margin,
  variant = 'secondary',
  size = 'md',
  disabled = false,
  className = '',
  onNotify,
  onAfterPrint,
  onBeforePrint,
  title,
}) => {
  const [printing, setPrinting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const handleClick = async () => {
    if (printing || disabled) return;
    setLocalError(null);
    onBeforePrint?.();
    const res = await printDocument(targetId, documentTitle, {
      orientation,
      paperSize,
      margin,
      onNotify: (type, text) => {
        if (type === 'error' && !onNotify) {
          setLocalError(text);
        }
        onNotify?.(type, text);
      },
      onStateChange: setPrinting,
      afterPrint: onAfterPrint,
    });
    if (!res.ok && res.error && !onNotify) {
      setLocalError(res.error);
    }
  };

  const baseClasses =
    'inline-flex items-center justify-center gap-1.5 font-medium rounded-lg transition-colors whitespace-nowrap disabled:opacity-60 disabled:cursor-not-allowed no-print';

  const variantClasses =
    variant === 'primary'
      ? 'novan-btn-maroon text-white font-semibold'
      : variant === 'ghost'
        ? 'text-[#5B1026] hover:text-[#801C3A] hover:bg-[#5B1026]/8 border border-transparent'
        : 'bg-white hover:bg-[#FAF5F0] text-[#5B1026] border border-[#D8CCD0] hover:border-[#D4AF75] shadow-[0_2px_6px_-2px_rgba(59,8,24,0.08)]';

  const sizeClasses = size === 'sm' ? 'px-2.5 py-1 text-xs' : 'px-3.5 py-2 text-xs';

  return (
    <span className="inline-flex flex-col items-end gap-1 no-print">
      <button
        type="button"
        onClick={() => void handleClick()}
        disabled={disabled || printing}
        title={title ?? label}
        aria-busy={printing}
        className={`${baseClasses} ${variantClasses} ${sizeClasses} ${className}`}
      >
        {printing ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
        ) : (
          <Printer className="w-3.5 h-3.5 shrink-0" />
        )}
        <span>{printing ? 'Preparing...' : label}</span>
      </button>
      {localError && (
        <span
          role="alert"
          className="text-[11px] text-red-700 bg-red-50 border border-red-200 rounded px-2 py-1 max-w-xs text-left"
        >
          {localError}
        </span>
      )}
    </span>
  );
};
