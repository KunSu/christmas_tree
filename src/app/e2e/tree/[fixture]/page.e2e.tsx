// Test-only route. The `.e2e.tsx` extension is a page only when E2E_FIXTURES=1
// (see next.config.ts), so neither this page nor the fixtures reach production.
import { notFound } from 'next/navigation';
import TreeView from '../../../../components/TreeView';
import { treeFixtures } from '../../../../../e2e/fixtures';

export default async function FixtureTreePage({ params }: { params: Promise<{ fixture: string }> }) {
  const { fixture } = await params;
  const tree = treeFixtures[fixture];
  if (!tree) notFound();
  return (
    <main>
      <TreeView tree={tree} />
    </main>
  );
}
