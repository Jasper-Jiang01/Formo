import { briefSummary, extractBriefFacts } from "./briefFacts.ts";
import type { BriefAiSuggestion, BriefDocKind, BriefDocument } from "./types.ts";

export type BriefPolishStyle = "concise" | "vivid" | "structured";

export function detectBriefDocExt(filename: string): BriefDocKind | null {
  const lower = filename.toLowerCase().trim();
  if (lower.endsWith(".md") || lower.endsWith(".markdown")) return "md";
  if (lower.endsWith(".pdf")) return "pdf";
  if (lower.endsWith(".txt")) return "txt";
  return null;
}

async function extractReadablePdfText(
  bytes: Uint8Array,
): Promise<{ text: string; pageCount: number }> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  if (typeof window !== "undefined" && !pdfjs.GlobalWorkerOptions.workerSrc) {
    pdfjs.GlobalWorkerOptions.workerSrc = new URL(
      "pdfjs-dist/legacy/build/pdf.worker.min.mjs",
      import.meta.url,
    ).toString();
  }
  const task = pdfjs.getDocument({
    data: bytes,
    verbosity: 0,
    useWorkerFetch: false,
  });
  const doc = await task.promise;
  try {
    const pageCount = Math.max(1, doc.numPages);
    const pages: string[] = [];
    for (let i = 1; i <= pageCount; i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      const line = content.items
        .map((item) => ("str" in item ? item.str : ""))
        .filter(Boolean)
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      if (line) pages.push(line);
    }
    return { text: pages.join("\n").trim(), pageCount };
  } finally {
    await task.destroy();
  }
}

export function parseBriefTextDocument(
  name: string,
  content: string,
  ext: BriefDocKind = "md",
  pageCount?: number,
): BriefDocument {
  const clean = content.replace(/\r\n/g, "\n").trim();
  if (!clean) {
    return {
      name,
      ext,
      content: "",
      status: "error",
      error: "未识别到文字",
    };
  }
  return {
    name,
    ext,
    content: clean.slice(0, 12000),
    charCount: clean.length,
    pageCount,
    status: "ready",
  };
}

export async function parseBriefFile(file: File): Promise<BriefDocument> {
  const ext = detectBriefDocExt(file.name);
  if (!ext) {
    return {
      name: file.name,
      ext: "txt",
      content: "",
      status: "error",
      error: "仅支持 MD、PDF 和 TXT 文档",
    };
  }

  try {
    if (ext === "pdf") {
      const buf = await file.arrayBuffer();
      const { text, pageCount } = await extractReadablePdfText(new Uint8Array(buf));
      if (!text || text.length < 4) {
        return {
          name: file.name,
          ext: "pdf",
          content: "",
          pageCount,
          status: "error",
          error: "未识别到文字",
        };
      }
      return parseBriefTextDocument(file.name, text, "pdf", pageCount);
    }

    const raw = await file.text();
    return parseBriefTextDocument(file.name, raw, ext);
  } catch {
    return {
      name: file.name,
      ext,
      content: "",
      status: "error",
      error: "未识别到文字",
    };
  }
}

export function formatBriefSourceLabel(doc?: BriefDocument, text?: string): string {
  const hasDoc = Boolean(doc && doc.status === "ready");
  const hasText = Boolean(text?.trim());
  if (hasDoc && hasText) return `来自 ${doc!.name} 和补充文字`;
  if (hasDoc) return `来自 ${doc!.name}`;
  return "来自 补充文字";
}

export function organizeBriefLocally(
  text?: string,
  doc?: BriefDocument,
  lockedSnippets: string[] = [],
): BriefAiSuggestion {
  const userText = (text || "").trim();
  const docText = doc?.status === "ready" ? doc.content.trim() : "";
  const combined = [docText, userText].filter(Boolean).join("\n");
  const facts = extractBriefFacts(combined);

  const lines = combined
    .split(/\n+/)
    .map((l) => l.replace(/^#+\s*/, "").replace(/^[-*•]\s*/, "").trim())
    .filter(Boolean);

  const summaryParts: string[] = [];
  const headline = facts.title || briefSummary(lines[0] || userText || doc?.name || "创意需求");
  if (facts.title) {
    summaryParts.push(`围绕「${facts.title}」展开视觉设计`);
  } else if (lines[0]) {
    summaryParts.push(lines[0].slice(0, 68));
  }

  if (facts.sub) summaryParts.push(`核心信息：${facts.sub}`);
  if (facts.cta) summaryParts.push(`行动按钮保留「${facts.cta}」`);

  // Include user supplementary constraints if distinct
  if (userText && docText) {
    const extra = userText.replace(/\n+/g, "，").slice(0, 80);
    if (!summaryParts.some((p) => p.includes(extra.slice(0, 12)))) {
      summaryParts.push(extra);
    }
  } else if (lines.length > 1) {
    const rest = lines.slice(1, 3).join("，").slice(0, 90);
    if (rest) summaryParts.push(rest);
  }

  for (const s of lockedSnippets) {
    const clean = s.trim();
    if (clean && !summaryParts.join(" ").includes(clean)) {
      summaryParts.push(clean);
    }
  }

  const organized = summaryParts
    .filter(Boolean)
    .map((p) => p.replace(/[。；;]+$/, ""))
    .join("。")
    .concat("。");

  return {
    text: organized,
    sourceLabel: formatBriefSourceLabel(doc, userText),
    title: headline,
  };
}

export function polishBriefLocally(
  text: string,
  style: BriefPolishStyle = "concise",
  snippet?: string,
): string {
  const clean = text.trim();
  if (!clean) return clean;

  if (snippet && clean.includes(snippet)) {
    const trimmed = snippet.trim();
    const polished =
      style === "vivid"
        ? `突出${trimmed}的视觉层次与情绪张力`
        : style === "structured"
          ? `【核心要求】${trimmed}`
          : trimmed.replace(/^(?:希望|想要|尽量|可以)/, "");
    return clean.replace(snippet, polished);
  }

  const sentences = clean
    .split(/[。\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (style === "structured") {
    return sentences.map((s, i) => `${i + 1}. ${s}`).join("\n");
  }
  if (style === "vivid") {
    return `${sentences.join("，")}。强化主体焦点、材质细节与画面呼吸感。`;
  }
  // concise
  return `${sentences.slice(0, 3).join("，").replace(/[，,]+$/, "")}。`;
}
