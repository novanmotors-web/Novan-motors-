import React from 'react';
import { Loader2 } from 'lucide-react';

export type ThreeDButtonVariant = 'gold' | 'primary' | 'secondary' | 'outline' | 'danger' | 'ghost';

export interface ThreeDButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ThreeDButtonVariant;
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  icon?: React.ReactNode;
}

export const ThreeDButton: React.FC<ThreeDButtonProps> = ({
  variant = 'primary',
  size = 'md',
  loading = false,
  icon,
  children,
  className = '',
  disabled,
  type = 'button',
  ...rest
}) => {
  const sizeClass =
    size === 'sm'
      ? 'px-3 py-1.5 text-xs rounded-lg gap-1.5'
      : size === 'lg'
        ? 'px-5 py-3 text-sm rounded-xl gap-2'
        : 'px-4 py-2 text-xs rounded-lg gap-1.5';

  const variantClass: Record<ThreeDButtonVariant, string> = {
    gold: 'novan-btn-gold font-bold',
    primary: 'novan-btn-maroon font-semibold',
    secondary:
      'bg-[#801C3A] text-white border border-[#D4AF75]/30 shadow-[0_6px_16px_-6px_rgba(128,28,58,0.5),0_2px_0_#4E0E22] hover:brightness-105 hover:-translate-y-0.5 active:translate-y-0.5 font-semibold',
    outline:
      'bg-white text-[#5B1026] border border-[#D9CDD1] shadow-[0_2px_6px_-2px_rgba(59,8,24,0.1),0_2px_0_rgba(91,16,38,0.08)] hover:bg-[#F7F5F6] hover:border-[#D4AF75] hover:-translate-y-0.5 active:translate-y-0.5 font-medium',
    danger:
      'bg-gradient-to-b from-red-600 to-red-700 text-white border border-red-400/40 shadow-[0_6px_16px_-6px_rgba(185,28,28,0.45),0_2px_0_#7F1D1D] hover:brightness-105 active:translate-y-0.5 font-semibold',
    ghost:
      'text-[#5B1026] hover:bg-[#5B1026]/8 font-medium',
  };

  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center whitespace-nowrap shrink-0 transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF75] disabled:opacity-60 disabled:cursor-not-allowed disabled:transform-none ${sizeClass} ${variantClass[variant]} ${className}`}
      {...rest}
    >
      {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" /> : icon}
      {children}
    </button>
  );
};
