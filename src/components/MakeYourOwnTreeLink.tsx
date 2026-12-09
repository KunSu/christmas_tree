import { headers } from 'next/headers';
import MakeYourOwnClickLink, { type MakeYourOwnPage } from '../events/MakeYourOwnClickLink';
import { hostOf, makeYourOwnTreeHref } from '../routing/hosts';

/**
 * Way back to the landing page for a visitor who wants a tree of their own.
 * Same frosted pill as the Memories and music buttons. On a tree's own domain
 * it leads to the main domain, where sign-in happens. Stays a server
 * component (reads `headers()` for the href); the click itself is recorded
 * by a small client wrapper.
 */
export default async function MakeYourOwnTreeLink({ page, className = '' }: { page: MakeYourOwnPage; className?: string }) {
  const href = makeYourOwnTreeHref(hostOf((await headers()).get('host')));
  return (
    <MakeYourOwnClickLink
      href={href}
      page={page}
      className={`inline-flex h-12 items-center px-6 bg-white/10 backdrop-blur-md border border-white/20 rounded-full text-white font-light hover:bg-white/20 transition-all active:scale-95 shadow-lg text-sm sm:text-base ${className}`}
    >
      Make your own tree
    </MakeYourOwnClickLink>
  );
}
