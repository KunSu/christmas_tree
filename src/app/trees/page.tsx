import type { Metadata } from 'next';
import OwnerPage from '../../components/owner/OwnerPage';
import TreeLedger from '../../components/owner/TreeLedger';
import PageView from '../../events/PageView';
import { currentOrigin, requireOwnerTrees } from '../../owner/load';

export const metadata: Metadata = { title: 'Your trees' };

/** Only reachable signed in (requireOwnerTrees redirects otherwise). */
export default async function TreesPage() {
  const trees = await requireOwnerTrees();
  return (
    <OwnerPage>
      <PageView page="trees" signedIn />
      <TreeLedger trees={trees} origin={await currentOrigin()} />
    </OwnerPage>
  );
}
