import type { ActionContext, CanvasState } from "./canvasState.ts";
import { LAYER_LABELS, type ArtworkSpec, type ExploreMode } from "@core/posterSvg.ts";
import {
  computeLayerFingerprint,
  extractFirstQuotedText,
  isLayerSelectionStale,
  layerShortLabel,
} from "@core/commandBar.ts";
import type { CanvasEdge, CanvasNode } from "@core/types.ts";
import { collectUpstreamNodes } from "./graphHelpers.ts";
import { type Snapshot } from "./initialGraph.ts";
import {
  editScope,
  editSource,
  explicitLayer,
  mainAsset,
  requestedColor,
  resolveTask,
} from "@core/imageTask.ts";
import { recordVersion } from "@core/versions.ts";
import { briefSummary, extractBriefFacts } from "@core/briefFacts.ts";

type Actions = Pick<CanvasState,
  | "selectNode"
  | "setSelectedIds"
  | "selectDirectionTarget"
  | "selectLayerTarget"
  | "clearSubSelection"
  | "clearCommandScope"
  | "applyLayerCommand"
  | "applyDirectionColorCommand"
  | "quickExploreFromPrompt"
>;

export function createCommandActions(context: ActionContext): Actions {
  const {
    get, set, pushHistory, notify, cancel,
  } = context;
  return {
    selectNode: (id, multi = false) =>
      set((s) => {
        if (id === null) return { selectedIds: [], selectedDirections: [], selectedLayer: null };
        if (!multi) return { selectedIds: [id], selectedDirections: [], selectedLayer: null };
        return {
          selectedIds: s.selectedIds.includes(id)
            ? s.selectedIds.filter((i) => i !== id)
            : [...s.selectedIds, id],
          selectedDirections: [],
          selectedLayer: null,
        };
      }),

    setSelectedIds: (ids) =>
      set((s) => {
        if (s.selectedIds.length === ids.length && s.selectedIds.every((id, i) => id === ids[i])) {
          return s;
        }
        return { selectedIds: ids, selectedDirections: [], selectedLayer: null };
      }),

    selectDirectionTarget: (nodeId, directionId, multi = false) =>
      set((s) => {
        const node = s.nodes.find((n) => n.id === nodeId && n.kind === "generate");
        const exists = node?.directions?.some((d) => d.id === directionId);
        if (!exists) return s;
        if (!multi) {
          return {
            selectedIds: [nodeId],
            selectedDirections: [{ nodeId, directionId }],
            selectedLayer: null,
          };
        }
        const sameNode = s.selectedDirections.filter((d) => d.nodeId === nodeId);
        const already = sameNode.some((d) => d.directionId === directionId);
        const nextDirs = already
          ? sameNode.filter((d) => d.directionId !== directionId)
          : [...sameNode, { nodeId, directionId }];
        return {
          selectedIds: [nodeId],
          selectedDirections: nextDirs,
          selectedLayer: null,
        };
      }),

    selectLayerTarget: (nodeId, directionId, layer) => {
      const nodes = get().nodes;
      const fp = computeLayerFingerprint(nodes, nodeId, directionId, layer);
      if (!fp) {
        notify("该图层当前不可选中");
        return;
      }
      set({
        selectedIds: [nodeId],
        selectedDirections: directionId ? [{ nodeId, directionId }] : [],
        selectedLayer: { nodeId, directionId, layer, fingerprint: fp },
      });
    },

    clearSubSelection: () => set({ selectedDirections: [], selectedLayer: null }),

    clearCommandScope: () =>
      set({ selectedIds: [], selectedDirections: [], selectedLayer: null }),

    applyLayerCommand: (nodeId, directionId, layer, expectedFingerprint, phrase) => {
      const clean = phrase.trim();
      if (!clean) return { ok: false };
      const { nodes } = get();
      if (
        isLayerSelectionStale(nodes, {
          nodeId,
          directionId,
          layer,
          fingerprint: expectedFingerprint,
        })
      ) {
        return { ok: false, stale: true };
      }

      const named = explicitLayer(clean);
      if (named && named !== layer) {
        notify(`当前已锁定「${LAYER_LABELS[layer]}」，如需修改「${LAYER_LABELS[named]}」请先退出选区`);
        return { ok: false };
      }

      const targetNode = nodes.find((n) => n.id === nodeId);
      if (!targetNode) return { ok: false, stale: true };

      const targetDir =
        targetNode.kind === "generate" && directionId
          ? targetNode.directions?.find((d) => d.id === directionId)
          : undefined;
      const currentArt = targetDir ? targetDir.artwork : targetNode.artwork;
      if (!currentArt) return { ok: false, stale: true };

      if (currentArt.mode === "visual" && currentArt.image && layer === "bg") {
        // Pixel / visual background edit routes to PrecisionEditor when no solid hex given
        const hexOnly = requestedColor(clean);
        if (!hexOnly) {
          get().openImageEdit(nodeId, clean, directionId, "background");
          return { ok: true };
        }
      }

      const hex = requestedColor(clean);
      const quoted = extractFirstQuotedText(clean);
      if (!hex && !quoted) {
        notify("请指定颜色（如「改成珊瑚红」）或用引号写出新文字（如「立即预约」）");
        return { ok: false };
      }

      const nextArt: ArtworkSpec = structuredClone(currentArt);
      if (hex) {
        nextArt.layerColors = { ...(nextArt.layerColors || {}), [layer]: hex };
      }
      if (quoted && layer !== "bg") {
        nextArt[layer] = quoted.slice(0, 32);
      }

      const shortName = layerShortLabel(layer, currentArt.cta);
      let nextNodes: CanvasNode[];
      if (targetNode.kind === "generate" && targetDir) {
        nextNodes = nodes.map((n) => {
          if (n.id !== nodeId || !n.directions) return n;
          const nextDirs = n.directions.map((d) =>
            d.id === directionId
              ? { ...d, version: (d.version ?? 1) + 1, artwork: nextArt }
              : d,
          );
          return recordVersion(n, { ...n, directions: nextDirs }, `仅改 · ${shortName}`);
        });
      } else {
        const nextVer = (targetNode.currentVersion ?? 0) + 1;
        nextNodes = nodes.map((n) =>
          n.id === nodeId
            ? recordVersion(
                n,
                {
                  ...n,
                  currentVersion: nextVer,
                  artwork: nextArt,
                  reason: `仅改「${shortName}」：${clean}`,
                },
                `仅改 · ${shortName}`,
              )
            : n,
        );
      }

      const nextFingerprint =
        computeLayerFingerprint(nextNodes, nodeId, directionId, layer) ?? expectedFingerprint;

      set({
        ...pushHistory(),
        nodes: nextNodes,
        selectedLayer: { nodeId, directionId, layer, fingerprint: nextFingerprint },
      });
      notify(`已仅修改「${shortName}」，其他图层保持不变`);
      return { ok: true };
    },

    applyDirectionColorCommand: (nodeId, directionId, phrase) => {
      const { nodes } = get();
      const targetNode = nodes.find((n) => n.id === nodeId);
      if (!targetNode) return false;
      const targetDir =
        targetNode.kind === "generate" && directionId
          ? targetNode.directions?.find((d) => d.id === directionId)
          : undefined;
      const currentArt = targetDir ? targetDir.artwork : targetNode.artwork;
      if (!currentArt) return false;

      const requested = requestedColor(phrase);
      const themes = [
        { bg: "#12183A", fg: "#F7F6FF", accent: "#C3B6FF" },
        { bg: "#211B19", fg: "#FFF3DE", accent: "#FF784E" },
        { bg: "#0E2420", fg: "#ECFDF5", accent: "#34D399" },
        { bg: "#1A1726", fg: "#F8F7FC", accent: "#FF6B5B" },
        { bg: "#FFF3DE", fg: "#1E1A18", accent: "#FF784E" },
      ];
      const nextTheme = requested
        ? {
            bg: currentArt.bg,
            fg: currentArt.fg,
            accent: requested,
          }
        : themes.find(
            (t) =>
              t.bg.toLowerCase() !== currentArt.bg.toLowerCase() ||
              t.accent.toLowerCase() !== currentArt.accent.toLowerCase(),
          ) ?? themes[0]!;

      const nextArt: ArtworkSpec = {
        ...structuredClone(currentArt),
        bg: nextTheme.bg,
        fg: nextTheme.fg,
        accent: nextTheme.accent,
        layerColors: undefined,
      };

      let nextNodes: CanvasNode[];
      if (targetNode.kind === "generate" && targetDir) {
        nextNodes = nodes.map((n) => {
          if (n.id !== nodeId || !n.directions) return n;
          const nextDirs = n.directions.map((d) =>
            d.id === directionId
              ? { ...d, version: (d.version ?? 1) + 1, artwork: nextArt }
              : d,
          );
          return recordVersion(n, { ...n, directions: nextDirs }, "整张稿换配色");
        });
      } else {
        const nextVer = (targetNode.currentVersion ?? 0) + 1;
        nextNodes = nodes.map((n) =>
          n.id === nodeId
            ? recordVersion(
                n,
                {
                  ...n,
                  currentVersion: nextVer,
                  artwork: nextArt,
                  reason: `整张稿尝试新配色：${phrase.trim() || "新配色"}`,
                },
                "整张稿换配色",
              )
            : n,
        );
      }

      set({
        ...pushHistory(),
        nodes: nextNodes,
      });
      notify("已为整张稿切换新配色（保留文字与版式）");
      return true;
    },
    quickExploreFromPrompt: (phrase, choice = "auto", onAccepted, onRejected) => {
      const clean = phrase.trim();
      if (!clean) return;
      const failPrompt = (reason: string) => {
        onRejected?.(reason);
        return notify(reason);
      };
      const { nodes, edges, selectedIds } = get();
      const activeNode =
        selectedIds.length === 1 ? nodes.find((n) => n.id === selectedIds[0]) : undefined;

      const previewFirst = get().aiConfig.enabled && typeof document !== "undefined";
      const submit = (id: number, proposed: Snapshot & { selectedIds: number[] }) => {
        if (previewFirst) {
          void get().runExplore(id, false, { ...proposed, onAccepted, onRejected });
          return;
        }
        set({ ...pushHistory(), ...proposed });
        onAccepted?.();
        void get().runExplore(id);
      };
      const layer = explicitLayer(clean);
      const hasImage = Boolean(activeNode && editSource(activeNode));
      const task = resolveTask(clean, choice, hasImage);
      if (
        choice === "auto" &&
        activeNode?.artwork?.mode !== "visual" &&
        activeNode?.artwork &&
        layer &&
        task === "poster"
      ) {
        const quoted = clean.match(/[「“"【](.+?)[」”"】]/)?.[1];
        const hex = requestedColor(clean);
        if (!hex && !quoted) return failPrompt("请明确输入颜色或用引号标记新文字");
        const nextArt = structuredClone(activeNode.artwork);
        if (hex) nextArt.layerColors = { ...nextArt.layerColors, [layer]: hex };
        if (quoted && layer !== "bg") nextArt[layer] = quoted;
        onAccepted?.();
        return get().updateNode(activeNode.id, { artwork: nextArt }, "已更新指定海报图层");
      }
      if (task === "edit") {
        if (activeNode?.kind === "generate") {
          const upstream = collectUpstreamNodes(nodes, edges, activeNode.id);
          const main = mainAsset(upstream);
          const scope = editScope(clean, activeNode.visualTarget);
          if (activeNode.directions?.some((d) => d.artwork.isAiGeneratedImage)) {
            if (activeNode.directions.length === 1)
              return get().openImageEdit(activeNode.id, clean, activeNode.directions[0]!.id, scope);
            return failPrompt("请在具体方向上点「精准修图」，选择要修改的版本");
          }
          if (main) return get().openImageEdit(main.id, clean, undefined, scope);
        }
        if (activeNode && hasImage) return get().openImageEdit(activeNode.id, clean);
        return failPrompt("精准修图需要一张原图，请先选中要修改的图片");
      }
      const detectedMode: ExploreMode = task === "poster" ? "poster" : "visual";
      if (
        task === "style" &&
        activeNode?.kind !== "generate" &&
        !mainAsset(nodes.filter((n) => selectedIds.includes(n.id))) &&
        !(activeNode?.kind === "asset" && activeNode.image)
      )
        return failPrompt("风格探索需要一张主图，请先选中一张图片或上传参考图");
      if (choice === "auto" && activeNode?.kind === "edit" && task === "poster")
        return failPrompt("当前选中的是纯图编辑节点，如需改图请直接描述视觉修改，或取消选中后新建海报");
      if (activeNode?.branchBase) return failPrompt("该分支仅按快照调整，请使用「调整探索」或新建探索");
      if (activeNode?.kind === "generate") {
        if (previewFirst && activeNode.status === "running")
          return failPrompt("当前方向正在生成，请完成或停止后再试");
        cancel(activeNode.id);
        submit(activeNode.id, {
          selectedIds,
          edges,
          nodes: nodes.map((n) =>
            n.id === activeNode.id
              ? {
                  ...n,
                  note: clean,
                  ...(choice !== "auto" ? { visualTarget: "auto" as const } : {}),
                  imageTask: choice !== "auto" || task === "style" ? task : undefined,
                  mode:
                    choice === "auto" && task === "poster" && !/海报|排版|活动卡/.test(clean)
                      ? n.mode
                      : detectedMode,
                  status: "stale",
                  stale: true,
                }
              : n,
          ),
        });
        return;
      }

      const maxRight = Math.max(0, ...nodes.map((n) => n.x + n.width));
      const briefId = Math.max(0, ...nodes.map((n) => n.id)) + 1;
      const genId = briefId + 1;
      const facts = detectedMode === "poster" ? extractBriefFacts(clean) : {};
      const briefNode: CanvasNode = {
        id: briefId,
        kind: "brief",
        x: maxRight + 80,
        y: 60,
        width: 380,
        title: facts.title || briefSummary(clean),
        text: clean,
        lockedCount: 0,
        idea: detectedMode === "visual" ? "忠实精炼" : "沉浸氛围",
        ideas:
          detectedMode === "visual"
            ? ["忠实精炼", "光影跃迁", "材质重塑", "氛围实验"]
            : ["沉浸氛围", "秩序排版", "复古拼贴", "极简留白"],
      };
      const genNode: CanvasNode = {
        id: genId,
        kind: "generate",
        x: briefNode.x + briefNode.width + 80,
        y: 60,
        width: 668,
        mode: detectedMode,
        imageTask: choice !== "auto" || task === "style" || detectedMode === "poster" ? task : undefined,
        ratio: detectedMode === "visual" ? "1:1" : "3:4",
        frameMode: hasImage && detectedMode === "visual" ? "original" : "crop",
        layouts: ["大图沉浸", "票面分区", "杂志分栏"],
        status: "idle",
        source: "准备生成…",
        borrowIdx: 0,
        keepIdx: 1,
        directions: [],
      };
      const newEdges: CanvasEdge[] = [...edges, { from: briefId, to: genId }];
      const sources = nodes.filter(
        (n) =>
          selectedIds.includes(n.id) && !n.disabled && (n.kind === "asset" || n.kind === "style"),
      );
      if (sources.filter((n) => n.kind === "style").length > 1)
        return failPrompt("每次探索只连接一张情绪板，请重新选择");
      for (const source of sources) newEdges.push({ from: source.id, to: genId });
      if (sources.length && detectedMode === "poster") {
        delete genNode.layouts;
        delete genNode.ratio;
      }
      submit(genId, {
        nodes: [...nodes, briefNode, genNode],
        edges: newEdges,
        selectedIds: [genId],
      });
    },
  };
}
