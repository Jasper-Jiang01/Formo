import type { CanvasNode, DirectionItem, DnaDimension, VisualTarget } from "./types.ts";
import type { LayerKey } from "./posterSvg.ts";
import { describeHexColor, describePalette, SWATCH_SCOPE } from "./paletteSwatch.ts";
import {
  resolveProductPolicy,
  type ProductProtectionMode,
} from "./productProtection.ts";
import {
  buildThreeDirectionSpecs,
  compileVisualSpecPrompt,
  detectVisualDomain,
  isUiDeviceMockupRequest,
} from "./visualSpec.ts";

export type TaskChoice = "auto" | "edit" | "visual" | "style" | "poster";
export type EditScope = "subject" | "background" | "region" | "both";
export interface EditSession {
  sourceId: number;
  directionId?: string;
  /** Optional planned edit node ID to write refined results back in place instead of spawning an orphan copy. */
  targetNodeId?: number;
  image: string;
  name: string;
  instruction: string;
  scope: EditScope;
}

export const noText =
  /(?:别|没有|无需|不(?:要|需要|用|许|准|允许)?)(?:再|额外)?(?:加上?|添加|增加|出现|生成|有|带|叠加|显示|放|写)?(?:任何|新的?|多余的?)?(?:文案|文字|字|标题|字幕|水印)|禁止(?:新增|加|添加)?(?:文字|字)|(?:别|不要|无需|不需要)(?:做|生成|添加|加)?(?:海报|排版|字样|字|水印)|只要(?:图|画面)|无字|无文字|纯图|纯视觉|去(?:掉|除)?(?:图上)?(?:文字|字)|no\s+(?:new\s+)?text|without\s+text/i;

// 1. 版式 / 营销海报意图（含明确文字/排版物料词）
const poster =
  /海报|排版|画布底色|邀请函|宣传单|报名卡|活动卡|宣传页|封面排版|标题|副标题|文案|按钮|角标|传单|易拉宝|横幅文案|\b(?:slogan|poster|typography|flyer)\b/i;

// 2. 风格探索 / 风格迁移意图
const styleTransfer =
  /风格探索|风格迁移|换个风格|换风格|多种风格|不同风格|风格化|转成.{0,6}风|变成.{0,6}风|改成.{0,6}风|(?:赛博朋克|水彩|油画|像素风|国风|水墨|日漫|二次元|黏土|毛毡|盲盒|皮克斯|吉卜力|蒸汽波|胶片感|浮雕风|拟物风|低多边形|线稿风|cyberpunk|watercolor|pixel\s*art|clay\s*style|ghibli)/i;

// 3. 画面编辑六大动作族（增 / 删 / 换 / 调 / 镜头构图 / 主体保护）
const editAdd =
  /(?:画面|图中?|背景|前景|人物|角色|场景|旁边|背后|身后|周围|角落|天空|地面|手里|头上|身上)(?:里|中|上)?[^，,。；;\n]{0,8}(?:增加|添加|加上|加入|画上|补上|放[上一]|多[一几]|出现|点缀|种[上一]|配[上一])|(?:增加|添加|加上|画上|补上|放[上一]|戴上|穿上|手里拿)(?:一|几|两|些|个|棵|只|朵|片|把|座|条|张|束|顶|件|副|双)|\b(?:add|insert|place|put)\s+(?:a|an|some|the)\b/i;

const editRemove =
  /去[掉除字背]|删[掉除]|抹掉|移除|消除|擦掉|清空|抠图|抠出|透明背景|背景.{0,3}透明|不要背景|去除背景|去路人|去杂物|\b(?:remove|erase|delete|cutout)\b/i;

const editReplace =
  /换[背景色掉个]|换成|改成|改为|变成|变为|改[色下]|替换|换衣服|换穿搭|换发型|换表情|换姿势|换材质|换环境|换场景|换季节|换天气|(?:改成|换成|变成)(?:白天|夜晚|黄昏|夜景|雨天|雪天|晴天|春天|秋天|冬天)|\b(?:replace|swap|recolor)\b/i;

const editRetouch =
  /修图|改图|修复|修改|美化|精修|调整|调亮|提亮|亮一点|暗一点|调暗|变亮|变暗|增亮|加亮|亮度|明暗|饱和|对比度|色温|暖一点|冷一点|通透|锐化|磨皮|降噪|调色|改动|重绘|光影|打光|逆光|柔光|景深|虚化|高清|扩图|补全|\b(?:edit|brighten|darken|retouch|enhance|upscale|outpaint)\b/i;

const editCameraOrPose =
  /(?:镜头|视角|构图)?(?:拉远|拉近|特写|半身|全身|俯拍|仰拍|侧脸|正脸|转身|微笑|眨眼|举手|奔跑|坐着|站着|移到左边|移到右边|居[中左右])|\b(?:close-?up|wide\s+shot|zoom\s+(?:in|out))\b/i;

const editPreserve =
  /只改|仅改|仅主体|仅背景|只动|保留原图|保留主体|保留人物|保留背景|锁定背景|不变|不动|\bkeep\b.{0,16}\b(?:unchanged|same|background|subject)\b/i;

const modify = new RegExp(
  [editRemove.source, editReplace.source, editRetouch.source, editPreserve.source].join("|"),
  "i",
);

// 4. 从零纯视觉生图意图
const imageCreation =
  /生成(?:一|.*(?:图片|图像|插画|照片|图标|壁纸|头像|角色|立绘|场景|贴纸|表情包|商品图|产品图))|出一张图|文生图|画一|绘制一|图标|插画|照片|摄影|壁纸|主视觉|头像|立绘|贴纸|表情包|静物|商品图|产品图|徽章|三维|渲染|建模|潮玩|手办|公仔|\b(?:icon|logo|3d|illustration|photograph|avatar|wallpaper|character|sticker|3d\s*render)\b/i;

export type IntentCategory =
  | "poster"
  | "style_transfer"
  | "visual_edit_add"
  | "visual_edit_remove"
  | "visual_edit_replace"
  | "visual_edit_retouch"
  | "visual_edit_camera"
  | "visual_edit_preserve"
  | "visual_generate";

export interface ClassifiedIntent {
  task: Exclude<TaskChoice, "auto">;
  category: IntentCategory;
}

// Quoted copy and protected layers describe content to preserve, never a target color/layer.
function withoutQuotes(text: string) {
  return text.replace(/[「“"【][^」”"】]*[」”"】]/g, "");
}
function withoutProtectedLayers(text: string) {
  return text
    .replace(
      /(?:保留|保持|锁定|别改|别动|不(?:要|用)?(?:改动?|修改|动|换|改变))\s*(?:原有的?|原来的?|现有的?|原)?(?:海报的?)?(?:副标题|标题|按钮|角标|文案|画布底色|海报底色|海报背景色)(?:的?颜色)?/g,
      "",
    )
    .replace(
      /(?:副标题|标题|按钮|角标|文案|画布底色|海报底色|海报背景色)(?:的?颜色)?\s*(?:保持不变|保持原样|不变|不动|别动|别改|不(?:要|用)?(?:改动?|修改|换|改变))/g,
      "",
    );
}

export function classifyUserIntent(text: string, singleImage = false): ClassifiedIntent {
  const phrase = text.trim();
  const unquoted = withoutQuotes(phrase);
  const action = withoutProtectedLayers(unquoted);

  if (/(?:仅|只)(?:改|动|调整|修改)(?:图片|主图|主体|背景|产品)/.test(action)) {
    return { task: "edit", category: "visual_edit_preserve" };
  }
  if (action !== unquoted && !explicitLayer(action)) {
    return { task: "edit", category: "visual_edit_preserve" };
  }
  if (
    /(?:海报|原图|图片)(?:里|中|上)的?/.test(action) &&
    modify.test(action) &&
    !explicitLayer(action)
  ) {
    return { task: "edit", category: "visual_edit_retouch" };
  }
  if (
    !noText.test(phrase) &&
    poster.test(action) &&
    !/(?:不要|不做|无需|别做)(?:生成)?海报/.test(phrase)
  ) {
    return { task: "poster", category: "poster" };
  }
  if (styleTransfer.test(phrase)) {
    return { task: "style", category: "style_transfer" };
  }
  if (editRemove.test(phrase)) {
    return { task: "edit", category: "visual_edit_remove" };
  }
  if (
    /(?:生成|画|绘制|创建|新建)(?:一|几|两|[0-9])/.test(phrase) &&
    imageCreation.test(phrase) &&
    !/原图|保留|不变|只改/.test(phrase)
  ) {
    return { task: "visual", category: "visual_generate" };
  }
  if (editAdd.test(action) && !poster.test(action)) {
    return { task: "edit", category: "visual_edit_add" };
  }
  if (editCameraOrPose.test(action) && !poster.test(action)) {
    return { task: "edit", category: "visual_edit_camera" };
  }
  if (editReplace.test(phrase)) {
    return { task: "edit", category: "visual_edit_replace" };
  }
  if (editRetouch.test(phrase)) {
    return { task: "edit", category: "visual_edit_retouch" };
  }
  if (editPreserve.test(phrase)) {
    return { task: "edit", category: "visual_edit_preserve" };
  }
  if (singleImage && !/从零|重新生成|文生图/.test(phrase)) {
    return { task: "edit", category: "visual_edit_retouch" };
  }
  if (noText.test(phrase) || imageCreation.test(phrase)) {
    return { task: "visual", category: "visual_generate" };
  }
  return { task: "poster", category: "poster" };
}

export function isAmbiguousIntent(text: string): boolean {
  const phrase = text.trim();
  if (!phrase) return false;
  const unquoted = withoutQuotes(phrase);
  const action = withoutProtectedLayers(unquoted);
  if (action !== unquoted) return false;
  return !(
    noText.test(phrase) ||
    poster.test(action) ||
    styleTransfer.test(phrase) ||
    editAdd.test(action) ||
    editRemove.test(phrase) ||
    editReplace.test(phrase) ||
    editRetouch.test(phrase) ||
    editCameraOrPose.test(action) ||
    editPreserve.test(phrase) ||
    imageCreation.test(phrase)
  );
}

export function resolveTask(
  text: string,
  choice: TaskChoice = "auto",
  singleImage = false,
): Exclude<TaskChoice, "auto"> {
  const phrase = text.trim();
  if (choice !== "auto") return choice === "poster" && noText.test(phrase) ? "visual" : choice;
  return classifyUserIntent(phrase, singleImage).task;
}
export const splitActions = (text: string) =>
  text
    .split(/[，,。！!;；\n]|(?:然后|但是|并且|只需|同时|并(?=提|降|增|减|调|改|保|别|不))/)
    .map((t) => t.trim())
    .filter(Boolean);

const preservePrefix =
  /(?:保留|保持|锁定|别(?:改|动|碰|变)|不(?:要|用)?(?:改动?|修改|动|碰|换|改变|变更)).{0,5}$/;
const preserveSuffix =
  /^.{0,6}(?:不动|不变|照旧|不要变|别变|别碰|保持|原样|原来一样|之前一样|不要动|不要改|别动|别改|不调整|不修改|不做任何修改|不做改动)/;
export function protectedIn(clause: string, target: RegExp) {
  const match = target.exec(clause);
  if (!match) return false;
  return (
    preservePrefix.test(clause.slice(0, match.index)) ||
    preserveSuffix.test(clause.slice(match.index + match[0].length))
  );
}
export const cutoutRequest = (text: string) =>
  !/(?:不要|别|无需)(?:抠图|去背|透明)/.test(text) &&
  /抠图|抠出|去背|去[除掉]背景|移除背景|透明背景|背景.{0,4}透明|remove (?:the )?background/i.test(
    text,
  );
export function inferScope(text: string): EditScope {
  if (cutoutRequest(text)) return "background";
  const clauses = splitActions(text);
  const keepBackground = clauses.some(
    (clause) => protectedIn(clause, /背景|底色|环境/) || /keep (?:the )?background/i.test(clause),
  );
  const keepSubject = clauses.some((clause) => protectedIn(clause, /主体|前景|人物|产品/));
  if (keepBackground && keepSubject) return "region";
  if (keepBackground) return "subject";
  if (keepSubject) return "background";
  if (
    /整图|全图|整体|全局|(?:这张图|这幅图|这张照片|整张照片|原图)(?:改成|变成|换成|转成|修改为)/.test(
      text,
    )
  )
    return "both";
  if (/背景|底色|天空|\bbackground\b/i.test(text)) return "background";
  if (/整[幅张]/.test(text)) return "both";
  if (/主体|前景|图标|产品|人物|\b(?:logo|icon|subject)\b/i.test(text)) return "subject";
  if (/(?:只|仅)(?:调亮|调暗|提亮|增亮|加亮|调整|提高|降低|修改|改变)/.test(text)) return "region";
  const object = text
    .match(
      /(?:把|将|给)([^，,。；;\n]{1,16}?)(?:调亮|调暗|提亮|增亮|加亮|变亮|变暗|调色|提高|降低)/,
    )?.[1]
    ?.trim();
  if (object && !/^(?:这张|这幅|该|整张|整幅)?(?:原?图|图片|图像|照片|画面)$/.test(object))
    return "region";
  if (isPageRedesignRequest(text) && !/局部|选区|擦掉|移除|抠图|去背|只改背景|仅改背景/.test(text))
    return "both";
  if (
    /局部|选区|擦掉|移除|去[掉除]|换成|改成|变成|改为|重绘|替换|改色|磨皮|修复|只改|仅改|\b(?:replace|remove)\b/i.test(
      text,
    )
  )
    return "region";
  return "both";
}
export function needsVisual(text: string) {
  return noText.test(text) || resolveTask(text) !== "poster";
}
export function explicitLayer(input: string): LayerKey | undefined {
  const text = withoutProtectedLayers(withoutQuotes(input));
  if (/副标题|时间地点/.test(text)) return "sub";
  if (/标题/.test(text)) return "title";
  if (/按钮/.test(text)) return "cta";
  if (/角标/.test(text)) return "badge";
  if (/画布底色|海报底色|海报背景色/.test(text) && inferScope(text) !== "subject") return "bg";
}
export function requestedColor(text: string) {
  const clauses = splitActions(withoutQuotes(text)).filter(
    (c) => !/(?:不要|不用|别|禁止)(?:改|换|变)|颜色保持不变/.test(c),
  );
  const compoundColors: Record<string, string> = {
    珊瑚红: "#FF6B5B",
    天蓝: "#38BDF8",
    深蓝: "#1D4ED8",
    湖蓝: "#06B6D4",
    荧光绿: "#A3E635",
    薄荷绿: "#34D399",
    金黄: "#F59E0B",
    米白: "#FFF3DE",
    奶白: "#FAF8F5",
    炭黑: "#18181B",
    玫红: "#EC4899",
    薰衣草紫: "#C4B5FD",
    月夜紫: "#6247EF",
  };
  const colors: Record<string, string> = {
    橙: "#FF7749",
    橘: "#FF7749",
    紫: "#8B74FF",
    蓝: "#3B82F6",
    青: "#14B8A6",
    绿: "#10B981",
    红: "#EF4444",
    粉: "#F472B6",
    黄: "#FACC15",
    白: "#FFFFFF",
    黑: "#111217",
  };
  const compoundPattern = Object.keys(compoundColors).join("|");
  const destRegex = new RegExp(
    `(?:改成|变成|变为|改为|换成|调成|换为|换到|变到|设为|改|换|变|用|涂成|为|→|->)\\s*(#[\\da-f]{6}\\b|${compoundPattern}|[橙橘紫蓝青绿红粉黄白黑]色?)`,
    "i",
  );
  const tailRegex = new RegExp(`(${compoundPattern}|[橙橘紫蓝青绿红粉黄白黑]色?)$`);
  const value = (token: string) =>
    token.startsWith("#") ? token : (compoundColors[token] ?? colors[token[0]!]);
  // Give a destination priority over the description of the original object.
  for (const clause of clauses) {
    const hit = clause.match(destRegex);
    if (hit) return value(hit[1]!);
  }
  for (const clause of clauses) {
    if (/保持|不变|不动|别碰|保留|锁定|不要修改|调亮|亮度|提亮|对比|饱和/.test(clause)) continue;
    const token = clause.match(/#[\da-f]{6}\b/i)?.[0] ?? clause.match(tailRegex)?.[1];
    if (token) return value(token);
  }
}
export function editSource(node: CanvasNode, directionId?: string) {
  if (node.disabled) return;
  if (directionId) return node.directions?.find((d) => d.id === directionId)?.artwork.image;
  return node.kind === "asset"
    ? node.image
    : node.kind === "edit"
      ? node.artwork?.image
      : undefined;
}
export function pickUpstreamDirection(
  upstreamGen: CanvasNode,
  preferredLabel?: string,
): DirectionItem | undefined {
  const dirs = upstreamGen.directions;
  if (!dirs?.length) return undefined;
  if (preferredLabel) {
    const exact = dirs.find((d) => d.label === preferredLabel);
    if (exact) return exact;
  }
  return dirs.find((d) => Boolean(d.artwork?.image)) ?? dirs[0];
}
export function mainAsset(upstream: CanvasNode[], gen?: CanvasNode) {
  const assets = upstream.filter((n) => n.kind === "asset" && n.image && !n.disabled);
  const edits = upstream.filter((n) => (n.kind === "edit" || n.kind === "model3d" || n.kind === "mix") && (n.artwork?.image || n.image) && !n.disabled);
  const genMains = upstream.flatMap((n): CanvasNode[] => {
    if (n.kind !== "generate" || n.disabled) return [];
    const picked = pickUpstreamDirection(n, gen?.upstreamDirectionLabel);
    if (!picked?.artwork?.image) return [];
    return [
      {
        ...n,
        name: `${n.name || `探索 #${n.id}`} · ${picked.label}`,
        image: picked.artwork.image,
        artwork: picked.artwork,
      },
    ];
  });
  const drafts = assets.filter((n) => n.role === "已有原稿");
  const mains = drafts.length
    ? [...drafts, ...edits, ...genMains]
    : [...assets.filter((n) => n.role === "作为主图"), ...edits, ...genMains];
  return mains.length === 1 ? mains[0] : undefined;
}
export function editScope(text: string, target?: VisualTarget): EditScope {
  const scope = inferScope(text);
  if (scope === "subject" || scope === "background") return scope;
  return target === "subject" || target === "background" ? target : scope;
}
function cleanVisualClause(value: string) {
  if (
    /(?:写上|添加|加上|放上|印上).{0,5}(?:字|标语|标识)|(?:标题|按钮|角标|文案)(?:写|是|为|用|[：:])|报名卡|活动卡|(?:\d{1,2})\s*(?:月|点|[:：]\d{2})/.test(
      value,
    ) &&
    !noText.test(value)
  )
    return "";
  return value
    .replace(/(?:无|不带|不含|不要|没有)(?:任何)?(?:文字|字|文案|标题)的/g, "")
    .replace(/(?:宣传)?海报|(?:宣传)?传单|邀请函|宣传页|易拉宝|排版|poster|typography/gi, "")
    .trim();
}
export function visualPlan(gen: CanvasNode, brief: CanvasNode | undefined, upstream: CanvasNode[]) {
  const main = mainAsset(upstream, gen);
  const explicit = gen.imageTask === "style" || gen.imageTask === "visual";
  const note = gen.note?.trim() || "";
  const hasLockedFacts = Boolean(
    brief?.lockedFacts && Object.values(brief.lockedFacts).some((v) => v?.trim()),
  );
  const oldPoster =
    hasLockedFacts || poster.test(brief?.title || "") || poster.test(brief?.text || "");
  const related = !(note && oldPoster && note !== brief?.text);
  const input = [note, ...(related ? [brief?.text, brief?.title] : [])];
  const editText = !explicit && input.find((t) => t && resolveTask(t) === "edit");
  const targeted = gen.visualTarget === "subject" || gen.visualTarget === "background";
  const visualText = [related ? brief?.text : "", note]
    .flatMap((v) => splitActions(v || ""))
    .map(cleanVisualClause)
    .filter(Boolean);
  const title = !note && !hasLockedFacts ? cleanVisualClause(brief?.title || "") : "";
  const instruction =
    [...new Set(visualText)].join("\n") || title || (main ? "保持原图主体，探索无字画面" : "");
  const scope: EditScope =
    editText || targeted ? editScope(editText || note, gen.visualTarget) : "both";
  // A moodboard or a borrowed dimension describes a style, not an edit target.
  const requiresSource = Boolean(
    editText ||
      targeted ||
      gen.frameMode === "extend" ||
      gen.imageTask === "style" ||
      (!explicit && input.some((t) => t && /风格迁移|换个?风格|(?:改|变|转)成.{0,6}风/.test(t))) ||
      upstream.some(
        (n) =>
          !n.disabled &&
          ((n.kind === "asset" && (n.role === "已有原稿" || n.role === "作为主图")) ||
            ((n.kind === "edit" || n.kind === "model3d" || n.kind === "mix") && Boolean(n.artwork?.image || n.image)) ||
            (n.kind === "generate" && Boolean(pickUpstreamDirection(n, gen.upstreamDirectionLabel)?.artwork?.image))),
      ),
  );
  return {
    scope,
    main,
    requiresSource,
    instruction,
    edit: !!editText || targeted,
    editPrompt: editText || gen.note || "",
  };
}
// User constraints are applied at the final image boundary. For edits, never pass
// planner prose through to the image model, even if it claims to match the target.
export function treatments(
  count: number,
  proposals?: { visualTreatment?: import("./posterSvg.ts").VisualTreatment }[] | null,
) {
  const available = new Set(["clean", "glass", "matte", "duotone"] as const);
  return Array.from({ length: count }, (_, i) => {
    const pick = proposals?.[i]?.visualTreatment;
    const key = pick && available.has(pick) ? pick : [...available][0]!;
    available.delete(key);
    return key;
  });
}
export function visualRequest(
  text: string,
  variant: number,
  treatment?: string,
  version = 1,
  options?: {
    dimension?: string;
    divergence?: string;
    scope?: EditScope;
    paletteLocked?: boolean;
    dnaDimensions?: DnaDimension[];
    isModel3dSource?: boolean;
    breedDirective?: string;
  },
) {
  if (isPageRedesignRequest(text)) {
    const isStructureChange = isPageStructureChangeRequest(text);
    const uiTreatments: Record<string, string> = {
      clean: "Clean minimal surfaces, generous whitespace, subtle dividers, and crisp visual hierarchy.",
      glass: "Soft translucent header gradient, light glassmorphic accents, and gentle card elevation.",
      matte: "Soft tinted neutral surfaces, restrained tag pills, and calm editorial spacing.",
      duotone: "Unified two-tone accent hierarchy with refined primary CTA buttons and balanced contrast.",
    };
    const uiFocus = isStructureChange
      ? [
          "Restructure into a clean modular card grid with a compact hero header and clear section separation.",
          "Reorganize into an editorial top-to-bottom flow with a highlighted feature block and structured list cards.",
          "Reframe with a streamlined banner header, simplified category tabs, and airy two-column product cards.",
          "Rebuild hierarchy with a prominent floating summary card, cleaner navigation bar, and high-contrast action layout.",
        ]
      : [
          "Emphasize fresh top-banner atmosphere and clean white list cards.",
          "Emphasize cohesive color system across header, tabs, tags, and action buttons.",
          "Emphasize airy spacing, softer rounded corners, and restrained visual noise.",
          "Emphasize refined typography weight contrast and calm card hierarchy.",
        ];
    const style =
      treatment && Object.hasOwn(uiTreatments, treatment)
        ? uiTreatments[treatment]
        : Object.values(uiTreatments)[variant % 4];
    return [
      text,
      "Redesign emphasis: " + style,
      uiFocus[variant % 4],
      version > 1 ? "Alternative redesign pass " + version + "." : "",
    ]
      .filter(Boolean)
      .join("\n");
  }
  const treatments: Record<string, string> = {
    clean: "Faithful subject fidelity with clean studio lighting, crisp edges, and balanced natural tonal range.",
    glass: "Expressive directional rim lighting, luminous translucent highlights, and atmospheric depth of field.",
    matte: "Tactile matte surface finish, soft diffused shading, rich midtones, and clear figure-ground separation.",
    duotone: "Two-tone editorial color contrast, dramatic ambient mood lighting, and memorable high-impact styling.",
  };
  const style =
    treatment && Object.hasOwn(treatments, treatment)
      ? treatments[treatment]
      : Object.values(treatments)[variant % 4];
  const dimensionFocus: Record<string, string[]> = {
    style: [
      "Direction A: Clean, faithful visual translation that stays closest to the source identity.",
      "Direction B: Polished dimensional rendering with luminous rim light and modern studio finish.",
      "Direction C: Distinct artistic stylization with rich tactile brushwork or sculpted material feel.",
      "Direction D: Experimental high-contrast aesthetic with bold mood and silhouette emphasis.",
    ],
    composition: [
      "Direction A: Balanced centered framing with clean breathing room around the subject.",
      "Direction B: Dynamic slight-angle perspective with stronger foreground-background depth.",
      "Direction C: Intimate closer crop emphasizing key subject details and focal expression.",
      "Direction D: Wide atmospheric framing with generous negative space and environmental storytelling.",
    ],
    palette: [
      "Direction A: Harmonious natural palette balance with restrained, clean accents.",
      "Direction B: Luminous high-key color temperature with airy highlights.",
      "Direction C: Rich muted midtones with sophisticated editorial color harmony.",
      "Direction D: Bold complementary accent contrast with dramatic tonal depth.",
    ],
    texture: [
      "Direction A: Crisp smooth surface finish with refined micro-detail.",
      "Direction B: Glossy, translucent, or ceramic specular highlights with soft reflections.",
      "Direction C: Tactile matte, clay, or fine-grain paper texture with soft light roll-off.",
      "Direction D: Sculpted high-relief material contrast combining matte and metallic accents.",
    ],
    concept: [
      "Direction A: Grounded, approachable everyday setting that highlights the subject naturally.",
      "Direction B: Dreamy luminous atmosphere with subtle environmental storytelling cues.",
      "Direction C: Stylized miniature or editorial art-direction world with cohesive props.",
      "Direction D: High-drama cinematic mood with bold visual metaphor and lighting contrast.",
    ],
    smart: [
      "Direction A: Faithful, polished refinement keeping strong continuity with the primary subject.",
      "Direction B: Elevated lighting and depth-of-field direction with luminous highlights and richer atmosphere.",
      "Direction C: Distinct tactile material and color-harmony interpretation with clear visual separation from A and B.",
      "Direction D: Bold atmospheric reinterpretation with strong tonal contrast and spatial drama.",
      "Direction E: Airy minimalist studio framing with sculptural soft shadows and refined negative space.",
      "Direction F: Intimate editorial close-up mood with rich specular accents and layered ambient depth.",
    ],
  };
  const backgroundFocus = options?.paletteLocked
    ? [
        "Direction A (New Background): Replace the original background with a clean, airy architectural/studio environment dominated by the target palette's lighter and accent tones with soft directional light.",
        "Direction B (New Background): Replace the original background with a layered, luminous gradient and translucent atmospheric studio backdrop strictly graded in the target palette's dominant and highlight hues.",
        "Direction C (New Background): Replace the original background with a deep editorial moody backdrop built from the target palette's darkest base tones, crisp accent rim lighting, and tactile surfaces.",
        "Direction D (New Background): Replace the original background with a bold sculptural geometric backdrop with strong spatial depth and cohesive color grading strictly constrained to the target palette.",
        "Direction E (New Background): Replace the original background with a soft frosted-glass and refractive acrylic plinth scene bathed in gentle target-palette caustics.",
        "Direction F (New Background): Replace the original background with a high-contrast gallery pedestal and dramatic curved architectural shadows strictly within the target palette.",
      ]
    : [
        "Direction A (New Background): Replace the original background with a clean, bright architectural/studio environment and soft natural directional light.",
        "Direction B (New Background): Replace the original background with a warm, atmospheric natural/outdoor lifestyle scene with soft bokeh depth.",
        "Direction C (New Background): Replace the original background with a rich editorial moody backdrop featuring dramatic rim lighting and tactile surfaces.",
        "Direction D (New Background): Replace the original background with a bold stylized environmental backdrop with strong spatial depth and cohesive color grading.",
        "Direction E (New Background): Replace the original background with a serene sunlit architectural courtyard with crisp geometric shadows and airy depth.",
        "Direction F (New Background): Replace the original background with a tactile gallery still-life set featuring frosted glass panels and directional rim light.",
      ];
  const model3dFocus = [
    "Direction A (Commercial Studio Material Render): Fully materialize the 3D clay form into refined physical materials (such as brushed anodized metal, satin matte ceramic, smoked glass, or sculpted wood harmonized with the palette/mood) resting naturally on a matching studio plinth with grounded contact shadows, subtle specular highlights, and realistic global illumination.",
    "Direction B (Luminous Atmospheric Editorial Render): Transform the 3D clay object into an expressive translucent, iridescent, or polished metallic sculptural material bathed in dramatic directional rim light, volumetric ambient glow, and physically grounded reflections inspired by the moodboard's atmosphere.",
    "Direction C (Tactile High-Craft Chiaroscuro Render): Re-render the 3D clay object in rich tactile natural materials (carved stone, velvet-matte composite, hammered metal, or frosted crystal) inside a moody editorial architectural set with sculptural light-and-shadow contrast and shallow depth of field.",
    "Direction D (Avant-Garde Gallery Object Render): Reimagine the 3D clay silhouette in bold dual-material contrast (matte mineral body + glossy metallic accents) within a minimalist gallery space with crisp directional architectural shadows.",
  ];
  const dimKey = options?.dimension && Object.hasOwn(dimensionFocus, options.dimension)
    ? options.dimension
    : "smart";
  const focus = options?.isModel3dSource
    ? model3dFocus
    : options?.scope === "background"
      ? backgroundFocus
      : dimensionFocus[dimKey]!;
  const divergenceHint =
    options?.divergence === "faithful"
      ? "Keep divergence subtle and highly faithful to the original subject and references."
      : options?.divergence === "bold"
        ? "Push visual contrast and creative distinction boldly across directions while preserving core subject identity."
        : "Make this direction clearly distinguishable in lighting, surface finish, or atmosphere from sibling directions.";
  // Generic treatments and retry lights can directly contradict a wired trait.
  if (options?.dnaDimensions?.length) {
    return [
      text,
      options.breedDirective,
      `Direction ${variant + 1}, take ${version}. Keep the supplied DNA constraints fixed across all variations. Vary only unconstrained details.`,
      `Exploration focus: ${dimKey}. Divergence: ${options.divergence ?? "balanced"}.`,
    ].filter(Boolean).join("\n");
  }
  const variation = [
    "Soft frontal illumination.",
    "Diffused side lighting.",
    "Subtle backlight.",
    "Low-key ambient light.",
  ];
  return [
    text,
    options?.breedDirective ?? "",
    "Only when consistent with the requested style and protected areas: " + style,
    options?.breedDirective ? "" : focus[variant % focus.length],
    options?.breedDirective ? "" : divergenceHint,
    version > 1 ? "New take " + version + ". " + variation[(version - 1) % 4] : "",
  ]
    .filter(Boolean)
    .join("\n");
}
export function isPageRedesignRequest(text: string): boolean {
  return (
    /(?:页面|界面|网页|落地页|首页|详情页|列表页|改版|\bUI\b|app\s*页)/i.test(text) &&
    !noText.test(text)
  );
}

export function isPageStructureChangeRequest(text: string): boolean {
  return (
    isPageRedesignRequest(text) &&
    /(?:页面结构|布局|排版|构图|信息架构|骨架|版式|结构|重排|重构|改结构|换结构|layout|structure|wireframe)/i.test(
      text,
    ) &&
    !/(?:保留|保持|不变|不动|不要改|别改).{0,6}(?:页面结构|布局|结构)/.test(text)
  );
}

export interface ImageStyleContext {
  dnaDimensions?: DnaDimension[];
  /** Staging instructions for a single smart exploration slot. */
  scenePrompt?: string;
  styleRefCount?: number;
  styleRefScopes?: string[];
  paletteName?: string;
  paletteColors?: string[];
  paletteAccent?: string;
  paletteOverride?: boolean;
  moodTags?: string[];
  styleStrength?: string;
  styleDna?: string;
  multiImageSupported?: boolean;
  isModel3dSource?: boolean;
  /** Enforce strict real-product physical identity & packaging lock */
  protectProductSubject?: boolean;
}

export function isProductSubjectProtectionActive(
  text: string,
  options?: {
    subjectProtection?: boolean;
    productProtectionMode?: ProductProtectionMode;
    productMaskVersion?: string;
    scope?: EditScope;
    assetName?: string;
    assetRole?: string;
    isModel3dSource?: boolean;
  },
): boolean {
  const policy = resolveProductPolicy({
    mainAsset: {
      name: options?.assetName,
      role: options?.assetRole,
      subjectProtection: options?.subjectProtection,
      productProtectionMode: options?.productProtectionMode,
      productMaskVersion: options?.productMaskVersion,
      isModel3d: options?.isModel3dSource,
    },
    instruction: text,
    scope: options?.scope,
    task: "explore",
  });
  return policy.protectProductSubject;
}

export function buildPosterHeroPrompt(params: {
  visualDnaInstruction?: string;
  title: string;
  sub?: string;
  idea?: string;
  concept?: string;
  paletteName?: string;
  paletteColors?: string[];
  moodTags?: string[];
  layout: "hero" | "ticket" | "split" | "grid";
  variantIndex: number;
}): string {
  const layoutSpaceHint: Record<"hero" | "ticket" | "split" | "grid", string> = {
    hero: "Compose with generous clean negative space in the lower third for editorial poster typography.",
    ticket: "Compose as a crisp horizontal focal centerpiece with balanced margins and clean studio framing.",
    split: "Compose with the main visual subject framed cleanly off-center so adjacent editorial typography breathes naturally.",
    grid: "Compose as a refined geometric editorial still-life with structured negative space and clean framing.",
  };
  const colorDesc = params.paletteColors?.length
    ? `Harmonize scene lighting and backdrop tones with palette: ${describePalette(params.paletteColors).join(", ")} (${params.paletteColors.slice(0, 4).join(", ")}).`
    : "";
  const moodDesc = params.moodTags?.length
    ? `Visual mood & lighting keywords: ${params.moodTags.slice(0, 5).join(", ")}.`
    : "";
  return [
    `Create a high-craft, gallery-grade editorial hero photograph or key visual for the theme "${params.title || params.idea || "modern design"}"${params.concept ? ` (${params.concept})` : ""}.`,
    params.idea ? `Creative direction: ${params.idea}.` : "",
    layoutSpaceHint[params.layout],
    colorDesc,
    moodDesc,
    params.visualDnaInstruction,
    `Visual direction variation ${params.variantIndex + 1}.`,
    "STRICT RULE: Pure photography / key visual ONLY. Do NOT include any text, letters, numbers, logos, labels, buttons, watermarks, or poster typography.",
  ]
    .filter(Boolean)
    .join(" ");
}

interface ParsedRefDimensions {
  palette: boolean;
  composition: boolean;
  texture: boolean;
  mood: boolean;
}

function parseRefDimensions(scopeText: string): ParsedRefDimensions {
  return {
    palette: /配色|颜色|色彩|\b(?:color|palette)\b/i.test(scopeText),
    composition: /构图|\b(?:composition|pose|framing|layout)\b/i.test(scopeText),
    texture: /质感|材质|纹理|笔触|\b(?:texture|material|rendering)\b/i.test(scopeText),
    mood: /情绪|氛围|光影|\b(?:mood|atmosphere|lighting)\b/i.test(scopeText),
  };
}

const explicitTextureIntent =
  /质感|材质|纹理|笔触|渲染风格|风格.{0,6}(?:和|与|跟)?情绪[板版]|(?:和|与|跟)情绪[板版].{0,4}一致|\b3d\b|黏土|粘土|盲盒|插画风|手绘风|油画风|水彩风|像素风/i;

function describeSingleReference(
  refLabel: string,
  scopeText: string,
  forceTexture = false,
  isModel3d = false,
): string {
  if (scopeText === SWATCH_SCOPE) {
    return `[COLOR SWATCH CARD from ${refLabel}]: ${refLabel} is a pure color palette swatch card (NOT a scene or layout). Strictly re-grade Image 1's ambient lighting, backdrop, surfaces, shadows, and accents to match the exact hues and tonal balance shown in ${refLabel}, completely replacing any conflicting original color cast. Do NOT copy ${refLabel}'s rectangular color bars.`;
  }
  const parsed = parseRefDimensions(scopeText);
  const dims: ParsedRefDimensions = forceTexture || isModel3d ? { ...parsed, texture: true } : parsed;
  const parts: string[] = [];
  const keepFromSource: string[] = [];

  if (isModel3d) {
    parts.push(
      `[3D MATERIAL & WORLD REFERENCE from ${refLabel}]: Extract ${refLabel}'s color palette, surface materials, lighting temperature, specular reflections, and atmospheric mood to FULLY RENDER both the 3D clay object's physical body and a cohesive, physically grounded 3D environment with realistic contact shadows and global illumination. NEVER paste the raw white clay object as a cutout onto ${refLabel}'s original photo, and NEVER copy ${refLabel}'s concrete backdrop objects (such as moons, mountains, people, or landscapes) as a flat wallpaper behind an unshaded white model.`,
    );
    return parts.join(" ");
  }

  if (dims.composition) {
    parts.push(
      `[COMPOSITION from ${refLabel}]: Re-stage Image 1's subject directly into ${refLabel}'s camera angle, perspective, body pose, subject scale, foreground-to-background depth, and spatial framing. Do NOT keep Image 1's original static pose or framing, and do NOT copy ${refLabel}'s original character.`,
    );
  } else {
    keepFromSource.push("composition and pose");
  }

  if (dims.texture) {
    parts.push(
      `[TEXTURE & MATERIAL from ${refLabel}]: Completely re-render Image 1's subject and environment in ${refLabel}'s exact rendering medium, surface material, shading finish, bevel/volume styling, specularity, and tactile brushwork (e.g., fully transform photographic glass/surfaces into ${refLabel}'s stylized 3D/clay/illustrated material world). Do NOT keep Image 1's original photographic material and do NOT just paste flat stickers or eyes onto a realistic photo.`,
    );
  } else {
    keepFromSource.push("rendering medium and surface texture");
  }

  if (dims.mood) {
    parts.push(
      `[MOOD & LIGHTING from ${refLabel}]: Transfer ${refLabel}'s lighting direction, color temperature, tonal contrast, atmospheric depth, and emotional ambience onto Image 1.`,
    );
  } else {
    keepFromSource.push("lighting mood");
  }

  if (dims.palette) {
    parts.push(
      `[COLOR PALETTE from ${refLabel}]: Remap Image 1's color scheme, dominant hue balance, and accent tones to harmonize with ${refLabel}.`,
    );
  } else {
    keepFromSource.push("original color palette");
  }

  if (!parts.length) {
    return `${refLabel} is a general visual style reference (${scopeText || "style"}). Transfer its visual aesthetic onto Image 1 while keeping Image 1's subject recognizable.`;
  }

  const antiLeak = ` NEVER copy concrete objects, props, characters, mascots, stickers, UI windows, color swatch cards, hex labels, or scene elements from ${refLabel}; only extract its abstract visual attributes.`;
  const isolation =
    keepFromSource.length > 0
      ? ` Strict isolation: ONLY borrow the specified dimension(s) from ${refLabel}; keep Image 1's own ${keepFromSource.join(", ")} and subject identity.${antiLeak}`
      : ` Keep Image 1's recognizable subject identity while applying the borrowed dimensions from ${refLabel}.${antiLeak}`;
  return parts.join(" ") + isolation;
}

export function imageInstruction(
  text: string,
  scope: EditScope,
  hasSource: boolean,
  variant?: number,
  styleContext?: ImageStyleContext,
) {
  const scene = styleContext?.scenePrompt;
  const isModel3d = Boolean(styleContext?.isModel3dSource && hasSource);
  const isPage = !isModel3d && isPageRedesignRequest(text);
  const isStructureChange = !isModel3d && isPageStructureChangeRequest(text);
  const hasStyleRefs = (styleContext?.styleRefCount ?? 0) > 0;
  const perRefScopes = styleContext?.styleRefScopes ?? [];
  const hasNonSwatchStyleRefs =
    hasStyleRefs &&
    (perRefScopes.length === 0 || perRefScopes.some((s) => s !== SWATCH_SCOPE));
  const scopesText = perRefScopes.filter(Boolean).join("; ");
  const allDims = parseRefDimensions(scopesText);
  const forceTextureTransfer = hasNonSwatchStyleRefs && !isPage && (explicitTextureIntent.test(text) || isModel3d);
  const wantsTextureTransfer = hasNonSwatchStyleRefs && !isPage && (allDims.texture || forceTextureTransfer);
  const compositionDna = styleContext?.dnaDimensions?.includes("composition");
  const wantsComposition = !isModel3d && !isPage && (compositionDna || (hasNonSwatchStyleRefs && allDims.composition));
  const paletteOnlyFromRef =
    !isModel3d &&
    !hasNonSwatchStyleRefs &&
    !styleContext?.dnaDimensions?.some((dim) => dim !== "palette") &&
    !scene &&
    hasSource &&
    !isPage &&
    scope !== "background" &&
    scope !== "region" &&
    Boolean(styleContext?.paletteColors?.length);

  const hasLockedPalette = Boolean(
    styleContext?.paletteOverride && styleContext?.paletteColors?.length,
  );
  const area = isModel3d
    ? "CRITICAL — 3D CLAY-TO-RENDER MATERIALIZATION: Image 1 is ONLY an untextured grey/white 3D clay proxy mesh defining the exact 3D silhouette, proportions, and camera angle. COMPLETELY REPLACE the raw flat white/grey clay material and plain neutral viewport background with photorealistic physical materials, realistic surface micro-texture, specular reflections, ambient occlusion, and grounded contact shadows inside a cohesive lit environment inspired by the references and palette. NEVER leave the object as flat white clay and NEVER paste it as a cutout collage."
    : wantsComposition && hasSource && !scene
      ? compositionDna
        ? "Recompose Image 1's subject using the specified Composition DNA, keeping the subject identity intact."
        : "Recompose Image 1's subject into the composition, camera perspective, pose, and spatial framing of the composition reference."
      : paletteOnlyFromRef
        ? "Recolor Image 1 using the target color palette while preserving Image 1's original composition, pose, and rendering style."
        : {
            background: hasLockedPalette
              ? "REPLACE THE BACKGROUND ONLY USING THE TARGET PALETTE: Completely remove and replace the entire original background/environment of Image 1 with a brand-new background strictly colored by the target palette hues. Keep all foreground subjects (silhouette, identity, pose, and original surface material/color) strictly unchanged, with natural relighting and edge blending."
              : "REPLACE THE BACKGROUND ONLY: Completely remove and replace the entire original background/environment of Image 1 with a brand-new background matching the request. Keep all foreground subjects (silhouette, identity, pose, and surface details) strictly unchanged, with natural relighting and edge blending.",
            subject: "Modify the foreground subject only. Keep the entire background unchanged.",
            region: "Only modify the specified region. Preserve all other details.",
            both: scene ? "Stage the original subjects of Image 1 in the requested scene." : hasSource
              ? isStructureChange
                ? "Restructure the page layout and redesign the visual style of Image 1 according to the requested structure and references."
                : isPage || hasStyleRefs
                  ? "Redesign the visual style of Image 1 according to the requested style and references."
                  : "Apply only the requested change to the supplied image."
              : "Create the requested image.",
          }[scope];

  const styleLines: string[] = [];
  if (hasSource && !isPage && !isModel3d && scope === "both") {
    styleLines.push(
      "Keep the same subjects, count, identities and distinguishing features from Image 1 unless explicitly asked to change them. Render one finished scene, never a palette chart, color grid or hex labels.",
    );
  }
  if (hasStyleRefs && styleContext?.multiImageSupported && hasSource) {
    const refCount = styleContext.styleRefCount!;
    const refRange = refCount === 1 ? "Image 2" : `Images 2-${refCount + 1}`;
    if (isStructureChange) {
      styleLines.push(
        `Image 1 is the source page providing the core business content, products, and copy. ${refRange} ${refCount === 1 ? "is the" : "are the"} moodboard layout and style reference${refCount === 1 ? "" : "s"}${scopesText ? ` (${scopesText})` : ""}. Reorganize Image 1's page structure, section hierarchy, card grid/list layout, navigation arrangement, and visual style to follow ${refRange}.`,
      );
    } else if (isPage) {
      styleLines.push(
        `Image 1 is the source to redesign. ${refRange} ${refCount === 1 ? "is the" : "are the"} moodboard style reference${refCount === 1 ? "" : "s"}${scopesText ? ` (${scopesText})` : ""}. Transfer the visual style, color system, surface materials, card styling, and overall aesthetic from ${refRange} onto Image 1.`,
      );
    } else {
      styleLines.push(
        isModel3d
          ? "Image 1 is ONLY an untextured 3D clay geometry/camera blueprint (its white/grey clay surface and plain neutral viewport background MUST be 100% replaced with real rendered materials and lighting). Each additional reference image defines the target visual world:"
          : "Image 1 is the primary subject/source image. Each additional reference image has a dedicated role:",
      );
      for (let i = 0; i < refCount; i++) {
        const refLabel = `Image ${i + 2}`;
        const refScope = perRefScopes[i] ?? "";
        if (scene && refScope !== SWATCH_SCOPE) {
          const dims = parseRefDimensions(refScope);
          const cues = [
            dims.palette && "environmental palette",
            dims.mood && "lighting and atmosphere",
            dims.texture && "surface texture of the surroundings",
          ].filter(Boolean).join(", ");
          styleLines.push(
            `${refLabel} is a style reference only. Borrow its ${cues || "visual mood"} for the setting and reinterpret any requested decorative motifs. Never copy its focal objects, characters, props, text or framing. Keep Image 1's own subject colors and materials.`,
          );
        } else {
          styleLines.push(describeSingleReference(refLabel, refScope, forceTextureTransfer, isModel3d));
        }
      }
    }
  }
  if (styleContext?.styleDna?.trim()) {
    styleLines.push(
      `Extracted moodboard visual DNA (transfer these aesthetics ONLY; do NOT copy moodboard text, titles, or products): ${styleContext.styleDna.trim()}`,
    );
  }
  if (styleContext?.paletteColors?.length) {
    const names = describePalette(styleContext.paletteColors);
    const accentDesc = styleContext.paletteAccent
      ? ` Primary accent: ${styleContext.paletteAccent} (${describeHexColor(styleContext.paletteAccent)}).`
      : "";
    const strictRule = styleContext.paletteOverride
      ? scope === "background"
        ? " MANDATORY COLOR LOCK: The entire new background, ambient lighting, shadows, and surface accents MUST strictly use these target palette hues (do NOT introduce unrelated conflicting hues or off-palette warm/green/orange scenery), while preserving the foreground subject's own material and color."
        : " MANDATORY COLOR LOCK: Strictly anchor the image's dominant backdrop, ambient lighting, and accents to these exact palette hues; do NOT introduce conflicting off-palette color casts."
      : " Apply these hues cleanly as the primary/accent palette.";
    styleLines.push(
      `[COLOR PALETTE INPUT]${styleContext.paletteName ? ` (${styleContext.paletteName})` : ""}: ${styleContext.paletteColors.slice(0, 6).join(", ")}${names.length ? ` — ${names.join(", ")}` : ""}.${accentDesc}${strictRule}`,
    );
  }
  if (styleContext?.moodTags?.length) {
    styleLines.push(
      `[MOOD KEYWORDS]: ${styleContext.moodTags.slice(0, 6).join(", ")}${styleContext.styleStrength ? ` (reference strength: ${styleContext.styleStrength})` : ""}.`,
    );
  }

  const detectedDomain = isPage ? "ui_page" : detectVisualDomain(text);
  const domainGuardrailLines: string[] = [];
  if (
    hasSource &&
    !isPage &&
    !isModel3d &&
    styleContext?.protectProductSubject &&
    (!wantsTextureTransfer || scene)
  ) {
    domainGuardrailLines.push(
      "[PRODUCT SUBJECT LOCK]: Treat the real product in Image 1 as an immutable physical object. Strictly preserve its exact 3D silhouette, proportions, container/bottle geometry, cap/nozzle shape, material finish, and original printed label or brand mark. NEVER warp, redraw, substitute, or hallucinate altered packaging, logos, or text onto the product — only modify the surrounding environment, props, shadows, and natural contact lighting.",
    );
  }
  if (detectedDomain === "visual_3d" && !hasSource) {
    const spec3d = buildThreeDirectionSpecs({
      subject: text.trim(),
      domain: "visual_3d",
      paletteColors: styleContext?.paletteColors,
    })[Math.min(2, Math.max(0, variant ?? 0))]!;
    const compiled3d = compileVisualSpecPrompt(spec3d);
    const cameraLine = compiled3d.prompt.match(/Camera:[^.]+/)?.[0];
    const materialLine = compiled3d.prompt.match(/Material:[^.]+/)?.[0];
    if (cameraLine) domainGuardrailLines.push(`[3D CAMERA LOCK]: ${cameraLine}.`);
    if (materialLine) domainGuardrailLines.push(`[3D MATERIAL]: ${materialLine}.`);
    if (spec3d.locks.backdropIsolation) {
      domainGuardrailLines.push(
        "[3D BACKDROP]: Isolated on a clean uncluttered solid studio background for easy cutout.",
      );
    }
  } else if (detectedDomain === "ui_page" && !isUiDeviceMockupRequest(text)) {
    domainGuardrailLines.push(
      "[UI VIEW LOCK]: Strictly flat 2D orthographic UI view (NEVER a tilted laptop, phone mockup, or desk photo). Maintain crisp pixel-aligned grid hierarchy and clean spacing.",
    );
  } else if (!hasSource && !isPage) {
    domainGuardrailLines.push(
      "[BREATHING ROOM]: Maintain intentional negative space and clean figure-ground separation so typography can overlay comfortably without crowding or washing out the subject.",
    );
  }

  return [
    area,
    text.trim(),
    ...styleLines,
    ...domainGuardrailLines,
    variant === undefined ? "" : "Visual variation " + (variant + 1) + ".",
    scene || (hasSource
      ? isModel3d
        ? "Strictly lock Image 1's 3D silhouette, proportions, and camera perspective, while 100% replacing the raw clay surface and plain neutral viewport backdrop with photorealistic physical materials, realistic global illumination, specular reflections, and grounded contact shadows."
        : isStructureChange
        ? "Actively reorganize the page layout, section order, and component arrangement to match the requested structure, while keeping Image 1's real product/content information and readable interface copy."
        : isPage
          ? "Keep the core page layout hierarchy, product/content structure, and readable interface copy from Image 1 while thoroughly restyling its colors, cards, buttons, and visual language."
          : compositionDna
            ? "Adapt framing, subject placement and negative space to the specified composition. Preserve aspect ratio."
          : wantsTextureTransfer && wantsComposition
            ? "Keep Image 1's recognizable core subject identity while completely re-rendering its surface material, texture, shading medium, and spatial framing to match the style reference. Preserve aspect ratio."
            : wantsTextureTransfer
              ? "Preserve framing, aspect ratio, geometry and recognizable subject silhouette while thoroughly transforming its surface material, texture, and artistic rendering medium to fully match the reference style."
              : wantsComposition
                ? "Keep Image 1's subject identity and key traits while actively adopting the composition reference's camera angle, perspective, pose, and framing. Preserve aspect ratio."
                : scope === "background"
                  ? "Preserve the foreground subject's exact framing, scale, geometry, and identity while completely replacing the entire background with a new environment."
                  : "Preserve framing, aspect ratio, geometry, identity and all unrelated details."
      : ""),
    isPage
      ? "Do not add watermarks or unrelated decorative text. Keep all existing UI elements crisp and well-aligned."
      : "Do not add any text, letters, numbers, captions, typography, signs or UI." +
        (hasSource && !isModel3d
          ? " Never invent or hallucinate brand names or fake labels on blank or unlabeled surfaces of Image 1; keep blank surfaces completely clean and unprinted."
          : "") +
        " No poster layout. " +
        area,
  ]
    .filter(Boolean)
    .join("\n");
}
