'use client';

import React, { useCallback, useRef } from 'react';
import Experience, { type ExperienceLayout } from './Experience';
import { recordEvent } from '../events/client';
import type { ScenePage } from '../events/sceneLoad';
import { TreeProvider } from '../tree/TreeContext';
import { PRESET_STYLES } from '../tree/presets';
import type { Tree } from '../tree/types';

/**
 * A whole tree page: the 3D scene for the given tree, styled by its preset.
 * `children` are page-level overlays (e.g. the visitor's way back to the
 * landing page) and get the preset's font too.
 *
 * `visitorSlug` only on a Visitor's Tree page (never the Owner's page or the
 * landing tree): its scene having started records one `tree_view`, with the
 * slug for the database to resolve and drop.
 */
export default function TreeView({
  tree,
  page,
  layout = 'page',
  fill = false,
  visitorSlug,
  children,
}: {
  tree: Tree;
  /** Which page shows the scene (its scene Events say so). */
  page: ScenePage;
  /** `hero` fits the scene into its parent box (see Experience). */
  layout?: ExperienceLayout;
  /** Size the scene by the parent box, not the screen (see Experience). */
  fill?: boolean;
  /** A Visitor's Tree page: record its view once the scene has started. */
  visitorSlug?: string;
  children?: React.ReactNode;
}) {
  // Once per mount, also under Strict Mode's double effect in development.
  const viewed = useRef(false);
  const onStarted = useCallback(() => {
    if (visitorSlug === undefined || viewed.current) return;
    viewed.current = true;
    recordEvent('tree_view', undefined, { slug: visitorSlug });
  }, [visitorSlug]);
  return (
    <TreeProvider tree={tree}>
      <div
        className={layout === 'hero' ? 'relative h-full' : fill ? 'h-full' : undefined}
        style={{ fontFamily: PRESET_STYLES[tree.preset].pageFontFamily }}
      >
        <Experience page={page} layout={layout} fill={fill} onStarted={visitorSlug === undefined ? undefined : onStarted} />
        {children}
      </div>
    </TreeProvider>
  );
}
