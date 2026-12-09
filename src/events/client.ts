import { createSender, resultOf, type OutgoingEvent, type Sender } from './sender';

/**
 * The one API pages and components use to record an Event (browser only).
 * Fire and forget: it never throws, never awaits, never shows anything;
 * the sender (src/events/sender.ts) batches and sends to `POST /api/sync`.
 * Server code never calls this (it does nothing there).
 */

/** The Event names a browser may send (the database keeps only these, and only their known properties). */
export type BrowserEventName =
  | 'page_view'
  | 'click_sign_in'
  | 'click_open_demo'
  | 'click_make_own'
  | 'wishlist_open'
  | 'wishlist_result'
  | 'photo_upload'
  | 'copy_link'
  | 'scene_start'
  | 'scene_load'
  | 'tree_view'
  | 'pin_result';

export type EventProps = Record<string, string | number | boolean>;

export const SYNC_ENDPOINT = '/api/sync';

let sender: Sender | null = null;

function browserSender(): Sender | null {
  if (typeof window === 'undefined') return null;
  if (sender) return sender;
  sender = createSender({
    transport: async (events, { keepalive }) =>
      resultOf(
        await fetch(SYNC_ENDPOINT, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ events }),
          keepalive,
          credentials: 'same-origin',
        }),
      ),
    clock: {
      now: () => Date.now(),
      setTimeout: (fn, ms) => window.setTimeout(fn, ms),
      clearTimeout: (handle) => window.clearTimeout(handle as number),
    },
  });
  // Once per page load: whatever is queued goes when the page is hidden or left.
  const s = sender;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') s.flushOnHide();
  });
  window.addEventListener('pagehide', () => s.flushOnHide());
  return sender;
}

/**
 * Records one Event. `slug` (a Tree's, for tree_view and pin_result) is
 * resolved and dropped in the database; `treeId` is a Tree's uuid.
 */
export function recordEvent(name: BrowserEventName, props?: EventProps, extra?: { slug?: string; treeId?: string }): void {
  try {
    const event: OutgoingEvent = { name };
    if (props) event.props = props;
    if (extra?.slug !== undefined) event.slug = extra.slug;
    if (extra?.treeId !== undefined) event.tree_id = extra.treeId;
    browserSender()?.record(event);
  } catch {
    // Recording never breaks the page.
  }
}
