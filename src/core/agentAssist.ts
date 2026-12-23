import { contrastRatio, normalizeHex } from "../features/exploration/colorUtils.ts";
import { auditArtworkPaletteCompliance } from "./artworkQuality.ts";
import { compileBriefPacket } from "./briefPacket.ts";
import { buildDnaDimensionDirective, scopedDna } from "./designDeconstruct.ts";
import { DNA_DIMENSION_ORDER, type CanvasNode, type DirectionItem, type DesignDecomposition, type DnaDimension } from "./types.ts";

export const feedbackOptions = {
  like: ["满意", ""],
  subject: ["主体变了", "保留原图主体的轮廓、比例、颜色和标识，只修改指定区域。"],
  color: ["颜色不对", "优先遵循需求指定色彩和已连接的色板，减少无关色相。"],
  layout: ["构图不佳", "重新安排视觉重心和留白，保证主体完整、层次清晰。"],
  style: ["风格偏离", "优先对齐指定风格、材质与光影，减少无关装饰。"],
  text: ["文字有误", "逐字核对已锁定文案，不改写日期、标题和行动按钮。"],
  similar: ["方向太像", "在保留锁定条件的前提下，改变视角、空间关系和构图节奏。"],
} as const;
export type Feedback = keyof typeof feedbackOptions;
export type DnaMemory = { dimensions: DnaDimension[]; design: DesignDecomposition };
export interface AgentNotes {
  memory?: DnaMemory;
  feedback?: { nodeId: number; directionId: string; reason: Feedback; time: number }[];
}

// Keep only visible style dimensions. Never retain a source image, cutout or subject.
export function rememberStyle(node: CanvasNode): DnaMemory | undefined {
  const d = node.decomposition;
  if (!d || node.kind !== "dna") return;
  const dimensions = DNA_DIMENSION_ORDER.filter(dim =>
    (!node.dnaActiveDims || node.dnaActiveDims.includes(dim)) && buildDnaDimensionDirective(d, dim));
  if (dimensions.length) return { dimensions, design: scopedDna(d, dimensions) };
}

export function planBrief(brief: CanvasNode, gen: CanvasNode, upstream: CanvasNode[]) {
  const packet = compileBriefPacket(brief, gen, upstream);
  const needsAsset = packet.isVisual && packet.requiresSource && !packet.main;
  return { mode: packet.mode, needsAsset, scope: packet.scope, summary: packet.intentSummary };
}

// Check only observable facts. A pixel report cannot certify aesthetic or semantic fidelity.
export function inspectDirection(dir: DirectionItem) {
  const a = dir.artwork;
  const issues = new Set<string>(a.quality?.warnings ?? []);
  const checks: string[] = [];
  if (dir.error) issues.add("此方向生成失败，请重试");
  if (a.quality) {
    checks.push("图像基础质量");
    if (a.quality.paletteMatch != null) checks.push("色板匹配");
    if (a.quality.ocr === "checked") checks.push("图片文字");
  }
  if (a.productVerification) {
    checks.push("主体像素");
    if (a.productVerification.status !== "verified") issues.add(a.productVerification.statusLabel);
  }
  const copy = [a.title, a.sub, a.badge, a.cta].filter(Boolean).join("\n");
  if (a.mode === "visual") {
    checks.push("无额外文字图层");
    if (copy.trim()) issues.add("纯视觉稿含有额外文字图层");
  } else {
    const facts = dir.locks?.lockedFacts ?? {};
    const locked = [...Object.values(facts), ...(dir.locks?.lockedSnippets ?? [])].filter(Boolean);
    if (locked.length) checks.push("锁定文案");
    const clean = (s: string) => s.replace(/\s/g, "");
    if (locked.some(value => !clean(copy).includes(clean(value)))) issues.add("有锁定文案未保留");
    for (const field of ["title", "cta", "badge"] as const) {
      if (facts[field] && clean(facts[field]) !== clean(a[field] ?? "")) issues.add("锁定字段被改写");
    }
    const bg = normalizeHex(a.layerColors?.bg || a.bg);
    for (const field of ["title", "sub"] as const) {
      const fg = normalizeHex(a.layerColors?.[field] || a.fg);
      if (!a[field] || !bg || !fg) continue;
      if (!checks.includes("文字与底色对比度")) checks.push("文字与底色对比度");
      if (contrastRatio(fg, bg) < 4.5) issues.add("文字与底色对比度低于 4.5:1");
    }
    const palette = auditArtworkPaletteCompliance(a, dir.locks);
    if (palette.hasLocks) checks.push("锁定配色");
    if (!palette.compliant) issues.add("锁定配色未完整应用");
  }
  return { checks, issues: [...issues] };
}
