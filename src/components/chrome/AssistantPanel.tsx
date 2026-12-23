import {
  type AssistantTraceStep,
  buildCanvasSnapshot,
  type CanvasActionCommand,
} from "@core/assistantAgent.ts";
import {
  ASSISTANT_SKILLS,
  type AssistantSkill,
  type AssistantSkillId,
  type AssistantTriggerKind,
  type AssistantTriggerMatch,
  applyTriggerReplacement,
  detectActiveTrigger,
  filterAssistantSkills,
  filterMentionableNodes,
  filterTechniques,
  formatNodeMentionLabel,
} from "@core/assistantSkills.ts";
import type { TaskChoice } from "@core/imageTask.ts";
import { NODE_REGISTRY } from "@core/nodeRegistry.ts";
import { runAssistantWithPlatform } from "@core/platform.ts";
import type { CanvasNode, TechniqueItem } from "@core/types.ts";
import * as Popover from "@radix-ui/react-popover";
import {
  ArrowUp,
  ArrowUpRight,
  AtSign,
  BookmarkPlus,
  BookOpen,
  ChevronDown,
  Grid2x2,
  Hash,
  ImagePlus,
  Layers,
  Minus,
  Palette,
  PanelRight,
  PanelRightClose,
  Plus,
  Sparkles,
  SquarePen,
  Wand2,
  X,
} from "lucide-react";
import { AnimatePresence, m } from "motion/react";
import {
  type ClipboardEvent,
  type KeyboardEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import starterEditImg from "@/assets/assistant/starter-edit.jpg";
import starterPosterImg from "@/assets/assistant/starter-poster.jpg";
import starterSeriesImg from "@/assets/assistant/starter-series.jpg";
import starterVisualImg from "@/assets/assistant/starter-visual.jpg";
import { Tooltip } from "@/components/ui/Tooltip.tsx";
import { useCanvasStore } from "@/store/canvasStore.ts";
import { contentNodes } from "@/store/positions.ts";
import { AssistantInputChip, AssistantTaskCard } from "./AssistantTaskCard.tsx";
import type { DockChatMessage } from "./ChatHistoryDrawer.tsx";
import { useCommandDock } from "./useCommandDock.ts";
import { useCreativeTask } from "./useCreativeTask.ts";

interface AssistantPanelProps {
  open: boolean;
  docked: boolean;
  onOpenChange: (open: boolean) => void;
  onDockedChange: (docked: boolean) => void;
}

const MODE_OPTIONS: Array<{ value: TaskChoice; label: string }> = [
  { value: "auto", label: "自动" },
  { value: "visual", label: "视觉生成" },
  { value: "edit", label: "精准修图" },
  { value: "poster", label: "海报排版" },
];

const SKILL_COVER_MAP: Partial<Record<AssistantSkillId, string>> = {
  visual: starterVisualImg,
  edit: starterEditImg,
  poster: starterPosterImg,
};

interface PromptExample {
  cover: string;
  prompt: string;
}

const STARTERS: PromptExample[] = [
  { cover: starterVisualImg, prompt: "做三版极简香水商品图，选好再放到灯箱上" },
  { cover: starterEditImg, prompt: "画一张日落海岸的耳机广告图，不要文字" },
  { cover: starterPosterImg, prompt: "为「秋日市集」设计一套复古风海报" },
  { cover: starterSeriesImg, prompt: "只搭流程，做一组植物插画" },
];

const WITH_IMAGE: PromptExample[] = [
  { cover: starterVisualImg, prompt: "保留主体，探索三个不同的设计方向" },
  { cover: starterEditImg, prompt: "保留主体，把背景换成清晨的海边" },
  { cover: starterSeriesImg, prompt: "把这张图放到手提袋样机上" },
];

const WITH_RESULT: PromptExample[] = [
  { cover: starterSeriesImg, prompt: "把这版放在杂志封面上" },
  { cover: starterPosterImg, prompt: "放到手提袋上看一下效果" },
  { cover: starterEditImg, prompt: "保留主体，只把背景换成傍晚的海岸" },
];

function renderSkillGlyph(id: AssistantSkillId) {
  switch (id) {
    case "palette":
      return <Palette className="h-4 w-4 text-ink-2" />;
    case "moodboard":
      return <Layers className="h-4 w-4 text-ink-2" />;
    case "matrix":
      return <Grid2x2 className="h-4 w-4 text-ink-2" />;
    case "save-technique":
      return <BookmarkPlus className="h-4 w-4 text-ink-2" />;
    default:
      return <Wand2 className="h-4 w-4 text-ink-2" />;
  }
}

type TriggerListItem =
  | { kind: "node"; id: string; node: CanvasNode; title: string; subtitle: string; badge: string }
  | {
      kind: "skill";
      id: string;
      skill: AssistantSkill;
      title: string;
      subtitle: string;
      badge: string;
    }
  | {
      kind: "technique";
      id: string;
      technique: TechniqueItem;
      title: string;
      subtitle: string;
      badge: string;
    };

export function AssistantPanel({
  open,
  docked,
  onOpenChange,
  onDockedChange,
}: AssistantPanelProps) {
  const dock = useCommandDock();
  const {
    choice,
    setChoice,
    phrase,
    setPhrase,
    costConfirm,
    setCostConfirm,
    ambiguousPrompt,
    setAmbiguousPrompt,
    inputRef,
    aiConfig,
    running,
    selectNode,
    scope,
    presentation,
    isStaleLayer,
    taskLabels,
    handleSubmit,
    handleChipClick,
    clearCommandScope,
    chatMessages,
    clearChat,
    attachedImages,
    attachImageFiles,
    removeAttachedImage,
  } = dock;

  const allNodes = useCanvasStore((s) => s.nodes);
  const edges = useCanvasStore((s) => s.edges);
  const selectedIds = useCanvasStore((s) => s.selectedIds);
  const nodes = useMemo(() => contentNodes(allNodes), [allNodes]);
  const techniques = useCanvasStore((s) => s.techniques);
  const promptFocusTick = useCanvasStore((s) => s.promptFocusTick);
  const setSelectedIds = useCanvasStore((s) => s.setSelectedIds);
  const connectNodes = useCanvasStore((s) => s.connectNodes);
  const openImageEdit = useCanvasStore((s) => s.openImageEdit);
  const updateBriefText = useCanvasStore((s) => s.updateBriefText);
  const extractPaletteFromAsset = useCanvasStore((s) => s.extractPaletteFromAsset);
  const extractPaletteFromDirection = useCanvasStore((s) => s.extractPaletteFromDirection);
  const createMoodboardFromAssets = useCanvasStore((s) => s.createMoodboardFromAssets);
  const createMatrixFromMix = useCanvasStore((s) => s.createMatrixFromMix);
  const saveCurrentAsTechnique = useCanvasStore((s) => s.saveCurrentAsTechnique);
  const applyTechnique = useCanvasStore((s) => s.applyTechnique);
  const showToast = useCanvasStore((s) => s.showToast);

  const [skillsOpen, setSkillsOpen] = useState(false);
  const [draggingFiles, setDraggingFiles] = useState(false);
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const [mentionedNodeIds, setMentionedNodeIds] = useState<number[]>([]);
  const flow = useCreativeTask(dock, mentionedNodeIds);
  const [taskTime, setTaskTime] = useState(0);
  const [activeTrigger, setActiveTrigger] = useState<AssistantTriggerMatch | null>(null);
  const [highlightIdx, setHighlightIdx] = useState(0);
  const [agentBusy, setAgentBusy] = useState(false);
  const [pendingAgentPlan, setPendingAgentPlan] = useState<{
    messageId: string;
    actions: CanvasActionCommand[];
    title: string;
    description: string;
  } | null>(null);
  const [localMessages, setLocalMessages] = useState<
    Array<DockChatMessage & { trace?: AssistantTraceStep[] }>
  >([]);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const lastFocusTickRef = useRef(promptFocusTick);

  // Merge dock chat messages with agent/skill action logs chronologically.
  const combinedMessages = useMemo<
    Array<DockChatMessage & { trace?: AssistantTraceStep[] }>
  >(() => {
    return [...chatMessages, ...localMessages].sort((a, b) => a.time - b.time);
  }, [chatMessages, localMessages]);

  const timeline = flow.task
    ? [...combinedMessages, { role: "task" as const, task: flow.task, time: taskTime }].sort(
        (a, b) => a.time - b.time,
      )
    : combinedMessages;

  // Open panel and focus input on ⌘+/ shortcut.
  useEffect(() => {
    if (promptFocusTick <= lastFocusTickRef.current) return;
    if (!open) {
      onOpenChange(true);
      return;
    }
    lastFocusTickRef.current = promptFocusTick;
    inputRef.current?.focus();
  }, [promptFocusTick, open, onOpenChange, inputRef]);

  // Prune mentioned nodes that were deleted from canvas.
  useEffect(() => {
    setMentionedNodeIds((prev) => {
      const alive = prev.filter((id) => nodes.some((n) => n.id === id));
      return alive.length === prev.length ? prev : alive;
    });
  }, [nodes]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll on a new message or task stage, including while the panel was hidden.
  useEffect(() => {
    if (!open || skillsOpen) return;
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [combinedMessages.length, running, open, taskTime, flow.task?.stage, skillsOpen]);

  const mentionedNodes = useMemo(
    () =>
      mentionedNodeIds
        .map((id) => nodes.find((n) => n.id === id))
        .filter((n): n is CanvasNode => Boolean(n)),
    [mentionedNodeIds, nodes],
  );

  const appendLocalTurn = useCallback(
    (
      userText: string,
      assistantText: string,
      opts?: { targetNodeId?: number; targetLabel?: string },
    ) => {
      const now = Date.now();
      setLocalMessages((prev) => [
        ...prev.slice(-24),
        { id: `lu-${now}`, role: "user", text: userText, time: now },
        {
          id: `la-${now + 1}`,
          role: "assistant",
          text: assistantText,
          targetNodeId: opts?.targetNodeId,
          targetLabel: opts?.targetLabel,
          time: now + 1,
        },
      ]);
    },
    [],
  );

  // Resolve target nodes strictly from explicit @ mentions first, then current canvas selection.
  const resolveTargetNodes = useCallback((): CanvasNode[] => {
    if (mentionedNodes.length > 0) return mentionedNodes;
    const state = useCanvasStore.getState();
    return contentNodes(state.nodes).filter((n) => state.selectedIds.includes(n.id));
  }, [mentionedNodes]);

  const syncMentionsToSelection = useCallback(() => {
    if (mentionedNodeIds.length > 0) {
      setSelectedIds(mentionedNodeIds);
    }
  }, [mentionedNodeIds, setSelectedIds]);

  const executeAgentActions = useCallback(
    (
      actions: CanvasActionCommand[],
    ): { targetNodeId?: number; targetLabel?: string; startedTask?: boolean } => {
      let targetNodeId: number | undefined;
      let targetLabel: string | undefined;

      for (const action of actions) {
        const liveNodes = contentNodes(useCanvasStore.getState().nodes);
        switch (action.type) {
          case "generate_visual":
          case "design_poster": {
            flow.startPrompt(
              action.prompt,
              action.type === "design_poster" ? "poster" : "visual",
              action.targetNodeIds,
            );
            setTaskTime(Date.now());
            setMentionedNodeIds([]);
            return { startedTask: true };
          }
          case "edit_image": {
            const targetId = action.nodeId ?? mentionedNodeIds[0] ?? selectedIds[0];
            if (targetId != null) {
              openImageEdit(targetId, action.prompt, undefined, action.scope);
              targetNodeId = targetId;
              targetLabel = "定位到精修节点";
            }
            break;
          }
          case "extract_palette": {
            const node = liveNodes.find((n) => n.id === action.nodeId);
            if (node?.kind === "asset") {
              extractPaletteFromAsset(node.id);
              targetNodeId = node.id;
              targetLabel = "定位到参考图";
            } else if (node?.kind === "generate") {
              extractPaletteFromDirection(node.id, node.keepIdx ?? 0);
              targetNodeId = node.id;
              targetLabel = "定位到探索节点";
            }
            break;
          }
          case "create_moodboard": {
            const boardId = createMoodboardFromAssets(action.nodeIds, action.name);
            if (boardId != null) {
              targetNodeId = boardId;
              targetLabel = "定位到参考组";
            }
            break;
          }
          case "create_matrix": {
            const matrixId = createMatrixFromMix(action.mixNodeId);
            if (matrixId != null) {
              targetNodeId = matrixId;
              targetLabel = "定位到变量矩阵";
            }
            break;
          }
          case "update_brief": {
            updateBriefText(action.nodeId, action.text);
            targetNodeId = action.nodeId;
            targetLabel = "定位到需求节点";
            break;
          }
          case "connect_nodes": {
            connectNodes(action.fromId, action.toId);
            targetNodeId = action.toId;
            targetLabel = "定位到目标节点";
            break;
          }
          case "apply_technique": {
            applyTechnique(action.techniqueId);
            const addedId = useCanvasStore.getState().lastAddedNode?.id;
            if (addedId != null) {
              targetNodeId = addedId;
              targetLabel = "定位到套用的探索节点";
            }
            break;
          }
          case "save_technique": {
            saveCurrentAsTechnique(action.genNodeId);
            targetNodeId = action.genNodeId;
            targetLabel = "定位到探索节点";
            break;
          }
          case "focus_node": {
            selectNode(action.nodeId);
            targetNodeId = action.nodeId;
            targetLabel = "定位到画布节点";
            break;
          }
        }
      }
      return { targetNodeId, targetLabel };
    },
    [
      applyTechnique,
      connectNodes,
      createMatrixFromMix,
      createMoodboardFromAssets,
      extractPaletteFromAsset,
      extractPaletteFromDirection,
      flow,
      mentionedNodeIds,
      openImageEdit,
      saveCurrentAsTechnique,
      selectNode,
      selectedIds,
      updateBriefText,
    ],
  );

  const submitAssistantMessage = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      if (isStaleLayer || agentBusy || flow.busy) return;
      setSkillsOpen(false);
      if (!costConfirm && scope.kind !== "layer" && flow.submit(phrase.trim())) {
        setTaskTime(Date.now());
        dock.clearSubmitted();
        setMentionedNodeIds([]);
        setActiveTrigger(null);
        return;
      }

      // Keep local-only fast paths (cost confirm, file import, direct 0-credit layer edit, offline local mode)
      if (
        costConfirm ||
        attachedImages.length > 0 ||
        scope.kind === "layer" ||
        !aiConfig.enabled ||
        !aiConfig.platform
      ) {
        syncMentionsToSelection();
        handleSubmit(e);
        setActiveTrigger(null);
        return;
      }

      const clean = phrase.trim();
      if (!clean) return;

      const snapshot = buildCanvasSnapshot(nodes, edges, selectedIds, mentionedNodeIds, techniques);
      const history = combinedMessages
        .filter((m) => !m.pending && m.text.trim().length > 0)
        .slice(-10)
        .map((m) => ({ role: m.role, text: m.text }));

      const now = Date.now();
      const pendingId = `agent-${now + 1}`;
      setLocalMessages((prev) => [
        ...prev.slice(-24),
        { id: `user-${now}`, role: "user", text: clean, time: now },
        {
          id: pendingId,
          role: "assistant",
          text: "正在查看画布并规划操作…",
          pending: true,
          time: now + 1,
        },
      ]);
      setPhrase("");
      setActiveTrigger(null);
      setAgentBusy(true);

      const project = useCanvasStore.getState().projectId;
      void runAssistantWithPlatform({
        message: clean,
        history,
        canvas: snapshot,
        modeChoice: choice,
      })
        .then((res) => {
          if (useCanvasStore.getState().projectId !== project) return;
          if (res.error || !res.result) {
            const errText = res.error || "AI 助手未能返回有效结果，请稍后重试。";
            setLocalMessages((prev) =>
              prev.map((m) => (m.id === pendingId ? { ...m, pending: false, text: errText } : m)),
            );
            showToast(errText);
            return;
          }

          const { reply, actions, trace } = res.result;
          const isPaidAction = (a: CanvasActionCommand) =>
            a.type === "generate_visual" || a.type === "design_poster" || a.type === "edit_image";
          const freeActions = actions.filter((a) => !isPaidAction(a));
          const paidActions = actions.filter(isPaidAction);

          // A single generation opens the canvas quote directly. The editor quotes on preview.
          const focus = executeAgentActions(
            paidActions.length === 1 ? [...freeActions, ...paidActions] : freeActions,
          );

          if (focus.startedTask) {
            // The task card carries the request and progress in place of these pending rows.
            setLocalMessages((prev) =>
              prev.filter((m) => m.id !== pendingId && m.id !== `user-${now}`),
            );
            return;
          }
          if (paidActions.length > 1) {
            const labels = paidActions.map((a) =>
              a.type === "design_poster"
                ? "海报排版探索"
                : a.type === "edit_image"
                  ? "局部精修"
                  : "视觉探索",
            );
            setPendingAgentPlan({
              messageId: pendingId,
              actions: paidActions,
              title: `「${labels.join("、")}」`,
              description: "使用平台模型，生成前会显示本次积分用量。",
            });
          }

          setLocalMessages((prev) =>
            prev.map((m) =>
              m.id === pendingId
                ? {
                    ...m,
                    pending: false,
                    text: reply,
                    trace: trace.length ? trace : undefined,
                    targetNodeId: focus.targetNodeId,
                    targetLabel: focus.targetLabel,
                  }
                : m,
            ),
          );
        })
        .finally(() => {
          setAgentBusy(false);
        });
    },
    [
      agentBusy,
      dock,
      flow,
      aiConfig.enabled,
      aiConfig.platform,
      attachedImages.length,
      choice,
      combinedMessages,
      costConfirm,
      edges,
      executeAgentActions,
      handleSubmit,
      isStaleLayer,
      mentionedNodeIds,
      nodes,
      phrase,
      scope.kind,
      selectedIds,
      setPhrase,
      showToast,
      syncMentionsToSelection,
      techniques,
    ],
  );

  const executeSkill = useCallback(
    (skillId: AssistantSkillId, fromSlash = false) => {
      const skill = ASSISTANT_SKILLS.find((s) => s.id === skillId);
      if (!skill) return;

      if (skill.execution === "compose") {
        if (skill.taskChoice) setChoice(skill.taskChoice);
        setSkillsOpen(false);
        requestAnimationFrame(() => inputRef.current?.focus());
        if (!fromSlash) {
          showToast(`已切换至「${skill.label}」模式，输入需求后发送即可`);
        }
        return;
      }

      setSkillsOpen(false);
      const targets = resolveTargetNodes();

      if (skillId === "palette") {
        const asset = targets.find((n) => n.kind === "asset" && n.image);
        if (asset) {
          extractPaletteFromAsset(asset.id);
          appendLocalTurn(
            `${skill.slash} ${formatNodeMentionLabel(asset)}`,
            "已从该参考图提取独立色板并放到画布上。",
            { targetNodeId: asset.id, targetLabel: "定位到参考图" },
          );
          setSkillsOpen(false);
          return;
        }
        const gen = targets.find((n) => n.kind === "generate" && n.directions?.length);
        if (gen) {
          extractPaletteFromDirection(gen.id, gen.keepIdx ?? 0);
          appendLocalTurn(
            `${skill.slash} ${formatNodeMentionLabel(gen)}`,
            "已从该探索方向提取独立色板并放到画布上。",
            { targetNodeId: gen.id, targetLabel: "定位到探索节点" },
          );
          setSkillsOpen(false);
          return;
        }
        appendLocalTurn(
          skill.slash,
          "请先选中或用 @ 引用一张带图片的「主图」节点（或已生成方向的「探索」节点），再提取色板。",
        );
        return;
      }

      if (skillId === "moodboard") {
        const assets = targets.filter((n) => n.kind === "asset");
        if (assets.length < 2) {
          appendLocalTurn(
            skill.slash,
            "请先多选或用 @ 引用至少 2 张「主图」节点，再合并为参考组。",
          );
          return;
        }
        const boardId = createMoodboardFromAssets(assets.map((a) => a.id));
        appendLocalTurn(
          `${skill.slash} (${assets.length} 张参考图)`,
          `已将 ${assets.length} 张参考图合并为参考组，可直接连入探索驱动风格。`,
          { targetNodeId: boardId ?? undefined, targetLabel: "定位到参考组" },
        );
        setSkillsOpen(false);
        return;
      }

      if (skillId === "matrix") {
        const mix = targets.find((n) => n.kind === "mix");
        if (!mix) {
          appendLocalTurn(skill.slash, "请先选中或用 @ 引用一个「混搭」节点，再展开多维变量矩阵。");
          return;
        }
        const matrixId = createMatrixFromMix(mix.id);
        appendLocalTurn(
          `${skill.slash} ${formatNodeMentionLabel(mix)}`,
          matrixId
            ? "已基于该混搭节点创建多维变量矩阵，可在画布上按维度批量生成对比。"
            : "未能创建变量矩阵，请确认该混搭节点已连入可用上游素材。",
          { targetNodeId: matrixId ?? mix.id, targetLabel: "定位到节点" },
        );
        setSkillsOpen(false);
        return;
      }

      if (skillId === "save-technique") {
        const gen = targets.find((n) => n.kind === "generate");
        if (!gen) {
          appendLocalTurn(
            skill.slash,
            "请先选中或用 @ 引用一个「探索」节点，再将其脱敏保存为技法卡。",
          );
          return;
        }
        saveCurrentAsTechnique(gen.id);
        appendLocalTurn(
          `${skill.slash} ${formatNodeMentionLabel(gen)}`,
          "已将该探索链路脱敏保存为技法卡，后续可随时输入 # 调用复用。",
          { targetNodeId: gen.id, targetLabel: "定位到探索节点" },
        );
        setSkillsOpen(false);
      }
    },
    [
      appendLocalTurn,
      createMatrixFromMix,
      createMoodboardFromAssets,
      extractPaletteFromAsset,
      extractPaletteFromDirection,
      inputRef,
      resolveTargetNodes,
      saveCurrentAsTechnique,
      setChoice,
      showToast,
    ],
  );

  const executeTechnique = useCallback(
    (tech: TechniqueItem) => {
      syncMentionsToSelection();
      applyTechnique(tech.id);
      const latestAdded = useCanvasStore.getState().lastAddedNode?.id;
      appendLocalTurn(
        `#${tech.name}`,
        `已在画布上套用技法卡「${tech.name}」，连入或确认上游素材后即可开始生成。`,
        { targetNodeId: latestAdded, targetLabel: "定位到套用的探索节点" },
      );
    },
    [applyTechnique, appendLocalTurn, syncMentionsToSelection],
  );

  // Build trigger suggestion items for `@`, `/`, `#`.
  const triggerItems = useMemo<TriggerListItem[]>(() => {
    if (!activeTrigger) return [];
    if (activeTrigger.trigger === "@") {
      return filterMentionableNodes(nodes, activeTrigger.query).map((node) => ({
        kind: "node",
        id: `node-${node.id}`,
        node,
        title: formatNodeMentionLabel(node),
        subtitle: NODE_REGISTRY[node.kind]?.tip ?? "",
        badge: NODE_REGISTRY[node.kind]?.label ?? node.kind,
      }));
    }
    if (activeTrigger.trigger === "/") {
      return filterAssistantSkills(activeTrigger.query).map((skill) => ({
        kind: "skill",
        id: `skill-${skill.id}`,
        skill,
        title: skill.label,
        subtitle: skill.subtitle,
        badge: skill.badge,
      }));
    }
    return filterTechniques(techniques, activeTrigger.query).map((technique) => ({
      kind: "technique",
      id: `tech-${technique.id}`,
      technique,
      title: technique.name,
      subtitle: technique.description || "已保存的可复用技法模板",
      badge: technique.badge || "技法",
    }));
  }, [activeTrigger, nodes, techniques]);

  const triggerListRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (activeTrigger) setHighlightIdx(0);
  }, [activeTrigger]);
  useEffect(() => {
    triggerListRef.current
      ?.querySelectorAll<HTMLElement>('[role="option"]')
      [highlightIdx]?.scrollIntoView({ block: "nearest" });
  }, [highlightIdx]);

  const handleSelectTriggerItem = useCallback(
    (item: TriggerListItem) => {
      if (!activeTrigger) return;
      const { nextText, nextCaret } = applyTriggerReplacement(phrase, activeTrigger, "");
      setPhrase(nextText);
      setActiveTrigger(null);

      if (item.kind === "node") {
        setMentionedNodeIds((prev) =>
          prev.includes(item.node.id) ? prev : [...prev, item.node.id],
        );
        selectNode(item.node.id, mentionedNodeIds.length > 0);
        requestAnimationFrame(() => {
          inputRef.current?.focus();
          inputRef.current?.setSelectionRange(nextCaret, nextCaret);
        });
        return;
      }

      if (item.kind === "skill") {
        executeSkill(item.skill.id, true);
        requestAnimationFrame(() => {
          inputRef.current?.focus();
          inputRef.current?.setSelectionRange(nextCaret, nextCaret);
        });
        return;
      }

      if (item.kind === "technique") {
        executeTechnique(item.technique);
      }
    },
    [
      activeTrigger,
      executeSkill,
      executeTechnique,
      inputRef,
      mentionedNodeIds.length,
      phrase,
      selectNode,
      setPhrase,
    ],
  );

  const insertTriggerChar = useCallback(
    (char: AssistantTriggerKind) => {
      setPlusMenuOpen(false);
      const el = inputRef.current;
      const caret = el?.selectionStart ?? phrase.length;
      const before = phrase.slice(0, caret);
      const after = phrase.slice(caret);
      const needsSpaceBefore = before.length > 0 && !/\s$/.test(before);
      const insertion = `${needsSpaceBefore ? " " : ""}${char}`;
      const nextText = `${before}${insertion}${after}`;
      const nextCaret = before.length + insertion.length;
      setPhrase(nextText);
      setActiveTrigger(detectActiveTrigger(nextText, nextCaret));
      requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.setSelectionRange(nextCaret, nextCaret);
      });
    },
    [inputRef, phrase, setPhrase],
  );

  const insertExample = ({ prompt }: PromptExample) => {
    setChoice("auto");
    setPhrase(prompt);
    setCostConfirm(null);
    setAmbiguousPrompt(null);
    setActiveTrigger(null);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(prompt.length, prompt.length);
    });
  };

  const handleTextareaChange = (nextValue: string, caret: number) => {
    setPhrase(nextValue);
    setCostConfirm(null);
    setAmbiguousPrompt(null);
    setActiveTrigger(detectActiveTrigger(nextValue, caret));
  };

  const handleTextareaKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;

    if (activeTrigger && triggerItems.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setHighlightIdx((i) => (i + 1) % triggerItems.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setHighlightIdx((i) => (i - 1 + triggerItems.length) % triggerItems.length);
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        const picked = triggerItems[highlightIdx] ?? triggerItems[0];
        if (picked) handleSelectTriggerItem(picked);
        return;
      }
    }
    if (activeTrigger && e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setActiveTrigger(null);
      return;
    }

    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (!phrase.trim() && attachedImages.length === 0 && !costConfirm) return;
      submitAssistantMessage(e as unknown as React.FormEvent);
    }
  };

  const addImages = (files: FileList | File[]) => {
    const images = Array.from(files).filter((file) => file.type.startsWith("image/"));
    if (!images.length) {
      showToast("请添加图片文件");
      return;
    }
    if (attachedImages.length + images.length > 4) showToast("单次最多添加 4 张图片");
    if (flow.task?.stage === "clarify") flow.dismissNotice();
    attachImageFiles(images);
    setSkillsOpen(false);
    inputRef.current?.focus();
  };

  const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = Array.from(e.clipboardData?.files ?? []).filter((f) =>
      f.type.startsWith("image/"),
    );
    if (files.length > 0) {
      e.preventDefault();
      addImages(files);
    }
  };

  const handleNewChat = () => {
    flow.reset();
    clearChat();
    clearCommandScope();
    setSkillsOpen(false);
    setLocalMessages([]);
    setPendingAgentPlan(null);
    setMentionedNodeIds([]);
    setCostConfirm(null);
    setAmbiguousPrompt(null);
    setActiveTrigger(null);
    setPhrase("");
    setChoice("auto");
  };

  const canSend =
    !isStaleLayer &&
    !agentBusy &&
    !flow.busy &&
    (Boolean(costConfirm) || Boolean(phrase.trim()) || attachedImages.length > 0);

  const triggerHeading =
    activeTrigger?.trigger === "@"
      ? "引用画布节点"
      : activeTrigger?.trigger === "/"
        ? "调用内置技能"
        : "套用技法模板";

  const start = !skillsOpen && timeline.length === 0;
  const clarifying = flow.task?.stage === "clarify" && flow.task.actions.length > 0;
  const showInputs =
    !flow.task ||
    Boolean(phrase.trim()) ||
    attachedImages.length > 0 ||
    mentionedNodeIds.length > 0;
  const inputs = showInputs && scope.kind !== "layer" ? flow.inputs : [];
  const removeNodeReference = (id: number) => {
    setMentionedNodeIds((prev) => prev.filter((nodeId) => nodeId !== id));
    if (selectedIds.includes(id)) setSelectedIds(selectedIds.filter((nodeId) => nodeId !== id));
  };
  const otherMentions = mentionedNodes.filter(
    (n) => !inputs.some((input) => input.nodeId === n.id),
  );
  const otherAttachments = attachedImages.filter(
    (img) => !inputs.some((input) => input.attachmentId === img.id),
  );
  const showContext =
    showInputs &&
    mentionedNodes.length === 0 &&
    scope.kind !== "none" &&
    (scope.kind === "layer" || !attachedImages.length) &&
    presentation.pillLabel &&
    !inputs.some((input) => input.nodeId != null);

  const hasImage = attachedImages.length > 0 || scope.kind === "asset" || scope.kind === "assets";
  const hasResult =
    scope.kind === "direction" ||
    (scope.kind === "generate" && nodes.some((n) => n.id === scope.nodeId && n.directions?.length));
  const examples = hasImage ? WITH_IMAGE : hasResult ? WITH_RESULT : STARTERS;

  const compactTask = !skillsOpen && flow.task && !combinedMessages.length;
  const panelClassName = docked
    ? "fixed top-[64px] lg:top-[84px] right-0 bottom-0 z-30 flex w-[min(392px,100vw)] flex-col border-l border-node-border bg-node-bg/96 text-node-ink shadow-2xl backdrop-blur-xl"
    : `altera-glass fixed right-2.5 bottom-[64px] lg:right-7 lg:bottom-[82px] z-30 flex max-h-[min(640px,calc(100dvh-136px))] lg:max-h-[min(640px,calc(100dvh-172px))] w-[min(410px,calc(100vw-20px))] flex-col overflow-hidden rounded-[28px] border-[1.5px] border-node-border bg-node-bg/96 text-node-ink shadow-2xl [@media(max-height:540px)]:bottom-2 [@media(max-height:540px)]:max-h-[calc(100dvh-20px)] ${start || compactTask ? "h-auto" : "h-[640px]"}`;

  return (
    <AnimatePresence>
      {open && (
        <m.aside
          key={docked ? "assistant-docked" : "assistant-floating"}
          role="complementary"
          aria-label="AI 创意助手"
          initial={{ opacity: 0, y: docked ? 0 : 14, x: docked ? 20 : 0, scale: docked ? 1 : 0.97 }}
          animate={{ opacity: 1, y: 0, x: 0, scale: 1 }}
          exit={{ opacity: 0, y: docked ? 0 : 12, x: docked ? 20 : 0, scale: docked ? 1 : 0.97 }}
          transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          className={panelClassName}
          onDragOver={(event) => {
            if (!event.dataTransfer.types.includes("Files")) return;
            event.preventDefault();
            event.stopPropagation();
            setDraggingFiles(true);
          }}
          onDragLeave={(event) => {
            if (
              !(
                event.relatedTarget instanceof Node &&
                event.currentTarget.contains(event.relatedTarget)
              )
            )
              setDraggingFiles(false);
          }}
          onDrop={(event) => {
            event.preventDefault();
            event.stopPropagation();
            setDraggingFiles(false);
            addImages(event.dataTransfer.files);
          }}
        >
          {draggingFiles && (
            <div className="pointer-events-none absolute inset-2 z-50 grid place-content-center justify-items-center gap-3 rounded-2xl border border-dashed border-ink-2 bg-surface/95 text-sm">
              <ImagePlus className="size-6" />
              松开以添加图片
            </div>
          )}
          {/* Header */}
          <div className="flex shrink-0 items-center justify-between border-b border-line px-4 py-3">
            <div className="flex items-center gap-2">
              <span className="grid h-6 w-6 place-items-center rounded-full bg-fill-selected text-ink">
                <Sparkles className="h-3.5 w-3.5" />
              </span>
              <div className="flex items-center gap-2">
                <span className="text-[13.5px] font-semibold tracking-tight text-ink">
                  AI 创意助手
                </span>
                {!flow.task && (running || agentBusy) && (
                  <span className="hidden items-center gap-1 rounded-full bg-fill-selected px-2 py-0.5 text-[10.5px] text-ink-2 sm:inline-flex">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-jade" />
                    {agentBusy ? "思考中" : "生成中"}
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setSkillsOpen((v) => !v)}
                aria-label="打开设计技能库"
                aria-pressed={skillsOpen}
                className={`inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[11.5px] font-medium transition ${
                  skillsOpen
                    ? "bg-fill-selected text-ink"
                    : "text-ink-2 hover:bg-fill-hover hover:text-ink"
                }`}
              >
                <BookOpen className="h-3.5 w-3.5" />
                <span>技能</span>
              </button>

              {timeline.length > 0 && (
                <Tooltip label="新建对话" side="bottom">
                  <button
                    type="button"
                    onClick={handleNewChat}
                    aria-label="新建对话"
                    disabled={agentBusy || flow.busy}
                    className="grid h-7 w-7 place-items-center rounded-lg text-muted transition hover:bg-fill-hover hover:text-ink disabled:opacity-40"
                  >
                    <SquarePen className="h-3.5 w-3.5" />
                  </button>
                </Tooltip>
              )}

              <Tooltip label={docked ? "切换为右下角浮窗" : "停靠为右侧边栏"} side="bottom">
                <button
                  type="button"
                  onClick={() => onDockedChange(!docked)}
                  aria-label={docked ? "切换为浮窗" : "停靠为右侧边栏"}
                  className="hidden h-7 w-7 place-items-center rounded-lg text-muted transition hover:bg-fill-hover hover:text-ink md:grid"
                >
                  {docked ? (
                    <PanelRightClose className="h-3.5 w-3.5" />
                  ) : (
                    <PanelRight className="h-3.5 w-3.5" />
                  )}
                </button>
              </Tooltip>

              <Tooltip label="收起助手 (⌘/)" side="bottom">
                <button
                  type="button"
                  onClick={() => onOpenChange(false)}
                  aria-label="收起 AI 创意助手"
                  className="grid h-7 w-7 place-items-center rounded-lg text-muted transition hover:bg-fill-hover hover:text-ink"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
              </Tooltip>
            </div>
          </div>

          {/* Body: Skills Library OR Chat Thread */}
          {skillsOpen ? (
            <div className="flex-1 overflow-y-auto px-4 py-3">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-ink">内置设计技能</h3>
                  <p className="mt-0.5 text-[11.5px] text-muted">
                    点击立即执行或切换模式，也可以在输入框输入 <code className="text-ink-2">/</code>{" "}
                    快速调用
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSkillsOpen(false)}
                  className="rounded-lg px-2 py-1 text-[11.5px] text-muted transition hover:bg-fill-hover hover:text-ink"
                >
                  返回对话
                </button>
              </div>

              <div className="flex flex-col gap-2">
                {ASSISTANT_SKILLS.map((skill) => {
                  const thumb = SKILL_COVER_MAP[skill.id];
                  return (
                    <button
                      key={skill.id}
                      type="button"
                      onClick={() => executeSkill(skill.id, false)}
                      className="group flex items-center gap-3 rounded-2xl border border-line bg-well/75 p-2.5 text-left transition hover:border-line-strong hover:bg-surface-2"
                    >
                      {thumb ? (
                        <div className="h-12 w-16 shrink-0 overflow-hidden rounded-xl border border-line/70 bg-surface">
                          <img
                            src={thumb}
                            alt={skill.label}
                            loading="lazy"
                            className="h-full w-full object-cover transition duration-500 ease-out group-hover:scale-105"
                          />
                        </div>
                      ) : (
                        <div className="grid h-12 w-16 shrink-0 place-items-center rounded-xl border border-line/70 bg-surface-2/80 transition group-hover:border-line-strong">
                          {renderSkillGlyph(skill.id)}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span className="truncate text-[12.5px] font-medium text-ink">
                              {skill.label}
                            </span>
                            <span className="shrink-0 rounded-md bg-fill-hover px-1.5 py-0.5 text-[10px] text-ink-2">
                              {skill.slash}
                            </span>
                          </div>
                          <span className="shrink-0 rounded-full border border-line px-2 py-0.5 text-[10px] text-muted transition group-hover:border-line-strong group-hover:text-ink">
                            {skill.execution === "immediate" ? "执行" : "使用"}
                          </span>
                        </div>
                        <p className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-muted">
                          {skill.description}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="studio-messages min-h-0 flex-1 overflow-y-auto px-4 py-3.5">
              {start ? (
                <div className="flex min-h-full flex-col justify-end gap-4 pb-1">
                  <div className="px-1 pt-2">
                    <h3 className="text-[18px] font-semibold tracking-tight text-ink [@media(max-height:540px)]:hidden">
                      {hasImage
                        ? "想怎么处理图片？"
                        : scope.kind === "none"
                          ? "今天想做什么？"
                          : "接下来想做什么？"}
                    </h3>
                  </div>
                  {scope.kind !== "none" &&
                    presentation.chips.length > 0 &&
                    attachedImages.length === 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {presentation.chips.slice(0, 3).map((chip) => (
                          <button
                            key={chip.id}
                            type="button"
                            onClick={() => handleChipClick(chip.id)}
                            className="rounded-xl bg-fill-hover px-2.5 py-1.5 text-[11.5px] font-medium text-ink-2 transition hover:bg-fill-selected hover:text-ink"
                          >
                            {chip.label}
                          </button>
                        ))}
                      </div>
                    )}
                  {!isStaleLayer && scope.kind !== "layer" && (
                    <div>
                      <div className="mb-1 px-1 text-xs text-muted">
                        {hasImage ? "试试这些需求" : "创作示例"}
                      </div>
                      {examples.map((example) => (
                        <button
                          key={example.prompt}
                          type="button"
                          onClick={() => insertExample(example)}
                          className="group flex w-full items-center gap-3 rounded-xl px-1.5 py-2.5 text-left text-[12.5px] text-ink-2 transition hover:bg-fill-hover hover:text-ink"
                        >
                          <img
                            src={example.cover}
                            alt=""
                            className="size-10 shrink-0 rounded-[10px] object-cover"
                          />
                          <span className="min-w-0 flex-1">{example.prompt}</span>
                          <ArrowUpRight className="size-3.5 shrink-0 text-muted transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex flex-col gap-3.5 text-[13px] leading-relaxed">
                  {timeline.map((msg) =>
                    msg.role === "task" ? (
                      <AssistantTaskCard
                        key="task"
                        task={msg.task}
                        choose={flow.choose}
                        busy={flow.busy}
                      />
                    ) : msg.role === "user" ? (
                      <div key={msg.id} className="altera-fade-in flex flex-col items-end gap-1">
                        <div className="max-w-[86%] whitespace-pre-wrap rounded-2xl rounded-br-sm bg-fill-selected px-3.5 py-2 text-ink">
                          {msg.text}
                        </div>
                        {msg.attachments && msg.attachments.length > 0 && (
                          <span className="text-[10.5px] text-muted">
                            附带参考图：{msg.attachments.join("、")}
                          </span>
                        )}
                      </div>
                    ) : (
                      <div key={msg.id} className="altera-fade-in flex items-start gap-2">
                        <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-fill-hover text-ink-2">
                          <Sparkles className="h-3 w-3" />
                        </span>
                        <div className="max-w-[86%] rounded-2xl rounded-tl-sm border border-line bg-well/80 px-3.5 py-2 text-ink-2">
                          {msg.trace && msg.trace.length > 0 && (
                            <div className="mb-1.5 flex flex-wrap gap-1">
                              {msg.trace.map((step, idx) => (
                                <span
                                  key={`${msg.id}-step-${idx}`}
                                  className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] ${
                                    step.status === "error"
                                      ? "border-rose-500/30 bg-rose-500/10 text-rose-300"
                                      : "border-line bg-surface-2/80 text-ink-2"
                                  }`}
                                >
                                  <span
                                    className={`h-1.5 w-1.5 rounded-full ${
                                      step.status === "error" ? "bg-rose-400" : "bg-jade"
                                    }`}
                                  />
                                  <span>{step.label}</span>
                                </span>
                              ))}
                            </div>
                          )}
                          <div>
                            <span className="whitespace-pre-wrap">{msg.text}</span>
                            {msg.pending && (running || agentBusy) && (
                              <span className="ml-1.5 inline-flex gap-0.5 align-middle">
                                <span className="h-1 w-1 animate-pulse rounded-full bg-ink-2" />
                                <span className="h-1 w-1 animate-pulse rounded-full bg-ink-2 [animation-delay:150ms]" />
                                <span className="h-1 w-1 animate-pulse rounded-full bg-ink-2 [animation-delay:300ms]" />
                              </span>
                            )}
                          </div>
                          {msg.targetNodeId != null && !msg.pending && (
                            <button
                              type="button"
                              onClick={() => selectNode(msg.targetNodeId!)}
                              className="mt-1.5 inline-flex items-center gap-0.5 text-[11px] font-medium text-ink transition hover:underline"
                            >
                              <span>{msg.targetLabel || "定位到画布节点"}</span>
                              <ArrowUpRight className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    ),
                  )}
                  <div ref={messagesEndRef} />
                </div>
              )}
            </div>
          )}

          {/* Cost confirmation / Ambiguous scope guardrails */}
          {pendingAgentPlan && (
            <div className="mx-3 mb-2 rounded-2xl border border-line-strong bg-surface-2 px-3.5 py-2.5 text-xs">
              <div className="font-medium text-ink">{pendingAgentPlan.title}</div>
              <p className="mt-0.5 text-[11.5px] text-ink-2">{pendingAgentPlan.description}</p>
              <div className="mt-2 flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setPendingAgentPlan(null)}
                  className="rounded-lg px-2.5 py-1 text-[11.5px] text-muted transition hover:bg-fill-hover hover:text-ink"
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={flow.busy}
                  onClick={() => {
                    // Each model call gets its own turn so a second quote cannot
                    // cancel a still-open approval or start while a choice is pending.
                    const plan = pendingAgentPlan;
                    const [first, ...remaining] = plan.actions;
                    if (!first || flow.busy) return;
                    setPendingAgentPlan(
                      remaining.length
                        ? {
                            ...plan,
                            actions: remaining,
                            title: "还有 " + remaining.length + " 项待处理",
                          }
                        : null,
                    );
                    const focus = executeAgentActions([first]);
                    if (focus.targetNodeId != null) {
                      setLocalMessages((prev) =>
                        prev.map((m) =>
                          m.id === plan.messageId
                            ? {
                                ...m,
                                targetNodeId: focus.targetNodeId,
                                targetLabel: focus.targetLabel,
                              }
                            : m,
                        ),
                      );
                    }
                  }}
                  className="rounded-lg bg-primary px-3 py-1 text-[11.5px] font-medium text-primary-foreground transition hover:opacity-90"
                >
                  {flow.busy
                    ? "执行中"
                    : "继续" +
                      (pendingAgentPlan.actions[0]?.type === "design_poster"
                        ? "海报设计"
                        : pendingAgentPlan.actions[0]?.type === "edit_image"
                          ? "精修"
                          : "视觉探索")}
                </button>
              </div>
            </div>
          )}

          {costConfirm && (
            <div className="mx-3 mb-2 rounded-2xl border border-line-strong bg-surface-2 px-3.5 py-2.5 text-xs">
              <div className="font-medium text-ink">{costConfirm.title}</div>
              <p className="mt-0.5 text-[11.5px] text-ink-2">{costConfirm.description}</p>
              <div className="mt-2 flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setCostConfirm(null)}
                  className="rounded-lg px-2.5 py-1 text-[11.5px] text-muted transition hover:bg-fill-hover hover:text-ink"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    syncMentionsToSelection();
                    handleSubmit(e as unknown as React.FormEvent);
                  }}
                  className="rounded-lg bg-primary px-3 py-1 text-[11.5px] font-medium text-primary-foreground transition hover:opacity-90"
                >
                  {costConfirm.confirmLabel}
                </button>
              </div>
            </div>
          )}

          {ambiguousPrompt && (
            <div className="mx-3 mb-2 rounded-2xl border border-line-strong bg-surface-2 px-3.5 py-2.5 text-xs">
              <div className="font-medium text-ink">{ambiguousPrompt.title}</div>
              <p className="mt-0.5 text-[11.5px] text-ink-2">{ambiguousPrompt.question}</p>
              <div className="mt-2 flex flex-wrap justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    dock.selectLayerTarget(
                      ambiguousPrompt.nodeId,
                      ambiguousPrompt.directionId,
                      ambiguousPrompt.targetLayer,
                    );
                    const cur = useCanvasStore.getState().selectedLayer;
                    if (cur) {
                      dock.applyLayerCommand(
                        cur.nodeId,
                        cur.directionId,
                        cur.layer,
                        cur.fingerprint,
                        ambiguousPrompt.phrase,
                      );
                    }
                    setAmbiguousPrompt(null);
                    dock.clearSubmitted();
                  }}
                  className="rounded-lg border border-line-strong bg-well px-2.5 py-1 text-[11.5px] text-ink transition hover:bg-fill-hover"
                >
                  {ambiguousPrompt.layerButtonLabel}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    dock.applyDirectionColorCommand(
                      ambiguousPrompt.nodeId,
                      ambiguousPrompt.directionId,
                      ambiguousPrompt.phrase,
                    );
                    setAmbiguousPrompt(null);
                    dock.clearSubmitted();
                  }}
                  className="rounded-lg bg-primary px-2.5 py-1 text-[11.5px] font-medium text-primary-foreground transition hover:opacity-90"
                >
                  {ambiguousPrompt.wholeButtonLabel}
                </button>
              </div>
            </div>
          )}

          {clarifying && !skillsOpen && (
            <button
              type="button"
              onClick={() => {
                flow.dismissNotice();
                requestAnimationFrame(() => inputRef.current?.focus());
              }}
              className="mx-4 mb-4 flex shrink-0 items-center justify-center gap-2 rounded-xl bg-fill-hover py-2.5 text-xs font-medium text-ink-2 hover:bg-fill-selected hover:text-ink"
            >
              <SquarePen className="size-3.5" />
              修改需求
            </button>
          )}
          {/* Composer */}
          <div hidden={clarifying} className="relative shrink-0 border-t border-line p-3">
            {/* Inline @ / # trigger popover */}
            {activeTrigger && (
              <div
                ref={triggerListRef}
                role="listbox"
                aria-label={triggerHeading}
                className="altera-glass absolute right-3 bottom-full left-3 z-40 mb-2 max-h-[min(240px,30dvh)] overflow-y-auto rounded-2xl border border-line-strong p-1.5 shadow-2xl"
              >
                <div className="flex items-center justify-between px-2.5 py-1 text-[10.5px] font-medium text-muted">
                  <span>{triggerHeading}</span>
                  <span>↑↓ 选择 · Enter 确认</span>
                </div>

                {triggerItems.length === 0 ? (
                  <div className="px-2.5 py-3 text-center text-[11.5px] text-muted">
                    {activeTrigger.trigger === "@"
                      ? "画布上暂无可引用的节点"
                      : activeTrigger.trigger === "#"
                        ? "暂无已保存的技法卡，可先运行 /保存技法"
                        : "没有匹配的内置技能"}
                  </div>
                ) : (
                  triggerItems.map((item, idx) => (
                    <button
                      key={item.id}
                      type="button"
                      role="option"
                      aria-selected={idx === highlightIdx}
                      onMouseEnter={() => setHighlightIdx(idx)}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => handleSelectTriggerItem(item)}
                      className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition ${
                        idx === highlightIdx
                          ? "bg-fill-selected text-ink"
                          : "text-ink-2 hover:bg-fill-hover"
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[12px] font-medium text-ink">
                          {item.title}
                        </div>
                        {item.subtitle && (
                          <div className="truncate text-[11px] text-muted">{item.subtitle}</div>
                        )}
                      </div>
                      <span className="shrink-0 rounded-md bg-fill-hover px-1.5 py-0.5 text-[10px] text-ink-2">
                        {item.badge}
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}

            {/* Input box with unified attached context strip inside */}
            <form
              onSubmit={submitAssistantMessage}
              className="overflow-hidden rounded-2xl border border-line-strong bg-well transition focus-within:border-ink-2/60"
            >
              {(inputs.length > 0 ||
                otherMentions.length > 0 ||
                otherAttachments.length > 0 ||
                showContext) && (
                <div className="flex max-h-[min(134px,22dvh)] flex-wrap items-center gap-1.5 overflow-y-auto border-b border-line/60 px-2.5 py-2">
                  {inputs.length > 0 && flow.offerVision && (
                    <label className="flex w-full cursor-pointer items-center gap-1.5 text-[11px] text-ink-2">
                      <input type="checkbox" className="accent-current" checked={!flow.textOnly}
                        onChange={e => flow.setTextOnly(!e.target.checked)} />
                      读图规划 · {flow.textOnly ? "仅按文字规划" : "确认后发送缩略图"}
                    </label>
                  )}
                  {inputs.map((input) => (
                    <AssistantInputChip
                      key={input.id}
                      input={input}
                      setMain={flow.setMain}
                      onRemove={() => {
                        if (input.attachmentId) removeAttachedImage(input.attachmentId);
                        else if (input.nodeId != null) removeNodeReference(input.nodeId);
                      }}
                    />
                  ))}
                  {otherMentions.map((node) => (
                    <span
                      key={node.id}
                      className="inline-flex items-center gap-1 rounded-lg border border-line-strong bg-fill-selected px-2 py-0.5 text-[11px] text-ink"
                    >
                      <AtSign className="h-3 w-3 text-muted" />
                      <span className="max-w-[140px] truncate">{formatNodeMentionLabel(node)}</span>
                      <button
                        type="button"
                        aria-label={`移除引用 ${formatNodeMentionLabel(node)}`}
                        onClick={() => removeNodeReference(node.id)}
                        className="text-muted hover:text-ink"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}

                  {showContext && (
                    <span className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface-2/80 px-2 py-0.5 text-[11px] text-ink-2">
                      <span>上下文：{presentation.pillLabel}</span>
                      <button
                        type="button"
                        aria-label="取消当前选中上下文"
                        onClick={clearCommandScope}
                        className="text-muted hover:text-ink"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  )}

                  {otherAttachments.map((img) => (
                    <span
                      key={img.id}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface-2/80 py-0.5 pr-1.5 pl-1 text-[11px] text-ink-2"
                    >
                      <img
                        src={img.previewUrl}
                        alt={img.file.name}
                        className="h-4 w-4 rounded object-cover"
                      />
                      <span className="max-w-[96px] truncate">{img.file.name}</span>
                      <button
                        type="button"
                        aria-label={`移除附件 ${img.file.name}`}
                        onClick={() => removeAttachedImage(img.id)}
                        className="text-muted hover:text-ink"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              <textarea
                ref={inputRef}
                rows={2}
                aria-label="向 AI 创意助手发送指令"
                placeholder={
                  scope.kind === "layer" ||
                  (start && scope.kind !== "none" && !attachedImages.length)
                    ? presentation.placeholder
                    : start
                      ? "描述你的创意，或拖入图片…"
                      : "继续描述需求，输入 @ 引用节点…"
                }
                value={phrase}
                onChange={(e) =>
                  handleTextareaChange(
                    e.target.value,
                    e.target.selectionStart ?? e.target.value.length,
                  )
                }
                onClick={(e) => {
                  const target = e.currentTarget;
                  setActiveTrigger(
                    detectActiveTrigger(target.value, target.selectionStart ?? target.value.length),
                  );
                }}
                onKeyDown={handleTextareaKeyDown}
                onPaste={handlePaste}
                className="w-full resize-none bg-transparent px-3.5 pt-2.5 pb-1 text-[13px] leading-relaxed text-ink placeholder:text-muted focus:outline-none"
              />

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files?.length) {
                    addImages(e.target.files);
                    e.target.value = "";
                  }
                }}
              />

              <div className="flex items-center justify-between gap-1.5 px-2 pb-2">
                <div className="flex items-center gap-1">
                  {/* "+" quick insert menu */}
                  <Popover.Root open={plusMenuOpen} onOpenChange={setPlusMenuOpen}>
                    <Popover.Trigger asChild>
                      <button
                        type="button"
                        aria-label="添加节点、图片、技能或技法"
                        className="grid h-7 w-7 place-items-center rounded-xl text-ink-2 transition hover:bg-fill-hover hover:text-ink"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    </Popover.Trigger>
                    <Popover.Portal>
                      <Popover.Content
                        side="top"
                        align="start"
                        sideOffset={8}
                        className="altera-glass z-50 w-48 rounded-2xl border border-line-strong p-1.5 text-xs text-ink shadow-2xl"
                      >
                        <button
                          type="button"
                          onClick={() => insertTriggerChar("@")}
                          className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left transition hover:bg-fill-hover"
                        >
                          <AtSign className="h-3.5 w-3.5 text-muted" />
                          <span>引用画布节点 (@)</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPlusMenuOpen(false);
                            fileInputRef.current?.click();
                          }}
                          className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left transition hover:bg-fill-hover"
                        >
                          <ImagePlus className="h-3.5 w-3.5 text-muted" />
                          <span>上传参考图</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => insertTriggerChar("/")}
                          className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left transition hover:bg-fill-hover"
                        >
                          <Wand2 className="h-3.5 w-3.5 text-muted" />
                          <span>设计技能 (/)</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => insertTriggerChar("#")}
                          className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left transition hover:bg-fill-hover"
                        >
                          <Hash className="h-3.5 w-3.5 text-muted" />
                          <span>技法模板 (#)</span>
                        </button>
                      </Popover.Content>
                    </Popover.Portal>
                  </Popover.Root>

                  <Tooltip label="上传图片" side="top">
                    <button
                      type="button"
                      aria-label="上传图片到创意助手"
                      className="grid size-7 place-items-center rounded-lg text-ink-2 transition hover:bg-fill-hover hover:text-ink"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <ImagePlus className="size-4" />
                    </button>
                  </Tooltip>
                  {/* Task mode selector */}
                  <Popover.Root open={modeMenuOpen} onOpenChange={setModeMenuOpen}>
                    <Popover.Trigger asChild>
                      <button
                        type="button"
                        className="inline-flex h-7 items-center gap-1 rounded-xl px-2 text-[11.5px] font-medium text-ink-2 transition hover:bg-fill-hover hover:text-ink"
                      >
                        <span className="text-muted">模式</span>
                        <span>{taskLabels[choice] ?? "自动"}</span>
                        <ChevronDown className="h-3 w-3 text-muted" />
                      </button>
                    </Popover.Trigger>
                    <Popover.Portal>
                      <Popover.Content
                        side="top"
                        align="start"
                        sideOffset={8}
                        className="altera-glass z-50 w-36 rounded-2xl border border-line-strong p-1 text-xs text-ink shadow-2xl"
                      >
                        {MODE_OPTIONS.map((opt) => (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => {
                              setChoice(opt.value);
                              setModeMenuOpen(false);
                            }}
                            className={`flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-left transition ${
                              choice === opt.value
                                ? "bg-fill-selected font-medium text-ink"
                                : "text-ink-2 hover:bg-fill-hover"
                            }`}
                          >
                            <span>{opt.label}</span>
                          </button>
                        ))}
                      </Popover.Content>
                    </Popover.Portal>
                  </Popover.Root>
                </div>

                {/* Send button */}
                <button
                  type="submit"
                  disabled={!canSend}
                  aria-label="发送指令"
                  className="grid size-8 place-items-center rounded-full bg-primary text-primary-foreground transition hover:opacity-90 disabled:opacity-35"
                >
                  <ArrowUp className="size-4" />
                </button>
              </div>
            </form>
          </div>
        </m.aside>
      )}
    </AnimatePresence>
  );
}
