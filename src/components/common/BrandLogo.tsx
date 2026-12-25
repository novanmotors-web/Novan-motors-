import React, { useState, useEffect } from 'react';
import { OFFICIAL_LOGO_PATH } from '../../types/erp.ts';

interface BrandLogoProps {
  src?: string;
  width?: number;
  height?: number;
  className?: string;
  alt?: string;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  src,
  width = 48,
  height = 48,
  className = '',
  alt = 'NOVAN MOTORS Official Emblem',
}) => {
  const preferred = src?.trim() || OFFICIAL_LOGO_PATH;
  const [activeSrc, setActiveSrc] = useState<string>(preferred);
  const [failedAll, setFailedAll] = useState(false);

  useEffect(() => {
    setActiveSrc(preferred);
    setFailedAll(false);
  }, [preferred]);

  if (failedAll) {
    return (
      <div
        role="img"
        aria-label={alt}
        style={{ width: `${width}px`, height: `${height}px`, fontSize: Math.max(11, Math.round(width * 0.34)) }}
        className={`inline-flex items-center justify-center rounded-xl bg-[#5B1026] text-[#D4AF75] border border-[#D4AF75]/70 font-bold tracking-tight shrink-0 select-none ${className}`}
      >
        NM
      </div>
    );
  }

  return (
    <img
      src={activeSrc}
      alt={alt}
      loading="eager"
      decoding="sync"
      referrerPolicy="no-referrer"
      onError={() => {
        if (activeSrc !== OFFICIAL_LOGO_PATH) {
          setActiveSrc(OFFICIAL_LOGO_PATH);
        } else {
          setFailedAll(true);
        }
      }}
      style={{ width: `${width}px`, height: `${height}px` }}
      className={`object-contain shrink-0 select-none ${className}`}
    />
  );
};
