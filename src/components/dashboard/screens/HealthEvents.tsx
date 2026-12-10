import { METRIC_BY_KEY } from '../../../dashboard/catalog';
import type { DashboardView, HealthEventsView, Status } from '../../../dashboard/types';
import { StatusMark } from '../Badges';
import DailyChart from '../DailyChart';
import { eventWindowLabel, fmtInt, fmtLaDateTime, fmtPct, windowDays } from '../format';
import Icon from '../Icon';
import MetricCard from '../MetricCard';

const th = 'border-b border-db-line px-2.5 py-2 text-left text-[11.5px] font-medium whitespace-nowrap text-db-mfg';
const td = 'border-b border-db-line px-2.5 py-2 tabular-nums';

const STAGE_LABEL: Record<string, string> = { prepare: '压缩（浏览器里）', upload: '上传文件', insert: '写进数据库' };

const ROUTE_LABEL: Record<HealthEventsView['serverErrors']['byRoute'][number]['route'], string> = {
  '/': '首页',
  '/auth/callback': '登录回调',
  '/start': '建树入口',
  '/t/[slug]': '树的页面',
  other: '其他路由',
};

/**
 * 健康's Event-based cards, from `dashboard_health()`: the sign-in success
 * rate, the Wish list refusals, the daily job (current, its two parts each
 * with its mark), the photo upload failure rate and the server errors with
 * their daily trend. If the function cannot be read, every card says so
 * instead of showing 0.
 */
export default function HealthEvents({ view, windowLabel, query }: { view: DashboardView; windowLabel: string; query: string }) {
  const health = view.healthEvents;
  const unreadable = health.state === 'unreadable' ? health.reason : undefined;
  const label = health.state === 'ok' ? eventWindowLabel(view.window, health.recordingStart) : windowLabel;
  const card = { windowLabel: label, query, unreadable };
  const ok = health.state === 'ok' ? health : null;

  return (
    <div className="mt-3.5 grid gap-3.5 lg:grid-cols-2">
      <MetricCard metric={METRIC_BY_KEY.signInSuccessRate} {...card}>
        {ok ? <SignIn signIn={ok.signIn} /> : null}
      </MetricCard>
      <MetricCard metric={METRIC_BY_KEY.wishlistRefusals} {...card}>
        {ok ? <Wishlist wishlist={ok.wishlist} /> : null}
      </MetricCard>
      <MetricCard metric={METRIC_BY_KEY.cronHealth} status={view.statuses.cronHealth} {...card}>
        {ok ? <DailyJob job={ok.dailyJob} /> : null}
      </MetricCard>
      <MetricCard metric={METRIC_BY_KEY.photoUploadFailures} {...card}>
        {ok ? <Uploads uploads={ok.uploads} /> : null}
      </MetricCard>
      <MetricCard metric={METRIC_BY_KEY.serverErrors} {...card} className="lg:col-span-2">
        {ok ? (
          <>
            <ServerErrors errors={ok.serverErrors} />
            <DailyChart
              daily={ok.serverErrors.daily}
              startDay={ok.recordingStart}
              windowFrom={view.window === 'launch' ? ok.recordingStart : windowDays(view.window, view.today, view.launchDay)[0]}
              windowLabel={windowLabel}
              title="每日服务端错误"
              unit="次"
              startLabel="开始记录"
              beforeLabel="未记录"
              column="错误"
            />
          </>
        ) : null}
      </MetricCard>
    </div>
  );
}

function Big({ value, unit }: { value: string; unit?: string }) {
  return (
    <p className="text-[40px] leading-none font-semibold tracking-tight">
      {value}
      {unit ? <small className="ml-1 text-[15px] font-medium tracking-normal text-db-mfg">{unit}</small> : null}
    </p>
  );
}

function Stats({ items }: { items: { label: string; value: number }[] }) {
  return (
    <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-[12.5px]">
      {items.map((item) => (
        <div key={item.label}>
          <dt className="text-db-mfg">{item.label}</dt>
          <dd className="text-[20px] font-semibold tabular-nums">{fmtInt(item.value)}</dd>
        </div>
      ))}
    </dl>
  );
}

function SignIn({ signIn }: { signIn: HealthEventsView['signIn'] }) {
  return (
    <>
      <Big value={fmtPct(signIn.rate, 1)} />
      <p className="mt-1.5 text-[12px] text-db-mfg">
        {signIn.clicked === 0
          ? '这个窗口里还没有人点登录。'
          : signIn.rate === null
            ? `${fmtInt(signIn.clicked)} 位点了登录的人都还在进行中。`
            : `${fmtInt(signIn.clicked - signIn.inProgress)} 位点了登录、已有结果的人里，${fmtInt(signIn.succeeded)} 位在 30 分钟内登录成功。`}
      </p>
      <Stats
        items={[
          { label: '点了登录', value: signIn.clicked },
          { label: '30 分钟内成功', value: signIn.succeeded },
          { label: '没有成功', value: signIn.notSucceeded },
          { label: '进行中', value: signIn.inProgress },
          { label: '登录失败（次）', value: signIn.failed },
        ]}
      />
      <p className="mt-2.5 border-t border-dashed border-db-line pt-2.5 text-[12px] text-db-mfg">
        进行中：点击不满 30 分钟、还没登录成功，不进分母。
      </p>
    </>
  );
}

function Wishlist({ wishlist }: { wishlist: HealthEventsView['wishlist'] }) {
  const rows: { label: string; value: number }[] = [
    { label: '成功', value: wishlist.ok },
    { label: '繁忙（被挡）', value: wishlist.busy },
    { label: '已满（被挡）', value: wishlist.full },
    { label: '失败', value: wishlist.failed },
  ];
  return (
    <>
      <Big value={fmtInt(wishlist.turnedAway)} unit="次被挡在门外" />
      <p className="mt-1.5 mb-3 text-[12px] text-db-mfg">
        表单打开了 {fmtInt(wishlist.opens)} 次。繁忙和已满在名单表里不留痕迹，只有这里看得到。
      </p>
      <div className="overflow-x-auto rounded-[9px] border border-db-line">
        <table className="w-full border-collapse text-[12.5px]">
          <thead>
            <tr>
              <th scope="col" className={th}>提交结果</th>
              <th scope="col" className={`${th} text-right`}>次数</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label} className="hover:bg-db-hover">
                <th scope="row" className={`${td} text-left font-normal`}>{row.label}</th>
                <td className={`${td} text-right`}>{fmtInt(row.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function PartRow({ name, status, children }: { name: string; status: Status; children: React.ReactNode }) {
  return (
    <li className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1 border-t border-db-line py-2.5 text-[12.5px] first:border-t-0 first:pt-0">
      <span className="w-10 shrink-0 font-medium text-db-fg2">{name}</span>
      <span className="flex-1 text-db-mfg">{children}</span>
      {status === 'none' ? (
        <span className="inline-flex items-center gap-1 text-[11.5px] text-db-mfg">
          <Icon name="check" className="size-3.5" />
          正常
        </span>
      ) : (
        <StatusMark status={status} />
      )}
    </li>
  );
}

function DailyJob({ job }: { job: HealthEventsView['dailyJob'] }) {
  return (
    <>
      <p className="mb-3 text-[12px] text-db-mfg">
        {job.lastRunAt === null ? '还没有记录到一次运行。' : `最近一次运行：${fmtLaDateTime(job.lastRunAt)}（洛杉矶时间）`}
      </p>
      <ul>
        <PartRow name="唤醒" status={job.awake}>
          {job.lastAwakeAt === null ? '还没有成功唤醒过数据库。' : `上次成功唤醒数据库：${fmtLaDateTime(job.lastAwakeAt)}`}
          {job.awake === 'alert' ? '，已超过 26 小时。' : null}
        </PartRow>
        <PartRow name="清理" status={job.purge}>
          {job.lastRunAt === null
            ? '还没有清理过。'
            : `上次永久删除 ${fmtInt(job.lastPurged ?? 0)} 棵过期的树，失败 ${fmtInt(job.lastPurgeFailed ?? 0)} 棵。`}
        </PartRow>
      </ul>
      <p className="mt-2.5 border-t border-dashed border-db-line pt-2.5 text-[12px] text-db-mfg">
        超过 26 小时没有成功唤醒标红；最近一次清理有失败标黄。
      </p>
    </>
  );
}

function Uploads({ uploads }: { uploads: HealthEventsView['uploads'] }) {
  return (
    <>
      <Big value={fmtPct(uploads.rate, 1)} />
      <p className="mt-1.5 mb-3 text-[12px] text-db-mfg">
        {uploads.attempts === 0
          ? '这个窗口里还没有人上传照片。'
          : `${fmtInt(uploads.attempts)} 个文件里，${fmtInt(uploads.failed)} 个没传上去（按文件算）。`}
      </p>
      {uploads.failures.length > 0 ? (
        <div className="overflow-x-auto rounded-[9px] border border-db-line">
          <table className="w-full border-collapse text-[12.5px]">
            <thead>
              <tr>
                <th scope="col" className={th}>环节</th>
                <th scope="col" className={th}>错误码</th>
                <th scope="col" className={`${th} text-right`}>文件数</th>
              </tr>
            </thead>
            <tbody>
              {uploads.failures.map((f) => (
                <tr key={`${f.stage}|${f.error}`} className="hover:bg-db-hover">
                  <th scope="row" className={`${td} text-left font-normal`}>{f.stage === null ? '未知' : (STAGE_LABEL[f.stage] ?? f.stage)}</th>
                  <td className={`${td} font-mono text-[11.5px]`}>{f.error ?? '（没有错误码）'}</td>
                  <td className={`${td} text-right`}>{fmtInt(f.count)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </>
  );
}

function ServerErrors({ errors }: { errors: HealthEventsView['serverErrors'] }) {
  return (
    <div className="mb-3 overflow-x-auto rounded-[9px] border border-db-line">
      <table className="w-full border-collapse text-[12.5px]">
        <thead>
          <tr>
            <th scope="col" className={th}>路由</th>
            <th scope="col" className={`${th} text-right`}>错误次数</th>
          </tr>
        </thead>
        <tbody>
          {errors.byRoute.map((row) => (
            <tr key={row.route} className="hover:bg-db-hover">
              <th scope="row" className={`${td} text-left font-normal`}>
                {ROUTE_LABEL[row.route]}
                {row.route === 'other' ? null : <span className="ml-1.5 font-mono text-[11px] text-db-mfg2">{row.route}</span>}
              </th>
              <td className={`${td} text-right`}>{fmtInt(row.count)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="bg-db-muted font-semibold">
            <th scope="row" className={`${td} text-left`}>合计</th>
            <td className={`${td} text-right`}>{fmtInt(errors.all)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
