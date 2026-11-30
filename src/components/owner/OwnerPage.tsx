import React from 'react';
import { PRESET_STYLES } from '../../tree/presets';

/**
 * Frame for the owner's and other plain pages: theme background with the
 * same soft glow as the loading screen, the tree's font, normal page scroll.
 */
export default function OwnerPage({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return (
    <div data-scroll-page className="relative min-h-[100svh]" style={{ fontFamily: PRESET_STYLES.classic.pageFontFamily }}>
      <div aria-hidden className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute left-1/2 top-[45%] h-[700px] w-[700px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/5 blur-[120px]" />
      </div>
      <div className={`relative ${className}`}>{children}</div>
    </div>
  );
}
