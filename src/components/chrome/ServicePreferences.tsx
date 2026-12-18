import {
  formatCredits,
  isUnlimitedCredits,
  needsCloudAuth,
  qualityNames,
  taskNames,
  type Quality,
  type ServiceMode,
} from "@core/platform.ts";
import { SUBSCRIPTION_TIERS } from "@core/subscriptions.ts";
import {
  Check,
  ChevronDown,
  CircleCheck,
  Copy,
  ExternalLink,
  Lock,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/index.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";

export const TIER_META = {
  fast: { name: "快速预览", hint: "快速验证想法", label: "草稿", lines: 6 },
  balanced: { name: "日常创作", hint: "兼顾质量与速度", label: "均衡", lines: 13 },
  high: { name: "细节优先", hint: "适合定稿精修", label: "精细", lines: 24 },
} satisfies Record<Quality, { name: string; hint: string; label: string; lines: number }>;

// The same curve gains more contours as the level of detail increases.
function Contours({ lines }: { lines: number }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 150 100"
      fill="none"
      stroke="currentColor"
      strokeWidth="0.85"
      className="pointer-events-none absolute right-0 bottom-0 w-[54%] max-w-[142px] text-muted opacity-55 transition group-aria-pressed:text-jade group-aria-pressed:opacity-85 max-sm:w-28 max-sm:translate-y-9 motion-safe:duration-300 motion-safe:group-hover:scale-105 origin-bottom-right mask-l-from-80%"
    >
      {Array.from({ length: lines }, (_, i) => {
        const t = i / (lines - 1);
        return (
          <path
            key={i}
            d={`M-12 126 C35 ${104 - t * 78} 58 ${101 + t * 10} ${95 + 28 * t} ${48 + t * 32} S145 ${9 + t * 45} 185 ${24 + t * 50}`}
          />
        );
      })}
    </svg>
  );
}

export function ServicePreferences({
  mode,
  quality,
  onChange,
}: {
  mode: ServiceMode;
  quality: Quality;
  onChange: (q: Quality) => void;
}) {
  const tier = useCanvasStore((s) => s.service?.tier);
  const qualities = Object.keys(qualityNames) as Quality[];
  const hasLockedQuality = tier && qualities.some((q) => !tier.allowedQualities.includes(q));

  if (mode === "local") {
    return (
      <section className="relative mt-6 overflow-hidden rounded-[14px] border border-line bg-well p-5 sm:mt-10 sm:min-h-[305px] sm:p-[27px]">
        <ShieldCheck size={34} strokeWidth={1.5} className="text-jade" />
        <h3 className="mt-5 text-xl font-medium sm:text-2xl">本机隐私模式</h3>
        <p className="mt-5 text-sm leading-7 text-ink-2 sm:text-[17px] sm:leading-8">
          图片、文案和项目保存在当前浏览器。
          <br />
          可以继续拆解参考图、提取配色、排版和导出。
        </p>
        <p className="mt-6 text-[13px] text-muted sm:mt-9 sm:text-[15px]">
          AI 生图和云端风格迁移需要切回智能选择。
        </p>
        <div className="absolute right-0 bottom-0 hidden opacity-60 sm:block sm:w-[45%] sm:[&>svg]:max-w-none">
          <Contours lines={18} />
        </div>
      </section>
    );
  }

  return (
    <>
      <CreditSummary quality={quality} />
      <section className="mt-6 sm:mt-8">
        <div className="mb-3 flex h-10 items-center justify-between gap-2 sm:mb-4">
          <h3 className="flex items-center gap-2 font-medium sm:gap-2.5 sm:text-[18px]">
            <SlidersHorizontal size={18} strokeWidth={1.6} />
            生成画质
          </h3>
          <span className="text-xs text-muted sm:text-[13px]">平台自动调度最优生图效果</span>
        </div>
        <div className="grid gap-2 sm:grid-cols-3 sm:gap-3.5" role="group" aria-label="生成偏好">
          {qualities.map((q) => {
            const locked = tier && !tier.allowedQualities.includes(q);
            const meta = TIER_META[q];
            return (
              <button
                key={q}
                type="button"
                disabled={locked}
                aria-pressed={q === quality}
                title={locked ? `升级订阅后解锁「${meta.name}」` : undefined}
                onClick={() => onChange(q)}
                className="group relative flex flex-col overflow-hidden rounded-[14px] border border-line bg-well px-4 py-3 text-left enabled:hover:border-ink-2 enabled:hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-60 aria-pressed:border-ink aria-pressed:bg-surface-2 sm:min-h-[136px] sm:px-[17px] sm:py-[18px]"
              >
                <span className="flex w-full items-center gap-3">
                  <span className="font-medium sm:text-[19px]">{meta.name}</span>
                  <span className="text-xs text-muted sm:hidden">{meta.label}</span>
                  {locked ? (
                    <Lock size={16} className="ml-auto text-muted" />
                  ) : (
                    q === quality && <CircleCheck size={18} className="ml-auto text-jade" />
                  )}
                </span>
                <span className="mt-1 text-[13px] leading-5 text-ink-2 sm:mt-5">{meta.hint}</span>
                <span className="mt-2.5 hidden text-xs font-medium text-muted sm:block">
                  {meta.label}
                </span>
                <Contours lines={meta.lines} />
              </button>
            );
          })}
        </div>
        {hasLockedQuality && <UpgradeInfo />}
      </section>
    </>
  );
}

const states: Record<string, string> = {
  ready: "完成",
  running: "预留中",
  partial: "部分完成",
  failed: "未完成",
  unknown: "已释放",
  cancelled: "已取消",
};

function CreditSummary({ quality }: { quality: Quality }) {
  const service = useCanvasStore((s) => s.service);
  const error = useCanvasStore((s) => s.serviceError);
  const refresh = useCanvasStore((s) => s.refreshPlatform);
  const [refreshing, setRefreshing] = useState(false);

  // Workspace settings can open before the canvas has loaded platform capabilities.
  useEffect(() => {
    if (!service && !error) void refresh();
  }, [service, error, refresh]);

  const usage = service?.maxTask ? service.usage : undefined;
  const unlimited = isUnlimitedCredits(usage?.available);
  const available =
    usage && usage.limit > 0
      ? Math.min(100, Math.max(0, (usage.available / usage.limit) * 100))
      : 0;
  const hasRoutes = Object.keys(service?.catalog[quality] ?? {}).length > 0;
  const status =
    error ??
    (!service
      ? "正在读取积分余额…"
      : needsCloudAuth(service)
        ? "登录后即可使用积分进行高清 AI 生成。"
        : !hasRoutes
          ? "当前画布基础排版、取色与导出免费使用，AI 生成服务即将就绪。"
          : "基础排版、取色与导出 0 积分；AI 生成前会先展示消耗，失败自动退还。");

  const upgradeUrl = (
    import.meta as ImportMeta & { env?: Record<string, string | undefined> }
  ).env?.VITE_UPGRADE_URL?.trim();
  const [showTopUp, setShowTopUp] = useState(false);
  const [copiedTopUp, setCopiedTopUp] = useState(false);

  const handleCopyTopUp = async () => {
    const text = [
      "Formo 积分充值申请",
      `当前方案：${service?.tier?.label ?? "免费体验"}`,
      usage
        ? `当前剩余积分：${unlimited ? "无限" : `${usage.available} / ${usage.limit}`}`
        : "",
    ]
      .filter(Boolean)
      .join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopiedTopUp(true);
      setTimeout(() => setCopiedTopUp(false), 2500);
    } catch {
      setCopiedTopUp(false);
    }
  };

  return (
    <section className="rounded-[14px] border border-line bg-well px-4 py-4 text-sm sm:px-5">
      <div className="flex flex-wrap items-center justify-between gap-2 font-medium">
        <div className="flex items-center gap-2.5">
          <h3 className="text-[16px] sm:text-[18px]">我的积分</h3>
          {usage && (
            <span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-xs tabular-nums text-ink">
              {unlimited ? "无限积分" : `剩余 ${usage.available} / ${usage.limit}`}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            variant="ghost"
            size="icon-xs"
            disabled={refreshing}
            aria-label="刷新服务与积分"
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
          {upgradeUrl ? (
            <Button asChild variant="primary" size="xs">
              <a href={upgradeUrl} target="_blank" rel="noopener noreferrer">
                充值积分 <ExternalLink size={12} />
              </a>
            </Button>
          ) : (
            <Button
              variant="primary"
              size="xs"
              aria-expanded={showTopUp}
              onClick={() => setShowTopUp((v) => !v)}
            >
              {showTopUp ? "收起" : "充值积分"}
            </Button>
          )}
        </div>
      </div>
      {usage && !unlimited && (
        <div
          role="meter"
          aria-label="剩余积分比例"
          aria-valuenow={Math.round(available)}
          aria-valuemin={0}
          aria-valuemax={100}
          className="my-3.5 h-1.5 overflow-hidden rounded-full bg-line-strong"
        >
          <div
            className="h-full rounded-full bg-ink motion-safe:transition-[width]"
            style={{ width: `${available}%` }}
          />
        </div>
      )}
      <p role="status" className="mt-2.5 text-[13px] leading-5 text-ink-2">
        {status}
        {usage && usage.held > 0 && ` 已预留 ${formatCredits(usage.held)}。`}
      </p>
      {showTopUp && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-line bg-surface p-3 text-xs text-ink-2">
          <p className="min-w-36 flex-1 leading-5">
            内测期间支持按需充值积分包或开通 Pro 额度，复制申请信息发送给管理员即可到账。
          </p>
          <Button size="xs" onClick={() => void handleCopyTopUp()}>
            {copiedTopUp ? <Check size={12} /> : <Copy size={12} />}
            {copiedTopUp ? "已复制" : "复制充值信息"}
          </Button>
        </div>
      )}
      {usage && usage.recent.length > 0 && (
        <details className="group mt-3 text-xs">
          <summary className="flex cursor-pointer items-center gap-1 text-ink-2 hover:text-ink">
            今日最近消耗（{usage.recent.length}）
            <ChevronDown size={14} className="group-open:rotate-180" />
          </summary>
          <ul className="mt-2 divide-y divide-line">
            {usage.recent.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-2 py-2">
                <div className="flex items-center gap-2">
                  <span>{taskNames[r.task]}</span>
                  <span className="text-muted">{states[r.status] ?? r.status}</span>
                </div>
                <span className="tabular-nums">{formatCredits(r.units)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

function UpgradeInfo() {
  const service = useCanvasStore((s) => s.service);
  const usage = service?.usage;
  const [showUpgradeInfo, setShowUpgradeInfo] = useState(false);
  const [copiedUpgrade, setCopiedUpgrade] = useState(false);
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);
  const upgradeUrl = (
    import.meta as ImportMeta & { env?: Record<string, string | undefined> }
  ).env?.VITE_UPGRADE_URL?.trim();
  const proTier = SUBSCRIPTION_TIERS.pro;
  const handleCopyUpgradeRequest = async () => {
    const text = [
      "Formo Pro 专业版开通 / 额度升级申请",
      `当前方案：${service?.tier?.label ?? "免费体验"}`,
      usage
        ? `当前今日剩余：${formatCredits(usage.available)} / ${formatCredits(usage.limit)}`
        : "",
      `期望权益：解锁日常创作、细节优先档位，每日 ${formatCredits(proTier.dailyLimit)}（每月 ${formatCredits(proTier.monthlyUnits)}）`,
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

  return (
    <div className="mt-3 text-xs">
      <div className="flex items-center justify-between gap-2 text-ink-2">
        <span>{service?.tier?.label} · 升级 Pro 解锁日常创作、细节优先与批量探索</span>
        {upgradeUrl ? (
          <Button asChild size="xs">
            <a href={upgradeUrl} target="_blank" rel="noopener noreferrer">
              立即升级 <ExternalLink size={12} />
            </a>
          </Button>
        ) : (
          <Button
            size="xs"
            aria-expanded={showUpgradeInfo}
            onClick={() => setShowUpgradeInfo((v) => !v)}
          >
            {showUpgradeInfo ? "收起" : "开通 Pro"}
          </Button>
        )}
      </div>
      {showUpgradeInfo && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-well p-3 text-ink-2">
          <p className="min-w-36 flex-1 leading-5" role="status">
            {copyFeedback ??
              `每月 ${formatCredits(proTier.monthlyUnits)}，每日上限 ${formatCredits(proTier.dailyLimit)}。将申请信息发给管理员开通。`}
          </p>
          <Button size="xs" onClick={() => void handleCopyUpgradeRequest()}>
            {copiedUpgrade ? <Check size={12} /> : <Copy size={12} />}
            {copiedUpgrade ? "已复制" : "复制申请信息"}
          </Button>
        </div>
      )}
    </div>
  );
}
