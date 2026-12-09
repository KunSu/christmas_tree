'use client';

import React from 'react';
import Experience, { type ExperienceLayout } from './Experience';
import type { ScenePage } from '../events/sceneLoad';
import { TreeProvider } from '../tree/TreeContext';
import { PRESET_STYLES } from '../tree/presets';
import type { Tree } from '../tree/types';

/**
 * A whole tree page: the 3D scene for the given tree, styled by its preset.
 * `children` are page-level overlays (e.g. the visitor's way back to the
 * landing page) and get the preset's font too.
 */
export default function TreeView({
  tree,
  page,
  layout = 'page',
  fill = false,
  children,
}: {
  tree: Tree;
  /** Which page shows the scene (its scene Events say so). */
  page: ScenePage;
  /** `hero` fits the scene into its parent box (see Experience). */
  layout?: ExperienceLayout;
  /** Size the scene by the parent box, not the screen (see Experience). */
  fill?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <TreeProvider tree={tree}>
      <div
        className={layout === 'hero' ? 'relative h-full' : fill ? 'h-full' : undefined}
        style={{ fontFamily: PRESET_STYLES[tree.preset].pageFontFamily }}
      >
        <Experience page={page} layout={layout} fill={fill} />
        {children}
      </div>
    </TreeProvider>
  );
}
