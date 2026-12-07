'use client';

import React, { createContext, useContext } from 'react';
import type { Tree } from './types';
import { PRESET_STYLES, type PresetStyle } from './presets';

const TreeContext = createContext<Tree | null>(null);

/**
 * Injects one tree's data into the scene. React Three Fiber bridges context
 * into <Canvas>, so 3D components read it with useTree() instead of props.
 */
export function TreeProvider({ tree, children }: { tree: Tree; children: React.ReactNode }) {
  return <TreeContext.Provider value={tree}>{children}</TreeContext.Provider>;
}

export function useTree(): Tree {
  const tree = useContext(TreeContext);
  if (!tree) throw new Error('useTree() must be used inside <TreeProvider>');
  return tree;
}

export function usePresetStyle(): PresetStyle {
  return PRESET_STYLES[useTree().preset];
}
