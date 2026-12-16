import * as Popover from "@radix-ui/react-popover";
import {
  Check,
  ChevronDown,
  Cpu,
  FileText,
  Image as ImageIcon,
  LayoutGrid,
  Palette,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { selectEdges } from "@/store/graphIndex.ts";
import { type VisualTarget } from "@core/posterSvg.ts";
import type { CanvasNode } from "@core/types.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";
import { explorationBrief } from "@core/briefFacts.ts";
import { createInputSelector, inferExploreMode } from "@/store/graphHelpers.ts";
import { LAYOUT_MAP } from "@/store/initialGraph.ts";
import { EXPLORE_DIMENSIONS } from "./exploreOptions.ts";

const DIVERGENCE_STEPS: {
  id: NonNullable<CanvasNode["divergence"]>;
  label: string;
  idx: number;
}[] = [
  { id: "faithful", label: "忠于参考", idx: 0 },
  { id: "balanced", label: "适度创新", idx: 1 },
  { id: "bold", label: "大胆发散", idx: 2 },
];

const RATIOS = [
  { id: "", label: "自适应" },
  { id: "3:4", label: "3:4" },
  { id: "4:5", label: "4:5" },
  { id: "1:1", label: "1:1" },
  { id: "16:9", label: "16:9" },
  { id: "9:16", label: "9:16" },
];

const VISUAL_TARGETS: Array<{ id: VisualTarget; label: string }> = [
  { id: "auto", label: "自动" },
  { id: "subject", label: "仅主体" },
  { id: "background", label: "仅背景" },
  { id: "both", label: "整体" },
];

export default function ExploreConfig({ node, onClose, onRun }: {
  node: CanvasNode;
  onClose: () => void;
  onRun: () => void;
}) {
  const aiConfig = useCanvasStore((s) => s.aiConfig);
  const updateGenerateConstraint = useCanvasStore((s) => s.updateGenerateConstraint);
  const updateNode = useCanvasStore((s) => s.updateNode);
  const removeEdge = useCanvasStore((s) => s.removeEdge);
  const setSettingsOpen = useCanvasStore((s) => s.setSettingsOpen);
  const showToast = useCanvasStore((s) => s.showToast);
  const [avoidDraft, setAvoidDraft] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState<string | null>(null);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const directions = node.directions || [];
  const hasDirections = directions.length > 0;
  const count = node.directionCount || directions.length || 3;
  const dimension = node.exploreDimension || "smart";
  const divergence = node.divergence || "balanced";
  const divergenceIdx = DIVERGENCE_STEPS.find((s) => s.id === divergence)?.idx ?? 1;
  const inputs = useMemo(() => createInputSelector(node.id), [node.id]);
  const upstream = useCanvasStore(useShallow((s) => inputs(s)));
  const directIncomingEdges = useCanvasStore(useShallow((s) =>
    selectEdges(s.edges).incoming.get(node.id) ?? []));
  const inherited = upstream.find((n) => n.kind === "layout")?.layouts;
  const layouts = node.layouts?.length ? node.layouts : inherited ?? [];
  const briefNode = upstream.find((n) => n.kind === "brief");
  const effectiveMode = inferExploreMode(explorationBrief(briefNode), node);
  const upstreamIcon = (kind: CanvasNode["kind"]) => {
    if (kind === "brief") return FileText;
    if (kind === "style") return LayoutGrid;
    if (kind === "palette") return Palette;
    return ImageIcon;
  };

  return (
    <div className="p-4 text-xs">
      {/* Header: 创意探索 + 高级选项 Popover */}
      <div className="mb-3.5 flex items-center justify-between border-b border-line pb-3">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-[#a594ff]" />
          <span className="text-[14.5px] font-medium text-ink">创意探索</span>
          {hasDirections && (
            <button
              type="button"
              onClick={onClose}
              className="nodrag nopan ml-1 rounded-lg bg-well px-2 py-0.5 text-[11px] text-muted transition hover:text-ink"
            >
              返回结果 ({directions.length})
            </button>
          )}
        </div>

        {!node.branchBase && <Popover.Root open={advancedOpen} onOpenChange={setAdvancedOpen}>
          <Popover.Trigger asChild>
            <button
              type="button"
              title="高级选项"
              aria-label="高级选项"
              className={`nodrag nopan grid h-7 w-7 place-items-center rounded-xl transition ${
                advancedOpen
                  ? "bg-[#8b74ff]/20 text-[#c4b5fd]"
                  : "text-muted hover:bg-fill-hover hover:text-ink"
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              sideOffset={8}
              align="end"
              className="altera-glass z-50 max-h-[var(--radix-popover-content-available-height)] w-[276px] overflow-y-auto rounded-[20px] border border-line p-4 text-xs text-ink"
            >
              <div className="mb-3 flex items-center justify-between border-b border-line pb-2.5">
                <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-ink">
                  <SlidersHorizontal className="h-3.5 w-3.5 text-accent-bright" />
                  高级选项
                </span>
                <button
                  type="button"
                  onClick={() => setAdvancedOpen(false)}
                  className="grid h-6 w-6 place-items-center rounded-lg text-muted hover:bg-fill-hover hover:text-ink"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="space-y-3">
                <div>
                  <div className="mb-1.5 text-[11.5px] text-muted">生成模式</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => updateGenerateConstraint(node.id, { mode: "poster" })}
                      className={`h-8 rounded-xl border text-[11.5px] font-medium transition ${
                        effectiveMode === "poster"
                          ? "border-accent-bright/60 bg-accent/18 text-accent-bright"
                          : "border-line bg-well text-ink-2 hover:text-ink"
                      }`}
                    >
                      版式海报
                    </button>
                    <button
                      type="button"
                      onClick={() => updateGenerateConstraint(node.id, { mode: "visual" })}
                      className={`h-8 rounded-xl border text-[11.5px] font-medium transition ${
                        effectiveMode === "visual"
                          ? "border-accent-bright/60 bg-accent/18 text-accent-bright"
                          : "border-line bg-well text-ink-2 hover:text-ink"
                      }`}
                    >
                      纯视觉（无字）
                    </button>
                  </div>
                </div>

                {effectiveMode === "poster" && (
                  <fieldset>
                    <legend className="mb-1.5 text-muted">允许的版式</legend>
                    <div className="grid grid-cols-2 gap-1.5">
                      {Object.keys(LAYOUT_MAP).map((name) => {
                        const active = layouts.includes(name);
                        return (
                          <button
                            key={name}
                            type="button"
                            aria-pressed={active}
                            onClick={() => updateGenerateConstraint(node.id, {
                              layouts: active ? layouts.filter((item) => item !== name) : [...layouts, name],
                            })}
                            className="h-8 rounded-xl border border-line bg-well text-ink-2 aria-pressed:border-accent-bright aria-pressed:bg-accent/20 aria-pressed:text-accent-bright"
                          >
                            {name}
                          </button>
                        );
                      })}
                    </div>
                    <p className="mt-1.5 text-muted">
                      {node.layouts?.length ? "可多选。同一版式可尝试不同排版。"
                        : inherited?.length ? "沿用已连接的排版设置。" : "未指定时自动选择。"}
                    </p>
                  </fieldset>
                )}
                {effectiveMode === "visual" && (
                  <div>
                    <div className="mb-1.5 text-[11.5px] text-muted">视觉范围</div>
                    <div className="grid grid-cols-4 gap-1">
                      {VISUAL_TARGETS.map((vt) => (
                        <button
                          key={vt.id}
                          type="button"
                          onClick={() =>
                            updateGenerateConstraint(node.id, { visualTarget: vt.id })
                          }
                          className={`h-7 rounded-lg border text-[10.5px] transition ${
                            (node.visualTarget || "auto") === vt.id
                              ? "border-accent-bright/60 bg-accent/18 text-accent-bright"
                              : "border-line bg-well text-muted hover:text-ink"
                          }`}
                        >
                          {vt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div>
                  <div className="mb-1.5 text-[11.5px] text-muted">生成模型</div>
                  <button
                    type="button"
                    onClick={() => {
                      setAdvancedOpen(false);
                      setSettingsOpen(true);
                    }}
                    className="flex h-9 w-full items-center justify-between rounded-xl border border-line bg-well px-3 text-[12px] text-ink transition hover:border-line-strong"
                  >
                    <span className="inline-flex items-center gap-1.5 truncate">
                      <Cpu className="h-3.5 w-3.5 text-accent-bright" />
                      {aiConfig.enabled ? aiConfig.model || "智能选择" : "本机引擎（点击配置）"}
                    </span>
                    <ChevronDown className="h-3.5 w-3.5 text-muted" />
                  </button>
                </div>

                <div>
                  <div className="mb-1.5 text-[11.5px] text-muted">避免出现</div>
                  <textarea
                    rows={2}
                    value={avoidDraft ?? node.avoid ?? ""}
                    onChange={(e) => setAvoidDraft(e.target.value)}
                    onBlur={(e) => {
                      const avoid = e.target.value;
                      setAvoidDraft(null);
                      if (avoid !== (node.avoid ?? "")) updateGenerateConstraint(node.id, { avoid });
                    }}
                    placeholder="例如，夸张光效、复杂纹理"
                    className="w-full resize-none rounded-xl border border-line bg-well p-2.5 text-[12px] text-ink placeholder:text-muted/70 focus:border-accent-bright focus:outline-none"
                  />
                </div>
              </div>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>}
      </div>

      {!node.branchBase && <>
      {/* Connected Upstream Chips (with x disconnect) */}
      <div className="nodrag nopan mb-3 flex flex-wrap items-center gap-1.5">
        {upstream.length === 0 ? (
          <span className="rounded-lg border border-dashed border-line px-2.5 py-1 text-[11px] text-muted">
            尚未连接上游 · 可连入需求、参考图、情绪板或配色，或直接下方补充想法
          </span>
        ) : (
          (() => {
            const upstreamIds = new Set(upstream.map((n) => n.id));
            const directSet = new Set(directIncomingEdges.map((e) => e.from));
            const visibleUpstream = upstream.filter(
              (u) => !(u.kind === "asset" && u.groupId && upstreamIds.has(u.groupId) && !directSet.has(u.id)),
            );
            const hasEditPrimary = upstream.some(
              (n) => n.kind === "edit" && Boolean(n.artwork?.image || n.image),
            );
            const toggleAssetPrimaryRole = (target: CanvasNode) => {
              const isPrimaryNow = target.role === "作为主图" || target.role === "已有原稿";
              if (isPrimaryNow) {
                updateNode(target.id, { role: "只作参考" }, `已将「${target.name || "图片"}」切为参考风格`);
                return;
              }
              if (hasEditPrimary) {
                showToast("当前已连接编辑节点作为主图；如需改用此图为主图，请先移除编辑节点连线");
                return;
              }
              // Mutually exclusive switch among connected assets so users never hit multi-primary conflict
              for (const other of upstream) {
                if (
                  other.id !== target.id &&
                  other.kind === "asset" &&
                  (other.role === "作为主图" || other.role === "已有原稿")
                ) {
                  updateNode(other.id, { role: "只作参考" });
                }
              }
              updateNode(target.id, { role: "作为主图" }, `已将「${target.name || "图片"}」设为唯一主图`);
            };
            return visibleUpstream.map((u) => {
              const Icon = upstreamIcon(u.kind);
              const isDirect = directSet.has(u.id);
              const isEditPrimary = u.kind === "edit" && Boolean(u.artwork?.image || u.image);
              const isAssetPrimary =
                u.kind === "asset" && (u.role === "作为主图" || u.role === "已有原稿");
              const isAssetRef = u.kind === "asset" && !isAssetPrimary && u.role !== "Logo";
              const memberCount =
                u.kind === "style"
                  ? upstream.filter((n) => n.kind === "asset" && n.groupId === u.id).length || u.images?.length || 0
                  : 0;
              const chipLabel =
                u.kind === "brief"
                  ? u.title || "需求"
                  : u.kind === "style"
                    ? `${u.name || "情绪板"} · ${memberCount} 张参考`
                    : u.kind === "edit"
                      ? u.editLink?.label
                        ? `编辑 · ${u.editLink.label}`
                        : `编辑 #${u.id}`
                      : u.name || u.kind;
              return (
                <span
                  key={u.id}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-2 py-1 text-[11.5px] ${
                    isEditPrimary || isAssetPrimary
                      ? "border-amber-400/45 bg-amber-500/12 text-amber-100"
                      : u.kind === "style"
                        ? "border-[#29525a] bg-[#112024] text-[#31d1e9]"
                        : "border-line bg-well text-ink-2"
                  }`}
                >
                  {isEditPrimary ? (
                    <span className="rounded bg-amber-400/20 px-1 py-0.5 text-[10px] font-semibold text-amber-200">
                      主图
                    </span>
                  ) : u.kind === "asset" && u.role !== "Logo" ? (
                    <button
                      type="button"
                      onClick={() => toggleAssetPrimaryRole(u)}
                      title={
                        isAssetPrimary
                          ? "当前为主图（AI 在此图上修改）；点击切为「参考」"
                          : "当前为风格参考（只学风格不入主体）；点击设为「主图」"
                      }
                      className={`cursor-pointer rounded px-1 py-0.5 text-[10px] font-semibold transition ${
                        isAssetPrimary
                          ? "bg-amber-400/25 text-amber-200 hover:bg-amber-400/35"
                          : isAssetRef
                            ? "bg-surface-2 text-ink-2 hover:bg-fill-hover hover:text-ink"
                            : "bg-surface-2 text-muted"
                      }`}
                    >
                      {isAssetPrimary ? "主图" : "参考"}
                    </button>
                  ) : (
                    <Icon
                      className={`h-3 w-3 ${u.kind === "style" ? "text-[#31d1e9]" : "text-muted"}`}
                    />
                  )}
                  <span className="max-w-[150px] truncate">{chipLabel}</span>
                  {isDirect && (
                    <button
                      type="button"
                      onClick={() => removeEdge(u.id, node.id)}
                      title="移除此连接"
                      className="ml-0.5 rounded p-0.5 text-muted transition hover:bg-fill-hover hover:text-ink"
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  )}
                </span>
              );
            });
          })()
        )}
      </div>

      {/* Supplementary Prompt Input */}
      <textarea
        rows={3}
        value={noteDraft ?? node.note ?? ""}
        onChange={(e) => setNoteDraft(e.target.value)}
        onBlur={(e) => {
          const note = e.target.value;
          setNoteDraft(null);
          if (note !== (node.note ?? "")) updateGenerateConstraint(node.id, { note });
        }}
        placeholder="想往什么方向探索？可以补充想法..."
        className="nodrag nopan w-full resize-none rounded-xl border border-line bg-well p-3 text-[13px] leading-relaxed text-ink placeholder:text-muted/75 focus:border-[#a594ff] focus:outline-none"
      />

      </>}
      {/* Explore Dimension Pills */}
      <div className="nodrag nopan mt-3.5">
        <div className="mb-2 text-[11.5px] text-muted">探索维度</div>
        <div className="flex flex-wrap gap-1.5">
          {EXPLORE_DIMENSIONS.map((d) => {
            const active = dimension === d.id;
            return (
              <button
                key={d.id}
                type="button"
                onClick={() => updateGenerateConstraint(node.id, { exploreDimension: d.id })}
                className={`inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-xl border px-3 text-[12px] font-medium transition ${
                  active
                    ? "border-[#a594ff]/60 bg-[#8b74ff]/20 text-[#d8ccff]"
                    : "border-line bg-well text-ink-2 hover:border-line-strong hover:text-ink"
                }`}
              >
                {active && <Check className="h-3 w-3 shrink-0" />}
                {d.label}
              </button>
            );
          })}
        </div>
      </div>

      <p className="mt-2 text-[11px] leading-relaxed text-muted">
        {effectiveMode === "visual"
          ? aiConfig.enabled ? "图片模型按指令近似探索，无法保证局部完全不变。" : "本机视觉仅提供滤镜预览，探索要求需启用图片模型。"
          : dimension === "palette" ? "固定构图、文字和图片，仅调整未锁定颜色。"
          : dimension === "composition" ? "沿用文案和颜色，在可用版式中变化构图。"
          : dimension === "texture" ? "使用本机纹理叠层，保留原稿轮廓和构图。"
          : dimension === "concept" && (!aiConfig.enabled || node.branchBase)
            ? "本机以色调和版式近似表现概念，保留原图。" : "保留必留信息，调整未锁定部分。"}
        {!aiConfig.enabled && !node.branchBase && " 本机无法解析自由文本避用要求。"}
      </p>
      {/* 3-Step Divergence Slider */}
      <div className="nodrag nopan mt-4">
        <div className="mb-2 text-[11.5px] text-muted">发散程度</div>
        <input
          type="range"
          min={0}
          max={2}
          step={1}
          value={divergenceIdx}
          aria-label="发散程度"
          onChange={(e) => {
            const step = DIVERGENCE_STEPS[Number(e.target.value)];
            if (step) updateGenerateConstraint(node.id, { divergence: step.id });
          }}
          className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-line-strong accent-[#a594ff]"
        />
        <div className="mt-1.5 flex items-center justify-between text-[11px]">
          {DIVERGENCE_STEPS.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => updateGenerateConstraint(node.id, { divergence: s.id })}
              className={
                divergence === s.id
                  ? "font-medium text-[#c4b5fd]"
                  : "text-muted hover:text-ink-2"
              }
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {/* Bottom Ratio & Direction Count Popover Pills */}
      <div className="nodrag nopan mt-4 grid grid-cols-2 gap-2">
        <Popover.Root>
          <Popover.Trigger asChild>
            <button
              type="button"
              disabled={!!node.branchBase}
              aria-label="画幅比例"
              className="flex h-9 w-full items-center justify-between rounded-xl border border-line bg-well px-3 text-[12px] text-ink transition hover:border-line-strong"
            >
              <span>画幅：{RATIOS.find((r) => r.id === (node.ratio || ""))?.label || "自适应"}</span>
              <ChevronDown className="h-3.5 w-3.5 text-muted" />
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              sideOffset={6}
              className="altera-glass z-50 w-36 rounded-xl border border-line p-1 text-xs text-ink"
            >
              {RATIOS.map((r) => (
                <button
                  key={r.id || "auto"}
                  type="button"
                  onClick={() =>
                    updateGenerateConstraint(node.id, { ratio: r.id || undefined })
                  }
                  className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left transition ${
                    (node.ratio || "") === r.id
                      ? "bg-[#8b74ff]/20 text-[#d8ccff]"
                      : "hover:bg-fill-hover"
                  }`}
                >
                  <span>{r.label}</span>
                  {(node.ratio || "") === r.id && <Check className="h-3 w-3" />}
                </button>
              ))}
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>

        <Popover.Root>
          <Popover.Trigger asChild>
            <button
              type="button"
              aria-label="方向数量"
              className="flex h-9 w-full items-center justify-between rounded-xl border border-line bg-well px-3 text-[12px] text-ink transition hover:border-line-strong"
            >
              <span>{count} 个方向</span>
              <ChevronDown className="h-3.5 w-3.5 text-muted" />
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              sideOffset={6}
              className="altera-glass z-50 w-36 rounded-xl border border-line p-1 text-xs text-ink"
            >
              {[1, 2, 3, 4].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => updateGenerateConstraint(node.id, { directionCount: n })}
                  className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left transition ${
                    count === n ? "bg-[#8b74ff]/20 text-[#d8ccff]" : "hover:bg-fill-hover"
                  }`}
                >
                  <span>{n} 个方向</span>
                  {count === n && <Check className="h-3 w-3" />}
                </button>
              ))}
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      </div>

      {/* Primary Start Explore CTA */}
      <button
        type="button"
        onClick={onRun}
        className="nodrag nopan mt-3 inline-flex h-10 w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-primary text-[13px] font-medium text-primary-foreground transition hover:opacity-90"
      >
        <Sparkles className="h-3.5 w-3.5" />
        <span>开始探索</span>
        {aiConfig.enabled && !node.branchBase && (
          <span className="text-[12px] opacity-70">· 发送前确认</span>
        )}
      </button>
    </div>
  );
}
