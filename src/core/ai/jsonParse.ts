// Tolerant extraction of JSON payloads from LLM chat responses.
import { jsonrepair } from "jsonrepair";

export function extractMessageText(
  choice: { message?: { content?: unknown } } | undefined,
): string {
  const content = choice?.message?.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object" && "text" in part && typeof part.text === "string")
          return part.text;
        return "";
      })
      .join("\n");
  }
  return "";
}

function tryParseJson(text: string): unknown {
  const trimmed = text.trim();
  if (!trimmed) return undefined;
  try {
    return JSON.parse(trimmed);
  } catch {
    try {
      return JSON.parse(jsonrepair(trimmed));
    } catch {
      return undefined;
    }
  }
}

function scanBalancedJsonCandidates(text: string): string[] {
  const candidates: string[] = [];
  let inString = false;
  let escaped = false;
  let start = -1;
  const stack: string[] = [];

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === "{" || ch === "[") {
      if (stack.length === 0) start = i;
      stack.push(ch === "{" ? "}" : "]");
    } else if ((ch === "}" || ch === "]") && stack.length > 0) {
      if (stack[stack.length - 1] === ch) {
        stack.pop();
        if (stack.length === 0 && start >= 0) {
          candidates.push(text.slice(start, i + 1));
          start = -1;
        }
      } else {
        stack.length = 0;
        start = -1;
      }
    }
  }
  return candidates;
}

function collectJsonCandidates(raw: string): unknown[] {
  const withoutThink = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/<think>[\s\S]*$/i, "")
    .trim();
  const parsed: unknown[] = [];

  // 1. Prefer fenced JSON blocks first.
  const fenceRegex = /```(?:json)?\s*([\s\S]*?)```/gi;
  for (const match of withoutThink.matchAll(fenceRegex)) {
    const val = tryParseJson(match[1] ?? "");
    if (val !== undefined && typeof val === "object" && val !== null) parsed.push(val);
  }
  if (parsed.length) return parsed;

  // 2. Try whole cleaned text directly.
  const stripped = withoutThink.replace(/```(?:json)?/gi, "").replace(/```/g, "").trim();
  const direct = tryParseJson(stripped);
  if (direct !== undefined && typeof direct === "object" && direct !== null) {
    parsed.push(direct);
    return parsed;
  }

  // 3. Scan balanced JSON objects/arrays while ignoring braces inside strings or prose.
  for (const chunk of scanBalancedJsonCandidates(stripped)) {
    const val = tryParseJson(chunk);
    if (val !== undefined && typeof val === "object" && val !== null) parsed.push(val);
  }
  if (parsed.length) return parsed;

  // 4. Last-resort outermost brace/bracket slice.
  for (const [open, close] of [["{", "}"], ["[", "]"]] as const) {
    const start = stripped.indexOf(open);
    const end = stripped.lastIndexOf(close);
    if (start >= 0 && end > start) {
      const val = tryParseJson(stripped.slice(start, end + 1));
      if (val !== undefined && typeof val === "object" && val !== null) parsed.push(val);
    }
  }
  return parsed;
}

export function extractJsonObject(raw: string): Record<string, unknown> | null {
  for (const val of collectJsonCandidates(raw)) {
    if (val && typeof val === "object" && !Array.isArray(val)) {
      return val as Record<string, unknown>;
    }
  }
  return null;
}

function looksLikeDirectionItem(val: unknown): boolean {
  if (!val || typeof val !== "object" || Array.isArray(val)) return false;
  const rec = val as Record<string, unknown>;
  return ["concept", "rationale", "title", "imagePrompt"].some(
    (k) => typeof rec[k] === "string" && rec[k].trim().length > 0,
  );
}

export function extractDirectionsPayload(raw: string): { directions: unknown[] } | null {
  const candidates = collectJsonCandidates(raw);
  const altKeys = ["directions", "schemes", "proposals", "plans", "options", "items", "results", "方向"];
  for (const val of candidates) {
    if (Array.isArray(val) && val.length > 0) {
      return { directions: val };
    }
    if (val && typeof val === "object") {
      const obj = val as Record<string, unknown>;
      for (const key of altKeys) {
        const list = obj[key];
        if (Array.isArray(list) && list.length > 0) return { directions: list };
        if (list && typeof list === "object" && !Array.isArray(list)) {
          const values = Object.values(list as Record<string, unknown>);
          if (values.length > 0 && values.every((v) => v && typeof v === "object")) {
            return { directions: values };
          }
        }
      }
      if (obj.data && typeof obj.data === "object" && !Array.isArray(obj.data)) {
        const nested = (obj.data as Record<string, unknown>).directions;
        if (Array.isArray(nested) && nested.length > 0) return { directions: nested };
      }
      if (looksLikeDirectionItem(obj)) {
        return { directions: [obj] };
      }
    }
  }
  return null;
}
