import { METRIC_BY_KEY } from '../../../dashboard/catalog';
import type { DashboardView, SceneDevice, ScenePage, SceneView } from '../../../dashboard/types';
import { eventWindowLabel, fmtInt, fmtMs, fmtPct } from '../format';
import MetricCard from '../MetricCard';

const th = 'border-b border-db-line px-2.5 py-2 text-left text-[11.5px] font-medium whitespace-nowrap text-db-mfg';
const td = 'border-b border-db-line px-2.5 py-2 tabular-nums';

const PAGE_LABEL: Record<ScenePage, string> = { landing: '首页', demo: '示例树', tree: '树的页面', owner: 'Owner 的编辑页' };
const DEVICE_LABEL: Record<SceneDevice, string> = { mobile: '手机', desktop: '电脑' };

/**
 * 增长, the part from `dashboard_growth_more()`: the 3D scene's failure rate
 * per page and device with its time to show, PIN friction with the Trees
 * locked right now, deletes and restores, and returning Owners. If the
 * function cannot be read, every card says so instead of showing 0. The
 * Delivered trees cards beside them come from their own function.
 */
export default function GrowthMore({ view, windowLabel, query }: { view: DashboardView; windowLabel: string; query: string }) {
  const { growthMore: g } = view;
  const unreadable = g.state === 'unreadable' ? g.reason : undefined;
  const label = g.state === 'ok' ? eventWindowLabel(view.window, g.recordingStart) : windowLabel;
  const card = { windowLabel: label, query, unreadable };

  return (
    <div className="mt-3.5 grid gap-3.5 lg:grid-cols-2">
      <MetricCard metric={METRIC_BY_KEY.sceneLoadFailures} {...card} className="lg:col-span-2">
        {g.state === 'ok' ? <Scene all={g.scene.all} rows={g.scene.rows} /> : null}
      </MetricCard>

      <MetricCard metric={METRIC_BY_KEY.pinFriction} {...card}>
        {g.state === 'ok' ? (
          <>
            <p className="text-[40px] leading-none font-semibold tracking-tight">{fmtPct(g.pin.okRate, 1)}</p>
            <p className="mt-1.5 text-[12px] text-db-mfg">
              {g.pin.shown === 0
                ? '这个窗口里还没有人看到 PIN 页。'
                : `${fmtInt(g.pin.shown)} 组看到了 PIN 页，${fmtInt(g.pin.ok)} 组输对了，${fmtInt(g.pin.locked)} 组触发了锁定。`}
            </p>
            <dl className="mt-2.5 border-t border-dashed border-db-line pt-2.5 text-[12.5px]">
              <dt className="text-db-mfg">当前被锁定的树</dt>
              <dd className="text-[20px] font-semibold tabular-nums">
                {fmtInt(g.pinLockedNow)}
                <small className="ml-1 text-[12px] font-medium text-db-mfg">棵（当前）</small>
              </dd>
            </dl>
          </>
        ) : null}
      </MetricCard>

      <MetricCard metric={METRIC_BY_KEY.deletionSignals} {...card}>
        {g.state === 'ok' ? (
          <dl className="grid grid-cols-2 gap-2">
            <Stat label="删除" value={g.deletions.soft} />
            <Stat label="永久删除" value={g.deletions.permanent} />
            <Stat label="30 天到期清理" value={g.deletions.purge} />
            <Stat label="恢复" value={g.deletions.restored} />
          </dl>
        ) : null}
      </MetricCard>

      <MetricCard metric={METRIC_BY_KEY.returningOwners} {...card} className="lg:col-span-2">
        {g.state === 'ok' ? (
          <>
            <p className="text-[40px] leading-none font-semibold tracking-tight">{fmtPct(g.returningOwners.rate, 1)}</p>
            <p className="mt-1.5 text-[12px] text-db-mfg">
              {g.returningOwners.eligible === 0
                ? '还没有第一棵树建好满 7 天的 Owner。'
                : `${fmtInt(g.returningOwners.eligible)} 位第一棵树建好满 7 天的 Owner 里，${fmtInt(g.returningOwners.returned)} 位在这个窗口里、建树当天之外的另一天回来过。`}
            </p>
          </>
        ) : null}
      </MetricCard>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-[9px] border border-db-line px-3 py-2.5">
      <dt className="text-[11.5px] text-db-mfg">{label}</dt>
      <dd className="text-[26px] font-semibold tracking-tight tabular-nums">{fmtInt(value)}</dd>
    </div>
  );
}

function Scene({ all, rows }: { all: SceneView; rows: ({ page: ScenePage; device: SceneDevice } & SceneView)[] }) {
  return (
    <>
      <div className="flex flex-wrap items-end gap-x-8 gap-y-3">
        <p className="text-[40px] leading-none font-semibold tracking-tight">{fmtPct(all.failureRate, 1)}</p>
        <dl className="flex gap-6 text-[12.5px]">
          <div>
            <dt className="text-db-mfg">出图耗时 p50</dt>
            <dd className="text-[20px] font-semibold tabular-nums">{fmtMs(all.p50Ms)}</dd>
          </div>
          <div>
            <dt className="text-db-mfg">p90</dt>
            <dd className="text-[20px] font-semibold tabular-nums">{fmtMs(all.p90Ms)}</dd>
          </div>
        </dl>
      </div>
      <p className="mt-1.5 mb-3 text-[12px] text-db-mfg">
        {all.starts === 0
          ? '这个窗口里还没有 3D 场景开始加载。'
          : `${fmtInt(all.starts)} 次开始加载里，${fmtInt(all.unsupported)} 次不支持 WebGL，${fmtInt(all.notReady)} 次 15 秒内没出图。`}
        {all.noResult > 0 ? ` 另有 ${fmtInt(all.noResult)} 次没等到结果（页面先关了），算在分母里，不算失败。` : null}
      </p>
      {rows.length > 0 ? (
        <div className="overflow-x-auto rounded-[9px] border border-db-line">
          <table className="w-full border-collapse text-[12.5px]">
            <thead>
              <tr>
                <th scope="col" className={th}>页面</th>
                <th scope="col" className={th}>设备</th>
                <th scope="col" className={`${th} text-right`}>开始加载</th>
                <th scope="col" className={`${th} text-right`}>不支持 WebGL</th>
                <th scope="col" className={`${th} text-right`}>15 秒没出图</th>
                <th scope="col" className={`${th} text-right`}>没有结果</th>
                <th scope="col" className={`${th} text-right`}>失败率</th>
                <th scope="col" className={`${th} text-right`}>p50</th>
                <th scope="col" className={`${th} text-right`}>p90</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={`${r.page}-${r.device}`} className="hover:bg-db-hover">
                  <th scope="row" className={`${td} text-left font-normal`}>{PAGE_LABEL[r.page]}</th>
                  <td className={td}>{DEVICE_LABEL[r.device]}</td>
                  <td className={`${td} text-right`}>{fmtInt(r.starts)}</td>
                  <td className={`${td} text-right`}>{fmtInt(r.unsupported)}</td>
                  <td className={`${td} text-right`}>{fmtInt(r.notReady)}</td>
                  <td className={`${td} text-right`}>{fmtInt(r.noResult)}</td>
                  <td className={`${td} text-right font-semibold`}>{fmtPct(r.failureRate, 1)}</td>
                  <td className={`${td} text-right`}>{fmtMs(r.p50Ms)}</td>
                  <td className={`${td} text-right`}>{fmtMs(r.p90Ms)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </>
  );
}
