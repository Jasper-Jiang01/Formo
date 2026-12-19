/**
 * Plain-Chinese user-facing error mapping and failure classification.
 * Never exposes internal identifiers (Authing, OIDC, crypto, stack traces, raw HTTP codes) to end users.
 */

export type FailureCategory =
  | "network"
  | "timeout"
  | "quota"
  | "auth"
  | "rate_limit"
  | "upstream"
  | "invalid_input"
  | "client"
  | "unknown";

export interface FriendlyError {
  category: FailureCategory;
  /** Short plain-Chinese explanation of what happened. */
  summary: string;
  /** Whether credits/units were charged or refunded. */
  billingNote: string;
  /** Suggested next action in plain Chinese. */
  nextAction: string;
  /** Combined single-line message with all 3 elements. */
  message: string;
}

const TECHNICAL_PATTERNS: Array<{ re: RegExp; category: FailureCategory; summary: string }> = [
  {
    re: /crypto\.randomUUID|is not a function|ReferenceError|TypeError|SyntaxError/i,
    category: "client",
    summary: "当前页面环境出现异常",
  },
  {
    re: /Failed to fetch|NetworkError|ERR_NETWORK|ERR_INTERNET|Load failed|fetch failed|离线|网络/i,
    category: "network",
    summary: "网络连接不稳定，请求没发出去",
  },
  {
    re: /timeout|timed out|AbortError|超时|504/i,
    category: "timeout",
    summary: "云端响应超时",
  },
  {
    re: /429|rate.?limit|too many requests|限流|繁忙|并发/i,
    category: "rate_limit",
    summary: "当前使用人数较多，服务暂时繁忙",
  },
  {
    re: /额度|点数|余额|上限|budget|quota|402/i,
    category: "quota",
    summary: "今日云端额度已用完",
  },
  {
    re: /401|403|未登录|登录|token|auth|oidc|authing|state mismatch/i,
    category: "auth",
    summary: "需要重新登录后才能使用云端服务",
  },
  {
    re: /500|502|503|upstream|bad gateway|gateway|平台没有返回|未返回图像|规划服务/i,
    category: "upstream",
    summary: "云端生图服务暂时开小差了",
  },
  {
    re: /超出|太大|压缩|格式|解码|空|invalid|400/i,
    category: "invalid_input",
    summary: "输入内容或图片格式不符合要求",
  },
];

const INTERNAL_JARGON_RE =
  /Authing|OIDC|VITE_[A-Z0-9_]+|\.env\.local|npm run dev|crypto\.randomUUID|is not a function|TypeError|ReferenceError|SyntaxError|Failed to fetch|NetworkError|AbortError|state mismatch|authorization_endpoint|token_endpoint|localhost:\d+|\b(?:401|402|403|429|500|502|503|504)\b/i;

export function classifyError(raw: unknown): FailureCategory {
  const text = raw instanceof Error ? raw.message : String(raw ?? "");
  for (const rule of TECHNICAL_PATTERNS) {
    if (rule.re.test(text)) return rule.category;
  }
  return "unknown";
}

/**
 * Converts any raw Error or string into clean, user-friendly Chinese text.
 * Preserves already-clear Chinese product messages that contain no internal/technical jargon.
 */
export function humanizeError(raw: unknown, fallback = "操作没能完成，请稍后重试"): string {
  const text = (raw instanceof Error ? raw.message : String(raw ?? "")).trim();
  if (!text) return fallback;

  const hasTechnicalJargon = INTERNAL_JARGON_RE.test(text);
  const cjkCount = (text.match(/[\u4e00-\u9fff]/g) ?? []).length;

  // If the text is already clean Chinese without internal jargon, keep its specific meaning.
  if (!hasTechnicalJargon && cjkCount >= 6) {
    return text.replace(/\s*\(\d{3}[^)]*\)/g, "").trim() || fallback;
  }

  for (const rule of TECHNICAL_PATTERNS) {
    if (rule.re.test(text)) {
      return rule.summary;
    }
  }

  if (hasTechnicalJargon || cjkCount < 4) {
    return fallback;
  }

  return text.replace(/\s*\(\d{3}[^)]*\)/g, "").trim() || fallback;
}

/**
 * Formats a generation/mix failure with the mandatory 3 elements:
 * 1) What happened  2) Credit/billing impact  3) Next step
 */
export function formatGenerationFailure(
  raw: unknown,
  options: { isCloud?: boolean; preservedPrevious?: boolean } = {},
): FriendlyError {
  const category = classifyError(raw);
  const summary = humanizeError(raw, "生成没成功");
  const isCloud = options.isCloud ?? true;

  const billingNote = isCloud
    ? category === "quota"
      ? "未扣积分"
      : "未扣积分（若已预占将自动退回）"
    : "不消耗积分";

  const nextAction = !isCloud
    ? "请检查输入后重试"
    : category === "quota"
      ? "可先体验本机混搭，或明天额度恢复后再试"
      : category === "auth"
        ? "可先体验本机混搭，或重新登录后重试"
        : "可以点击重试，或先体验本机混搭";

  const tail = options.preservedPrevious ? "，已保留上次结果" : "";
  const message = `${summary}，${billingNote}${tail}。${nextAction}。`;

  return { category, summary, billingNote, nextAction, message };
}
