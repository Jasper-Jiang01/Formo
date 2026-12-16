import type { ActionContext, CanvasState } from "./canvasState.ts";
import {
  exportArtworkAsPng,
  exportArtworkAsSvg,
  exportPaletteJson,
  copyArtworkSvg,
} from "@core/exportImage.ts";
import { checkExportLockedFacts } from "@core/briefFacts.ts";
import { buildRecipeFile, downloadRecipeJson } from "@core/recipe.ts";
import type { CanvasNode } from "@core/types.ts";
import { chooseNode, collectUpstreamNodes } from "./graphHelpers.ts";

type Actions = Pick<CanvasState,
  | "exportNodeImage"
  | "closeReview"
  | "exportReviewBoard"
  | "exportPalette"
  | "exportRecipe"
>;

export function createExportActions(context: ActionContext): Actions {
  const {
    get, set, notify,
  } = context;
  return {
    exportNodeImage: async (nodeId, format, index) => {
      const state = get();
      const node = state.nodes.find((n) => n.id === nodeId);
      const artwork = node?.artwork || node?.directions?.[index ?? node.keepIdx ?? 0]?.artwork;
      if (!artwork) return notify("当前节点暂无可导出的画面");

      const upstream = node ? collectUpstreamNodes(state.nodes, state.edges, node.id) : [];
      const check = checkExportLockedFacts(node, upstream, index);
      if (check.missing.length > 0 && typeof window !== "undefined") {
        const detail = check.missing
          .map((m) => `· ${m.label}：应保留「${m.expected}」${m.actual ? `（当前为「${m.actual}」）` : "（当前缺失）"}`)
          .join("\n");
        const { confirmAction } = await import("@/components/ui/ConfirmDialog.tsx");
        const proceed = await confirmAction({
          title: `导出前核对：${check.draftLabel} 遗漏必留信息`,
          description: `${detail}\n\n建议先补齐后再导出，避免交付漏字。`,
          confirmLabel: "仍要导出",
          cancelLabel: "去修改",
        });
        if (!proceed) {
          state.selectNode(nodeId);
          if (node?.artwork) state.openEditor(nodeId);
          else notify(`已定位到 ${check.draftLabel}，请补齐遗漏的必留信息`);
          return;
        }
      }

      const baseName = (artwork.title || state.projectName || "formo-design").replace(
        /[^\w\u4e00-\u9fa5-]+/g,
        "-",
      );
      try {
        if (format === "copy") {
          await copyArtworkSvg(artwork);
          notify("已复制 SVG，目标工具的文字支持可能不同");
        } else if (format === "png") {
          await exportArtworkAsPng(artwork, baseName, 2);
          notify(
            artwork.nativeSize
              ? "已按图片实际尺寸导出 PNG"
              : `已导出高清 2× PNG 图片：${baseName}.png`,
          );
        } else {
          await exportArtworkAsSvg(artwork, baseName);
          notify(`已导出可编辑矢量图：${baseName}.svg`);
        }
      } catch (err) {
        notify(err instanceof Error ? err.message : "图片导出失败");
      }
    },
    closeReview: () => set({ review: null }),
    exportReviewBoard: async (genNodeId) => {
      const { nodes, selectedIds } = get();
      const ids = genNodeId === undefined ? selectedIds : [genNodeId];
      const selected = ids
        .map((id) => nodes.find((n) => n.id === id))
        .filter((n): n is CanvasNode => !!n);
      const candidates = selected.flatMap((n) =>
        n.directions?.length
          ? n.directions
          : n.artwork
            ? [
                {
                  id: "edit-" + n.id,
                  label: "编辑 #" + n.id,
                  concept: n.artwork.title || "编辑稿",
                  rationale: "",
                  artwork: n.artwork,
                },
              ]
            : [],
      );
      if (!candidates.length) return notify("请先选择一个或多个探索、编辑节点");
      set({ review: candidates.map(({ id, label, concept, rationale, artwork }) => ({ id, label, concept, rationale, artwork })) });
    },

    exportPalette: (nodeId) => {
      const target = chooseNode(
        get(),
        (n) => !!(n.colors?.length || n.artwork || n.directions?.length),
        nodeId,
      );
      if (!target) return notify("请选择一个色板或已有结果的节点");
      const art = target.artwork || target.directions?.[target.keepIdx ?? 0]?.artwork;
      const colors = target.colors || art?.colors;
      if (!colors?.length) return notify("当前节点没有色板");
      exportPaletteJson(target.name || get().projectName, colors, target.lockColor || art?.accent);
      notify("已导出色板 JSON 文件");
    },
    exportRecipe: () => {
      const { projectName, nodes, edges } = get();
      const recipe = buildRecipeFile(projectName, nodes, edges);
      downloadRecipeJson(recipe);
      notify("已导出 .altera.json 配方文件（已脱敏私人文案与原图）");
    },
  };
}
