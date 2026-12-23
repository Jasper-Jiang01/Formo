import { MUTATION_WIDTH, mutationState } from "@core/mutation.ts";
import { DEFAULT_MATERIAL } from "@core/material.ts";
import { directionLabel } from "@core/explorationSettings.ts";
import { fingerprintParts, imageFingerprint } from "@core/inputSignature.ts";
import { requestWorkflow, type PlannerRequest } from "./workflowPlanner.ts";
import { PRODUCT_SUBJECT_RE, PRODUCT_SWAP_NOTE_RE } from "@core/productProtection.ts";
import { slotLabel, workflowInputs, type WorkflowPlan } from "@core/workflowPlan.ts";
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
import type { ActionContext } from "./canvasState.ts";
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
  planCreativeWorkflow(request: PlannerRequest): Promise<number | undefined>;
  buildWorkflow(prompt: string, plan: WorkflowPlan, sources: (number | File)[]): Promise<number>;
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
  function wire(from: CanvasNode, to: CanvasNode, imageRole?: CanvasEdge["imageRole"], fields: Pick<CanvasEdge, "dimension" | "workflowSlot" | "workflowStep" | "optionalInput" | "styleIndex"> = {}) {
    const check = connection(nodes, edges, from.id, to.id, fields.dimension);
    if (check.error) throw new Error(check.error);
    if (check.replace) throw new Error("同类输入过多，请只选择一个来源");
    edges.push({ from: from.id, to: to.id, ...fields, ...(imageRole && { imageRole }) });
  }
  function publish(id: number, automatic = false, workflow?: "brief" | "assistant") {
    const focus = automatic ? {} : {
      selectedIds: [id],
      lastAddedNode: { id, seq: (state.lastAddedNode?.seq ?? 0) + 1, assistant: workflow !== "brief", ...(workflow && { workflow: true }) },
      selectedDirections: [],
      selectedLayer: null,
      selectedGroupId: null,
      drawerOpen: false,
    };
    ctx.set({ ...ctx.pushHistory(), nodes, edges, ...focus });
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
    planCreativeWorkflow(request) {
      const { prompt, sources, automatic, briefId } = request;
      return requestWorkflow(ctx, request, prepare, (plan, target, images) => {
        const d = draft(ctx, briefId == null && sources.every(s => typeof s !== "number"));
        let cursor = 0;
        const inputs = sources.map(s => typeof s === "number" ? s : images[cursor++]!);
        // Explicitly bound slots keep their original ordinals, including gaps.
        const fixed = request.assigned;
        const boundInputs: (number | ImageInput | undefined)[] = [];
        if (fixed) {
          plan.slots = fixed.slots.map((slot, index) => {
            boundInputs[slot.index - 1] = fixed.bindings[index];
            const observed = plan.slots.find(s => s.index === slot.index)?.observation;
            return observed ? {...slot, observation:observed} : slot;
          });
        }
        const genId = assembleWorkflow(ctx, plan, prompt, fixed ? boundInputs : inputs, { ...target, automatic }, d);
        ctx.notify("AI 已搭建工作流，检查输入后再生成");
        return genId;
      });
    },

    async buildWorkflow(prompt, plan, sources) {
      if (sources.length && (sources.length > plan.slots.length || plan.slots.some(s => !s.optional && s.index > sources.length)))
        throw new Error("请按图号核对素材数量");
      const images = await prepare(sources);
      const d = draft(ctx, sources.every(s => typeof s !== "number"));
      let cursor = 0;
      const inputs = sources.map(s => typeof s === "number" ? s : images[cursor++]!);
      return assembleWorkflow(ctx, plan, prompt, inputs, {}, d);
    },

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
        ratio: ratio || undefined,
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

type BriefTarget = { brief?: CanvasNode; gen?: CanvasNode; forkFrom?: CanvasNode; automatic?: boolean };

// All edits are staged in one draft. No generation or model analysis is triggered here.
export function assembleWorkflow(
  ctx: ActionContext,
  plan: WorkflowPlan,
  prompt: string,
  inputs: (number | ImageInput | undefined)[],
  { brief, gen, forkFrom, automatic }: BriefTarget,
  d = draft(ctx),
) {
  const { slots, mode, ratio } = plan;
  const origin = brief || forkFrom ? "brief" : "assistant";
  const count = plan.count ?? gen?.directionCount ?? (brief ? 3 : 1);
  const max = Math.min(12, ctx.get().aiConfig.platform?.tier?.maxDirections ?? 12);
  if (!Number.isInteger(count) || count < 1 || count > max)
    throw new Error("单次最多探索 " + max + " 个方向，请减少数量");
  const prior = gen ? workflowInputs(d.nodes, d.edges, gen.id) : [];
  const incoming = gen ? d.edges.filter(e => e.to === gen.id && e.from !== brief?.id) : [];
  if (gen && (gen.disabled || gen.status === "running" || gen.branchBase || gen.exploreView === "matrix"))
    throw new Error("请先选择可编辑的普通探索节点");
  if (gen && prior.length) {
    // A repeated blur or click must never duplicate a branch or replace hand-edited wires.
    const matches = slots.every(s => {
      const wires = prior.filter(e => e.workflowSlot === s.index);
      const bound = inputs[s.index - 1];
      if (bound && wires.some(e => e.from !== bound)) return false;
      return (!(s.main || s.reference) || wires.some(e => e.to === gen.id && e.imageRole === (s.main ? "main" : "reference"))) &&
        s.dimensions.every(dim => wires.some(e => dim === "palette"
          ? d.nodes.some(n => n.id === e.to && n.kind === "palette")
          : e.dimension === dim && incoming.some(out => out.from === e.to && out.dimension === dim)));
    }) && prior.length === slots.reduce((n,s) => n + s.dimensions.length + Number(s.main || s.reference), 0);
    if (!matches) throw new Error("已保留原有连线。图片分工有变化，请新建设计需求或手动调整连线");
    const changed = (plan.count && count !== gen.directionCount) || (ratio && ratio !== gen.ratio) || mode !== gen.mode;
    if (changed && gen.directions?.length) throw new Error("已保留现有作品，请在探索中调整设置或新建设计需求");
    if (changed) {
      d.nodes[d.nodes.indexOf(gen)] = { ...gen, mode, imageTask: mode, directionCount: count, ratio: ratio ?? gen.ratio,
        frameMode: ratio ? "crop" : gen.frameMode };
      d.publish(gen.id, automatic);
    } else if (!automatic) {
      ctx.set({ selectedIds: [gen.id], lastAddedNode: { id: gen.id, seq: (ctx.get().lastAddedNode?.seq ?? 0) + 1 } });
    }
    return gen.id;
  }
  if (gen?.directions?.length) throw new Error("已保留现有作品，请新建设计需求搭建流程");
  if (incoming.length) {
    if (incoming.some(e => e.dimension || !d.nodes.some(n => n.id === e.from && n.kind === "asset")) ||
        incoming.some((e,i) => !slots.some(s => s.index === i + 1) || (inputs[i] && inputs[i] !== e.from)))
      throw new Error("已有其他输入，已保留原有连线。请新建设计需求搭建流程");
    // Only the assets already directly attached to this empty exploration, in wire order.
    incoming.forEach((e,i) => {
      inputs[i] = e.from;
      d.edges.splice(d.edges.indexOf(e), 1);
    });
  }
  const refs = slots.flatMap(slot => {
    const value = inputs[slot.index - 1];
    return typeof value === "number" ? [sourceNode(d.nodes, value)] : [];
  });
  if (refs.some(n => n.kind !== "asset" || n.role === "Logo"))
    throw new Error("请选择主图或参考图片作为工作流素材");
  if (new Set(refs).size !== refs.length) throw new Error("图片重复，请用同一个图号描述要借用的多项特征");
  const x = brief?.x ?? forkFrom?.x ?? Math.max(584, ...refs.map(rightOf));
  const y = brief?.y ?? forkFrom?.y ?? (refs.length ? Math.min(...refs.map(n => n.y)) : 120);
  if (!brief) {
    brief = d.add({ kind: "brief", x, y, width: 320, text: prompt,
      lockedSnippets: forkFrom?.lockedSnippets?.slice(),
      lockedFacts: forkFrom?.lockedFacts ? { ...forkFrom.lockedFacts } : mode === "poster" ? extractBriefFacts(prompt) : undefined });
    Object.assign(brief, briefFields(brief));
  }
  const primary = slots.find(s => s.main);
  const source = primary && inputs[primary.index - 1];
  const assetMode = typeof source === "number" ? sourceNode(d.nodes, source) : undefined;
  // Explicit user protection choices always take precedence, even on a shared asset.
  const mayProtect = (n?: CanvasNode) => n?.subjectProtection == null &&
    (!n?.productProtectionMode || n.productProtectionMode === "auto");
  const hasProductEvidence = PRODUCT_SUBJECT_RE.test(prompt) || PRODUCT_SWAP_NOTE_RE.test(prompt);
  const settings: Partial<CanvasNode> = {
    ...(plan.styles && { styleDirections: plan.styles, exploreDimension: "style" }),
    ...(plan.axis ? {
      aiWorkflow: true, visionWorkflow: plan.vision, exploreDimension: plan.axis, divergence: plan.divergence,
      ...(plan.protectProduct && hasProductEvidence && primary && mayProtect(assetMode) && mayProtect(gen) &&
        { productProtectionMode: "ai_preserve" as const }),
    } : {}),
    mode, imageTask: mode, directionCount: count, ratio: ratio ?? gen?.ratio,
    frameMode: (!ratio && !gen?.ratio && mode === "visual" && slots.some(s => s.main) ? "original" : "crop") as CanvasNode["frameMode"] };
  let target: CanvasNode;
  if (!gen) {
    target = d.add({ kind: "generate", x: x + 548, y: brief.y + (plan.styles?.length ? 260 : 0), width: EXPLORATION_CARD_WIDTH,
      source: "待探索", directions: [], borrowIdx: 0, keepIdx: 0, status: "idle", ...settings });
    d.wire(brief, target);
  } else {
    target = { ...gen, ...settings };
    d.nodes[d.nodes.indexOf(gen)] = target;
  }
  let dna: CanvasNode | undefined;
  const toolY = brief.y + 414;
  for (const slot of slots) {
    const input = inputs[slot.index - 1];
    const pos = plan.styles?.length
      ? slot.main ? { x:x-440, y:brief.y+330 } : { x, y:brief.y+540 }
      : { x:x-540, y };
    const source = typeof input === "number" ? sourceNode(d.nodes, input)
      : d.add(input ? asset(input, pos.x, pos.y, slot.main) : {
        kind: "asset", ...pos, width: 320, name: slotLabel(slot, plan.styles),
        role: slot.main ? "作为主图" : "只作参考", referenceOnly: !slot.main,
      });
    const workflowSlot = slot.index;
    if (slot.main || slot.reference)
      d.wire(source, target, slot.main ? "main" : "reference", { workflowSlot,
        ...(slot.optional && !input && { optionalInput: true }),
        ...(slot.styleIndex != null && { styleIndex: slot.styleIndex }),
      });
    for (const dimension of slot.dimensions) {
      if (dimension === "palette") {
        const palette = d.add({ kind: "palette", x, y: toolY, width: 428,
          name: "图 " + workflowSlot + " · 提取配色", colors: [], pendingSample: true });
        d.wire(source, palette, undefined, { workflowSlot });
        d.wire(palette, target);
      } else {
        dna ??= d.add({ kind: "dna", x, y: toolY, width: 380, status: "idle", name: "风格拆解" });
        d.wire(source, dna, undefined, { dimension, workflowSlot });
        d.wire(dna, target, undefined, { dimension });
      }
    }
    // Cache only on the new DNA card, tied to the original image rather than its thumbnail.
    if (dna && plan.vision && source.image && slot.observation) {
      const key = fingerprintParts([imageFingerprint(source.image)]);
      dna.dnaAnalysis ??= {};
      dna.dnaAnalysis[key] = { ...dna.dnaAnalysis[key], ...slot.observation };
    }
  }
  const steps: NonNullable<WorkflowPlan["steps"]> = plan.steps?.length ? plan.steps :
    (plan.material ? [{kind:"material", preset:plan.material, from:0}] : []);
  const outputs = [target];
  for (const step of steps) {
    const refs = Array.isArray(step.from) ? step.from : [step.from];
    const parents = refs.map(index => {
      const n = outputs[index];
      if (!n) throw new Error("规划步骤缺少上游节点");
      return n;
    });
    const output = d.add({
      kind: step.kind, status:"idle",
      x: Math.max(...parents.map(rightOf)), y: Math.min(...parents.map(n => n.y)),
      width: { material:380, mutation:MUTATION_WIDTH, edit:320, mix:360, mockup:480 }[step.kind],
      ...(step.kind === "mockup" && {mockup:createDefaultMockupState(step.scene)}),
      ...(step.kind === "mutation" && {mutation:mutationState()}),
      ...(step.kind === "material" && {materialSettings:{...DEFAULT_MATERIAL,preset:step.preset}}),
      ...(step.kind !== "mix" && step.from === 0 && {
        upstreamDirectionLabel: step.kind === "mockup"
          ? (step.direction ? directionLabel(step.direction - 1) : undefined) : "A",
      }),
    });
    for (const parent of parents) d.wire(parent,output,undefined,{workflowStep:true});
    outputs.push(output);
  }
  d.publish(target.id, automatic && !plan.axis, origin);
  return target.id;
}
