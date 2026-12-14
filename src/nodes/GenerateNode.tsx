import {
  AlertTriangle,
  ArrowUpRight,
  BookmarkPlus,
  CheckCircle2,
  Cpu,
  GitBranch,
  Loader2,
  Pencil,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { memo, useMemo, useState } from "react";
import { CompareButton } from "@/components/chrome/CanvasPanels.tsx";
import { sameDirection } from "@core/directions.ts";
import { collectUpstreamNodes } from "@/store/graphHelpers.ts";
import { NODE_META } from "@core/graph.ts";
import { renderArtworkSvg, type VisualTarget } from "@core/posterSvg.ts";
import type { DirectionItem } from "@core/types.ts";
import { VersionList, QualityNote } from "@/components/nodes/VersionList.tsx";
import { NodeFrame } from "@/nodes/NodeFrame.tsx";
import type { AlteraNodeProps } from "@/nodes/types.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";

const RATIOS = ["3:4", "1:1", "16:9", "9:16"];
const VISUAL_TARGETS: Array<{ id: VisualTarget; label: string }> = [
  { id: "auto", label: "自动" },
  { id: "subject", label: "仅主体" },
  { id: "background", label: "仅背景" },
  { id: "both", label: "整体" },
];

const DirectionTile = memo(function DirectionTile({
  nodeId,
  dir,
  idx,
  isBorrow,
  isKeep,
  parentSelected,
}: {
  nodeId: number;
  dir: DirectionItem;
  idx: number;
  isBorrow: boolean;
  isKeep: boolean;
  parentSelected: boolean;
}) {
  const openImageEdit = useCanvasStore((s) => s.openImageEdit);
  const exportNodeImage = useCanvasStore((s) => s.exportNodeImage);
  const setMixSelection = useCanvasStore((s) => s.setMixSelection);
  const branchDirection = useCanvasStore((s) => s.branchDirection);
  const adoptToEdit = useCanvasStore((s) => s.adoptToEdit);
  const retryDirectionSlot = useCanvasStore((s) => s.retryDirectionSlot);
  const promoteDirectionToAsset = useCanvasStore((s) => s.promoteDirectionToAsset);
  const inlineEditDirectionTitle = useCanvasStore((s) => s.inlineEditDirectionTitle);

  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(dir.artwork.title);

  const commitTitle = () => {
    setEditingTitle(false);
    if (titleDraft.trim() && titleDraft.trim() !== dir.artwork.title) {
      inlineEditDirectionTitle(nodeId, idx, titleDraft);
    } else {
      setTitleDraft(dir.artwork.title);
    }
  };

  return (
    <div className="group/tile flex min-w-0 flex-col rounded-xl border border-line/80 bg-well/50 p-2 transition hover:border-line-strong">
      <div
        onClick={(e) => {
          e.stopPropagation();
          adoptToEdit(nodeId, idx);
        }}
        title="点击采用这版进入局部编辑"
        className="nodrag nopan relative cursor-pointer overflow-hidden rounded-lg border border-line transition hover:border-accent-bright"
      >
        <span className="pointer-events-none absolute top-1.5 left-1.5 z-10 rounded-md bg-black/65 px-1.5 py-0.5 text-[10px] font-semibold text-white backdrop-blur-sm">
          {dir.label} · v{dir.version ?? 1}
        </span>
        <div
          dangerouslySetInnerHTML={{
            __html: renderArtworkSvg(dir.artwork, null, `gen-${nodeId}-${idx}`).replace(
              "<svg ",
              '<svg style="width:100%;height:auto;display:block" ',
            ),
          }}
        />
      </div>

      <div className="mt-2 flex items-center justify-between gap-1 px-0.5">
        {editingTitle ? (
          <input
            autoFocus
            value={titleDraft}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => setTitleDraft(e.target.value)}
            onBlur={commitTitle}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitTitle();
              if (e.key === "Escape") {
                setTitleDraft(dir.artwork.title);
                setEditingTitle(false);
              }
            }}
            className="nodrag nopan w-full rounded border border-accent-bright bg-surface px-1.5 py-0.5 text-[11.5px] font-medium text-ink focus:outline-none"
          />
        ) : (
          <span
            onDoubleClick={(e) => {
              e.stopPropagation();
              if (dir.artwork.mode === "visual") return;
              setTitleDraft(dir.artwork.title);
              setEditingTitle(true);
            }}
            title="双击可就地微调标题"
            className="concept nodrag nopan truncate text-[11.5px] font-medium text-ink transition hover:text-accent-bright"
          >
            {dir.concept}
          </span>
        )}
        <div className="nodrag nopan flex shrink-0 items-center gap-0.5 opacity-0 transition group-hover/tile:opacity-100 focus-within:opacity-100">
          <button
            type="button"
            className="px-1 text-[10px] text-ink-2"
            title={"复制方向 " + dir.label + " 的 SVG"}
            onClick={(e) => {
              e.stopPropagation();
              void exportNodeImage(nodeId, "copy", idx);
            }}
          >
            SVG
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              promoteDirectionToAsset(nodeId, idx);
            }}
            title="转为新参考图继续迭代"
            className="rounded p-0.5 text-muted transition hover:bg-surface-2 hover:text-jade"
          >
            <ArrowUpRight className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              void retryDirectionSlot(nodeId, idx);
            }}
            title="单独换一版（不影响其他方向）"
            className="rounded p-0.5 text-muted transition hover:bg-surface-2 hover:text-accent-bright"
          >
            <RefreshCw className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              adoptToEdit(nodeId, idx);
            }}
            title="进入独立编辑"
            className="rounded p-0.5 text-muted transition hover:bg-surface-2 hover:text-ink"
          >
            <Pencil className="h-3 w-3" />
          </button>
        </div>
      </div>
      <p className="concept mt-0.5 line-clamp-2 px-0.5 text-[10.5px] leading-snug text-muted">
        {dir.rationale}
      </p>

      {dir.artwork.image && (
        <button
          type="button"
          className="nodrag nopan mt-1 rounded-md bg-accent/10 py-1 text-[11px] text-accent-bright hover:bg-accent/20"
          onClick={(e) => {
            e.stopPropagation();
            openImageEdit(nodeId, "", dir.id);
          }}
        >
          {dir.artwork.mode === "visual" ? "精准修图" : "精修主图"}
        </button>
      )}
      <QualityNote report={dir.artwork.quality} />
      {dir.error && (
        <p role="alert" className="text-xs text-rose-400">
          {dir.error} · 可单独重试
        </p>
      )}
      {/* Per-direction mix/branch buttons */}
      <div
        className={`nodrag nopan mt-2 flex gap-1 transition-opacity duration-150 ${
          parentSelected ? "opacity-100" : "opacity-0 group-hover/tile:opacity-100"
        }`}
      >
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setMixSelection(nodeId, "borrow", idx);
          }}
          className={`flex-1 rounded-md border px-1.5 py-0.5 text-[10.5px] font-medium transition ${
            isBorrow
              ? "border-accent-bright/60 bg-accent/20 text-accent-bright"
              : "border-line bg-surface-2 text-muted hover:text-ink"
          }`}
        >
          {isBorrow ? "✓" : ""}借配色
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setMixSelection(nodeId, "keep", idx);
          }}
          className={`flex-1 rounded-md border px-1.5 py-0.5 text-[10.5px] font-medium transition ${
            isKeep
              ? "border-accent-bright/60 bg-accent/20 text-accent-bright"
              : "border-line bg-surface-2 text-muted hover:text-ink"
          }`}
        >
          {isKeep ? "✓" : ""}留版式
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            branchDirection(nodeId, idx);
          }}
          className="inline-flex flex-1 items-center justify-center gap-0.5 rounded-md border border-cyan-500/30 bg-cyan-500/10 px-1.5 py-0.5 text-[10.5px] font-medium text-cyan-400 transition hover:bg-cyan-500/20"
          title="保留原方向，创建子分支继续发散"
        >
          <GitBranch className="h-2.5 w-2.5" />
          发散
        </button>
      </div>
    </div>
  );
});

export const GenerateNode = memo(function GenerateNode({ data, selected }: AlteraNodeProps) {
  const { node } = data;
  const nodes = useCanvasStore((s) => s.nodes);
  const edges = useCanvasStore((s) => s.edges);
  const runExplore = useCanvasStore((s) => s.runExplore);
  const adoptToEdit = useCanvasStore((s) => s.adoptToEdit);
  const updateGenerateConstraint = useCanvasStore((s) => s.updateGenerateConstraint);
  const saveCurrentAsTechnique = useCanvasStore((s) => s.saveCurrentAsTechnique);
  const crossMix = useCanvasStore((s) => s.crossMix);
  const setSettingsOpen = useCanvasStore((s) => s.setSettingsOpen);

  const imageModel = useCanvasStore(
    (s) =>
      s.aiConfig.enabled &&
      (s.aiConfig.imageModel || s.aiConfig.textImageModel || s.aiConfig.maskModel),
  );
  const [gray, setGray] = useState(false);
  const curRatio = node.ratio || (node.mode === "visual" ? "1:1" : "3:4");
  const curMode = node.mode || "poster";
  const curTarget: VisualTarget = node.visualTarget || "auto";

  // Show exact connected upstream data sources transparently on the card
  const connectedSources = useMemo(() => {
    return collectUpstreamNodes(nodes, edges, node.id).map((src) => {
      const meta = NODE_META[src.kind];
      const detail =
        src.kind === "brief"
          ? src.title
          : src.kind === "asset"
            ? (src.role || "只作参考") + " · " + (src.name || "图片")
            : src.name;
      return { id: src.id, label: meta.label, color: meta.color, detail: detail || meta.label };
    });
  }, [nodes, edges, node.id]);

  const toolbarActions = (
    <>
      <button
        type="button"
        disabled={node.status === "running"}
        onClick={() => void runExplore(node.id)}
        className="inline-flex items-center gap-1 rounded-lg bg-accent/20 px-2 py-1 text-accent-bright transition hover:bg-accent/30"
      >
        <Sparkles className="h-3 w-3" />
        结合灵感生成
        {imageModel && curMode === "visual"
          ? ` · ${node.directionCount || node.directions?.length || 3} 张`
          : ""}
      </button>
      {(node.directions?.length ?? 0) > 0 && (
        <button
          type="button"
          onClick={() => adoptToEdit(node.id)}
          className="inline-flex items-center gap-1 rounded-lg bg-accent px-2 py-1 text-white transition hover:bg-accent-bright"
        >
          {crossMix.layout || crossMix.color
            ? "确认组合"
            : node.directions?.length === 1
              ? "进入编辑"
              : "预览组合"}
        </button>
      )}
      <span className="mx-0.5 h-3.5 w-px bg-line-strong" />
      <div className="flex items-center gap-0.5 rounded-lg bg-well p-0.5">
        <button
          type="button"
          onClick={() => updateGenerateConstraint(node.id, { mode: "visual", ratio: "1:1" })}
          className={`rounded-md px-2 py-0.5 text-[10.5px] font-medium transition ${
            curMode === "visual" ? "bg-accent/25 text-accent-bright" : "text-muted hover:text-ink"
          }`}
        >
          纯视觉/图标
        </button>
        <button
          type="button"
          onClick={() => updateGenerateConstraint(node.id, { mode: "poster", ratio: "3:4" })}
          className={`rounded-md px-2 py-0.5 text-[10.5px] font-medium transition ${
            curMode === "poster" ? "bg-accent/25 text-accent-bright" : "text-muted hover:text-ink"
          }`}
        >
          版式海报
        </button>
      </div>
      {curMode === "visual" && (
        <>
          <span className="mx-0.5 h-3.5 w-px bg-line-strong" />
          <div className="flex items-center gap-0.5 rounded-lg bg-well p-0.5">
            {VISUAL_TARGETS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => updateGenerateConstraint(node.id, { visualTarget: t.id })}
                className={`rounded-md px-1.5 py-0.5 text-[10.5px] font-medium transition ${
                  curTarget === t.id ? "bg-jade/20 text-jade" : "text-muted hover:text-ink"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </>
      )}
      <span className="mx-0.5 h-3.5 w-px bg-line-strong" />
      <div className="flex items-center gap-0.5">
        {RATIOS.map((r) => (
          <button
            key={r}
            type="button"
            onClick={() =>
              updateGenerateConstraint(node.id, {
                ratio: r,
                ...(curMode === "visual"
                  ? { frameMode: node.frameMode === "extend" ? "extend" : "crop" }
                  : {}),
              })
            }
            className={`rounded-md px-1.5 py-0.5 text-[10.5px] transition ${
              curRatio === r && !(curMode === "visual" && node.frameMode === "original")
                ? "bg-fill-selected font-semibold text-ink"
                : "text-muted hover:bg-surface-2 hover:text-ink"
            }`}
          >
            {r}
          </button>
        ))}
      </div>
      <button
        type="button"
        onClick={() => saveCurrentAsTechnique(node.id)}
        title="存为脱敏技法卡"
        className="inline-flex items-center gap-1 rounded-lg px-1.5 py-1 text-ink-2 transition hover:bg-surface-2 hover:text-ink"
      >
        <BookmarkPlus className="h-3 w-3" />
      </button>
    </>
  );

  return (
    <NodeFrame
      node={node}
      selected={Boolean(selected)}
      subtitle={`${curMode === "visual" ? "纯视觉/图标" : "版式海报"} · ${curRatio}`}
      toolbarActions={toolbarActions}
      onQuickExtend={() => adoptToEdit(node.id)}
      quickExtendTitle={node.directions?.length === 1 ? "进入局部编辑" : "组合预览"}
    >
      <div className="relative p-3">
        {/* Full-card Loading Overlay when model/engine is running */}
        {node.status === "running" && (
          <div className="nodrag nopan absolute inset-0 z-20 flex flex-col items-center justify-center gap-2.5 rounded-2xl bg-canvas/80 px-6 text-center backdrop-blur-md">
            <Loader2 className="h-6 w-6 animate-spin text-accent-bright" />
            <div className="text-xs font-semibold text-ink">
              {node.runMessage || "正在调用模型推演方向…"}
            </div>
            <div className="text-[11px] text-muted">
              当前模式：{curMode === "visual" ? "纯视觉/图标（无文字覆盖）" : "版式海报"}
            </div>
          </div>
        )}

        {/* Transparent connected data sources + Mode toggle + Model execution telemetry bar */}
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-well/65 px-2.5 py-1.5 text-[10.5px]">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-muted">输入源：</span>
            {connectedSources.length > 0 ? (
              connectedSources.map((src) => (
                <span
                  key={src.id}
                  className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-1.5 py-0.5 text-ink-2"
                >
                  <span className="h-1.5 w-1.5 rounded-full" style={{ background: src.color }} />
                  <span>
                    {src.label} · {src.detail}
                  </span>
                </span>
              ))
            ) : (
              <span className="text-amber-400">未连接上游节点（请从参考/需求右侧拖线连入）</span>
            )}
          </div>

          <div className="nodrag nopan flex flex-wrap items-center gap-1.5">
            <div className="inline-flex items-center rounded-md border border-line bg-surface p-0.5">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  updateGenerateConstraint(node.id, { mode: "visual", ratio: "1:1" });
                }}
                title="纯视觉/图标模式：画面上不叠加任何海报文字"
                className={`rounded px-1.5 py-0.5 text-[10px] font-medium transition ${
                  curMode === "visual"
                    ? "bg-accent/25 text-accent-bright"
                    : "text-muted hover:text-ink"
                }`}
              >
                纯视觉(无字)
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  updateGenerateConstraint(node.id, { mode: "poster", ratio: "3:4" });
                }}
                title="版式海报模式：叠加标题、副标题与按钮排印"
                className={`rounded px-1.5 py-0.5 text-[10px] font-medium transition ${
                  curMode === "poster"
                    ? "bg-accent/25 text-accent-bright"
                    : "text-muted hover:text-ink"
                }`}
              >
                版式海报
              </button>
            </div>

            {curMode === "poster" && (
              <select
                aria-label="排版风格"
                className="rounded-lg border border-line bg-surface px-2 py-1 text-ink-2"
                value={node.typography || "balanced"}
                onChange={(e) =>
                  updateGenerateConstraint(node.id, {
                    typography: e.target.value as typeof node.typography,
                  })
                }
              >
                <option value="balanced">均衡排版</option>
                <option value="display">大标题</option>
                <option value="compact">轻量留白</option>
              </select>
            )}
            {node.directions && node.directions.length > 1 && (
              <CompareButton items={node.directions} />
            )}
            {!!node.directions?.length && (
              <button
                type="button"
                className="rounded-lg border border-line px-2 py-1 text-ink-2 hover:bg-fill-hover"
                aria-pressed={gray}
                onClick={() => setGray(!gray)}
              >
                {gray ? "恢复色彩" : "去色比较"}
              </button>
            )}
            {node.lastRunMeta && (
              <div className="flex items-center gap-1">
                {node.lastRunMeta.engine === "ai" ? (
                  <span
                    title={
                      node.lastRunMeta.error
                        ? `部分告警：${node.lastRunMeta.error}`
                        : `模型：${node.lastRunMeta.model}${node.lastRunMeta.usedImageGen && node.lastRunMeta.imageModel !== node.lastRunMeta.model ? ` + ${node.lastRunMeta.imageModel}` : ""}`
                    }
                    className="inline-flex items-center gap-1 rounded-md border border-jade/35 bg-jade/12 px-1.5 py-0.5 font-medium text-jade"
                  >
                    <CheckCircle2 className="h-3 w-3" />
                    已调用模型 ·{" "}
                    {(node.lastRunMeta.usedImageGen
                      ? node.lastRunMeta.imageModel
                      : node.lastRunMeta.model
                    )
                      ?.split("/")
                      .pop()}
                    {node.lastRunMeta.usedImageGen &&
                    node.lastRunMeta.imageModel !== node.lastRunMeta.model
                      ? " + 生图"
                      : ""}
                    {node.lastRunMeta.latencyMs
                      ? ` (${(node.lastRunMeta.latencyMs / 1000).toFixed(1)}s)`
                      : ""}
                  </span>
                ) : node.lastRunMeta.engine === "fallback" ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSettingsOpen(true);
                    }}
                    title={`${node.lastRunMeta.error || "模型调用失败"}（点击打开模型配置）`}
                    className="inline-flex max-w-[280px] cursor-pointer items-center gap-1 truncate rounded-md border border-rose-500/35 bg-rose-500/12 px-1.5 py-0.5 font-medium text-rose-400 transition hover:bg-rose-500/20"
                  >
                    <AlertTriangle className="h-3 w-3 shrink-0" />
                    <span className="truncate">生成未完成 · 查看设置</span>
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-1.5 py-0.5 text-muted">
                    <Cpu className="h-3 w-3" />
                    {curMode === "visual" ? "本机滤镜预览 · 未生图" : "本地算法（未开启云端模型）"}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {curMode === "visual" &&
          collectUpstreamNodes(nodes, edges, node.id).some(
            (n) => n.kind === "asset" && n.image && ["已有原稿", "作为主图"].includes(n.role || ""),
          ) && (
            <div className="nodrag nopan mb-2 flex items-center gap-1 text-[11px] text-muted">
              主图画幅
              {(["original", "crop", "extend"] as const).map((mode, i) => (
                <button
                  type="button"
                  key={mode}
                  className="rounded-md border border-line px-2 py-1 hover:bg-fill-hover aria-pressed:bg-accent/15 aria-pressed:text-accent-bright"
                  aria-pressed={(node.frameMode ?? "crop") === mode}
                  onClick={() => updateGenerateConstraint(node.id, { frameMode: mode })}
                >
                  {["保留原图", "居中裁切", "AI 扩图"][i]}
                </button>
              ))}
              <span>{node.frameMode === "original" ? "原始比例" : curRatio} · 模型出图</span>
            </div>
          )}
        <VersionList node={node} />
        {node.lastRunMeta?.error && (
          <p role="alert" className="mb-2 break-words text-xs text-rose-400">
            {node.lastRunMeta.error}
            {node.stale && node.directions?.length ? " · 当前显示上次结果" : ""}
          </p>
        )}
        {node.stale && (
          <div className="nodrag nopan mb-2.5 flex items-center justify-between rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-[11px] text-amber-300">
            <span>
              {node.lastRunMeta?.error ? "生成未完成" : "上游参考或需求已更新，历史结果已保留"}
            </span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void runExplore(node.id);
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-amber-500/20 px-2 py-0.5 font-medium text-amber-200 transition hover:bg-amber-500/35"
            >
              <RefreshCw className="h-3 w-3" />
              按新输入重跑
            </button>
          </div>
        )}
        <div
          className={`grid gap-2.5 ${gray ? "grayscale [&_.concept]:invisible" : ""} ${
            (node.directions?.length ?? 0) >= 3 ? "grid-cols-3" : "grid-cols-2"
          }`}
        >
          {(node.directions || []).map((dir, i) => (
            <DirectionTile
              key={dir.id}
              nodeId={node.id}
              dir={dir}
              idx={i}
              isBorrow={sameDirection(crossMix.color, node.id, dir)}
              isKeep={sameDirection(crossMix.layout, node.id, dir)}
              parentSelected={Boolean(selected)}
            />
          ))}
        </div>
        {!node.directions?.length && (
          <div className="grid h-28 place-items-center rounded-xl bg-well text-xs text-muted">
            选中此节点后点击「结合灵感生成」
          </div>
        )}
      </div>
    </NodeFrame>
  );
});
