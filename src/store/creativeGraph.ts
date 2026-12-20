import { computeAssetCardWidth } from "@core/assetTransforms.ts";
import { briefFields, extractBriefFacts } from "@core/briefFacts.ts";
import { EXPLORATION_CARD_WIDTH } from "@core/canvasGroups.ts";
import { connection } from "@core/graph.ts";
import {
  createDefaultMockupState,
  resolveMockupInput,
  type MockupSceneId,
} from "@core/mockupEngine.ts";
import { readImages, type ImageInput } from "@core/references.ts";
import { canvasStarter } from "./canvasStarter.ts";
import { MAX_DIRECTIONS } from "@core/subscriptions.ts";
import type { CanvasEdge, CanvasNode } from "@core/types.ts";
import type { ActionContext, CanvasState } from "./canvasState.ts";
import {
  collectUpstreamNodes,
  estimatedHeight,
  estimatedWidth,
  freeSlot,
  inputConflict,
  primaryInputs,
} from "./graphHelpers.ts";

type CreativeOutput = {
  outputId: number;
  editId?: number;
  createdIds: number[];
};
type OutputOptions = { scene?: MockupSceneId };
type Extension = OutputOptions & { sourceId: number; direction?: number; replaceId?: number };

export interface CreativeGraphActions {
  importCreativeAssets(files: File[]): Promise<number[]>;
  buildCreativeGraph(input: {
    prompt: string;
    mode: "visual" | "poster";
    count: number;
    ratio?: string;
    sources: (number | File)[];
    /** Index into sources. Null means every image is only a reference. */
    main?: number | null;
    direction?: number;
  }): Promise<{ genId: number; createdIds: number[] }>;
  extendCreativeGraph(input: Extension): CreativeOutput;
  extendCreativeAsset(
    file: File,
    options: OutputOptions,
  ): Promise<CreativeOutput & { sourceId: number }>;
}

function sourceNode(nodes: CanvasNode[], id: number) {
  const node = nodes.find((n) => n.id === id);
  if (!node) throw new Error("引用的节点已移除，请重新选择");
  if (node.disabled) throw new Error("引用的节点已暂停，请先启用");
  return node;
}

function pickDirection(node: CanvasNode, index?: number) {
  const dirs = node.directions ?? [];
  if (index == null && dirs.length > 1) throw new Error("请先选择要使用的探索方向");
  const dir = dirs[index ?? 0];
  if (!dir?.artwork || dir.error) throw new Error("该方向暂无可用画稿，请先生成或换一个方向");
  return dir;
}

// Stage everything before publishing. A failed connection or missing source must not
// leave half a workflow on the canvas or add a phantom undo entry.
function draft(ctx: ActionContext, fresh = false) {
  const state = ctx.get();
  const start = fresh && !!canvasStarter(state);
  const nodes = start ? [] : [...state.nodes];
  const edges = start ? [] : [...state.edges];
  const createdIds: number[] = [];
  let nextId = Math.max(0, ...state.nodes.map((n) => n.id)) + 1;
  function add(fields: Omit<CanvasNode, "id">) {
    const node = { ...fields, id: nextId++ };
    node.y = freeSlot(
      nodes,
      node.x,
      node.y,
      estimatedWidth(node),
      estimatedHeight(node),
    );
    nodes.push(node);
    createdIds.push(node.id);
    return node;
  }
  function wire(from: CanvasNode, to: CanvasNode, imageRole?: CanvasEdge["imageRole"]) {
    const check = connection(nodes, edges, from.id, to.id);
    if (check.error) throw new Error(check.error);
    if (check.replace) throw new Error("同类输入过多，请只选择一个来源");
    edges.push({ from: from.id, to: to.id, ...(imageRole && { imageRole }) });
  }
  function publish(id: number) {
    ctx.set({
      ...ctx.pushHistory(),
      nodes,
      edges,
      selectedIds: [id],
      lastAddedNode: { id, seq: (state.lastAddedNode?.seq ?? 0) + 1, assistant: true },
      selectedDirections: [],
      selectedLayer: null,
      selectedGroupId: null,
      drawerOpen: false,
    });
  }
  return { nodes, edges, createdIds, add, wire, publish };
}

function rightOf(node: CanvasNode) {
  return node.x + estimatedWidth(node) + 112;
}

function asset(image: ImageInput, x: number, y: number, primary: boolean): Omit<CanvasNode, "id"> {
  return {
    ...image,
    kind: "asset",
    x,
    y,
    width: computeAssetCardWidth(image.analyzedSize),
    role: primary ? "作为主图" : "只作参考",
    referenceOnly: !primary,
  };
}

const draftKinds = new Set(["generate", "edit", "mix", "model3d", "material", "mutation"]);

export function createCreativeGraphActions(ctx: ActionContext): CreativeGraphActions {
  async function prepare(sources: (number | File)[]) {
    const revision = ctx.getRevision();
    const { projectId } = ctx.get();
    const { images, failed } = await readImages(sources.filter((s) => typeof s !== "number"));
    if (revision !== ctx.getRevision() || projectId !== ctx.get().projectId)
      throw new Error("画布已切换，已取消导入");
    if (failed.length) throw new Error("图片读取失败，请重新上传 " + failed.join("、"));
    return images;
  }

  return {
    async importCreativeAssets(files) {
      if (!files.length) return [];
      const images = await prepare(files);
      const d = draft(ctx, true);
      images.forEach((image, i) => d.add(asset(image, 120, 120, i === 0)));
      d.publish(d.createdIds[0]!);
      return d.createdIds;
    },

    async buildCreativeGraph({ prompt, mode, count, ratio, sources, main, direction }) {
      if (!Number.isInteger(count) || count < 1 || count > MAX_DIRECTIONS)
        throw new Error("请指定有效的探索方向数量");
      const images = await prepare(sources);
      const d = draft(
        ctx,
        sources.every((s) => typeof s !== "number"),
      );
      const existing = sources.map((s) =>
        typeof s === "number" ? sourceNode(d.nodes, s) : undefined,
      );
      const refs = existing.filter((s) => !!s);
      const lockedPrimary = existing.findIndex((n) => n && draftKinds.has(n.kind));
      if (main === undefined) {
        main =
          lockedPrimary >= 0
            ? lockedPrimary
            : existing.findIndex(
                (n) => !n || (n.kind === "asset" && !n.referenceOnly && n.role !== "Logo"),
              );
        if (main === -1) main = null;
      }
      if (main != null && (!Number.isInteger(main) || main < 0 || main >= sources.length))
        throw new Error("未找到指定的主图，请重新选择");
      if (refs.some((n) => n.kind === "asset" && n.role === "Logo"))
        throw new Error("Logo 不参与生成，请改选一张主图或参考图");
      if (existing.some((n, i) => n && draftKinds.has(n.kind) && i !== main))
        throw new Error("画稿会作为主图使用，其他风格图请使用参考图片或情绪板");

      const x = refs.length ? Math.max(...refs.map((n) => n.x + estimatedWidth(n))) - 320 : 120;
      const y = refs.length ? Math.min(...refs.map((n) => n.y)) : 120;
      const previousBrief = refs.find((n) => n.kind === "brief");
      const text = prompt.trim();
      if (!text && !previousBrief) throw new Error("请先描述想创作的画面");
      if (!previousBrief) {
        const brief = d.add({
          kind: "brief",
          x,
          y,
          width: 320,
          text,
          lockedFacts: mode === "poster" ? extractBriefFacts(text) : undefined,
        });
        Object.assign(brief, briefFields(brief));
        existing.push(brief);
      }
      let cursor = 0;
      const inputs = existing.map(
        (node, i) => node ?? d.add(asset(images[cursor++]!, x, y, i === main)),
      );
      const primary = main == null ? undefined : inputs[main];
      if (primary && primary.kind !== "asset" && !draftKinds.has(primary.kind))
        throw new Error("请选择一张图片或有效画稿作为主图");
      const upstreamDirectionLabel =
        primary?.kind === "generate" ? pickDirection(primary, direction).label : undefined;
      const gen = d.add({
        kind: "generate",
        width: EXPLORATION_CARD_WIDTH,
        x: Math.max(...inputs.map(rightOf)),
        y,
        mode,
        imageTask: mode,
        directionCount: count,
        ratio: ratio || (mode === "visual" ? "1:1" : "3:4"),
        frameMode: primary && !ratio && mode === "visual" ? "original" : "crop",
        status: "idle",
        source: "待探索",
        directions: [],
        borrowIdx: 0,
        keepIdx: 0,
        upstreamDirectionLabel,
        note: previousBrief ? text : undefined,
      });
      inputs.forEach((n, i) =>
        d.wire(n, gen, n.kind === "asset" ? (i === main ? "main" : "reference") : undefined),
      );
      const upstream = collectUpstreamNodes(d.nodes, d.edges, gen.id);
      const conflict = inputConflict(upstream, upstreamDirectionLabel);
      if (conflict) throw new Error(conflict);
      if (upstream.some((n) => n.kind === "asset" && !n.image))
        throw new Error("引用的图片为空，请先上传图片");
      if (primary && !primaryInputs(upstream, upstreamDirectionLabel).length)
        throw new Error("所选主图暂无可用画稿，请先完成上游操作");
      d.publish(gen.id);
      return { genId: gen.id, createdIds: d.createdIds };
    },

    extendCreativeGraph(input) {
      return extend(draft(ctx), input);
    },

    async extendCreativeAsset(file, options) {
      const [image] = await prepare([file]);
      const d = draft(ctx, true);
      const sourceId = d.add(asset(image!, 120, 120, true)).id;
      return { sourceId, ...extend(d, { ...options, sourceId }) };
    },
  };
}

function extend(
  d: ReturnType<typeof draft>,
  { sourceId, direction, scene, replaceId }: Extension,
): CreativeOutput {
  let source = sourceNode(d.nodes, sourceId);
  if (source.kind === "mockup") {
    const wire = d.edges.find((e) => e.to === source.id);
    if (!wire) throw new Error("实景样机已断开，请重新选择画稿");
    source = sourceNode(d.nodes, wire.from);
    // A directly connected exploration is already showing this slot on the mockup.
    if (source.kind === "generate") direction ??= source.keepIdx ?? 0;
  }
  const picked = source.kind === "generate" ? pickDirection(source, direction) : undefined;
  const { visual, message } = resolveMockupInput(
    picked ? { ...source, keepIdx: direction ?? 0 } : source,
  );
  if (!visual) throw new Error(message);

  if (replaceId != null) {
    const target = sourceNode(d.nodes, replaceId);
    if (target.kind !== "mockup" || !scene) throw new Error("请选择需要更换场景的样机");
    const currentId = d.edges.find((e) => e.to === target.id)?.from;
    const current = currentId != null ? sourceNode(d.nodes, currentId) : undefined;
    if (
      current !== source &&
      !(
        picked &&
        current?.editLink?.sourceId === source.id &&
        current.editLink.directionId === picked.id &&
        d.edges.some((e) => e.from === source.id && e.to === current.id)
      )
    )
      throw new Error("样机的来源已改变，请重新选择");
    d.nodes[d.nodes.indexOf(target)] = {
      ...target,
      mockup: {
        ...createDefaultMockupState(scene),
        ...target.mockup,
        sceneId: scene,
        viewMode: "single",
      },
    };
    d.publish(target.id);
    return {
      outputId: target.id,
      editId: current?.kind === "edit" ? current.id : undefined,
      createdIds: [],
    };
  }

  let base = source;
  if (
    picked ||
    source.kind === "model3d" ||
    (!scene && source.kind !== "edit")
  ) {
    base = d.add({
      kind: "edit",
      width: 280,
      x: rightOf(source),
      y: source.y,
      editLink: { sourceId: source.id, label: picked?.label },
      artwork: visual.artwork,
      verifiedCount: 0,
    });
    d.wire(source, base);
  }
  let output = base;
  if (scene) {
    output = d.add({
      kind: "mockup",
      width: 480,
      x: rightOf(base),
      y: base.y,
      status: "idle",
      mockup: createDefaultMockupState(scene),
    });
    d.wire(base, output);
  }
  if (d.createdIds.length) d.publish(output.id);
  return {
    outputId: output.id,
    editId: base.kind === "edit" ? base.id : undefined,
    createdIds: d.createdIds,
  };
}
