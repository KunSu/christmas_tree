import Link from 'next/link';
import { notFound } from 'next/navigation';
import MakeYourOwnTreeLink from '../../../components/MakeYourOwnTreeLink';
import { GLASS_PILL } from '../../../components/glass';
import RestoreButton from '../../../components/owner/RestoreButton';
import PhotoCredits from '../../../components/PhotoCredits';
import TreeStatus from '../../../components/TreeStatus';
import TreeView from '../../../components/TreeView';
import { ownTreeBySlug } from '../../../owner/load';
import { DEMO_PHOTO_CREDITS, DEMO_SLUG } from '../../../tree/demoCredits';
import { loadTree } from '../../../tree/loadTree';
import OwnerTreeView from '../../../components/owner/OwnerTreeView';
import { currentOrigin } from '../../../owner/load';
import { loadOwnedTree } from '../../../owner/loadOwnedTree';

export default async function TreePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  // The owner edits here (main domain only: the sign-in cookie lives there).
  // A collapsed tree is left to the collapsed page below.
  const owned = await loadOwnedTree(slug);
  if (owned && !owned.collapsed) {
    return (
      <main>
        <OwnerTreeView initial={owned} shareUrl={`${await currentOrigin()}/t/${owned.slug}`} />
      </main>
    );
  }
  const lookup = await loadTree(slug);
  if (lookup.status === 'not-found') notFound();
  if (lookup.status === 'collapsed') {
    // Only the owner gets anything to do here; everyone else sees the status alone.
    const own = await ownTreeBySlug(slug);
    if (own?.collapsed) {
      return (
        <TreeStatus
          title="This tree has been put away"
          detail={`You collapsed the tree for ${own.name}, so nobody can open its link. Its photos are safe, and it still counts toward your 3 trees.`}
          actions={
            <div className="flex flex-col items-center gap-3">
              <RestoreButton treeId={own.id} label={`Restore the tree for ${own.name}`} />
              <Link href="/trees" className={`${GLASS_PILL} px-6 py-2 text-sm`}>
                Your trees
              </Link>
            </div>
          }
        />
      );
    }
    return <TreeStatus title="This tree has been put away" detail="Its owner has packed it up for now. Check back later." />;
  }
  return (
    <main>
      <TreeView tree={lookup.tree}>
        {/* Bottom-left, across from the music button. */}
        <div className="fixed bottom-8 left-8 z-[110]">
          <MakeYourOwnTreeLink />
        </div>
        {slug === DEMO_SLUG && (
          // Bottom centre, between the two buttons, below everything else.
          <div className="fixed bottom-1 left-1/2 z-[110] -translate-x-1/2">
            <PhotoCredits credits={DEMO_PHOTO_CREDITS} />
          </div>
        )}
      </TreeView>
    </main>
  );
}
