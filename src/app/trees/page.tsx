import type { Metadata } from 'next';
import OwnerPage from '../../components/owner/OwnerPage';
import TreeLedger from '../../components/owner/TreeLedger';
import { currentOrigin, requireOwnerTrees } from '../../owner/load';

export const metadata: Metadata = { title: 'Your trees · MinionAI Christmas Tree' };

export default async function TreesPage() {
  const trees = await requireOwnerTrees();
  return (
    <OwnerPage>
      <TreeLedger trees={trees} origin={await currentOrigin()} />
    </OwnerPage>
  );
}
