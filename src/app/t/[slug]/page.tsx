import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import MakeYourOwnTreeLink from '../../../components/MakeYourOwnTreeLink';
import { GLASS_PILL } from '../../../components/glass';
import OwnerTreeView from '../../../components/owner/OwnerTreeView';
import RestoreButton from '../../../components/owner/RestoreButton';
import PinGate from '../../../components/PinGate';
import TreeStatus from '../../../components/TreeStatus';
import TreeView from '../../../components/TreeView';
import PageView from '../../../events/PageView';
import { createClient } from '../../../lib/supabase/server';
import { currentOrigin } from '../../../owner/load';
import { loadOwnedTree } from '../../../owner/loadOwnedTree';
import { KEEP_DELETED_DAYS, restoreState } from '../../../owner/trees';
import { DEMO_SLUG } from '../../../tree/demo';
import { loadTree } from '../../../tree/loadTree';
import { isPin, pinCookieName } from '../../../tree/pin';

// One read each per request, shared by the title and the page.
const ownedTree = cache(loadOwnedTree);
const visitorTree = cache(loadTree);

/** Whether the current browser (not necessarily this tree's owner) is signed in, for `page_view`. */
async function isSignedIn(): Promise<boolean> {
  const { data } = await (await createClient()).auth.getClaims();
  return Boolean(data?.claims.sub);
}

/**
 * The PIN this browser saved for the tree (set by the PIN page's action), if
 * any. On a tree's own domain the cookie is that host's, which is the host the
 * rewritten /t/<slug> request carries.
 */
async function savedPin(slug: string): Promise<string | undefined> {
  const value = (await cookies()).get(pinCookieName(slug))?.value;
  return value && isPin(value) ? value : undefined;
}

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ from?: string }> };

/** The owner sees who the tree is for; visitors never learn the name, so they get the heading. */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const owned = await ownedTree(slug);
  if (owned) return { title: { absolute: `For ${owned.name}` } };
  const lookup = await visitorTree(slug, await savedPin(slug));
  if (lookup.status === 'found' || lookup.status === 'pin-required') return { title: { absolute: 'Merry Christmas' } };
  return { title: lookup.status === 'deleted' ? 'No longer here' : 'Tree not found' };
}

export default async function TreePage({ params, searchParams }: Props) {
  const { slug } = await params;
  const isDemo = slug === DEMO_SLUG;
  // The owner edits here (main domain only: the sign-in cookie lives there).
  const owned = await ownedTree(slug);
  if (owned && !owned.deletedAt) {
    return (
      <main>
        <PageView page="owner" signedIn />
        <OwnerTreeView initial={owned} shareUrl={`${await currentOrigin()}/t/${owned.slug}`} />
      </main>
    );
  }
  if (owned?.deletedAt) {
    // Only the owner gets anything to do here; everyone else sees the status alone.
    const { restorable, until } = restoreState(owned.deletedAt, new Date());
    return (
      <>
        <PageView page="deleted" signedIn />
        <TreeStatus
          title="You deleted this tree"
          detail={
            restorable
              ? `Nobody can open the tree for ${owned.name} now. You can restore it until ${until}; after that it’s deleted for good, photos and all.`
              : `The tree for ${owned.name} was deleted more than ${KEEP_DELETED_DAYS} days ago and is being removed for good.`
          }
          page="deleted"
          actions={
            <div className="flex flex-col items-center gap-3">
              {restorable && <RestoreButton treeId={owned.id} label={`Restore the tree for ${owned.name}`} className="items-center" />}
              <Link href="/trees" className={`${GLASS_PILL} px-6 py-2 text-sm`}>
                Your trees
              </Link>
            </div>
          }
        />
      </>
    );
  }
  const [pin, signedIn, { from }] = await Promise.all([savedPin(slug), isSignedIn(), searchParams]);
  const lookup = await visitorTree(slug, pin);
  if (lookup.status === 'not-found') notFound();
  if (lookup.status === 'deleted') {
    return (
      <>
        <PageView page="deleted" signedIn={signedIn} />
        <TreeStatus title="This tree is no longer here" detail="Its owner has taken it down." page="deleted" />
      </>
    );
  }
  const treeFrom = isDemo && from === 'landing' ? 'landing' : undefined;
  if (lookup.status === 'pin-required') {
    // Only the PIN boxes: no scene, photos or 3D assets until the PIN is right.
    return (
      <>
        <PageView page={isDemo ? 'demo' : 'tree'} signedIn={signedIn} from={treeFrom} />
        <PinGate slug={slug} lockedUntil={lookup.lockedUntil} staleCookie={pin !== undefined && lookup.wrong} />
      </>
    );
  }
  return (
    <main>
      <PageView page={isDemo ? 'demo' : 'tree'} signedIn={signedIn} from={treeFrom} />
      {/* A Visitor's view (the Demo tree's too: the Dashboard leaves it out by its id). */}
      <TreeView tree={lookup.tree} page={isDemo ? 'demo' : 'tree'} visitorSlug={slug}>
        {isDemo && (
          // Only the demo invites a tree of your own; on someone's tree it would intrude. Bottom-left,
          // below the foot of the tree and level with the music button.
          <div className="fixed bottom-2 left-4 z-[110] sm:bottom-4 sm:left-8">
            <MakeYourOwnTreeLink page="demo" />
          </div>
        )}
      </TreeView>
    </main>
  );
}
