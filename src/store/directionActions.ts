import type { ActionContext, CanvasState } from "./canvasState.ts";
import { assetArtwork } from "@core/editInputs.ts";
import { branchVariants, directionLocks } from "@core/explorationSettings.ts";
import type { CanvasNode, CrossMixSlot } from "@core/types.ts";
import { buildMatrixFixedBase, inputConflict, collectUpstreamNodes, editPosition, focusNodePatch, freeSlot } from "./graphHelpers.ts";
import { captureDirection, planArtworkMix, sourceLabel as versionLabel } from "@core/directions.ts";
import { applyLockedPaletteToArtwork } from "@core/artworkQuality.ts";
import { recordVersion } from "@core/versions.ts";
import { extractColorsFromImage } from "@core/imageAnalyzer.ts";
import { trackEvent } from "@core/telemetry.ts";
import { compileMatrixCells, createDefaultMatrix } from "@core/variationMatrix.ts";

type Actions = Pick<CanvasState,
  | "inlineEditDirectionTitle"
  | "snapDirectionToLockedPalette"
  | "extractPaletteFromDirection"
  | "promoteDirectionToAsset"
  | "setMixSelection"
  | "clearCrossMix"
  | "composeCrossBranchMix"
  | "createEditCopy"
  | "adoptToEdit"
  | "createMatrixFromMix"
  | "adoptMatrixCellToEdit"
  | "branchDirection"
>;

// Keep the copy check on the independent draft, never in the reusable source descriptor.
function copyChecks(node: CanvasNode, slot: CrossMixSlot) {
  const source = node.directions?.find((d) => d.id === slot.directionId && (d.version ?? 1) === slot.version);
  const { title, sub, badge, cta } = slot.artwork;
  return {
    lockedFacts: { ...(source?.locks?.reviewFacts ?? source?.locks?.lockedFacts ?? { title, sub, badge, cta }) },
    lockedSnippets: [...(source?.locks?.lockedSnippets ?? [])],
  };
}

export function createDirectionActions(context: ActionContext): Actions {
  const {
    get, set, pushHistory, notify, cancel,
  } = context;
  return {
    inlineEditDirectionTitle: (genNodeId, dirIdx, nextTitle) => {
      const clean = nextTitle.trim();
      if (get().nodes.find((n) => n.id === genNodeId)?.status === "running") return;
      if (!clean) return;
      if (
        get().nodes.find((n) => n.id === genNodeId)?.directions?.[dirIdx]?.artwork.mode === "visual"
      )
        return;
      cancel(genNodeId);
      set((s) => ({
        ...pushHistory(),
        nodes: s.nodes.map((n) => {
          if (n.id !== genNodeId || !n.directions?.[dirIdx]) return n;
          const nextDirs = n.directions.map((d, idx) =>
            idx === dirIdx
              ? { ...d, version: (d.version ?? 1) + 1, artwork: { ...d.artwork, title: clean } }
              : d,
          );
          return recordVersion(n, { ...n, directions: nextDirs }, "修改标题");
        }),
      }));
      notify(`已就地微调方向标题为「${clean}」`);
    },
    snapDirectionToLockedPalette: (genNodeId, dirIdx) => {
      const { nodes, edges } = get();
      const gen = nodes.find((n) => n.id === genNodeId && n.kind === "generate");
      const dir = gen?.directions?.[dirIdx];
      if (!gen || !dir || gen.status === "running") return;
      const upstream = collectUpstreamNodes(nodes, edges, genNodeId);
      const pal = upstream.find((n) => n.kind === "palette");
      const lockColor = pal?.lockColor || dir.locks?.lockColor;
      const lockedColors = pal?.lockedColors?.length ? pal.lockedColors : dir.locks?.lockedColors;
      const paletteColors = pal?.colors?.length ? pal.colors : dir.artwork.colors;
      if (!lockColor && !lockedColors?.length) {
        notify("当前未设置锁定配色");
        return;
      }
      const fixedArtwork = applyLockedPaletteToArtwork(dir.artwork, {
        lockColor,
        lockedColors,
        paletteColors,
      });
      cancel(genNodeId);
      set((s) => ({
        ...pushHistory(),
        nodes: s.nodes.map((n) => {
          if (n.id !== genNodeId || !n.directions?.[dirIdx]) return n;
          const nextDirs = n.directions.map((d, idx) =>
            idx === dirIdx
              ? {
                  ...d,
                  version: (d.version ?? 1) + 1,
                  locks: {
                    ...d.locks,
                    ...(lockColor ? { lockColor } : {}),
                    ...(lockedColors?.length ? { lockedColors } : {}),
                  },
                  artwork: fixedArtwork,
                }
              : d,
          );
          return recordVersion(n, { ...n, directions: nextDirs }, "一键拉回锁定色");
        }),
      }));
      notify(`已将方向 ${dir.label} 一键拉回锁定色 ${lockColor || lockedColors?.[0] || ""}`);
    },
    extractPaletteFromDirection: (genNodeId, dirIdx) => {
      const { nodes } = get();
      const gen = nodes.find((n) => n.id === genNodeId && n.kind === "generate");
      const dir = gen?.directions?.[dirIdx];
      if (!gen || !dir) return;
      const colors = dir.artwork.colors?.length
        ? dir.artwork.colors
        : [dir.artwork.bg, dir.artwork.accent, dir.artwork.fg];
      const palId = Math.max(0, ...nodes.map((n) => n.id)) + 1;
      const targetX = gen.x + gen.width + 72;
      const targetY = freeSlot(nodes, targetX, gen.y + dirIdx * 48, 428);
      const palNode: CanvasNode = {
        id: palId,
        kind: "palette",
        x: targetX,
        y: targetY,
        width: 428,
        sourceRef: {
          nodeId: genNodeId, kind: "generate", directionId: dir.id,
          label: dir.label, version: dir.version ?? 1,
        },
        name: `${dir.label} · ${dir.concept}配色`,
        colors: [...colors],
        lockColor: dir.artwork.accent || colors[0] || "#6247EF",
        lockedColors: [],
      };
      set((s) => ({
        ...pushHistory(),
        nodes: [...s.nodes, palNode],
        ...focusNodePatch(s.lastAddedNode, palId),
      }));

      // For visual / AI-generated directions with an actual image, sample real OKLab colors
      // from the pixels instead of keeping placeholder neutral swatches.
      if (dir.artwork.image && typeof document !== "undefined") {
        const startProjectId = get().projectId;
        void extractColorsFromImage(dir.artwork.image, 5)
          .then((extracted) => {
            if (!extracted.colors.length || get().projectId !== startProjectId) return;
            set((s) => ({
              nodes: s.nodes.map((n) =>
                n.id === palId && n.kind === "palette"
                  ? {
                      ...n,
                      colors: extracted.colors,
                      lockColor: extracted.lockColor,
                    }
                  : n.id === genNodeId && n.kind === "generate" && n.directions?.[dirIdx]?.id === dir.id
                    ? {
                        ...n,
                        directions: n.directions.map((d, idx) =>
                          idx === dirIdx && d.id === dir.id
                            ? {
                                ...d,
                                artwork: {
                                  ...d.artwork,
                                  colors: extracted.colors,
                                  accent: extracted.lockColor,
                                },
                              }
                            : d,
                        ),
                      }
                    : n,
              ),
            }));
          })
          .catch(() => {
            // Keep fallback swatches if image sampling fails
          });
      }

      notify(`已提取方向 ${dir.label} 的配色为独立节点`);
    },

    promoteDirectionToAsset: (genNodeId, dirIdx) => {
      const { nodes } = get();
      const gen = nodes.find((n) => n.id === genNodeId);
      const dir = gen?.directions?.[dirIdx];
      if (!gen || !dir?.artwork.image) {
        notify("该方向暂无可作为下一轮参考的图像");
        return;
      }
      const newId = Math.max(0, ...nodes.map((n) => n.id)) + 1;
      const targetX = gen.x + gen.width + 72;
      const targetY = freeSlot(nodes, targetX, gen.y + dirIdx * 48, 260);
      const assetNode: CanvasNode = {
        id: newId,
        kind: "asset",
        x: targetX,
        y: targetY,
        width: 260,
        sourceRef: {
          nodeId: genNodeId, kind: "generate", directionId: dir.id,
          label: dir.label, version: dir.version ?? 1,
        },
        name: `${dir.label} · ${dir.concept}`,
        image: dir.artwork.image,
        role: "作为主图",
        dimensions: ["palette", "composition", "mood"],
        analyzedColors: dir.artwork.colors,
        analyzedSize: dir.artwork.nativeSize,
        analyzedRatio: dir.artwork.ratio,
        analyzedLock: dir.artwork.accent,
      };
      set((s) => ({
        ...pushHistory(),
        nodes: [...nodes, assetNode],
        ...focusNodePatch(s.lastAddedNode, newId),
      }));
      notify(`已将方向 ${dir.label} 转为新「参考」节点，可继续拖线进入下一轮迭代`);
    },
    setMixSelection: (id, kind, idx) => {
      const node = get().nodes.find((n) => n.id === id);
      const slot = node && captureDirection(node, idx);
      if (!slot) return;
      const key = kind === "borrow" ? "color" : "layout";
      set((s) => ({ crossMix: { ...s.crossMix, [key]: slot } }));
    },

    clearCrossMix: () => set({ crossMix: {} }),

    composeCrossBranchMix: () => {
      const { crossMix, nodes } = get();
      if (!crossMix.color || !crossMix.layout) {
        notify("请先分别勾选一个方向的「配色」和另一个方向的「版式」");
        return;
      }
      const colorNode = nodes.find((n) => n.id === crossMix.color!.nodeId);
      const layoutNode = nodes.find((n) => n.id === crossMix.layout!.nodeId);
      const { color, layout } = crossMix;
      if (!colorNode || !layoutNode) {
        set({ crossMix: {} });
        return notify("所选来源方向已不存在，请重新选择");
      }
      if (layout.artwork.isAiGeneratedImage || layout.artwork.nativeSize)
        return notify("整张位图无法单独替换配色，请改用可编辑版式");
      const { artwork: composed, blocked, note } = planArtworkMix(layout, color);
      if (blocked) return notify(blocked);

      const reason = "借 " + versionLabel(color) + " 配色 · 留 " + versionLabel(layout) + " 版式" +
        (note ? " · " + note : "");

      const newId = Math.max(0, ...nodes.map((n) => n.id)) + 1;
      const anchor = layoutNode.x >= colorNode.x ? layoutNode : colorNode;
      const editNode: CanvasNode = {
        id: newId,
        kind: "edit",
        ...editPosition(nodes, anchor, composed),
        status: "ready",
        reason,
        ...copyChecks(layoutNode, layout),
        origins: { color, layout },
        artwork: composed,
      };
      set((s) => ({
        ...pushHistory(),
        nodes: [...nodes, editNode],
        ...focusNodePatch(s.lastAddedNode, newId),
        crossMix: {},
      }));
      trackEvent("mix_start", { meta: { cloud: false, crossBranch: true } });
      trackEvent("mix_complete", { meta: { cloud: false, crossBranch: true } });
      notify(`已生成组合稿（${reason}）`);
    },
    createEditCopy: (sourceId) => {
      const { nodes, edges, selectedDirections, lastAddedNode } = get();
      const src = nodes.find((n) => n.id === sourceId);
      if (!src || src.disabled || src.stale || src.status === "running" || src.status === "error" ||
          (src.kind !== "generate" && src.kind !== "asset")) {
        notify("请先选择一张有效主图或最新的探索方向");
        return null;
      }
      const selected = selectedDirections.filter((d) => d.nodeId === sourceId);
      const index = src.directions?.length === 1 ? 0 : selected.length === 1
        ? src.directions?.findIndex((d) => d.id === selected[0]?.directionId) : undefined;
      const direction = index !== undefined ? src.directions?.[index] : undefined;
      const artwork = src.kind === "asset" ? assetArtwork(src) : direction?.artwork;
      if (!artwork || direction?.error) {
        notify(src.kind === "asset" ? "请先上传主图" : "请选中一个可用方向，再创建编辑副本");
        return null;
      }
      const id = Math.max(0, ...nodes.map((n) => n.id)) + 1;
      const slot = direction && index !== undefined ? captureDirection(src, index) : undefined;
      const copy: CanvasNode = {
        id, kind: "edit", ...editPosition(nodes, src, artwork), status: "ready",
        artwork: structuredClone(artwork), reason: "独立编辑副本",
        ...(slot && { origins: { layout: slot, color: slot }, ...copyChecks(src, slot) }),
      };
      set({ ...pushHistory(), nodes: [...nodes, copy], edges: [...edges, { from: sourceId, to: id }],
        selectedDirections: [], ...focusNodePatch(lastAddedNode, id) });
      notify("已创建独立编辑副本，原稿保持不变");
      return id;
    },

    adoptToEdit: (genNodeId, overrideIdx) => {
      const { nodes } = get();
      const gen = nodes.find((n) => n.id === genNodeId);
      if (!gen?.directions?.length) return notify("请先生成至少一个方向");

      if (overrideIdx === undefined && !get().crossMix.layout && !get().crossMix.color) {
        const selected = get().selectedDirections.filter((item) => item.nodeId === genNodeId);
        if (selected.length > 1) return notify("请选择一个方向编辑，或使用组合功能");
        if (selected.length === 1)
          overrideIdx = gen.directions.findIndex((dir) => dir.id === selected[0]?.directionId);
      }
      const picked = gen.directions[overrideIdx ?? 0];
      if (!picked) return notify("此方向已不存在，请重新选择");
      if (
        (overrideIdx !== undefined || gen.directions.length === 1) &&
        picked?.artwork.mode === "visual" &&
        picked.artwork.image
      )
        return get().openImageEdit(genNodeId, "", picked.id);
      const selection = get().crossMix;
      if (overrideIdx === undefined && (selection.color || selection.layout)) {
        if (!selection.color || !selection.layout) return notify("请选择配色和版式后再组合");
        return get().composeCrossBranchMix();
      }
      const color =
        captureDirection(gen, overrideIdx ?? gen.borrowIdx ?? 0) ?? captureDirection(gen, 0)!;
      const layout =
        captureDirection(gen, overrideIdx ?? gen.keepIdx ?? 0) ?? captureDirection(gen, 0)!;
      if (overrideIdx === undefined && gen.directions.length > 1) {
        set({ crossMix: { layout, color } });
        return;
      }
      const composed = planArtworkMix(layout, color).artwork;
      const reason =
        color.directionId === layout.directionId
          ? "采用 " + versionLabel(layout)
          : "借 " + versionLabel(color) + " 配色 · 留 " + versionLabel(layout) + " 版式";

      // Negative ID is private to the dialog. Allocate the real node only on save.
      const pendingEdit = {
        parentId: gen.id,
        ...copyChecks(gen, layout),
        origins: { color, layout },
        id: -1,
        kind: "edit" as const,
        ...editPosition(nodes, gen, composed),
        reason,
        artwork: composed,
        status: "ready" as const,
      };
      set({ pendingEdit, editingNodeId: -1, selectedIds: [gen.id] });
    },

    branchDirection: (nodeId, dirIdx, axis, position) => {
      const { nodes, edges } = get();
      const parent = nodes.find((n) => n.id === nodeId && n.kind === "generate");
      const dir = parent?.directions?.[dirIdx];
      if (!parent || !dir) return;
      if (dir.artwork.mode === "visual") {
        if (!dir.artwork.image) return notify("请先生成可继续探索的图片");
        const nextId = Math.max(0, ...nodes.map((n) => n.id)) + 1;
        const editId = nextId;
        const genId = nextId + 1;
        const editPos = editPosition(nodes, parent, dir.artwork);
        const editNode: CanvasNode = {
          id: editId,
          kind: "edit",
          ...editPos,
          status: "ready",
          reason: `跟随 ${dir.label}`,
          editLink: { sourceId: nodeId, label: dir.label, version: dir.version ?? 1 },
          artwork: structuredClone(dir.artwork),
        };
        const genX = position?.x ?? editNode.x + editNode.width + 72;
        const genY = freeSlot([...nodes, editNode], genX, position?.y ?? editNode.y, 472, 520);
        const childGen: CanvasNode = {
          id: genId,
          kind: "generate",
          x: genX,
          y: genY,
          width: 472,
          mode: "visual",
          ratio: dir.artwork.ratio,
          exploreDimension: axis ?? parent.exploreDimension ?? "smart",
          divergence: parent.divergence,
          directionCount: parent.directionCount ?? 3,
          source: "待探索",
          status: "idle",
          directions: [],
          borrowIdx: 0,
          keepIdx: 0,
        };
        set((s) => ({
          ...pushHistory(),
          nodes: [...nodes, editNode, childGen],
          edges: [...edges, { from: nodeId, to: editId }, { from: editId, to: genId }],
          ...focusNodePatch(s.lastAddedNode, genId),
          selectedDirections: [],
          selectedLayer: null,
        }));
        notify(`已基于方向 ${dir.label} 创建下一轮探索，可连入新参考图后开始探索`);
        return;
      }
      const inputs = collectUpstreamNodes(nodes, edges, nodeId);
      const base = structuredClone({ ...dir, locks: dir.locks ?? directionLocks(
        inputs.find((n) => n.kind === "brief"), inputs.find((n) => n.kind === "palette"),
      ) });
      const id = Math.max(0, ...nodes.map((n) => n.id)) + 1;
      const x = position?.x ?? parent.x + parent.width + 72;
      const child: CanvasNode = {
        id, kind: "generate", x, y: freeSlot(nodes, x, position?.y ?? parent.y, 472, 520), width: 472,
        mode: "poster", ratio: base.artwork.ratio, branchBase: base,
        exploreDimension: axis ?? parent.exploreDimension ?? "smart",
        divergence: parent.divergence, directionCount: 2,
        sourceRef: {
          nodeId, kind: "generate", directionId: dir.id, label: dir.label, version: dir.version ?? 1,
        },
        source: "分支自 " + dir.label + " · " + dir.concept,
        borrowIdx: 0, keepIdx: 1, status: "ready", lastRunMeta: { engine: "local" },
      };
      child.directions = branchVariants(child);
      set((s) => ({
        ...pushHistory(),
        nodes: [...nodes, child],
        ...focusNodePatch(s.lastAddedNode, id),
        selectedDirections: [],
        selectedLayer: null,
      }));
      notify("已基于 " + dir.label + " v" + (dir.version ?? 1) + " 创建本机分支");
    },
    createMatrixFromMix: (mixNodeId) => {
      const { nodes, edges } = get();
      const mix = nodes.find((n) => n.id === mixNodeId && n.kind === "mix");
      if (!mix || !mix.artwork) {
        notify("请先连入来源生成混搭预览，再创建变量矩阵");
        return null;
      }
      const nextId = Math.max(0, ...nodes.map((n) => n.id)) + 1;
      const editId = nextId;
      const genId = nextId + 1;
      const editX = mix.x + (mix.width || 360) + 64;
      const editY = freeSlot(nodes, editX, mix.y, 320, 420);
      const genX = editX + 360;
      const genY = freeSlot(nodes, genX, editY, 680, 560);
      const isVisual = (mix.artwork.mode ?? "visual") === "visual";

      const editNode: CanvasNode = {
        id: editId,
        kind: "edit",
        x: editX,
        y: editY,
        width: 320,
        name: "独立底稿 v1",
        artwork: structuredClone(mix.artwork),
        source: "来自混搭底稿 v1",
        status: "ready",
        sourceRef: {
          nodeId: mix.id,
          kind: "generate",
          label: "混搭底稿",
          version: 1,
        },
      };
      const matrixNode: CanvasNode = {
        id: genId,
        kind: "generate",
        x: genX,
        y: genY,
        width: 720,
        mode: isVisual ? "visual" : "poster",
        exploreView: "matrix",
        matrix: createDefaultMatrix(isVisual ? "product_scene" : "poster_layout"),
        ratio: mix.artwork.ratio || (isVisual ? "1:1" : "3:4"),
        source: "变量矩阵 · 零付费本机预览",
        status: "ready",
        directions: [],
        borrowIdx: 0,
        keepIdx: 0,
      };
      // Single atomic pushHistory so one Cmd+Z undoes both nodes and both edges (mix -> edit -> generate)
      set((s) => ({
        ...pushHistory(),
        nodes: [...nodes, editNode, matrixNode],
        edges: [...edges, { from: mix.id, to: editId }, { from: editId, to: genId }],
        ...focusNodePatch(s.lastAddedNode, genId),
      }));
      notify("已创建「独立底稿 v1 → 变量矩阵」（支持一次 ⌘Z 撤销）");
      return genId;
    },
    adoptMatrixCellToEdit: (genNodeId, cellId) => {
      const { nodes, edges } = get();
      const gen = nodes.find((n) => n.id === genNodeId && n.kind === "generate");
      if (!gen?.matrix) return null;
      const upstream = collectUpstreamNodes(nodes, edges, genNodeId);
      const conflict = inputConflict(upstream, gen.upstreamDirectionLabel);
      if (conflict) {
        notify(conflict);
        return null;
      }
      const { fixedBase } = buildMatrixFixedBase(gen, upstream);
      const brief = upstream.find((n) => n.kind === "brief");
      if (gen.matrix.template === "product_scene" && !fixedBase.baseImage) {
        notify("请先连接一张商品主图或有底图的画稿");
        return null;
      }
      const cell = compileMatrixCells(gen.matrix, fixedBase).find((c) => c.cellId === cellId);
      if (!cell) return null;
      if (gen.status === "running" || (cell.status !== "preview" && cell.status !== "done")) {
        notify("请先完成或更新此格，再采用结果");
        return null;
      }

      const editId = Math.max(0, ...nodes.map((n) => n.id)) + 1;
      const x = gen.x + (gen.width || 720) + 64;
      const y = freeSlot(nodes, x, gen.y, 340, 440);
      const editNode: CanvasNode = {
        id: editId,
        kind: "edit",
        x,
        y,
        width: 340,
        name: `矩阵采用 · ${cell.displayCode}`,
        artwork: structuredClone(cell.previewArtwork),
        ...(cell.previewArtwork.mode === "poster" && brief && {
          lockedFacts: { ...brief.lockedFacts },
          lockedSnippets: [...(brief.lockedSnippets ?? [])],
        }),
        source: `来自矩阵 ${cell.displayCode}（${cell.rowLabel} × ${cell.colLabel}）`,
        status: "ready",
        sourceRef: {
          nodeId: gen.id,
          kind: "generate",
          directionId: cell.cellId,
          label: cell.displayCode,
          version: cell.result?.version ?? 1,
        },
      };
      set((s) => ({
        ...pushHistory(),
        nodes: [
          ...nodes.map((n) =>
            n.id === genNodeId && n.matrix
              ? { ...n, matrix: { ...n.matrix, adoptedCellId: cell.cellId } }
              : n,
          ),
          editNode,
        ],
        edges: [...edges, { from: genNodeId, to: editId }],
        ...focusNodePatch(s.lastAddedNode, editId),
      }));
      notify(`已将矩阵格 ${cell.displayCode} 固化为独立编辑副本`);
      return editId;
    },
  };
}
