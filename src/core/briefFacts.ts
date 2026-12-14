import type { CanvasNode, LockedFacts } from "./types.ts";

// Pull only facts the user actually wrote. Unknown fields stay empty; never invent years or places.
const stop = "[^，,。；;！!？?\\n「」“”\"【】]";
const field = (labels: string) =>
  new RegExp(
    `(?:${labels})\\s*(?:为|是|叫|写|写成|写上|用|改为|[：:])\\s*(?:[「“"【](.+?)[」”"】]|(${stop}{1,24}))`,
  );

const clip = (value?: string) => value?.trim().replace(/^[「“"【]|[」”"】]$/g, "").trim() || undefined;

export function extractBriefFacts(text: string): LockedFacts {
  const facts: LockedFacts = {};
  const sub = text.match(field("副标题"));
  const title = text.replace(/副标题/g, "").match(field("主标题|标题|活动名称?|名称|主题"));
  const cta = text.match(field("按钮(?:文案)?"));
  const badge = text.match(field("角标"));
  facts.title = clip(title?.[1] ?? title?.[2]);
  facts.cta = clip(cta?.[1] ?? cta?.[2]);
  facts.badge = clip(badge?.[1] ?? badge?.[2]);
  facts.sub = clip(sub?.[1] ?? sub?.[2]);
  if (!facts.sub) {
    const date = text.match(
      /\d{1,2}\s*月\s*\d{1,2}\s*[日号](?:\s*(?:周.|星期.))?(?:\s*\d{1,2}\s*[:：]\s*\d{2})?/,
    )?.[0];
    const place =
      text.match(/地点\s*(?:为|是|在|[：:])\s*([^，,。；;\n]{2,14})/)?.[1] ??
      text.match(/(?:^|[\s，,。·])在\s*([^，,。；;\n在]{2,12}?)(?:集合|举行|举办|开展)/)?.[1] ??
      text.match(/[·•]\s*([^，,。；;\n·•]{2,12}?)(?:集合|举行|举办)/)?.[1];
    const parts = [date?.replace(/\s+/g, " "), clip(place)].filter(Boolean);
    if (parts.length) facts.sub = parts.join(" · ");
  }
  if (!facts.title) {
    const quoted = text.match(/[「“"【](.+?)[」”"】]/)?.[1];
    if (quoted && quoted !== facts.cta && quoted !== facts.badge) facts.title = clip(quoted);
  }
  for (const key of Object.keys(facts) as (keyof LockedFacts)[])
    if (!facts[key]) delete facts[key];
  return facts;
}

// A readable card name when no title was given: drop the request verbs, keep the subject.
export function briefSummary(text: string) {
  const first = text.split(/[，,。；;\n]/)[0]?.trim() || text.trim();
  const core = first
    .replace(/^(?:请|帮我|给我|麻烦)?(?:做|设计|生成|画|出|来|制作)(?:一|几|两|[0-9])?(?:张|个|份|版|套)?/, "")
    .trim();
  return (core || first).slice(0, 14);
}

// Keep editable inputs separate from confirmed locks. Recompute suggestions from
// the current text and attachment rather than accumulating facts on each key.
export function briefContent(brief: CanvasNode) {
  return [brief.text?.trim(), brief.document?.status === "ready" ? brief.document.content : ""]
    .filter(Boolean).join("\n");
}

export function briefFields(brief: CanvasNode) {
  const facts = extractBriefFacts(briefContent(brief));
  const locks = Object.values(brief.lockedFacts ?? {}).filter((v) => v?.trim());
  return {
    title: brief.lockedFacts?.title || facts.title || briefSummary(brief.text || "") ||
      (brief.document?.status === "ready" ? brief.document.name.replace(/\.[^.]+$/, "") : ""),
    lockedCount: locks.length + (brief.lockedSnippets?.length ?? 0),
    savedAt: Date.now(),
  };
}

export function explorationBrief(brief?: CanvasNode) {
  if (!brief) return;
  const text = briefContent(brief);
  const required = brief.lockedSnippets?.length
    ? "必须保留的原文：" + brief.lockedSnippets.join("；") : "";
  return { ...brief, text: [text, required].filter(Boolean).join("\n") };
}
