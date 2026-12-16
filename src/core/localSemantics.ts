import { ensureContrast } from "../features/exploration/colorUtils.ts";
import { hexToHsv, isLightHex } from "./paletteTools.ts";
import { extractBriefParts } from "./briefFacts.ts";
import type { ArtworkSpec, VisualMotif } from "./posterSvg.ts";

export interface ThemeSet {
  bg: string;
  fg: string;
  accent: string;
  colors: string[];
}

export interface SemanticPaletteResult {
  matched: boolean;
  notice?: string;
  priority: "explicit" | "genre" | "fallback";
  name: string;
  colors: string[];
  accent: string;
  themes: ThemeSet[];
  monochrome?: boolean;
}

interface PaletteRule {
  name: string;
  pattern: RegExp;
  colors: string[];
  accent: string;
  themes: [ThemeSet, ThemeSet, ThemeSet, ThemeSet];
  monochrome?: boolean;
}

const MONOCHROME_DARK_THEMES: [ThemeSet, ThemeSet, ThemeSet, ThemeSet] = [
  { bg: "#0B0B0B", fg: "#FAFAFA", accent: "#E5E5E5", colors: ["#0B0B0B", "#1E1E1E", "#E5E5E5", "#A3A3A3", "#FAFAFA"] },
  { bg: "#FAFAFA", fg: "#0B0B0B", accent: "#171717", colors: ["#FAFAFA", "#E5E5E5", "#171717", "#525252", "#0B0B0B"] },
  { bg: "#171717", fg: "#F5F5F5", accent: "#D4D4D4", colors: ["#171717", "#2B2B2B", "#D4D4D4", "#8A8A8A", "#F5F5F5"] },
  { bg: "#EFEFEF", fg: "#111111", accent: "#262626", colors: ["#EFEFEF", "#D9D9D9", "#262626", "#666666", "#111111"] },
];

const MONOCHROME_LIGHT_THEMES: [ThemeSet, ThemeSet, ThemeSet, ThemeSet] = [
  MONOCHROME_DARK_THEMES[1],
  MONOCHROME_DARK_THEMES[0],
  MONOCHROME_DARK_THEMES[3],
  MONOCHROME_DARK_THEMES[2],
];

// Tier 2: Explicit user-specified color, monochrome, or forbidden-color constraints.
// Always evaluated BEFORE genre-based defaults so e.g. "黑白室内音乐节" or "粉色科技发布会"
// or "冷色咖啡馆" never gets hijacked by genre defaults.
const EXPLICIT_COLOR_RULES: PaletteRule[] = [
  {
    name: "黑白极简",
    pattern: /纯黑白|黑白|黑底白字|白底黑字|无彩色|不要彩色|禁止彩色|去色|灰度/,
    colors: ["#0B0B0B", "#262626", "#737373", "#D4D4D4", "#FAFAFA"],
    accent: "#E5E5E5",
    themes: MONOCHROME_DARK_THEMES,
    monochrome: true,
  },
  {
    name: "荧光暗夜",
    pattern: /荧光黄|荧光绿|霓虹黄|酸性绿|柠檬黄|黑底.*亮黄|亮黄.*强调/,
    colors: ["#0B0D0F", "#1B1F24", "#D9FF00", "#A6E22E", "#F5F7F2"],
    accent: "#D9FF00",
    themes: [
      { bg: "#0B0D0F", fg: "#F5F7F2", accent: "#D9FF00", colors: ["#0B0D0F", "#1B1F24", "#D9FF00", "#A6E22E", "#F5F7F2"] },
      { bg: "#14181C", fg: "#F8FAF5", accent: "#E4FF1A", colors: ["#14181C", "#252B31", "#E4FF1A", "#9FE870", "#F8FAF5"] },
      { bg: "#F4F6EE", fg: "#0B0D0F", accent: "#88A800", colors: ["#F4F6EE", "#E3E8D5", "#88A800", "#1B1F24", "#0B0D0F"] },
      { bg: "#111613", fg: "#F2F7F0", accent: "#C8F902", colors: ["#111613", "#222E26", "#C8F902", "#7AE582", "#F2F7F0"] },
    ],
  },
  {
    name: "黑金质感",
    pattern: /黑金|金黑|暗金|鎏金/,
    colors: ["#121212", "#262626", "#C8A45D", "#E5DDD0", "#F7F5F0"],
    accent: "#C8A45D",
    themes: [
      { bg: "#121212", fg: "#F7F5F0", accent: "#D4B26A", colors: ["#121212", "#262626", "#D4B26A", "#E5DDD0", "#F7F5F0"] },
      { bg: "#F7F5F0", fg: "#121212", accent: "#9A742C", colors: ["#F7F5F0", "#E5DDD0", "#9A742C", "#262626", "#121212"] },
      { bg: "#1F1E1C", fg: "#F5F2EB", accent: "#C8A45D", colors: ["#1F1E1C", "#33312E", "#C8A45D", "#E5DDD0", "#F7F5F0"] },
      { bg: "#E9E4DB", fg: "#171717", accent: "#2F2F2F", colors: ["#E9E4DB", "#D6CFC2", "#2F2F2F", "#9A742C", "#121212"] },
    ],
  },
  {
    name: "柔粉花序",
    pattern: /粉色|粉红|柔粉|玫红|浅粉|桃粉|蜜桃色/,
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
    name: "落日海风",
    pattern: /橘红|橙红|日落橙|暖橙|海蓝.*橘|橘.*海蓝/,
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
    name: "冷调静谧",
    pattern: /冷色|冷调|冰蓝|冷灰|青蓝|克莱因蓝|靛蓝|湖蓝|深蓝|蓝白/,
    colors: ["#0E1B2B", "#1E3A5F", "#4A90D9", "#B4D2F0", "#F2F6FA"],
    accent: "#4A90D9",
    themes: [
      { bg: "#0E1B2B", fg: "#F2F6FA", accent: "#62A8EC", colors: ["#0E1B2B", "#1E3A5F", "#62A8EC", "#B4D2F0", "#F2F6FA"] },
      { bg: "#F2F6FA", fg: "#0E1B2B", accent: "#235789", colors: ["#F2F6FA", "#DCE8F5", "#235789", "#4A90D9", "#0E1B2B"] },
      { bg: "#172A40", fg: "#EDF4FB", accent: "#88C0F0", colors: ["#172A40", "#0E1B2B", "#88C0F0", "#4A90D9", "#F2F6FA"] },
      { bg: "#E3EDF7", fg: "#102136", accent: "#1F4E79", colors: ["#E3EDF7", "#C6DCF0", "#1F4E79", "#4A90D9", "#0E1B2B"] },
    ],
  },
  {
    name: "春日纸艺",
    pattern: /绿色|青绿|墨绿|森绿|翠绿|浅绿|草绿/,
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
    name: "朱砂国潮",
    pattern: /朱红|中国红|大红|正红|绯红|红金/,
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
    name: "复古暖棕",
    pattern: /暖棕|焦糖色|大地色|牛皮纸色|咖色/,
    colors: ["#231915", "#5C3D2E", "#C86D3B", "#E6B88A", "#F6EFE6"],
    accent: "#C86D3B",
    themes: [
      { bg: "#F6EFE6", fg: "#231915", accent: "#B85627", colors: ["#F6EFE6", "#E6D5C3", "#B85627", "#5C3D2E", "#231915"] },
      { bg: "#231915", fg: "#F6EFE6", accent: "#E09153", colors: ["#231915", "#5C3D2E", "#E09153", "#E6B88A", "#F6EFE6"] },
      { bg: "#3B2820", fg: "#FAF3EB", accent: "#E6B88A", colors: ["#3B2820", "#231915", "#E6B88A", "#C86D3B", "#F6EFE6"] },
      { bg: "#EDE0D1", fg: "#2A1C16", accent: "#8C3B1E", colors: ["#EDE0D1", "#D4B99E", "#8C3B1E", "#5C3D2E", "#231915"] },
    ],
  },
];

// Explicit style constraint when no explicit color was specified (e.g. "极简春节海报")
const EXPLICIT_STYLE_RULES: PaletteRule[] = [
  {
    name: "极简留白",
    pattern: /极简|留白|克制|北欧风|性冷淡/,
    colors: ["#F6F5F1", "#E4E2DC", "#262626", "#737373", "#141414"],
    accent: "#262626",
    themes: [
      { bg: "#F6F5F1", fg: "#141414", accent: "#262626", colors: ["#F6F5F1", "#E4E2DC", "#262626", "#737373", "#141414"] },
      { bg: "#141414", fg: "#F6F5F1", accent: "#D4D2CC", colors: ["#141414", "#262626", "#D4D2CC", "#8A8882", "#F6F5F1"] },
      { bg: "#ECEAE4", fg: "#171717", accent: "#3A3A3A", colors: ["#ECEAE4", "#D8D5CD", "#3A3A3A", "#737373", "#141414"] },
      { bg: "#1F1F1D", fg: "#F5F4F0", accent: "#BFBDB7", colors: ["#1F1F1D", "#32322F", "#BFBDB7", "#7D7B75", "#F5F4F0"] },
    ],
  },
];

// Tier 4: Genre / subject defaults (only used when no explicit color or style constraint matched)
const GENRE_PALETTE_RULES: PaletteRule[] = [
  {
    name: "落日海风",
    pattern: /夕阳|日落|落日|海风|沙滩|海蓝|夏夜|海边|海岸/,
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
    pattern: /春天|春日|纸上|剪纸|森林|植物|草木|清新|自然|生态|园艺|茶/,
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
    pattern: /复古|咖啡|胶片|手作|牛皮纸|黑胶|爵士|怀旧|烘焙|面包/,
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
    pattern: /国潮|新年|春节|传统|非遗|庙会|喜庆|端午|中秋/,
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
    pattern: /樱花|甜品|草莓|少女|浪漫|花艺|七夕|蜜桃|春日花/,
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
    pattern: /赛博|霓虹|科技|电音|未来|AI|数字|先锋|极客|黑客松|发布会|夜跑|音乐节/,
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
    name: "画廊克制",
    pattern: /画廊|艺术展|奢华|高端|建筑|当代|摄影展|美术馆/,
    colors: ["#141414", "#2B2B2B", "#6B6B6B", "#DCDAD4", "#F7F5F0"],
    accent: "#2B2B2B",
    themes: [
      { bg: "#F7F5F0", fg: "#141414", accent: "#2B2B2B", colors: ["#F7F5F0", "#E5E2DC", "#2B2B2B", "#6B6B6B", "#141414"] },
      { bg: "#141414", fg: "#F7F5F0", accent: "#DCDAD4", colors: ["#141414", "#2B2B2B", "#DCDAD4", "#8A8882", "#F7F5F0"] },
      { bg: "#EAE7E0", fg: "#171717", accent: "#333333", colors: ["#EAE7E0", "#D6D2C9", "#333333", "#6B6B6B", "#141414"] },
      { bg: "#1F1E1C", fg: "#F5F2EB", accent: "#C9C5BC", colors: ["#1F1E1C", "#33312E", "#C9C5BC", "#8A867E", "#F5F2EB"] },
    ],
  },
];

const DEFAULT_FALLBACK: SemanticPaletteResult = {
  matched: false,
  priority: "fallback",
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

// Keep venues, button labels and negative clauses out of affirmative matching.
function designClauses(text: string) {
  const { place } = extractBriefParts(text);
  const body = (place ? text.replace(place, "") : text)
    .replace(/(?:地点|地址|场馆|场地|按钮|CTA|角标)\s*[：:]\s*[^，,。；;\n]*/gi, " ");
  const negative: string[] = [];
  const positive = body.replace(
    /(?:不想要|不要|不用|禁止|避免|避用|拒绝|排除|不使用|去掉|不能用|不要用|勿用|无(?=彩色))(?:出现|使用)?[：:\s]*([^，,。；;\n]+?)(?=改用|换成|只用|但用|[，,。；;\n]|$)/g,
    (_match, clause: string) => {
      negative.push(clause);
      return " ";
    },
  );
  return { positive: positive.trim(), negative: negative.join(" ") };
}

function excludedColor(hex: string, avoid: string) {
  if (!avoid) return false;
  if (avoid.toLowerCase().includes(hex.toLowerCase())) return true;
  const { h, s, v } = hexToHsv(hex);
  if (s < 6 || v < 7) {
    return (/黑白|灰度/.test(avoid) || (/黑色|黑底/.test(avoid) && v < 20) ||
      (/白色|白底/.test(avoid) && v > 90));
  }
  return (/粉|玫红/.test(avoid) && (h >= 315 || (h < 14 && v > 80 && s < 55))) ||
    (/红色|大红/.test(avoid) && (h < 18 || h > 343)) ||
    (/橙|橘/.test(avoid) && h >= 12 && h < 45) ||
    (/黄|金色/.test(avoid) && h >= 40 && h < 73) ||
    (/绿/.test(avoid) && h >= 73 && h < 172) ||
    (/蓝/.test(avoid) && h >= 172 && h < 255) ||
    (/紫/.test(avoid) && h >= 255 && h < 315);
}

export function inferSemanticPalette(text: string): SemanticPaletteResult {
  const { positive, negative } = designClauses(text);
  const mono = /彩色|色彩/.test(negative) || /去色|灰度/.test(positive);
  const source = mono ? "黑白 " + positive : positive;
  const explicit = EXPLICIT_COLOR_RULES.find((r) => r.pattern.test(source))
    ?? EXPLICIT_STYLE_RULES.find((r) => r.pattern.test(source));
  const genre = GENRE_PALETTE_RULES.find((r) => r.pattern.test(source));
  const rule = explicit ?? genre ?? DEFAULT_FALLBACK;
  const dark = /黑色?底|黑色?背景|暗底|深底|暗黑|深色背景/.test(source) || /白底/.test(negative);
  const light = /白色?底|白色?背景|浅底|亮底|纸白|浅色背景/.test(source) || /黑底/.test(negative);
  const role = (name: string) =>
    source.match(new RegExp("(?:" + name + ")\\s*(?:请用|使用|采用|为|是|用|[：:=])?\\s*(#[a-f0-9]{6})(?![a-f0-9])", "i"))?.[1]?.toUpperCase();
  const bg = role("背景色?|底色|画布");
  const fg = role("文字色?|字体色?|标题色?|字色|前景色?");
  const accent = role("强调色?|点缀色?|按钮色?|主色");
  const hasRoles = !!(bg || fg || accent);
  const avoidColor = /色|粉|蓝|红|绿|紫|黄|橙|灰度|黑白|#[a-f0-9]{6}/i.test(negative);
  const strict = !!(explicit || dark || light || hasRoles || avoidColor);
  if (!strict && !genre) return DEFAULT_FALLBACK;
  const themes = rule.monochrome && light ? MONOCHROME_LIGHT_THEMES : rule.themes;
  const preferred = themes.filter((t) => (!dark || !isLightHex(t.bg)) && (!light || isLightHex(t.bg)));
  const pool = preferred.length ? preferred : themes;
  let notice: string | undefined = dark && light
    ? "同时指定了深色和浅色背景，请核对色板"
    : undefined;
  const mapped = pool.map((t): ThemeSet => {
    const usable = (hex: string, fallback: string) => {
      if (!excludedColor(hex, negative)) return hex;
      return [fallback, "#20324B", "#F4F1E8", "#20604A", "#C87D26", "#333333"]
        .find((c) => !excludedColor(c, negative)) ?? fallback;
    };
    const opposite = (dark && isLightHex(t.bg)) || (light && !isLightHex(t.bg));
    const paper = usable(bg ?? (opposite ? (dark ? "#101010" : "#FAFAFA") : t.bg),
      isLightHex(t.bg) ? "#F7F7F7" : "#121212");
    const ink = usable(fg ?? t.fg, isLightHex(paper) ? "#161616" : "#FAFAFA");
    const readable = ensureContrast(ink, paper, 4.5).hex;
    const mark = usable(accent ?? t.accent, readable);
    if ((fg && readable.toUpperCase() !== fg) || (bg && paper !== bg) || (accent && mark !== accent))
      notice = "指定色值与避用色或文字对比度冲突，已调整，请核对色板";
    const colors = hasRoles ? [paper, paper, mark, readable, readable] :
      t.colors.map((color) => usable(color, isLightHex(color) ? "#E5E5E5" : "#333333"));
    return { bg: paper, fg: readable, accent: mark, colors };
  });
  return {
    matched: true, priority: strict ? "explicit" : "genre", notice,
    name: hasRoles ? "指定色值" : rule.name, monochrome: rule.monochrome,
    colors: mapped[0]!.colors, accent: mapped[0]!.accent, themes: mapped,
  };
}

export function inferSemanticMotif(text: string): VisualMotif {
  return inferSemanticMotifSequence(text)[0]!;
}

/**
 * Returns 4 conceptually distinct visual motifs for the same brief so directions A/B/C
 * differ in visual metaphor and geometry even when viewed in grayscale.
 */
export function inferSemanticMotifSequence(text: string): [VisualMotif, VisualMotif, VisualMotif, VisualMotif] {
  const { positive: source } = designClauses(text);
  if (!source) return ["abstract", "editorial", "collage", "gallery"];
  if (/剪纸|纸艺/.test(source)) {
    return /杂志|拼贴/.test(source)
      ? ["papercut", "collage", "botanical", "editorial"]
      : ["papercut", "botanical", "editorial", "collage"];
  }
  if (/咖啡|烘焙|手冲/.test(source)) return ["coffee", "botanical", "vinyl", "collage"];
  if (/建筑|摄影展/.test(source)) return ["gallery", "facade", "abstract", "collage"];
  if (/潮汐|海洋|海浪|水波/.test(source)) return ["tide", "waveform", "sunset", "abstract"];
  if (/艺术展|画展/.test(source)) return ["gallery", "abstract", "collage", "editorial"];
  if (/黑白|极简|画廊|艺术展|建筑|摄影展|美术馆|当代|室内/.test(source)) {
    const second: VisualMotif = /音乐|交响|演出|演唱会|声音/.test(source) ? "waveform" : "editorial";
    return ["gallery", second, "abstract", "collage"];
  }
  if (/夕阳|日落|落日|海风|沙滩|海边|海岸/.test(source)) {
    return ["sunset", "waveform", "collage", "vinyl"];
  }
  if (/剪纸|纸艺|森林|植物|草木|春日|春天|生态|茶|自然/.test(source)) {
    return ["papercut", "botanical", "editorial", "collage"];
  }
  if (/夜跑|马拉松|跑步|冲刺|骑行|竞速|运动会/.test(source)) {
    return ["kinetic", "neon", "waveform", "collage"];
  }
  if (/赛博|霓虹|科技|电音|未来|AI|数字|先锋|极客|发布会/.test(source)) {
    return ["neon", "kinetic", "waveform", "collage"];
  }
  if (/出版|杂志|书展|期刊|市集|书店|编辑|特辑|画册|拼贴/.test(source)) {
    return ["editorial", "collage", "botanical", "gallery"];
  }
  if (/复古|黑胶|咖啡|胶片|爵士|怀旧|烘焙|手作|吉他|音乐节|演出/.test(source)) {
    return ["vinyl", "waveform", "collage", "editorial"];
  }
  return ["abstract", "editorial", "collage", "gallery"];
}

export function inferSemanticTexture(motif: VisualMotif): ArtworkSpec["texture"] {
  if (motif === "coffee" || motif === "papercut" || motif === "editorial" || motif === "botanical") return "linen";
  if (motif === "sunset" || motif === "vinyl" || motif === "collage") return "dots";
  if (motif === "neon" || motif === "kinetic" || motif === "waveform") return "lines";
  return undefined;
}

export function inferSemanticLayoutOrder(text: string): ArtworkSpec["layout"][] {
  const { positive: source } = designClauses(text);
  if (/杂志|拼贴|出版|书展|画册|期刊|特辑|编辑/.test(source)) {
    return ["split", "grid", "ticket", "hero"];
  }
  if (/极简|黑白|画廊|摄影展|建筑|美术馆|室内/.test(source)) {
    return ["grid", "split", "hero", "ticket"];
  }
  if (/报名卡|市集|票|日程|报名|讲座|工作坊|沙龙|邀请函/.test(source)) {
    return ["ticket", "split", "grid", "hero"];
  }
  if (/音乐节|演出|演唱会|电影|夕阳|主视觉|海风/.test(source)) {
    return ["hero", "split", "ticket", "grid"];
  }
  return ["hero", "ticket", "split", "grid"];
}

const MOTIF_CONCEPT_MAP: Record<
  VisualMotif,
  { concept: string; idea: string; visualLanguage: string }
> = {
  coffee: {
    concept: "咖啡时刻 · 俯视杯碟", idea: "杯碟与豆粒",
    visualLanguage: "俯视杯碟与散落的豆粒，突出手作咖啡的温度",
  },
  facade: {
    concept: "城市切片 · 建筑透视", idea: "建筑立面",
    visualLanguage: "明暗立面与密集窗格交替，强调城市空间的秩序",
  },
  tide: {
    concept: "潮汐曲线 · 海面回响", idea: "层叠潮线",
    visualLanguage: "叠加弧线形成起伏的海浪与远近层次",
  },
  sunset: {
    concept: "海岸日落 · 氛围沉浸",
    idea: "海岸日落",
    visualLanguage: "大面积天海色域、落日焦点与水波剪影，先情绪后信息",
  },
  waveform: {
    concept: "声音的形状 · 律动节奏",
    idea: "声波律动",
    visualLanguage: "声波频谱柱状与节拍曲线重构画面重心，可视化听觉张力",
  },
  collage: {
    concept: "青年拼贴 · 独立表达",
    idea: "手撕拼贴",
    visualLanguage: "错位倾斜色块、贴纸角标与粗颗粒质感，打破规整阅读顺序",
  },
  papercut: {
    concept: "层叠纸艺 · 手作层次",
    idea: "层叠剪纸",
    visualLanguage: "前后景曲线剪纸叠层与叶片主焦点，营造温润纸本景深",
  },
  botanical: {
    concept: "植物标本 · 呼吸留白",
    idea: "自然脉络",
    visualLanguage: "有机枝叶轮廓与对称构图留白，突出自然清新的阅读节奏",
  },
  editorial: {
    concept: "杂志特辑 · 编辑秩序",
    idea: "杂志分栏",
    visualLanguage: "多栏色块与虚线索引建立出版物网格，层次克制清晰",
  },
  vinyl: {
    concept: "复古黑胶 · 胶片叙事",
    idea: "黑胶唱片",
    visualLanguage: "同心圆唱片纹路与中心色标聚焦视觉，强化怀旧质感",
  },
  neon: {
    concept: "先锋几何 · 未来信号",
    idea: "先锋信号",
    visualLanguage: "菱形射线与十字坐标轴锚定画面重心，突出科技锐度",
  },
  kinetic: {
    concept: "速度轨迹 · 动态冲刺",
    idea: "动态轨迹",
    visualLanguage: "斜向速度线与同心脉冲引导视线前冲，强化现场动能",
  },
  gallery: {
    concept: "画廊架构 · 极简克制",
    idea: "画廊拱门",
    visualLanguage: "建筑拱窗框景与大面积留白收束焦点，突出高级展陈感",
  },
  abstract: {
    concept: "几何构成 · 现代张力",
    idea: "几何构成",
    visualLanguage: "大比例几何形体对比建立强识别重心，适配多题材延展",
  },
};

export function buildLocalDirectionMeta(
  layout: ArtworkSpec["layout"],
  briefText: string,
  paletteName?: string,
  moodTag?: string,
  motif?: VisualMotif,
  colorOnly?: boolean,
): { concept: string; idea: string; rationale: string } {
  const isFairOrEditorial = /市集|出版|杂志|拼贴|书展/.test(briefText);
  const isMusicOrEvent = /音乐节|演出|海风|夕阳|演唱会/.test(briefText);
  const themeSuffix = moodTag
    ? ` · 融入「${moodTag}」`
    : paletteName && paletteName !== "编辑对比"
      ? ` · ${paletteName}色调`
      : "";

  if (colorOnly) {
    return {
      concept: `配色变体 · ${paletteName || "色系探索"}`,
      idea: "配色变体",
      rationale: `保持构图与视觉元素一致，仅对比不同配色与明暗对比关系${themeSuffix}`,
    };
  }

  const motifMeta = motif ? MOTIF_CONCEPT_MAP[motif] : undefined;
  const layoutReading =
    layout === "hero"
      ? "满版居中压阵，适合远距传播"
      : layout === "ticket"
        ? "票面分区高对比，3 秒完成信息扫读"
        : layout === "split"
          ? "左右图文解耦留白，兼顾张力与秩序"
          : "模块化网格拆解要点，便于延展多尺寸";

  if (motifMeta) {
    return {
      concept: motifMeta.concept,
      idea: motifMeta.idea,
      rationale: `${motifMeta.visualLanguage}；${layoutReading}${themeSuffix}`,
    };
  }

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
