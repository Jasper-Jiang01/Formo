import { needsWorkflowPlanner, plannerAvailable } from "@core/workflowRouting.ts";
import { countOf, parseCreativePlan, ratioOf } from "@core/creativePlan.ts";
import { planWorkflow, workflowSummary } from "@core/workflowPlan.ts";
import { assembleWorkflow } from "./creativeGraph.ts";
import { planBrief, rememberStyle } from "@core/agentAssist.ts";
import { EXPLORATION_CARD_WIDTH } from "@core/canvasGroups.ts";
import { connection } from "@core/graph.ts";
import { collectUpstreamNodes, estimatedHeight, freeSlot } from "./graphHelpers.ts";
import type { ActionContext, CanvasState } from "./canvasState.ts";
import { resolvePacketMode } from "@core/briefPacket.ts";
import { canvasRequest, directionPlan } from "./explorationPipeline.ts";
import { configForTask, quote } from "@core/platform.ts";
import { loadedModelClient, loadModelClient } from "./loadModelClient.ts";
import type { CanvasNode } from "@core/types.ts";
import { briefFields, briefContent, editableFacts, extractBriefFacts } from "@core/briefFacts.ts";
import {
  formatBriefSourceLabel,
  organizeBriefLocally,
  parseBriefFile,
  polishBriefLocally,
} from "@core/briefDocument.ts";

type Actions = Pick<CanvasState,
  | "applyBriefCommand"
  | "selectIdea"
  | "updateBriefText"
  | "lockBriefFacts"
  | "setBriefFact"
  | "attachBriefDocument"
  | "removeBriefDocument"
  | "organizeBrief"
  | "adoptBriefSuggestion"
  | "dismissBriefSuggestion"
  | "restoreBriefOriginal"
  | "lockBriefSnippet"
  | "unlockBriefSnippet"
  | "polishBrief"
  | "wireBrief" | "saveProjectDna" | "rateDirection"
  | "startExploreFromBrief"
>;

/** Only a simple, priced text-to-image launch can skip a second confirmation. */
export function inspirationQuote(state: CanvasState, id: number): string | undefined {
  const { aiConfig, edges, nodes } = state;
  if (!aiConfig.enabled) return;
  const targets = edges.filter((edge) => edge.from === id);
  if (targets.length > 1) return;
  const gen = targets[0] && nodes.find((node) => node.id === targets[0]?.to);
  if (gen && (gen.kind !== "generate" || gen.branchBase || gen.exploreView === "matrix" ||
      resolvePacketMode(nodes.find((n) => n.id === id), gen) !== "visual" ||
      edges.some((edge) => edge.to === gen.id && edge.from !== id))) return;
  const count = gen ? directionPlan(gen, aiConfig).count : 3;
  try {
    const run = canvasRequest(aiConfig, [], true, undefined, false, count);
    if (run.cfg.enabled && run.cost) return `探索 ${count} 个方向 · 预计 ${run.cost} 积分`;
  } catch {
    // Missing route or over budget. The normal run path reports the specific reason.
  }
}

export function createBriefActions(context: ActionContext): Actions {
  const {
    get, set, pushHistory, notify, begin, cancel,
    jobs, fileReads, approve, exploreTarget, scheduleDownstreamExplore,
  } = context;
  const commitBrief = (id: number, patch: Partial<CanvasNode>, typing = false) => {
    const target = get().nodes.find((n) => n.id === id && n.kind === "brief");
    if (!target) return;
    cancel(id);
    const next = { ...target, aiSuggestion: undefined, ...patch, status: "ready" as const };
    set((state) => ({
      ...(typing ? {} : pushHistory()),
      nodes: state.nodes.map((n) => n === target ? { ...next, ...briefFields(next) } : n),
    }));
    scheduleDownstreamExplore([id], !typing);
  };

  const requestBrief = async (target: CanvasNode, action: "整理" | "润色") => {
    const cfg = configForTask(get().aiConfig, "plan");
    const signal = begin(target.id);
    try {
      const price = cfg.platform ? quote(cfg.platform, "plan") : undefined;
      if (typeof document !== "undefined" &&
          !(await approve(
            [], signal, "需求" + action + " · " + (price?.label ?? cfg.model), price?.cost,
            {
              title: "需求" + action,
              description: action === "整理" ? "根据需求内容生成整理建议" : "润色当前文案，保留原文备份",
              confirmLabel: "确认" + action,
              attachment: action === "整理" && target.document?.status === "ready" ? target.document.name : undefined,
            },
          ))) {
        if (!signal.aborted) jobs.delete(target.id);
        return;
      }
      if (signal.aborted) return;
      const client = loadedModelClient ?? await loadModelClient();
      if (signal.aborted) return;
      set((state) => ({
        nodes: state.nodes.map((n) => n.id === target.id ? { ...n, status: "running" } : n),
      }));
      return { signal, cfg, client };
    } catch (error) {
      if (!signal.aborted) {
        jobs.delete(target.id);
        notify((error as Error).message);
      }
    }
  };

  return {
    applyBriefCommand: async (briefId, phrase) => {
      const clean = phrase.trim();
      if (!clean) return;
      const target = get().nodes.find((n) => n.id === briefId && n.kind === "brief");
      if (!target) return;
      if (/整理|提炼|摘要|梳理|结构/.test(clean)) {
        await get().organizeBrief(briefId);
        return;
      }
      if (/润色|改写|精简|生动|专业|扩写|口语/.test(clean)) {
        const style = /生动|画面|故事/.test(clean)
          ? "vivid"
          : /结构|分点|清晰/.test(clean)
            ? "structured"
            : "concise";
        await get().polishBrief(briefId, style);
        return;
      }
      const nextText = target.text?.trim() ? `${target.text.trim()}\n补充要求：${clean}` : clean;
      get().updateBriefText(briefId, nextText);
      await get().organizeBrief(briefId);
    },
    selectIdea: (id, idea) => {
      const target = get().nodes.find((n) => n.id === id);
      if (!target) return;
      const nextIdea = target.idea === idea ? "" : idea;
      set((s) => ({
        ...pushHistory(),
        nodes: s.nodes.map((n) => (n.id === id ? { ...n, idea: nextIdea } : n)),
      }));
      notify(
        nextIdea ? `已选用创意切入点「${nextIdea}」，已更新输入` : "已取消创意切入点，已更新输入",
      );
      scheduleDownstreamExplore([id]);
    },

    updateBriefText: (id, text) => {
      const target = get().nodes.find((n) => n.id === id && n.kind === "brief");
      if (!target) return;
      const trimmed = text.trim();
      const docText = target.document?.status === "ready" ? briefContent({ ...target, text: "" }).trim() : "";
      const hasDoc = Boolean(docText);
      if (!trimmed && !hasDoc) {
        commitBrief(
          id,
          {
            text,
            title: "",
            lockedFacts: {},
            lockedSnippets: [],
            lockedCount: 0,
          },
          true,
        );
        return;
      }

      const fullSource = hasDoc ? `${trimmed}\n${docText}` : trimmed;
      const patch: Partial<CanvasNode> = { text };

      // Prune locked snippets that were deleted from the brief text.
      if (target.lockedSnippets?.length) {
        const keptSnippets = target.lockedSnippets.filter((s) => {
          const clean = s.trim();
          return clean.length > 0 && fullSource.includes(clean);
        });
        if (keptSnippets.length !== target.lockedSnippets.length) {
          patch.lockedSnippets = keptSnippets;
        }
      }

      // If user replaced the entire brief in one paste/edit (none of the old locked facts remain),
      // drop stale lockedFacts so old template locks don't pollute the new brief.
      const oldFacts = target.lockedFacts;
      if (oldFacts && !hasDoc && target.text?.trim() && trimmed !== target.text.trim()) {
        const entries = Object.entries(oldFacts).filter(([, v]) => Boolean(v?.trim()));
        if (entries.length > 0) {
          const anyStillPresent = entries.some(([, v]) => trimmed.includes(v!.trim()));
          if (!anyStillPresent) {
            patch.lockedFacts = {};
            patch.title = "";
            patch.lockedCount = 0;
          }
        }
      }

      commitBrief(id, patch, true);
    },

    lockBriefFacts: (id) => {
      const node = get().nodes.find((n) => n.id === id && n.kind === "brief");
      if (!node) return;
      const suggestions = node.lockedFacts?.sub ? extractBriefFacts : editableFacts;
      commitBrief(id, { lockedFacts: { ...suggestions(briefContent(node)), ...node.lockedFacts } });
    },

    setBriefFact: (id, key, value) => {
      const target = get().nodes.find((n) => n.id === id && n.kind === "brief");
      if (!target) return;
      const facts = { ...target.lockedFacts };
      if (value?.trim()) facts[key] = value.trim();
      else delete facts[key];
      commitBrief(id, { lockedFacts: Object.keys(facts).length ? facts : undefined });
    },

    attachBriefDocument: async (id, file) => {
      if (!get().nodes.some((n) => n.id === id && n.kind === "brief")) return;
      const token = Symbol();
      fileReads.set(id, token);
      cancel(id);
      scheduleDownstreamExplore([id], false);
      const doc = await parseBriefFile(file);
      if (fileReads.get(id) !== token) return;
      fileReads.delete(id);
      commitBrief(id, { document: doc });
      if (doc.status === "error") notify("文档「" + doc.name + "」" + doc.error);
      else notify("已读取文档「" + doc.name + "」");
    },

    removeBriefDocument: (id) => {
      fileReads.delete(id);
      commitBrief(id, { document: undefined });
    },

    organizeBrief: async (id) => {
      if (typeof document !== "undefined" && !get().service && !get().aiConfig.enabled)
        await get().refreshPlatform();
      const { nodes, aiConfig } = get();
      const target = nodes.find((n) => n.id === id && n.kind === "brief");
      if (!target) return;
      if (fileReads.has(id)) return notify("文档读取中，请稍后再试");
      const hasDoc = target.document?.status === "ready";
      const hasText = Boolean(target.text?.trim());
      if (!hasDoc && !hasText) {
        notify("请先输入关键词或添加需求文档");
        return;
      }

      if (aiConfig.enabled) {
        const job = await requestBrief(target, "整理");
        if (!job || job.signal.aborted) return;
        const res = await job.client.organizeBriefWithAi(job.cfg, {
          text: target.text,
          docContent: hasDoc ? target.document?.content : undefined,
          docName: target.document?.name,
          lockedSnippets: target.lockedSnippets,
        }, job.signal);
        if (job.signal.aborted) return;
        jobs.delete(id);
        if (!res.data) {
          set((s) => ({
            nodes: s.nodes.map((n) => (n.id === id ? { ...n, status: "error" } : n)),
          }));
          notify(`AI 整理失败：${res.error || "请检查模型配置"}`);
          return;
        }
        set((s) => ({
          nodes: s.nodes.map((n) =>
            n.id === id
              ? {
                  ...n,
                  status: "ready",
                  aiSuggestion: {
                    text: res.data!.summary,
                    title: res.data!.title,
                    sourceLabel: formatBriefSourceLabel(target.document, target.text),
                  },
                }
              : n,
          ),
        }));
        notify("已生成 AI 整理建议，确认后可采用");
        return;
      }

      const local = organizeBriefLocally(target.text, target.document, target.lockedSnippets);
      set((s) => ({
        nodes: s.nodes.map((n) =>
          n.id === id
            ? {
                ...n,
                status: "ready",
                aiSuggestion: local,
              }
            : n,
        ),
      }));
      notify("已生成整理建议（本机模式）");
    },

    adoptBriefSuggestion: (id) => {
      const target = get().nodes.find((n) => n.id === id && n.kind === "brief");
      if (!target?.aiSuggestion) return;
      commitBrief(id, {
        originalText: target.originalText ?? target.text ?? "",
        text: target.aiSuggestion.text,
        adoptedSuggestion: true,
      });
      notify("已采用整理建议");
    },

    dismissBriefSuggestion: (id) => {
      set((s) => ({
        nodes: s.nodes.map((n) => (n.id === id ? { ...n, aiSuggestion: undefined } : n)),
      }));
    },

    restoreBriefOriginal: (id) => {
      const target = get().nodes.find((n) => n.id === id && n.kind === "brief");
      if (!target || target.originalText === undefined) return;
      commitBrief(id, {
        text: target.originalText,
        originalText: undefined,
        adoptedSuggestion: false,
      });
      notify("已恢复原文");
    },

    lockBriefSnippet: (id, snippet) => {
      const clean = snippet.trim();
      if (!clean) return;
      const target = get().nodes.find((n) => n.id === id && n.kind === "brief");
      if (!target) return;
      const existing = target.lockedSnippets || [];
      if (existing.includes(clean)) {
        notify("该片段已在锁定列表中");
        return;
      }
      commitBrief(id, { lockedSnippets: [...existing, clean] });
      notify(`已锁定原文「${clean.slice(0, 16)}」`);
    },

    unlockBriefSnippet: (id, snippet) => {
      const target = get().nodes.find((n) => n.id === id && n.kind === "brief");
      if (!target) return;
      commitBrief(id, { lockedSnippets: (target.lockedSnippets || []).filter((s) => s !== snippet) });
    },

    polishBrief: async (id, style = "concise", snippet) => {
      if (typeof document !== "undefined" && !get().service && !get().aiConfig.enabled)
        await get().refreshPlatform();
      const { nodes, aiConfig } = get();
      const target = nodes.find((n) => n.id === id && n.kind === "brief");
      if (!target?.text?.trim()) {
        notify("请先输入需求文字再润色");
        return;
      }
      if (fileReads.has(id)) return notify("文档读取中，请稍后再试");
      let text: string;
      if (aiConfig.enabled) {
        const job = await requestBrief(target, "润色");
        if (!job || job.signal.aborted) return;
        const res = await job.client.polishBriefWithAi(job.cfg, {
          text: target.text, snippet, style,
        }, job.signal);
        if (job.signal.aborted) return;
        jobs.delete(id);
        if (!res.data) {
          set((s) => ({
            nodes: s.nodes.map((n) => n.id === id ? { ...n, status: "error" } : n),
          }));
          return notify("AI 润色失败：" + (res.error || "请检查模型配置"));
        }
        text = res.data.text;
      } else {
        text = polishBriefLocally(target.text, style, snippet);
      }
      commitBrief(id, {
        originalText: target.originalText ?? target.text,
        text, adoptedSuggestion: true,
      });
      notify(aiConfig.enabled ? "已完成润色" : "已完成润色（本机模式）");
    },

    rateDirection: (nodeId, directionId, reason) => {
      const { nodes, agentNotes } = get();
      const node = nodes.find(n => n.id === nodeId && n.kind === "generate");
      if (!node || node.stale || !node.directions?.some(d => d.id === directionId)) return;
      const previous = agentNotes?.feedback ?? [];
      const other = previous.filter(f => f.nodeId !== nodeId || f.directionId !== directionId);
      if (!previous.some(f => f.nodeId === nodeId && f.directionId === directionId && f.reason === reason)) {
        other.push({ nodeId, directionId, reason, time: Date.now() });
      }
      set({ agentNotes: { ...agentNotes, feedback: other.slice(-200) } });
    },

    saveProjectDna: (id) => {
      const { nodes, agentNotes } = get();
      const card = nodes.find(n => n.id === id && n.kind === "dna");
      const memory = card && rememberStyle(card);
      if (id !== undefined && !memory) return notify("请先补充可用的风格特征");
      set({ agentNotes: { ...agentNotes, memory } });
      notify(memory ? "已记住本项目的风格，可在需求卡上选择使用" : "已清除项目记忆，已连线的副本保留");
    },

    wireBrief: (id, useMemory = false, automatic = false, bindings = [], localOnly = false) => {
      const { nodes, edges, agentNotes } = get();
      const brief = nodes.find(n => n.id === id && n.kind === "brief");
      if (!brief || brief.disabled || brief.status === "running" || fileReads.has(id) ||
          (!brief.text?.trim() && brief.document?.status !== "ready")) return;
      if (automatic) {
        const outgoing = edges.filter(e => e.from === id);
        if (outgoing.length > 1) return;
        const target = nodes.find(n => n.id === outgoing[0]?.to);
        if (target && (target.kind !== "generate" || target.directions?.length || target.disabled ||
          target.branchBase || target.status === "running" || target.exploreView === "matrix")) return;
      }
      const options = bindings && !Array.isArray(bindings) ? bindings : undefined;
      const manual = !!options?.manual && !automatic && !localOnly && !useMemory;
      const fork = manual && options?.fork;
      const existing = fork ? undefined : exploreTarget(id);
      if (existing === null) return;
      const target = nodes.find(n => n.id === existing?.to);
      const fixed = options?.fixedBindings && manual ? planWorkflow(brief.text ?? "") : undefined;
      const assigned = fixed && !("error" in fixed) ? {
        slots: fixed.slots, bindings: fixed.slots.map(slot => options?.fixedBindings?.[slot.index - 1]),
      } : undefined;
      const full = assigned?.bindings.every((id, i) => id != null && assigned.slots[i]?.index === i + 1);
      const sources = full && assigned && plannerAvailable(get().aiConfig,"vision")
        ? assigned.bindings.filter((id): id is number => id != null) : options?.planningImages ?? [];
      const readImages = sources.length > 0 && plannerAvailable(get().aiConfig, "vision") &&
        (manual || !automatic || needsWorkflowPlanner(brief.text ?? "", undefined, 2));
      if (automatic && sources.length && !readImages) return;
      if (sources.length && !readImages) return notify("读图条件已变化，请重新选择图片或使用本地搭建");
      if (manual && !readImages && !plannerAvailable(get().aiConfig)) return notify("请先选择图片或启用文字规划模型");
      const workflow = Array.isArray(bindings) && !useMemory &&
        planWorkflow(brief.text ?? "", undefined, !readImages && !target?.aiWorkflow,
          !readImages && !target?.aiWorkflow && (localOnly || !plannerAvailable(get().aiConfig)));
      if (workflow && Array.isArray(bindings)) {
        if ("error" in workflow) return notify(workflow.error);
        try {
          assembleWorkflow(context, workflow, brief.text!, [...bindings], {
            brief, gen: nodes.find(n => n.id === existing?.to), automatic,
          });
          notify(workflowSummary(workflow) + "，确认后再生成");
        } catch (error) {
          notify(error instanceof Error ? error.message : "流程搭建失败，请检查图片分工");
        }
        return;
      }
      if (bindings && !useMemory && target?.aiWorkflow) {
        if (!automatic) set(s => ({ selectedIds: [target.id], lastAddedNode: { id: target.id, seq: (s.lastAddedNode?.seq ?? 0) + 1 } }));
        return;
      }
      if (bindings && !useMemory && !localOnly && !brief.inspiration && !brief.document &&
          (manual || readImages || (needsWorkflowPlanner(brief.text ?? "") && plannerAvailable(get().aiConfig))) &&
          (!target || (!target.directions?.length && !target.branchBase && target.exploreView !== "matrix" &&
            !edges.some(e => e.to === target.id && e.from !== brief.id)))) {
        const prompt = brief.text!;
        const revision = context.getRevision();
        const main = sources.length ? parseCreativePlan(prompt, {
          hasImages: true, imageCount: sources.length, hasTask: false,
        })?.main : undefined;
        const pinned = options?.mainId == null ? -1 : sources.indexOf(options.mainId);
        void get().planCreativeWorkflow({ briefId: id, prompt, sources, automatic, fork, assigned,
          main: main === undefined && pinned >= 0 ? pinned + 1 : main == null ? main : main + 1 }).catch(error => {
          if (revision !== context.getRevision() || get().nodes.find(n => n.id === id)?.text !== prompt) return;
          if (sources.length || fork) return notify(error instanceof Error ? error.message : "规划失败，请检查需求和图片");
          notify(error instanceof Error ? error.message : "工作流规划失败", {
            label: "本地搭建",
            onClick: () => {
              if (revision === context.getRevision() && get().nodes.find(n => n.id === id)?.text === prompt)
                get().wireBrief(id, false, false, [], true);
            },
          });
        });
        return;
      }
      let next = Math.max(0, ...nodes.map(n => n.id)) + 1;
      const result = [...nodes];
      const wires = [...edges];
      const place = (node: CanvasNode) => {
        node.y = freeSlot(result, node.x, node.y, node.width, estimatedHeight(node));
        result.push(node);
        return node;
      };
      const gen = existing ? nodes.find(n => n.id === existing.to) : place({
        id: next++, kind: "generate", x: brief.x + Math.max(brief.width, 320) + 96, y: brief.y,
        width: EXPLORATION_CARD_WIDTH, status: "idle", directions: [], source: "待探索", keepIdx: 0, borrowIdx: 0,
      });
      if (!gen || gen.disabled || gen.status === "running" || gen.branchBase || gen.exploreView === "matrix")
        return notify("请先选择可编辑的普通探索节点");
      const wire = (source: CanvasNode) => {
        const check = connection(result, wires, source.id, gen.id);
        if (check.error || check.replace) return false;
        wires.push({ from: source.id, to: gen.id, ...(source.kind === "asset" ? { imageRole: "main" as const } : {}) });
        return true;
      };
      if (!existing && !wire(brief)) return;
      const upstream = collectUpstreamNodes(result, wires, gen.id);
      const plan = planBrief(brief, gen, upstream);
      const slot = { x: brief.x, y: brief.y + Math.max(340, estimatedHeight(brief) + 50), width: 320 };
      // A reference-only wire may point to an asset that is the main image elsewhere.
      const needsMain = plan.needsAsset && !wires.some(edge => {
        if (edge.to !== gen.id || edge.dimension || edge.imageRole === "reference") return false;
        const source = result.find(n => n.id === edge.from);
        if (!source) return false;
        if (source.kind !== "asset") return ["edit", "generate", "mix", "model3d"].includes(source.kind);
        return edge.imageRole === "main" || source.role === "作为主图" || source.role === "已有原稿";
      });
      if (needsMain && !wire(place({ ...slot, id: next++, kind: "asset", role: "作为主图", name: "未上传主图" }))) return;
      if (useMemory) {
        const memory = agentNotes?.memory;
        if (!memory) return notify("请先在风格拆解卡记住项目 DNA");
        if (wires.some(e => e.to === gen.id && result.some(n => n.id === e.from && n.kind === "dna")))
          return notify("已连接风格拆解，保留现有连线");
        const d = structuredClone(memory.design);
        if (!wire(place({ ...slot, id: next++, kind: "dna", name: "项目 DNA", status: "ready",
          projectDnaSnapshot: true, decomposition: d, dnaActiveDims: [...memory.dimensions],
          colors: d.palette.colors, lockColor: d.palette.lockColor, tags: d.texture.moodTags,
          analyzedLayouts: d.layout.skeleton ? [d.layout.skeleton] : undefined,
        }))) return;
      }
      // Explicit output settings also apply to ordinary, unfinished text-only briefs.
      const content = bindings && !useMemory && (automatic || !existing) && !gen.directions?.length
        ? brief.text?.replace(/[「“"【][^」”"】]*[」”"】]/g, "") : undefined;
      const count = content ? countOf(content) : undefined;
      const ratio = content ? ratioOf(content) : undefined;
      const validCount = count && count <= directionPlan(gen, get().aiConfig).limit ? count : undefined;
      const settingsChanged = Boolean((validCount && validCount !== gen.directionCount) ||
        (ratio && ratio !== gen.ratio));
      if (settingsChanged) {
        result[result.indexOf(gen)] = { ...gen,
          ...(validCount ? { directionCount: validCount } : {}),
          ...(ratio ? { ratio, frameMode: "crop" } : {}),
        };
      }
      const changed = wires.length !== edges.length || settingsChanged;
      if (!changed && automatic) return;
      set(s => ({
        ...(changed ? { ...pushHistory(), nodes: result, edges: wires } : {}),
        ...(!automatic ? { selectedIds: [gen.id], lastAddedNode: { id: gen.id, seq: (s.lastAddedNode?.seq ?? 0) + 1 } } : {}),
      }));
      if (changed && existing) scheduleDownstreamExplore([gen.id], false);
      if (changed) notify(needsMain ? "已连接需求和探索，请上传要修改的主图" : "已连接探索，确认后再生成");
    },

    startExploreFromBrief: (id) => {
      const { nodes } = get();
      const target = nodes.find((n) => n.id === id && n.kind === "brief");
      if (!target) return;
      if (fileReads.has(id)) return notify("文档读取中，请稍后再试");
      const hasDoc = target.document?.status === "ready";
      const hasText = Boolean(target.text?.trim());
      if (!hasDoc && !hasText) {
        notify("请先输入关键词或添加需求文档");
        return;
      }

      const existingEdge = exploreTarget(id);
      if (existingEdge === null) return;
      if (existingEdge) {
        set({ selectedIds: [existingEdge.to] });
        void get().runExplore(existingEdge.to, target.inspiration && inspirationQuote(get(), id) ? "start" : undefined);
        return;
      }

      const genId = Math.max(0, ...nodes.map((n) => n.id)) + 1;
      const genNode: CanvasNode = {
        ...(target.inspiration ? { mode: "visual", imageTask: "visual" } : {}),
        id: genId,
        kind: "generate",
        x: target.x + target.width + 90,
        y: target.y,
        width: 668,
        source: "待探索",
        status: "idle",
        directions: [],
        borrowIdx: 0,
        keepIdx: 0,
      };
      set((s) => ({
        ...pushHistory(),
        nodes: [...s.nodes, genNode],
        edges: [...s.edges, { from: id, to: genId }],
        selectedIds: [genId],
        lastAddedNode: { id: genId, seq: (s.lastAddedNode?.seq ?? 0) + 1 },
      }));
      void get().runExplore(genId, target.inspiration && inspirationQuote(get(), id) ? "start" : undefined);
    },
  };
}
