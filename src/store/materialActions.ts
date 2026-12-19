import { imageEditQuote as materialQuote } from "./imageNodeActions.ts";
export { materialQuote };
import {
  MATERIALS,
  materialInput,
  materialPrompt,
  materialSettings,
  materialSource,
} from "@core/material.ts";
import { renderMaterial } from "@core/materialRender.ts";
import { configForTask, creditShortfall, reportCreditShortfall } from "@core/platform.ts";
import type { CanvasNode } from "@core/types.ts";
import type { ActionContext, CanvasState } from "./canvasState.ts";
import { loadModelClient } from "./loadModelClient.ts";

type MaterialActions = Pick<CanvasState, "applyMaterial">;
export function createMaterialActions(context: ActionContext): MaterialActions {
  const { get, set, pushHistory, begin, jobs, notify, approve, scheduleDownstreamExplore } =
    context;
  return {
    applyMaterial: async (id, method, confirmation) => {
      const { nodes, edges, service } = get();
      const aiConfig = configForTask(get().aiConfig, "edit");
      const node = nodes.find((n) => n.id === id && n.kind === "material");
      if (!node || node.disabled || node.status === "running") return;
      const source = materialSource(nodes, edges, id);
      const input = materialInput(node, source);
      if (!input) return notify("请先连接一张可用的主图");
      const settings = materialSettings(node.materialSettings);
      const item = MATERIALS.find((m) => m.id === settings.preset)!;
      const offer = method === "ai" ? materialQuote(aiConfig, input.stamp) : undefined;
      if (offer) {
        if (!offer.token || offer.token !== confirmation)
          return notify(offer.error || "图片或报价已变更，请重新确认");
        const balance = service?.usage.available;
        if (creditShortfall(offer.cost, balance))
          return reportCreditShortfall("材质重塑", offer.cost, balance);
      }

      const signal = begin(id);
      const current = () => get().nodes.find((n) => n.id === id && n.kind === "material");
      const stillValid = () => {
        const now = current();
        return (
          !signal.aborted &&
          now &&
          !now.disabled &&
          materialInput(now, materialSource(get().nodes, get().edges, id))?.stamp === input.stamp
        );
      };
      const status = (patch: Partial<CanvasNode>) =>
        set((s) => ({
          nodes: s.nodes.map((n) => (n.id === id ? { ...n, ...patch } : n)),
        }));
      try {
        if (offer) {
          const ok = await approve(
            [{ image: input.image, required: true, scope: "材质转换原图" }],
            signal,
            offer.model!,
            offer.cost,
            { title: "材质重塑", fullImage: true, alreadyConfirmed: true },
          );
          if (!ok || !stillValid()) return;
        }
        status({
          status: "running",
          runMessage: method === "ai" ? "正在重塑材质…" : "正在应用材质…",
        });
        let image: string, size: [number, number] | undefined, warning: string | undefined;
        if (method === "ai") {
          const client = await loadModelClient();
          if (!stillValid()) return;
          const result = await client.generateImageWithAi(
            materialPrompt(settings),
            aiConfig,
            input.image,
            signal,
            { requireSource: true, frame: "original", intent: "photo_edit" },
          );
          if (!result.data || result.error) throw new Error(result.error || "模型没有返回图片");
          if (settings.subjectOnly) {
            // The model sees the original. Only pixels inside the local mask may replace it.
            ({ image, size } = await renderMaterial(
              input.image,
              settings,
              2048,
              signal,
              input.mask,
              result.data,
            ));
          } else {
            image = result.data;
            size = result.size;
          }
          const { checkQuality } = await import("@core/imageQuality.ts");
          const qa = await checkQuality(image, input.image, signal, {
            skipOcr: true,
            scope: settings.subjectOnly ? "subject" : "both",
            isModel3dSource: source?.kind === "model3d",
          });
          warning = qa.warnings[0];
        } else {
          ({ image, size } = await renderMaterial(input.image, settings, 2048, signal, input.mask));
        }
        if (!stillValid()) return;
        const ratio = size ? size[0] / size[1] : 1;
        const patch: Partial<CanvasNode> = {
          name: item.name,
          role: "作为主图",
          image,
          analyzedSize: size,
          analyzedRatio:
            ratio > 1.25 ? "16:9" : ratio > 0.88 ? "1:1" : ratio < 0.65 ? "9:16" : "3:4",
          materialResult: { stamp: input.stamp, method, warning },
          status: "ready",
          stale: false,
          runMessage: undefined,
        };
        set((s) => ({
          ...pushHistory(node),
          nodes: s.nodes.map((n) => (n.id === id ? { ...n, ...patch } : n)),
        }));
        scheduleDownstreamExplore([id]);
        notify("已应用" + item.name + "，原图保持不变");
      } catch (e) {
        if (!stillValid()) return;
        const message = (e as Error).message || "处理失败，请检查原图后重试";
        status({ status: "error", runMessage: message });
        notify("材质转换未完成 · " + message);
      } finally {
        if (jobs.get(id)?.signal === signal) {
          jobs.delete(id);
          if (!stillValid() && current()?.status === "running")
            status({ status: current()?.stale ? "stale" : "idle", runMessage: undefined });
        }
      }
    },
  };
}
