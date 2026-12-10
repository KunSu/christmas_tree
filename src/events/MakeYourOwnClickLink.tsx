'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { recordEvent } from './client';

/** The page a "Make your own tree" link was shown on (only these count for `click_make_own`). */
export type MakeYourOwnPage = 'demo' | 'not_found' | 'deleted';

/**
 * Wraps `MakeYourOwnTreeLink`'s Link (that component reads `headers()`, so it
 * stays a server component). Fires `click_make_own` with the page it was
 * shown on, then lets the Link navigate as normal.
 */
export default function MakeYourOwnClickLink({
  href,
  page,
  className,
  children,
}: {
  href: string;
  page: MakeYourOwnPage;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Link href={href} className={className} onClick={() => recordEvent('click_make_own', { page })}>
      {children}
    </Link>
  );
}
