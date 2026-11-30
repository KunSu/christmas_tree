'use client';

import React from 'react';
import Experience from './Experience';
import { TreeProvider } from '../tree/TreeContext';
import { PRESET_STYLES } from '../tree/presets';
import type { Tree } from '../tree/types';

/**
 * A whole tree page: the 3D scene for the given tree, styled by its preset.
 * `children` are page-level overlays (e.g. the visitor's way back to the
 * landing page) and get the preset's font too.
 */
export default function TreeView({ tree, children }: { tree: Tree; children?: React.ReactNode }) {
  return (
    <TreeProvider tree={tree}>
      <div style={{ fontFamily: PRESET_STYLES[tree.preset].pageFontFamily }}>
        <Experience />
        {children}
      </div>
    </TreeProvider>
  );
}
