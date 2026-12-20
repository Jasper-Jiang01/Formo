import type { CanvasNode } from "./types.ts";
import { isPageRedesignRequest, type EditScope } from "./imageTask.ts";
import { hasDefaultDimensions, type ImageInput } from "./references.ts";

// Each image request runs independently. Give it a complete composition instead
// of asking the model to differentiate itself from siblings it cannot see.
const scenes = [
  {
    name: "近景聚焦",
    backgroundName: "极简渐层",
    rationale: "正面近景突出主体，留出完整轮廓，装饰集中在边缘。",
    framing:
      "Eye-level frontal close view. Center the intact group at 75–82% of frame width, with a clear margin on all sides.",
    set: "A seamless, horizon-free backdrop with soft tonal falloff and just a few tiny accents near the outer edges. No visible floor or foreground clutter.",
  },
  {
    name: "纵深叙事",
    backgroundName: "空间纵深",
    rationale: "拉远镜头，利用前景、引导线和远景构建有纵深的场景。",
    framing:
      "Wide establishing shot. Put the intact group at the lower-right third, about 42–50% of frame width. Keep ample space above and to the left.",
    set: "Build a deep miniature world. A near foreground element enters from the lower left, a diagonal path recedes across a textured ground plane to a distant horizon. Use atmospheric perspective and grounded shadows.",
  },
  {
    name: "斜向动势",
    backgroundName: "弧线环绕",
    rationale: "用斜向轨迹和前后错落的装饰，形成轻盈的悬浮构图。",
    framing:
      "Asymmetric medium view. Place the upright group just above and left of center, 58–64% of frame width. Leave open space diagonally opposite.",
    set: "A weightless, floorless space with a sweeping S-curve of abstract accents from bottom left to top right. Vary their scale dramatically, from a large cropped edge shape to tiny distant marks. Keep faces and silhouettes unobstructed.",
  },
  {
    name: "框景留白",
    backgroundName: "框景留白",
    rationale: "利用近处框景和大面积留白，衬托远处主体。",
    framing: "Distant, symmetric long shot. Center the group at 35–40% of frame width.",
    set: "Frame the view through a large softly defocused opening. Surround the focal plane with broad negative space and one long diagonal cast shadow.",
  },
];

interface SceneInputs {
  isVisual: boolean;
  img?: string;
  count: number;
  instruction: string;
  scope: EditScope;
  isModel3dSource: boolean;
  planRefs: ImageInput[];
  dnaInstruction?: string;
  pal?: CanvasNode;
}

export function sceneDirection(input: SceneInputs, gen: CanvasNode, slot: number) {
  const { img, instruction, scope, planRefs } = input;
  if (
    !input.isVisual ||
    !img ||
    input.count < 2 ||
    input.isModel3dSource ||
    (gen.exploreDimension ?? "smart") !== "smart" ||
    gen.divergence === "faithful" ||
    gen.frameMode === "extend" ||
    gen.imageTask === "style" ||
    gen.branchBase ||
    input.dnaInstruction ||
    input.pal?.colors?.length ||
    isPageRedesignRequest(instruction) ||
    (scope !== "both" && scope !== "background") ||
    /只改|仅改|只换|仅换|精修|修复|修图|抠图|改色|换色|重绘材质|换材质|材质迁移|风格迁移|(?:改|换|变|转)成.{0,8}(?:风格|材质|质感)|图标|(?:固定|锁定|保留|保持|沿用|照搬|不改).{0,6}(?:构图|机位|景别|取景|背景|位置)|参考.{0,6}构图|(?:构图|机位|景别|取景|位置|背景)(?:不变|不动|固定)|\b(?:logo|icon|retouch|recolor|framing|composition)\b/i.test(
      instruction,
    )
  )
    return;
  // Respect an explicitly borrowed composition, including typed wires.
  if (
    planRefs.some(
      (r) => r.image !== img && r.dimensions?.includes("composition") && !hasDefaultDimensions(r),
    )
  )
    return;
  const scene = scenes[slot % scenes.length]!;
  return {
    name: scope === "background" ? scene.backgroundName : scene.name,
    rationale:
      scope === "background" ? "固定主体与取景，仅变化背景空间与装饰层次。" : scene.rationale,
    prompt: [
      "Produce ONE finished image for this request, even when the brief mentions multiple options. No panels, contact sheets or repeated subjects.",
      "Image 1 alone defines the entire subject group. Preserve exact count, each identity, face and expression, silhouette, proportions, distinctive colors, material, markings, relative order and pose unless explicitly changed in the brief. Never merge, duplicate, crop or obscure a subject.",
      "Follow explicit user constraints first. Apply this staging to the remaining free space:",
      scope === "background"
        ? "Lock the foreground at its original position and scale. Only change the setting."
        : scene.framing,
      scene.set,
      gen.divergence === "bold"
        ? "Exaggerate the spatial contrast of the setting while leaving subject identity intact."
        : "",
    ]
      .filter(Boolean)
      .join("\n"),
  };
}
