'use client';

import React from 'react';
import Experience from './Experience';
import { TreeProvider } from '../tree/TreeContext';
import { PRESET_STYLES } from '../tree/presets';
import type { Tree } from '../tree/types';

/** A whole tree page: the 3D scene for the given tree, styled by its preset. */
export default function TreeView({ tree }: { tree: Tree }) {
  return (
    <TreeProvider tree={tree}>
      <div style={{ fontFamily: PRESET_STYLES[tree.preset].pageFontFamily }}>
        <Experience />
      </div>
    </TreeProvider>
  );
}
