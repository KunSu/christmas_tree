import 'server-only';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { createClient } from '../lib/supabase/server';
import { hostOf, treeHosts } from '../routing/hosts';
import { dashboardOwnerIds, mayOpenDashboard } from './access';
import { DASHBOARD_DEBUG_HEADER, DASHBOARD_OPEN_HEADER } from './route';

declare const verified: unique symbol;

/** Proof that this request passed the gate. Only `requireDashboardOwner` makes one. */
export interface DashboardOwner {
  readonly userId: string;
  /** The site owner's accounts: their data is internal and left out of the numbers. */
  readonly internalIds: readonly string[];
  readonly [verified]: true;
}

/**
 * The dashboard's second line. The proxy (src/proxy.ts) already answers
 * anyone not allowed with the site's ordinary 404; every layout and page of
 * the Dashboard still calls this before reading anything, and the data loaders
 * take its result as an argument, so nothing can be read without it. A refusal
 * here is `notFound()`. Cached per request.
 */
export const requireDashboardOwner = cache(async (): Promise<DashboardOwner> => {
  const requestHeaders = await headers();
  // Only the proxy's let-in reaches these pages (src/dashboard/route.ts);
  // their own address is never one.
  if (requestHeaders.get(DASHBOARD_OPEN_HEADER) !== '1') notFound();
  const host = hostOf(requestHeaders.get('host'));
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

/**
 * Whether this request is in Debug mode (`?debug=1`, passed on by the proxy).
 * Takes the gate's proof: Debug mode exists only after the gate has passed.
 */
export async function debugModeOn(owner: DashboardOwner): Promise<boolean> {
  void owner;
  return (await headers()).get(DASHBOARD_DEBUG_HEADER) === '1';
}
