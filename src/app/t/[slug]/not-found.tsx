import TreeStatus from '../../../components/TreeStatus';
import PageView from '../../../events/PageView';
import { createClient } from '../../../lib/supabase/server';

export default async function TreeNotFound() {
  const { data } = await (await createClient()).auth.getClaims();
  const signedIn = Boolean(data?.claims.sub);
  return (
    <>
      <PageView page="not_found" signedIn={signedIn} />
      <TreeStatus title="We couldn't find this tree" detail="The link may be mistyped, or this tree doesn't exist." page="not_found" />
    </>
  );
}
