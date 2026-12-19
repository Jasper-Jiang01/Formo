import { MUTATION_WIDTH } from "@core/mutation.ts";
import { EXPLORATION_CARD_WIDTH } from "@core/canvasGroups.ts";
import type { ActionContext, CanvasState } from "./canvasState.ts";
import { decodeConfiguration, parseRecipeJson, validGraph } from "@core/recipe.ts";
import { boardPatch, referencePlan } from "@core/references.ts";
import type { BorrowDimension, CanvasEdge, CanvasNode, TechniqueItem } from "@core/types.ts";
import { chooseNode, collectUpstreamNodes, inferExploreMode } from "./graphHelpers.ts";

type Actions = Pick<
  CanvasState,
  "applyTechnique" | "saveCurrentAsTechnique" | "importRecipeFile"
>;

export function createTechniqueActions(context: ActionContext): Actions {
  const { get, set, pushHistory, notify } = context;

  return {
    applyTechnique: (techniqueId) => {
      const { techniques, nodes, edges, selectedIds } = get();
      const tech = techniques.find((t) => t.id === techniqueId);
      if (!tech) return;
      const techMode = tech.mode ?? "poster";
      const activeSubject =
        techMode === "visual" && selectedIds.length === 1
          ? nodes.find(
              (n) =>
                n.id === selectedIds[0] &&
                !n.disabled &&
                ((n.kind === "edit" && Boolean(n.artwork?.image || n.image)) ||
                  (n.kind === "asset" &&
                    Boolean(n.image) &&
                    (n.role === "作为主图" || n.role === "已有原稿"))),
            )
          : undefined;
      const maxRight = Math.max(0, ...nodes.map((n) => n.x + n.width));
      const baseId = Math.max(0, ...nodes.map((n) => n.id)) + 1;
      const palId = baseId;
      const styleId = baseId + 1;
      const genId = baseId + 2;

      const palNode: CanvasNode = {
        id: palId,
        kind: "palette",
        x: maxRight + 80,
        y: 64,
        width: 248,
        name: `${tech.name.split("·")[0]?.trim() || tech.name}色板`,
        colors: [...tech.colors],
        lockColor: tech.lockColor,
      };
      const stylePatch = tech.styleRefs?.length
        ? boardPatch(
            tech.styleRefs.slice(0, 4).map((ref) => ({
              image: ref.image,
              dimensions: ref.dimensions ? [...ref.dimensions] : undefined,
              analyzedColors: ref.analyzedColors ? [...ref.analyzedColors] : undefined,
              analyzedLock: ref.analyzedLock,
              analyzedMoodTags: ref.analyzedMoodTags ? [...ref.analyzedMoodTags] : undefined,
              analyzedLayouts: ref.analyzedLayouts ? [...ref.analyzedLayouts] : undefined,
            })),
          )
        : { images: [], imageSettings: undefined };
      const styleNode: CanvasNode = {
        id: styleId,
        kind: "style",
        x: maxRight + 80,
        y: 230,
        width: 260,
        name: tech.name,
        ...stylePatch,
        tags: [...tech.tags],
        strength: tech.styleStrength || "适中融合",
        ...(tech.styleDnaSummary
          ? { styleDna: { sourceHash: `recipe:${tech.id}`, summary: tech.styleDnaSummary } }
          : {}),
      };
      const genNode: CanvasNode = {
        id: genId,
        kind: "generate",
        x: maxRight + 472,
        y: 64,
        width: EXPLORATION_CARD_WIDTH,
        ratio: tech.ratio,
        layouts: techMode === "poster" && tech.layouts.length ? [...tech.layouts] : undefined,
        exploreDimension: tech.exploreDimension,
        divergence: tech.divergence,
        directionCount: tech.directionCount ?? 3,
        status: "idle",
        mode: techMode,
        source: `已套用配方：${tech.name}`,
        note: "",
        directions: [],
        borrowIdx: 0,
        keepIdx: 1,
      };
      const nextEdges: CanvasEdge[] = [
        ...edges,
        { from: palId, to: genId },
        { from: styleId, to: genId },
        ...(activeSubject ? [{ from: activeSubject.id, to: genId }] : []),
      ];
      set({
        ...pushHistory(),
        nodes: [...nodes, palNode, styleNode, genNode],
        edges: nextEdges,
        selectedIds: [genId],
        lastAddedNode: { id: genId, seq: (get().lastAddedNode?.seq ?? 0) + 1 },
        drawerOpen: false,
      });
      notify(
        activeSubject
          ? `已套用视觉配方「${tech.name}」并自动接入当前主图，点击「开始探索」即可出同系列图`
          : techMode === "visual"
            ? `已套用视觉配方「${tech.name}」，连入任意主图或编辑稿即可生成同系列风格`
            : `已套用技法卡「${tech.name}」，点击「结合灵感生成」即可换文案重跑`,
      );
    },

    saveCurrentAsTechnique: (genNodeId) => {
      const { nodes, edges, techniques } = get();
      const gen = chooseNode(get(), (n) => n.kind === "generate", genNodeId);
      if (!gen) {
        notify("请先选择一个「探索」节点");
        return;
      }
      const upstream = collectUpstreamNodes(nodes, edges, gen.id);
      const brief = upstream.find((n) => n.kind === "brief");
      const pal = upstream.find((n) => n.kind === "palette");
      const style = upstream.find((n) => n.kind === "style");
      const plan = referencePlan(upstream);
      const resolvedMode = inferExploreMode(brief, gen);
      const isVisual = resolvedMode === "visual";
      const tags = [...new Set([...(style?.tags ?? []), ...plan.moods])].slice(0, 6);
      const dimLabelMap: Record<string, string> = {
        smart: "智能发散",
        style: "风格",
        composition: "构图",
        palette: "配色",
        texture: "材质",
        concept: "创意概念",
        breed: "双源繁衍",
      };
      const dimLabel = dimLabelMap[gen.exploreDimension || "smart"] || "智能发散";
      const count = gen.directionCount || gen.directions?.length || 3;
      const styleRefs = plan.refs
        .filter((r) => r.role !== "作为主图" && r.role !== "已有原稿" && r.role !== "Logo")
        .slice(0, 4)
        .map((r) => ({
          image: r.image,
          dimensions: r.dimensions ? [...r.dimensions] : undefined,
          analyzedColors: r.analyzedColors ? [...r.analyzedColors] : undefined,
          analyzedLock: r.analyzedLock,
          analyzedMoodTags: r.analyzedMoodTags ? [...r.analyzedMoodTags] : undefined,
          analyzedLayouts: r.analyzedLayouts ? [...r.analyzedLayouts] : undefined,
        }));
      const descParts = [
        isVisual ? "纯视觉配方" : "海报配方",
        dimLabel,
        `${count} 方向`,
        styleRefs.length ? `${styleRefs.length} 张风格参考图` : undefined,
        !styleRefs.length && style?.styleDna?.summary ? "含风格 DNA" : undefined,
        tags.length ? tags.slice(0, 2).join(" / ") : "含色板与画幅",
      ].filter(Boolean);
      const newTech: TechniqueItem = {
        id: `tech-${Date.now()}`,
        name: `${isVisual ? "视觉配方" : "收藏技法"} ${techniques.length + 1}`,
        description: descParts.join(" · "),
        badge: isVisual ? "视觉配方" : "海报配方",
        mode: resolvedMode,
        exploreDimension: gen.exploreDimension,
        divergence: gen.divergence,
        directionCount: count,
        styleStrength: style?.strength,
        styleDnaSummary: style?.styleDna?.summary,
        styleRefs: styleRefs.length ? styleRefs : undefined,
        layouts: isVisual
          ? []
          : gen.layouts?.length
            ? [...gen.layouts]
            : ["大图沉浸", "票面分区", "杂志分栏"],
        ratio: gen.ratio || (isVisual ? "1:1" : "3:4"),
        tags,
        colors: pal?.colors?.length
          ? [...pal.colors]
          : plan.color?.analyzedColors?.length
            ? [...plan.color.analyzedColors]
            : gen.directions?.[0]?.artwork.colors || [
                "#0D1229",
                "#24306B",
                "#6247EF",
                "#A594FF",
                "#EEF0FF",
              ],
        lockColor:
          pal?.lockColor ||
          plan.color?.analyzedLock ||
          gen.directions?.[0]?.artwork.accent ||
          "#6247EF",
      };
      set({
        techniques: [newTech, ...techniques],
        drawerOpen: true,
        drawerTab: "techniques",
      });
      notify(`已将当前探索存为脱敏${isVisual ? "视觉配方" : "技法卡"}「${newTech.name}」`);
    },

    importRecipeFile: async (file) => {
      try {
        const text = await file.text();
        const recipe = parseRecipeJson(text);
        const { nodes, edges } = get();
        const idOffset = Math.max(0, ...nodes.map((n) => n.id)) + 1;
        const maxRight = Math.max(0, ...nodes.map((n) => n.x + n.width));
        const idMap = new Map<number, number>();
        const importedNodes: CanvasNode[] = recipe.nodes.map((rn, idx) => {
          const nid = idOffset + idx;
          idMap.set(rn.id, nid);
          return {
            id: nid,
            kind: rn.kind,
            x: maxRight + 100 + rn.x,
            y: rn.y,
            width: rn.kind === "generate" ? EXPLORATION_CARD_WIDTH : rn.kind === "material" ? 380 : rn.kind === "mutation" ? MUTATION_WIDTH : 260,
            ...(rn.kind === "brief" && {
              title: `${recipe.name} · 新需求`,
              text: "请补齐本次项目的文案与必留信息，再触发探索。",
              lockedCount: 0,
              ideas: ["沉浸氛围", "秩序排版", "复古拼贴", "极简留白"],
            }),
            ...(rn.kind === "asset" && {
              name: "待补齐参考图",
              role: "只作参考",
              dimensions: ["palette", "composition", "mood"] as BorrowDimension[],
            }),
            ...(rn.kind === "palette" && {
              name: "月夜紫",
              colors: ["#0D1229", "#24306B", "#6247EF", "#A594FF", "#EEF0FF"],
              lockColor: "#6247EF",
            }),
            ...(rn.kind === "style" && {
              name: `${recipe.name} · 情绪板`,
              images: [],
              tags: ["极简留白"],
              strength: "适中融合",
            }),
            ...(rn.kind === "generate" && {
              source: `导入自「${recipe.name}」`,
              ratio: "3:4",
              layouts: ["大图沉浸", "票面分区", "杂志分栏"],
              status: "idle",
              directions: [],
              borrowIdx: 0,
              keepIdx: 0,
            }),
            ...decodeConfiguration(rn),
            ...(rn.kind === "edit" && { reason: "等待上游方案", verifiedCount: 0 }),
          };
        });
        const importedEdges: CanvasEdge[] = recipe.edges
          .map((re) => {
            const from = idMap.get(re.from);
            const to = idMap.get(re.to);
            return from !== undefined && to !== undefined
              ? { from, to, ...(re.dimension && { dimension: re.dimension }) } : null;
          })
          .filter((e): e is CanvasEdge => Boolean(e));

        if (importedEdges.length !== recipe.edges.length ||
            !validGraph([...nodes, ...importedNodes], [...edges, ...importedEdges], true)) {
          notify("配方连线无效，已取消导入，原画布已保留");
          return;
        }
        const target = importedNodes.find((n) => n.kind === "generate") ?? importedNodes[0];
        set({
          ...pushHistory(),
          ...(target && { lastAddedNode: { id: target.id, seq: (get().lastAddedNode?.seq ?? 0) + 1 } }),
          nodes: [...nodes, ...importedNodes],
          edges: [...edges, ...importedEdges],
          selectedIds: importedNodes.map((n) => n.id),
          drawerOpen: false,
        });
        notify(
          `已导入脱敏配方「${recipe.name}」（${importedNodes.length} 个节点），请补齐新项目内容后运行`,
        );
      } catch (err) {
        notify(err instanceof Error ? err.message : "配方导入失败");
      }
    },
  };
}
