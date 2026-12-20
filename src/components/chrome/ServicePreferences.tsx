import {
  formatCredits,
  isUnlimitedCredits,
  needsCloudAuth,
  taskNames,
  type Quality,
  type Capabilities,
} from "@core/platform.ts";
import {
  CREDIT_COST_RULES,
  CREDIT_PACKS,
  formatUnitPrice,
  MEMBERSHIP_PLANS,
} from "@core/pricingPlans.ts";
import { Check, Coins, Copy, Crown, ExternalLink, RefreshCw, Sparkles, Zap } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/index.ts";

const showPurchases = import.meta.env.VITE_ENABLE_PURCHASES === "1";

export const TIER_META = {
  fast: { name: "快速预览", hint: "快速验证想法", label: "草稿", lines: 6 },
  balanced: { name: "日常创作", hint: "兼顾质量与速度", label: "均衡", lines: 13 },
  high: { name: "细节优先", hint: "适合定稿精修", label: "精细", lines: 24 },
} satisfies Record<Quality, { name: string; hint: string; label: string; lines: number }>;

export interface CreditCenterProps {
  quality: Quality;
  service?: Capabilities;
  error?: string;
  refresh: () => Promise<void>;
  showToast?: (message: string) => void;
}

const states: Record<string, string> = {
  ready: "完成",
  running: "预留中",
  partial: "部分完成",
  failed: "未完成",
  unknown: "已释放",
  cancelled: "已取消",
};

export function ServicePreferences({ quality, service, error, refresh, showToast }: CreditCenterProps) {
  const [refreshing, setRefreshing] = useState(false);

  // Liblib-style tab: membership plans vs. one-time credit packs vs. usage history
  const [tab, setTab] = useState<"packs" | "membership" | "rules">(showPurchases ? "packs" : "rules");
  const [billing, setBilling] = useState<"yearly" | "monthly">("yearly");
  const [selectedOrder, setSelectedOrder] = useState<string | null>(null);
  const [copiedOrder, setCopiedOrder] = useState(false);

  useEffect(() => {
    if (!service && !error) void refresh();
  }, [service, error, refresh]);

  const usage = service?.maxTask ? service.usage : undefined;
  const recent = usage?.recent ?? [];
  const unlimited = isUnlimitedCredits(usage?.available);
  const availablePct =
    usage && usage.limit > 0
      ? Math.min(100, Math.max(0, (usage.available / usage.limit) * 100))
      : 0;
  const recentSpent = recent.reduce((sum, item) => sum + Math.max(item.units, 0), 0);
  const spentCredits = usage
    ? unlimited
      ? recentSpent
      : Math.max(0, (usage.limit ?? usage.available) - usage.available - (usage.held || 0))
    : 0;
  const hasRoutes = Object.keys(service?.catalog[quality] ?? {}).length > 0;
  const status =
    error ??
    (!service
      ? "正在读取积分余额…"
      : needsCloudAuth(service)
        ? "登录后即可使用积分进行高清 AI 生成。"
        : !hasRoutes
          ? "基础排版、取色与导出 0 积分；AI 生成服务即将就绪。"
          : "失败自动退还积分；本地排版、取色与导出永久 0 积分。");

  const upgradeUrl = (
    import.meta as ImportMeta & { env?: Record<string, string | undefined> }
  ).env?.VITE_UPGRADE_URL?.trim();

  const handleSelectOrder = async (summary: string) => {
    setSelectedOrder(summary);
    if (upgradeUrl) {
      window.open(upgradeUrl, "_blank", "noopener,noreferrer");
      return;
    }
    const payload = [
      "Formo 积分充值 / 套餐开通",
      `选择方案：${summary}`,
      `当前档位：${service?.tier?.label ?? "免费体验"}`,
      usage ? `当前剩余：${unlimited ? "无限" : `${usage.available} / ${usage.limit} 积分`}` : "",
    ]
      .filter(Boolean)
      .join("\n");
    try {
      await navigator.clipboard.writeText(payload);
      setCopiedOrder(true);
      showToast?.(`已复制「${summary}」充值单，发送给管理员即可到账`);
      setTimeout(() => setCopiedOrder(false), 2500);
    } catch {
      setCopiedOrder(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Compact Account Credit Strip */}
      <section className="rounded-[14px] border border-line bg-well px-4 py-3.5 text-sm sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h3 className="text-[14px] font-medium text-ink">我的积分</h3>
            <span className="rounded-full border border-line bg-surface px-2 py-0.5 text-[11px] text-ink-2">
              {service?.tier?.label ?? "免费体验"}
            </span>
          </div>
          <Button
            variant="ghost"
            size="icon-xs"
            disabled={refreshing}
            aria-label="刷新积分"
            onClick={async () => {
              setRefreshing(true);
              try {
                await refresh();
              } finally {
                setRefreshing(false);
              }
            }}
          >
            <RefreshCw size={14} className={refreshing ? "motion-safe:animate-spin" : undefined} />
          </Button>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2.5">
          <div className="rounded-xl border border-line bg-surface px-3.5 py-2.5">
            <div className="text-[11.5px] text-muted">当前剩余</div>
            <div className="mt-1 text-[20px] font-semibold leading-tight tabular-nums text-ink">
              {usage ? (unlimited ? "无限积分" : usage.available) : "--"}
              {usage && !unlimited && (
                <span className="ml-1 text-[12px] font-normal text-muted">/ {usage.limit}</span>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-line bg-surface px-3.5 py-2.5">
            <div className="text-[11.5px] text-muted">今日已消耗</div>
            <div className="mt-1 text-[20px] font-semibold leading-tight tabular-nums text-ink">
              {usage ? spentCredits : "--"}
              <span className="ml-1 text-[12px] font-normal text-muted">积分</span>
            </div>
          </div>
        </div>

        {usage && !unlimited && (
          <div
            role="meter"
            aria-label="剩余积分比例"
            aria-valuenow={Math.round(availablePct)}
            aria-valuemin={0}
            aria-valuemax={100}
            className="mt-3 h-1.5 overflow-hidden rounded-full bg-line-strong"
          >
            <div
              className="h-full rounded-full bg-ink motion-safe:transition-[width]"
              style={{ width: `${availablePct}%` }}
            />
          </div>
        )}

        <p role="status" className="mt-2.5 text-[12px] leading-5 text-ink-2">
          {status}
          {usage && usage.held > 0 && ` 当前预留中 ${formatCredits(usage.held)}。`}
        </p>
      </section>

      {showPurchases && (<>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label="充值与权益对比"
          className="inline-flex rounded-xl border border-line bg-well p-1 text-xs"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === "packs"}
            onClick={() => setTab("packs")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition ${
              tab === "packs"
                ? "bg-primary text-primary-foreground"
                : "text-ink-2 hover:text-ink"
            }`}
          >
            <Zap className="h-3.5 w-3.5" />
            积分加油包
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "membership"}
            onClick={() => setTab("membership")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition ${
              tab === "membership"
                ? "bg-primary text-primary-foreground"
                : "text-ink-2 hover:text-ink"
            }`}
          >
            <Crown className="h-3.5 w-3.5" />
            会员对比
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "rules"}
            onClick={() => setTab("rules")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition ${
              tab === "rules"
                ? "bg-primary text-primary-foreground"
                : "text-ink-2 hover:text-ink"
            }`}
          >
            <Coins className="h-3.5 w-3.5" />
            消耗标准 & 明细
          </button>
        </div>

        {tab === "membership" && (
          <div className="inline-flex items-center rounded-xl border border-line bg-well p-0.5 text-[11.5px]">
            <button
              type="button"
              onClick={() => setBilling("yearly")}
              className={`rounded-lg px-2.5 py-1 font-medium transition ${
                billing === "yearly"
                  ? "bg-surface-2 text-ink"
                  : "text-muted hover:text-ink"
              }`}
            >
              按年付 · 省 25%
            </button>
            <button
              type="button"
              onClick={() => setBilling("monthly")}
              className={`rounded-lg px-2.5 py-1 font-medium transition ${
                billing === "monthly"
                  ? "bg-surface-2 text-ink"
                  : "text-muted hover:text-ink"
              }`}
            >
              按月付
            </button>
          </div>
        )}
      </div>

      {/* TAB 1: One-Time Credit Packs (Liblib-style tiered cards with unit price & bonus) */}
      {tab === "packs" && (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {CREDIT_PACKS.map((pack) => {
            const total = pack.baseCredits + pack.bonusCredits;
            const summary = `${pack.name} ¥${pack.price}（${total.toLocaleString()} 积分）`;
            const isPicked = selectedOrder === summary;
            return (
              <div
                key={pack.id}
                className={`relative flex flex-col justify-between rounded-[14px] border p-4 transition ${
                  pack.highlighted
                    ? "border-line-strong bg-surface-2"
                    : "border-line bg-well hover:border-line-strong"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13.5px] font-semibold text-ink">{pack.name}</span>
                    {pack.badge && (
                      <span className="rounded-full bg-primary px-2 py-0.5 text-[10.5px] font-medium text-primary-foreground">
                        {pack.badge}
                      </span>
                    )}
                  </div>

                  <div className="mt-2.5 flex items-baseline gap-1.5">
                    <span className="text-[24px] font-semibold tracking-tight tabular-nums text-ink">
                      ¥{pack.price}
                    </span>
                    <span className="text-[11.5px] text-muted">{pack.validity}</span>
                  </div>

                  <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[12px]">
                    <span className="inline-flex items-center gap-1 font-medium tabular-nums text-ink">
                      <Sparkles className="h-3.5 w-3.5 text-ink-2" />
                      {total.toLocaleString()} 积分
                    </span>
                    {pack.bonusCredits > 0 && (
                      <span className="rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10.5px] font-medium text-emerald-300">
                        含赠 {pack.bonusCredits}
                      </span>
                    )}
                  </div>

                  <p className="mt-1.5 text-[11.5px] text-muted">
                    {formatUnitPrice(pack.price, total)} · 约可生成 {total.toLocaleString()} 张图
                  </p>
                </div>

                <Button
                  variant={pack.highlighted ? "primary" : "secondary"}
                  size="sm"
                  className="mt-3.5 w-full"
                  onClick={() => void handleSelectOrder(summary)}
                >
                  {upgradeUrl ? (
                    <>
                      立即充值 <ExternalLink size={12} />
                    </>
                  ) : isPicked && copiedOrder ? (
                    <>
                      <Check size={13} /> 已复制充值单
                    </>
                  ) : (
                    <>
                      <Copy size={12} /> 选择此积分包
                    </>
                  )}
                </Button>
              </div>
            );
          })}
        </div>
      )}

      {/* TAB 2: Membership Comparison (Liblib-style 3-column comparison) */}
      {tab === "membership" && (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          {MEMBERSHIP_PLANS.map((plan) => {
            const unitPrice =
              billing === "yearly" ? plan.yearlyMonthlyPrice : plan.monthlyPrice;
            const totalMonthly = plan.monthlyCredits + plan.dailyFreeCredits * 30;
            const summary = `${plan.name}（${billing === "yearly" ? `年付 ¥${unitPrice}/月` : `月付 ¥${unitPrice}/月`}，每月 ${plan.monthlyCredits} 积分）`;
            const isPicked = selectedOrder === summary;
            const isCurrentPlan =
              (plan.id === "studio" && service?.tier?.id === "team") ||
              (plan.id === "pro" && service?.tier?.id === "pro");
            return (
              <div
                key={plan.id}
                className={`flex flex-col justify-between rounded-[14px] border p-3.5 transition ${
                  plan.highlighted
                    ? "border-line-strong bg-surface-2"
                    : "border-line bg-well"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-[13.5px] font-semibold text-ink">{plan.name}</span>
                    {plan.badge && (
                      <span className="rounded-full bg-primary px-2 py-0.5 text-[10px] font-medium text-primary-foreground">
                        {plan.badge}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-[11px] leading-4 text-muted">{plan.tagline}</p>

                  <div className="mt-3 flex items-baseline gap-1">
                    <span className="text-[22px] font-semibold tracking-tight tabular-nums text-ink">
                      ¥{unitPrice}
                    </span>
                    <span className="text-[11px] text-muted">/ 月</span>
                    {billing === "yearly" && plan.monthlyPrice > plan.yearlyMonthlyPrice && (
                      <span className="ml-1 text-[11px] text-muted line-through">
                        ¥{plan.monthlyPrice}
                      </span>
                    )}
                  </div>

                  <div className="mt-1.5 text-[11px] text-ink-2">
                    {plan.monthlyCredits > 0
                      ? `${formatUnitPrice(unitPrice, plan.monthlyCredits)} · 含月度 ${plan.monthlyCredits.toLocaleString()} 积分`
                      : `最高月享 ${totalMonthly.toLocaleString()} 免费积分`}
                  </div>

                  <ul className="mt-3 space-y-1.5 border-t border-line pt-3 text-[11.5px] text-ink-2">
                    {plan.features.map((feat) => (
                      <li key={feat} className="flex items-start gap-1.5 leading-4">
                        <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {isCurrentPlan ? (
                  <div className="mt-3.5 flex items-center justify-center gap-1.5 rounded-lg border border-line-strong bg-surface py-2 text-center text-[11.5px] font-medium text-ink">
                    <Check size={13} /> 当前已开通
                  </div>
                ) : plan.monthlyPrice > 0 ? (
                  <Button
                    variant={plan.highlighted ? "primary" : "secondary"}
                    size="sm"
                    className="mt-3.5 w-full"
                    onClick={() => void handleSelectOrder(summary)}
                  >
                    {upgradeUrl ? (
                      <>
                        立即开通 <ExternalLink size={12} />
                      </>
                    ) : isPicked && copiedOrder ? (
                      <>
                        <Check size={13} /> 已复制方案
                      </>
                    ) : (
                      `开通 ${plan.name}`
                    )}
                  </Button>
                ) : (
                  <div className="mt-3.5 rounded-lg border border-line bg-surface py-2 text-center text-[11.5px] text-muted">
                    当前基础权益
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      </>)}
      {tab === "rules" && (
        <div className="space-y-3">
          {showPurchases && <section className="rounded-[14px] border border-line bg-well px-4 py-3.5 text-xs sm:px-5">
            <div className="text-[13px] font-medium text-ink">积分消耗对照标准</div>
            <ul className="mt-2.5 divide-y divide-line">
              {CREDIT_COST_RULES.map((rule) => (
                <li
                  key={rule.action}
                  className="flex flex-wrap items-center justify-between gap-2 py-2 text-[12px]"
                >
                  <div>
                    <div className="font-medium text-ink">{rule.action}</div>
                    <div className="text-[11px] text-muted">{rule.note}</div>
                  </div>
                  <span className="shrink-0 rounded-lg border border-line bg-surface px-2 py-0.5 font-medium tabular-nums text-ink">
                    {rule.costLabel}
                  </span>
                </li>
              ))}
            </ul>
          </section>}

          <section className="rounded-[14px] border border-line bg-well px-4 py-3.5 text-xs sm:px-5">
            <div className="flex items-center justify-between text-[13px] font-medium text-ink">
              <span>今日消耗记录</span>
              <span className="font-normal text-muted tabular-nums">
                {usage ? `${recent.length} 条` : "--"}
              </span>
            </div>
            {usage && recent.length > 0 ? (
              <ul className="mt-2.5 divide-y divide-line">
                {recent.map((r) => (
                  <li
                    key={r.id}
                    className="flex items-center justify-between gap-2 py-2 text-[12.5px]"
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-ink">{taskNames[r.task]}</span>
                      <span className="text-muted">{states[r.status] ?? r.status}</span>
                    </div>
                    <span className="tabular-nums text-ink-2">-{formatCredits(r.units)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2.5 text-[12.5px] text-muted">今日暂无积分消耗记录。</p>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
