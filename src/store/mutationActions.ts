import {
  CONCEPTS,
  mutatePoster,
  mutationInput,
  mutationKey,
  mutationPrompt,
  mutationSource,
  mutationState,
  type MutationInput,
  type MutationSlot,
} from "@core/mutation.ts";
import { prepareMutation, visualMutation } from "@core/mutationRender.ts";
import { configForTask, creditShortfall, reportCreditShortfall } from "@core/platform.ts";
import type { CanvasNode, ArtworkSpec } from "@core/types.ts";
import type { ActionContext, CanvasState } from "./canvasState.ts";
import { loadModelClient } from "./loadModelClient.ts";
import { imageEditQuote } from "./imageNodeActions.ts";

export function mutationQuote(
  cfg: CanvasState["aiConfig"],
  input: MutationInput,
  pick: MutationSlot,
) {
  return imageEditQuote(cfg, "mutation/" + input.sourceStamp + "/" + mutationKey(pick));
}

export function createMutationActions(context: ActionContext): Pick<CanvasState, "adoptMutation"> {
  const { get, set, pushHistory, begin, jobs, notify, approve, scheduleDownstreamExplore } =
    context;
  return {
    adoptMutation: async (id, index, token) => {
      const { nodes, edges, service } = get();
      const aiConfig = configForTask(get().aiConfig, "edit");
      const node = nodes.find((n) => n.id === id && n.kind === "mutation");
      if (!node || node.disabled || node.status === "running" || jobs.has(id)) return;
      const source = mutationSource(nodes, edges, id);
      const input = mutationInput(node, source);
      const pick = mutationState(node.mutation).slots[index];
      if (!input || !pick) return notify("请选择一个可用的灵感方向");
      const ai = token !== undefined;
      const offer = ai ? mutationQuote(aiConfig, input, pick) : undefined;
      const original = input.artwork.image;
      if (offer) {
        if (!original) return notify("AI 演绎需要原稿包含图片");
        if (!offer.token || token !== offer.token)
          return notify(offer.error || "原稿、方向或价格已改变，请重新确认");
        const balance = service?.usage.available;
        if (creditShortfall(offer.cost, balance))
          return reportCreditShortfall("灵感演绎", offer.cost, balance);
      }
      const signal = begin(id);
      const current = () => get().nodes.find((n) => n.id === id && n.kind === "mutation");
      const valid = () => {
        const now = current();
        if (signal.aborted || !now || now.disabled) return false;
        const slot = mutationState(now.mutation).slots[index];
        return (
          slot &&
          mutationKey(slot) === mutationKey(pick) &&
          mutationInput(now, mutationSource(get().nodes, get().edges, id))?.sourceStamp ===
            input.sourceStamp
        );
      };
      const patch = (change: Partial<CanvasNode>, history = false) =>
        set((s) => ({
          ...(history ? pushHistory(node) : {}),
          nodes: s.nodes.map((n) => (n.id === id ? { ...n, ...change } : n)),
        }));
      try {
        let art: ArtworkSpec, warning: string | undefined;
        if (offer && original) {
          // Check locked text before submitting a paid edit.
          if (input.poster) mutatePoster(input, pick);
          const approved = await approve(
            [{ image: original, scope: "灵感突变原图", required: true }],
            signal,
            offer.model!,
            offer.cost,
            { title: "灵感演绎", fullImage: true, alreadyConfirmed: true },
          );
          if (!approved || !valid()) return;
          patch({ status: "running", runMessage: "正在演绎所选方向…" });
          const client = await loadModelClient();
          if (!valid()) return;
          const result = await client.generateImageWithAi(
            mutationPrompt(input, pick),
            aiConfig,
            original,
            signal,
            { intent: "photo_edit", frame: "original", requireSource: true },
          );
          if (!valid()) return;
          if (result.error || !result.data)
            throw new Error(result.error || "图片模型未返回有效画面");
          const { checkQuality } = await import("@core/imageQuality.ts");
          const report = await checkQuality(result.data, original, signal, {
            skipOcr: true,
            scope: "both",
            isModel3dSource: source?.kind === "model3d",
          });
          warning = report.warnings[0];
          art = input.poster
            ? mutatePoster(input, pick, result.data)
            : visualMutation(input, result.data, result.size, true);
        } else {
          patch({ status: "running", runMessage: "正在生成采用稿…" });
          const render = await prepareMutation(input, 2048, signal);
          if (!valid()) return;
          art = render(pick);
        }
        // Preserve a layered poster for Edit/Mix, and send its composed pixels to Explore.
        let image = art.image,
          size = art.nativeSize;
        if (input.poster) {
          const { rasterizeArtworkToDataUrl } = await import("@core/exportImage.ts");
          const raster = await rasterizeArtworkToDataUrl(art, 2);
          image = raster.dataUrl;
          if (raster.size) size = [raster.size[0] * 2, raster.size[1] * 2];
        }
        if (!valid()) return;
        if (!image) throw new Error("无法生成新稿，请检查原图");
        const name = CONCEPTS[pick.theme]!.name;
        patch(
          {
            artwork: art,
            image,
            analyzedSize: size,
            analyzedRatio: art.ratio,
            name,
            lockedColors: input.lockedColors,
            mutationResult: {
              sourceStamp: input.sourceStamp,
              pick,
              method: ai ? "ai" : "local",
              warning,
            },
            status: "ready",
            runMessage: undefined,
            stale: false,
          },
          true,
        );
        scheduleDownstreamExplore([id]);
        notify("已采用「" + name + "」，原稿已保留");
      } catch (e) {
        if (!valid()) return;
        const message = (e as Error).message || "突变失败，请检查输入";
        patch({ status: "error", runMessage: message });
        notify("灵感突变未完成 · " + message);
      } finally {
        if (jobs.get(id)?.signal === signal) {
          jobs.delete(id);
          const now = current();
          if (now?.status === "running")
            patch({
              status: now.stale ? "stale" : now.image ? "ready" : "idle",
              runMessage: undefined,
            });
        }
      }
    },
  };
}
