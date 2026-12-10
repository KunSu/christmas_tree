import { GROUPS } from '../../dashboard/catalog';
import { debugModeOn, requireDashboardOwner } from '../../dashboard/gate';
import { parseWindow } from '../../dashboard/metrics';
import { WINDOW_LABEL } from '../../components/dashboard/format';
import { dashboardQuery } from '../../components/dashboard/href';
import Screen, { LoadProblem } from '../../components/dashboard/Screen';
import Overview from '../../components/dashboard/screens/Overview';
import { dashboardView } from './view';

/** 概览: the north star, what needs a look, and a row into every group. */
export default async function DashboardOverviewPage({
  searchParams,
}: {
  searchParams: Promise<{ window?: string | string[] }>;
}) {
  const owner = await requireDashboardOwner();
  const window = parseWindow((await searchParams).window);
  const result = await dashboardView(owner, window);
  const group = GROUPS[0];
  const debug = await debugModeOn(owner);
  const query = dashboardQuery({ window, debug });

  if (result.state !== 'ok') {
    return (
      <Screen group={group} window={window} debug={debug} days={null}>
        <LoadProblem state={result.state} />
      </Screen>
    );
  }
  const { view } = result;
  return (
    <Screen group={group} window={window} debug={debug} days={view} lead="北极星和红黄项在这里；其余每组一个问题、一屏，点进去看。">
      <Overview view={view} windowLabel={WINDOW_LABEL[window]} query={query} />
    </Screen>
  );
}
