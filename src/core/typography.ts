// The canvas and SVG use the same system fonts. Keep node:test and non-DOM rendering deterministic.
export const fontFamily = "-apple-system, BlinkMacSystemFont, PingFang SC, sans-serif";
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
