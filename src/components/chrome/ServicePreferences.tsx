import { useState } from "react";
import {
  formatCredits,
  isUnlimitedCredits,
  needsCloudAuth,
  qualityNames,
  taskNames,
  type Quality,
  type CloudTask,
  type ServiceMode,
} from "@core/platform.ts";
import {
  qualityRequiredTierLabel,
  SUBSCRIPTION_TIERS,
} from "@core/subscriptions.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";
import {
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  Gem,
  Infinity as InfinityIcon,
  Lock,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Zap,
} from "lucide-react";
import { Badge, Button } from "@/components/ui/index.ts";
import { cn } from "@/lib/utils.ts";

const TIER_META: Record<
  Quality,
  {
    hint: string;
    bars: number;
    icon: typeof Zap;
  }
> = {
  fast: { hint: "极速响应 · 轻量发散", bars: 1, icon: Zap },
  balanced: { hint: "日常创作 · 稳定出图", bars: 2, icon: SlidersHorizontal },
  high: { hint: "细节优先 · 精修终稿", bars: 3, icon: Gem },
};

const LOCAL_CAPABILITIES = ["智能排版", "OKLab 取色", "本机抠图", "跨稿混搭", "高清导出"];

const states: Record<string, string> = {
  ready: "完成",
  running: "预留中",
  partial: "部分完成",
  failed: "未完成",
  unknown: "已释放",
  cancelled: "已取消",
};

export function ServicePreferences({
  mode,
  quality,
  onChange,
}: {
  mode: ServiceMode;
  quality: Quality;
  onChange: (q: Quality) => void;
}) {
  const service = useCanvasStore((s) => s.service);
  const error = useCanvasStore((s) => s.serviceError);
  const refresh = useCanvasStore((s) => s.refreshPlatform);
  const [showRoutes, setShowRoutes] = useState(false);
  const [showRecent, setShowRecent] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [showUpgradeInfo, setShowUpgradeInfo] = useState(false);
  const [copiedUpgrade, setCopiedUpgrade] = useState(false);
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);
  const routes = service?.catalog[quality] ?? {};
  const routeKeys = Object.keys(routes) as CloudTask[];
  const usage = service?.usage;
  const unlimited = isUnlimitedCredits(usage?.available);
  const usagePct =
    usage && usage.limit > 0 && !unlimited
      ? Math.min(100, Math.max(0, Math.round((usage.available / usage.limit) * 100)))
      : 100;
  const hasLockedQuality = Boolean(
    service?.tier &&
      (Object.keys(qualityNames) as Quality[]).some(
        (q) => !service.tier!.allowedQualities.includes(q),
      ),
  );
  const upgradeUrl = (
    import.meta as ImportMeta & { env?: Record<string, string | undefined> }
  ).env?.VITE_UPGRADE_URL?.trim();
  const proTier = SUBSCRIPTION_TIERS.pro;

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await refresh();
    } finally {
      setTimeout(() => setRefreshing(false), 350);
    }
  };

  const handleCopyUpgradeRequest = async () => {
    const text = [
      "Altera Pro 专业版开通 / 额度升级申请",
      `当前方案：${service?.tier?.label ?? "免费体验"}`,
      usage ? `当前今日剩余：${formatCredits(usage.available)} / ${formatCredits(usage.limit)}` : "",
      "期望权益：解锁平衡/高细节模型档位 + 每日 200 积分（1200 积分/月）",
    ]
      .filter(Boolean)
      .join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopiedUpgrade(true);
      setCopyFeedback("已复制升级申请信息，可直接发给内测管理员开通 Pro 额度。");
      setTimeout(() => setCopiedUpgrade(false), 2500);
    } catch {
      setCopyFeedback("无法自动复制，请截图当前方案信息联系内测管理员开通。");
    }
  };

  if (mode === "local") {
    return (
      <div className="rounded-2xl border border-line bg-gradient-to-b from-white/[0.03] to-transparent p-4 text-xs shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="grid h-7 w-7 place-items-center rounded-lg border border-line bg-well text-ink-2">
              <ShieldCheck className="h-3.5 w-3.5 text-jade" />
            </span>
            <div>
              <p className="text-[13px] font-semibold text-ink">本机隐私模式</p>
              <p className="text-[11px] text-muted">零上传 · 零积分消耗</p>
            </div>
          </div>
          <span className="rounded-full border border-jade/25 bg-jade/[0.08] px-2.5 py-0.5 font-mono text-[10.5px] font-medium text-jade">
            0 积分
          </span>
        </div>
        <div className="mt-3.5 flex flex-wrap gap-1.5">
          {LOCAL_CAPABILITIES.map((cap) => (
            <span
              key={cap}
              className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-well/90 px-2.5 py-1 text-[11px] text-ink-2"
            >
              <span className="h-1 w-1 rounded-full bg-jade/80" />
              {cap}
            </span>
          ))}
        </div>
        <p className="mt-3 text-[11px] leading-5 text-muted">
          需要 AI 换背景、风格迁移或从零生图时，切回上方「智能选择」即可无缝启用云端模型。
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4 text-xs">
      {/* Section 1: Quality Tier Picker */}
      <div>
        <div className="mb-2.5 flex items-center justify-between">
          <h3 className="text-[11px] font-medium tracking-wider text-muted uppercase">
            生成档位
          </h3>
          {service?.tier && (
            <span className="inline-flex items-center gap-1 rounded-full border border-line bg-well px-2.5 py-0.5 text-[10.5px] font-medium text-ink-2">
              <span className="h-1.5 w-1.5 rounded-full bg-accent-bright" />
              {service.tier.label}
            </span>
          )}
        </div>

        <div className="grid grid-cols-3 gap-2.5">
          {(Object.keys(qualityNames) as Quality[]).map((q) => {
            const locked =
              Boolean(service?.tier) && !service!.tier!.allowedQualities.includes(q);
            const active = q === quality;
            const meta = TIER_META[q];
            const Icon = meta.icon;
            return (
              <button
                key={q}
                type="button"
                disabled={locked}
                aria-pressed={active}
                title={locked ? `需升级订阅后解锁「${qualityNames[q]}」档位` : undefined}
                onClick={() => onChange(q)}
                className={cn(
                  "group relative flex flex-col justify-between overflow-hidden rounded-2xl border p-3.5 text-left transition-all duration-200",
                  "disabled:cursor-not-allowed disabled:opacity-45",
                  active
                    ? "border-white/28 bg-gradient-to-b from-white/[0.09] to-white/[0.025] text-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_8px_24px_-12px_rgba(0,0,0,0.7)]"
                    : "border-line bg-well/80 text-ink-2 hover:border-line-strong hover:bg-surface-2/60 hover:text-ink",
                )}
              >
                {/* Top row: Icon + Check/Lock */}
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={cn(
                      "grid h-7 w-7 place-items-center rounded-lg border transition-colors",
                      active
                        ? "border-white/15 bg-white/[0.08] text-ink"
                        : "border-line bg-surface/60 text-muted group-hover:text-ink-2",
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </span>
                  {locked ? (
                    <Lock className="h-3.5 w-3.5 shrink-0 text-muted" />
                  ) : active ? (
                    <span className="grid h-4 w-4 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground shadow-sm">
                      <Check className="h-2.5 w-2.5 stroke-[3]" />
                    </span>
                  ) : (
                    <span className="h-4 w-4 rounded-full border border-line/80 transition-colors group-hover:border-line-strong" />
                  )}
                </div>

                {/* Middle: Title + Hint */}
                <div className="mt-3">
                  <span className="block text-[13.5px] font-semibold tracking-tight text-ink">
                    {qualityNames[q]}
                  </span>
                  <span className="mt-0.5 block text-[11px] leading-4 text-muted">
                    {meta.hint}
                  </span>
                </div>

                {/* Bottom: Precision signal bars + subtle tier label */}
                <div className="mt-3 flex items-center justify-between gap-1 border-t border-white/[0.06] pt-2.5">
                  <span className="flex items-center gap-0.5" aria-hidden="true">
                    {[1, 2, 3].map((level) => (
                      <span
                        key={level}
                        className={cn(
                          "h-1.5 rounded-full transition-all",
                          level === 1 ? "w-2" : level === 2 ? "w-2.5" : "w-3",
                          level <= meta.bars
                            ? active
                              ? "bg-ink"
                              : "bg-ink-2/55"
                            : "bg-white/[0.09]",
                        )}
                      />
                    ))}
                  </span>
                  <span className="font-mono text-[10px] tracking-tight text-muted">
                    {qualityRequiredTierLabel(q)}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {hasLockedQuality && (
          <div className="mt-2.5 rounded-2xl border border-white/15 bg-gradient-to-r from-white/[0.06] to-white/[0.02] px-3.5 py-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 font-semibold text-ink">
                  <Sparkles className="h-3.5 w-3.5 text-ink" />
                  升级 {proTier.label}，解锁全部高阶模型与批量探索
                </p>
                <p className="mt-1 text-[11.5px] leading-5 text-ink-2">
                  每月 {formatCredits(proTier.monthlyUnits)}（每日上限 {formatCredits(proTier.dailyLimit)}），解锁「日常创作 / 细节优先」档位与多方向并发。
                </p>
              </div>
              {upgradeUrl ? (
                <a
                  href={upgradeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-primary px-3 py-1.5 text-[11px] font-medium text-primary-foreground transition hover:opacity-90"
                >
                  立即升级
                  <ExternalLink className="h-3 w-3" />
                </a>
              ) : (
                <Button
                  size="xs"
                  variant="primary"
                  className="shrink-0"
                  onClick={() => setShowUpgradeInfo((v) => !v)}
                >
                  {showUpgradeInfo ? "收起" : "开通 Pro"}
                </Button>
              )}
            </div>
            {showUpgradeInfo && !upgradeUrl && (
              <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-line/70 pt-2.5 text-[11px] text-ink-2">
                <span>
                  {copyFeedback ??
                    "内测期间支持人工秒开 Pro 额度，复制申请信息发送给管理员即可生效。"}
                </span>
                <Button
                  size="xs"
                  variant="secondary"
                  className="shrink-0"
                  onClick={() => void handleCopyUpgradeRequest()}
                >
                  {copiedUpgrade ? (
                    <>
                      <Check className="h-3 w-3" />
                      已复制
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      复制申请信息
                    </>
                  )}
                </Button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Section 2: Active Task Routing */}
      <section className="overflow-hidden rounded-2xl border border-line bg-well/75 shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
        <div className="flex items-center justify-between gap-2 px-3.5 py-3">
          <div className="flex items-center gap-2">
            <h3 className="text-[12.5px] font-semibold text-ink">
              {routeKeys.length ? "自动模型调度" : "当前使用本机处理"}
            </h3>
            {routeKeys.length > 0 && (
              <span className="rounded-md bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-ink-2 tabular-nums">
                {routeKeys.length} 项能力
              </span>
            )}
          </div>
          <Button
            variant="ghost"
            size="xs"
            className="h-6 px-2 text-[11px] text-muted hover:text-ink"
            onClick={() => void handleRefresh()}
          >
            <RefreshCw className={cn("h-3 w-3 transition-transform", refreshing && "animate-spin")} />
            刷新
          </Button>
        </div>

        {routeKeys.length > 0 ? (
          <>
            <div className="flex flex-wrap gap-1.5 px-3.5 pb-3">
              {routeKeys.map((task) => (
                <span
                  key={task}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.07] bg-surface/70 px-2.5 py-1 text-[11px] text-ink-2"
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-jade/85" />
                  {taskNames[task]}
                </span>
              ))}
            </div>

            <div className="border-t border-line/70">
              <button
                type="button"
                onClick={() => setShowRoutes((v) => !v)}
                className="flex w-full items-center justify-between px-3.5 py-2.5 text-[11.5px] text-ink-2 transition hover:bg-white/[0.03] hover:text-ink"
              >
                <span>查看模型与计费明细</span>
                <ChevronDown
                  className={cn(
                    "h-3.5 w-3.5 text-muted transition-transform duration-200",
                    showRoutes && "rotate-180 text-ink",
                  )}
                />
              </button>

              {showRoutes && (
                <div className="divide-y divide-line/60 border-t border-line/60 bg-canvas/35 px-3.5">
                  {routeKeys.map((task) => {
                    const offer = routes[task]!;
                    return (
                      <div
                        key={task}
                        className="flex items-center justify-between gap-3 py-2.5 text-[11.5px]"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-ink">{taskNames[task]}</span>
                            <span className="text-[10.5px] text-muted">{offer.provider}</span>
                          </div>
                          <p className="mt-0.5 truncate font-mono text-[10.5px] text-muted" title={offer.model}>
                            {offer.model}
                            {offer.backup ? ` · 备用 ${offer.backup}` : ""}
                          </p>
                        </div>
                        <Badge variant="secondary" className="shrink-0 font-mono text-[10.5px] tabular-nums">
                          {task === "plan" || task === "vision"
                            ? service?.agentPlan && quality !== "fast"
                              ? `${offer.units}–${offer.units * 3} 积分/次`
                              : `最多 ${formatCredits(offer.units)}/次`
                            : `最多 ${formatCredits(offer.units)}/张`}
                        </Badge>
                      </div>
                    );
                  })}
                  <p className="py-2 text-[10.5px] text-muted">
                    不同档位可能复用同一底层模型；每次云端发送前都会弹窗确认预计积分。
                  </p>
                </div>
              )}
            </div>
          </>
        ) : (
          <p className="px-3.5 pb-3.5 leading-5 text-ink-2">
            {error ??
              (service
                ? "此偏好下暂未接入云端模型。可继续排版、调色、抠图和导出，接入后按此偏好选模。"
                : "正在读取平台能力…")}
          </p>
        )}
      </section>

      {needsCloudAuth(service) && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-amber-500/30 bg-amber-500/[0.08] px-3.5 py-2.5 text-[11.5px] leading-5 text-amber-200">
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
          <span>
            当前环境开启了云端登录保护：请先点击右上角「登录」后再发起云端生成，本机排版与混搭仍可免登录使用。
          </span>
        </div>
      )}

      {/* Section 3: Credits & Protection Strip */}
      {usage && service?.maxTask !== 0 && (
        <section className="overflow-hidden rounded-2xl border border-line bg-gradient-to-br from-well/90 to-surface/60 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
          <div className="px-3.5 py-3">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <span className="text-[10.5px] font-medium tracking-wider text-muted uppercase">
                  {unlimited ? "账号权益" : "今日剩余积分"}
                </span>
                <div className="mt-0.5 flex items-baseline gap-2">
                  {unlimited ? (
                    <span className="inline-flex items-center gap-1.5 text-[15px] font-semibold tracking-tight text-jade">
                      <InfinityIcon className="h-4 w-4" />
                      无限积分
                    </span>
                  ) : (
                    <>
                      <span className="font-mono text-[17px] font-semibold tracking-tight text-jade tabular-nums">
                        {usage.available}
                      </span>
                      <span className="font-mono text-[11.5px] text-muted tabular-nums">
                        / {usage.limit} 积分
                      </span>
                      {usage.held > 0 && (
                        <span className="rounded-md bg-white/[0.06] px-1.5 py-0.5 text-[10px] text-ink-2">
                          已预留 {formatCredits(usage.held)}
                        </span>
                      )}
                    </>
                  )}
                </div>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1 text-[10.5px] text-muted">
                <span className="inline-flex items-center gap-1 text-ink-2">
                  <ShieldCheck className="h-3 w-3 text-jade/85" />
                  失败自动退回
                </span>
                <span>草稿仅存本机</span>
              </div>
            </div>

            {!unlimited && (
              <div className="mt-2.5">
                <div className="h-1 w-full overflow-hidden rounded-full bg-white/[0.07]">
                  <div
                    className="h-full rounded-full bg-jade/80 transition-all duration-300"
                    style={{ width: `${usagePct}%` }}
                  />
                </div>
                <p className="mt-1.5 text-[10.5px] text-muted">
                  单次上限 {formatCredits(service?.maxTask ?? 0)} · 每日北京时间零点重置
                </p>
              </div>
            )}
          </div>

          {usage.recent.length > 0 && (
            <div className="border-t border-line/70">
              <button
                type="button"
                onClick={() => setShowRecent((v) => !v)}
                className="flex w-full items-center justify-between px-3.5 py-2 text-[11.5px] text-ink-2 transition hover:bg-white/[0.03] hover:text-ink"
              >
                <span>今日最近消耗（{usage.recent.length}）</span>
                <ChevronDown
                  className={cn(
                    "h-3.5 w-3.5 text-muted transition-transform duration-200",
                    showRecent && "rotate-180 text-ink",
                  )}
                />
              </button>
              {showRecent && (
                <div className="divide-y divide-line/50 border-t border-line/60 bg-canvas/35 px-3.5">
                  {usage.recent.map((r) => (
                    <div key={r.id} className="flex items-center gap-2.5 py-2 text-[11px] text-ink-2">
                      <span className="shrink-0 font-medium text-ink">
                        {taskNames[r.task]}
                      </span>
                      <span className="shrink-0 text-[10.5px] text-muted">
                        {states[r.status] ?? r.status}
                      </span>
                      <span className="min-w-0 flex-1 truncate font-mono text-[10.5px] text-muted" title={r.model}>
                        {r.backup ? "备用 · " : ""}
                        {r.model}
                      </span>
                      <span className="shrink-0 font-mono text-[10.5px] text-ink tabular-nums">
                        {formatCredits(r.units)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
