import type { ActionContext, CanvasState } from "./canvasState.ts";
import {
  exportArtworkAsPng,
  exportArtworkAsSvg,
  exportPaletteJson,
  copyArtworkSvg,
} from "@core/exportImage.ts";
import { hasSmallPosterDetails } from "@core/posterSvg.ts";
import { checkExportLockedFacts } from "@core/briefFacts.ts";
import { buildRecipeFile, downloadRecipeJson } from "@core/recipe.ts";
import { trackEvent } from "@core/telemetry.ts";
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
    exportNodeImage: async (nodeId, format, index, draft) => {
      const state = get();
      const node = draft ?? state.nodes.find((n) => n.id === nodeId);
      const selectedDirIndex =
        index === undefined && node?.kind === "generate" && !node.artwork
          ? (() => {
              const picks = state.selectedDirections.filter((p) => p.nodeId === node.id);
              if (picks.length === 1) {
                const found = node.directions?.findIndex((d) => d.id === picks[0]!.directionId) ?? -1;
                if (found >= 0) return found;
              }
              return undefined;
            })()
          : undefined;
      const effectiveIndex = index ?? selectedDirIndex;
      const direction = effectiveIndex === undefined ? undefined : node?.directions?.[effectiveIndex];
      const artwork = effectiveIndex === undefined
        ? node?.artwork ?? node?.directions?.[node.keepIdx ?? 0]?.artwork
        : direction?.artwork;
      if (!artwork) return notify("当前节点暂无可导出的画面");

      const upstream = node ? collectUpstreamNodes(state.nodes, state.edges, node.id) : [];
      const check = checkExportLockedFacts(node, upstream, effectiveIndex);
      const tiny = hasSmallPosterDetails(artwork);
      if ((check.missing.length > 0 || tiny) && typeof window !== "undefined") {
        const detail = check.missing
          .map((m) => `· ${m.label}：应保留「${m.expected}」${m.actual ? `（当前为「${m.actual}」）` : "（当前缺失）"}`)
          .join("\n");
        const { confirmAction } = await import("@/components/ui/ConfirmDialog.tsx");
        const proceed = await confirmAction({
          title: "导出前核对 · " + check.draftLabel,
          description: [
            detail,
            tiny && "说明文字因空间不足已缩小至 12 px 以下。建议精简文案或更换版式。",
            check.missing.length > 0 && "请确认是否保留这些改动。",
          ].filter(Boolean).join("\n\n"),
          confirmLabel: "仍要导出",
          cancelLabel: "去修改",
        });
        if (!proceed) {
          if (draft) return;
          state.selectNode(nodeId);
          if (node?.artwork) state.openEditor(nodeId);
          else notify(`已定位到 ${check.draftLabel}，请补齐遗漏的必留信息`);
          return;
        }
      }

      const title =
        (artwork.title || state.projectName || "formo-design")
          .replace(/[^\w\u4e00-\u9fa5-]+/g, "-")
          .replace(/^-+|-+$/g, "") || "formo-design";
      const baseName = direction ? title + "-" + direction.label : title;
      try {
        trackEvent("export_click", { meta: { format } });
        if (format === "copy") {
          await copyArtworkSvg(artwork);
          notify("已复制 SVG，目标工具的文字支持可能不同");
        } else if (format === "png") {
          notify("正在生成高清 PNG…");
          const receipt = await exportArtworkAsPng(artwork, baseName, 2);
          const kb = Math.max(1, Math.round(receipt.bytes / 1024));
          notify(
            `已导出 ${receipt.filename}（${receipt.width}×${receipt.height} px · ${kb} KB）`,
            receipt.redownload
              ? { label: "再次下载", onClick: receipt.redownload }
              : undefined,
          );
        } else {
          notify("正在导出可编辑 SVG…");
          const receipt = await exportArtworkAsSvg(artwork, baseName);
          const kb = Math.max(1, Math.round(receipt.bytes / 1024));
          notify(
            `已导出 ${receipt.filename}（${receipt.width}×${receipt.height} · ${kb} KB）`,
            receipt.redownload
              ? { label: "再次下载", onClick: receipt.redownload }
              : undefined,
          );
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : "图片导出失败";
        notify(`导出失败：${msg}`, {
          label: "重试导出",
          onClick: () => void get().exportNodeImage(nodeId, format, index, draft),
        });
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
