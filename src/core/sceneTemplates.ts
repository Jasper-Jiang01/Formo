import { enforceArtworkContrast } from "./artworkQuality.ts";
import { EXPLORATION_CARD_WIDTH } from "./canvasGroups.ts";
import { syncEditInputs } from "./editInputs.ts";
import type { Snapshot } from "./initialGraph.ts";
import { DEFAULT_MATERIAL } from "./material.ts";
import { syncMixNodes } from "./mixEngine.ts";
import { createDefaultMockupState } from "./mockupEngine.ts";
import type { ArtworkSpec, CanvasEdge, CanvasNode, DirectionItem } from "./types.ts";

const flower = "/website/bloom.jpg";
const facts = {
  title: "Bloom",
  sub: "高山花卉展 · 05.16 — 06.21 · 山野美术馆",
  badge: "EXHIBITION",
  cta: "预约看展",
};

function poster(
  label: string, concept: string, rationale: string, image: string,
  style: Pick<ArtworkSpec, "layout" | "layoutVariant" | "fontPersonality" | "bg" | "fg" | "accent">,
): DirectionItem {
  const artwork = enforceArtworkContrast({
    ...facts, ...style, mode: "poster", ratio: "3:4", image, originalImage: true,
    colors: [style.bg, style.accent, style.fg], typography: "display",
  }).artwork;
  return { id: label, label, concept, rationale, artwork };
}

function visual(
  label: string, concept: string, rationale: string, image: string, colors: string[],
  ratio = "1:1",
): DirectionItem {
  return {
    id: label, label, concept, rationale,
    artwork: {
      mode: "visual", layout: "hero", image, originalImage: true, ratio,
      bg: colors[0]!, accent: colors[1]!, fg: colors[2]!, colors,
      title: "", sub: "", badge: "", cta: "",
    },
  };
}

// The gallery and new workspaces share the same three examples. Only the workspace copy is editable.
export const sceneTemplates = [
  {
    id: "poster-demo",
    label: "展览海报",
    tag: "跨稿混搭",
    title: "高山花展 · 海报混搭",
    desc: "借用 A 的配色和 B 的票面版式，替换展讯后导出海报。",
    asset: flower, assetName: "高山花卉摄影", assetRatio: "3:2",
    brief: "为 Bloom 高山花卉展设计报名海报，比较满版摄影、票面和杂志分栏。05.16 — 06.21，山野美术馆，按钮写预约看展。",
    directions: [
      poster("A", "高山蓝", "深蓝衬托花瓣的橙色，放大展览主题。", "/templates/scenes/bloom-alpine.jpg", {
        layout: "hero", layoutVariant: "classic", fontPersonality: "editorial",
        bg: "#102859", fg: "#FFFBEC", accent: "#FF692D",
      }),
      poster("B", "入场票", "分离主图和参观信息，便于快速查阅日期。", "/templates/scenes/bloom-ticket.jpg", {
        layout: "ticket", layoutVariant: "center", fontPersonality: "grotesque",
        bg: "#FFF5E2", fg: "#271C19", accent: "#BD3612",
      }),
      poster("C", "花卉图录", "用杂志分栏呈现花朵细节与展讯。", "/templates/scenes/bloom-editorial.jpg", {
        layout: "split", layoutVariant: "reverse", fontPersonality: "editorial",
        bg: "#842813", fg: "#FFF2DC", accent: "#FFD492",
      }),
    ],
  },
  {
    id: "ecommerce-scene",
    label: "产品摄影",
    tag: "电商主图精修",
    title: "琥珀精华 · 产品摄影",
    desc: "比较水花、日照和暗调棚拍，选一张调整色调和裁切。",
    asset: "/demos/studio-front-cool.jpg", assetName: "精华瓶白底图", assetRatio: "4:3",
    brief: "为补水精华拍摄电商主图。保留琥珀瓶、黑色滴管和米白空白标签，分别尝试蓝色水花、暖阳石台、黑岩轮廓光。",
    directions: [
      visual("A", "水感广告", "定格水花，突出清透补水感。", "/templates/scenes/water.jpg", ["#075E69", "#8FE4E8", "#FFF7ED"], "4:3"),
      visual("B", "日光石台", "以叶影和暖色石材营造日常护理氛围。", "/demos/studio-angle-warm.jpg", ["#493223", "#B48359", "#FFF4DB"], "4:3"),
      visual("C", "暗场棚拍", "用边缘光勾出瓶身，压暗环境。", "/demos/studio-hero-dark.jpg", ["#111111", "#A86E39", "#F3EFE7"], "4:3"),
    ],
  },
  {
    id: "ip-style",
    label: "角色设计",
    tag: "IP 周边样机",
    title: "追星小猫 · 角色与周边",
    desc: "切换太空猫的三个故事画面，在帆布袋上预览印花。",
    asset: "/templates/ip-character.jpg", assetName: "太空猫角色原设", assetRatio: "3:4",
    brief: "为太空猫设计系列周边插图。保持奶油色毛发、浅蓝头盔和金色星星，画出在轨道追星、花海落日、舱内入睡三个故事画面。",
    directions: [
      visual("A", "轨道追星", "向前伸出的爪子与星光形成动势。", "/templates/scenes/orbit.jpg", ["#0C2251", "#F8B74B", "#E7F8FF"]),
      visual("B", "花海落日", "用暖色夕阳和花丛表现着陆后的喜悦。", "/templates/scenes/meadow.jpg", ["#764422", "#FFA547", "#FFF4D4"]),
      visual("C", "星舱晚安", "舷窗冷光与怀中的暖星形成对照。", "/templates/scenes/cabin.jpg", ["#2A1D40", "#E7A65B", "#FFF4DB"]),
    ],
  },
  {
    id: "icon-color",
    label: "图标配色",
    tag: "材质对比",
    title: "四芒星 · 图标配色与材质发散",
    desc: "保留图标轮廓，比较三套色系，再调节表面材质。",
    asset: "/templates/app-icon.jpg", assetName: "四芒星 App 图标", assetRatio: "1:1",
    brief: "保持四芒星与圆角底板的比例，设计三套 App 图标配色。分别使用薄荷绿水晶、橙金金属和冰蓝磨砂玻璃，无文字。",
    directions: [
      visual("A", "薄荷水晶", "用深青底色衬托通透的绿色晶体。", "/templates/scenes/mint.jpg", ["#003834", "#46E8A3", "#F2FFF8"]),
      visual("B", "橙金镜面", "用高饱和橙色与金属反光突出轮廓。", "/templates/scenes/ember.jpg", ["#922800", "#FF7237", "#FFF1CD"]),
      visual("C", "冰蓝磨砂", "用浅色玻璃托起深蓝星形，适配浅色桌面。", "/templates/scenes/ice.jpg", ["#172974", "#4063EE", "#D6E8FF"]),
    ],
  },
] as const;

export type SceneId = (typeof sceneTemplates)[number]["id"];

export function scenePreviewImage(art: ArtworkSpec) {
  if (art.image === flower) return "/website/previews/bloom.jpg";
  return "/templates/scenes/previews/" + art.image!.split("/").pop();
}

export function buildSceneGraph(id: SceneId): Snapshot {
  const scene = sceneTemplates.find((s) => s.id === id)!;
  const directions = structuredClone([...scene.directions]);
  const { mode, ratio } = directions[0]!.artwork;
  const hasPalette = id === "icon-color" || id === "poster-demo";
  const y = hasPalette ? 290 : 190;
  const width = ratio === "4:3" ? 780 : EXPLORATION_CARD_WIDTH;
  const outputX = 500 + width + 110;
  const nodes: CanvasNode[] = [
    {
      id: 1, kind: "asset", x: 40, y: 40, width: 320, name: scene.assetName,
      image: scene.asset, role: "作为主图", analyzedRatio: scene.assetRatio,
      dimensions: ["composition", "texture", "mood"],
    },
    {
      id: 2, kind: "brief", x: 40, y: id === "ip-style" ? 580 : 480, width: 320,
      title: id === "poster-demo" ? facts.title : scene.label, text: scene.brief,
      ...(id === "poster-demo" ? { lockedCount: 4, lockedFacts: { ...facts } } : { lockedCount: 0 }),
    },
    {
      id: 4, kind: "generate", x: 500, y, width, mode, ratio, directions,
      directionCount: 3, status: "ready", source: "模板示例 · " + scene.title,
      borrowIdx: 0, keepIdx: id === "poster-demo" ? 1 : 0,
      ...(id === "poster-demo"
        ? { layouts: ["大图沉浸", "票面分区", "杂志分栏"] }
        : { visualTarget: id === "ecommerce-scene" ? "background" : id === "icon-color" ? "subject" : "both" }),
    },
  ];
  const edges: CanvasEdge[] = [{ from: 1, to: 4, imageRole: "main" }, { from: 2, to: 4 }];
  if (hasPalette) {
    nodes.push({
      id: 3, kind: "palette", x: 40, y: 900, width: 350, lockedColors: [],
      name: id === "poster-demo" ? "高山花展" : "四芒星主题色",
      colors: id === "poster-demo"
        ? ["#102859", "#237BCE", "#FF692D", "#842813", "#FFFBEC"]
        : ["#003834", "#46E8A3", "#FF7237", "#4063EE", "#D6E8FF"],
    });
    edges.push({ from: 3, to: 4 });
  }
  const output = { id: 5, x: outputX, y, width: 340 };
  if (id === "poster-demo") {
    nodes.push({
      ...output, kind: "mix", width: 380,
      mixPicks: { palette: "gen:4:A", layout: "gen:4:B", copy: "gen:4:A" },
    });
  } else if (id === "icon-color") {
    nodes.push({
      ...output, kind: "material", width: 380, upstreamDirectionLabel: "A",
      materialSettings: { ...DEFAULT_MATERIAL, preset: "glass", strength: 45, keepColor: true },
    });
  } else {
    nodes.push({ ...output, kind: "edit" });
    if (id === "ip-style") {
      nodes.push({
        id: 6, kind: "mockup", x: outputX + 450, y, width: 420,
        mockup: createDefaultMockupState("tote_bag"),
      });
      edges.push({ from: 5, to: 6 });
    }
  }
  edges.push({ from: 4, to: 5 });
  const synced = syncEditInputs(syncMixNodes(nodes, edges), edges);
  if (id === "poster-demo") {
    for (const n of synced) {
      if (n.id === 5 && n.kind === "mix" && n.artwork) {
        n.artwork = {
          ...n.artwork,
          image: "/templates/scenes/bloom-mix.jpg",
          originalImage: true,
          isAiGeneratedImage: true,
        };
      }
    }
  }
  return { nodes: synced, edges };
}
