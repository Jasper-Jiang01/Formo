import type { DesignIR } from "./designIr.ts";
import { describePalette } from "./paletteSwatch.ts";

export type VisualDomain = "poster" | "visual_3d" | "ui_page";

export type SafeZone =
  | "auto"
  | "top_35"
  | "bottom_35"
  | "left_40"
  | "right_40"
  | "center_frame"
  | "none";

export type CameraProjection3D = "front_ortho" | "isometric_45" | "three_quarter_studio";

export type MaterialPreset3D =
  | "frosted_glass"
  | "matte_clay"
  | "anodized_metal"
  | "inflated_glossy"
  | "ceramic_soft";

export type UiArchetype = "saas_hero" | "mobile_feed" | "bento_grid" | "dashboard_card";

export interface VisualSpecLocks {
  domain: VisualDomain;
  subject: string;
  paletteMood: string;
  paletteHexes?: string[];
  /** "auto" gives breathing room without forcing a fixed region; explicit zones lock to a layout skeleton */
  safeZone: SafeZone;
  aspectRatio: "3:4" | "1:1" | "16:9" | "9:16" | "4:5";
  negative: string[];
  /** 3D-specific opt-in locks (only applied for icons/cutouts/isometric or when explicitly requested) */
  cameraProjection?: CameraProjection3D;
  materialPreset?: MaterialPreset3D;
  backdropIsolation?: boolean;
  /** UI-specific locks */
  uiArchetype?: UiArchetype;
  /** When true, UI generation produces a clean visual asset/hero slot rather than baked UI text */
  uiSlotOnly?: boolean;
  /** When true, user explicitly asked for a device showcase mockup (tilted phone/laptop allowed) */
  allowDeviceMockup?: boolean;
}

export interface VisualSpecDivergence {
  directionId: "A" | "B" | "C";
  directionLabel: string;
  composition: string;
  lighting: string;
  environment: string;
  styleMedium: string;
}

export interface VisualSpec {
  locks: VisualSpecLocks;
  divergence: VisualSpecDivergence;
}

export interface CompiledVisualPrompt {
  prompt: string;
  negativePrompt: string;
  intentBanner: string;
}

const SAFE_ZONE_PROMPTS: Record<SafeZone, string> = {
  auto: "maintain intentional visual breathing room so the composition feels uncrowded and adaptable to typography",
  top_35:
    "clean uncluttered smooth negative space in the top 35% of the frame reserved for typography, keep main subject in lower two-thirds",
  bottom_35:
    "clean uncluttered smooth negative space in the bottom 35% of the frame reserved for typography, keep main subject in upper two-thirds",
  left_40:
    "clean uncluttered negative space on the left 40% of the frame, subject positioned cleanly on the right",
  right_40:
    "clean uncluttered negative space on the right 40% of the frame, subject positioned cleanly on the left",
  center_frame:
    "framed decorative border around edges with a calm low-contrast clean center area for typography",
  none: "balanced full-frame composition with clear figure-ground separation",
};

const CAMERA_3D_PROMPTS: Record<CameraProjection3D, string> = {
  front_ortho: "strict front orthographic camera view, zero perspective distortion, centered silhouette",
  isometric_45: "strict 45-degree isometric orthographic projection, parallel lines, consistent micro-world scale",
  three_quarter_studio: "clean 3/4 studio hero camera angle, 85mm lens, balanced grounded perspective",
};

const MATERIAL_3D_PROMPTS: Record<MaterialPreset3D, string> = {
  frosted_glass:
    "translucent frosted glass and soft refractive acrylic with clean internal light scattering, no cheap plastic glare",
  matte_clay:
    "tactile matte clay and soft-touch resin finish, subtle subsurface scattering, rounded friendly bevels",
  anodized_metal:
    "precision brushed anodized aluminum and satin metal edges, crisp studio specular highlights",
  inflated_glossy:
    "smooth inflated glossy vinyl with controlled softbox reflections and rich sculptural volume",
  ceramic_soft:
    "smooth satin ceramic glaze with gentle studio rim light and refined tactile depth",
};

const UI_ARCHETYPE_PROMPTS: Record<UiArchetype, string> = {
  saas_hero:
    "flat 2D orthographic SaaS web hero interface design view, clean top navigation, structured layout grid, generous whitespace",
  mobile_feed:
    "flat 2D orthographic mobile app interface screen design, clean card hierarchy, consistent border radius and spacing",
  bento_grid:
    "flat 2D orthographic Bento Grid feature layout, crisp aligned modular tiles, unified visual language across every card",
  dashboard_card:
    "flat 2D orthographic product dashboard UI canvas, crisp metric cards, restrained color accents, high legibility",
};

export const BASE_NEGATIVE_BY_DOMAIN: Record<VisualDomain, string[]> = {
  poster: [
    "text",
    "typography",
    "letters",
    "watermark",
    "logo",
    "signature",
    "distorted proportions",
    "extra limbs",
    "blurry",
    "washed out",
    "overexposed",
    "cluttered background",
  ],
  visual_3d: [
    "text",
    "letters",
    "watermark",
    "cheap plastic glare",
    "muddy shadows",
    "melted geometry",
    "floating artifacts",
    "blurry edges",
  ],
  ui_page: [
    "angled laptop photo",
    "tilted smartphone mockup",
    "hand holding phone",
    "desk photography",
    "garbled gibberish text",
    "misaligned grid",
    "cluttered overlapping buttons",
    "low contrast muddy gray",
    "watermark",
  ],
};

const DOMAIN_3D_RE =
  /\b3d\b|三维|\bc4d\b|\bblender\b|粘土|黏土|盲盒|潮玩|手办|磨砂玻璃|拟态|等距|\bisometric\b|三维渲染|立体渲染|\bclay\b|frosted\s*glass/i;
const DOMAIN_UI_RE =
  /\bui\b|\blanding\s*page\b|\bdashboard\b|\bbento\b|\bsaas\b|界面|网页|官网|hero\s*首屏|app\s*首页|移动端|小程序|仪表盘|卡片流|弹窗|引导页/i;
const ICON_OR_CUTOUT_3D_RE =
  /图标|\bicon\b|徽章|贴纸|透明底|抠图|纯色底|白底|正视|等距|\bisometric\b/i;
const UI_MOCKUP_RE =
  /样机|\bmockup\b|斜拍|手持|展示场景|展示图|笔记本电脑|手机外壳/i;

export function resolveNegativePromptForDomain(
  domain: VisualDomain,
  options: { forbidText?: boolean; allowDeviceMockup?: boolean } = {},
): string {
  const base = BASE_NEGATIVE_BY_DOMAIN[domain].filter((item) => {
    if (domain === "ui_page" && options.allowDeviceMockup) {
      return !/laptop|smartphone|hand holding|desk photography/i.test(item);
    }
    if (!options.forbidText && /^(?:text|typography|letters)$/i.test(item)) {
      return false;
    }
    return true;
  });
  return options.forbidText ? [...base, "words", "low quality"].join(", ") : [...base, "low quality"].join(", ");
}

export function detectVisualDomain(text: string, hint?: VisualDomain): VisualDomain {
  if (hint) return hint;
  const s = text.trim();
  if (DOMAIN_UI_RE.test(s)) return "ui_page";
  if (DOMAIN_3D_RE.test(s)) return "visual_3d";
  return "poster";
}

export function is3DIconOrCutoutRequest(text: string): boolean {
  return ICON_OR_CUTOUT_3D_RE.test(text);
}

export function isUiDeviceMockupRequest(text: string): boolean {
  return UI_MOCKUP_RE.test(text);
}

export function inferUiArchetype(text: string): UiArchetype {
  if (/bento|网格|功能特性/i.test(text)) return "bento_grid";
  if (/dashboard|仪表盘|后台|数据/i.test(text)) return "dashboard_card";
  if (/app|移动端|手机|卡片流|小程序/i.test(text)) return "mobile_feed";
  return "saas_hero";
}

export function infer3DProjection(text: string): CameraProjection3D | undefined {
  if (/等距|isometric|微缩/i.test(text)) return "isometric_45";
  if (/图标|icon|徽章|正视/i.test(text)) return "front_ortho";
  return undefined;
}

export function infer3DMaterial(text: string): MaterialPreset3D {
  if (/磨砂|玻璃|拟态|glass/i.test(text)) return "frosted_glass";
  if (/粘土|黏土|软萌|clay|盲盒/i.test(text)) return "matte_clay";
  if (/金属|拉丝|腕表|metal|铝/i.test(text)) return "anodized_metal";
  if (/充气|光泽|inflated/i.test(text)) return "inflated_glossy";
  return "ceramic_soft";
}

export function defaultSafeZoneForDomain(domain: VisualDomain): SafeZone {
  if (domain === "poster") return "auto";
  return "none";
}

const DIRECTION_PRESETS: Record<VisualDomain, VisualSpecDivergence[]> = {
  poster: [
    {
      directionId: "A",
      directionLabel: "极简棚拍",
      composition: "centered hero product composition, crisp silhouette, calm architectural breathing room",
      lighting: "clean studio softbox lighting with refined specular highlights and gentle contact shadow",
      environment: "minimalist matte architectural plinth with smooth tonal backdrop",
      styleMedium: "commercial editorial studio photography, 85mm lens, razor sharp detail",
    },
    {
      directionId: "B",
      directionLabel: "自然氛围",
      composition: "dynamic asymmetric editorial framing with natural foreground depth and off-center tension",
      lighting: "warm directional natural sunlight with organic dappled shadows and airy depth",
      environment: "authentic lifestyle setting with tactile natural textures and atmospheric motion",
      styleMedium: "high-craft lifestyle campaign photography, rich tonal latitude, filmic clarity",
    },
    {
      directionId: "C",
      directionLabel: "构成冲击",
      composition: "bold graphic geometric framing with strong figure-ground contrast and dramatic scale",
      lighting: "sculptural high-contrast rim light with vivid controlled color accents",
      environment: "abstract modernist geometric stage with layered translucent planes",
      styleMedium: "avant-garde art-directed visual composition, crisp gallery print aesthetic",
    },
  ],
  visual_3d: [
    {
      directionId: "A",
      directionLabel: "微距特写 3D",
      composition: "dramatic hero close-up 3D framing emphasizing tactile bevels and surface craft",
      lighting: "soft tri-point studio GI lighting with crisp specular rim highlights",
      environment: "refined studio cyclorama with subtle tonal depth",
      styleMedium: "Octane / Redshift commercial 3D studio render, ultra-clean edges",
    },
    {
      directionId: "B",
      directionLabel: "光影空间 3D",
      composition: "sculptural floating 3D centerpiece with dynamic camera angle and layered depth",
      lighting: "luminous rim light with delicate prismatic caustics and atmospheric bloom",
      environment: "immersive minimalist architectural space with soft light shafts",
      styleMedium: "editorial C4D glass & light study render, gallery-grade material fidelity",
    },
    {
      directionId: "C",
      directionLabel: "构成场景 3D",
      composition: "structured rhythmic 3D geometric arrangement with bold spatial perspective",
      lighting: "even crisp directional daylight revealing material grain and crisp shadows",
      environment: "minimal modernist stage with clean geometric planes",
      styleMedium: "designer tactile 3D art direction render, refined matte-satin contrast",
    },
  ],
  ui_page: [
    {
      directionId: "A",
      directionLabel: "极简留白界面",
      composition: "clean screen layout with high whitespace ratio and clear typographic scale",
      lighting: "crisp digital UI rendering with subtle hairline borders",
      environment: "pure digital canvas frame, restrained visual hierarchy",
      styleMedium: "modern Linear / Stripe grade product UI design direction, clean visual hierarchy",
    },
    {
      directionId: "B",
      directionLabel: "柔光卡片界面",
      composition: "modular card grid with soft elevation and cohesive rounded corners",
      lighting: "digital UI rendering with subtle diffused ambient glow inside hero card",
      environment: "clean surface contrast between canvas and elevated cards",
      styleMedium: "contemporary consumer product UI system, warm tactile depth and crisp spacing",
    },
    {
      directionId: "C",
      directionLabel: "高对比 Bento 界面",
      composition: "Bento Grid layout with bold focal tile and balanced supporting modules",
      lighting: "digital UI rendering with sharp contrast accents and clean surface separation",
      environment: "crisp pixel-aligned layout grid with unmistakable visual rhythm",
      styleMedium: "editorial tech brand web UI design system, unmistakable visual rhythm",
    },
  ],
};

export function buildThreeDirectionSpecs(input: {
  subject: string;
  domain?: VisualDomain;
  ir?: DesignIR;
  paletteColors?: string[];
  paletteMood?: string;
  safeZone?: SafeZone;
  aspectRatio?: VisualSpecLocks["aspectRatio"];
  cameraProjection?: CameraProjection3D;
  materialPreset?: MaterialPreset3D;
  backdropIsolation?: boolean;
  uiArchetype?: UiArchetype;
  uiSlotOnly?: boolean;
  allowDeviceMockup?: boolean;
}): VisualSpec[] {
  const domain = detectVisualDomain(input.subject, input.domain);
  const colors = input.paletteColors?.length
    ? input.paletteColors
    : input.ir?.palette?.colors ?? [];
  const paletteMood =
    input.paletteMood?.trim() ||
    (colors.length
      ? `${describePalette(colors).join(", ")} tonal palette`
      : "balanced editorial color harmony");

  const isIconCutout = domain === "visual_3d" && is3DIconOrCutoutRequest(input.subject);
  const cameraProjection =
    domain === "visual_3d"
      ? input.cameraProjection ?? infer3DProjection(input.subject)
      : undefined;
  const backdropIsolation =
    domain === "visual_3d"
      ? (input.backdropIsolation ?? isIconCutout)
      : undefined;
  const allowDeviceMockup =
    domain === "ui_page"
      ? (input.allowDeviceMockup ?? isUiDeviceMockupRequest(input.subject))
      : undefined;

  const baseNeg = [...BASE_NEGATIVE_BY_DOMAIN[domain]].filter((item) => {
    if (domain === "ui_page" && allowDeviceMockup) {
      return !/laptop|smartphone|hand holding|desk photography/i.test(item);
    }
    return true;
  });

  const locks: VisualSpecLocks = {
    domain,
    subject: input.subject.trim(),
    paletteMood,
    ...(colors.length ? { paletteHexes: colors } : {}),
    safeZone: input.safeZone ?? defaultSafeZoneForDomain(domain),
    aspectRatio: input.aspectRatio ?? (domain === "ui_page" ? "16:9" : domain === "visual_3d" ? "1:1" : "3:4"),
    negative: baseNeg,
    ...(domain === "visual_3d"
      ? {
          ...(cameraProjection ? { cameraProjection } : {}),
          materialPreset: input.materialPreset ?? infer3DMaterial(input.subject),
          backdropIsolation,
        }
      : {}),
    ...(domain === "ui_page"
      ? {
          uiArchetype: input.uiArchetype ?? inferUiArchetype(input.subject),
          uiSlotOnly: input.uiSlotOnly ?? false,
          allowDeviceMockup,
        }
      : {}),
  };

  // A product plinth can cause a model to invent merchandise in a concert scene.
  const eventScene = domain === "poster" &&
    /音乐节|演唱会|音乐会|现场演出|露天舞台|\b(?:music festival|concert|live performance|festival stage)\b/i.test(locks.subject);
  return DIRECTION_PRESETS[domain].map((divergence) => ({
    locks,
    divergence: eventScene && divergence.directionId !== "C" ? {
      ...divergence,
      directionLabel: divergence.directionId === "A" ? "舞台全景" : "现场视角",
      composition: divergence.directionId === "A"
        ? "wide establishing view of the stage, clear silhouette and restrained foreground"
        : "asymmetric audience-level view, performers framed by distant crowd silhouettes",
      lighting: "stage beams in atmospheric haze, matching the requested time of day and colors",
      environment: "live performance venue, only the specified scene and its surroundings",
      styleMedium: "cinematic live music photography",
    } : divergence,
  }));
}

export function compileVisualSpecPrompt(spec: VisualSpec): CompiledVisualPrompt {
  const { locks, divergence } = spec;
  const parts: string[] = [divergence.styleMedium, `Subject: ${locks.subject}`];

  if (locks.domain === "visual_3d") {
    if (locks.cameraProjection) parts.push(`Camera: ${CAMERA_3D_PROMPTS[locks.cameraProjection]}`);
    if (locks.materialPreset) parts.push(`Material: ${MATERIAL_3D_PROMPTS[locks.materialPreset]}`);
    if (locks.backdropIsolation) {
      parts.push("Backdrop: isolated on clean uncluttered solid studio background for easy cutout");
    }
  } else if (locks.domain === "ui_page") {
    if (locks.uiArchetype) parts.push(`UI Layout: ${UI_ARCHETYPE_PROMPTS[locks.uiArchetype]}`);
    parts.push(
      locks.uiSlotOnly
        ? "Generate ONLY the clean hero visual/illustration asset for the UI slot, no UI chrome and no text"
        : locks.allowDeviceMockup
          ? "Showcase the UI cleanly on the requested device mockup with crisp readable hierarchy and zero garbled text"
          : "Strictly flat 2D orthographic UI view (no tilted laptop or phone photos), clean abstract placeholder blocks instead of garbled tiny text",
    );
  }

  parts.push(`Composition: ${divergence.composition}, ${SAFE_ZONE_PROMPTS[locks.safeZone]}`);
  parts.push(`Environment: ${divergence.environment}`);
  parts.push(`Lighting: ${divergence.lighting}`);
  parts.push(`Color palette & mood: ${locks.paletteMood}`);

  if (locks.domain !== "ui_page" || locks.uiSlotOnly) {
    parts.push("Do not add any text, letters, watermarks, or logos anywhere in the image.");
  }

  const negativePrompt = [...new Set(locks.negative)].join(", ");

  const lockSummary = [
    locks.subject.slice(0, 20),
    locks.paletteMood.split(",")[0]?.trim(),
  ]
    .filter(Boolean)
    .join(" · ");

  return {
    prompt: parts.join(". "),
    negativePrompt,
    intentBanner: `锁定：${lockSummary} ｜ 发散：${divergence.directionLabel}`,
  };
}
