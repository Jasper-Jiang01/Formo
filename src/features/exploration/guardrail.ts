/**
 * 3. 结果校验与视觉护栏 (Guardrail)
 *
 * 1) 强校验所有 tokenId 覆盖与合法十六进制颜色；
 * 2) 检查两套方向在感知色彩空间中是否足够区分，拦截“两版雷同”；
 * 3) 对所有绑定父背景的 text 色桶执行 WCAG 4.5:1 自动微调兜底。
 */

import type { ColorProposal, PaletteSnapshot } from './types.ts';
import { ensureContrast, normalizeHex, oklabDistance } from './colorUtils.ts';

export interface GuardrailOptions {
  minTextContrast?: number;
  minDirectionDistance?: number;
}

export function validateAndRepairProposals(
  snapshot: PaletteSnapshot,
  proposals: [ColorProposal, ColorProposal],
  options: GuardrailOptions = {}
): [ColorProposal, ColorProposal] {
  const minTextContrast = options.minTextContrast ?? 4.5;
  const minDirectionDistance = options.minDirectionDistance ?? 0.08;

  const repaired = proposals.map((proposal, index): ColorProposal => {
    const cleanMap: Record<string, string> = {};

    // 1) 校验每个必需的 token 均存在且为合法 Hex
    for (const token of snapshot.tokens) {
      const rawVal = proposal.tokenMap[token.id];
      const norm = rawVal ? normalizeHex(rawVal) : null;
      if (!norm) {
        throw new Error(
          `方案「${proposal.directionName || index + 1}」缺少合法颜色值 (${token.id}: ${String(rawVal)})`
        );
      }
      cleanMap[token.id] = norm;
    }

    // 找到画布主背景作为无显式父背景文字的兜底参考
    const canvasBgToken = snapshot.tokens.find((t) => t.role === 'canvas_bg');
    const fallbackBgHex = canvasBgToken ? cleanMap[canvasBgToken.id]! : '#FFFFFF';

    // 2) WCAG 4.5:1 对比度护栏：逐一校验所有 text 色桶相对其真实父背景的可读性
    let contrastFixes = 0;
    for (const token of snapshot.tokens) {
      if (token.role !== 'text') continue;
      const bgHex = (token.on ? cleanMap[token.on] : undefined) ?? fallbackBgHex;
      const { hex: safeHex, adjusted } = ensureContrast(
        cleanMap[token.id]!,
        bgHex,
        minTextContrast
      );
      if (adjusted) {
        cleanMap[token.id] = safeHex;
        contrastFixes += 1;
      }
    }

    return {
      ...proposal,
      tokenMap: cleanMap,
      contrastFixes,
    };
  }) as [ColorProposal, ColorProposal];

  // 3) 检查两版方向是否实质雷同（重点对比底色、表面、强调色）
  const keyTokens = snapshot.tokens.filter(
    (t) => t.role === 'canvas_bg' || t.role === 'surface' || t.role === 'accent'
  );
  const tokensToCompare = keyTokens.length > 0 ? keyTokens : snapshot.tokens;

  let totalDistance = 0;
  for (const t of tokensToCompare) {
    totalDistance += oklabDistance(
      repaired[0].tokenMap[t.id]!,
      repaired[1].tokenMap[t.id]!
    );
  }
  const avgDistance = totalDistance / Math.max(1, tokensToCompare.length);

  if (avgDistance < minDirectionDistance) {
    throw new Error('生成的两套配色方向过于接近，已拦截，请重新生成或补充更具体的对比描述');
  }

  return repaired;
}
