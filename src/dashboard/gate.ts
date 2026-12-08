import 'server-only';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { createClient } from '../lib/supabase/server';
import { hostOf, treeHosts } from '../routing/hosts';
import { dashboardOwnerIds, mayOpenDashboard } from './access';

declare const verified: unique symbol;

/** Proof that this request passed the gate. Only `requireDashboardOwner` makes one. */
export interface DashboardOwner {
  readonly userId: string;
  /** The site owner's accounts: their data is internal and left out of the numbers. */
  readonly internalIds: readonly string[];
  readonly [verified]: true;
}

/**
 * The dashboard's gate. Every layout and page under /dashboard calls it before
 * reading anything; the data loaders take its result as an argument, so nothing
 * can be read without it. Anyone not allowed gets `notFound()`: the same 404 as
 * an address that does not exist. Cached per request.
 */
export const requireDashboardOwner = cache(async (): Promise<DashboardOwner> => {
  const host = hostOf((await headers()).get('host'));
  const ownerIds = dashboardOwnerIds();
  const onTreeHost = Boolean(treeHosts()[host]);
  if (onTreeHost || ownerIds.length === 0) notFound();

  // getClaims verifies the access token's signature (or asks Supabase Auth),
  // so `sub` is who the session really belongs to.
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims.sub;
  if (!mayOpenDashboard({ userId, ownerIds, onTreeHost })) notFound();

  return { userId: userId!, internalIds: ownerIds } as unknown as DashboardOwner;
});
