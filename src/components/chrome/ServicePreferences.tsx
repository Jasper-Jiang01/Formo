import { useId, useState } from "react";
import {
  isUnlimitedCredits,
  platformQuality,
  taskNames,
  type Capabilities,
  type CloudTask,
  type Quality,
  type Usage,
} from "@core/platform.ts";
import { Clock3, History, Image, Info, ScanEye, WandSparkles, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/index.ts";
import { PaymentRecords } from "./PaymentRecords.tsx";
import { Recharge, Membership } from "./CreditRecharge.tsx";

const clock = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const number = (value: number) => value.toLocaleString("zh-CN");

export function CreditOverview({
  usage,
  error,
  loading,
  login,
  onLogin,
}: {
  usage?: Usage;
  error?: string;
  loading: boolean;
  login: boolean;
  onLogin?: () => void;
}) {
  const unlimited = isUnlimitedCredits(usage?.available);
  const spent =
    usage?.spent ??
    (usage && !unlimited
      ? Math.max(0, usage.limit - usage.available - (usage.held || 0))
      : undefined);
  const percent =
    usage && usage.limit > 0
      ? Math.max(0, Math.min(100, (100 * usage.available) / usage.limit))
      : 0;
  const reset = Date.parse(usage?.resetsAt || "");
  return (
    <section
      aria-label="积分余额"
      className="relative isolate overflow-hidden rounded-2xl border border-accent/20 bg-accent/[0.08] p-3 sm:px-5 sm:py-4"
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 208 120"
        className="pointer-events-none absolute -top-4 -right-3 -z-10 w-[38%] text-accent opacity-40"
      >
        {Array.from({ length: 19 }, (_, i) => (
          <ellipse
            key={i}
            cx={85 + i * 3.6}
            cy={52 - i * 0.36}
            rx="73"
            ry="26"
            transform={`rotate(${-42 + i * 3.4} ${85 + i * 3.6} 52)`}
            fill="none"
            stroke="currentColor"
            strokeWidth="0.75"
          />
        ))}
      </svg>
      <div className="text-xs font-medium text-ink-2">当前可用积分</div>
      <div className="mt-1.5 flex items-baseline gap-2 text-ink">
        <strong className="text-[28px] leading-8 sm:text-[34px] sm:leading-10 font-semibold tracking-tight tabular-nums">
          {usage ? (unlimited ? "无限" : number(usage.available)) : "—"}
        </strong>
        {usage && !unlimited && <span className="text-sm text-ink-2">/ {number(usage.limit)}</span>}
      </div>
      {usage ? (
        <>
          {!unlimited && (
            <div
              role="meter"
              aria-label="剩余积分比例"
              aria-valuenow={Math.round(percent)}
              aria-valuemin={0}
              aria-valuemax={100}
              className="mt-2 sm:mt-3 h-1 overflow-hidden rounded-full bg-accent/20"
            >
              <div
                className="h-full rounded-full bg-accent motion-safe:transition-[width]"
                style={{ width: `${percent}%` }}
              />
            </div>
          )}
          <div className="mt-2 sm:mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-ink-2 tabular-nums">
            {spent !== undefined && (
              <span>
                今日已用 <b className="font-medium text-ink">{number(spent)}</b>
              </span>
            )}
            <span>
              预留中 <b className="font-medium text-ink">{number(usage.held || 0)}</b>
            </span>
            {!unlimited && (usage.purchasedBalance ?? 0) > 0 && (
              <span>
                永久积分{" "}
                <b className="font-medium text-ink">{number(usage.purchasedBalance || 0)}</b>
              </span>
            )}
            {!unlimited && Boolean(usage.monthlyLimit) && (
              <span>本月剩余 {number(usage.monthlyRemaining ?? 0)} · 每月 1 日刷新</span>
            )}
            {!unlimited && Number.isFinite(reset) && (
              <span className="inline-flex items-center gap-1.5 sm:ml-auto" title="北京时间">
                <Clock3 size={13} /> 日额度剩余 {number(usage.dailyRemaining ?? usage.available)} · 每日 {clock.format(reset)} 重置
              </span>
            )}
          </div>
        </>
      ) : (
        <div
          role="status"
          className="mt-2 flex flex-wrap items-center justify-between gap-1 text-xs text-ink-2"
        >
          {login
            ? "登录后查看个人积分和使用记录"
            : error || (loading ? "正在读取积分…" : "积分服务暂不可用，请稍后刷新。")}
          {login && onLogin && (
            <Button variant="primary" onClick={onLogin}>
              去登录
            </Button>
          )}
        </div>
      )}
      {usage && error && (
        <p role="alert" className="mt-2 text-xs text-ink-2">
          刷新失败，当前为上次读取的余额。
        </p>
      )}
    </section>
  );
}

const states: Record<string, string> = {
  ready: "已完成",
  running: "预留中",
  partial: "部分完成",
  failed: "未完成",
  unknown: "已释放",
  cancelled: "已取消",
};
const icons: Record<CloudTask, LucideIcon> = {
  plan: WandSparkles,
  generate: Image,
  vision: ScanEye,
  edit: WandSparkles,
  extend: Image,
  mask: WandSparkles,
};

function UsageList({ usage, login }: { usage?: Usage; login: boolean }) {
  const recent = usage?.recent ?? [];
  return recent.length ? (
    <>
      <p className="mb-1 text-xs text-muted">今日最近 {recent.length} 条记录 · 北京时间</p>
      <ul className="divide-y divide-line">
        {recent.map((record) => {
          const Icon = icons[record.task] ?? History;
          const running = record.status === "running";
          return (
            <li key={record.id} className="flex items-center gap-2.5 py-3 text-[13px] tabular-nums">
              <span className="grid size-8 place-items-center rounded-xl bg-fill-hover text-ink-2">
                <Icon size={15} />
              </span>
              <div className="flex-1">
                <div>{taskNames[record.task] ?? "云端任务"}</div>
                <div className="mt-0.5 text-[11px] text-muted">
                  {Number.isFinite(record.time) && clock.format(record.time)} ·{" "}
                  {states[record.status] ?? record.status}
                </div>
              </div>
              <span className={running ? "text-accent-bright" : "text-ink"}>
                {record.units === 0
                  ? "未扣费"
                  : `${running ? "预留 " : "−"}${number(record.units)} 积分`}
              </span>
            </li>
          );
        })}
      </ul>
    </>
  ) : (
    <div className="grid min-h-40 place-content-center justify-items-center gap-3 text-[13px] text-ink-2">
      <History size={25} className="text-muted" />
      {login ? "登录后查看使用记录" : usage ? "今天还没有使用记录" : "暂时无法读取使用记录"}
    </div>
  );
}

function CostGuide({ service, quality }: { service?: Capabilities; quality: Quality }) {
  const tasks: CloudTask[] = ["generate", "edit", "mask", "extend", "vision", "plan"];
  return (
    <div className="text-[13px]">
      <p className="mb-2 text-xs leading-5 text-ink-2">
        按任务预留积分，完成后按实际用量结算，未用部分释放。多图和多步骤任务以当次报价为准。
      </p>
      <ul className="divide-y divide-line">
        {service &&
          tasks.map((task) => {
            const route = platformQuality(service, quality, task);
            const offer = route && service.catalog[route][task];
            return (
              offer && (
                <li key={task} className="flex justify-between gap-2 py-2.5">
                  <span>{taskNames[task]}</span>
                  <span className="tabular-nums text-ink-2">
                    {offer.units} 积分 / {task === "plan" || task === "vision" ? "次" : "张"}
                  </span>
                </li>
              )
            );
          })}
        <li className="flex justify-between gap-2 py-2.5">
          <span>本机取色、排版和导出</span>
          <span className="text-ink-2">免费</span>
        </li>
      </ul>
      {!service?.maxTask && <p className="mt-2 text-xs text-muted">云端任务报价暂不可用。</p>}
    </div>
  );
}

const tabs = [
  { id: "packs", name: "充值积分" },
  { id: "history", name: "使用记录" },
  { id: "rules", name: "计费规则" },
  { id: "orders", name: "充值记录" },
  ...(import.meta.env.VITE_ENABLE_PURCHASES === "1"
    ? [{ id: "membership", name: "会员方案" }]
    : []),
];

export function CreditSections({
  usage,
  service,
  quality,
  login,
  onRefresh,
  onLogin,
}: {
  usage?: Usage;
  service?: Capabilities;
  quality: Quality;
  login: boolean;
  onRefresh?: () => Promise<void>;
  onLogin?: () => void;
}) {
  const id = useId();
  const unlimited = isUnlimitedCredits(usage?.available);
  const [active, setActive] = useState("packs");
  return (
    <>
      <div
        role="tablist"
        aria-label="积分服务"
        className="mt-1 sm:mt-2 flex flex-wrap gap-x-3 border-b border-line sm:gap-x-7"
      >
        {tabs.map(({ id: key, name }, index) => (
          <button
            type="button"
            role="tab"
            key={key}
            id={id + key}
            aria-controls={id + "panel"}
            aria-selected={active === key}
            tabIndex={active === key ? 0 : -1}
            className="border-b-2 border-transparent py-2.5 sm:py-3 text-xs font-medium whitespace-nowrap text-muted transition hover:text-ink aria-selected:border-ink aria-selected:text-ink sm:text-[13px]"
            onClick={() => setActive(key)}
            onKeyDown={(e) => {
              const step = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
              if (!step && e.key !== "Home" && e.key !== "End") return;
              e.preventDefault();
              const next =
                e.key === "Home"
                  ? 0
                  : e.key === "End"
                    ? tabs.length - 1
                    : (index + step + tabs.length) % tabs.length;
              const nextKey = tabs[next]!.id;
              setActive(nextKey);
              document.getElementById(id + nextKey)?.focus();
            }}
          >
            {name}
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        tabIndex={0}
        id={id + "panel"}
        aria-labelledby={id + active}
        className="pt-3 sm:pt-4 focus-visible:outline-accent"
      >
        <div hidden={active !== "packs"}>
          {unlimited ? (
            <p className="flex min-h-36 items-center justify-center gap-2 text-[13px] text-ink-2">
              <Info size={15} />
              当前账号享有无限积分，无需充值。
            </p>
          ) : (
            <>
              <Recharge key={String(service?.authenticated)} login={!service?.authenticated} payments={service?.payments} onPaid={onRefresh} />
              {!login && !service?.authenticated && onLogin && (
                <Button className="mt-2 w-full" onClick={onLogin}>去登录</Button>
              )}
            </>
          )}
        </div>
        {active === "history" && <UsageList usage={usage} login={login} />}
        {active === "rules" && <CostGuide service={service} quality={quality} />}
        {active === "orders" && (service?.authenticated
          ? <PaymentRecords onPaid={onRefresh} />
          : <p className="py-8 text-center text-sm text-muted">登录后查看充值记录</p>)}
        {active === "membership" && <Membership tier={service?.tier?.id} login={!service?.authenticated} />}
      </div>
    </>
  );
}
