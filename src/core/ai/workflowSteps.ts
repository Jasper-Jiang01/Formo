import { z } from "zod";
import { connection, type Kind } from "../../features/exploration/graph.ts";

// These indices are local to one proposal. Zero is the exploration. Each subsequent
// step can only address outputs that already exist in this same, bounded graph.
const source = z.number().int().min(0).max(5);
const step = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("edit"), from: source }),
  z.strictObject({ kind: z.literal("mutation"), from: source }),
  z.strictObject({
    kind: z.literal("material"),
    from: source,
    preset: z.enum(["chrome", "gold", "glass", "ceramic", "plush", "wood"]),
  }),
  z.strictObject({
    kind: z.literal("mockup"),
    from: source,
    direction: z.number().int().min(1).max(12).optional(),
    scene: z.enum([
      "lightbox",
      "street_wall",
      "tote_bag",
      "magazine",
      "phone_screen",
      "coffee_cup",
    ]),
  }),
  z.strictObject({ kind: z.literal("mix"), from: z.array(source).min(2).max(4) }),
]);
export type WorkflowStep = z.infer<typeof step>;

const list = z.array(step).max(6);

// Some providers number only reusable outputs, excluding terminal previews.
// Both conventions agree on 0. Resolve 1 only when there is a single possible
// intermediate and the ordinary step index would point to a terminal preview.
function normalizePreviewSources(raw: unknown) {
  const result = list.safeParse(raw);
  if (!result.success) return raw;
  const steps = result.data;
  if (steps[0]?.kind !== "mockup") return steps;
  const producers = steps.filter((s) => s.kind !== "mockup");
  if (producers.length !== 1) return steps;
  const index = steps.indexOf(producers[0]!);
  return steps.map((item, i) =>
    item.kind === "mockup" && item.from === 1 && i > index ? { ...item, from: index + 1 } : item,
  );
}

export function followSelection(text: string, steps: WorkflowStep[]) {
  const goal = text.replace(/[「“"【][^」”"】]*[」”"】]/g, "");
  if (
    !/(?:选定|选好|挑选|选出|挑出|选|挑)\s*(?:其中)?[一1](?:版|稿|张|个方向|个方案)|\b(?:choose|pick|select) one\b/i.test(
      goal,
    )
  )
    return steps;
  const [first] = steps;
  if (
    first?.kind !== "mockup" ||
    !steps.every((s) => s.kind === "mockup" && s.from === 0 && s.scene === first.scene)
  )
    return steps;
  return [{ kind: "mockup" as const, from: 0, scene: first.scene }];
}

export const workflowSteps = z
  .preprocess(normalizePreviewSources, list)
  .superRefine((steps, ctx) => {
    const nodes: { id: number; kind: Kind }[] = [{ id: 0, kind: "generate" }];
    const edges: { from: number; to: number }[] = [];
    const seen = new Set<string>();
    steps.forEach((item, index) => {
      const to = index + 1;
      const key = JSON.stringify(
        item.kind === "mix"
          ? { ...item, from: [...item.from].sort() }
          : item.kind === "mockup"
            ? [item.kind, item.from, item.scene, item.direction ?? 1]
            : item,
      );
      const reject = () =>
        ctx.addIssue({
          code: "custom",
          path: [index],
          message: "步骤重复、顺序错误或节点不能相连",
        });
      if (seen.has(key)) return reject();
      seen.add(key);
      nodes.push({ id: to, kind: item.kind });
      for (const from of Array.isArray(item.from) ? item.from : [item.from]) {
        const check = connection(nodes, edges, from, to);
        if (from >= to || check.error || check.replace) return reject();
        edges.push({ from, to });
      }
    });
  });

export const workflowGuide = [
  "你是画布编排 Agent。接受关键词、短语、多语言和完整需求。先理解最终交付物、需要保留的主体、要借用的特征和交付顺序，再选择必要的输入、探索与后续操作。不要按单个关键词机械加节点。",
  '没有提供图片，且只有抽象评价、优化/修改意见、情绪形容或指代前文，无法知道要设计什么具体主体或成品时，必须只返回 {"workflow":{"clarify":"goal"}}（不要附带 mode、slots、missing 等计划字段，也不要假设存在一张待上传原稿或默认做三个方向）。',
  "探索已经完成所有输入融合、主体保留、借色、借光影和画风转换。仅用图片创作、重绘或换背景时 steps=[]，不附加精修。仅当用户明确要求单独的精修工序才加 edit。",
  "优先遵守用户给定的主体、图片分工、交付顺序与禁用项。只为会实际使用的独立操作加节点。一个目标有多个载体时应复用上游作品并分支，先加工再应用则串联。禁止把画面中出现的物体误当成样机、把风格描述误当成加工要求。",
  '系统自动创建需求→探索。slots 描述探索上游，steps 描述探索之后的有向图。无需后处理时 steps=[]。简单纯文字创作允许只用探索。已给出目标的简短关键词可以直接规划。若完全缺少创作对象或目标，返回 {"workflow":{"clarify":"goal"}}。无法支持的交付物返回 clarify=unsupported。',
  "主图和整体参考直连探索。traits.palette 会从图中独立提取色板，traits 的其他特征建立拆解节点，仅将指定维度连入探索。参考图的材质特征和对完成稿换材质是不同操作。没有上传但后续必须由用户提供的图片位用 missing 数组声明，格式同 slots。slots 与 missing 合计至多4张。可选图片位加 optional:true。不要重复索要已上传的图片。",
  "steps 最多6项。from 只能引用本次计划的先前输出，0表示探索，第一步输出编号1，依次递增。并行分支复用同一个来源，串行则指向上一步。不得返回画布 ID、坐标、代码、工具调用或费用。仅搭建，用户决定何时运行。",
  '步骤格式严格限定为精修 {"kind":"edit","from":0}，出变体 {"kind":"mutation","from":0}，材质转换 {"kind":"material","from":0,"preset":"glass"}，实景样机 {"kind":"mockup","from":0,"scene":"tote_bag"}，混搭独立作品 {"kind":"mix","from":[1,2]}。mix 输入为2至4个不同输出。mockup 为终点，精修不能接精修。不要重复步骤。',
  "材质 preset 只可选 chrome 银色金属、gold 金、glass 玻璃、ceramic 陶瓷、plush 绒毛、wood 木。场景 scene 只可选 lightbox 灯箱、street_wall 海报墙、tote_bag 手提袋、magazine 杂志、phone_screen 手机屏幕、coffee_cup 咖啡杯。只有明确要求应用展示或加工时才添加这些步骤。",
  '例如先精修图案，再分别展示在两种周边上，steps=[{"kind":"edit","from":0},{"kind":"mockup","from":1,"scene":"coffee_cup"},{"kind":"mockup","from":1,"scene":"tote_bag"}]。同一主体的多种画风使用同一个探索的多个方向，不要为每种风格都加材质转换。',
  '未指定方向、选定后展示时省略 direction，让样机跟随当前选择。用户要求每个方向分别展示时，逐个创建直接连接探索的样机，direction 从1到 count，只有 from=0 的样机可指定。例如两稿分别上灯箱，steps=[{"kind":"mockup","from":0,"scene":"lightbox","direction":1},{"kind":"mockup","from":0,"scene":"lightbox","direction":2}]。超出6步时请追问。',
];
