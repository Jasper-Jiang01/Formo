import {
  Box,
  Check,
  Download,
  FileText,
  GitBranch,
  Image,
  LayoutGrid,
  Lock,
  Palette,
  Pencil,
  Sparkles,
} from "lucide-react";
import type { PointerEvent } from "react";
import { GENE_KINDS, NODE_META } from "@core/graph.ts";
import type { CanvasNode, DirectionItem, Kind } from "@core/types.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";

const KIND_ICON: Record<Kind, typeof Image> = {
  asset: Image,
  brief: FileText,
  palette: Palette,
  layout: LayoutGrid,
  style: Box,
  generate: Sparkles,
  edit: Pencil,
  export: Download,
};

function DirectionCard({
  nodeId,
  dir,
  idx,
  isBorrow,
  isKeep,
}: {
  nodeId: number;
  dir: DirectionItem;
  idx: number;
  isBorrow: boolean;
  isKeep: boolean;
}) {
  const setMixSelection = useCanvasStore((s) => s.setMixSelection);
  const branchDirection = useCanvasStore((s) => s.branchDirection);

  return (
    <div className="flex min-w-0 flex-col rounded-xl border border-line bg-well/80 p-2">
      <div className="mb-1.5 flex items-center justify-between gap-1">
        <span className="truncate text-xs font-semibold text-ink-2">
          {dir.label} · {dir.concept}
        </span>
      </div>

      {/* Visual Direction Preview */}
      <div
        className="relative flex h-[156px] flex-col justify-between overflow-hidden rounded-lg border border-white/10 p-2.5"
        style={{ background: dir.bg, color: dir.fg }}
      >
        {dir.image && dir.layout === "hero" && (
          <img
            src={dir.image}
            alt=""
            draggable={false}
            className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-55"
          />
        )}
        <div className="relative z-10 flex items-center justify-between text-[10px] font-semibold opacity-80">
          <span>月球漫游</span>
          <span
            className="rounded px-1.5 py-0.5 text-[9px] font-bold"
            style={{ background: dir.accent, color: "#111217" }}
          >
            07
          </span>
        </div>

        <div className="relative z-10 my-auto">
          {dir.layout === "ticket" ? (
            <div className="space-y-1">
              <div className="text-xl leading-none font-extrabold tracking-tight">07 登月票</div>
              <div className="text-[10px] opacity-75">12.19 19:30 · 佘山天文台</div>
            </div>
          ) : dir.layout === "split" ? (
            <div className="grid grid-cols-2 items-center gap-2">
              <div className="text-sm leading-tight font-bold">月球漫游</div>
              {dir.image && (
                <img
                  src={dir.image}
                  alt=""
                  draggable={false}
                  className="h-14 w-full rounded object-cover"
                />
              )}
            </div>
          ) : (
            <div className="space-y-0.5">
              <div className="text-base leading-tight font-bold">月球漫游</div>
              <div className="text-[10px] opacity-80">城市观星计划 · 佘山天文台</div>
            </div>
          )}
        </div>

        <div
          className="relative z-10 rounded-full py-1 text-center text-[10px] font-semibold"
          style={{ background: dir.accent, color: "#111217" }}
        >
          立即报名
        </div>
      </div>

      {/* Design Rationale */}
      <p className="mt-2 line-clamp-2 min-h-[32px] text-[11px] leading-snug text-[#9ba3bf]">
        {dir.rationale}
      </p>

      {/* Actions */}
      <div className="mt-2 flex flex-wrap gap-1">
        <button
          onClick={(e) => {
            e.stopPropagation();
            setMixSelection(nodeId, "borrow", idx);
          }}
          className={`flex-1 rounded-md border px-1.5 py-1 text-[11px] font-medium transition ${
            isBorrow
              ? "border-accent-bright/50 bg-accent/25 text-[#e4deff]"
              : "border-line bg-surface-2 text-muted hover:text-white"
          }`}
        >
          {isBorrow ? "✓ " : ""}借配色
        </button>
        <button
          onClick={(e) => {
            e.stopPropagation();
            setMixSelection(nodeId, "keep", idx);
          }}
          className={`flex-1 rounded-md border px-1.5 py-1 text-[11px] font-medium transition ${
            isKeep
              ? "border-accent-bright/50 bg-accent/25 text-[#e4deff]"
              : "border-line bg-surface-2 text-muted hover:text-white"
          }`}
        >
          {isKeep ? "✓ " : ""}留版式
        </button>
        <button
          onClick={(e) => {
            e.stopPropagation();
            branchDirection(nodeId, idx);
          }}
          className="inline-flex flex-1 items-center justify-center gap-1 rounded-md border border-cyan-400/25 bg-cyan-400/10 px-1.5 py-1 text-[11px] font-medium text-cyan-300 transition hover:border-cyan-300/55 hover:bg-cyan-400/20 hover:text-white"
          title="保留原方向，创建子分支继续发散"
        >
          <GitBranch className="h-3 w-3" />
          发散
        </button>
      </div>
    </div>
  );
}

interface NodeShellProps {
  node: CanvasNode;
  selected: boolean;
  onStartDrag: (node: CanvasNode, e: PointerEvent<HTMLDivElement>) => void;
}

export function NodeShell({ node, selected, onStartDrag }: NodeShellProps) {
  const selectNode = useCanvasStore((s) => s.selectNode);
  const toggleGene = useCanvasStore((s) => s.toggleGene);
  const selectIdea = useCanvasStore((s) => s.selectIdea);
  const decomposeAsset = useCanvasStore((s) => s.decomposeAsset);
  const exportRecipe = useCanvasStore((s) => s.exportRecipe);

  const meta = NODE_META[node.kind];
  const Icon = KIND_ICON[node.kind];
  const isGene = GENE_KINDS.has(node.kind);

  return (
    <section
      onPointerDown={(e) => {
        e.stopPropagation();
        selectNode(node.id, e.shiftKey);
      }}
      style={{ left: node.x, top: node.y, width: node.width }}
      className={`absolute rounded-[14px] border bg-surface shadow-[0_14px_36px_rgba(0,0,0,0.45)] transition-[box-shadow,border-color,opacity] duration-200 ${
        selected
          ? "z-10 border-accent-bright shadow-[0_0_0_1.5px_#9b87ff,0_0_0_5px_rgba(124,98,255,0.2),0_18px_44px_rgba(0,0,0,0.62)]"
          : "border-line hover:border-line-strong"
      } ${node.disabled ? "opacity-45 saturate-50 hover:opacity-70" : ""}`}
    >
      {/* ComfyUI 2px top accent bar */}
      <div
        className="pointer-events-none absolute top-0 right-3 left-3 h-[2px] rounded-b opacity-85"
        style={{ background: meta.color }}
      />

      {/* ComfyUI distinct node title bar */}
      <div
        onPointerDown={(e) => onStartDrag(node, e)}
        className="flex cursor-grab items-center justify-between rounded-t-[13px] border-b border-line px-3.5 py-2.5 active:cursor-grabbing"
        style={{
          background: `linear-gradient(180deg, color-mix(in srgb, ${meta.color} 11%, #222532) 0%, #222532 100%)`,
        }}
      >
        <div className="flex min-w-0 items-center gap-2">
          <span
            className="grid h-6 w-6 shrink-0 place-items-center rounded-md"
            style={{
              background: `color-mix(in srgb, ${meta.color} 16%, #181a22)`,
              color: meta.color,
              boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${meta.color} 32%, transparent)`,
            }}
          >
            <Icon className="h-3.5 w-3.5" />
          </span>
          <span className="truncate text-[13.5px] font-semibold text-white">{meta.label}</span>
        </div>

        {isGene && (
          <button
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              toggleGene(node.id);
            }}
            title={node.disabled ? "已暂停参与探索，点击启用" : "已勾选参与探索，点击暂停"}
            className="grid h-5 w-5 place-items-center rounded-md border transition"
            style={
              node.disabled
                ? { borderColor: "#3a4054", background: "#14161e", color: "transparent" }
                : {
                    borderColor: meta.color,
                    background: meta.color,
                    color: "#111217",
                    boxShadow: `0 0 10px color-mix(in srgb, ${meta.color} 40%, transparent)`,
                  }
            }
          >
            <Check className="h-3 w-3 stroke-[2.8]" />
          </button>
        )}
      </div>

      {/* Node Body */}
      <div className="p-3.5 text-xs">
        {node.kind === "brief" && (
          <div className="space-y-2.5">
            <div className="text-[14px] font-semibold text-white">{node.title}</div>
            <p className="line-clamp-3 leading-relaxed text-[#a5aec9]">{node.text}</p>
            {node.ideas && (
              <div className="flex flex-wrap gap-1.5">
                {node.ideas.map((t) => (
                  <button
                    key={t}
                    onClick={(e) => {
                      e.stopPropagation();
                      selectIdea(node.id, t);
                    }}
                    className={`rounded-full border px-2 py-0.5 text-[11px] font-medium transition ${
                      node.idea === t
                        ? "border-accent-bright bg-accent/25 text-[#e4deff]"
                        : "border-line-strong bg-well text-[#a9b2cf] hover:border-accent-bright hover:text-white"
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            )}
            <div className="flex items-center justify-between border-t border-line pt-2 text-[11.5px] text-blue-400">
              <span className="inline-flex items-center gap-1">
                <Lock className="h-3 w-3" />
                必留 {node.lockedCount ?? 0} 项
              </span>
            </div>
          </div>
        )}

        {node.kind === "asset" && (
          <div className="space-y-2.5">
            {node.image ? (
              <img
                src={node.image}
                alt={node.name || "参考图"}
                draggable={false}
                className="h-[126px] w-full rounded-lg border border-white/10 object-cover"
              />
            ) : (
              <div className="grid h-[108px] place-items-center rounded-lg border border-dashed border-line-strong bg-well text-muted">
                拖入或上传参考图
              </div>
            )}
            <div className="flex items-center justify-between gap-2">
              <span className="truncate font-medium text-ink">{node.name}</span>
              <span className="rounded-md bg-accent/18 px-2 py-0.5 text-[11px] font-medium text-[#c8beff]">
                {node.role || "作为主图"}
              </span>
            </div>
            {node.image && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  decomposeAsset(node.id);
                }}
                className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-accent-bright/35 bg-gradient-to-b from-accent/25 to-accent/15 text-xs font-semibold text-[#e0d8ff] transition hover:border-accent-bright hover:bg-accent/35 hover:text-white"
              >
                <Sparkles className="h-3.5 w-3.5" />
                拆解基因卡
              </button>
            )}
          </div>
        )}

        {node.kind === "palette" && (
          <div className="space-y-2.5">
            <div className="flex h-12 overflow-hidden rounded-lg border border-white/10">
              {(node.colors || []).map((c) => (
                <div
                  key={c}
                  className="grid flex-1 place-items-center transition-[flex-grow] duration-200 hover:flex-[1.3]"
                  style={{ background: c }}
                  title={c}
                >
                  {node.lockColor === c && <Lock className="h-3 w-3 text-white drop-shadow" />}
                </div>
              ))}
            </div>
            <div className="flex items-center justify-between">
              <span className="font-semibold text-ink">{node.name}</span>
              <span className="text-[11px] text-muted">
                {(node.colors || []).length} 色 · 已锁主色
              </span>
            </div>
          </div>
        )}

        {node.kind === "layout" && (
          <div className="space-y-2.5">
            <div className="grid grid-cols-2 gap-2">
              <div className="grid h-16 grid-cols-2 grid-rows-[3fr_1fr] gap-1 rounded-lg border border-accent-bright/60 bg-accent/15 p-1.5">
                <div className="col-span-2 rounded bg-accent-bright" />
                <div className="col-span-2 rounded bg-accent-bright/45" />
              </div>
              <div className="grid h-16 grid-cols-2 grid-rows-[1fr_2fr_1fr] gap-1 rounded-lg border border-accent-bright/60 bg-accent/15 p-1.5">
                <div className="col-span-2 rounded bg-accent-bright" />
                <div className="rounded bg-accent-bright/45" />
                <div className="rounded bg-accent-bright/45" />
                <div className="col-span-2 rounded bg-accent-bright/45" />
              </div>
            </div>
            <div className="flex items-center justify-between">
              <span className="font-semibold text-ink">{(node.layouts || []).join(" / ")}</span>
              <span className="rounded-md bg-accent/18 px-2 py-0.5 text-[11px] font-medium text-[#c8beff]">
                {node.ratio || "3:4"}
              </span>
            </div>
          </div>
        )}

        {node.kind === "style" && (
          <div className="space-y-2.5">
            {node.images?.length ? (
              <img
                src={node.images[0]}
                alt=""
                draggable={false}
                className="h-[96px] w-full rounded-lg border border-white/10 object-cover"
              />
            ) : null}
            {node.tags?.length ? (
              <div className="flex flex-wrap gap-1.5">
                {node.tags.map((t) => (
                  <span
                    key={t}
                    className="rounded-full border border-cyan-400/25 bg-cyan-400/12 px-2 py-0.5 text-[11px] font-medium text-cyan-300"
                  >
                    {t}
                  </span>
                ))}
              </div>
            ) : null}
            <div className="flex items-center justify-between">
              <span className="truncate font-semibold text-ink">{node.name}</span>
              <span className="rounded-md bg-accent/18 px-2 py-0.5 text-[11px] font-medium text-[#c8beff]">
                {node.strength || "适中融合"}
              </span>
            </div>
          </div>
        )}

        {node.kind === "generate" && (
          <div>
            {node.source && (
              <div className="pointer-events-none absolute -top-9 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full border border-emerald-400/35 bg-[#141a1c]/90 px-3 py-1 text-[11.5px] font-medium text-emerald-400 shadow-lg backdrop-blur-md">
                ✓ {node.source}
              </div>
            )}
            <div
              className={`grid gap-2.5 ${
                (node.directions?.length ?? 0) >= 3 ? "grid-cols-3" : "grid-cols-2"
              }`}
            >
              {(node.directions || []).map((dir, i) => (
                <DirectionCard
                  key={dir.id}
                  nodeId={node.id}
                  dir={dir}
                  idx={i}
                  isBorrow={node.borrowIdx === i}
                  isKeep={node.keepIdx === i}
                />
              ))}
            </div>
            {!node.directions?.length && (
              <div className="grid h-28 place-items-center rounded-xl border border-dashed border-line-strong bg-well text-muted">
                连接需求或参考后开始探索
              </div>
            )}
          </div>
        )}

        {node.kind === "edit" && (
          <div className="space-y-2.5">
            <div className="rounded-xl border border-white/10 bg-[#12162E] p-3 text-white">
              <div className="text-xs font-semibold text-[#b8acff]">月球漫游 · 混合定稿</div>
              <div className="mt-2 text-2xl font-extrabold tracking-tight">07 登月船票</div>
              <div className="mt-1 text-[10px] text-white/70">12 月 19 日 19:30 · 佘山天文台</div>
              <div className="mt-3 rounded-lg bg-[#8b74ff] py-1.5 text-center text-xs font-semibold text-[#111217]">
                立即报名
              </div>
            </div>
            <div className="text-[11.5px] font-medium text-emerald-400">
              ✓ {node.verifiedCount ?? 5} 项必留内容已核对
            </div>
            <button
              onClick={(e) => {
                e.stopPropagation();
                exportRecipe();
              }}
              className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-line-strong bg-surface-2 text-xs font-medium text-ink-2 transition hover:border-accent-bright/60 hover:text-white"
            >
              <Download className="h-3.5 w-3.5" />
              导出配方 / 成品
            </button>
          </div>
        )}
      </div>

      {/* ComfyUI Output Socket */}
      {node.kind !== "edit" && (
        <span
          className="pointer-events-none absolute top-1/2 -right-2.5 grid h-5 w-5 -translate-y-1/2 place-items-center rounded-full border-[1.5px] bg-[#171922] text-[10px] shadow-[0_0_0_3px_#111217]"
          style={{ borderColor: meta.color, color: meta.color }}
        >
          +
        </span>
      )}
    </section>
  );
}
