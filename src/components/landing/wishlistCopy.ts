/** Not in WishlistForm.tsx: the landing page (a Server Component) reads `notice` too, and a "use client" file's exports are not values on the server. */
export const WISHLIST_COPY = {
  notice: "This experience is only available in the US for now. If you'd like to try it outside of the US, join the wish list.",
  /** The button under the notice, which opens the form. */
  open: 'Join the wish list',
  thanks: "Thanks, you're on the list. We'll email you once it is available where you live.",
  failed: 'That didn’t go through. Please try again.',
  /** join_wishlist's throttle (wishlist_busy, wishlist_full): one answer for both. */
  busy: 'That didn’t go through. Please try again in a minute.',
};
