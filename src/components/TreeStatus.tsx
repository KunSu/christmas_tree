import type { ReactNode } from 'react';
import { currentTheme } from '../config/theme';
import type { MakeYourOwnPage } from '../events/MakeYourOwnClickLink';
import MakeYourOwnTreeLink from './MakeYourOwnTreeLink';

/**
 * Full-screen message in place of a tree (not found, collapsed). Looks like
 * the loading screen: theme background, the star, a soft glow. Visitors get
 * the way to a tree of their own; `actions` replaces that for someone who has
 * something to do here (an owner restoring their tree). `page` is the page
 * the default link's `click_make_own` reports (unused when `actions` replaces it).
 */
export default function TreeStatus({
  title,
  detail,
  page,
  actions,
}: {
  title: string;
  detail: string;
  page: MakeYourOwnPage;
  actions?: ReactNode;
}) {
  return (
    <main
      className="fixed inset-0 flex flex-col items-center justify-center px-6 text-center"
      style={{ background: currentTheme.background }}
    >
      <div className="absolute inset-0 pointer-events-none overflow-hidden">
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[500px] h-[500px] bg-white/5 blur-[120px] rounded-full" />
      </div>
      <div className="relative flex flex-col items-center gap-8">
        <svg viewBox="0 0 24 24" fill="none" aria-hidden className="w-16 h-16" style={{ color: currentTheme.tree.star.main }}>
          <path d="M12 2L15.09 8.26L22 9.27L17 14.14L18.18 21.02L12 17.77L5.82 21.02L7 14.14L2 9.27L8.91 8.26L12 2Z" fill="currentColor" />
        </svg>
        <div className="flex flex-col items-center gap-3">
          <h1 className="text-2xl md:text-3xl font-light tracking-widest text-white/90 italic">{title}</h1>
          <p className="max-w-md text-white/60 font-light leading-relaxed">{detail}</p>
        </div>
        {actions ?? <MakeYourOwnTreeLink page={page} />}
      </div>
    </main>
  );
}
