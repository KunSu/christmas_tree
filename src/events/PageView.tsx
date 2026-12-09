'use client';

import { useEffect, useRef } from 'react';
import { recordEvent } from './client';

export type PageName = 'landing' | 'demo' | 'tree' | 'start' | 'owner' | 'trees' | 'not_found' | 'deleted';

/**
 * Records one `page_view` when the page is shown; renders nothing. For server
 * pages, which cannot record themselves: `<PageView page="landing" signedIn={signedIn} />`.
 */
export default function PageView({ page, signedIn, from }: { page: PageName; signedIn: boolean; from?: 'landing' }) {
  // Once per mount, also under Strict Mode's double effect in development.
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    recordEvent('page_view', { page, signed_in: signedIn, ...(from ? { from } : {}) });
  }, [page, signedIn, from]);
  return null;
}
