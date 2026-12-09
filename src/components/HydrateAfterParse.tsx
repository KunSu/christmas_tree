'use client';

import { use } from 'react';

let parsed: Promise<void> | null = null;

/** Null on the server and once the page is parsed; until then, a promise that settles when it is. */
function documentParsed(): Promise<void> | null {
  if (parsed) return parsed;
  if (typeof document === 'undefined' || document.readyState !== 'loading') return null;
  parsed = new Promise((resolve) => document.addEventListener('DOMContentLoaded', () => resolve(), { once: true }));
  return parsed;
}

/**
 * Holds hydration of its children until the browser has parsed the whole page,
 * that is until every inline flight-data script after the HTML has run.
 *
 * Why: React Flight cuts a payload row after 3200 bytes and sends the rest of
 * the elements later, as lazy references. On a large page (the Wish list
 * table, the definitions) hydration can start while some of those scripts
 * have not arrived. React then suspends inside a host element such as
 * <tbody>, and when the data comes it replays that element without resetting
 * its hydration cursor (react-dom 19.3.0-canary-f93b9fd4, bundled with
 * Next 16.1.0): it compares <tbody> with the <tr> inside it and throws
 * error #418, discarding the server HTML. Suspending here, in a component
 * rather than in a host element, replays safely. Nothing changes after the
 * first load: the promise has settled and client navigations go straight
 * through. Remove it once the bundled React resets the cursor on replay.
 */
export default function HydrateAfterParse({ children }: { children: React.ReactNode }) {
  const waiting = documentParsed();
  if (waiting) use(waiting);
  return children;
}
