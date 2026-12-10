import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import FirstTree from '../../components/owner/FirstTree';
import OwnerPage from '../../components/owner/OwnerPage';
import PageView from '../../events/PageView';
import { requireOwnerTrees } from '../../owner/load';
import { destinationAfterSignIn } from '../../owner/trees';

export const metadata: Metadata = { title: 'Who is it for?' };

/** Where sign-in lands: name a first tree, or go on to the tree or the list. Only reachable signed in. */
export default async function StartPage() {
  const destination = destinationAfterSignIn(await requireOwnerTrees());
  if (destination.kind === 'redirect') redirect(destination.path);
  return (
    <OwnerPage className="mx-auto flex min-h-[100svh] max-w-md items-center px-6">
      <PageView page="start" signedIn />
      <FirstTree />
    </OwnerPage>
  );
}
