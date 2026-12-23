import type { MaterialId } from "./material.ts";
import type { WorkflowPlan, WorkflowSlot } from "./workflowPlan.ts";

// Match neighbouring, explicitly enumerated treatments. A lone style or a compound
// like “3D 贴纸” is a single look, not a request for separate outputs.
const treatment =
  /(?:\b3d\b|三维|立体|扁平(?:化)?|贴纸|厚涂|绘本|剪影|水彩|水墨|油画|版画|线稿|线描|像素|黏土|粘土|毛毡|毛绒|剪纸|手绘|素描|写实|赛博朋克|卡通|动漫|漫画|国潮|极简|复古|矢量|涂鸦|波普|蒸汽朋克|低多边形|日系|美式|新中式|黑白|蜡笔|彩铅|\b(?:flat|sticker|watercolor|pixel art|sketch)\b)(?:插画|渲染|卡通)?(?:风格|风|版)?/gi;
const joiner = /^\s*(?:[、，,／/；;]|以及|与|和|及|\band\b|\+)\s*$/i;
export function namedStyles(text: string, proposed?: string[]) {
  const raw = text.replace(/[「“"【][^」”"】]*[」”"】]/g, (s) => " ".repeat(s.length));
  if (
    /^(?:怎么|如何|请问|[#/])|[?？]|[吗呢]$|不要.{0,6}(?:风|样式)|混合风|融合成|混搭|同一张|重试/.test(
      raw,
    )
  )
    return [];
  const matches = [...raw.matchAll(treatment)];
  for (let i = 0; i < matches.length - 1; i++) {
    const first = matches[i]!;
    const before = raw.slice(0, first.index);
    if (/(?:不要|排除|避免|不含|不需要|不用|去掉|拒绝)[^。；;]*$/.test(before)) continue;
    const group = [first[0]];
    let end = first.index! + first[0].length;
    for (const next of matches.slice(i + 1)) {
      if (!joiner.test(raw.slice(end, next.index))) break;
      group.push(next[0]);
      end = next.index! + next[0].length;
    }
    if (
      group.length < 2 ||
      (group.length < 3 &&
        !/画风|风格|风[，、。]|风$|各(?:种|款|一)|不同|多种|分[别成]|各出|方向|版本|\bstyles?\b/i.test(
          raw,
        ))
    )
      continue;
    const names = [
      ...new Set(group.map((label) => label.replace(/^3d/i, "3D").replace(/风格$|风$|版$/, ""))),
    ];
    if (names.length > 1) return names;
  }
  // A model can name a less common treatment only if the user actually listed it.
  if (
    proposed &&
    proposed.length >= 2 &&
    new Set(proposed).size === proposed.length &&
    /画风|风格|分别|各一|不同|多种|方向|版本|\bstyles?\b/i.test(raw)
  ) {
    let offset = 0;
    for (const word of proposed) {
      const start = raw.indexOf(word, offset);
      if (
        start < 0 ||
        !/^[\p{L}\d -]{1,16}$/u.test(word) ||
        (offset && !joiner.test(raw.slice(offset, start).replace(/^风格?/, "")))
      )
        return [];
      offset = start + word.length;
    }
    return proposed;
  }
  return [];
}

export function requestedMaterial(text: string): MaterialId | undefined {
  const raw = text.replace(/[「“"【][^」”"】]*[」”"】]/g, "");
  if (/[?？]|[吗呢]$|不要|不用|无需|避免|不换|不改|如何|怎么|参考.{0,5}材质/.test(raw)) return;
  const match = raw.match(
    /(?:换成|换为|改成|变成|转成|转换为|替换为|试试|换个|换上|换材质[：:]?|材质(?:改为|用|为|选))[透明磨砂镜面光滑拉丝的\s]{0,5}(玻璃|冰玻璃|金属|铬金属|液态银|黄金|拉丝金|陶瓷|青瓷|毛绒|绒毛|木纹|木质|胡桃木)(?:质感|材质|效果|表面|[，。！\s]|$)/,
  );
  if (!match) return;
  if (/玻璃/.test(match[1]!)) return "glass";
  if (/瓷/.test(match[1]!)) return "ceramic";
  if (/绒/.test(match[1]!)) return "plush";
  if (/木/.test(match[1]!)) return "wood";
  if (/黄金|拉丝金$/.test(match[1]!)) return "gold";
  return "chrome";
}

export function styleInstruction(text: string, names: string[], slot: number, version: number) {
  const name = names[slot]!;
  // Preserve subject details and unrelated constraints, e.g. a plush toy in a watercolour series.
  let goal = text;
  for (const sibling of names) {
    if (sibling === name) continue;
    const token = sibling.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const literal = /^[a-z0-9 ]+$/i.test(token) ? "\\b" + token + "\\b" : token;
    goal = goal.replace(new RegExp(literal + "(?:风格|风|版)?", "gi"), "");
  }
  goal = goal
    .replace(/[、，,；;／/]{2,}/g, "，")
    .replace(/各种风格|不同风格|多种风格/g, "指定风格");
  return [
    goal,
    "本方向只画一幅「" +
      name +
      "」风格的作品。保持同一主体的形象特征，按指定风格重新表现，不要拼贴或混合其他画风。",
    version > 1 ? "在此画风内变化细节，第 " + version + " 次尝试。" : "",
  ]
    .filter(Boolean)
    .join("\n");
}

export function completeStylePlan(
  plan: WorkflowPlan,
  text: string,
  provided: number,
  main?: number | null,
): WorkflowPlan {
  if (plan.mode !== "visual") return plan;
  const styles = namedStyles(text, plan.styles);
  const material = !plan.steps?.length ? requestedMaterial(text) : undefined;
  if (!styles.length) return material ? { ...plan, material } : plan;

  const slots: WorkflowSlot[] = plan.slots.map((s, i) => ({
    ...s,
    ...(i >= provided &&
      !s.dimensions.length &&
      s.optional == null &&
      !/保留原图|我(?:会|将)?(?:提供|上传|给你)|以原图|基于主图/.test(text) && { optional: true }),
  }));
  const count = plan.count ?? styles.length;
  const result: WorkflowPlan = {
    ...plan,
    material,
    axis: plan.axis ? "style" : undefined,
    styles,
    slots,
    count,
  };
  if (
    main === null ||
    /纯文生图|只用文字|不要主图|不(?:需要|用|要)(?:上传)?(?:任何)?图片/.test(text)
  )
    return result;
  if (!slots.some((s) => s.main) && slots.length < 4) {
    slots.push({
      index: slots.length + 1,
      main: true,
      reference: false,
      dimensions: [],
      optional: !/保留原图|我(?:会|将)?(?:提供|上传|给你)|以原图|基于主图/.test(text),
    });
  }
  if (/不(?:需要|用|要)参考图/.test(text)) return result;
  const used = new Set<number>();
  for (const slot of slots) {
    if (
      !slot.reference ||
      slot.styleIndex == null ||
      slot.styleIndex >= styles.length ||
      used.has(slot.styleIndex)
    ) {
      delete slot.styleIndex;
    } else used.add(slot.styleIndex);
  }
  for (const [index] of styles.slice(0, count).entries()) {
    if (slots.length >= 4) break;
    if (used.has(index)) continue;
    slots.push({
      index: slots.length + 1,
      main: false,
      reference: true,
      dimensions: [],
      optional: true,
      styleIndex: index,
    });
  }
  return result;
}
