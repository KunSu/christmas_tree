'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { recordEvent } from './client';

/**
 * Wraps the landing page's "Open the demo tree" link (a server page cannot
 * record a click itself). Fires `click_open_demo` with whether the visitor
 * was signed in, then lets the Link navigate as normal.
 */
export default function OpenDemoLink({
  href,
  signedIn,
  className,
  children,
}: {
  href: string;
  signedIn: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Link href={href} className={className} onClick={() => recordEvent('click_open_demo', { signed_in: signedIn })}>
      {children}
    </Link>
  );
}
