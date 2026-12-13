import {
  Check,
  Copy,
  Download,
  GitBranch,
  Lock,
  MoreHorizontal,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import type { PointerEvent } from "react";
import { GENE_KINDS, NODE_META } from "@core/graph.ts";
import { renderArtworkSvg } from "@core/posterSvg.ts";
import type { CanvasNode, DirectionItem } from "@core/types.ts";
import { useCanvasStore } from "@/store/canvasStore.ts";

function DirectionTile({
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
  const setMixSelection = useCanvasStore((s) => s.setMixSelection);
  const branchDirection = useCanvasStore((s) => s.branchDirection);
  const adoptToEdit = useCanvasStore((s) => s.adoptToEdit);

  return (
    <div className="group/tile flex min-w-0 flex-col">
      <div
        onClick={(e) => {
          e.stopPropagation();
          adoptToEdit(nodeId, idx);
        }}
        title="点击采用这版进入局部编辑"
        className="relative cursor-pointer overflow-hidden rounded-xl border border-line transition hover:border-accent-bright"
        dangerouslySetInnerHTML={{
          __html: renderArtworkSvg(dir.artwork, null).replace(
            "<svg ",
            '<svg style="width:100%;height:auto;display:block" ',
          ),
        }}
      />

      <div className="mt-1.5 flex items-center justify-between gap-1 px-0.5">
        <span className="truncate text-[11.5px] font-medium text-ink-2">
          {dir.label} · {dir.concept}
        </span>
      </div>
      <p className="mt-0.5 line-clamp-2 px-0.5 text-[10.5px] leading-snug text-muted">
        {dir.rationale}
      </p>

      {/* Only show per-direction mix/branch buttons when parent Explore card is selected or hovered */}
      <div
        className={`mt-1.5 flex gap-1 transition-opacity duration-150 ${
          parentSelected ? "opacity-100" : "opacity-0 group-hover/tile:opacity-100"
        }`}
      >
        <button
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
          {isBorrow ? "✓" : ""}配色
        </button>
        <button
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
          {isKeep ? "✓" : ""}版式
        </button>
        <button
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
}

interface NodeShellProps {
  node: CanvasNode;
  selected: boolean;
  onStartDrag: (node: CanvasNode, e: PointerEvent<HTMLDivElement>) => void;
}

export function NodeShell({ node, selected, onStartDrag }: NodeShellProps) {
  const selectNode = useCanvasStore((s) => s.selectNode);
  const openEditor = useCanvasStore((s) => s.openEditor);
  const uploadAssetImage = useCanvasStore((s) => s.uploadAssetImage);
  const toggleGene = useCanvasStore((s) => s.toggleGene);
  const selectIdea = useCanvasStore((s) => s.selectIdea);
  const decomposeAsset = useCanvasStore((s) => s.decomposeAsset);
  const runExplore = useCanvasStore((s) => s.runExplore);
  const adoptToEdit = useCanvasStore((s) => s.adoptToEdit);
  const exportNodeImage = useCanvasStore((s) => s.exportNodeImage);
  const duplicateNode = useCanvasStore((s) => s.duplicateNode);
  const deleteSelected = useCanvasStore((s) => s.deleteSelected);

  const meta = NODE_META[node.kind];
  const isGene = GENE_KINDS.has(node.kind);

  return (
    <section
      data-node-card
      onPointerDown={(e) => {
        e.stopPropagation();
        selectNode(node.id, e.shiftKey);
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        openEditor(node.id);
      }}
      style={{ left: node.x, top: node.y, width: node.width }}
      className={`group absolute transition-opacity duration-200 ${
        selected ? "z-20" : "z-10"
      } ${node.disabled ? "opacity-45 saturate-50 hover:opacity-75" : ""}`}
    >
      {/* STATE 3 (Selected): FLORA Floating Contextual Toolbar above the node */}
      {selected && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="altera-glass absolute -top-12 left-1/2 z-30 flex -translate-x-1/2 items-center gap-0.5 whitespace-nowrap rounded-xl border border-line-strong px-1.5 py-1 text-[11.5px] font-medium text-ink"
        >
          {node.kind === "asset" && (
            <>
              {node.image && (
                <button
                  onClick={() => void decomposeAsset(node.id)}
                  className="inline-flex items-center gap-1 rounded-lg bg-accent/20 px-2 py-1 text-accent-bright transition hover:bg-accent/30"
                >
                  <Sparkles className="h-3 w-3" />
                  AI 拆解
                </button>
              )}
              <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-ink-2 transition hover:bg-surface-2 hover:text-ink">
                <Upload className="h-3 w-3" />
                {node.image ? "换图" : "上传"}
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void uploadAssetImage(node.id, f);
                    e.target.value = "";
                  }}
                />
              </label>
            </>
          )}

          {node.kind === "generate" && (
            <>
              <button
                onClick={() => runExplore(node.id)}
                className="inline-flex items-center gap-1 rounded-lg bg-accent/20 px-2 py-1 text-accent-bright transition hover:bg-accent/30"
              >
                <Sparkles className="h-3 w-3" />
                结合灵感生成
              </button>
              {(node.directions?.length ?? 0) > 0 && (
                <button
                  onClick={() => adoptToEdit(node.id)}
                  className="inline-flex items-center gap-1 rounded-lg bg-accent px-2 py-1 text-white transition hover:bg-accent-bright"
                >
                  组合进入局部编辑
                </button>
              )}
            </>
          )}

          {node.kind === "edit" && (
            <>
              <button
                onClick={() => openEditor(node.id)}
                className="inline-flex items-center gap-1 rounded-lg bg-accent/20 px-2 py-1 text-accent-bright transition hover:bg-accent/30"
              >
                <Pencil className="h-3 w-3" />
                局部编辑
              </button>
              <button
                onClick={() => void exportNodeImage(node.id, "png")}
                className="inline-flex items-center gap-1 rounded-lg bg-accent px-2 py-1 text-white transition hover:bg-accent-bright"
              >
                <Download className="h-3 w-3" />
                导出 PNG
              </button>
              <button
                onClick={() => void exportNodeImage(node.id, "svg")}
                className="rounded-lg px-2 py-1 text-ink-2 transition hover:bg-surface-2 hover:text-ink"
              >
                SVG
              </button>
            </>
          )}

          {isGene && (
            <button
              onClick={() => toggleGene(node.id)}
              className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 transition ${
                node.disabled
                  ? "text-muted hover:bg-surface-2 hover:text-ink"
                  : "bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500/25"
              }`}
            >
              <Check className="h-3 w-3" />
              {node.disabled ? "已暂停" : "参与探索"}
            </button>
          )}

          <span className="mx-0.5 h-3.5 w-px bg-line-strong" />

          <button
            onClick={() => openEditor(node.id)}
            aria-label={`编辑「${meta.label}」节点`}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-ink-2 transition hover:bg-surface-2 hover:text-ink"
          >
            编辑
          </button>

          <button
            onClick={() => duplicateNode(node.id)}
            title="复制节点"
            aria-label="复制节点"
            className="grid h-6 w-6 place-items-center rounded-lg text-muted transition hover:bg-surface-2 hover:text-ink"
          >
            <Copy className="h-3 w-3" />
          </button>

          <button
            onClick={deleteSelected}
            title="删除节点"
            aria-label="删除节点"
            className="grid h-6 w-6 place-items-center rounded-lg text-muted transition hover:bg-rose-500/15 hover:text-rose-400"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        </div>
      )}

      {/* Minimal Floating Label above card (FLORA-style) */}
      <div
        onPointerDown={(e) => onStartDrag(node, e)}
        className="mb-1.5 flex cursor-grab items-center justify-between px-1 active:cursor-grabbing"
      >
        <div className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full" style={{ background: meta.color }} />
          <span className="text-[11.5px] font-medium text-muted group-hover:text-ink-2">
            {meta.label}
            {node.kind === "asset" && node.name ? ` · ${node.name}` : ""}
            {node.kind === "palette" && node.name ? ` · ${node.name}` : ""}
            {node.kind === "style" && node.name ? ` · ${node.name}` : ""}
          </span>
        </div>

        {/* STATE 2 (Hover): subtle ... menu button appears */}
        <button
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            openEditor(node.id);
          }}
          aria-label={`编辑「${meta.label}」节点`}
          className="grid h-5 w-5 place-items-center rounded text-muted opacity-0 transition group-hover:opacity-100 hover:bg-surface-2 hover:text-ink"
        >
          <MoreHorizontal className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Content-First Minimal Card Body (weak border by default, crisp accent ring when selected) */}
      <div
        onPointerDown={(e) => onStartDrag(node, e)}
        className={`altera-card-shadow relative overflow-hidden rounded-2xl border bg-surface transition-[border-color,box-shadow] duration-200 ${
          selected
            ? "border-accent-bright ring-2 ring-accent/25"
            : "border-line group-hover:border-line-strong"
        }`}
      >
        {/* 1. Reference Image: edge-to-edge image content! */}
        {node.kind === "asset" && (
          <div>
            {node.image ? (
              <img
                src={node.image}
                alt={node.name || "参考图"}
                draggable={false}
                className="block h-[168px] w-full object-cover"
              />
            ) : (
              <label
                onClick={(e) => e.stopPropagation()}
                className="flex h-[140px] cursor-pointer flex-col items-center justify-center gap-2 bg-well text-xs text-muted transition hover:text-ink"
              >
                <Upload className="h-5 w-5 opacity-70" />
                <span>点击上传参考图片</span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void uploadAssetImage(node.id, f);
                    e.target.value = "";
                  }}
                />
              </label>
            )}
          </div>
        )}

        {/* 2. Brief: clean typography + clickable creative angle chips */}
        {node.kind === "brief" && (
          <div className="space-y-2.5 p-3.5 text-xs">
            <div className="text-[14px] font-semibold text-ink">{node.title}</div>
            <p className="line-clamp-3 leading-relaxed text-ink-2/85">{node.text}</p>
            {node.ideas && (
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {node.ideas.map((t) => (
                  <button
                    key={t}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      selectIdea(node.id, t);
                    }}
                    className={`rounded-full border px-2 py-0.5 text-[11px] font-medium transition ${
                      node.idea === t
                        ? "border-accent-bright bg-accent/20 text-accent-bright"
                        : "border-line bg-well text-muted hover:border-line-strong hover:text-ink"
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 3. Palette: pure visual swatches */}
        {node.kind === "palette" && (
          <div className="flex h-[68px] overflow-hidden">
            {(node.colors || []).map((c) => (
              <div
                key={c}
                className="grid flex-1 place-items-center transition-[flex-grow] duration-200 hover:flex-[1.35]"
                style={{ background: c }}
                title={c}
              >
                {node.lockColor === c && <Lock className="h-3 w-3 text-white drop-shadow" />}
              </div>
            ))}
          </div>
        )}

        {/* 4. Layout: crisp minimal wireframe bones */}
        {node.kind === "layout" && (
          <div className="grid grid-cols-2 gap-2 p-3">
            <div className="grid h-16 grid-cols-2 grid-rows-[3fr_1fr] gap-1 rounded-lg border border-accent-bright/45 bg-accent/10 p-1.5">
              <div className="col-span-2 rounded bg-accent-bright/85" />
              <div className="col-span-2 rounded bg-accent-bright/35" />
            </div>
            <div className="grid h-16 grid-cols-2 grid-rows-[1fr_2fr_1fr] gap-1 rounded-lg border border-accent-bright/45 bg-accent/10 p-1.5">
              <div className="col-span-2 rounded bg-accent-bright/85" />
              <div className="rounded bg-accent-bright/35" />
              <div className="rounded bg-accent-bright/35" />
              <div className="col-span-2 rounded bg-accent-bright/35" />
            </div>
          </div>
        )}

        {/* 5. Moodboard: edge-to-edge photo + crisp tags */}
        {node.kind === "style" && (
          <div>
            {node.images?.length ? (
              <img
                src={node.images[0]}
                alt=""
                draggable={false}
                className="block h-[112px] w-full object-cover"
              />
            ) : null}
            {node.tags?.length ? (
              <div className="flex flex-wrap gap-1.5 p-2.5">
                {node.tags.map((t) => (
                  <span
                    key={t}
                    className="rounded-full border border-cyan-500/25 bg-cyan-500/10 px-2 py-0.5 text-[10.5px] font-medium text-cyan-400"
                  >
                    {t}
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        )}

        {/* 6. Explore: artwork-first 3-column comparison */}
        {node.kind === "generate" && (
          <div className="p-3">
            <div
              className={`grid gap-2.5 ${
                (node.directions?.length ?? 0) >= 3 ? "grid-cols-3" : "grid-cols-2"
              }`}
            >
              {(node.directions || []).map((dir, i) => (
                <DirectionTile
                  key={dir.id}
                  nodeId={node.id}
                  dir={dir}
                  idx={i}
                  isBorrow={node.borrowIdx === i}
                  isKeep={node.keepIdx === i}
                  parentSelected={selected}
                />
              ))}
            </div>
            {!node.directions?.length && (
              <div className="grid h-28 place-items-center rounded-xl bg-well text-xs text-muted">
                选中此节点后点击「结合灵感生成」
              </div>
            )}
          </div>
        )}

        {/* 7. Edit: clean live artwork preview */}
        {node.kind === "edit" && (
          <div>
            {node.artwork ? (
              <div
                onClick={(e) => {
                  e.stopPropagation();
                  openEditor(node.id);
                }}
                title="点击打开局部编辑"
                className="cursor-pointer"
                dangerouslySetInnerHTML={{
                  __html: renderArtworkSvg(node.artwork, null).replace(
                    "<svg ",
                    '<svg style="width:100%;height:auto;display:block" ',
                  ),
                }}
              />
            ) : (
              <div className="grid h-44 place-items-center bg-well text-xs text-muted">
                等待采用方向
              </div>
            )}
          </div>
        )}
      </div>

      {/* STATE 2 & 3 (Hover/Selected): FLORA quick-extend + socket on right */}
      {node.kind !== "edit" && (
        <button
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            if (node.kind === "asset") void decomposeAsset(node.id);
            else if (node.kind === "generate") adoptToEdit(node.id);
            else openEditor(node.id);
          }}
          title={
            node.kind === "asset"
              ? "拆解为 3 张基因卡"
              : node.kind === "generate"
                ? "组合进入局部编辑"
                : "快捷延展"
          }
          className={`absolute top-1/2 -right-3.5 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-full border border-line-strong bg-surface text-muted shadow-md transition-all duration-150 hover:scale-110 hover:border-accent-bright hover:bg-accent hover:text-white ${
            selected ? "opacity-100" : "opacity-0 group-hover:opacity-100"
          }`}
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      )}

      {/* STATE 3 (Selected): Subtle bottom metadata / swatch strip (FLORA-style) */}
      {selected && node.kind === "asset" && (node.analyzedColors?.length || 0) > 0 && (
        <div className="mt-2 flex items-center gap-1.5 px-1">
          {node.analyzedColors!.map((c) => (
            <span
              key={c}
              className="h-3.5 w-3.5 rounded-full border border-white/20 shadow-sm"
              style={{ background: c }}
              title={c}
            />
          ))}
          <span className="ml-1 text-[11px] text-muted">已提取配色基因</span>
        </div>
      )}

      {selected && node.kind === "edit" && node.reason && (
        <div className="mt-1.5 px-1 text-[11px] text-emerald-400">✓ {node.reason}</div>
      )}
    </section>
  );
}
