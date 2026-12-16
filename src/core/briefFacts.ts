import type { ArtworkSpec, CanvasNode, LockedFacts } from "./types.ts";

// Pull only facts the user actually wrote. Unknown fields stay empty; never invent years or places.
const stop = "[^，,。；;！!？?\\n「」“”\"【】]";
const field = (labels: string) =>
  new RegExp(
    `(?:${labels})\\s*(?:为|是|叫|写|写成|写上|用|改为|[：:])\\s*(?:[「“"【](.+?)[」”"】]|(${stop}{1,24}))`,
  );

const clip = (value?: string) => value?.trim().replace(/^[「“"【]|[」”"】]$/g, "").trim() || undefined;

const NON_PLACE_PREFIX =
  /^(?:要求|希望|需要|想要|风格|配色|颜色|色调|主视觉|画面|元素|按钮|行动按钮|角标|主?标题|副标题|不要|避免|禁止|做成|设计|生成|画|出|制作|海报|报名卡|邀请函|适合|面向|突出|强调|保留|使用|采用|融入|整体|偏向|偏|主打|核心|文案|CTA)/i;

const NATURAL_CTA =
  /(立即报名|免费报名|马上报名|扫码报名|立即预约|免费预约|预约席位|立即购票|立即抢票|马上参加|立即参与|立即领取|查看详情)/;

function cleanPlaceCandidate(raw?: string): string | undefined {
  const cleaned = clip(raw)
    ?.replace(/^(?:在|于|位于|为|到|去)\s*/, "")
    .replace(/(?:举办|举行|集合|开展|开演|开幕|举行活动|开展活动)$/, "")
    .trim();
  if (!cleaned || cleaned.length < 2 || cleaned.length > 16) return undefined;
  if (NON_PLACE_PREFIX.test(cleaned)) return undefined;
  if (NATURAL_CTA.test(cleaned)) return undefined;
  if (/^\d{1,2}[:：]\d{2}$/.test(cleaned)) return undefined;
  return cleaned;
}

export function extractBriefFacts(text: string): LockedFacts {
  const facts: LockedFacts = {};
  const sub = text.match(field("副标题"));
  const title = text.replace(/副标题/g, "").match(field("主标题|标题|活动名称?|名称|主题"));
  const cta = text.match(field("行动按钮|按钮(?:文案)?|CTA"));
  const badge = text.match(field("角标|标签|期号"));
  facts.title = clip(title?.[1] ?? title?.[2]);
  facts.cta = clip(cta?.[1] ?? cta?.[2]);
  facts.badge = clip(badge?.[1] ?? badge?.[2]);
  facts.sub = clip(sub?.[1] ?? sub?.[2]);
  if (!facts.sub) {
    const dateMatch = text.match(
      /(?:\d{4}\s*年\s*)?\d{1,2}\s*[月./-]\s*\d{1,2}\s*[日号]?(?:\s*(?:周[一二三四五六日天]|星期[一二三四五六日天]))?(?:\s*(?:上午|下午|晚上|晚)?\s*\d{1,2}\s*[:：]\s*\d{2}(?:\s*[-~～]\s*\d{1,2}\s*[:：]\s*\d{2})?)?/,
    );
    const labeledTime = text.match(/(?:时间|日期)\s*(?:为|是|[：:])\s*([^，,。；;\n]{2,20})/)?.[1];
    const date = (dateMatch?.[0] || labeledTime)?.replace(/\s+/g, " ").trim();

    let place =
      cleanPlaceCandidate(
        text.match(/(?:地点|地址|场馆|场地|位置)\s*(?:为|是|在|[：:])\s*([^，,。；;/|\n]{2,16})/)?.[1],
      ) ??
      cleanPlaceCandidate(
        text.match(/(?:地点|地址|场馆|场地|位置)\s+([^，,。；;/|\n]{2,16})/)?.[1],
      ) ??
      cleanPlaceCandidate(
        text.match(/(?:^|[\s，,。·•/])在\s*([^，,。；;！!？?/|\n在]{2,14}?)(?:集合|举行|举办|开展|开演|开幕|[，,。；;/|\n]|$)/)?.[1],
      ) ??
      cleanPlaceCandidate(
        text.match(/[·•]\s*([^，,。；;/|\n·•]{2,14}?)(?:集合|举行|举办|开展|开演|开幕)/)?.[1],
      );

    // Support natural comma/space/newline-separated location right after date/time,
    // e.g. "8月16日 19:30，青岛金沙滩" or "8月16日 19:30 / 青岛金沙滩 / 立即购票"
    if (!place && dateMatch && dateMatch.index !== undefined) {
      const afterDate = text.slice(dateMatch.index + dateMatch[0].length);
      const naturalFollow = afterDate.match(/^\s*[，,、·•/|\n\s]\s*([^，,。；;！!？?/|\n]{2,16})/)?.[1];
      place = cleanPlaceCandidate(naturalFollow);
    }

    // Fallback: capture explicit Chinese landmark phrases anywhere in the brief (e.g. "青岛金沙滩", "佘山天文台")
    if (!place) {
      const landmark = text.match(
        /([\u4e00-\u9fa5A-Za-z0-9]{2,10}(?:沙滩|海滩|公园|广场|美术馆|博物馆|书店|书局|园区|中心|剧场|剧院|礼堂|展馆|空间|天台|草坪|天文台|码头|大厅|会展|文化馆|艺术区|文创园|创意园))/,
      )?.[1];
      place = cleanPlaceCandidate(landmark);
    }

    const parts = [date, place].filter(Boolean);
    if (parts.length) facts.sub = parts.join(" · ");
  }
  if (!facts.cta) {
    const naturalCta = text.match(NATURAL_CTA)?.[1];
    if (naturalCta) facts.cta = naturalCta;
  }
  if (!facts.title) {
    const quoted = text.match(/[「“"【](.+?)[」”"】]/)?.[1];
    if (quoted && quoted !== facts.cta && quoted !== facts.badge) facts.title = clip(quoted);
  }
  for (const key of Object.keys(facts) as (keyof LockedFacts)[])
    if (!facts[key]) delete facts[key];
  return facts;
}

export interface MissingLockedFact {
  key: keyof LockedFacts | "snippet";
  label: string;
  expected: string;
  actual: string;
}

const FACT_LABELS: Record<keyof LockedFacts, string> = {
  title: "主标题",
  sub: "时间地点",
  badge: "角标",
  cta: "行动按钮",
};

const normFact = (s?: string) => (s || "").replace(/\s+/g, "").trim();

export function findMissingLockedFacts(
  artwork: ArtworkSpec,
  locked?: LockedFacts,
  lockedSnippets?: string[],
): MissingLockedFact[] {
  if (artwork.mode === "visual") return [];
  const missing: MissingLockedFact[] = [];
  if (locked) {
    for (const key of ["title", "sub", "badge", "cta"] as const) {
      const expected = locked[key]?.trim();
      if (!expected) continue;
      const actual = (artwork[key] || "").trim();
      if (!normFact(actual).includes(normFact(expected))) {
        missing.push({
          key,
          label: FACT_LABELS[key],
          expected,
          actual,
        });
      }
    }
  }
  if (lockedSnippets?.length) {
    const combined = normFact([artwork.title, artwork.sub, artwork.badge, artwork.cta].join(" "));
    for (const snippet of lockedSnippets) {
      const expected = snippet.trim();
      if (!expected) continue;
      if (!combined.includes(normFact(expected))) {
        missing.push({
          key: "snippet",
          label: "锁定原文",
          expected,
          actual: "",
        });
      }
    }
  }
  return missing;
}

export interface ExportFactCheckResult {
  draftLabel: string;
  missing: MissingLockedFact[];
}

export function checkExportLockedFacts(
  node: CanvasNode | undefined,
  upstream: CanvasNode[],
  index?: number,
): ExportFactCheckResult {
  if (!node) return { draftLabel: "", missing: [] };
  const dirIdx = index ?? node.keepIdx ?? 0;
  const dir = node.directions?.[dirIdx];
  const artwork = node.artwork || dir?.artwork;
  if (!artwork || artwork.mode === "visual") return { draftLabel: "", missing: [] };

  const brief = upstream.find((n) => n.kind === "brief");
  const lockedFacts = {
    ...(brief?.lockedFacts ?? {}),
    ...(dir?.locks?.lockedFacts ?? {}),
  };
  const lockedSnippets = [
    ...new Set([
      ...(brief?.lockedSnippets ?? []),
      ...(dir?.locks?.lockedSnippets ?? []),
    ]),
  ];
  const draftLabel = dir
    ? `方向 ${dir.label}${dir.concept ? `（${dir.concept}）` : ""}`
    : node.name || artwork.title || `节点 #${node.id}`;
  return {
    draftLabel,
    missing: findMissingLockedFacts(artwork, lockedFacts, lockedSnippets),
  };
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
