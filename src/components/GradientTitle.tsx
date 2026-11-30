'use client';

import React from 'react';
import { currentTheme } from '../config/theme';

/**
 * The glowing gold-to-red heading of the tree page ("Merry Christmas"), for
 * any page that wants the same look.
 */
export default function GradientTitle({
  as: Tag = 'h1',
  className = '',
  children,
}: {
  as?: 'h1' | 'h2' | 'p';
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <>
      <Tag
        className={`font-bold ${className}`}
        style={{
          background: `linear-gradient(135deg, ${currentTheme.heading.gradient.join(', ')})`,
          WebkitBackgroundClip: 'text',
          WebkitTextFillColor: 'transparent',
          backgroundClip: 'text',
          textShadow: `0 0 20px ${currentTheme.heading.shadow}`,
          filter: `drop-shadow(0 2px 10px ${currentTheme.heading.glow})`,
          animation: 'gradient-title-glow 2s ease-in-out infinite alternate',
        }}
      >
        {children}
      </Tag>
      <style jsx global>{`
        @keyframes gradient-title-glow {
          from {
            filter: drop-shadow(0 2px 10px ${currentTheme.heading.glow});
          }
          to {
            filter: drop-shadow(0 2px 20px ${currentTheme.heading.shadow});
          }
        }
      `}</style>
    </>
  );
}
