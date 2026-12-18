export type Model3dPresetId =
  | "bottle"
  | "box"
  | "cup"
  | "earbuds"
  | "phone"
  | "figurine"
  | "tree"
  | "chair"
  | "lamp"
  | "camera"
  | "rocket"
  | "house";

export type Model3dLightingId = "studio" | "left_key" | "rim" | "top_dramatic";

export type Model3dBackdropId = "dark" | "light";

export interface Model3dState {
  source: "preset" | "upload";
  presetId: Model3dPresetId;
  fileName?: string;
  lighting: Model3dLightingId;
  backdrop: Model3dBackdropId;
  cameraPos: [number, number, number];
  cameraTarget: [number, number, number];
}

export interface Model3dPresetMeta {
  id: Model3dPresetId;
  label: string;
  category: string;
  keywords: readonly string[];
}

export const MODEL3D_PRESETS: readonly Model3dPresetMeta[] = [
  {
    id: "bottle",
    label: "护肤滴管瓶",
    category: "美妆 · 电商",
    keywords: ["瓶", "精华", "香水", "护肤", "化妆品", "滴管", "精油", "乳液", "bottle", "serum", "perfume"],
  },
  {
    id: "box",
    label: "包装礼盒",
    category: "包装 · 品牌",
    keywords: ["盒", "包装", "礼盒", "纸箱", "香薰盒", "茶叶盒", "box", "packaging", "package"],
  },
  {
    id: "cup",
    label: "咖啡随行杯",
    category: "饮品 · 生活",
    keywords: ["杯", "咖啡", "奶茶", "保温杯", "马克杯", "饮品", "cup", "coffee", "mug", "tumbler"],
  },
  {
    id: "earbuds",
    label: "无线耳机仓",
    category: "3C · 工业",
    keywords: ["耳机", "蓝牙", "充电仓", "音箱", "数码", "3c", "earbuds", "airpods", "audio"],
  },
  {
    id: "phone",
    label: "智能手机",
    category: "数码 · 样机",
    keywords: ["手机", "手机壳", "屏幕", "phone", "iphone", "smartphone", "case"],
  },
  {
    id: "figurine",
    label: "潮玩素体",
    category: "IP · 盲盒",
    keywords: ["盲盒", "手办", "人偶", "潮玩", "公仔", "ip", "角色", "玩偶", "figurine", "toy", "character"],
  },
  {
    id: "tree",
    label: "极简树木",
    category: "自然 · 场景",
    keywords: ["树", "松树", "大树", "圣诞树", "盆栽", "植物", "森林", "tree", "pine", "plant"],
  },
  {
    id: "chair",
    label: "极简座椅",
    category: "家具 · 工业",
    keywords: ["椅", "椅子", "座椅", "凳", "沙发", "家具", "chair", "stool", "seat"],
  },
  {
    id: "lamp",
    label: "蘑菇台灯",
    category: "家居 · 工业",
    keywords: ["灯", "台灯", "落地灯", "吊灯", "照明", "lamp", "light"],
  },
  {
    id: "camera",
    label: "复古相机",
    category: "数码 · 工业",
    keywords: ["相机", "照相机", "镜头", "拍立得", "camera", "lens"],
  },
  {
    id: "rocket",
    label: "太空火箭",
    category: "科幻 · IP",
    keywords: ["火箭", "飞船", "航天", "太空", "rocket", "spaceship"],
  },
  {
    id: "house",
    label: "极简小屋",
    category: "建筑 · 空间",
    keywords: ["房", "房子", "小屋", "建筑", "城堡", "木屋", "house", "building", "cabin"],
  },
] as const;

export interface Model3dLightingMeta {
  id: Model3dLightingId;
  label: string;
}

export const MODEL3D_LIGHTING_PRESETS: readonly Model3dLightingMeta[] = [
  { id: "studio", label: "柔和棚拍" },
  { id: "left_key", label: "左侧主光" },
  { id: "rim", label: "轮廓逆光" },
  { id: "top_dramatic", label: "顶光戏剧" },
] as const;

export function createDefaultModel3dState(presetId: Model3dPresetId = "bottle"): Model3dState {
  return {
    source: "preset",
    presetId,
    lighting: "studio",
    backdrop: "dark",
    cameraPos: [0, 0.45, 3.2],
    cameraTarget: [0, 0, 0],
  };
}

/**
 * Zero-cost local keyword matcher for common product / packaging / IP white-box models.
 * Returns null for long-tail concepts that would require a cloud Text-to-3D API.
 */
export function matchModel3dPreset(keyword: string): Model3dPresetId | null {
  const clean = keyword.trim().toLowerCase();
  if (!clean) return null;
  let best: { id: Model3dPresetId; len: number } | null = null;
  for (const preset of MODEL3D_PRESETS) {
    for (const kw of preset.keywords) {
      if (clean.includes(kw) && (!best || kw.length > best.len)) {
        best = { id: preset.id, len: kw.length };
      }
    }
  }
  return best?.id ?? null;
}

/**
 * Generates strict 3D geometry-lock instructions injected into downstream exploration prompts
 * so image models preserve the exact clay silhouette, proportions, and camera angle.
 */
export function buildModel3dRenderDirective(state?: Model3dState): string {
  const presetLabel =
    state?.source === "upload" && state.fileName
      ? `「${state.fileName}」`
      : MODEL3D_PRESETS.find((p) => p.id === (state?.presetId ?? "bottle"))?.label ?? "3D 物体";
  const lightingLabel =
    MODEL3D_LIGHTING_PRESETS.find((l) => l.id === (state?.lighting ?? "studio"))?.label ?? "柔和棚拍";

  return `图 1 仅是未上材质的 ${presetLabel} 3D 灰白模结构参考（${lightingLabel}方向）。请严格锁定它的三维轮廓、比例、结构与相机透视角度，但必须彻底重绘表面材质与环境：严禁保留原始塑料/石膏灰白模外观，严禁将白模像抠图一样生硬贴在参考图背景上；请将参考情绪板/色板的色彩、质感、材质语言与光影氛围完整融入物体本体材质（真实反射、微纹理、环境光遮蔽、倒角高光）以及与物体自然接触的写实光影场景与接触阴影中，生成商业级 3D 渲染成片。`;
}
