import type { ArtworkSpec, CanvasNode, LockedFacts } from "./types.ts";

// Pull only facts the user actually wrote. Unknown fields stay empty; never invent years or places.
const stop = "[^，,。；;！!？?\\n「」“”\"【】]";
const field = (labels: string) =>
  new RegExp(
    `(?:${labels})\\s*(?:为|是|叫|写|写成|写上|用|改为|[：:])\\s*(?:[「“"【](.+?)[」”"】]|(${stop}+))`,
  );

const clip = (value?: string) => value?.trim().replace(/^[「“"【]|[」”"】]$/g, "").trim() || undefined;

const NON_PLACE_PREFIX =
  /^(?:要求|希望|需要|想要|风格|配色|颜色|色调|主视觉|画面|元素|按钮|行动按钮|角标|主?标题|副标题|不要|避免|禁止|做成|设计|生成|画|出|制作|海报|报名卡|邀请函|适合|面向|突出|强调|保留|使用|采用|融入|整体|偏向|偏|主打|核心|文案|CTA|限额|限量|仅限|名额|人数|门票|票价|早鸟|费用|免费|收费)/i;

const NON_PLACE_CONTENT =
  /(?:为主|配色|色系|色调|极简|黑白|黑底|白底|白字|黑字|黑金|霓虹|赛博|国潮|复古|剪纸|拼贴|留白|限额\s*\d|限量\s*\d|仅限\s*\d|\d+\s*人(?:以内|限定|封顶)?|\d+\s*元|免费(?:参加|参与|入场|开放)|(?:粉色|粉红|红色|蓝色|绿色|黄色|橙色|橘红|海蓝|紫色|金色|冷色|暖色|彩色)(?:为主|基调|风格|调性|背景)?$)/i;

const NATURAL_CTA =
  /(立即报名|免费报名|马上报名|扫码报名|立即预约|免费预约|预约席位|立即购票|立即抢票|马上参加|立即参与|立即领取|查看详情)/;

function cleanPlaceCandidate(raw?: string): string | undefined {
  const cleaned = clip(raw)
    ?.replace(/^(?:在|于|位于|为|到|去)\s*/, "")
    .replace(/(?:举办|举行|集合|开展|开演|开幕|举行活动|开展活动)$/, "")
    .trim();
  if (!cleaned || cleaned.length < 2) return undefined;
  if (/^(?:时间|日期|每日|每天|开场|场次|副标题|晚\d)/.test(cleaned)) return undefined;
  if (NON_PLACE_PREFIX.test(cleaned)) return undefined;
  if (NON_PLACE_CONTENT.test(cleaned)) return undefined;
  if (NATURAL_CTA.test(cleaned)) return undefined;
  if (/^\d{1,2}[:：]\d{2}$/.test(cleaned)) return undefined;
  return cleaned;
}

const WEEKDAY_PART =
  "(?:\\s*[（(]?(?:周[一二三四五六日天]|星期[一二三四五六日天])[）)]?)?";
const TIME_CLOCK_PART =
  "(?:上午|下午|晚上|晚|早|早上|傍晚|中午|凌晨)?\\s*(?:\\d{1,2}\\s*[:：]\\s*\\d{2}(?:\\s*[-~～至到]\\s*(?:上午|下午|晚上|晚)?\\s*\\d{1,2}\\s*[:：]\\s*\\d{2})?|\\d{1,2}\\s*[点时](?:半|\\d{1,2}\\s*分?)?(?:\\s*[-~～至到]\\s*(?:上午|下午|晚上|晚)?\\s*\\d{1,2}\\s*[点时](?:半|\\d{1,2}\\s*分?)?)?)";
const DAY = "(?:0?[1-9]|[12]\\d|3[01])";
const MONTH = "(?:0?[1-9]|1[0-2])";
const DATE_PART = "(?<!\\d)(?:\\d{4}\\s*[年./-]\\s*)?" + MONTH + "\\s*[月./-]\\s*" + DAY + "(?!\\d)(?:\\s*[日号])?";
const CLOCK = WEEKDAY_PART + "(?:\\s*" + TIME_CLOCK_PART + ")?";
const DATE_PATTERN = new RegExp(
  DATE_PART + CLOCK + "(?:\\s*(?:至|到|[-~～—–])\\s*(?:" +
    DATE_PART + "|" + DAY + "\\s*[日号])" + CLOCK + ")?",
);
const PLACE_FIELD = /(?:地点|地址|场馆|场地|位置)(?:\s*(?:为|是|在|[：:])\s*|\s+)([^，,。；;|\n]+)/;
const PRICE = /(?:票价|票款|早鸟票|门票|费用|报名费)\s*[：:]?\s*(?:[￥¥]?\s*\d+(?:\.\d+)?\s*(?:元|块)?|免费)/;
const QUOTA = /(?:限额|名额|限量|限招|限售)\s*[：:]?\s*\d+\s*(?:人|位|名|张|份)?/;

export interface ExtractedBriefParts extends LockedFacts {
  dateTime?: string;
}

export function extractBriefParts(text: string): ExtractedBriefParts {
  const parts: ExtractedBriefParts = {};
  const sub = text.match(field("副标题"));
  const title = text.match(field("主标题|(?<!副)标题|活动名称?|名称|主题"));
  const cta = text.match(field("行动按钮|按钮(?:文案)?|CTA"));
  const badge = text.match(field("角标|标签|期号"));
  parts.title = clip(title?.[1] ?? title?.[2]);
  parts.cta = clip(cta?.[1] ?? cta?.[2]);
  parts.badge = clip(badge?.[1] ?? badge?.[2]);

  parts.price = text.match(PRICE)?.[0].trim();
  parts.quota = text.match(QUOTA)?.[0].trim();
  // Mask prices without changing the offsets used to find an unlabeled venue.
  const dateSource = text.replace(new RegExp(PRICE.source, "g"), (v) => " ".repeat(v.length))
    .replace(/\d+\.\d+\s*元/g, (v) => " ".repeat(v.length));
  const dateMatch = dateSource.match(DATE_PATTERN);
  const labeledTime = text.match(/(?:时间|日期)\s*(?:为|是|[：:])\s*([^，,。；;\n]+)/)?.[1];
  const raw = dateMatch?.[0].trim() || labeledTime?.trim();
  if (raw) {
    const tail = raw.match(new RegExp("(?:" + TIME_CLOCK_PART + ")$"))?.[0].trim();
    // A range with clocks at both ends must stay intact.
    if (tail && !new RegExp(TIME_CLOCK_PART).test(raw.slice(0, -tail.length))) {
      parts.date = raw.slice(0, -tail.length).trim() || undefined;
      parts.time = tail;
    } else parts.date = raw;
    const extra = text.match(new RegExp(
      "(?:时间\\s*[：:]?\\s*|每日\\s*|每天\\s*)(?:" + TIME_CLOCK_PART + ")(?!\\d)",
    ))?.[0].replace(/^时间\s*[：:]?\s*/, "").trim();
    if (extra && !raw.includes(extra)) parts.time = [parts.time, extra].filter(Boolean).join(" · ");
    parts.dateTime = extra && !raw.includes(extra) ? raw + " " + extra : raw;
  }

  const explicitPlace = text.match(PLACE_FIELD)?.[1]?.split(/\s*\/\s*(?=立即|免费|按钮|时间|日期|CTA)/)[0];
  let place = clip(explicitPlace) ??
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
    const naturalFollow = afterDate.match(/^\s*[，,、·•/|\n\s]\s*([^，,。；;！!？?/|\n]{2,})/)?.[1];
    place = cleanPlaceCandidate(naturalFollow);
  }

  // Fallback: capture explicit Chinese landmark phrases anywhere in the brief (e.g. "青岛金沙滩", "佘山天文台")
  if (!place) {
    const landmark = text.match(
      /([\u4e00-\u9fa5A-Za-z0-9]{2,10}(?:沙滩|海滩|公园|广场|美术馆|博物馆|书店|书局|园区|中心|剧场|剧院|礼堂|展馆|空间|天台|草坪|天文台|码头|大厅|会展|文化馆|艺术区|文创园|创意园))/,
    )?.[1];
    place = cleanPlaceCandidate(landmark);
  }
  parts.place = place;

  parts.subtitle = clip(sub?.[1] ?? sub?.[2]);
  parts.sub = [parts.subtitle, parts.dateTime, parts.place].filter(Boolean).join(" · ") || undefined;

  if (!parts.cta) {
    const naturalCta = text.match(NATURAL_CTA)?.[1];
    if (naturalCta) parts.cta = naturalCta;
  }
  if (!parts.title) {
    const quoted = text.match(/[「“"【](.+?)[」”"】]/)?.[1];
    if (quoted && quoted !== parts.cta && quoted !== parts.badge) parts.title = clip(quoted);
  }
  return parts;
}

export function extractBriefFacts(text: string): LockedFacts {
  const parts = extractBriefParts(text);
  const facts: LockedFacts = {
    title: parts.title,
    sub: parts.sub,
    badge: parts.badge,
    cta: parts.cta,
  };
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

export const FACT_LABELS = {
  subtitle: "副标题",
  date: "日期",
  time: "时间",
  place: "地点",
  price: "票价",
  quota: "名额",
  title: "主标题",
  sub: "说明 / 时间地点",
  badge: "角标",
  cta: "行动按钮",
};

export const detailKeys = ["subtitle", "date", "time", "place", "price", "quota"] as const;

// Keep the four-layer SVG/AI interface stable. The editor stores each fact independently.
export function editableFacts(text: string): LockedFacts {
  const { dateTime: _dateTime, sub: _sub, ...parts } = extractBriefParts(text);
  return Object.fromEntries(Object.entries(parts).filter(([, value]) => value));
}

export function posterFacts(fields: LockedFacts): LockedFacts {
  const dateTime = [fields.date, fields.time].filter(Boolean).join(" ");
  const sub = [fields.sub, fields.subtitle, dateTime, fields.place, fields.price, fields.quota]
    .filter(Boolean).join(" · ");
  return Object.fromEntries(Object.entries({
    title: fields.title, sub, badge: fields.badge, cta: fields.cta,
  }).filter(([, value]) => value));
}

export function reviewFacts(brief?: CanvasNode): LockedFacts {
  if (!brief) return {};
  const raw = editableFacts(briefContent(brief));
  // Older projects have one combined, manually confirmed line.
  if (brief.lockedFacts?.sub) {
    for (const key of detailKeys) {
      if (raw[key] && brief.lockedFacts.sub.includes(raw[key]!)) delete raw[key];
    }
  }
  return { ...raw, ...brief.lockedFacts };
}

export function resolvedBriefLocks(brief?: CanvasNode) {
  const locks = brief?.lockedFacts;
  if (!brief || !locks) return;
  if (!detailKeys.some((key) => locks[key])) return locks;
  const suggested = editableFacts(briefContent(brief));
  const details = Object.fromEntries(detailKeys.map((key) => [key, suggested[key]]));
  return posterFacts({ ...details, ...locks });
}

const normFact = (s?: string) => (s || "").replace(/\s+/g, "").trim();

export function findMissingLockedFacts(
  artwork: ArtworkSpec,
  locked?: LockedFacts,
  lockedSnippets?: string[],
): MissingLockedFact[] {
  if (artwork.mode === "visual") return [];
  const missing: MissingLockedFact[] = [];
  if (locked) {
    for (const key of ["title", "sub", "badge", "cta", ...detailKeys] as const) {
      const expected = locked[key]?.trim();
      if (!expected) continue;
      const actual = (key === "title" || key === "badge" || key === "cta" ? artwork[key] : artwork.sub)?.trim() || "";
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
  const artwork = index === undefined ? node.artwork ?? dir?.artwork : dir?.artwork;
  if (!artwork || artwork.mode === "visual") return { draftLabel: "", missing: [] };

  const briefs = upstream.filter((n) => n.kind === "brief");
  // Never validate against an unrelated input when combining multiple branches.
  const brief = briefs.length === 1 ? briefs[0] : undefined;
  let copyEdit: CanvasNode | undefined;
  let sourceDir = dir;
  if (!sourceDir && node.kind === "mix") {
    const copyKey = node.mixPicks?.copy;
    if (copyKey?.startsWith("gen:")) {
      const parts = copyKey.split(":");
      const srcNodeId = Number(parts[1]);
      const srcDirId = parts.slice(2).join(":");
      const copyNode = upstream.find((n) => n.id === srcNodeId);
      sourceDir =
        copyNode?.directions?.find((d) => d.id === srcDirId) ??
        copyNode?.directions?.[copyNode.keepIdx ?? 0] ??
        copyNode?.directions?.[0];
    }
    if (copyKey?.startsWith("edit:")) {
      copyEdit = upstream.find((n) => n.kind === "edit" && n.id === Number(copyKey.slice(5)));
    }
    if (!sourceDir && !copyEdit) {
      const genUp = upstream.find((n) => n.kind === "generate" && n.directions?.length);
      sourceDir = genUp?.directions?.[genUp.keepIdx ?? 0] ?? genUp?.directions?.[0];
    }
  } else if (!sourceDir && node.kind === "edit") {
    const genUp = upstream.find((n) => n.kind === "generate" && n.directions?.length);
    sourceDir = genUp?.directions?.[genUp.keepIdx ?? 0] ?? genUp?.directions?.[0];
  }
  const lockedFacts = {
    ...sourceDir?.locks?.reviewFacts,
    ...sourceDir?.locks?.lockedFacts,
    ...reviewFacts(brief),
    ...copyEdit?.lockedFacts,
    ...node.lockedFacts,
  };
  const lockedSnippets = [
    ...new Set([
      ...(node.lockedSnippets ?? []),
      ...(copyEdit?.lockedSnippets ?? []),
      ...(brief?.lockedSnippets ?? []),
      ...(sourceDir?.locks?.lockedSnippets ?? []),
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
