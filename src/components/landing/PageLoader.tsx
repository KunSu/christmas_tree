'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import LoadingScreen from '../LoadingScreen';

/** The longest the screen stays up. A failed or stuck request must never keep the page hidden. */
export const PAGE_LOAD_TIMEOUT_MS = 15_000;

const PageLoadContext = createContext<{ treeReady: () => void } | null>(null);

/**
 * Present when a full-screen loader covers the page. A tree inside it tells the
 * loader it is ready (or will never be) and leaves its own loading screen out.
 */
export const usePageLoad = () => useContext(PageLoadContext);

/**
 * A full-screen loading screen over the whole page, drawn by the server so it
 * is there from the first paint. It goes (fading out, like the tree page's)
 * once the page's resources have loaded (images, styles, fonts: the window's
 * load event and document.fonts) and the tree inside, if any, has loaded its
 * scene. After PAGE_LOAD_TIMEOUT_MS it goes anyway, and the tree shows what it
 * has.
 */
export default function PageLoader({ hasTree, children }: { hasTree: boolean; children: React.ReactNode }) {
  const [resources, setResources] = useState(false);
  const [tree, setTree] = useState(!hasTree);
  const [timedOut, setTimedOut] = useState(false);
  const treeReady = useCallback(() => setTree(true), []);
  const context = useMemo(() => ({ treeReady }), [treeReady]);

  useEffect(() => {
    let cancelled = false;
    const loaded = () => document.fonts.ready.then(() => !cancelled && setResources(true), () => !cancelled && setResources(true));
    if (document.readyState === 'complete') void loaded();
    else window.addEventListener('load', loaded, { once: true });
    const timer = window.setTimeout(() => setTimedOut(true), PAGE_LOAD_TIMEOUT_MS);
    return () => {
      cancelled = true;
      window.removeEventListener('load', loaded);
      window.clearTimeout(timer);
    };
  }, []);

  const done = timedOut || (resources && tree);

  // The page behind does not scroll while it is covered.
  useEffect(() => {
    if (done) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [done]);

  return (
    <PageLoadContext.Provider value={context}>
      <LoadingScreen started={done} />
      {children}
    </PageLoadContext.Provider>
  );
}
