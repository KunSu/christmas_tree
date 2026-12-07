import type { BrowserContext } from '@playwright/test';

/**
 * Plays every media element muted. The tree page starts its music 3 s after
 * the first tap; in the iPhone's WebKit an audible play() freezes the whole
 * page for 15 s (measured: a 100 ms timer in the page stopped for 15.2 s, and
 * a screenshot or evaluate waiting on the page stalled with it), which timed
 * out waitForZoomedFrame in the rose/classic iPhone tests. Muted, nothing
 * freezes. Tests still see the element play, pause and report `paused`.
 */
export async function muteMedia(context: BrowserContext) {
  await context.addInitScript(() => {
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
      this.muted = true;
      return play.call(this);
    };
  });
}
