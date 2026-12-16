import type { ArtworkSpec, VisualMotif } from "./posterSvg.ts";

export interface ThemeSet {
  bg: string;
  fg: string;
  accent: string;
  colors: string[];
}

export interface SemanticPaletteResult {
  matched: boolean;
  name: string;
  colors: string[];
  accent: string;
  themes: ThemeSet[];
}

interface PaletteRule {
  name: string;
  pattern: RegExp;
  colors: string[];
  accent: string;
  themes: [ThemeSet, ThemeSet, ThemeSet, ThemeSet];
}

const PALETTE_RULES: PaletteRule[] = [
  {
    name: "落日海风",
    pattern: /夕阳|日落|落日|海风|沙滩|海蓝|橘红|橙红|音乐节|夏夜|海边|海岸/,
    colors: ["#0F243B", "#1E4B70", "#F25C3B", "#FFB169", "#FFF3E4"],
    accent: "#F25C3B",
    themes: [
      { bg: "#0F243B", fg: "#FFF6EC", accent: "#F25C3B", colors: ["#0F243B", "#1E4B70", "#F25C3B", "#FFB169", "#FFF3E4"] },
      { bg: "#FFF3E4", fg: "#0F243B", accent: "#D94426", colors: ["#FFF3E4", "#FFD9B3", "#D94426", "#1E4B70", "#0F243B"] },
      { bg: "#1B4568", fg: "#FFF8F0", accent: "#FFB169", colors: ["#1B4568", "#0F243B", "#FFB169", "#F25C3B", "#FFF3E4"] },
      { bg: "#2B1816", fg: "#FFF2E6", accent: "#FF7B47", colors: ["#2B1816", "#66281C", "#FF7B47", "#3B7AA8", "#FFF3E4"] },
    ],
  },
  {
    name: "春日纸艺",
    pattern: /春天|春日|纸上|绿色|剪纸|森林|植物|草木|清新|青绿|自然|生态|园艺|茶/,
    colors: ["#163324", "#2D6A4F", "#40916C", "#B7E4C7", "#F4F1E8"],
    accent: "#2D6A4F",
    themes: [
      { bg: "#F4F1E8", fg: "#163324", accent: "#2D6A4F", colors: ["#F4F1E8", "#D8E8DC", "#2D6A4F", "#C85A32", "#163324"] },
      { bg: "#163324", fg: "#F4F1E8", accent: "#74C69D", colors: ["#163324", "#2D6A4F", "#74C69D", "#B7E4C7", "#F4F1E8"] },
      { bg: "#E5EFE6", fg: "#132A1E", accent: "#C4552D", colors: ["#E5EFE6", "#B7E4C7", "#C4552D", "#2D6A4F", "#132A1E"] },
      { bg: "#203D2E", fg: "#F7F5EE", accent: "#E9C46A", colors: ["#203D2E", "#40916C", "#E9C46A", "#F4F1E8", "#163324"] },
    ],
  },
  {
    name: "复古暖棕",
    pattern: /复古|咖啡|胶片|手作|牛皮纸|黑胶|爵士|暖棕|焦糖|怀旧|烘焙|面包/,
    colors: ["#231915", "#5C3D2E", "#C86D3B", "#E6B88A", "#F6EFE6"],
    accent: "#C86D3B",
    themes: [
      { bg: "#F6EFE6", fg: "#231915", accent: "#B85627", colors: ["#F6EFE6", "#E6D5C3", "#B85627", "#5C3D2E", "#231915"] },
      { bg: "#231915", fg: "#F6EFE6", accent: "#E09153", colors: ["#231915", "#5C3D2E", "#E09153", "#E6B88A", "#F6EFE6"] },
      { bg: "#3B2820", fg: "#FAF3EB", accent: "#E6B88A", colors: ["#3B2820", "#231915", "#E6B88A", "#C86D3B", "#F6EFE6"] },
      { bg: "#EDE0D1", fg: "#2A1C16", accent: "#8C3B1E", colors: ["#EDE0D1", "#D4B99E", "#8C3B1E", "#5C3D2E", "#231915"] },
    ],
  },
  {
    name: "朱砂国潮",
    pattern: /国潮|新年|春节|朱红|中国红|传统|非遗|庙会|喜庆|端午|中秋/,
    colors: ["#241111", "#8C1D18", "#D93829", "#E8B96A", "#FBF4E9"],
    accent: "#D93829",
    themes: [
      { bg: "#241111", fg: "#FBF4E9", accent: "#E8B96A", colors: ["#241111", "#8C1D18", "#E8B96A", "#D93829", "#FBF4E9"] },
      { bg: "#FBF4E9", fg: "#241111", accent: "#B8291E", colors: ["#FBF4E9", "#F0DEC4", "#B8291E", "#8C1D18", "#241111"] },
      { bg: "#7A1915", fg: "#FFF6EB", accent: "#F2C572", colors: ["#7A1915", "#241111", "#F2C572", "#D93829", "#FBF4E9"] },
      { bg: "#1B2624", fg: "#FBF4E9", accent: "#E04A38", colors: ["#1B2624", "#2E4742", "#E04A38", "#E8B96A", "#FBF4E9"] },
    ],
  },
  {
    name: "柔粉花序",
    pattern: /樱花|甜品|粉色|粉红|草莓|少女|浪漫|花艺|七夕|蜜桃|春日花/,
    colors: ["#2D1622", "#7A2E4D", "#E86A92", "#F7B7C9", "#FFF5F7"],
    accent: "#D94E7A",
    themes: [
      { bg: "#FFF5F7", fg: "#2D1622", accent: "#C93B6B", colors: ["#FFF5F7", "#FADAE4", "#C93B6B", "#7A2E4D", "#2D1622"] },
      { bg: "#2D1622", fg: "#FFF5F7", accent: "#F285A8", colors: ["#2D1622", "#59223B", "#F285A8", "#F7B7C9", "#FFF5F7"] },
      { bg: "#FCE9EF", fg: "#331725", accent: "#9E2A55", colors: ["#FCE9EF", "#F7C5D5", "#9E2A55", "#E86A92", "#2D1622"] },
      { bg: "#421E30", fg: "#FFF6F8", accent: "#FFB3C6", colors: ["#421E30", "#2D1622", "#FFB3C6", "#E86A92", "#FFF5F7"] },
    ],
  },
  {
    name: "先锋霓虹",
    pattern: /赛博|霓虹|科技|电音|未来|AI|数字|先锋|极客|黑客松|发布会/,
    colors: ["#0D1117", "#1C2541", "#00C2FF", "#FF2E93", "#EAF4FF"],
    accent: "#00C2FF",
    themes: [
      { bg: "#0D1117", fg: "#EAF4FF", accent: "#00C2FF", colors: ["#0D1117", "#1C2541", "#00C2FF", "#FF2E93", "#EAF4FF"] },
      { bg: "#141B2D", fg: "#F2F7FF", accent: "#FF4FA3", colors: ["#141B2D", "#0D1117", "#FF4FA3", "#00C2FF", "#EAF4FF"] },
      { bg: "#EEF5FC", fg: "#0D1117", accent: "#0066CC", colors: ["#EEF5FC", "#D0E3F7", "#0066CC", "#1C2541", "#0D1117"] },
      { bg: "#181326", fg: "#F5F2FF", accent: "#5CE1E6", colors: ["#181326", "#2B204A", "#5CE1E6", "#FF2E93", "#EAF4FF"] },
    ],
  },
  {
    name: "纸本出版",
    pattern: /独立出版|出版|书展|杂志|拼贴|书店|读物|印刷|期刊|市集/,
    colors: ["#F3EFE6", "#1D3528", "#C84B31", "#2E5E4E", "#191918"],
    accent: "#C84B31",
    themes: [
      { bg: "#F3EFE6", fg: "#191918", accent: "#C84B31", colors: ["#F3EFE6", "#E2DAC9", "#C84B31", "#1D3528", "#191918"] },
      { bg: "#1D3528", fg: "#F3EFE6", accent: "#E6A85C", colors: ["#1D3528", "#2E5E4E", "#E6A85C", "#C84B31", "#F3EFE6"] },
      { bg: "#EAE3D2", fg: "#1C2B22", accent: "#2E5E4E", colors: ["#EAE3D2", "#D5CBB5", "#2E5E4E", "#C84B31", "#1C2B22"] },
      { bg: "#221E1A", fg: "#F5F0E6", accent: "#D95D39", colors: ["#221E1A", "#3A332C", "#D95D39", "#8AB89F", "#F5F0E6"] },
    ],
  },
  {
    name: "画廊极简",
    pattern: /极简|画廊|艺术展|奢华|黑金|高端|建筑|黑白|当代|摄影展|美术馆/,
    colors: ["#121212", "#262626", "#C8A45D", "#E5DDD0", "#F7F5F0"],
    accent: "#C8A45D",
    themes: [
      { bg: "#F7F5F0", fg: "#121212", accent: "#9A742C", colors: ["#F7F5F0", "#E5DDD0", "#9A742C", "#262626", "#121212"] },
      { bg: "#121212", fg: "#F7F5F0", accent: "#D4B26A", colors: ["#121212", "#262626", "#D4B26A", "#E5DDD0", "#F7F5F0"] },
      { bg: "#E9E4DB", fg: "#171717", accent: "#2F2F2F", colors: ["#E9E4DB", "#D6CFC2", "#2F2F2F", "#9A742C", "#121212"] },
      { bg: "#1F1E1C", fg: "#F5F2EB", accent: "#C8A45D", colors: ["#1F1E1C", "#33312E", "#C8A45D", "#E5DDD0", "#F7F5F0"] },
    ],
  },
];

const DEFAULT_FALLBACK: SemanticPaletteResult = {
  matched: false,
  name: "编辑对比",
  colors: ["#141824", "#2A354D", "#E0633C", "#F0C869", "#F5F2EB"],
  accent: "#E0633C",
  themes: [
    { bg: "#141824", fg: "#F5F2EB", accent: "#E0633C", colors: ["#141824", "#2A354D", "#E0633C", "#F0C869", "#F5F2EB"] },
    { bg: "#F5F2EB", fg: "#141824", accent: "#C84B28", colors: ["#F5F2EB", "#E4DDD0", "#C84B28", "#2A354D", "#141824"] },
    { bg: "#18332E", fg: "#F4F7F5", accent: "#F0C869", colors: ["#18332E", "#27524A", "#F0C869", "#E0633C", "#F5F2EB"] },
    { bg: "#221C2A", fg: "#F8F6FA", accent: "#9F87FF", colors: ["#221C2A", "#382E47", "#9F87FF", "#F0C869", "#F5F2EB"] },
  ],
};

export function inferSemanticPalette(text: string): SemanticPaletteResult {
  const source = text.trim();
  if (source) {
    for (const rule of PALETTE_RULES) {
      if (rule.pattern.test(source)) {
        return {
          matched: true,
          name: rule.name,
          colors: rule.colors,
          accent: rule.accent,
          themes: rule.themes,
        };
      }
    }
  }
  return DEFAULT_FALLBACK;
}

export function inferSemanticMotif(text: string): VisualMotif {
  const source = text.trim();
  if (!source) return "abstract";
  if (/夕阳|日落|落日|海风|沙滩|海蓝|音乐节|吉他|夏夜|海边|海岸|演出/.test(source)) return "sunset";
  if (/剪纸|拼贴|森林|植物|草木|春日|春天|生态|茶|自然|纸艺/.test(source)) return "papercut";
  if (/出版|杂志|书展|期刊|市集|书店|编辑|特辑|画册/.test(source)) return "editorial";
  if (/复古|黑胶|咖啡|胶片|爵士|怀旧|烘焙|手作/.test(source)) return "vinyl";
  if (/赛博|霓虹|科技|电音|未来|AI|数字|先锋|极客|发布会/.test(source)) return "neon";
  if (/画廊|艺术展|极简|建筑|摄影展|美术馆|当代|奢华/.test(source)) return "gallery";
  return "abstract";
}

export function inferSemanticTexture(motif: VisualMotif): ArtworkSpec["texture"] {
  if (motif === "papercut" || motif === "editorial") return "linen";
  if (motif === "sunset" || motif === "vinyl") return "dots";
  if (motif === "neon") return "lines";
  return undefined;
}

export function inferSemanticLayoutOrder(text: string): ArtworkSpec["layout"][] {
  const source = text.trim();
  if (/杂志|拼贴|出版|书展|画册|期刊|特辑|编辑/.test(source)) {
    return ["split", "grid", "ticket", "hero"];
  }
  if (/报名卡|市集|票|日程|报名|讲座|工作坊|沙龙|邀请函/.test(source)) {
    return ["ticket", "split", "grid", "hero"];
  }
  if (/音乐节|演出|演唱会|电影|夕阳|主视觉|海风/.test(source)) {
    return ["hero", "split", "ticket", "grid"];
  }
  return ["hero", "ticket", "split", "grid"];
}

export function buildLocalDirectionMeta(
  layout: ArtworkSpec["layout"],
  briefText: string,
  paletteName?: string,
  moodTag?: string,
): { concept: string; idea: string; rationale: string } {
  const isFairOrEditorial = /市集|出版|杂志|拼贴|书展/.test(briefText);
  const isMusicOrEvent = /音乐节|演出|海风|夕阳|演唱会/.test(briefText);
  const themeSuffix = moodTag
    ? ` · 融入「${moodTag}」`
    : paletteName && paletteName !== "编辑对比"
      ? ` · ${paletteName}色调`
      : "";

  switch (layout) {
    case "hero":
      return {
        concept: isMusicOrEvent ? "氛围主视觉 · 强情绪" : "大图沉浸 · 强聚焦",
        idea: isMusicOrEvent ? "情绪主图" : "视觉聚焦",
        rationale:
          "以满版氛围色彩建立第一眼记忆，标题居中压阵、先情绪后信息，适合远距海报传播" +
          themeSuffix,
      };
    case "ticket":
      return {
        concept: isFairOrEditorial ? "报名卡秩序 · 信息优先" : "票面分区 · 强转化",
        idea: "票面秩序",
        rationale:
          "用高对比信息区突出时间、地点与行动按钮，3 秒完成关键信息扫读，适合报名与活动转发" +
          themeSuffix,
      };
    case "split":
      return {
        concept: isFairOrEditorial ? "杂志拼贴 · 编辑分栏" : "图文分栏 · 克制节奏",
        idea: isFairOrEditorial ? "杂志分栏" : "编辑分栏",
        rationale:
          "左右图文解耦留白，兼顾主视觉张力与清晰阅读顺序，适合提案展示与文化类活动" +
          themeSuffix,
      };
    case "grid":
      return {
        concept: "模块网格 · 结构拆解",
        idea: "结构网格",
        rationale:
          "以模块化信息块拆解多要点卖点，层次规整且便于后续延展到多尺寸物料" +
          themeSuffix,
      };
  }
}
