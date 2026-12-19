import { imageRoute, type AiConfig } from "@core/aiConfig.ts";
import { computeAssetCardWidth } from "@core/assetTransforms.ts";
import { placeNonOverlappingBatch } from "@core/canvasAlignment.ts";
import { fingerprintParts } from "@core/inputSignature.ts";
import { configForTask, quote } from "@core/platform.ts";
import { readImages } from "@core/references.ts";
import type { CanvasNode } from "@core/types.ts";
import type { ActionContext, CanvasState } from "./canvasState.ts";

export function imageEditQuote(base: AiConfig, stamp: string) {
  const cfg = configForTask(base, "edit");
  if (!cfg.enabled) return { error: "平台图片编辑服务暂不可用，请稍后重试" };
  try {
    const { model } = imageRoute(cfg, true);
    const price = cfg.platform ? quote(cfg.platform, "edit", 1) : undefined;
    const cost = price?.cost;
    const token = fingerprintParts([
      stamp,
      model,
      price?.offer.version,
      cost,
      cfg.platform?.quality,
      cfg.baseUrl,
    ]);
    return { token, model, cost };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export function createImageNodeActions(
  context: ActionContext,
): Pick<CanvasState, "attachImageSource"> {
  const { get, set, pushHistory, notify } = context;
  return {
    attachImageSource: async (id, file) => {
      const revision = context.getRevision();
      const { images } = await readImages([file]);
      const { nodes, edges } = get();
      const node = nodes.find(
        (n) => n.id === id && (n.kind === "material" || n.kind === "mutation"),
      );
      if (!node || revision !== context.getRevision()) return;
      const image = images[0];
      if (!image) return notify("无法读取图片，请选择有效的 JPG、PNG 或 WebP");
      if (edges.some((edge) => edge.to === id)) return notify("已有输入，请先断开原连线");
      const width = computeAssetCardWidth(image.analyzedSize);
      const [pos] = placeNonOverlappingBatch(nodes, [{ width, height: 480 }], {
        x: node.x - width - 80,
        y: node.y,
      });
      const source: CanvasNode = {
        ...image,
        ...pos!,
        width,
        id: Math.max(...nodes.map((n) => n.id)) + 1,
        kind: "asset",
        role: "作为主图",
      };
      set({
        ...pushHistory(),
        nodes: [...nodes, source],
        selectedIds: [id],
        edges: [...edges, { from: source.id, to: id }],
      });
    },
  };
}
