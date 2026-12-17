// The canvas and SVG use the same system fonts. Keep node:test and non-DOM rendering deterministic.
export const fontFamily = "-apple-system, BlinkMacSystemFont, PingFang SC, sans-serif";

export type FontPersonality = "editorial" | "geometric" | "grotesque" | "mono";

export interface FontProfile {
  titleFamily: string;
  bodyFamily: string;
  badgeFamily: string;
  titleWeight: number;
  subWeight: number;
  titleTracking: string;
  badgeTracking: string;
}

const FONT_PROFILES: Record<FontPersonality, FontProfile> = {
  editorial: {
    titleFamily: "'Songti SC', 'Noto Serif SC', 'STSong', Georgia, 'Times New Roman', serif",
    bodyFamily: "'PingFang SC', -apple-system, BlinkMacSystemFont, sans-serif",
    badgeFamily: "'Songti SC', Georgia, serif",
    titleWeight: 700,
    subWeight: 400,
    titleTracking: "0.02em",
    badgeTracking: "0.08em",
  },
  geometric: {
    titleFamily: "'PingFang SC', 'Helvetica Neue', 'Arial Black', sans-serif",
    bodyFamily: "-apple-system, BlinkMacSystemFont, 'PingFang SC', sans-serif",
    badgeFamily: "'Helvetica Neue', 'PingFang SC', sans-serif",
    titleWeight: 900,
    subWeight: 500,
    titleTracking: "-0.025em",
    badgeTracking: "0.06em",
  },
  grotesque: {
    titleFamily: "-apple-system, BlinkMacSystemFont, 'PingFang SC', 'Helvetica Neue', sans-serif",
    bodyFamily: "-apple-system, BlinkMacSystemFont, 'PingFang SC', sans-serif",
    badgeFamily: "-apple-system, BlinkMacSystemFont, 'PingFang SC', sans-serif",
    titleWeight: 800,
    subWeight: 500,
    titleTracking: "-0.01em",
    badgeTracking: "0.04em",
  },
  mono: {
    titleFamily: "'PingFang SC', 'SF Pro Display', -apple-system, sans-serif",
    bodyFamily: "'SF Mono', 'JetBrains Mono', 'Menlo', 'PingFang SC', monospace",
    badgeFamily: "'SF Mono', 'JetBrains Mono', 'Menlo', monospace",
    titleWeight: 700,
    subWeight: 500,
    titleTracking: "0.01em",
    badgeTracking: "0.12em",
  },
};

export function fontProfile(personality: FontPersonality = "grotesque"): FontProfile {
  return FONT_PROFILES[personality] ?? FONT_PROFILES.grotesque;
}
let measure: CanvasRenderingContext2D | null | undefined;
function widthAt100(text: string, weight: number) {
  if (measure === undefined && typeof document !== "undefined" && document.createElement)
    measure = document.createElement("canvas").getContext("2d");
  if (measure) {
    measure.font = weight + " 100px " + fontFamily;
    const width = measure.measureText(text).width;
    if (width > 0) return width;
  }
  return Array.from(text).reduce((n, c) => n + (/[\x00-\x7f]/.test(c) ? 65 : 100), 0);
}
export function measuredWidth(text: string, size: number, weight = 700) {
  return widthAt100(text, weight) * size / 100;
}
export function fitLine(text: string, width: number, size: number, weight = 700) {
  return Math.min(
    size,
    Math.floor((width * 10000) / Math.max(1, widthAt100(text || "", weight))) / 100,
  );
}
const segmenter = new Intl.Segmenter("zh", { granularity: "grapheme" });
export function titleLines(text: string, width: number, preferred: number, height: number) {
  const line = text.trim();
  const one = fitLine(line, width, Math.min(height, preferred), 800);
  if (!line || one >= preferred * 0.78) return { lines: [line], size: one, step: 0 };
  const chars = Array.from(segmenter.segment(line), (s) => s.segment);
  const mid = Math.floor(chars.length / 2);
  if (!mid) return { lines: [line], size: one, step: 0 };
  let best = one;
  let lines = [line];
  // Prefer word boundaries and avoid leaving punctuation at the beginning of a line.
  for (let d = 0; d <= Math.min(6, mid); d++)
    for (const i of new Set([mid + d, mid - d])) {
      if (
        !i ||
        i >= chars.length ||
        /^[，。？！、：；）】,.!?:;]/.test(chars[i]!) ||
        /[（【]$/.test(chars[i - 1]!)
      )
        continue;
      if (/[a-zA-Z0-9]/.test(chars[i - 1]!) && /[a-zA-Z0-9]/.test(chars[i]!)) continue;
      const pair = [chars.slice(0, i).join(""), chars.slice(i).join("")];
      const size = Math.min(
        ...pair.map((t) => fitLine(t, width, Math.min(preferred, Math.floor(height / 2.24)), 800)),
      );
      if (size > best) {
        lines = pair;
        best = size;
      }
    }
  return { lines, size: best, step: lines.length === 2 ? Math.ceil(best * 1.14) : 0 };
}

// Prefer breaks between fields. Keep the full copy even if a narrow layout needs smaller text.
export function detailLines(text: string, width: number, preferred: number, height: number) {
  const value = (text || "").trim();
  let lines = [value];
  let size = fitLine(value, width, preferred, 500);
  const maxLines = Math.max(2, Math.min(5, Math.floor((height - 48) / 20) + 1));
  if (size < preferred * 0.76) {
    for (let target = preferred; target >= 12; target -= 2) {
      const rows: string[] = [];
      let row = "";
      for (const part of value.split(" · ")) {
        const joined = row ? row + " · " + part : part;
        if (row && measuredWidth(joined, target, 500) > width) {
          rows.push(row);
          row = " · " + part;
        } else row = joined;
      }
      rows.push(row);
      if (rows.length > maxLines) continue;
      const candidate = Math.min(...rows.map((r) => fitLine(r, width, target, 500)),
        Math.floor((height - 48) / Math.max(1, rows.length - 1) / 1.25));
      if (candidate > size) {
        size = candidate;
        lines = rows;
      }
    }
  }
  return { lines, size, step: Math.round(size * 1.25) };
}
