import { computeAssetCardWidth } from "@core/assetTransforms.ts";
import { collectAsset, createLocalAssetRepository } from "@core/assetRepository.ts";
import { rasterizeArtworkToDataUrl } from "@core/exportImage.ts";
import { fetchExternalWebAsset } from "@core/webAssetImport.ts";
import type { ActionContext, CanvasState } from "./canvasState.ts";
import { quote } from "@core/platform.ts";
import type { AiConfig } from "@core/aiConfig.ts";
import { loadedModelClient, loadModelClient } from "./loadModelClient.ts";
import { connection, NODE_META } from "@core/graph.ts";
import { analyzeImageSource } from "@core/imageAnalyzer.ts";
import type { CanvasNode, Kind } from "@core/types.ts";
import { collectUpstreamNodes, freeSlot } from "./graphHelpers.ts";
import { asReference, boardPatch, appendToBoard, defaultDimensions, readImages } from "@core/references.ts";
import { generatePaletteBranches, shufflePalettePreservingLocks } from "@core/paletteTools.ts";
import {
  COLLAPSED_BOARD_HEIGHT,
  COLLAPSED_BOARD_WIDTH,
  computeGroupBounds,
  getGroupMembers,
} from "@core/moodboard.ts";

type Actions = Pick<CanvasState,
  | "assets"
  | "saveCollection"
  | "saveDirectionToLibrary"
  | "saveEditToLibrary"
  | "importAssetFromUrl"
  | "importFilesToLibrary"
  | "removeCollection"
  | "restoreCollection"
  | "createMoodboardFromAssets"
  | "toggleMoodboardCollapse"
  | "ungroupMoodboard"
  | "connectMoodboardToExplore"
  | "toggleAssetDimension"
  | "updateAssetPalette"
  | "extractPaletteFromAsset"
  | "applyAssetImageTransform"
  | "startExploreFromAsset"
  | "updatePaletteColors"
  | "shufflePaletteNode"
  | "branchPaletteDirections"
  | "applyPaletteToExplore"
  | "importImages"
  | "insertImages"
  | "uploadAssetImage"
  | "toggleGene"
  | "decomposeAsset"
>;

export function createReferenceActions(context: ActionContext): Actions {
  const {
    get, set, pushHistory, notify, begin, cancel,
    jobs, getRevision, approve, exploreTarget, afterQuickConnect, scheduleDownstreamExplore,
  } = context;
  const assets = createLocalAssetRepository(
    () => get().collections,
    (collections) => set({ collections }),
  );
  return {
    assets,
    saveCollection: (id) => {
      const { nodes } = get();
      const n = nodes.find((node) => node.id === id);
      if (!n || !(n.kind === "style" || n.kind === "asset")) return;
      const input = collectAsset(n, nodes);
      if (!input.items.length) return notify("请先添加图片");
      assets.saveAsset(input);
      set({ drawerOpen: true, drawerTab: "assets" });
      notify("已存入资产库，原图不随配方导出");
    },
    saveDirectionToLibrary: async (genNodeId, dirIdx) => {
      const gen = get().nodes.find((n) => n.id === genNodeId && n.kind === "generate");
      const dir = gen?.directions?.[dirIdx];
      if (!gen || !dir) return notify("未找到可保存的生成方向");
      try {
        const { dataUrl, size } = await rasterizeArtworkToDataUrl(dir.artwork);
        const existing = get().collections.find((c) => !c.board && c.items[0]?.image === dataUrl);
        if (existing) {
          notify(`「${existing.name}」已在资产库中`, {
            label: "查看资产库",
            onClick: () => set({ drawerOpen: true, drawerTab: "assets" }),
          });
          return;
        }
        const name = `${dir.label} · ${dir.concept || "AI 生成方向"}`.slice(0, 80);
        assets.saveAsset({
          name,
          board: false,
          sourceType: "generated",
          createdAt: Date.now(),
          tags: ["AI生成", dir.artwork.mode === "visual" ? "纯视觉" : "版式海报"],
          items: [
            {
              image: dataUrl,
              name,
              dimensions: [...defaultDimensions],
              analyzedColors: dir.artwork.colors,
              analyzedLock: dir.artwork.accent,
              analyzedRatio: dir.artwork.ratio,
              analyzedSize: size ?? dir.artwork.nativeSize,
            },
          ],
        });
        notify(`已一键存入资产库「${name}」`, {
          label: "查看资产库",
          onClick: () => set({ drawerOpen: true, drawerTab: "assets" }),
        });
      } catch (err) {
        notify(err instanceof Error ? err.message : "保存生成图片失败");
      }
    },
    saveEditToLibrary: async (editNodeId) => {
      const node = get().nodes.find((n) => n.id === editNodeId && n.kind === "edit");
      if (!node?.artwork) return notify("该编辑节点暂无可保存的画面");
      try {
        const { dataUrl, size } = await rasterizeArtworkToDataUrl(node.artwork);
        const existing = get().collections.find((c) => !c.board && c.items[0]?.image === dataUrl);
        if (existing) {
          notify(`「${existing.name}」已在资产库中`, {
            label: "查看资产库",
            onClick: () => set({ drawerOpen: true, drawerTab: "assets" }),
          });
          return;
        }
        const name = (node.artwork.title || node.reason || `精修稿 #${node.id}`).slice(0, 80);
        assets.saveAsset({
          name,
          board: false,
          sourceType: "generated",
          createdAt: Date.now(),
          tags: ["精修稿", node.artwork.mode === "visual" ? "纯视觉" : "版式海报"],
          items: [
            {
              image: dataUrl,
              name,
              dimensions: [...defaultDimensions],
              analyzedColors: node.artwork.colors,
              analyzedLock: node.artwork.accent,
              analyzedRatio: node.artwork.ratio,
              analyzedSize: size ?? node.artwork.nativeSize,
            },
          ],
        });
        notify(`已一键存入资产库「${name}」`, {
          label: "查看资产库",
          onClick: () => set({ drawerOpen: true, drawerTab: "assets" }),
        });
      } catch (err) {
        notify(err instanceof Error ? err.message : "保存精修稿失败");
      }
    },
    importAssetFromUrl: async (rawUrl, options) => {
      try {
        notify("正在从外部网站采集图片…");
        const fetched = await fetchExternalWebAsset(rawUrl);
        let item;
        try {
          item = asReference(await analyzeImageSource(fetched.dataUrl, fetched.title));
        } catch {
          item = {
            image: fetched.dataUrl,
            name: fetched.title,
            dimensions: [...defaultDimensions],
          };
        }
        assets.saveAsset({
          name: fetched.title,
          board: false,
          sourceType: "web",
          sourceUrl: fetched.sourceUrl || undefined,
          createdAt: Date.now(),
          tags: [fetched.hostname, "网页采集"],
          items: [item],
        });
        if (options?.insertToCanvas) {
          get().insertImages([item], options.insertToCanvas);
        }
        notify(`已从 ${fetched.hostname} 存入资产库「${fetched.title}」`);
        return true;
      } catch (err) {
        notify(err instanceof Error ? err.message : "外部链接采集失败");
        return false;
      }
    },
    importFilesToLibrary: async (files) => {
      if (!files.length) return;
      notify("正在解析并存入资产库…");
      const { images, failed } = await readImages(files);
      for (const img of images) {
        assets.saveAsset({
          name: img.name || "本地素材",
          board: false,
          sourceType: "upload",
          createdAt: Date.now(),
          tags: img.analyzedMoodTags?.slice(0, 3) ?? ["本地上传"],
          items: [img],
        });
      }
      const msg = [
        images.length ? `已存入 ${images.length} 张素材到资产库` : "",
        failed.length ? `读取失败：${failed.join("、")}` : "",
      ]
        .filter(Boolean)
        .join(" · ");
      notify(msg || "请选择图片文件");
    },
    removeCollection: (id) => assets.deleteAsset(id),
    restoreCollection: (id, x, y) => {
      const { nodes } = get();
      const entry = assets.getAsset(id);
      if (!entry) return;
      if (!entry.board) return get().insertImages(entry.items, { x, y });
      const newId = Math.max(0, ...nodes.map((n) => n.id)) + 1;
      const board: CanvasNode = {
        id: newId,
        x,
        y,
        width: 260,
        kind: "style",
        name: entry.name,
        ...boardPatch(entry.items),
        tags: entry.tags,
        strength: entry.strength,
      };
      set({ ...pushHistory(), nodes: [...nodes, board], selectedIds: [newId], drawerOpen: false });
    },
    createMoodboardFromAssets: (assetIds, defaultName) => {
      const { nodes } = get();
      const idSet = new Set(assetIds);
      const members = nodes.filter((n) => n.kind === "asset" && idSet.has(n.id));
      if (!members.length) {
        notify("请先选中至少 1 张参考图");
        return null;
      }
      const newId = Math.max(0, ...nodes.map((n) => n.id)) + 1;
      const bounds = computeGroupBounds(members);
      const existingStyleCount = nodes.filter((n) => n.kind === "style").length;
      const name = defaultName?.trim() || `情绪板 ${existingStyleCount + 1}`;
      const styleNode: CanvasNode = {
        id: newId,
        kind: "style",
        x: bounds.x,
        y: bounds.y,
        width: bounds.width,
        height: bounds.height,
        name,
        collapsed: false,
        tags: [...new Set(members.flatMap((m) => m.analyzedMoodTags || []))].slice(0, 6),
        strength: "中等参考",
      };
      set({
        ...pushHistory(),
        nodes: [
          ...nodes.map((n) => (idSet.has(n.id) && n.kind === "asset" ? { ...n, groupId: newId } : n)),
          styleNode,
        ],
        selectedIds: [newId],
        renamingNodeId: newId,
      });
      notify(`已归组 ${members.length} 张参考图，原位置不变`);
      return newId;
    },

    toggleMoodboardCollapse: (boardId) => {
      const { nodes } = get();
      const board = nodes.find((n) => n.id === boardId && n.kind === "style");
      if (!board) return;
      const members = getGroupMembers(nodes, boardId);
      if (!members.length) return;
      const nextCollapsed = !board.collapsed;

      if (nextCollapsed) {
        // Center the compact summary card on the expanded group's visual center
        const expanded = computeGroupBounds(members);
        const cx = expanded.x + expanded.width / 2;
        const cy = expanded.y + expanded.height / 2;
        const nextX = Math.round(cx - COLLAPSED_BOARD_WIDTH / 2);
        const nextY = Math.round(cy - COLLAPSED_BOARD_HEIGHT / 2);
        set({
          ...pushHistory(),
          nodes: nodes.map((n) =>
            n.id === boardId
              ? {
                  ...n,
                  collapsed: true,
                  x: nextX,
                  y: nextY,
                  width: COLLAPSED_BOARD_WIDTH,
                  height: COLLAPSED_BOARD_HEIGHT,
                }
              : n,
          ),
          selectedIds: [boardId],
        });
      } else {
        // Restore expanded frame around members (which already shifted if board was dragged while collapsed)
        const expanded = computeGroupBounds(members);
        set({
          ...pushHistory(),
          nodes: nodes.map((n) =>
            n.id === boardId
              ? {
                  ...n,
                  collapsed: false,
                  x: expanded.x,
                  y: expanded.y,
                  width: expanded.width,
                  height: expanded.height,
                }
              : n,
          ),
          selectedIds: [boardId],
        });
      }
    },

    ungroupMoodboard: (boardId) => {
      const { nodes, edges } = get();
      const board = nodes.find((n) => n.id === boardId && n.kind === "style");
      if (!board) return;
      const members = getGroupMembers(nodes, boardId);
      const affected = new Set(edges.filter((e) => e.from === boardId).map((e) => e.to));
      cancel(boardId);
      set({
        ...pushHistory(),
        nodes: nodes
          .filter((n) => n.id !== boardId)
          .map((n) => (n.groupId === boardId ? { ...n, groupId: undefined } : n)),
        edges: edges.filter((e) => e.from !== boardId && e.to !== boardId),
        selectedIds: [],
        renamingNodeId: null,
      });
      scheduleDownstreamExplore([...affected]);
      notify(`已解散情绪板，${members.length} 张参考图已保留`, {
        label: "撤销解散",
        onClick: () => {
          get().undo();
          set({ toast: null, toastAction: null });
        },
      });
    },

    connectMoodboardToExplore: (boardId) => {
      const { nodes, edges } = get();
      const board = nodes.find((n) => n.id === boardId && n.kind === "style");
      if (!board) return;
      const existingEdge = exploreTarget(boardId);
      if (existingEdge === null) return;
      if (existingEdge) {
        set({ selectedIds: [existingEdge.to] });
        afterQuickConnect(existingEdge.to);
        return;
      }
      const genId = Math.max(0, ...nodes.map((n) => n.id)) + 1;
      const targetX = Math.round(board.x + board.width + 110);
      const targetY = freeSlot(nodes, targetX, Math.max(36, Math.round(board.y)), 668, 440);
      const directBrief = collectUpstreamNodes(nodes, edges, boardId).find((n) => n.kind === "brief");
      const genNode: CanvasNode = {
        id: genId,
        kind: "generate",
        x: targetX,
        y: targetY,
        width: 668,
        mode: "poster",
        source: "待探索",
        status: "idle",
        directions: [],
        borrowIdx: 0,
        keepIdx: 0,
      };
      set((s) => ({
        ...pushHistory(),
        nodes: [...s.nodes, genNode],
        edges: [...s.edges, { from: boardId, to: genId }, ...(directBrief ? [{ from: directBrief.id, to: genId }] : [])],
        selectedIds: [genId],
      }));
      if (directBrief) {
        notify(`已将「${board.name || "情绪板"}」整组连接到创意探索`);
        afterQuickConnect(genId);
      } else {
        notify(`已将「${board.name || "情绪板"}」整组连接到创意探索，点击「开始探索」即可生成`);
      }
    },
    toggleAssetDimension: (nodeId, dim) => {
      set((s) => {
        return {
          ...pushHistory(),
          nodes: s.nodes.map((n) => {
            if (n.id === nodeId) {
              const cur = n.dimensions ?? ["palette", "composition", "mood"];
              const next = cur.includes(dim) ? cur.filter((d) => d !== dim) : [...cur, dim];
              return { ...n, dimensions: next };
            }
            return n;
          }),
        };
      });
      scheduleDownstreamExplore([nodeId]);
    },

    updateAssetPalette: (assetId, colors, lockColor) => {
      const target = get().nodes.find((n) => n.id === assetId && n.kind === "asset");
      if (!target) return;
      set((s) => ({
        ...pushHistory(),
        nodes: s.nodes.map((n) =>
          n.id === assetId
            ? {
                ...n,
                analyzedColors: colors,
                analyzedLock: lockColor !== undefined ? lockColor : n.analyzedLock,
              }
            : n,
        ),
      }));
      scheduleDownstreamExplore([assetId]);
    },

    extractPaletteFromAsset: (assetId, overrideColors, overrideLock) => {
      const { nodes } = get();
      const target = nodes.find((n) => n.id === assetId && n.kind === "asset");
      if (!target) return;
      const colors =
        overrideColors && overrideColors.length > 0
          ? overrideColors
          : target.analyzedColors?.length
            ? target.analyzedColors
            : ["#101633", "#243272", "#5C65BB", "#A49AE8", "#E5DEFF"];
      const lockColor =
        overrideLock ?? target.analyzedLock ?? colors[Math.min(2, colors.length - 1)] ?? colors[0];
      const palId = Math.max(0, ...nodes.map((n) => n.id)) + 1;
      const parentGroup = target.groupId
        ? nodes.find((n) => n.id === target.groupId && n.kind === "style")
        : undefined;
      const rawX = parentGroup ? Math.round(target.x + 24) : target.x + Math.max(target.width, 320) + 72;
      const rawY = parentGroup
        ? Math.round(parentGroup.y + (parentGroup.height ?? 320) + 48)
        : target.y + 44;
      const palY = freeSlot(nodes, rawX, rawY, 428, 220);
      const paletteNode: CanvasNode = {
        id: palId,
        kind: "palette",
        x: rawX,
        y: palY,
        width: 428,
        name:
          target.analyzedPaletteName || `${(target.name || "参考图").replace(/\.[^.]+$/, "")}色板`,
        colors: [...colors],
        lockColor,
      };
      set((s) => ({
        ...pushHistory(),
        nodes: [...s.nodes, paletteNode],
        edges: [...s.edges, { from: assetId, to: palId }],
        selectedIds: [palId],
      }));
      notify("已提取独立配色节点，可继续连接到探索");
    },

    applyAssetImageTransform: async (assetId, nextDataUrl, label, ratioLabel) => {
      const target = get().nodes.find((n) => n.id === assetId && n.kind === "asset");
      if (!target) return;
      let analyzedColors = target.analyzedColors;
      let analyzedLock = target.analyzedLock;
      let analyzedPaletteName = target.analyzedPaletteName;
      let analyzedRatio = ratioLabel || target.analyzedRatio;
      let analyzedSize = target.analyzedSize;
      try {
        const res = await analyzeImageSource(nextDataUrl);
        if (res.colors?.length) {
          analyzedColors = res.colors;
          analyzedLock = res.lockColor || res.colors[2] || res.colors[0];
          analyzedPaletteName = res.paletteName || analyzedPaletteName;
        }
        if (!ratioLabel && res.ratio) analyzedRatio = res.ratio;
        if (res.width > 0 && res.height > 0) analyzedSize = [res.width, res.height];
      } catch {
        // Keep existing colors if re-analysis fails
      }
      const nextWidth = computeAssetCardWidth(analyzedSize, target.width);
      set((s) => ({
        ...pushHistory(),
        nodes: s.nodes.map((n) =>
          n.id === assetId
            ? {
                ...n,
                width: nextWidth,
                image: nextDataUrl,
                analyzedColors,
                analyzedLock,
                analyzedPaletteName,
                analyzedRatio,
                analyzedSize,
              }
            : n,
        ),
      }));
      scheduleDownstreamExplore([assetId]);
      notify(`已完成${label}，已同步更新参考色板`);
    },

    startExploreFromAsset: (assetId) => {
      const { nodes } = get();
      const target = nodes.find((n) => n.id === assetId && n.kind === "asset");
      if (!target?.image) {
        notify("请先上传参考图片");
        return;
      }
      const existingEdge = exploreTarget(assetId);
      if (existingEdge === null) return;
      if (existingEdge) {
        set({ selectedIds: [existingEdge.to] });
        afterQuickConnect(existingEdge.to);
        return;
      }
      const genId = Math.max(0, ...nodes.map((n) => n.id)) + 1;
      const genNode: CanvasNode = {
        id: genId,
        kind: "generate",
        x: target.x + Math.max(target.width, 320) + 90,
        y: Math.max(36, target.y - 40),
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
        edges: [...s.edges, { from: assetId, to: genId }],
        selectedIds: [genId],
      }));
      afterQuickConnect(genId);
    },

    updatePaletteColors: (id, patch, toastMsg) => {
      const target = get().nodes.find((n) => n.id === id && n.kind === "palette");
      if (!target) return;
      set((s) => {
        const mixIds = new Set(
          s.edges
            .filter((e) => e.from === id && s.nodes.some((n) => n.id === e.to && n.kind === "mix"))
            .map((e) => e.to),
        );
        return {
          ...pushHistory(),
          nodes: s.nodes.map((n) =>
            n.id === id
              ? { ...n, ...patch }
              : mixIds.has(n.id)
                ? { ...n, mixPicks: { ...n.mixPicks, palette: `pal:${id}` } }
                : n,
          ),
        };
      });
      if (toastMsg) notify(toastMsg);
      scheduleDownstreamExplore([id]);
    },

    shufflePaletteNode: (id) => {
      const target = get().nodes.find((n) => n.id === id && n.kind === "palette");
      if (!target) return;
      const locked = target.lockedColors || [];
      const cur = target.colors || [];
      const seed = 37 + ((Date.now() % 7) * 29);
      const nextColors = shufflePalettePreservingLocks(cur, locked, seed);
      const nextPrimary =
        target.lockColor && nextColors.includes(target.lockColor.toUpperCase())
          ? target.lockColor.toUpperCase()
          : nextColors[Math.min(2, nextColors.length - 1)] || nextColors[0] || "";
      set((s) => {
        const mixIds = new Set(
          s.edges
            .filter((e) => e.from === id && s.nodes.some((n) => n.id === e.to && n.kind === "mix"))
            .map((e) => e.to),
        );
        return {
          ...pushHistory(),
          nodes: s.nodes.map((n) =>
            n.id === id
              ? { ...n, colors: nextColors, lockColor: nextPrimary }
              : mixIds.has(n.id)
                ? { ...n, mixPicks: { ...n.mixPicks, palette: `pal:${id}` } }
                : n,
          ),
        };
      });
      notify(locked.length ? `已换一组配色（已保留 ${locked.length} 个锁定色）` : "已换一组配色");
      scheduleDownstreamExplore([id]);
    },

    branchPaletteDirections: (id, instruction, count) => {
      const { nodes } = get();
      const target = nodes.find((n) => n.id === id && n.kind === "palette");
      if (!target) return;
      const locked = target.lockedColors?.length
        ? target.lockedColors
        : target.lockColor
          ? [target.lockColor]
          : [];
      const branches = generatePaletteBranches(
        target.colors || [],
        locked,
        target.lockColor,
        instruction,
        count,
      );
      let nextId = Math.max(0, ...nodes.map((n) => n.id)) + 1;
      const newNodes: CanvasNode[] = [];
      const baseX = target.x + Math.max(target.width, 396) + 84;
      const startY = target.y - ((branches.length - 1) * 185) / 2;

      branches.forEach((b, idx) => {
        const bid = nextId++;
        newNodes.push({
          id: bid,
          kind: "palette",
          x: baseX,
          y: Math.max(36, Math.round(startY + idx * 210)),
          width: 396,
          sourceRef: { nodeId: id, kind: "palette", colors: target.colors?.slice() },
          name: b.name,
          colors: b.colors,
          lockColor: b.lockColor,
          lockedColors: b.lockedColors,
        });
      });

      set((s) => ({
        ...pushHistory(),
        nodes: [...s.nodes, ...newNodes],
        selectedIds: newNodes.length ? [newNodes[0]!.id] : s.selectedIds,
      }));
      notify(`已生成 ${branches.length} 个配色分支`);
    },

    applyPaletteToExplore: (id) => {
      const { nodes, edges } = get();
      const target = nodes.find((n) => n.id === id && n.kind === "palette");
      if (!target?.colors?.length) {
        notify("请先添加至少一个颜色");
        return;
      }
      const existingEdge = exploreTarget(id);
      if (existingEdge === null) return;
      if (existingEdge) {
        set({ selectedIds: [existingEdge.to] });
        afterQuickConnect(existingEdge.to);
        return;
      }
      const connectedMixIds = edges
        .filter((e) => e.from === id && nodes.some((n) => n.id === e.to && n.kind === "mix"))
        .map((e) => e.to);
      if (connectedMixIds.length > 0) {
        const mixSet = new Set(connectedMixIds);
        set((s) => ({
          ...pushHistory(),
          nodes: s.nodes.map((n) =>
            mixSet.has(n.id) ? { ...n, mixPicks: { ...n.mixPicks, palette: `pal:${id}` } } : n,
          ),
          selectedIds: [connectedMixIds[0]!],
        }));
        notify("已将此色板设为混搭节点的配色来源，请点击「重新融合生成新图」");
        return;
      }
      const genId = Math.max(0, ...nodes.map((n) => n.id)) + 1;
      const genNode: CanvasNode = {
        id: genId,
        kind: "generate",
        x: target.x + Math.max(target.width, 396) + 90,
        y: Math.max(36, target.y - 40),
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
      }));
      afterQuickConnect(genId);
    },

    importImages: async (files, target) => {
      if (!files.length) return;
      const start = getRevision();
      notify("正在本机提取参考图色板…");
      const { images, failed } = await readImages(files);
      if (start !== getRevision()) return notify("画布已切换，已取消导入");
      get().insertImages(images, target, failed);
    },
    insertImages: (images, target, failed = []) => {
      const { nodes } = get();
      const board =
        "boardId" in target
          ? nodes.find((n) => n.id === target.boardId && n.kind === "style")
          : undefined;
      if ("boardId" in target && !board) return notify("目标情绪板已删除，请重新选择");
      const result = board ? appendToBoard(board, images) : undefined;
      const loose = result?.overflow ?? images;
      const count = (result?.added ?? 0) + loose.length;
      const duplicates = images.length - count;
      const message = [
        count ? "已导入 " + count + " 张参考图" : "",
        board && loose.length ? "超出容量的 " + loose.length + " 张已放到板旁" : "",
        duplicates ? "已跳过 " + duplicates + " 张重复图" : "",
        failed.length ? "读取失败：" + failed.join("、") : "",
      ]
        .filter(Boolean)
        .join(" · ");
      if (!count) return notify(message || "请选择图片");
      const first = Math.max(0, ...nodes.map((n) => n.id)) + 1;
      const origin = "x" in target ? target : { x: board!.x + board!.width + 32, y: board!.y };
      const additions: CanvasNode[] = [];
      let cursorX = origin.x;
      let cursorY = origin.y;
      let rowMaxH = 0;
      for (let i = 0; i < loose.length; i++) {
        const image = loose[i]!;
        if (i > 0 && i % 3 === 0) {
          cursorX = origin.x;
          cursorY += Math.max(420, rowMaxH) + 40;
          rowMaxH = 0;
        }
        const cardW = computeAssetCardWidth(image.analyzedSize);
        const aspectH =
          image.analyzedSize && image.analyzedSize[0] > 0 && image.analyzedSize[1] > 0
            ? Math.round((cardW * image.analyzedSize[1]) / image.analyzedSize[0]) + 84
            : 420;
        additions.push({
          ...image,
          id: first + i,
          kind: "asset",
          role: "只作参考",
          width: cardW,
          x: cursorX,
          y: cursorY,
        });
        cursorX += cardW + 32;
        rowMaxH = Math.max(rowMaxH, aspectH);
      }
      set({
        ...pushHistory(),
        nodes: [
          ...nodes.map((n) => (n === board && result ? { ...n, ...result.patch } : n)),
          ...additions,
        ],
        selectedIds: board ? [board.id] : additions.map((n) => n.id),
        drawerOpen: false,
      });
      if (board && result?.added) scheduleDownstreamExplore([board.id]);
      notify(message);
    },
    uploadAssetImage: async (nodeId, file) => {
      try {
        const signal = begin(nodeId);
        notify("正在解析图片色彩与视觉基因…");
        const analyzed = await analyzeImageSource(file);
        if (signal.aborted) return;
        const analyzedSize: [number, number] = [analyzed.width, analyzed.height];
        const nextWidth = computeAssetCardWidth(analyzedSize);
        set((s) => {
          const updatedNodes = s.nodes.map((n) =>
            n.id === nodeId
              ? {
                  ...n,
                  width: nextWidth,
                  name: analyzed.name,
                  image: analyzed.dataUrl,
                  analyzedColors: analyzed.colors,
                  analyzedLock: analyzed.lockColor,
                  analyzedPaletteName: analyzed.paletteName,
                  analyzedRatio: analyzed.ratio,
                  analyzedSize,
                  analyzedLayouts: analyzed.layouts,
                  analyzedMoodTags: analyzed.moodTags,
                }
              : n,
          );
          return {
            ...pushHistory(),
            nodes: updatedNodes,
          };
        });
        notify(`已更新参考图「${analyzed.name}」`);
        scheduleDownstreamExplore([nodeId]);
      } catch (err) {
        notify(err instanceof Error ? err.message : "图片读取失败");
      }
    },

    toggleGene: (id) => {
      const target = get().nodes.find((n) => n.id === id);
      if (!target) return;
      const nextDisabled = !target.disabled;
      set((s) => {
        const updatedNodes = s.nodes.map((n) =>
          n.id === id ? { ...n, disabled: nextDisabled } : n,
        );
        return {
          ...pushHistory(),
          nodes: updatedNodes,
        };
      });
      notify(
        nextDisabled
          ? `已暂停「${NODE_META[target.kind].label}」基因卡，已更新输入`
          : `已勾选「${NODE_META[target.kind].label}」参与探索，已更新输入`,
      );
      scheduleDownstreamExplore([id]);
    },
    decomposeAsset: async (id) => {
      const asset = get().nodes.find((n) => n.id === id && n.kind === "asset");
      if (!asset?.image) return notify("请先上传一张参考图");

      const signal = begin(id);
      let colors = asset.analyzedColors;
      let lockColor = asset.analyzedLock;
      let paletteName = asset.analyzedPaletteName;
      let ratio = asset.analyzedRatio;
      let layouts = asset.analyzedLayouts;
      let moodTags = asset.analyzedMoodTags;

      if (!colors?.length) {
        try {
          const analyzed = await analyzeImageSource(asset.image, asset.name || "参考图.png");
          colors = analyzed.colors;
          lockColor = analyzed.lockColor;
          paletteName = analyzed.paletteName;
          ratio = analyzed.ratio;
          layouts = analyzed.layouts;
          moodTags = analyzed.moodTags;
        } catch {
          if (!signal.aborted) notify("图片分析失败，请重新上传参考图");
          return;
        }
      }
      if (signal.aborted) return;

      const base = get().aiConfig;
      const cfg: AiConfig = base.platform
        ? {
            ...base,
            enabled: !!base.platform.routes.vision,
            platform: { ...base.platform, planTask: "vision" },
            model: base.platform.routes.vision?.model ?? "",
          }
        : base;
      let usedVlm = false;
      let vlmError: string | undefined;
      if (cfg.enabled && asset.image) {
        let label = cfg.model;
        let estimate;
        try {
          if (cfg.platform) {
            const q = quote(cfg.platform, "vision");
            label = q.label;
            estimate = q.cost;
          }
        } catch (e) {
          jobs.delete(id);
          return notify((e as Error).message);
        }
        if (
          typeof document !== "undefined" &&
          !(await approve(
            [{ image: asset.image, scope: "拆解参考图", required: true }],
            signal,
            label,
            estimate,
          ))
        ) {
          if (!signal.aborted) jobs.delete(id);
          return;
        }
        if (signal.aborted) return;
        notify(`正在调用 ${cfg.model} 视觉拆解参考图…`);
        let client;
        try {
          client = loadedModelClient ?? await loadModelClient();
        } catch (error) {
          if (signal.aborted) return;
          jobs.delete(id);
          return notify((error as Error).message);
        }
        if (signal.aborted) return;
        const vlmOutcome = await client.analyzeImageWithVlm(asset.image, cfg, signal);
        if (signal.aborted) return;
        if (cfg.platform && vlmOutcome.actualModel) cfg.model = vlmOutcome.actualModel;
        if (vlmOutcome.data) {
          if (vlmOutcome.data.paletteName) paletteName = vlmOutcome.data.paletteName;
          if (vlmOutcome.data.layouts?.length) layouts = vlmOutcome.data.layouts;
          if (vlmOutcome.data.moodTags?.length) moodTags = vlmOutcome.data.moodTags;
          usedVlm = true;
        } else if (vlmOutcome.error) {
          vlmError = vlmOutcome.error;
        }
      }

      const { nodes, edges } = get();
      jobs.delete(id);
      if (!nodes.some((n) => n.id === id && n.image === asset.image)) return;
      const existingOf = (k: Kind) =>
        edges
          .filter((e) => e.from === asset.id)
          .map((e) => nodes.find((n) => n.id === e.to))
          .find((t) => t?.kind === k);

      const bottomY = Math.max(...nodes.map((n) => n.y + (n.kind === "generate" ? 460 : 280))) + 44;
      let nextNodes = [...nodes];
      let nextEdges = [...edges];
      let nextId = Math.max(0, ...nextNodes.map((n) => n.id)) + 1;

      const upsert = (k: Kind, x: number, patch: Partial<CanvasNode>): number => {
        const found = existingOf(k);
        // Existing boards and palettes may have been edited or paused independently.
        if (found) {
          return found.id;
        }
        const nid = nextId++;
        nextNodes.push({
          id: nid,
          kind: k,
          x,
          y: bottomY,
          width: k === "style" ? 260 : 248,
          ...patch,
        });
        nextEdges.push({ from: asset.id, to: nid });
        return nid;
      };

      // Make analysis available on the source even if its linked assets are user-owned.
      nextNodes = nextNodes.map((n) =>
        n.id === id
          ? {
              ...n,
              analyzedColors: colors,
              analyzedLock: lockColor,
              analyzedPaletteName: paletteName,
              analyzedRatio: ratio,
              analyzedLayouts: layouts,
              analyzedMoodTags: moodTags,
            }
          : n,
      );
      const id1 = upsert("palette", asset.x + 20, { name: paletteName, colors, lockColor });
      const id2 = upsert("style", asset.x + 296, {
        name: `${(asset.name || "参考图").replace(/\.[^.]+$/, "")} · 情绪板`,
        images: [asset.image],
        tags: moodTags,
        strength: "适中融合",
      });

      // Also wire decomposed palette/style to any generate node connected to this asset
      const linkedGenIds = new Set(nextEdges.filter((e) => e.from === asset.id).map((e) => e.to));
      for (const gid of linkedGenIds) {
        const gnode = nextNodes.find((n) => n.id === gid);
        if (gnode?.kind !== "generate") continue;
        for (const from of [id1, id2]) {
          const check = connection(nextNodes, nextEdges, from, gid);
          if (!check.error && !check.replace) nextEdges.push({ from, to: gid });
        }
      }

      set({
        ...pushHistory(),
        nodes: nextNodes,
        edges: nextEdges,
        selectedIds: [id1, id2],
      });
      notify(
        usedVlm
          ? `视觉模型（${cfg.model}）已完成拆解并同步到探索节点`
          : vlmError
            ? `视觉模型调用失败（${vlmError}），已降级为本地算法拆解`
            : "已基于本地算法拆解：配色资产块 + 容器情绪板",
      );
      scheduleDownstreamExplore([id]);
    },
  };
}
