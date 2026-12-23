import { useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CircleAlert,
  Info,
  Play,
  RefreshCw,
} from "lucide-react";
import {
  runWorkflowPreflight,
  type PreflightIssue,
  type PreflightStep,
} from "@core/workflowPreflight.ts";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/index.ts";
import { openCreditPacks, useCanvasStore } from "@/store/canvasStore.ts";

interface WorkflowPreflightDialogProps {
  entryNodeId: number;
  onClose: () => void;
  onConfirmStart: () => void;
}

const STEP_BADGE: Record<PreflightStep["status"], { label: string; cls: string }> = {
  ready: { label: "就绪", cls: "bg-emerald-500/15 text-emerald-400" },
  reusable: { label: "复用结果", cls: "bg-sky-500/15 text-sky-400" },
  deferred: { label: "稍后执行", cls: "bg-fill-hover text-ink-2" },
  needs_decision: { label: "待决策", cls: "bg-violet-500/15 text-violet-300" },
  blocked: { label: "需处理", cls: "bg-amber-500/15 text-amber-400" },
};

export function WorkflowPreflightDialog({
  entryNodeId,
  onClose,
  onConfirmStart,
}: WorkflowPreflightDialogProps) {
  const nodes = useCanvasStore((s) => s.nodes);
  const edges = useCanvasStore((s) => s.edges);
  const aiConfig = useCanvasStore((s) => s.aiConfig);
  const service = useCanvasStore((s) => s.service);
  const selectNode = useCanvasStore((s) => s.selectNode);
  const refreshPlatform = useCanvasStore((s) => s.refreshPlatform);
  const [branchId, setBranchId] = useState<number | undefined>();
  const [showAssets, setShowAssets] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const report = useMemo(
    () =>
      runWorkflowPreflight({
        nodes,
        edges,
        entryNodeId,
        branchGenerateId: branchId,
        aiConfig,
        service,
      }),
    [nodes, edges, entryNodeId, branchId, aiConfig, service],
  );

  const outboundAssets = useMemo(() => {
    const ids = new Set(report.steps.flatMap((s) => s.outboundAssetIds));
    return nodes.filter((n) => ids.has(n.id) && n.image);
  }, [nodes, report.steps]);

  const handleIssueAction = async (issue: PreflightIssue) => {
    const kind = issue.action?.kind;
    if (!kind) return;
    if (kind === "refresh_quote") {
      setRefreshing(true);
      try {
        await refreshPlatform();
      } finally {
        setRefreshing(false);
      }
      return;
    }
    if (kind === "top_up_credits") {
      onClose();
      openCreditPacks();
      return;
    }
    if (issue.action?.nodeId) {
      selectNode(issue.action.nodeId);
      onClose();
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        overlayClassName="z-[210] bg-canvas/75"
        className="z-[211] max-h-[calc(100dvh-28px)] w-[min(94vw,560px)] rounded-[24px] bg-surface! p-0"
      >
        <DialogHeader className="mb-0 h-14 items-center gap-2 border-b border-line px-5 pb-0">
          <CheckCircle2 size={18} className="text-accent-bright" aria-hidden />
          <DialogTitle className="text-[16px] font-semibold">运行前检查</DialogTitle>
          <span className="ml-auto mr-7 text-xs text-muted">只读检查 · 0 积分</span>
          <DialogDescription className="sr-only">
            检查当前工作流分支的输入素材、执行步骤与积分报价。
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 space-y-4 overflow-y-auto px-5 py-4 text-xs">
          {/* Branch picker when brief connects to multiple explorations */}
          {report.branchOptions && report.branchOptions.length > 1 && (
            <div className="rounded-xl border border-line bg-well/60 p-3">
              <div className="mb-2 font-medium text-ink">选择本次要运行的探索分支</div>
              <div className="flex flex-wrap gap-2">
                {report.branchOptions.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setBranchId(opt.id)}
                    className={`rounded-lg border px-3 py-1.5 text-xs transition ${
                      report.generateId === opt.id
                        ? "border-accent bg-accent/15 text-ink"
                        : "border-line bg-surface text-ink-2 hover:border-line-strong"
                    }`}
                  >
                    {opt.label}
                    {opt.hasDirections ? " · 已有方向" : ""}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Issues list */}
          {report.issues.length > 0 && (
            <div className="space-y-2">
              {report.issues.map((issue, idx) => {
                const isBlocking = issue.severity === "blocking";
                const isDecision = issue.severity === "decision";
                return (
                  <div
                    key={`${issue.code}-${idx}`}
                    className={`flex items-start gap-2.5 rounded-xl border p-3 ${
                      isBlocking
                        ? "border-amber-500/35 bg-amber-500/10"
                        : isDecision
                          ? "border-accent/35 bg-accent/10"
                          : "border-line bg-well/50"
                    }`}
                  >
                    {isBlocking ? (
                      <AlertTriangle size={15} className="mt-0.5 shrink-0 text-amber-400" />
                    ) : isDecision ? (
                      <CircleAlert size={15} className="mt-0.5 shrink-0 text-accent-bright" />
                    ) : (
                      <Info size={15} className="mt-0.5 shrink-0 text-ink-2" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="font-medium text-ink">{issue.title}</div>
                      <p className="mt-0.5 leading-relaxed text-ink-2">{issue.detail}</p>
                      <p className="mt-0.5 text-[11px] text-muted">{issue.impact}</p>
                    </div>
                    {issue.action && (
                      <button
                        type="button"
                        disabled={refreshing && issue.action.kind === "refresh_quote"}
                        onClick={() => void handleIssueAction(issue)}
                        className="shrink-0 rounded-lg border border-line-strong bg-surface px-2.5 py-1 text-[11px] font-medium text-ink transition hover:bg-fill-hover"
                      >
                        {refreshing && issue.action.kind === "refresh_quote" ? (
                          <RefreshCw size={12} className="animate-spin" />
                        ) : (
                          issue.action.label
                        )}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Execution steps */}
          {report.steps.length > 0 && (
            <div className="space-y-2">
              <div className="font-medium text-ink-2">执行顺序与费用范围</div>
              <ol className="space-y-1.5">
                {report.steps.map((step, index) => {
                  const badge = STEP_BADGE[step.status];
                  return (
                    <li
                      key={step.nodeId}
                      className="flex items-center justify-between gap-3 rounded-xl border border-line bg-well/40 px-3 py-2.5"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[11px] text-muted">{index + 1}.</span>
                          <span className="truncate font-medium text-ink">{step.label}</span>
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${badge.cls}`}>
                            {badge.label}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate pl-4 text-[11px] text-ink-2">{step.summary}</p>
                      </div>
                      <span className="shrink-0 text-[11px] font-medium tabular-nums text-ink-2">
                        {step.costNote}
                      </span>
                    </li>
                  );
                })}
              </ol>
            </div>
          )}

          {/* Outbound assets disclosure */}
          {outboundAssets.length > 0 && (
            <div className="rounded-xl border border-line bg-well/40">
              <button
                type="button"
                onClick={() => setShowAssets((v) => !v)}
                className="flex w-full items-center justify-between px-3 py-2 text-xs font-medium text-ink-2 hover:text-ink"
              >
                <span>查看将发送的素材（{outboundAssets.length} 张已连接图片）</span>
                {showAssets ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              </button>
              {showAssets && (
                <div className="grid grid-cols-3 gap-2 border-t border-line p-3">
                  {outboundAssets.map((asset, i) => (
                    <figure key={asset.id} className="space-y-1">
                      <img
                        src={asset.image}
                        alt={asset.name || `素材 ${i + 1}`}
                        className="h-16 w-full rounded-lg border border-line bg-surface object-contain"
                      />
                      <figcaption className="truncate text-center text-[10px] text-muted">
                        图 {i + 1} · {asset.name || `#${asset.id}`}
                      </figcaption>
                    </figure>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Quote summary bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-well/60 px-3.5 py-2.5">
            <div>
              <div className="text-[11px] text-muted">本次预计消耗</div>
              <div className="text-sm font-semibold tabular-nums text-ink">
                {report.quotes.immediateCredits === null
                  ? report.quotes.missingPlatformQuote
                    ? "待刷新报价"
                    : "按自配 API 计费"
                  : report.quotes.immediateCredits === 0
                    ? "0 积分"
                    : `${report.quotes.immediateCredits} 积分`}
                {report.quotes.hasDeferredQuotes && (
                  <span className="ml-2 text-[11px] font-normal text-ink-2">
                    （后续精修选稿后报价）
                  </span>
                )}
              </div>
            </div>
            {report.quotes.availableCredits !== null && (
              <div className="text-right text-[11px] text-ink-2 tabular-nums">
                当前可用{" "}
                <strong className="font-semibold text-ink">
                  {report.quotes.isUnlimited ? "无限" : `${report.quotes.availableCredits} 积分`}
                </strong>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-line px-5 py-3">
          <Button variant="ghost" size="sm" onClick={onClose}>
            取消
          </Button>
          <Button
            variant="primary"
            size="sm"
            disabled={!report.canStart}
            onClick={() => {
              onClose();
              onConfirmStart();
            }}
          >
            <Play size={13} />
            确认并开始探索
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
