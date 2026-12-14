/**
 * 3. 结果校验与视觉护栏 (Guardrail)
 *
 * 1) 强校验所有 tokenId 覆盖与合法十六进制颜色；
 * 2) 检查两套方向在感知色彩空间中是否足够区分，拦截“两版雷同”；
 * 3) 对所有绑定父背景的 text 色桶执行 WCAG 4.5:1 自动微调兜底。
 */

import type { ColorProposal, PaletteSnapshot, SemanticColorToken } from './types.ts';
import { ensureContrast, normalizeHex, oklabDistance } from './colorUtils.ts';

export interface GuardrailOptions {
  minTextContrast?: number;
  minDirectionDistance?: number;
}

export const MIN_DIRECTION_DISTANCE = 0.08;

export function meanColorDistance(keys: string[], a: Record<string, string>, b: Record<string, string>) {
  const total = keys.reduce((sum, key) => sum + oklabDistance(a[key]!, b[key]!), 0);
  return total / Math.max(1, keys.length);
}

// Both the palette engine and the canvas supply role-to-background bindings.
export function repairTokenContrast(
  tokens: Pick<SemanticColorToken, 'id' | 'role' | 'on'>[],
  colors: Record<string, string>,
  minRatio = 4.5,
  fixed: ReadonlySet<string> = new Set(),
) {
  const tokenMap = { ...colors };
  const canvas = tokens.find((t) => t.role === 'canvas_bg');
  const fallback = canvas ? tokenMap[canvas.id]! : '#FFFFFF';
  let contrastFixes = 0;
  const conflicts: string[] = [];
  for (const token of tokens) {
    if (token.role !== 'text') continue;
    const bg = (token.on ? tokenMap[token.on] : undefined) ?? fallback;
    const result = ensureContrast(tokenMap[token.id]!, bg, minRatio);
    if (!result.adjusted) continue;
    if (fixed.has(token.id)) {
      conflicts.push(token.id);
      continue;
    }
    tokenMap[token.id] = result.hex;
    contrastFixes++;
  }
  return { tokenMap, contrastFixes, conflicts };
}

export function validateAndRepairProposals(
  snapshot: PaletteSnapshot,
  proposals: [ColorProposal, ColorProposal],
  options: GuardrailOptions = {}
): [ColorProposal, ColorProposal] {
  const minTextContrast = options.minTextContrast ?? 4.5;
  const minDirectionDistance = options.minDirectionDistance ?? MIN_DIRECTION_DISTANCE;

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

    const { tokenMap, contrastFixes } = repairTokenContrast(snapshot.tokens, cleanMap, minTextContrast);
    return { ...proposal, tokenMap, contrastFixes };
  }) as [ColorProposal, ColorProposal];

  // 3) 检查两版方向是否实质雷同（重点对比底色、表面、强调色）
  const keyTokens = snapshot.tokens.filter(
    (t) => t.role === 'canvas_bg' || t.role === 'surface' || t.role === 'accent'
  );
  const tokensToCompare = keyTokens.length > 0 ? keyTokens : snapshot.tokens;

  const avgDistance = meanColorDistance(
    tokensToCompare.map((t) => t.id), repaired[0].tokenMap, repaired[1].tokenMap
  );

  if (avgDistance < minDirectionDistance) {
    throw new Error('生成的两套配色方向过于接近，已拦截，请重新生成或补充更具体的对比描述');
  }

  return repaired;
}
