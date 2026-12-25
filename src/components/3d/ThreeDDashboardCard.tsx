import React, { useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';

interface ThreeDDashboardCardProps {
  children: React.ReactNode;
  className?: string;
  onClick?: () => void;
  tone?: 'light' | 'maroon' | 'gold';
  tiltEnabled?: boolean;
  delay?: number;
}

export const ThreeDDashboardCard: React.FC<ThreeDDashboardCardProps> = ({
  children,
  className = '',
  onClick,
  tone = 'light',
  tiltEnabled = true,
  delay = 0,
}) => {
  const cardRef = useRef<HTMLDivElement>(null);
  const prefersReduced = useReducedMotion();
  const [transform, setTransform] = useState('rotateX(0deg) rotateY(0deg) translateZ(0px)');
  const [glare, setGlare] = useState({ x: 50, y: 50, opacity: 0 });

  const canTilt =
    tiltEnabled &&
    !prefersReduced &&
    typeof window !== 'undefined' &&
    window.matchMedia?.('(pointer: fine)').matches;

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!canTilt || !cardRef.current) return;
    const rect = cardRef.current.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    const rotateY = (px - 0.5) * 9;
    const rotateX = (0.5 - py) * 9;
    setTransform(`rotateX(${rotateX.toFixed(2)}deg) rotateY(${rotateY.toFixed(2)}deg) translateZ(10px)`);
    setGlare({ x: px * 100, y: py * 100, opacity: 1 });
  };

  const handleMouseLeave = () => {
    setTransform('rotateX(0deg) rotateY(0deg) translateZ(0px)');
    setGlare((g) => ({ ...g, opacity: 0 }));
  };

  const toneClass =
    tone === 'maroon'
      ? 'bg-gradient-to-br from-[#5B1026] via-[#4B0C1E] to-[#2C0612] text-white border-[#D4AF75]/35 shadow-[0_18px_38px_-16px_rgba(32,4,13,0.6),inset_0_1px_0_rgba(234,210,162,0.28)]'
      : tone === 'gold'
        ? 'bg-gradient-to-br from-[#FAF3E3] via-[#F4E6C6] to-[#EAD2A2] text-[#2D0813] border-[#D4AF75]/60 shadow-[0_16px_34px_-18px_rgba(166,126,62,0.55),inset_0_1px_0_rgba(255,255,255,0.85)]'
        : 'bg-gradient-to-b from-white to-[#FBF9FA] text-[#1F1217] border-[#E6DCE0] shadow-[0_14px_30px_-18px_rgba(59,8,24,0.22),0_2px_6px_-2px_rgba(59,8,24,0.06),inset_0_1px_0_rgba(255,255,255,0.95)]';

  const glareColor =
    tone === 'maroon' ? 'rgba(212, 175, 117, 0.24)' : 'rgba(212, 175, 117, 0.18)';

  const content = (
    <div
      ref={cardRef}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      style={{
        transform,
        transformStyle: 'preserve-3d',
        transition: 'transform 220ms cubic-bezier(0.16, 1, 0.3, 1)',
      }}
      className={`relative overflow-hidden rounded-2xl border p-5 will-change-transform ${toneClass} ${
        onClick ? 'cursor-pointer hover:border-[#D4AF75]/80' : ''
      } ${className}`}
    >
      {canTilt && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 transition-opacity duration-200 no-print"
          style={{
            opacity: glare.opacity,
            background: `radial-gradient(circle 220px at ${glare.x}% ${glare.y}%, ${glareColor}, transparent 70%)`,
          }}
        />
      )}
      <div className="relative z-10">{children}</div>
    </div>
  );

  return (
    <motion.div
      initial={prefersReduced ? false : { opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.34, delay, ease: [0.16, 1, 0.3, 1] }}
      style={{ perspective: 1000 }}
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
      className={onClick ? 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF75] rounded-2xl' : undefined}
    >
      {content}
    </motion.div>
  );
};
