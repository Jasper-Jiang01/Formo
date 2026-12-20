import { contentNodes } from "@/store/positions.ts";
import {
  buildCostConfirmation,
  detectAmbiguousScope,
  extractFirstQuotedText,
  getScopePresentation,
  parsePairMixIntent,
  requestedColor,
  resolveCommandScope,
  type AmbiguousScopePrompt,
  type CommandChipActionId,
  type CostConfirmationSpec,
} from "@core/commandBar.ts";
import { resolveTask, type TaskChoice } from "@core/imageTask.ts";
import {
  fallbackCommandDecision,
  isCreateReferenceGroupCommand,
  type CommandContextSnapshot,
  type CommandToolDecision,
} from "@core/commandRouter.ts";
import { routeCommandWithPlatform } from "@core/platform.ts";
import { getGroupMembers } from "@core/moodboard.ts";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useCanvasStore } from "@/store/canvasStore.ts";
import type { DockChatMessage } from "./ChatHistoryDrawer.tsx";

export interface AttachedDockImage {
  id: string;
  file: File;
  previewUrl: string;
}

export function useCommandDock() {
  const [choice, setChoice] = useState<TaskChoice>("auto");
  const [phrase, setPhrase] = useState("");
  const [focused, setFocused] = useState(false);
  const [costConfirm, setCostConfirm] = useState<CostConfirmationSpec | null>(null);
  const [ambiguousPrompt, setAmbiguousPrompt] = useState<AmbiguousScopePrompt | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatMessages, setChatMessages] = useState<DockChatMessage[]>([]);
  const [attachedImages, setAttachedImages] = useState<AttachedDockImage[]>([]);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const prevRunningRef = useRef(false);
  const routingRef = useRef(false);

  const aiConfig = useCanvasStore((s) => s.aiConfig);
  const mode = useCanvasStore((s) => s.serviceMode);
  const nodes = useCanvasStore((s) => contentNodes(s.nodes));
  const edges = useCanvasStore((s) => s.edges);
  const running = nodes.some((n) => n.status === "running");
  const selectedIds = useCanvasStore((s) => s.selectedIds);
  const selectedDirections = useCanvasStore((s) => s.selectedDirections);
  const selectedLayer = useCanvasStore((s) => s.selectedLayer);
  const promptFocusTick = useCanvasStore((s) => s.promptFocusTick);

  const selectNode = useCanvasStore((s) => s.selectNode);
  const setSelectedIds = useCanvasStore((s) => s.setSelectedIds);
  const selectDirectionTarget = useCanvasStore((s) => s.selectDirectionTarget);
  const selectLayerTarget = useCanvasStore((s) => s.selectLayerTarget);
  const clearSubSelection = useCanvasStore((s) => s.clearSubSelection);
  const clearCommandScope = useCanvasStore((s) => s.clearCommandScope);
  const quickExploreFromPrompt = useCanvasStore((s) => s.quickExploreFromPrompt);
  const applyLayerCommand = useCanvasStore((s) => s.applyLayerCommand);
  const applyDirectionColorCommand = useCanvasStore((s) => s.applyDirectionColorCommand);
  const applyBriefCommand = useCanvasStore((s) => s.applyBriefCommand);
  const organizeBrief = useCanvasStore((s) => s.organizeBrief);
  const openEditor = useCanvasStore((s) => s.openEditor);
  const openImageEdit = useCanvasStore((s) => s.openImageEdit);
  const extractPaletteFromAsset = useCanvasStore((s) => s.extractPaletteFromAsset);
  const createMoodboardFromAssets = useCanvasStore((s) => s.createMoodboardFromAssets);
  const ungroupMoodboard = useCanvasStore((s) => s.ungroupMoodboard);
  const connectMoodboardToExplore = useCanvasStore((s) => s.connectMoodboardToExplore);
  const branchPaletteDirections = useCanvasStore((s) => s.branchPaletteDirections);
  const updateGenerateConstraint = useCanvasStore((s) => s.updateGenerateConstraint);
  const branchDirection = useCanvasStore((s) => s.branchDirection);
  const setMixSelection = useCanvasStore((s) => s.setMixSelection);
  const exportReviewBoard = useCanvasStore((s) => s.exportReviewBoard);
  const saveCurrentAsTechnique = useCanvasStore((s) => s.saveCurrentAsTechnique);
  const importImages = useCanvasStore((s) => s.importImages);
  const showToast = useCanvasStore((s) => s.showToast);

  useEffect(() => {
    if (prevRunningRef.current && !running) {
      const latestGen = [...contentNodes(useCanvasStore.getState().nodes)]
        .reverse()
        .find((n) => n.kind === "generate");
      const errMsg =
        latestGen?.status === "error"
          ? latestGen.lastRunMeta?.error || "生成未完成，请检查模型配置或登录状态"
          : undefined;
      setChatMessages((prev) =>
        prev.map((m) =>
          m.pending
            ? {
                ...m,
                pending: false,
                text: errMsg
                  ? `未能生成方向：${errMsg}`
                  : `已生成 ${latestGen?.directions?.length || 0} 个方向并更新到画布。`,
                targetNodeId: m.targetNodeId ?? latestGen?.id,
                targetLabel: m.targetLabel ?? (latestGen ? "定位到探索节点" : undefined),
              }
            : m,
        ),
      );
    }
    prevRunningRef.current = running;
  }, [running]);

  const attachImageFiles = (files: FileList | File[]) => {
    const list = Array.from(files).filter((f) => f.type.startsWith("image/"));
    if (!list.length) return;
    setAttachedImages((prev) => {
      const remaining = Math.max(0, 4 - prev.length);
      const next = list.slice(0, remaining).map((file) => ({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        file,
        previewUrl: URL.createObjectURL(file),
      }));
      return [...prev, ...next];
    });
  };

  const removeAttachedImage = (id: string) => {
    setAttachedImages((prev) => {
      const target = prev.find((item) => item.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((item) => item.id !== id);
    });
  };

  const clearAttachedImages = () => {
    setAttachedImages((prev) => {
      for (const item of prev) URL.revokeObjectURL(item.previewUrl);
      return [];
    });
  };

  const appendChatTurn = (
    userText: string,
    assistantText: string,
    opts?: {
      attachments?: string[];
      pending?: boolean;
      targetNodeId?: number;
      targetLabel?: string;
    },
  ) => {
    const now = Date.now();
    setChatMessages((prev) => [
      ...prev.slice(-24),
      {
        id: `u-${now}`,
        role: "user",
        text: userText,
        attachments: opts?.attachments,
        time: now,
      },
      {
        id: `a-${now + 1}`,
        role: "assistant",
        text: assistantText,
        pending: opts?.pending,
        targetNodeId: opts?.targetNodeId,
        targetLabel: opts?.targetLabel,
        time: now + 1,
      },
    ]);
  };

  const clearChat = () => setChatMessages([]);

  useEffect(() => {
    if (promptFocusTick > 0) {
      inputRef.current?.focus();
    }
  }, [promptFocusTick]);

  const scope = useMemo(
    () =>
      resolveCommandScope({
        nodes,
        selectedIds,
        selectedDirections,
        selectedLayer,
      }),
    [nodes, selectedIds, selectedDirections, selectedLayer],
  );
  const presentation = useMemo(() => getScopePresentation(scope), [scope]);
  const isStaleLayer = scope.kind === "layer" && scope.stale;

  // Clear pending confirmation cards if selection scope changes underneath
  const scopeKey = useMemo(() => {
    if (scope.kind === "none") return "none";
    if (scope.kind === "layer") return `layer:${scope.nodeId}:${scope.directionId ?? ""}:${scope.layer}`;
    if (scope.kind === "direction") return `dir:${scope.nodeId}:${scope.directionId}`;
    if (scope.kind === "directions")
      return `dirs:${scope.items.map((i) => `${i.nodeId}:${i.directionId}`).join(",")}`;
    if (scope.kind === "assets") return `assets:${scope.nodeIds.join(",")}`;
    return `${scope.kind}:${scope.nodeId}`;
  }, [scope]);

  useEffect(() => {
    setCostConfirm(null);
    setAmbiguousPrompt(null);
  }, [scopeKey]);

  const selectedNode =
    selectedIds.length === 1 ? nodes.find((n) => n.id === selectedIds[0]) : undefined;
  const singleImage = Boolean(selectedNode?.image || selectedNode?.artwork?.image);
  const taskLabels = {
    auto: "自动",
    edit: "精准修图",
    visual: "视觉生成",
    poster: "海报设计",
    style: "风格探索",
  };
  const predicted = phrase.trim() ? resolveTask(phrase, choice, singleImage) : choice;

  const updatePendingChatText = (text: string, opts?: { targetNodeId?: number; targetLabel?: string }) => {
    setChatMessages((prev) =>
      prev.map((m) =>
        m.pending
          ? {
              ...m,
              text,
              ...(opts?.targetNodeId !== undefined ? { targetNodeId: opts.targetNodeId } : {}),
              ...(opts?.targetLabel !== undefined ? { targetLabel: opts.targetLabel } : {}),
            }
          : m,
      ),
    );
  };

  const settlePendingChat = (
    message: string,
    opts?: { targetNodeId?: number; targetLabel?: string },
  ) => {
    setChatMessages((prev) =>
      prev.map((m) =>
        m.pending
          ? {
              ...m,
              pending: false,
              text: message,
              ...(opts?.targetNodeId !== undefined ? { targetNodeId: opts.targetNodeId } : {}),
              ...(opts?.targetLabel !== undefined ? { targetLabel: opts.targetLabel } : {}),
            }
          : m,
      ),
    );
  };

  const dispatchToolDecision = (decision: CommandToolDecision) => {
    switch (decision.tool) {
      case "chat_reply":
        settlePendingChat(decision.reply);
        clearSubmitted();
        return;
      case "extract_palette":
        if (scope.kind === "asset") {
          extractPaletteFromAsset(scope.nodeId);
          settlePendingChat(decision.reply || "已从该参考图提取色板并放到画布上。", {
            targetNodeId: scope.nodeId,
            targetLabel: "定位到参考图",
          });
          clearSubmitted();
          return;
        }
        settlePendingChat("请先在画布上选中一张参考图，再提取色板。");
        return;
      case "create_moodboard":
        if (scope.kind === "assets") {
          const boardId = createMoodboardFromAssets(scope.nodeIds);
          settlePendingChat(
            decision.reply || `已将 ${scope.nodeIds.length} 张参考图合并为参考组。`,
            { targetNodeId: boardId ?? undefined, targetLabel: "定位到参考组" },
          );
          clearSubmitted();
          return;
        }
        settlePendingChat("请先框选或按住 Shift 多选至少 2 张参考图，再合并为参考组。");
        return;
      case "edit_image":
        updatePendingChatText(decision.reply || "正在打开局部精修视图…");
        quickExploreFromPrompt(
          decision.prompt,
          "edit",
          () => {
            settlePendingChat(decision.reply || "已基于所选图片打开局部精修。");
            clearSubmitted();
          },
          settlePendingChat,
        );
        if (useCanvasStore.getState().imageEdit) {
          settlePendingChat(decision.reply || "已基于所选图片打开局部精修。");
          clearSubmitted();
        }
        return;
      case "design_poster":
        updatePendingChatText(decision.reply || "已准备海报探索链路，请确认后开始生成…");
        quickExploreFromPrompt(decision.prompt, "poster", clearSubmitted, settlePendingChat);
        if (contentNodes(useCanvasStore.getState().nodes) !== nodes) {
          clearSubmitted();
        }
        return;
      case "generate_visual":
        updatePendingChatText(
          decision.reply ||
            (scope.kind === "generate"
              ? "已更新本轮探索指令，请确认后开始生成…"
              : "已准备「需求 → 探索」视觉链路，请确认后开始生成…"),
        );
        quickExploreFromPrompt(decision.prompt, "visual", clearSubmitted, settlePendingChat);
        if (contentNodes(useCanvasStore.getState().nodes) !== nodes) {
          clearSubmitted();
        }
        return;
    }
  };

  const clearSubmitted = () => {
    setPhrase("");
    setChoice("auto");
    setCostConfirm(null);
    setAmbiguousPrompt(null);
  };

  const executeConfirmedCost = (spec: CostConfirmationSpec) => {
    setCostConfirm(null);
    if (scope.kind === "style") {
      if (spec.phrase === "使用当前参考组探索") {
        connectMoodboardToExplore(scope.nodeId);
        settlePendingChat("已连接当前参考组并开始探索。");
        clearSubmitted();
        return;
      }
      quickExploreFromPrompt(spec.phrase, spec.choice, clearSubmitted, settlePendingChat);
      if (contentNodes(useCanvasStore.getState().nodes) !== nodes) clearSubmitted();
      return;
    }
    quickExploreFromPrompt(spec.phrase, spec.choice, clearSubmitted, settlePendingChat);
    if (useCanvasStore.getState().imageEdit || contentNodes(useCanvasStore.getState().nodes) !== nodes) {
      clearSubmitted();
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (isStaleLayer) return;

    if (costConfirm) {
      appendChatTurn(costConfirm.phrase, "已确认并开始在画布上探索…", { pending: true });
      executeConfirmedCost(costConfirm);
      return;
    }

    const clean = phrase.trim();
    const filesToImport = attachedImages.map((item) => item.file);
    const fileNames = filesToImport.map((f) => f.name);
    if (!clean && filesToImport.length === 0) return;

    if (filesToImport.length > 0) {
      clearAttachedImages();
      const target =
        scope.kind === "style" ? { boardId: scope.nodeId } : { x: 180, y: 180 };
      const coldStartMode: TaskChoice = /海报|排版|活动卡/.test(clean) ? "poster" : "visual";
      void importImages(filesToImport, target)
        .then(() => {
          if (clean) {
            quickExploreFromPrompt(clean, coldStartMode, clearSubmitted, settlePendingChat);
          }
        })
        .catch((err) => {
          settlePendingChat(
            `导入参考图失败：${err instanceof Error ? err.message : "请重试"}`,
          );
        });
      appendChatTurn(
        clean || `上传了 ${filesToImport.length} 张参考图`,
        clean
          ? "已将参考图加入画布，并自动建好「参考 + 需求 → 探索」链路，正在生成方案…"
          : "已将参考图放到画布上，你可以继续说说想怎么改。",
        { attachments: fileNames, pending: Boolean(clean) },
      );
      if (!clean) clearSubmitted();
      return;
    }

    if (scope.kind === "layer") {
      const res = applyLayerCommand(
        scope.nodeId,
        scope.directionId,
        scope.layer,
        scope.fingerprint,
        clean,
      );
      if (res.ok) {
        appendChatTurn(clean, `已定向修改「${scope.shortName}」。`, {
          targetNodeId: scope.nodeId,
          targetLabel: "定位到该稿件",
        });
        clearSubmitted();
      } else {
        appendChatTurn(clean, "未识别到具体修改内容，请输入颜色或用引号标出新文案。");
      }
      return;
    }

    if (scope.kind === "brief") {
      void applyBriefCommand(scope.nodeId, clean);
      appendChatTurn(clean, "已按你的指令更新需求节点内容。", {
        targetNodeId: scope.nodeId,
        targetLabel: "定位到需求节点",
      });
      clearSubmitted();
      return;
    }

    if (scope.kind === "palette") {
      branchPaletteDirections(scope.nodeId, clean, 2);
      appendChatTurn(clean, "已基于当前色板在画布上生成 2 个新配色分支。", {
        targetNodeId: scope.nodeId,
        targetLabel: "定位到色板节点",
      });
      clearSubmitted();
      return;
    }

    if (scope.kind === "directions") {
      const mix = parsePairMixIntent(clean, scope.items);
      if (mix) {
        const cItem = scope.items[mix.colorIdx]!;
        const lItem = scope.items[mix.layoutIdx]!;
        setMixSelection(cItem.nodeId, "borrow", cItem.dirIdx);
        setMixSelection(lItem.nodeId, "keep", lItem.dirIdx);
        const msg = `已预选「借 ${cItem.label} 配色，留 ${lItem.label} 版式」，请在右侧预览后组合。`;
        showToast(msg);
        appendChatTurn(clean, msg, { targetNodeId: cItem.nodeId, targetLabel: "定位到探索节点" });
        clearSubmitted();
        return;
      }
      const singlePick = clean.match(/(?:只看|选择?|只要)\s*(?:方向\s*)?([A-Za-z])/i)?.[1];
      if (singlePick) {
        const found = scope.items.find((i) => i.label.toUpperCase() === singlePick.toUpperCase());
        if (found) {
          selectDirectionTarget(found.nodeId, found.directionId, false);
          appendChatTurn(clean, `已聚焦到方向 ${found.label}。`, {
            targetNodeId: found.nodeId,
            targetLabel: "定位到该方向",
          });
          clearSubmitted();
          return;
        }
      }
      const hint = "当前多选了多个方向，可输入「借 A 配色，留 B 版式」或点击上方快捷操作。";
      showToast(hint);
      appendChatTurn(clean, hint);
      return;
    }

    if (scope.kind === "asset") {
      if (/提取配色|取色|提取色板|色板/.test(clean) && !/探索|生成|海报/.test(clean)) {
        extractPaletteFromAsset(scope.nodeId);
        appendChatTurn(clean, "已从该参考图提取色板并放到画布上。", {
          targetNodeId: scope.nodeId,
          targetLabel: "定位到参考图",
        });
        clearSubmitted();
        return;
      }
      const task = resolveTask(clean, choice, Boolean(selectedNode?.image));
      if (task === "edit") {
        appendChatTurn(clean, "已基于所选参考图打开局部修图。", {
          pending: true,
          targetNodeId: scope.nodeId,
          targetLabel: "定位到参考图",
        });
        quickExploreFromPrompt(
          clean,
          choice,
          () => {
            settlePendingChat("已基于所选参考图打开局部修图。");
            clearSubmitted();
          },
          settlePendingChat,
        );
        if (useCanvasStore.getState().imageEdit) {
          settlePendingChat("已基于所选参考图打开局部修图。");
          clearSubmitted();
        }
        return;
      }
    }

    if (scope.kind === "assets") {
      if (isCreateReferenceGroupCommand(clean)) {
        const boardId = createMoodboardFromAssets(scope.nodeIds);
        appendChatTurn(clean, `已将 ${scope.nodeIds.length} 张参考图合并为参考组。`, {
          targetNodeId: boardId ?? undefined,
          targetLabel: "定位到参考组",
        });
        clearSubmitted();
        return;
      }
    }

    if (scope.kind === "direction") {
      const poster = nodes.find((n) => n.id === scope.nodeId)?.directions?.[scope.dirIdx];
      if (poster?.artwork.mode === "visual" && poster.artwork.image) {
        openImageEdit(scope.nodeId, clean, scope.directionId);
        appendChatTurn(clean, "已打开该方向的局部修图视图。", {
          targetNodeId: scope.nodeId,
          targetLabel: "定位到该方向",
        });
        clearSubmitted();
        return;
      }
      if (poster && /^(?:请)?(?:只改|仅改|换个|换一版|试新|调整|更换)(?:配色|颜色|构图|材质|风格|创意概念)[。！!]?$/.test(clean)) {
        const axis = /配色|颜色/.test(clean) ? "palette" : /构图/.test(clean) ? "composition" :
          /材质/.test(clean) ? "texture" : /风格/.test(clean) ? "style" : "concept";
        branchDirection(scope.nodeId, scope.dirIdx, axis);
        appendChatTurn(clean, "已基于当前方向发散出新的局部探索分支。", {
          targetNodeId: scope.nodeId,
          targetLabel: "定位到探索节点",
        });
        clearSubmitted();
        return;
      }
      const ambiguous = detectAmbiguousScope(clean, scope, nodes);
      if (ambiguous) {
        setAmbiguousPrompt(ambiguous);
        return;
      }
      const explicit = requestedColor(clean) || extractFirstQuotedText(clean);
      const targetNode = nodes.find((n) => n.id === scope.nodeId);
      const targetDir =
        targetNode?.kind === "generate"
          ? targetNode.directions?.[scope.dirIdx]
          : undefined;
      const art = targetDir?.artwork ?? targetNode?.artwork;
      const named = clean.match(/按钮|标题|副标题|时间地点|角标|底色/);
      if (named && explicit && art?.mode !== "visual") {
        const layerKey = /按钮/.test(named[0])
          ? "cta"
          : /副标题|时间地点/.test(named[0])
            ? "sub"
            : /标题/.test(named[0])
              ? "title"
              : /角标/.test(named[0])
                ? "badge"
                : "bg";
        selectLayerTarget(scope.nodeId, scope.isEditNode ? undefined : scope.directionId, layerKey);
        const currentLayer = useCanvasStore.getState().selectedLayer;
        if (currentLayer) {
          const res = applyLayerCommand(
            currentLayer.nodeId,
            currentLayer.directionId,
            currentLayer.layer,
            currentLayer.fingerprint,
            clean,
          );
          if (res.ok) {
            appendChatTurn(clean, `已修改该方向的「${named[0]}」。`, {
              targetNodeId: scope.nodeId,
              targetLabel: "定位到该稿件",
            });
            clearSubmitted();
          }
        }
        return;
      }
      if (targetDir) {
        if (/^(继续探索|继续发散)$/.test(clean)) {
          branchDirection(scope.nodeId, scope.dirIdx);
          appendChatTurn(clean, "已基于当前方向继续发散出新分支。", {
            targetNodeId: scope.nodeId,
            targetLabel: "定位到探索节点",
          });
          clearSubmitted();
        } else {
          const hint = "当前聚焦单个方向：可输入「只改配色」「只改构图」「继续探索」，或点选具体图层再修改。";
          showToast(hint);
          appendChatTurn(clean, hint);
        }
        return;
      }
    }

    // Intercept local poster-layer edit commands on mix/edit/generate nodes (0 credits)
    // so "把按钮改成蓝色" / "把标题改成XXX" never accidentally triggers a paid new exploration.
    const localLayerMatch = clean.match(/按钮|主按钮|CTA|主标题|副标题|时间地点|标题|角标|标签|底色|背景/i);
    const localEditVerb = /改成|改为|换成|换为|调成|设为|改大|改小|变亮|变暗|加深|变浅|只改|仅改/.test(clean);
    if (localLayerMatch && localEditVerb) {
      const candidateNode =
        (selectedNode &&
          (selectedNode.kind === "mix" ||
            selectedNode.kind === "edit" ||
            selectedNode.kind === "generate")
          ? selectedNode
          : nodes
              .slice()
              .reverse()
              .find((n) => (n.kind === "mix" || n.kind === "edit") && n.artwork?.mode !== "visual")) ??
        undefined;
      const targetArt =
        candidateNode?.kind === "generate"
          ? candidateNode.directions?.[candidateNode.keepIdx ?? 0]?.artwork
          : candidateNode?.artwork;
      const targetDirId =
        candidateNode?.kind === "generate"
          ? candidateNode.directions?.[candidateNode.keepIdx ?? 0]?.id
          : undefined;
      if (candidateNode && targetArt && targetArt.mode !== "visual") {
        const token = localLayerMatch[0];
        const layerKey = /按钮|CTA/i.test(token)
          ? ("cta" as const)
          : /副标题|时间地点/.test(token)
            ? ("sub" as const)
            : /标题/.test(token)
              ? ("title" as const)
              : /角标|标签/.test(token)
                ? ("badge" as const)
                : ("bg" as const);
        // Support both quoted text and unquoted "把标题改成夏日特惠"
        const normalizedClean =
          !extractFirstQuotedText(clean) && !requestedColor(clean)
            ? (() => {
                const m = clean.match(/(?:改成|改为|换成|换为|设为)\s*([^\s，。！？,!.]{1,40})/);
                return m?.[1] ? `${clean}「${m[1]}」` : clean;
              })()
            : clean;
        selectLayerTarget(candidateNode.id, targetDirId, layerKey);
        const currentLayer = useCanvasStore.getState().selectedLayer;
        if (currentLayer) {
          const res = applyLayerCommand(
            currentLayer.nodeId,
            currentLayer.directionId,
            currentLayer.layer,
            currentLayer.fingerprint,
            normalizedClean,
          );
          if (res.ok) {
            appendChatTurn(
              clean,
              `已仅修改「${token}」，其余图层已锁定（本机修改 · 0 积分）。`,
              {
                targetNodeId: candidateNode.id,
                targetLabel: "定位到该稿件",
              },
            );
            clearSubmitted();
            return;
          }
        }
      }
    }

    if (routingRef.current) return;

    // Cloud runs show the actual route, photos and cost in the store approval.
    const preview = aiConfig.enabled && scope.kind !== "direction"
      ? null : buildCostConfirmation(clean, scope, nodes, aiConfig, choice);
    if (preview) {
      setCostConfirm(preview);
      return;
    }

    // Explicit user-selected mode bypasses LLM router
    if (choice !== "auto") {
      appendChatTurn(
        clean,
        scope.kind === "generate"
          ? "已更新本轮探索指令，请确认后开始生成…"
          : "已准备「需求 → 探索」链路，请确认后开始生成…",
        {
          pending: true,
          targetNodeId: scope.kind === "generate" ? scope.nodeId : undefined,
          targetLabel: "定位到探索节点",
        },
      );
      quickExploreFromPrompt(clean, choice, clearSubmitted, settlePendingChat);
      if (useCanvasStore.getState().imageEdit || contentNodes(useCanvasStore.getState().nodes) !== nodes) {
        clearSubmitted();
      }
      return;
    }

    // Unified Tool-Calling Router + State Machine
    const contextSnapshot: CommandContextSnapshot = {
      scopeKind: scope.kind,
      selectedNodeKind: selectedNode?.kind,
      selectedNodeName: selectedNode?.name || selectedNode?.title,
      hasSelectedImage: singleImage,
      selectedCount: selectedIds.length,
      hasCanvasPrimaryImage: nodes.some(
        (n) =>
          (n.kind === "asset" && n.image && (n.role === "作为主图" || n.role === "已有原稿")) ||
          (n.kind === "edit" && Boolean(n.artwork?.image || n.image)),
      ),
    };

    appendChatTurn(clean, "正在理解你的指令…", {
      pending: true,
      targetNodeId: scope.kind === "generate" ? scope.nodeId : undefined,
      targetLabel: "定位到探索节点",
    });

    if (aiConfig.enabled && aiConfig.platform) {
      routingRef.current = true;
      void routeCommandWithPlatform(clean, contextSnapshot)
        .then((res) => {
          if (res.error) {
            settlePendingChat(res.error);
            showToast(res.error);
            return;
          }
          const decision = res.decision ?? fallbackCommandDecision(clean, contextSnapshot);
          dispatchToolDecision(decision);
        })
        .catch(() => {
          dispatchToolDecision(fallbackCommandDecision(clean, contextSnapshot));
        })
        .finally(() => {
          routingRef.current = false;
        });
      return;
    }

    dispatchToolDecision(fallbackCommandDecision(clean, contextSnapshot));
  };

  const handleChipClick = (chipId: CommandChipActionId) => {
    switch (chipId) {
      case "global.remetaphor":
        setCostConfirm(
          buildCostConfirmation(
            "换个比喻，拉开构图与阅读顺序差距",
            scope,
            nodes,
            aiConfig,
            "auto",
          ),
        );
        return;
      case "global.reviewBoard":
        void exportReviewBoard();
        return;
      case "global.saveTechnique":
        saveCurrentAsTechnique();
        return;
      case "brief.organize":
        if (scope.kind === "brief") void organizeBrief(scope.nodeId);
        return;
      case "brief.checkLocks":
        if (scope.kind === "brief") {
          const brief = nodes.find((n) => n.id === scope.nodeId);
          const factItems = Object.values(brief?.lockedFacts || {}).filter(Boolean);
          const snippetItems = brief?.lockedSnippets || [];
          const allLocked = [...factItems, ...snippetItems];
          if (allLocked.length) {
            showToast(`已锁定 ${allLocked.length} 项必留内容：${allLocked.slice(0, 3).join("、")}`);
          } else {
            openEditor(scope.nodeId);
            showToast("暂无必留项，可在编辑框中勾选或锁定关键文案");
          }
        }
        return;
      case "asset.extractPalette":
        if (scope.kind === "asset") extractPaletteFromAsset(scope.nodeId);
        return;
      case "asset.multiSelectHint":
        if (scope.kind === "asset") {
          const looseAssets = nodes.filter((n) => n.kind === "asset" && !n.groupId);
          if (looseAssets.length >= 2) {
            setSelectedIds(looseAssets.map((n) => n.id));
          } else {
            showToast("按住 Shift 点击更多参考图，或导入多张图片后框选创建参考组");
          }
        }
        return;
      case "assets.createMoodboard":
        if (scope.kind === "assets") createMoodboardFromAssets(scope.nodeIds);
        return;
      case "assets.clear":
        clearCommandScope();
        return;
      case "style.pickImageColor":
        if (scope.kind === "style") {
          const members = getGroupMembers(nodes, scope.nodeId);
          if (members.length) {
            selectNode(members[0]!.id);
            showToast(`已选中「${members[0]!.name || "参考图"}」，可直接提取独立色板`);
          } else {
            showToast("请先添加参考图再取色");
          }
        }
        return;
      case "style.exploreGroup":
        if (scope.kind === "style") {
          const preview = buildCostConfirmation(
            "使用当前参考组探索",
            scope,
            nodes,
            aiConfig,
            "auto",
          );
          if (preview) setCostConfirm(preview);
          else connectMoodboardToExplore(scope.nodeId);
        }
        return;
      case "style.ungroup":
        if (scope.kind === "style") ungroupMoodboard(scope.nodeId);
        return;
      case "palette.branchTwo":
        if (scope.kind === "palette") {
          branchPaletteDirections(scope.nodeId, "保留主色，试两组新配色", 2);
        }
        return;
      case "palette.viewSource":
        if (scope.kind === "palette") {
          const ref = nodes.find((n) => n.id === scope.nodeId)?.sourceRef;
          if (ref && !ref.detached && nodes.some((n) => n.id === ref.nodeId && n.kind === ref.kind)) {
            selectNode(ref.nodeId);
            showToast(ref.label ? "已定位来源节点，原方向 " + ref.label + " v" + ref.version : "已定位来源节点");
            return;
          }
          const upstreamEdge = edges.find((e) => e.to === scope.nodeId);
          const sourceAsset = upstreamEdge
            ? nodes.find((n) => n.id === upstreamEdge.from && n.kind === "asset")
            : undefined;
          if (sourceAsset) {
            selectNode(sourceAsset.id);
            showToast(`已定位到原参考图「${sourceAsset.name || "参考图"}」`);
          } else {
            showToast("当前色板为独立资产块，暂无上游原图");
          }
        }
        return;
      case "generate.bold":
        if (scope.kind === "generate") {
          updateGenerateConstraint(scope.nodeId, { divergence: "bold" });
          if (nodes.find((n) => n.id === scope.nodeId)?.branchBase) {
            void useCanvasStore.getState().runExplore(scope.nodeId);
            return;
          }
          const preview = buildCostConfirmation(
            "大胆发散，拉开构图与视觉张力差距",
            scope,
            nodes,
            aiConfig,
            "auto",
          );
          if (preview) setCostConfirm(preview);
        }
        return;
      case "generate.viewDirections":
        if (scope.kind === "generate") {
          const gen = nodes.find((n) => n.id === scope.nodeId);
          if (gen?.directions?.length) {
            selectDirectionTarget(gen.id, gen.directions[0]!.id, false);
          } else {
            showToast("当前探索尚未生成方向，输入想法即可开始");
          }
        }
        return;
      case "direction.continueExplore":
        if (scope.kind === "direction") {
          if (scope.isEditNode) {
            openEditor(scope.nodeId);
            return;
          }
          branchDirection(scope.nodeId, scope.dirIdx);
        }
        return;
      case "direction.tryColor":
        if (scope.kind === "direction") {
          if (scope.isEditNode) applyDirectionColorCommand(scope.nodeId, undefined, "试新配色");
          else branchDirection(scope.nodeId, scope.dirIdx, "palette");
        }
        return;
      case "direction.localEdit":
        if (scope.kind === "direction") {
          const node = nodes.find((n) => n.id === scope.nodeId);
          const dir =
            node?.kind === "generate" && !scope.isEditNode
              ? node.directions?.[scope.dirIdx]
              : undefined;
          const art = dir?.artwork ?? node?.artwork;
          if (art?.mode === "visual" && art.image) {
            openImageEdit(scope.nodeId, "", scope.isEditNode ? undefined : scope.directionId);
            return;
          }
          const defaultLayer = art?.cta ? "cta" : art?.title ? "title" : "bg";
          selectLayerTarget(
            scope.nodeId,
            scope.isEditNode ? undefined : scope.directionId,
            defaultLayer,
          );
          inputRef.current?.focus();
        }
        return;
      case "direction.combine":
        if (scope.kind === "direction") {
          const node = nodes.find((n) => n.id === scope.nodeId);
          const other = node?.directions?.find((d) => d.id !== scope.directionId);
          if (other) {
            selectDirectionTarget(scope.nodeId, other.id, true);
          } else {
            showToast("需要至少 2 个方向才能组合对比");
          }
        }
        return;
      case "directions.mixFirstTwo":
        if (scope.kind === "directions" && scope.items.length >= 2) {
          const a = scope.items[0]!;
          const b = scope.items[1]!;
          setMixSelection(a.nodeId, "borrow", a.dirIdx);
          setMixSelection(b.nodeId, "keep", b.dirIdx);
          showToast(`已选中「借 ${a.label} 配色，留 ${b.label} 版式」，请在右侧混搭预览确认`);
        }
        return;
      case "directions.focusSecond":
        if (scope.kind === "directions" && scope.items.length >= 2) {
          const b = scope.items[1]!;
          selectDirectionTarget(b.nodeId, b.directionId, false);
        }
        return;
      case "layer.coral":
        if (scope.kind === "layer") {
          applyLayerCommand(
            scope.nodeId,
            scope.directionId,
            scope.layer,
            scope.fingerprint,
            "改成珊瑚红",
          );
        }
        return;
      case "layer.exit":
        if (scope.kind === "layer") {
          if (scope.directionId) {
            selectDirectionTarget(scope.nodeId, scope.directionId, false);
          } else {
            clearSubSelection();
          }
        }
        return;
    }
  };

  const showModeSelect =
    !costConfirm &&
    !ambiguousPrompt &&
    !isStaleLayer &&
    (scope.kind === "none" || scope.kind === "asset" || scope.kind === "generate");

  const showQuickChips =
    !costConfirm &&
    !ambiguousPrompt &&
    !isStaleLayer &&
    !phrase.trim() &&
    presentation.chips.length > 0 &&
    (scope.kind !== "none" || focused);

  const formBorderClass =
    costConfirm || ambiguousPrompt || isStaleLayer
      ? "border-[#8e70de]"
      : presentation.variant === "layer"
        ? "border-primary"
        : "border-line focus-within:border-accent-bright";

  return {
    choice, setChoice, phrase, setPhrase, focused,
    setFocused, costConfirm, setCostConfirm, ambiguousPrompt, setAmbiguousPrompt,
    inputRef, aiConfig, mode, running,
    selectNode, selectLayerTarget, clearCommandScope, applyLayerCommand, applyDirectionColorCommand, scope,
    presentation, isStaleLayer, taskLabels, predicted, clearSubmitted,
    handleSubmit, handleChipClick, showModeSelect, showQuickChips, formBorderClass,
    chatOpen, setChatOpen, chatMessages, clearChat,
    attachedImages, attachImageFiles, removeAttachedImage,
  };
}
