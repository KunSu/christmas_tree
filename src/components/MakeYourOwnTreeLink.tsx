import Link from 'next/link';
import { headers } from 'next/headers';
import { hostOf, makeYourOwnTreeHref } from '../routing/hosts';

/**
 * Way back to the landing page for a visitor who wants a tree of their own.
 * Same frosted pill as the Memories and music buttons. On a tree's own domain
 * it leads to the main domain, where sign-in happens.
 */
export default async function MakeYourOwnTreeLink({ className = '' }: { className?: string }) {
  const href = makeYourOwnTreeHref(hostOf((await headers()).get('host')));
  return (
    <Link
      href={href}
      className={`inline-flex h-12 items-center px-6 bg-white/10 backdrop-blur-md border border-white/20 rounded-full text-white font-light hover:bg-white/20 transition-all active:scale-95 shadow-lg text-sm sm:text-base ${className}`}
    >
      Make your own tree
    </Link>
  );
}
